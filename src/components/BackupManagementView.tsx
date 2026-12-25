import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Clock,
  DatabaseBackup,
  Download,
  HardDrive,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatBytesFa,
  isValidTimeSlot,
  type BackupCloudProvider,
  type BackupRecord,
  type BackupSettingsPublic,
} from '../shared/backup';
import { formatJalaliDateTime, toPersianDigits, type UserPublic } from '../shared/workflow';
import { apiRequest } from '../utils/api';

interface BackupSummary {
  totalCount: number;
  localCount: number;
  totalLocalBytes: number;
  latestSuccessAt: string | null;
  latestStatus: BackupRecord['status'] | null;
  autoEnabled: boolean;
  scheduleTimes: string[];
  timezone: 'Asia/Tehran' | 'UTC';
  cloudProvider: BackupCloudProvider;
  saveLocal: boolean;
  includeUploads: boolean;
  retentionCount: number;
}

interface BackupManagementViewProps {
  token: string;
  user: UserPublic;
  isAdmin: boolean;
  standalone?: boolean;
}

const DEFAULT_PUBLIC_SETTINGS: BackupSettingsPublic = {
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
  s3SecretKeySet: false,
  s3Prefix: 'office-automation-backups',
  s3ForcePathStyle: true,
  webdavUrl: '',
  webdavUsername: '',
  webdavPasswordSet: false,
  lastScheduledSlot: null,
};

function providerLabelFa(provider: BackupCloudProvider): string {
  if (provider === 'S3_COMPATIBLE') return 'فضای ابری S3';
  if (provider === 'WEBDAV') return 'سرور WebDAV';
  return 'فقط محلی';
}

