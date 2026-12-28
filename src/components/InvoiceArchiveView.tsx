import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  filterInvoiceReportRows,
  generateInvoicesCsv,
  smsStatusLabelFa,
  type InvoiceArchiveFilter,
  type InvoiceReportRow,
  type InvoiceReportSummary,
} from '../shared/invoiceArchive';
import {
  formatJalaliDateTime,
  formatToman,
  STATUS_LABELS_FA,
  toPersianDigits,
  type Order,
  type SmsLog,
  type UserPublic,
  type WorkflowStageConfig,
} from '../shared/workflow';
import { apiRequest } from '../utils/api';
import { resolvePublicCustomerBaseUrl } from '../shared/domainSsl';
import { OrderDetailModal } from './OrderDetailModal';
import { PdfViewerModal } from './PdfViewerModal';

interface SalesRepOption {
  id: number;
  fullName: string;
}

interface InvoicesReportResponse {
  rows: InvoiceReportRow[];
  summary: InvoiceReportSummary;
  salesReps: SalesRepOption[];
  stages: WorkflowStageConfig[];
}

interface InvoiceArchiveViewProps {
  token: string;
  user: UserPublic;
  standalone?: boolean;
  onOrderUpdated?: (order: Order) => void;
  onOpenPublicVerify: (publicToken: string) => void;
}

const FILTER_TABS: { id: InvoiceArchiveFilter; label: string }[] = [
  { id: 'ALL', label: 'همه پرونده‌ها' },
  { id: 'FINALIZED', label: 'نهایی‌شده و ارسال‌شده' },
  { id: 'SENT_AWAITING_SIGN', label: 'منتظر امضای مشتری' },
  { id: 'COMPLETED', label: 'تکمیل و تحویل‌شده' },
  { id: 'NOT_FINALIZED', label: 'نهایی‌نشده (در جریان)' },
  { id: 'REJECTED', label: 'ردشده / متوقف‌شده' },
];

function smsToneClass(status: SmsLog['status'] | null): string {
  if (status === 'SENT') return 'text-emerald-700';
  if (status === 'SENT_TEST') return 'text-blue-700';
  if (status === 'FAILED') return 'text-red-700';
  return 'text-slate-500';
}

function categoryToneClass(category: InvoiceReportRow['category']): string {
  switch (category) {
    case 'COMPLETED':
      return 'text-emerald-700';
    case 'FINALIZED_IN_PROGRESS':
      return 'text-blue-700';
    case 'REJECTED':
      return 'text-red-700';
    case 'NOT_FINALIZED':
    default:
      return 'text-amber-700';
  }
}

