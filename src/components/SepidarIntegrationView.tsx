import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Package,
  PlugZap,
  RefreshCw,
  Save,
  Search,
  Settings,
  Users,
  Warehouse,
} from 'lucide-react';
import type {
  SepidarAmountUnit,
  SepidarCustomer,
  SepidarInvoice,
  SepidarItem,
  SepidarPublicSettings,
  SepidarQuotation,
  SepidarStock,
} from '../shared/sepidar';
import { formatJalaliDateTime, toPersianDigits } from '../shared/workflow';
import { apiRequest } from '../utils/api';

type SepidarSubTab = 'customers' | 'items' | 'quotations' | 'invoices' | 'stocks' | 'settings';

interface SepidarIntegrationViewProps {
  token: string;
  isAdmin: boolean;
  standalone?: boolean;
}

function formatMoney(value: number | null | undefined, unit: SepidarAmountUnit): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const formatted = Math.round(Number(value)).toLocaleString('fa-IR');
  return `${formatted} ${unit === 'TOMAN' ? 'تومان' : 'ریال'}`;
}

export const SepidarIntegrationView: React.FC<SepidarIntegrationViewProps> = ({
  token,
  isAdmin,
  standalone = false,
}) => {
  const [subTab, setSubTab] = useState<SepidarSubTab>(isAdmin ? 'settings' : 'customers');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [statusInfo, setStatusInfo] = useState<{
    enabled: boolean;
    isRegistered: boolean;
    amountUnit: SepidarAmountUnit;
    lastSyncAt: string | null;
    lastError: string | null;
  } | null>(null);

  const [customers, setCustomers] = useState<SepidarCustomer[]>([]);
  const [items, setItems] = useState<SepidarItem[]>([]);
  const [quotations, setQuotations] = useState<SepidarQuotation[]>([]);
  const [invoices, setInvoices] = useState<SepidarInvoice[]>([]);
  const [stocks, setStocks] = useState<SepidarStock[]>([]);

  // Admin settings state
  const [settings, setSettings] = useState<SepidarPublicSettings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [baseUrl, setBaseUrl] = useState('http://192.168.6.12:7373');
  const [serial, setSerial] = useState('');
  const [generationVersion, setGenerationVersion] = useState('110');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [amountUnit, setAmountUnit] = useState<SepidarAmountUnit>('RIAL');
  const [settingsBusy, setSettingsBusy] = useState(false);

  const syncFormFromPublic = (s: SepidarPublicSettings) => {
    setSettings(s);
    setEnabled(s.enabled);
    setBaseUrl(s.baseUrl);
    setGenerationVersion(s.generationVersion || '110');
    setUsername(s.username);
    setAmountUnit(s.amountUnit);
    setStatusInfo({
      enabled: s.enabled,
      isRegistered: s.isRegistered,
      amountUnit: s.amountUnit,
      lastSyncAt: s.lastSyncAt,
      lastError: s.lastError,
    });
  };

  const loadInitialStatus = useCallback(async () => {
    try {
      if (isAdmin) {
        const res = await apiRequest<{ settings: SepidarPublicSettings }>('/api/admin/sepidar/settings', { token });
        syncFormFromPublic(res.settings);
        if (res.settings.enabled && res.settings.isRegistered) {
          setSubTab((prev) => (prev === 'settings' ? 'customers' : prev));
        }
      } else {
        const res = await apiRequest<{
          enabled: boolean;
          isRegistered: boolean;
          amountUnit: SepidarAmountUnit;
          lastSyncAt: string | null;
          lastError: string | null;
        }>('/api/sepidar/status', { token });
        setStatusInfo(res);
        setAmountUnit(res.amountUnit);
      }
    } catch {
      // ignore initial status error
    }
  }, [token, isAdmin]);

  useEffect(() => {
    void loadInitialStatus();
  }, [loadInitialStatus]);

  const loadTabData = useCallback(
    async (tab: SepidarSubTab, forceRefresh = false) => {
      if (tab === 'settings') return;
      if (statusInfo && (!statusInfo.enabled || !statusInfo.isRegistered)) return;
      setBusy(true);
      setBanner(null);
      try {
        const params = new URLSearchParams();
        if (forceRefresh) params.set('refresh', '1');
        if (search.trim() && tab !== 'stocks') params.set('q', search.trim());
        const qs = params.toString() ? `?${params.toString()}` : '';

        if (tab === 'customers') {
          const res = await apiRequest<{ customers: SepidarCustomer[] }>(`/api/sepidar/customers${qs}`, { token });
          setCustomers(res.customers);
        } else if (tab === 'items') {
          const res = await apiRequest<{ items: SepidarItem[] }>(`/api/sepidar/items${qs}`, { token });
          setItems(res.items);
        } else if (tab === 'quotations') {
          const res = await apiRequest<{ quotations: SepidarQuotation[] }>(`/api/sepidar/quotations${qs}`, { token });
          setQuotations(res.quotations);
        } else if (tab === 'invoices') {
          const res = await apiRequest<{ invoices: SepidarInvoice[] }>(`/api/sepidar/invoices${qs}`, { token });
          setInvoices(res.invoices);
        } else if (tab === 'stocks') {
          const res = await apiRequest<{ stocks: SepidarStock[] }>(`/api/sepidar/stocks${qs}`, { token });
          setStocks(res.stocks);
        }
      } catch (err) {
        setBanner({ type: 'error', text: (err as Error).message });
      } finally {
        setBusy(false);
      }
    },
    [token, search, statusInfo],
  );

  useEffect(() => {
    if (subTab === 'settings') return;
    if (!statusInfo?.enabled || !statusInfo?.isRegistered) return;
    void loadTabData(subTab, false);
  }, [subTab, statusInfo?.enabled, statusInfo?.isRegistered, loadTabData]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSettingsBusy(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ settings: SepidarPublicSettings }>('/api/admin/sepidar/settings', {
        method: 'PUT',
        token,
        body: {
          enabled,
          baseUrl: baseUrl.trim(),
          serial: serial.trim() || undefined,
          generationVersion: generationVersion.trim() || '110',
          username: username.trim(),
          password: password || undefined,
          amountUnit,
        },
      });
      syncFormFromPublic(res.settings);
      setSerial('');
      setPassword('');
      setBanner({ type: 'ok', text: 'تنظیمات اتصال سپیدار ذخیره شد.' });
    } catch (err) {
      setBanner({ type: 'error', text: (err as Error).message });
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleRegisterDevice() {
    setSettingsBusy(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ message: string; settings: SepidarPublicSettings }>(
        '/api/admin/sepidar/register',
        { method: 'POST', token },
      );
      syncFormFromPublic(res.settings);
      setBanner({ type: 'ok', text: res.message });
    } catch (err) {
      setBanner({ type: 'error', text: (err as Error).message });
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleTestConnection() {
    setSettingsBusy(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ message: string; settings: SepidarPublicSettings }>(
        '/api/admin/sepidar/test',
        { method: 'POST', token },
      );
      syncFormFromPublic(res.settings);
      setBanner({ type: 'ok', text: res.message });
    } catch (err) {
      setBanner({ type: 'error', text: (err as Error).message });
    } finally {
      setSettingsBusy(false);
    }
  }

  const tabs: { id: SepidarSubTab; label: string; icon: React.ReactNode; adminOnly?: boolean }[] = [
    { id: 'customers', label: 'مشتریان', icon: <Users className="w-4 h-4" /> },
    { id: 'items', label: 'کالا، قیمت و موجودی', icon: <Package className="w-4 h-4" /> },
    { id: 'quotations', label: 'پیش‌فاکتورها', icon: <FileText className="w-4 h-4" /> },
    { id: 'invoices', label: 'فاکتورهای فروش', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: 'stocks', label: 'انبارها', icon: <Warehouse className="w-4 h-4" /> },
    { id: 'settings', label: 'تنظیمات اتصال', icon: <Settings className="w-4 h-4" />, adminOnly: true },
  ];

  const isConnectedReady = Boolean(statusInfo?.enabled && statusInfo?.isRegistered);
  const currentUnit = statusInfo?.amountUnit || amountUnit;

  return (
    <div className="space-y-5">
      {standalone && (
        <div>
          <h1 className="text-xl font-bold text-slate-900">اطلاعات حسابداری سپیدار</h1>
          <p className="text-xs text-slate-500 mt-1">
            مشاهده زنده مشتریان، کالاها، قیمت فروش، موجودی انبارها، پیش‌فاکتورها و فاکتورهای فروش از سرور سپیدار
          </p>
        </div>
      )}

      {/* Status Row */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isConnectedReady ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
          />
          <span className="font-semibold text-slate-800">
            {isConnectedReady
              ? 'اتصال به وب‌سرویس سپیدار آماده است'
              : statusInfo?.enabled
                ? 'دستگاه سپیدار هنوز ثبت (Register) نشده است'
                : 'اتصال به سپیدار هنوز فعال نشده است'}
          </span>
          {statusInfo?.lastSyncAt && (
            <span className="text-slate-400">
              · آخرین دریافت: {formatJalaliDateTime(statusInfo.lastSyncAt)}
            </span>
          )}
        </div>
        {isConnectedReady && subTab !== 'settings' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadTabData(subTab, true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            بروزرسانی از سپیدار
          </button>
        )}
      </div>

      {/* Sub Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto max-w-full">
        {tabs
          .filter((t) => !t.adminOnly || isAdmin)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSubTab(t.id);
                setBanner(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
      </div>

      {banner && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {banner.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="leading-6">{banner.text}</span>
        </div>
      )}

      {/* Not Configured Guard for Data Tabs */}
      {subTab !== 'settings' && !isConnectedReady && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <PlugZap className="w-9 h-9 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-800">ارتباط با سپیدار هنوز تکمیل نشده است</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-6">
            {isAdmin
              ? 'از تب «تنظیمات اتصال»، آدرس سرور (192.168.6.12:7373)، سریال ۸ رقمی دستگاه و کاربر سپیدار را وارد کرده، دکمه «ثبت دستگاه» و سپس «تست اتصال» را بزنید.'
              : 'لطفاً از مدیر سیستم بخواهید اتصال سامانه به سرور حسابداری سپیدار را در پنل مدیریت فعال و ثبت کند.'}
          </p>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('settings')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              رفتن به تنظیمات اتصال سپیدار
            </button>
          )}
        </div>
      )}

      {/* Search bar for data tabs */}
      {subTab !== 'settings' && subTab !== 'stocks' && isConnectedReady && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadTabData(subTab, false);
          }}
          className="flex items-center gap-2 max-w-md"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو بر اساس نام، کد یا شماره..."
              className="w-full pr-9 pl-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
          >
            جستجو
          </button>
        </form>
      )}

      {/* Customers Table */}
      {subTab === 'customers' && isConnectedReady && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">کد</th>
                  <th className="px-4 py-3 font-semibold">نام مشتری</th>
                  <th className="px-4 py-3 font-semibold">تلفن / موبایل</th>
                  <th className="px-4 py-3 font-semibold">کد ملی / اقتصادی</th>
                  <th className="px-4 py-3 font-semibold">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {busy ? (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">در حال دریافت مشتریان از سپیدار...</td></tr>
                ) : customers.length === 0 ? (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">مشتری‌ای یافت نشد.</td></tr>
                ) : (
                  customers.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-slate-600">{c.code || toPersianDigits(c.id)}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{c.title}</td>
                      <td className="px-4 py-3 font-mono text-slate-600" dir="ltr">
                        {[c.mobile, c.phoneNumber].filter(Boolean).join(' / ') || '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-500" dir="ltr">
                        {[c.nationalId, c.economicCode].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span className={c.isActive ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                          {c.isActive ? 'فعال' : 'غیرفعال'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Items, Prices & Inventory Table */}
      {subTab === 'items' && isConnectedReady && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">کد کالا</th>
                  <th className="px-4 py-3 font-semibold">عنوان کالا</th>
                  <th className="px-4 py-3 font-semibold">قیمت فروش</th>
                  <th className="px-4 py-3 font-semibold">موجودی کل</th>
                  <th className="px-4 py-3 font-semibold">تفکیک انبارها</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {busy ? (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">در حال دریافت کالاها، قیمت و موجودی از سپیدار...</td></tr>
                ) : items.length === 0 ? (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">کالایی یافت نشد.</td></tr>
                ) : (
                  items.map((it) => (
                    <tr key={it.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-slate-600">{it.code || toPersianDigits(it.id)}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{it.title}</td>
                      <td className="px-4 py-3 font-medium text-slate-800 whitespace-nowrap">
                        {formatMoney(it.price, currentUnit)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={it.totalInventory > 0 ? 'text-emerald-700 font-bold' : 'text-rose-600 font-semibold'}>
                          {toPersianDigits(it.totalInventory)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {it.stockBreakdown.length > 0
                          ? it.stockBreakdown.map((b) => `${b.stockTitle}: ${toPersianDigits(b.quantity)}`).join(' · ')
                          : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quotations Table */}
      {subTab === 'quotations' && isConnectedReady && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">شماره</th>
                  <th className="px-4 py-3 font-semibold">تاریخ</th>
                  <th className="px-4 py-3 font-semibold">مشتری</th>
                  <th className="px-4 py-3 font-semibold">مبلغ خالص</th>
                  <th className="px-4 py-3 font-semibold">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {busy ? (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">در حال دریافت پیش‌فاکتورها از سپیدار...</td></tr>
                ) : quotations.length === 0 ? (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">پیش‌فاکتوری یافت نشد.</td></tr>
                ) : (
                  quotations.map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">{q.number}</td>
                      <td className="px-4 py-3 text-slate-500" dir="ltr">{q.date ? q.date.slice(0, 10) : '—'}</td>
                      <td className="px-4 py-3 font-medium text-slate-800">{q.customerTitle}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">{formatMoney(q.netPrice, currentUnit)}</td>
                      <td className="px-4 py-3">
                        <span className={q.isClosed ? 'text-slate-500' : 'text-blue-700 font-medium'}>
                          {q.isClosed ? 'خاتمه‌یافته' : 'باز'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Invoices Table */}
      {subTab === 'invoices' && isConnectedReady && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">شماره فاکتور</th>
                  <th className="px-4 py-3 font-semibold">تاریخ</th>
                  <th className="px-4 py-3 font-semibold">مشتری</th>
                  <th className="px-4 py-3 font-semibold">تخفیف / مالیات</th>
                  <th className="px-4 py-3 font-semibold">مبلغ خالص</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {busy ? (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">در حال دریافت فاکتورها از سپیدار...</td></tr>
                ) : invoices.length === 0 ? (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">فاکتوری یافت نشد.</td></tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">{inv.number}</td>
                      <td className="px-4 py-3 text-slate-500" dir="ltr">{inv.date ? inv.date.slice(0, 10) : '—'}</td>
                      <td className="px-4 py-3 font-medium text-slate-800">{inv.customerTitle}</td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                        {formatMoney(inv.discount, currentUnit)} / {formatMoney(inv.tax, currentUnit)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-emerald-700 whitespace-nowrap">
                        {formatMoney(inv.netPrice, currentUnit)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stocks Table */}
      {subTab === 'stocks' && isConnectedReady && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">کد انبار</th>
                  <th className="px-4 py-3 font-semibold">نام انبار</th>
                  <th className="px-4 py-3 font-semibold">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {busy ? (
                  <tr><td colSpan={3} className="py-10 text-center text-slate-400">در حال دریافت انبارها از سپیدار...</td></tr>
                ) : stocks.length === 0 ? (
                  <tr><td colSpan={3} className="py-10 text-center text-slate-400">انباری یافت نشد.</td></tr>
                ) : (
                  stocks.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-slate-600">{st.code || toPersianDigits(st.id)}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{st.title}</td>
                      <td className="px-4 py-3">
                        <span className={st.isActive ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                          {st.isActive ? 'فعال' : 'غیرفعال'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Admin Settings Tab */}
      {subTab === 'settings' && isAdmin && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 max-w-3xl">
          <div>
            <h2 className="text-sm font-bold text-slate-900">تنظیمات اتصال مستقیم به سرور سپیدار</h2>
            <p className="text-xs text-slate-500 mt-1 leading-6">
              چون هر دو سرور در یک شبکه داخلی هستند، اتصال به‌صورت مستقیم روی آدرس شبکه برقرار می‌شود. پس از ذخیره تنظیمات، یک‌بار دکمه <strong>«ثبت دستگاه»</strong> و سپس <strong>«تست اتصال زنده»</strong> را بزنید.
            </p>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-500"
            />
            فعال‌سازی اتصال سپیدار
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">آدرس وب‌سرویس سپیدار</label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                dir="ltr"
                placeholder="http://192.168.6.12:7373"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                سریال ۸ کاراکتری دستگاه {settings?.hasSerial && `(فعلی: ${settings.serialMasked})`}
              </label>
              <input
                type="text"
                value={serial}
                onChange={(e) => setSerial(e.target.value)}
                dir="ltr"
                placeholder={settings?.hasSerial ? '••••••••' : '1024A5B8'}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">نام کاربری اختصاصی سپیدار</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                dir="ltr"
                placeholder="api_user"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                رمز عبور سپیدار {settings?.hasPassword && '(ذخیره شده)'}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                dir="ltr"
                placeholder="••••••••"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">نسخه API (GenerationVersion)</label>
              <input
                type="text"
                value={generationVersion}
                onChange={(e) => setGenerationVersion(e.target.value)}
                dir="ltr"
                placeholder="110"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">واحد نمایش مبالغ سپیدار</label>
              <select
                value={amountUnit}
                onChange={(e) => setAmountUnit(e.target.value === 'TOMAN' ? 'TOMAN' : 'RIAL')}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="RIAL">ریال (پیش‌فرض سپیدار)</option>
                <option value="TOMAN">تومان</option>
              </select>
            </div>
          </div>

          {settings?.lastError && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
              آخرین خطا: {settings.lastError}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={settingsBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              ۱. ذخیره تنظیمات
            </button>

            <button
              type="button"
              disabled={settingsBusy || !settings?.hasSerial}
              onClick={() => void handleRegisterDevice()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" />
              ۲. ثبت دستگاه در سپیدار (Register)
            </button>

            <button
              type="button"
              disabled={settingsBusy || !settings?.isRegistered || !settings?.enabled}
              onClick={() => void handleTestConnection()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <PlugZap className="w-3.5 h-3.5" />
              ۳. تست اتصال زنده
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