export const BackupManagementView: React.FC<BackupManagementViewProps> = ({
  token,
  isAdmin,
  standalone = false,
}) => {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningBackup, setRunningBackup] = useState(false);
  const [downloadingName, setDownloadingName] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Admin settings state
  const [settings, setSettings] = useState<BackupSettingsPublic>({ ...DEFAULT_PUBLIC_SETTINGS });
  const [newTimeSlot, setNewTimeSlot] = useState('03:00');
  const [s3SecretKeyInput, setS3SecretKeyInput] = useState('');
  const [clearS3Secret, setClearS3Secret] = useState(false);
  const [webdavPasswordInput, setWebdavPasswordInput] = useState('');
  const [clearWebdavPassword, setClearWebdavPassword] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingCloud, setTestingCloud] = useState(false);
  const [cloudTestResult, setCloudTestResult] = useState<{ ok: boolean; message: string; cloudPath: string } | null>(null);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const listRes = await apiRequest<{ backups: BackupRecord[]; summary: BackupSummary }>('/api/backups', {
        token,
      });
      setBackups(listRes.backups);
      setSummary(listRes.summary);

      if (isAdmin) {
        const cfgRes = await apiRequest<{ settings: BackupSettingsPublic }>('/api/admin/backup-settings', {
          token,
        });
        setSettings(cfgRes.settings);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleRunBackup() {
    setError('');
    setNotice('');
    setRunningBackup(true);
    try {
      const res = await apiRequest<{ backup: BackupRecord }>('/api/backups/run', {
        method: 'POST',
        token,
      });
      const rec = res.backup;
      if (rec.status === 'SUCCESS') {
        setNotice(`نسخه پشتیبان «${rec.filename}» با موفقیت تهیه شد (${formatBytesFa(rec.sizeBytes)}).`);
      } else if (rec.status === 'PARTIAL') {
        setNotice(`بکاپ محلی «${rec.filename}» ذخیره شد، اما آپلود ابری با خطا مواجه شد: ${rec.cloudMessage}`);
      }
      await loadData();
    } catch (err) {
      setError((err as Error).message);
      await loadData();
    } finally {
      setRunningBackup(false);
    }
  }

  async function handleDownload(filename: string) {
    setError('');
    setDownloadingName(filename);
    try {
      const response = await fetch(`/api/backups/${encodeURIComponent(filename)}/download`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'دانلود فایل بکاپ ناموفق بود.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDownloadingName(null);
    }
  }

  async function handleDelete(rec: BackupRecord) {
    setError('');
    setNotice('');
    setDeletingId(rec.id);
    try {
      await apiRequest(`/api/admin/backups/${rec.id}`, {
        method: 'DELETE',
        token,
      });
      setNotice(`رکورد و فایل بکاپ «${rec.filename}» حذف شد.`);
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeletingId(null);
    }
  }

  function handleAddTimeSlot() {
    const trimmed = newTimeSlot.trim();
    if (!isValidTimeSlot(trimmed)) {
      setError('ساعت واردشده باید با قالب HH:MM باشد (مثال: 02:30 یا 14:00).');
      return;
    }
    setError('');
    setSettings((prev) => ({
      ...prev,
      scheduleTimes: Array.from(new Set([...prev.scheduleTimes, trimmed])).sort(),
    }));
  }

  function handleRemoveTimeSlot(slot: string) {
    setSettings((prev) => ({
      ...prev,
      scheduleTimes: prev.scheduleTimes.filter((t) => t !== slot),
    }));
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setCloudTestResult(null);
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ settings: BackupSettingsPublic }>('/api/admin/backup-settings', {
        method: 'PUT',
        token,
        body: {
          autoEnabled: settings.autoEnabled,
          scheduleTimes: settings.scheduleTimes,
          timezone: settings.timezone,
          retentionCount: settings.retentionCount,
          includeUploads: settings.includeUploads,
          saveLocal: settings.saveLocal,
          cloudProvider: settings.cloudProvider,
          s3Endpoint: settings.s3Endpoint,
          s3Region: settings.s3Region,
          s3Bucket: settings.s3Bucket,
          s3AccessKey: settings.s3AccessKey,
          s3SecretKey: s3SecretKeyInput,
          clearS3Secret,
          s3Prefix: settings.s3Prefix,
          s3ForcePathStyle: settings.s3ForcePathStyle,
          webdavUrl: settings.webdavUrl,
          webdavUsername: settings.webdavUsername,
          webdavPassword: webdavPasswordInput,
          clearWebdavPassword,
        },
      });
      setSettings(res.settings);
      setS3SecretKeyInput('');
      setClearS3Secret(false);
      setWebdavPasswordInput('');
      setClearWebdavPassword(false);
      setNotice('تنظیمات بکاپ‌گیری خودکار و فضای ابری ذخیره شد.');
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleTestCloud() {
    setError('');
    setNotice('');
    setCloudTestResult(null);
    setTestingCloud(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string; cloudPath: string }>(
        '/api/admin/backup-settings/test-cloud',
        {
          method: 'POST',
          token,
        },
      );
      setCloudTestResult(res);
    } catch (err) {
      setCloudTestResult({
        ok: false,
        message: (err as Error).message || 'تست اتصال ابری ناموفق بود.',
        cloudPath: '',
      });
    } finally {
      setTestingCloud(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className={standalone ? 'text-xl font-bold text-slate-900' : 'text-base font-bold text-slate-900'}>
            پشتیبان‌گیری و مدیریت نسخه‌های بکاپ
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {isAdmin
              ? 'تهیه نسخه پشتیبان فوری، زمان‌بندی خودکار روزانه و اتصال مستقیم به فضای ابری (S3 یا WebDAV)'
              : 'شما مجوز تهیه فوری و دانلود نسخه‌های پشتیبان ذخیره‌شده روی سرور را دارید.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>بروزرسانی</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunBackup()}
            disabled={runningBackup}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <DatabaseBackup className="w-4 h-4" />
            <span>{runningBackup ? 'در حال تهیه بکاپ...' : 'تهیه بکاپ فوری همین الان'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <DatabaseBackup className="w-4 h-4 text-blue-700" />
            <span>آخرین بکاپ موفق</span>
          </div>
          <div className="text-sm font-bold text-slate-900 mt-2 tabular-nums">
            {summary?.latestSuccessAt ? formatJalaliDateTime(summary.latestSuccessAt) : 'هنوز ثبت نشده'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <HardDrive className="w-4 h-4 text-slate-600" />
            <span>بکاپ‌های موجود روی سرور</span>
          </div>
          <div className="text-sm font-bold text-slate-900 mt-2 tabular-nums">
            {toPersianDigits(summary?.localCount ?? 0)} فایل
            <span className="text-xs font-normal text-slate-500 mr-2">
              ({formatBytesFa(summary?.totalLocalBytes ?? 0)})
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Clock className="w-4 h-4 text-amber-600" />
            <span>زمان‌بندی خودکار</span>
          </div>
          <div className="text-sm font-bold text-slate-900 mt-2">
            {summary?.autoEnabled ? (
              <span className="text-emerald-700">
                فعال ·{' '}
                <span className="font-mono text-xs tabular-nums" dir="ltr">
                  {summary.scheduleTimes.join(', ')}
                </span>
              </span>
            ) : (
              <span className="text-slate-500">غیرفعال</span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            {summary?.cloudProvider && summary.cloudProvider !== 'NONE' ? (
              <Cloud className="w-4 h-4 text-blue-700" />
            ) : (
              <CloudOff className="w-4 h-4 text-slate-400" />
            )}
            <span>مقصد ذخیره‌سازی</span>
          </div>
          <div className="text-sm font-bold text-slate-900 mt-2">
            {summary ? providerLabelFa(summary.cloudProvider) : '—'}
            {summary?.saveLocal && summary.cloudProvider !== 'NONE' && (
              <span className="text-xs font-normal text-slate-500 mr-1.5">+ سرور محلی</span>
            )}
          </div>
        </div>
      </div>

      {/* Admin Settings Form */}
      {isAdmin && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">تنظیمات بکاپ‌گیری خودکار و مقصد ابری</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                فایل‌ها به‌صورت فشرده <code className="font-mono" dir="ltr">.json.gz</code> در پوشه امن{' '}
                <code className="font-mono" dir="ltr">backups/</code> ذخیره می‌شوند (خارج از مسیر عمومی وب).
              </p>
            </div>
            {settings.lastScheduledSlot && (
              <div className="text-[11px] text-slate-500 font-mono tabular-nums" dir="ltr">
                Last auto: {settings.lastScheduledSlot}
              </div>
            )}
          </div>

          {/* Local & Schedule Settings */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="flex flex-col gap-2.5">
                <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoEnabled}
                    onChange={(e) => setSettings({ ...settings, autoEnabled: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-700"
                  />
                  <span>بکاپ‌گیری خودکار در ساعت‌های مشخص‌شده فعال باشد</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.saveLocal}
                    onChange={(e) => setSettings({ ...settings, saveLocal: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-700"
                  />
                  <span>ذخیره نسخه بکاپ روی هارد سرور محلی (Local)</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.includeUploads}
                    onChange={(e) => setSettings({ ...settings, includeUploads: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-700"
                  />
                  <span>ضمیمه کردن فایل‌های آپلودشده (PDF و امضاها تا سقف ۴۰ مگابایت)</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label htmlFor="bk-timezone" className="block text-xs font-medium text-slate-700 mb-1">
                    منطقه زمانی زمان‌بندی
                  </label>
                  <select
                    id="bk-timezone"
                    value={settings.timezone}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        timezone: e.target.value === 'UTC' ? 'UTC' : 'Asia/Tehran',
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Asia/Tehran">تهران (Asia/Tehran)</option>
                    <option value="UTC">جهانی (UTC)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="bk-retention" className="block text-xs font-medium text-slate-700 mb-1">
                    تعداد نگهداری بکاپ محلی
                  </label>
                  <input
                    id="bk-retention"
                    type="number"
                    min={1}
                    max={200}
                    value={settings.retentionCount}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        retentionCount: Math.max(1, Math.min(200, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono tabular-nums"
                    dir="ltr"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-800">ساعت‌های اجرای روزانه (قالب ۲۴ ساعته HH:MM)</div>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  aria-label="ساعت بکاپ خودکار"
                  value={newTimeSlot}
                  onChange={(e) => setNewTimeSlot(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg font-mono"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={handleAddTimeSlot}
                  className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>افزودن ساعت</span>
                </button>
              </div>

              {settings.scheduleTimes.length === 0 ? (
                <div className="text-xs text-slate-400">هنوز ساعتی اضافه نشده است.</div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {settings.scheduleTimes.map((slot) => (
                    <span
                      key={slot}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-lg text-xs font-mono font-semibold text-slate-800"
                      dir="ltr"
                    >
                      <span>{slot}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTimeSlot(slot)}
                        aria-label={`حذف ساعت ${slot}`}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Cloud Storage Settings */}
          <div className="border-t border-slate-200 pt-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="bk-cloud-provider" className="block text-xs font-medium text-slate-700 mb-1">
                  نوع فضای ذخیره‌سازی ابری
                </label>
                <select
                  id="bk-cloud-provider"
                  value={settings.cloudProvider}
                  onChange={(e) => {
                    setSettings({ ...settings, cloudProvider: e.target.value as BackupCloudProvider });
                    setCloudTestResult(null);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="NONE">غیرفعال (فقط ذخیره محلی روی سرور)</option>
                  <option value="S3_COMPATIBLE">سازگار با S3 (آروان‌کلود، لیارا، MinIO، AWS، R2)</option>
                  <option value="WEBDAV">سرور WebDAV (Nextcloud / ownCloud)</option>
                </select>
              </div>
            </div>

            {settings.cloudProvider === 'S3_COMPATIBLE' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-4">
                <div>
                  <label htmlFor="bk-s3-endpoint" className="block text-xs font-medium text-slate-700 mb-1">
                    آدرس Endpoint
                  </label>
                  <input
                    id="bk-s3-endpoint"
                    type="url"
                    dir="ltr"
                    value={settings.s3Endpoint}
                    onChange={(e) => setSettings({ ...settings, s3Endpoint: e.target.value })}
                    placeholder="https://s3.ir-thr-at1.arvanstorage.ir"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="bk-s3-bucket" className="block text-xs font-medium text-slate-700 mb-1">
                    نام Bucket
                  </label>
                  <input
                    id="bk-s3-bucket"
                    type="text"
                    dir="ltr"
                    value={settings.s3Bucket}
                    onChange={(e) => setSettings({ ...settings, s3Bucket: e.target.value })}
                    placeholder="company-backups"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="bk-s3-region" className="block text-xs font-medium text-slate-700 mb-1">
                    Region
                  </label>
                  <input
                    id="bk-s3-region"
                    type="text"
                    dir="ltr"
                    value={settings.s3Region}
                    onChange={(e) => setSettings({ ...settings, s3Region: e.target.value })}
                    placeholder="us-east-1"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="bk-s3-access" className="block text-xs font-medium text-slate-700 mb-1">
                    Access Key
                  </label>
                  <input
                    id="bk-s3-access"
                    type="text"
                    dir="ltr"
                    value={settings.s3AccessKey}
                    onChange={(e) => setSettings({ ...settings, s3AccessKey: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="bk-s3-secret" className="block text-xs font-medium text-slate-700 mb-1">
                    Secret Key {settings.s3SecretKeySet && <span className="text-emerald-700">(ذخیره‌شده)</span>}
                  </label>
                  <input
                    id="bk-s3-secret"
                    type="password"
                    dir="ltr"
                    value={s3SecretKeyInput}
                    onChange={(e) => {
                      setS3SecretKeyInput(e.target.value);
                      if (e.target.value) setClearS3Secret(false);
                    }}
                    placeholder={settings.s3SecretKeySet ? 'برای حفظ کلید قبلی خالی بگذارید' : 'Secret Key'}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                  {settings.s3SecretKeySet && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 mt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearS3Secret}
                        onChange={(e) => setClearS3Secret(e.target.checked)}
                      />
                      <span>پاک کردن کلید ذخیره‌شده</span>
                    </label>
                  )}
                </div>
                <div>
                  <label htmlFor="bk-s3-prefix" className="block text-xs font-medium text-slate-700 mb-1">
                    مسیر / پوشه در Bucket
                  </label>
                  <input
                    id="bk-s3-prefix"
                    type="text"
                    dir="ltr"
                    value={settings.s3Prefix}
                    onChange={(e) => setSettings({ ...settings, s3Prefix: e.target.value })}
                    placeholder="office-automation-backups"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.s3ForcePathStyle}
                      onChange={(e) => setSettings({ ...settings, s3ForcePathStyle: e.target.checked })}
                      className="w-4 h-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>استفاده از Path-Style URL (پیشنهادی برای MinIO، آروان‌کلود و لیارا)</span>
                  </label>
                </div>
              </div>
            )}

            {settings.cloudProvider === 'WEBDAV' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-4">
                <div className="sm:col-span-2 lg:col-span-3">
                  <label htmlFor="bk-webdav-url" className="block text-xs font-medium text-slate-700 mb-1">
                    آدرس کامل پوشه WebDAV
                  </label>
                  <input
                    id="bk-webdav-url"
                    type="url"
                    dir="ltr"
                    value={settings.webdavUrl}
                    onChange={(e) => setSettings({ ...settings, webdavUrl: e.target.value })}
                    placeholder="https://cloud.company.ir/remote.php/dav/files/backup/office"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="bk-webdav-user" className="block text-xs font-medium text-slate-700 mb-1">
                    نام کاربری WebDAV
                  </label>
                  <input
                    id="bk-webdav-user"
                    type="text"
                    dir="ltr"
                    value={settings.webdavUsername}
                    onChange={(e) => setSettings({ ...settings, webdavUsername: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                </div>
                <div className="sm:col-span-1 lg:col-span-2">
                  <label htmlFor="bk-webdav-pass" className="block text-xs font-medium text-slate-700 mb-1">
                    رمز عبور / App Password{' '}
                    {settings.webdavPasswordSet && <span className="text-emerald-700">(ذخیره‌شده)</span>}
                  </label>
                  <input
                    id="bk-webdav-pass"
                    type="password"
                    dir="ltr"
                    value={webdavPasswordInput}
                    onChange={(e) => {
                      setWebdavPasswordInput(e.target.value);
                      if (e.target.value) setClearWebdavPassword(false);
                    }}
                    placeholder={settings.webdavPasswordSet ? 'برای حفظ رمز قبلی خالی بگذارید' : 'Password'}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                  {settings.webdavPasswordSet && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 mt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearWebdavPassword}
                        onChange={(e) => setClearWebdavPassword(e.target.checked)}
                      />
                      <span>پاک کردن رمز ذخیره‌شده</span>
                    </label>
                  )}
                </div>
              </div>
            )}

            {cloudTestResult && (
              <div
                role={cloudTestResult.ok ? 'status' : 'alert'}
                className={`p-3 rounded-lg border text-xs space-y-1 ${
                  cloudTestResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                <div className="font-semibold">{cloudTestResult.message}</div>
                {cloudTestResult.cloudPath && (
                  <div className="font-mono text-[11px] break-all opacity-90" dir="ltr">
                    {cloudTestResult.cloudPath}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              {settings.cloudProvider !== 'NONE' && (
                <button
                  type="button"
                  onClick={() => void handleTestCloud()}
                  disabled={testingCloud}
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Cloud className="w-4 h-4" />
                  <span>{testingCloud ? 'در حال تست اتصال...' : 'تست اتصال و آپلود ابری'}</span>
                </button>
              )}
              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-lg cursor-pointer"
              >
                {savingSettings ? 'در حال ذخیره...' : 'ذخیره تنظیمات بکاپ'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Backup History Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">تاریخچه نسخه‌های پشتیبان</h2>
          <span className="text-xs text-slate-500 tabular-nums">{toPersianDigits(backups.length)} مورد</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-3 whitespace-nowrap">نام فایل</th>
                <th className="py-3 px-3 whitespace-nowrap">نوع اجرا</th>
                <th className="py-3 px-3 whitespace-nowrap">حجم</th>
                <th className="py-3 px-3 whitespace-nowrap">ذخیره محلی</th>
                <th className="py-3 px-3 whitespace-nowrap">وضعیت ابری</th>
                <th className="py-3 px-3 whitespace-nowrap">زمان تهیه</th>
                <th className="py-3 px-3 text-left whitespace-nowrap">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && backups.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    در حال بارگذاری تاریخچه بکاپ‌ها...
                  </td>
                </tr>
              ) : backups.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    هنوز هیچ نسخه پشتیبانی تهیه نشده است.
                  </td>
                </tr>
              ) : (
                backups.map((rec) => {
                  const canDownload = rec.localSaved && !rec.localDeleted;
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3">
                        <div className="font-mono text-[11px] font-semibold text-slate-900" dir="ltr">
                          {rec.filename}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {rec.includesUploads ? 'شامل دیتابیس و فایل‌ها' : 'فقط دیتابیس'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-800">
                          {rec.triggerType === 'SCHEDULED' ? 'خودکار' : 'دستی'}
                        </div>
                        <div className="text-[11px] text-slate-500">{rec.createdByName}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums text-slate-700">
                        {formatBytesFa(rec.sizeBytes)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {rec.localDeleted ? (
                          <span className="text-slate-400">پاک‌شده (نگهداری)</span>
                        ) : rec.localSaved ? (
                          <span className="text-emerald-700 font-semibold">موجود روی سرور</span>
                        ) : (
                          <span className="text-slate-400">ذخیره نشد</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {rec.cloudStatus === 'UPLOADED' ? (
                          <span className="text-emerald-700 font-semibold whitespace-nowrap">آپلود موفق</span>
                        ) : rec.cloudStatus === 'FAILED' ? (
                          <div>
                            <span className="text-red-700 font-semibold">خطای آپلود</span>
                            {rec.cloudMessage && (
                              <div className="text-[11px] text-red-600 mt-0.5 max-w-[200px] truncate" title={rec.cloudMessage}>
                                {rec.cloudMessage}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 whitespace-nowrap">ردشده</span>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums text-slate-600">
                        {formatJalaliDateTime(rec.createdAt)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-left">
                        <div className="inline-flex flex-nowrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!canDownload || downloadingName === rec.filename}
                            onClick={() => void handleDownload(rec.filename)}
                            className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:text-slate-400 disabled:bg-slate-100 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>دانلود</span>
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={deletingId === rec.id}
                              onClick={() => void handleDelete(rec)}
                              aria-label={`حذف بکاپ ${rec.filename}`}
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
