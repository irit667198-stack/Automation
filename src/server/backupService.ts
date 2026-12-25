import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  sanitizeBackupFilename,
  type BackupOverallStatus,
  type BackupRecord,
  type BackupTriggerType,
} from '../shared/backup.ts';
import { uploadBackupToCloud } from './cloudStorage.ts';
import type { DatabaseStore } from './db.ts';

const MAX_TOTAL_UPLOAD_EMBED_BYTES = 40 * 1024 * 1024; // 40 MB safety cap

function formatFilenameTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

export function resolveSafeBackupPath(backupsDir: string, rawFilename: string): string | null {
  const safe = sanitizeBackupFilename(rawFilename);
  if (!safe) return null;
  const resolved = path.resolve(backupsDir, safe);
  if (!resolved.startsWith(backupsDir + path.sep)) return null;
  return resolved;
}

function collectUploadsSnapshot(uploadsDir: string): {
  files: { filename: string; sizeBytes: number; base64: string }[];
  skippedOversize: boolean;
} {
  if (!fs.existsSync(uploadsDir)) return { files: [], skippedOversize: false };
  const entries = fs.readdirSync(uploadsDir, { withFileTypes: true });
  const files: { filename: string; sizeBytes: number; base64: string }[] = [];
  let totalBytes = 0;
  let skippedOversize = false;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const safeName = path.basename(entry.name);
    const fullPath = path.resolve(uploadsDir, safeName);
    if (!fullPath.startsWith(uploadsDir + path.sep)) continue;
    const stat = fs.statSync(fullPath);
    if (totalBytes + stat.size > MAX_TOTAL_UPLOAD_EMBED_BYTES) {
      skippedOversize = true;
      continue;
    }
    const buf = fs.readFileSync(fullPath);
    totalBytes += buf.length;
    files.push({
      filename: safeName,
      sizeBytes: buf.length,
      base64: buf.toString('base64'),
    });
  }
  return { files, skippedOversize };
}

function enforceLocalRetention(
  store: DatabaseStore,
  backupsDir: string,
  retentionCount: number,
): void {
  const maxKeep = Math.max(1, Math.min(200, Math.floor(retentionCount || 14)));
  const history = store.listBackupRecords();
  const localAlive = history.filter((rec) => rec.localSaved && !rec.localDeleted);
  if (localAlive.length <= maxKeep) return;

  const toPrune = localAlive.slice(maxKeep);
  for (const rec of toPrune) {
    const p = resolveSafeBackupPath(backupsDir, rec.filename);
    if (p && fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {
        // continue pruning remaining entries
      }
    }
    store.markBackupLocalDeleted(rec.id);
  }
}

