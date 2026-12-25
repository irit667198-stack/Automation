import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Globe,
  Info,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  buildOneTimeSudoSetupCommand,
  DEFAULT_DOMAIN_SSL_SETTINGS,
  type DomainCheckResult,
  type DomainProvisionResult,
  type DomainSslSettings,
  type DomainSslStatus,
} from '../shared/domainSsl';
import { formatJalaliDateTime, toPersianDigits } from '../shared/workflow';
import { apiRequest } from '../utils/api';

interface DomainSslTabProps {
  token: string;
}

interface DomainSslApiResponse {
  settings: DomainSslSettings;
  activeBaseUrl: string;
  envBaseUrl: string;
}

function statusMeta(status: DomainSslStatus): { label: string; tone: string } {
  switch (status) {
    case 'ACTIVE':
      return { label: 'فعال و معتبر', tone: 'text-emerald-700' };
    case 'MANUAL_SETUP_REQUIRED':
      return { label: 'نیازمند راه‌اندازی یک‌باره سرور', tone: 'text-amber-700' };
    case 'FAILED':
      return { label: 'خطا در صدور گواهی', tone: 'text-red-700' };
    case 'UNCONFIGURED':
    default:
      return { label: 'تنظیم‌نشده / بررسی‌نشده', tone: 'text-slate-600' };
  }
}

