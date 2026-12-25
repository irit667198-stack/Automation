export type BackupCloudProvider = 'NONE' | 'S3_COMPATIBLE' | 'WEBDAV';
export type BackupTriggerType = 'MANUAL' | 'SCHEDULED';
export type BackupCloudStatus = 'SKIPPED' | 'UPLOADED' | 'FAILED';
export type BackupOverallStatus = 'SUCCESS' | 'PARTIAL' | 'FAILED';

export interface BackupSettings {
  autoEnabled: boolean;
  scheduleTimes: string[]; // e.g. ['02:00', '14:00']
  timezone: 'Asia/Tehran' | 'UTC';
  retentionCount: number;
  includeUploads: boolean;
  saveLocal: boolean;
  cloudProvider: BackupCloudProvider;
  s3Endpoint: string;
  s3Region: string;
  s3Bucket: string;
  s3AccessKey: string;
  s3SecretKey: string;
  s3Prefix: string;
  s3ForcePathStyle: boolean;
  webdavUrl: string;
  webdavUsername: string;
  webdavPassword: string;
  lastScheduledSlot: string | null;
}

export interface BackupSettingsPublic {
  autoEnabled: boolean;
  scheduleTimes: string[];
  timezone: 'Asia/Tehran' | 'UTC';
  retentionCount: number;
  includeUploads: boolean;
  saveLocal: boolean;
  cloudProvider: BackupCloudProvider;
  s3Endpoint: string;
  s3Region: string;
  s3Bucket: string;
  s3AccessKey: string;
  s3SecretKeySet: boolean;
  s3Prefix: string;
  s3ForcePathStyle: boolean;
  webdavUrl: string;
  webdavUsername: string;
  webdavPasswordSet: boolean;
  lastScheduledSlot: string | null;
}

export interface BackupRecord {
  id: number;
  filename: string;
  triggerType: BackupTriggerType;
  createdById: number | null;
  createdByName: string;
  sizeBytes: number;
  includesUploads: boolean;
  localSaved: boolean;
  localDeleted: boolean;
  cloudProvider: BackupCloudProvider;
  cloudStatus: BackupCloudStatus;
  cloudPath: string;
  cloudMessage: string;
  status: BackupOverallStatus;
  errorMessage: string;
  createdAt: string;
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = {
  autoEnabled: false,
  scheduleTimes: ['02:00'],
  timezone: 'Asia/Tehran',
  retentionCount: 14,
  includeUploads: true,
  saveLocal: true,
  cloudProvider: 'NONE',
  s3Endpoint: '',
  s3Region: 'us-east-1',
  s3Bucket: '',
  s3AccessKey: '',
  s3SecretKey: '',
  s3Prefix: 'office-automation-backups',
  s3ForcePathStyle: true,
  webdavUrl: '',
  webdavUsername: '',
  webdavPassword: '',
  lastScheduledSlot: null,
};

export function toPublicBackupSettings(settings: BackupSettings): BackupSettingsPublic {
  return {
    autoEnabled: settings.autoEnabled,
    scheduleTimes: [...settings.scheduleTimes],
    timezone: settings.timezone,
    retentionCount: settings.retentionCount,
    includeUploads: settings.includeUploads,
    saveLocal: settings.saveLocal,
    cloudProvider: settings.cloudProvider,
    s3Endpoint: settings.s3Endpoint,
    s3Region: settings.s3Region,
    s3Bucket: settings.s3Bucket,
    s3AccessKey: settings.s3AccessKey,
    s3SecretKeySet: Boolean(settings.s3SecretKey && settings.s3SecretKey.trim().length > 0),
    s3Prefix: settings.s3Prefix,
    s3ForcePathStyle: settings.s3ForcePathStyle,
    webdavUrl: settings.webdavUrl,
    webdavUsername: settings.webdavUsername,
    webdavPasswordSet: Boolean(settings.webdavPassword && settings.webdavPassword.trim().length > 0),
    lastScheduledSlot: settings.lastScheduledSlot,
  };
}

export function isValidTimeSlot(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test((value || '').trim());
}

export function normalizeScheduleTimes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(isValidTimeSlot);
  return Array.from(new Set(valid)).sort();
}

export function getZonedDateAndTime(now: Date, timezone: 'Asia/Tehran' | 'UTC'): { date: string; time: string } {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const hourRaw = getPart('hour');
  const hour = hourRaw === '24' ? '00' : hourRaw;
  return {
    date: `${getPart('year')}-${getPart('month')}-${getPart('day')}`,
    time: `${hour}:${getPart('minute')}`,
  };
}

export function evaluateScheduledBackupSlot(
  now: Date,
  settings: Pick<BackupSettings, 'autoEnabled' | 'scheduleTimes' | 'timezone' | 'lastScheduledSlot' | 'saveLocal' | 'cloudProvider'>,
): { shouldRun: boolean; slotKey: string | null } {
  if (!settings.autoEnabled) return { shouldRun: false, slotKey: null };
  if (!settings.saveLocal && settings.cloudProvider === 'NONE') {
    return { shouldRun: false, slotKey: null };
  }
  const times = normalizeScheduleTimes(settings.scheduleTimes);
  if (times.length === 0) return { shouldRun: false, slotKey: null };

  const { date, time } = getZonedDateAndTime(now, settings.timezone);
  if (!times.includes(time)) return { shouldRun: false, slotKey: null };

  const slotKey = `${date} ${time} ${settings.timezone}`;
  if (settings.lastScheduledSlot === slotKey) {
    return { shouldRun: false, slotKey };
  }
  return { shouldRun: true, slotKey };
}

export function formatBytesFa(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '۰ بایت';
  if (bytes < 1024) return `${new Intl.NumberFormat('fa-IR').format(bytes)} بایت`;
  if (bytes < 1024 * 1024) {
    return `${new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 }).format(bytes / 1024)} کیلوبایت`;
  }
  return `${new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 }).format(bytes / (1024 * 1024))} مگابایت`;
}

export function sanitizeBackupFilename(name: string): string | null {
  const trimmed = (name || '').trim();
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    return null;
  }
  if (!/^backup-[a-zA-Z0-9._-]+\.json\.gz$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function normalizeCloudPrefix(prefix: string): string {
  return (prefix || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-zA-Z0-9._/-]/g, '-')
    .replace(/\.{2,}/g, '');
}

export function validateCloudUrl(rawUrl: string): { ok: boolean; normalized?: string; error?: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { ok: false, error: 'آدرس سرویس ابری نمی‌تواند خالی باشد.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'آدرس URL سرویس ابری نامعتبر است.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'پروتکل آدرس ابری باید http یا https باشد.' };
  }
  return { ok: true, normalized: trimmed.replace(/\/+$/, '') };
}