export const InvoiceArchiveView: React.FC<InvoiceArchiveViewProps> = ({
  token,
  user,
  standalone = false,
  onOrderUpdated,
  onOpenPublicVerify,
}) => {
  const [rows, setRows] = useState<InvoiceReportRow[]>([]);
  const [summary, setSummary] = useState<InvoiceReportSummary>({
    totalCount: 0,
    totalAmount: 0,
    finalizedCount: 0,
    finalizedAmount: 0,
    sentAwaitingSignCount: 0,
    completedCount: 0,
    completedAmount: 0,
    notFinalizedCount: 0,
    notFinalizedAmount: 0,
    rejectedCount: 0,
    failedCustomerSmsCount: 0,
  });
  const [salesReps, setSalesReps] = useState<SalesRepOption[]>([]);
  const [stages, setStages] = useState<WorkflowStageConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [filter, setFilter] = useState<InvoiceArchiveFilter>('ALL');
  const [search, setSearch] = useState('');
  const [selectedSalesRepId, setSelectedSalesRepId] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [pdfModal, setPdfModal] = useState<{ url: string; title: string } | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<InvoicesReportResponse>('/api/admin/invoices-report', { token });
      setRows(res.rows);
      setSummary(res.summary);
      setSalesReps(res.salesReps);
      setStages(res.stages);
    } catch (err) {
      setError((err as Error).message || 'خطا در دریافت گزارش فاکتورها.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const filteredRows = useMemo(
    () =>
      filterInvoiceReportRows(rows, {
        filter,
        query: search,
        salesRepId: selectedSalesRepId ? Number(selectedSalesRepId) : null,
      }),
    [rows, filter, search, selectedSalesRepId],
  );

  const selectedOrder = useMemo(
    () => rows.find((r) => r.order.id === selectedOrderId)?.order || null,
    [rows, selectedOrderId],
  );

  function countForTab(tabId: InvoiceArchiveFilter): number {
    switch (tabId) {
      case 'FINALIZED':
        return summary.finalizedCount;
      case 'SENT_AWAITING_SIGN':
        return summary.sentAwaitingSignCount;
      case 'COMPLETED':
        return summary.completedCount;
      case 'NOT_FINALIZED':
        return Math.max(0, summary.notFinalizedCount - summary.rejectedCount);
      case 'REJECTED':
        return summary.rejectedCount;
      case 'ALL':
      default:
        return summary.totalCount;
    }
  }

  function handleExportCsv() {
    const csv = generateInvoicesCsv(filteredRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `invoices-report-${dateTag}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice('فایل گزارش CSV با موفقیت آماده و دانلود شد.');
  }

  async function handleCopyCustomerLink(publicToken: string) {
    let base = resolvePublicCustomerBaseUrl({
      requestProto: window.location.protocol.replace(':', ''),
      requestHost: window.location.host,
    });
    try {
      const res = await apiRequest<{ publicBaseUrl?: string }>('/api/public/settings');
      if (res.publicBaseUrl) base = res.publicBaseUrl.replace(/\/+$/, '');
    } catch {
      // Keep resolved public fallback
    }
    const url = `${base}/verify-invoice/${publicToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice('لینک عمومی فاکتور مشتری در حافظه کپی شد.');
    } catch {
      setNotice(url);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          {standalone ? (
            <h1 className="text-xl font-bold text-slate-900">بایگانی و نظارت جامع فاکتورها</h1>
          ) : (
            <h2 className="text-sm font-bold text-slate-900">بایگانی و نظارت جامع فاکتورها</h2>
          )}
          <p className="text-xs text-slate-500 mt-1">
            مشاهده تمام فاکتورهای نهایی‌شده و ارسال‌شده به همراه وضعیت پیامک مشتری، و بررسی سفارش‌های نهایی‌نشده یا ردشده با علت توقف
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadReport()}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>بروزرسانی</span>
          </button>
          <button
            type="button"
            disabled={filteredRows.length === 0}
            onClick={handleExportCsv}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>خروجی CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* 4-Column KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">کل پرونده‌ها و فاکتورها</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {toPersianDigits(summary.totalCount)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums mt-1">
            مجموع: {formatToman(summary.totalAmount)} تومان
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">نهایی‌شده و ارسال‌شده</div>
          <div className="text-2xl font-bold text-blue-700 tabular-nums mt-1">
            {toPersianDigits(summary.finalizedCount)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums mt-1">
            {formatToman(summary.finalizedAmount)} تومان · {toPersianDigits(summary.sentAwaitingSignCount)} منتظر امضا
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">تکمیل و تحویل‌شده</div>
          <div className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
            {toPersianDigits(summary.completedCount)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums mt-1">
            مجموع: {formatToman(summary.completedAmount)} تومان
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">نهایی‌نشده (شامل ردشده)</div>
          <div className="text-2xl font-bold text-amber-700 tabular-nums mt-1">
            {toPersianDigits(summary.notFinalizedCount)}
          </div>
          <div className="text-[11px] tabular-nums mt-1 flex items-center gap-1.5 flex-wrap">
            <span className="text-slate-500">{formatToman(summary.notFinalizedAmount)} تومان</span>
            {summary.rejectedCount > 0 && (
              <span className="text-red-700 font-semibold">
                · {toPersianDigits(summary.rejectedCount)} ردشده
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Warning banner when customer SMS failed */}
      {summary.failedCustomerSmsCount > 0 && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            برای {toPersianDigits(summary.failedCustomerSmsCount)} فاکتور نهایی‌شده، آخرین تلاش ارسال پیامک لینک مشتری با خطا مواجه شده است.
          </span>
        </div>
      )}

      {/* Filters + Table Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="جستجو در بایگانی فاکتورها"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجو بر اساس کد سفارش، شماره فاکتور، نام مشتری، موبایل، کارشناس یا علت رد..."
                className="w-full pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:w-56">
              <label htmlFor="archive-salesrep-filter" className="sr-only">
                فیلتر بر اساس کارشناس فروش
              </label>
              <select
                id="archive-salesrep-filter"
                value={selectedSalesRepId}
                onChange={(e) => setSelectedSalesRepId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="">همه کارشناسان فروش</option>
                {salesReps.map((rep) => (
                  <option key={rep.id} value={String(rep.id)}>
                    {rep.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="فیلتر وضعیت فاکتورها"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
          >
            {FILTER_TABS.map((tab) => {
              const isActive = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="text-[11px] tabular-nums text-slate-500">
                    ({toPersianDigits(countForTab(tab.id))})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <div className="p-8 space-y-3">
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            هیچ فاکتور یا پیش‌فاکتوری با این فیلتر یافت نشد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                  <th className="py-3 px-3 whitespace-nowrap">کد / شماره فاکتور</th>
                  <th className="py-3 px-3 whitespace-nowrap">مشتری و کارشناس فروش</th>
                  <th className="py-3 px-3 whitespace-nowrap">مبلغ (تومان)</th>
                  <th className="py-3 px-3 min-w-[190px]">وضعیت و علت / مرحله</th>
                  <th className="py-3 px-3 whitespace-nowrap">پیامک مشتری</th>
                  <th className="py-3 px-3 whitespace-nowrap">بروزرسانی</th>
                  <th className="py-3 px-3 text-left whitespace-nowrap">اسناد و مشاهده</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row) => {
                  const o = row.order;
                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums" dir="ltr">
                          {o.orderCode}
                        </div>
                        {o.invoiceNumber ? (
                          <div className="text-[11px] font-mono text-emerald-700 tabular-nums mt-0.5" dir="ltr">
                            {o.invoiceNumber}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400 mt-0.5">بدون شماره فاکتور</div>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{o.customerName}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5" dir="ltr">
                          {o.customerMobile}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          ثبت: {o.createdByName}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap font-bold tabular-nums text-slate-900">
                        {formatToman(o.totalAmount)}
                      </td>

                      <td className="py-3 px-3">
                        <div className={`font-semibold ${categoryToneClass(row.category)}`}>
                          {row.isFinalized ? 'نهایی‌شده' : 'نهایی‌نشده'} · {STATUS_LABELS_FA[o.status]}
                        </div>
                        <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                          {row.reasonLabel}
                        </p>
                        {o.customerSignedAt && (
                          <div className="text-[11px] text-emerald-700 mt-1 tabular-nums">
                            امضای مشتری: {formatJalaliDateTime(o.customerSignedAt)}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className={`font-semibold ${smsToneClass(row.smsSummary.customerSmsStatus)}`}>
                          {smsStatusLabelFa(row.smsSummary.customerSmsStatus)}
                        </div>
                        {row.smsSummary.customerSmsAt && (
                          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                            {formatJalaliDateTime(row.smsSummary.customerSmsAt)}
                          </div>
                        )}
                        {row.smsSummary.totalSmsCount > 0 && (
                          <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                            کل پیامک‌ها: {toPersianDigits(row.smsSummary.totalSmsCount)}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap text-[11px] text-slate-500 tabular-nums">
                        {formatJalaliDateTime(o.updatedAt)}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap text-left">
                        <div className="inline-flex items-center gap-1.5 flex-nowrap justify-end">
                          {o.proformaPdfUrl && (
                            <button
                              type="button"
                              onClick={() => setPdfModal({ url: o.proformaPdfUrl, title: `پیش‌فاکتور ${o.orderCode}` })}
                              title="مشاهده پیش‌فاکتور"
                              aria-label={`پیش‌فاکتور ${o.orderCode}`}
                              className="p-1.5 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {o.finalInvoicePdfUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setPdfModal({
                                  url: o.finalInvoicePdfUrl!,
                                  title: `فاکتور نهایی ${o.invoiceNumber || o.orderCode}`,
                                })
                              }
                              title="مشاهده فاکتور نهایی"
                              aria-label={`فاکتور نهایی ${o.orderCode}`}
                              className="p-1.5 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {row.isFinalized && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleCopyCustomerLink(o.publicToken)}
                                title="کپی لینک مشتری"
                                aria-label={`کپی لینک فاکتور ${o.orderCode}`}
                                className="p-1.5 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenPublicVerify(o.publicToken)}
                                title="مشاهده صفحه فاکتور مشتری"
                                aria-label={`مشاهده صفحه مشتری ${o.orderCode}`}
                                className="p-1.5 text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedOrderId(o.id)}
                            aria-label={`جزئیات سفارش ${o.orderCode}`}
                            className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 bg-slate-100 hover:bg-blue-700 hover:text-white rounded transition-colors inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>جزئیات</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Order Detail Modal (Read-only for INVOICE_AUDITOR, actionable for authorized roles) */}
      {selectedOrder && (
        <OrderDetailModal
          order={selectedOrder}
          stages={stages}
          user={user}
          token={token}
          onClose={() => setSelectedOrderId(null)}
          onUpdated={(updated) => {
            onOrderUpdated?.(updated);
            void loadReport();
          }}
          onOpenPdf={(url, title) => setPdfModal({ url, title })}
          onOpenPublicVerify={onOpenPublicVerify}
        />
      )}

      {/* PDF Viewer Modal */}
      {pdfModal && (
        <PdfViewerModal
          url={pdfModal.url}
          title={pdfModal.title}
          onClose={() => setPdfModal(null)}
        />
      )}
    </div>
  );
};