export const DomainSslTab: React.FC<DomainSslTabProps> = ({ token }) => {
  const [settings, setSettings] = useState<DomainSslSettings>({ ...DEFAULT_DOMAIN_SSL_SETTINGS });
  const [activeBaseUrl, setActiveBaseUrl] = useState('');
  const [envBaseUrl, setEnvBaseUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [provisioning, setProvisioning] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [checkResult, setCheckResult] = useState<DomainCheckResult | null>(null);
  const [provisionOutput, setProvisionOutput] = useState<{
    status: DomainSslStatus;
    message: string;
    output?: string;
    manualCommand?: string;
    oneTimeSetupCommand?: string;
  } | null>(null);

  const oneTimeCommand = buildOneTimeSudoSetupCommand();

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<DomainSslApiResponse>('/api/admin/domain-ssl', { token });
      setSettings(res.settings);
      setActiveBaseUrl(res.activeBaseUrl);
      setEnvBaseUrl(res.envBaseUrl);
    } catch (err) {
      setError((err as Error).message || 'خطا در دریافت تنظیمات دامنه و SSL.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  async function handleCopy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`${label} در حافظه کپی شد.`);
    } catch {
      setNotice(text);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<DomainSslApiResponse>('/api/admin/domain-ssl', {
        method: 'PUT',
        token,
        body: {
          domain: settings.domain,
          useHttps: settings.useHttps,
          sslEmail: settings.sslEmail,
        },
      });
      setSettings(res.settings);
      setActiveBaseUrl(res.activeBaseUrl);
      setNotice('تنظیمات دامنه ذخیره شد و از این لحظه در لینک‌های پیامک و فاکتور مشتری اعمال می‌شود.');
    } catch (err) {
      setError((err as Error).message || 'خطا در ذخیره تنظیمات دامنه.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCheckDnsAndSsl() {
    setChecking(true);
    setError('');
    setNotice('');
    setCheckResult(null);
    try {
      const res = await apiRequest<{ result: DomainCheckResult }>('/api/admin/domain-ssl/check', {
        method: 'POST',
        token,
        body: { domain: settings.domain },
      });
      setCheckResult(res.result);
    } catch (err) {
      setError((err as Error).message || 'خطا در بررسی DNS و گواهی SSL.');
    } finally {
      setChecking(false);
    }
  }

  async function handleProvisionSsl() {
    setProvisioning(true);
    setError('');
    setNotice('');
    setProvisionOutput(null);
    try {
      const res = await apiRequest<DomainProvisionResult & { activeBaseUrl: string }>(
        '/api/admin/domain-ssl/provision',
        {
          method: 'POST',
          token,
          body: {
            domain: settings.domain,
            sslEmail: settings.sslEmail,
          },
        },
      );
      setSettings(res.settings);
      setActiveBaseUrl(res.activeBaseUrl);
      setProvisionOutput({
        status: res.status,
        message: res.message,
        output: res.output,
        manualCommand: res.manualCommand,
        oneTimeSetupCommand: res.oneTimeSetupCommand,
      });
      if (res.ok) {
        setNotice('Nginx و گواهی SSL با موفقیت روی سرور تنظیم و فعال شدند.');
      }
    } catch (err) {
      setError((err as Error).message || 'خطا در اجرای خودکار تنظیمات دامنه و SSL.');
    } finally {
      setProvisioning(false);
    }
  }

  const currentStatus = statusMeta(settings.lastSslStatus);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
        <div className="h-10 bg-slate-100 rounded animate-pulse" />
        <div className="h-10 bg-slate-100 rounded animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Active Domain Status Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-blue-700" />
            <span>آدرس فعال لینک‌های پیامک و فاکتور مشتری</span>
          </div>
          <div className="text-sm font-mono font-bold text-slate-900 break-all" dir="ltr">
            {activeBaseUrl || '—'}
          </div>
          {!settings.domain && envBaseUrl && (
            <div className="text-[11px] text-slate-500">
              مقدار فعلی از فایل <code className="font-mono">.env</code> سرور خوانده می‌شود.
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            <span>وضعیت آخرین صدور خودکار SSL</span>
          </div>
          <div className={`text-sm font-bold ${currentStatus.tone}`}>{currentStatus.label}</div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {settings.lastSslUpdatedAt
              ? `آخرین تلاش: ${formatJalaliDateTime(settings.lastSslUpdatedAt)}`
              : 'هنوز از داخل پنل صدور خودکار اجرا نشده است.'}
          </div>
        </div>
      </div>

      {/* Domain & SSL Settings Form */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div>
          <h2 className="text-sm font-bold text-slate-900">تنظیم دامنه سامانه و گواهی SSL</h2>
          <p className="text-xs text-slate-500 mt-1">
            با تغییر دامنه و ذخیره آن، تمامی لینک‌های ارسال‌شده در پیامک و صفحه تایید فاکتور مشتریان بلافاصله با دامنه جدید ساخته می‌شوند (بدون نیاز به ری‌استارت PM2).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ssl-domain" className="block text-xs font-medium text-slate-700 mb-1">
              نام دامنه (Domain)
            </label>
            <input
              id="ssl-domain"
              type="text"
              dir="ltr"
              value={settings.domain}
              onChange={(e) => setSettings({ ...settings, domain: e.target.value })}
              placeholder="auto.hotspotnet.ir"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              فقط نام دامنه را بدون <code className="font-mono" dir="ltr">https://</code> وارد کنید.
            </p>
          </div>

          <div>
            <label htmlFor="ssl-email" className="block text-xs font-medium text-slate-700 mb-1">
              ایمیل گواهی Let’s Encrypt
            </label>
            <input
              id="ssl-email"
              type="email"
              dir="ltr"
              value={settings.sslEmail}
              onChange={(e) => setSettings({ ...settings, sslEmail: e.target.value })}
              placeholder="admin@hotspotnet.ir"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              برای دریافت هشدارهای تمدید و صدور گواهی SSL استفاده می‌شود.
            </p>
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.useHttps}
            onChange={(e) => setSettings({ ...settings, useHttps: e.target.checked })}
            className="w-4 h-4 rounded border-slate-300 text-blue-700"
          />
          <span>استفاده از پروتکل امن HTTPS در تمام لینک‌های پیامکی و فاکتورها</span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={checking || !settings.domain.trim()}
              onClick={() => void handleCheckDnsAndSsl()}
              className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:bg-slate-100 disabled:text-slate-400 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'در حال بررسی...' : 'بررسی DNS و گواهی فعلی SSL'}</span>
            </button>

            <button
              type="button"
              disabled={provisioning || !settings.domain.trim() || !settings.sslEmail.trim()}
              onClick={() => void handleProvisionSsl()}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{provisioning ? 'در حال تنظیم Nginx و صدور SSL...' : 'تنظیم خودکار Nginx و صدور SSL'}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-lg cursor-pointer"
          >
            {saving ? 'در حال ذخیره...' : 'ذخیره تنظیمات دامنه'}
          </button>
        </div>
      </form>

      {/* Live Check Result */}
      {checkResult && (
        <div
          role={checkResult.sslValid ? 'status' : 'alert'}
          className={`p-4 rounded-xl border text-xs space-y-2 ${
            checkResult.sslValid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="font-bold">
            {checkResult.sslValid
              ? `گواهی SSL دامنه ${checkResult.domain} معتبر و فعال است.`
              : `نتیجه بررسی دامنه ${checkResult.domain}`}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <div>
              آی‌پی‌های DNS:{' '}
              <span className="font-mono" dir="ltr">
                {checkResult.dnsIps.length > 0 ? checkResult.dnsIps.join(', ') : 'یافت نشد'}
              </span>
            </div>
            {checkResult.sslIssuer && <div>صادرکننده گواهی: {checkResult.sslIssuer}</div>}
            {checkResult.sslValidTo && (
              <div className="tabular-nums">
                تاریخ انقضا: {formatJalaliDateTime(checkResult.sslValidTo)}
                {checkResult.daysRemaining !== null && (
                  <span> ({toPersianDigits(checkResult.daysRemaining)} روز باقی‌مانده)</span>
                )}
              </div>
            )}
          </div>
          {checkResult.error && <div className="font-medium">{checkResult.error}</div>}
        </div>
      )}

      {/* Provisioning Output / Honest Guidance */}
      {provisionOutput && (
        <div
          role={provisionOutput.status === 'ACTIVE' ? 'status' : 'alert'}
          className={`p-5 rounded-xl border text-xs space-y-3 ${
            provisionOutput.status === 'ACTIVE'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : provisionOutput.status === 'MANUAL_SETUP_REQUIRED'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="font-bold">{provisionOutput.message}</div>

          {provisionOutput.manualCommand && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">دستور مستقیم تغییر دامنه و صدور SSL در سرور اوبونتو:</span>
                <button
                  type="button"
                  onClick={() => void handleCopy(provisionOutput.manualCommand!, 'دستور صدور SSL')}
                  className="px-2.5 py-1 bg-white border border-slate-300 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>کپی</span>
                </button>
              </div>
              <pre
                dir="ltr"
                className="p-3 bg-slate-900 text-slate-100 rounded-lg font-mono text-[11px] overflow-x-auto text-left"
              >
                {provisionOutput.manualCommand}
              </pre>
            </div>
          )}

          {provisionOutput.output && (
            <details className="pt-1">
              <summary className="cursor-pointer font-semibold">مشاهده خروجی سرور</summary>
              <pre
                dir="ltr"
                className="mt-2 p-3 bg-slate-900 text-slate-100 rounded-lg font-mono text-[11px] overflow-x-auto text-left max-h-56"
              >
                {provisionOutput.output}
              </pre>
            </details>
          )}
        </div>
      )}

      {/* One-time Ubuntu Setup Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs text-slate-700">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Terminal className="w-4 h-4 text-blue-700 shrink-0" />
            <span>فعال‌سازی صدور خودکار SSL از داخل پنل (فقط یک‌بار روی سرور اوبونتو)</span>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy(oneTimeCommand, 'دستور راه‌اندازی یک‌باره')}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>کپی دستور</span>
          </button>
        </div>

        <p className="leading-relaxed">
          برای امنیت سرور، برنامه به‌صورت پیش‌فرض دسترسی <code className="font-mono" dir="ltr">sudo</code> ندارد. پس از یک‌بار اجرای دستور زیر روی سرور اوبونتو (که فقط اسکریپت امن و اعتبارسنجی‌شده <code className="font-mono" dir="ltr">setup-domain-ssl.sh</code> را مجاز می‌کند)، دکمه «تنظیم خودکار Nginx و صدور SSL» در همین صفحه مستقیماً تنظیمات Nginx را می‌سازد و گواهی Let’s Encrypt را صادر و تمدید می‌کند:
        </p>

        <pre
          dir="ltr"
          className="p-3.5 bg-slate-900 text-slate-100 rounded-lg font-mono text-[11px] whitespace-pre-wrap break-all text-left leading-relaxed"
        >
          {oneTimeCommand}
        </pre>

        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2 text-[11px] text-slate-600 leading-relaxed">
          <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
          <span>
            پیش از صدور گواهی SSL مطمئن شوید رکورد A دامنه به آی‌پی عمومی سرور شما اشاره می‌کند و پورت‌های <strong className="font-mono">80</strong> و <strong className="font-mono">443</strong> در روتر یا فایروال (مثل Kerio) به این سرور فوروارد شده‌اند.
          </span>
        </div>
      </div>
    </div>
  );
};