export async function runSystemBackup(options: {
  store: DatabaseStore;
  backupsDir: string;
  uploadsDir: string;
  triggerType: BackupTriggerType;
  createdById: number | null;
  createdByName: string;
  slotKey?: string | null;
}): Promise<BackupRecord> {
  const { store, backupsDir, uploadsDir, triggerType, createdById, createdByName, slotKey } = options;
  fs.mkdirSync(backupsDir, { recursive: true });

  const settings = store.getBackupSettings();
  const now = new Date();
  const shortId = crypto.randomBytes(3).toString('hex');
  const filename = `backup-${formatFilenameTimestamp(now)}-${shortId}.json.gz`;

  // Persist slot early to avoid duplicate runs if backup takes >30s
  if (triggerType === 'SCHEDULED' && slotKey) {
    store.updateBackupSettings({ ...settings, lastScheduledSlot: slotKey });
  }

  let sizeBytes = 0;
  let localSaved = false;
  let errorMessage = '';
  let cloudStatus: BackupRecord['cloudStatus'] = 'SKIPPED';
  let cloudPath = '';
  let cloudMessage = '';
  let status: BackupOverallStatus = 'SUCCESS';

  try {
    const dataDump = store.exportFullSnapshot();
    const uploadsPack = settings.includeUploads
      ? collectUploadsSnapshot(uploadsDir)
      : { files: [], skippedOversize: false };

    const archivePayload = {
      format: 'office-automation-backup-v1',
      createdAt: now.toISOString(),
      dbEngine: store.engine,
      triggerType,
      includesUploads: settings.includeUploads,
      uploadsSkippedDueToSizeLimit: uploadsPack.skippedOversize,
      data: dataDump,
      uploads: uploadsPack.files,
    };

    const jsonBuffer = Buffer.from(JSON.stringify(archivePayload), 'utf-8');
    const gzipBuffer = zlib.gzipSync(jsonBuffer, { level: 6 });
    sizeBytes = gzipBuffer.length;

    if (settings.saveLocal) {
      const targetPath = resolveSafeBackupPath(backupsDir, filename);
      if (!targetPath) {
        throw new Error('مسیر ذخیره بکاپ نامعتبر است.');
      }
      fs.writeFileSync(targetPath, gzipBuffer);
      localSaved = true;
    }

    if (settings.cloudProvider !== 'NONE') {
      const uploadRes = await uploadBackupToCloud(settings, filename, gzipBuffer, 'application/gzip');
      cloudStatus = uploadRes.status;
      cloudPath = uploadRes.cloudPath;
      cloudMessage = uploadRes.message;
    }

    const wantLocal = settings.saveLocal;
    const wantCloud = settings.cloudProvider !== 'NONE';

    if (wantLocal && !localSaved) {
      status = wantCloud && cloudStatus === 'UPLOADED' ? 'PARTIAL' : 'FAILED';
    } else if (wantCloud && cloudStatus !== 'UPLOADED') {
      status = localSaved ? 'PARTIAL' : 'FAILED';
      errorMessage = cloudMessage;
    } else if (!wantLocal && !wantCloud) {
      status = 'FAILED';
      errorMessage = 'هیچ مقصد ذخیره‌سازی (محلی یا ابری) فعال نیست.';
    } else {
      status = 'SUCCESS';
    }

    const record = store.createBackupRecord({
      filename,
      triggerType,
      createdById,
      createdByName,
      sizeBytes,
      includesUploads: settings.includeUploads,
      localSaved,
      localDeleted: false,
      cloudProvider: settings.cloudProvider,
      cloudStatus,
      cloudPath,
      cloudMessage,
      status,
      errorMessage,
    });

    if (localSaved) {
      enforceLocalRetention(store, backupsDir, settings.retentionCount);
    }

    return record;
  } catch (err) {
    errorMessage = (err as Error).message || 'خطا در تهیه نسخه پشتیبان.';
    return store.createBackupRecord({
      filename,
      triggerType,
      createdById,
      createdByName,
      sizeBytes,
      includesUploads: settings.includeUploads,
      localSaved,
      localDeleted: false,
      cloudProvider: settings.cloudProvider,
      cloudStatus: settings.cloudProvider === 'NONE' ? 'SKIPPED' : 'FAILED',
      cloudPath,
      cloudMessage: cloudMessage || errorMessage,
      status: 'FAILED',
      errorMessage,
    });
  }
}

export async function testCloudBackupUpload(store: DatabaseStore): Promise<{
  ok: boolean;
  message: string;
  cloudPath: string;
}> {
  const settings = store.getBackupSettings();
  if (settings.cloudProvider === 'NONE') {
    return {
      ok: false,
      message: 'ابتدا یکی از ارائه‌دهندگان ابری (S3 یا WebDAV) را انتخاب و ذخیره کنید.',
      cloudPath: '',
    };
  }
  const testFilename = `backup-test-${Date.now()}.txt`;
  const testContent = Buffer.from(
    `Office Automation cloud backup connectivity test at ${new Date().toISOString()}\n`,
    'utf-8',
  );
  const res = await uploadBackupToCloud(settings, testFilename, testContent, 'text/plain; charset=utf-8');
  return {
    ok: res.status === 'UPLOADED',
    message: res.message,
    cloudPath: res.cloudPath,
  };
}
