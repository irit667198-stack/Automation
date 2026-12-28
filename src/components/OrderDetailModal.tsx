import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Send,
  Truck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  canPerformStep,
  formatJalaliDateTime,
  formatToman,
  STATUS_LABELS_FA,
  STATUS_STEP_NUMBER,
  toPersianDigits,
  type FulfillmentType,
  type Order,
  type PaymentType,
  type UserPublic,
  type WorkflowStageConfig,
} from '../shared/workflow';
import { apiRequest } from '../utils/api';
import { resolvePublicCustomerBaseUrl } from '../shared/domainSsl';
import { OrderLineItemsTable } from './SepidarLookupFields';

interface OrderDetailModalProps {
  order: Order;
  stages: WorkflowStageConfig[];
  user: UserPublic;
  token: string;
  onClose: () => void;
  onUpdated: (order: Order) => void;
  onOpenPdf: (url: string, title: string) => void;
  onOpenPublicVerify: (publicToken: string) => void;
}

export const OrderDetailModal: React.FC<OrderDetailModalProps> = ({
  order,
  stages,
  user,
  token,
  onClose,
  onUpdated,
  onOpenPdf,
  onOpenPublicVerify,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Step 2: Manager review
  const [managerNotes, setManagerNotes] = useState('');
  // Step 3: Finance
  const [paymentType, setPaymentType] = useState<PaymentType>('CASH');
  const [paymentNotes, setPaymentNotes] = useState('');
  // Step 4: Sales rep confirm
  const [accountingChecked, setAccountingChecked] = useState(false);
  const [salesConfirmNotes, setSalesConfirmNotes] = useState('');
  // Step 5: Final manager approval
  const [finalNotes, setFinalNotes] = useState('');
  const [finalPdfFile, setFinalPdfFile] = useState<File | null>(null);
  // Step 7: Dispatcher
  const [dispatchNotes, setDispatchNotes] = useState('');
  // Step 8: Warehouse
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('SHIPPING');
  const [fulfillmentNotes, setFulfillmentNotes] = useState('');
  // Resubmit after reject
  const [resubmitDesc, setResubmitDesc] = useState(order.description);
  const [resubmitAmount, setResubmitAmount] = useState(String(order.totalAmount));
  const [resubmitPdf, setResubmitPdf] = useState<File | null>(null);

  const currentStepNum = STATUS_STEP_NUMBER[order.status] || 1;
  const activeStageConfig = stages.find((s) => s.stepNumber === currentStepNum);
  const [publicBaseUrl, setPublicBaseUrl] = useState(() =>
    resolvePublicCustomerBaseUrl({
      requestProto: window.location.protocol.replace(':', ''),
      requestHost: window.location.host,
    }),
  );

  React.useEffect(() => {
    let cancelled = false;
    apiRequest<{ publicBaseUrl?: string }>('/api/public/settings')
      .then((res) => {
        if (!cancelled && res.publicBaseUrl) {
          setPublicBaseUrl(res.publicBaseUrl.replace(/\/+$/, ''));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const publicUrl = `${publicBaseUrl}/verify-invoice/${order.publicToken}`;

  async function runJsonAction(endpoint: string, body: unknown, successText?: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ order?: Order; message?: string }>(endpoint, {
        method: 'POST',
        token,
        body,
      });
      if (res.order) onUpdated(res.order);
      if (successText || res.message) setNotice(successText || res.message || '');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleFinalApprove(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const fd = new FormData();
      if (finalNotes.trim()) fd.append('notes', finalNotes.trim());
      if (finalPdfFile) fd.append('finalInvoicePdf', finalPdfFile);
      const res = await apiRequest<{ order: Order }>(`/api/orders/${order.id}/final-approve`, {
        method: 'POST',
        token,
        body: fd,
        isFormData: true,
      });
      onUpdated(res.order);
      setNotice('فاکتور رسمی صادر و پیامک لینک تایید برای مشتری ارسال شد.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleResubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('description', resubmitDesc);
      fd.append('totalAmount', resubmitAmount);
      if (resubmitPdf) fd.append('proformaPdf', resubmitPdf);
      const res = await apiRequest<{ order: Order }>(`/api/orders/${order.id}/resubmit`, {
        method: 'POST',
        token,
        body: fd,
        isFormData: true,
      });
      onUpdated(res.order);
      setNotice('پیش‌فاکتور اصلاح‌شده مجدداً برای مدیر فروش ارسال گردید.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setNotice('لینک عمومی فاکتور در حافظه کپی شد.');
    } catch {
      setNotice(publicUrl);
    }
  }

  const orderedStages = [...stages].sort((a, b) => a.stepNumber - b.stepNumber);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`جزئیات سفارش ${order.orderCode}`}
        className="w-full max-w-5xl max-h-[92vh] bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900">پرونده سفارش {order.orderCode}</h2>
              {order.invoiceNumber && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-sm font-mono font-semibold text-emerald-700" dir="ltr">
                    {order.invoiceNumber}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              وضعیت فعلی: <span className="font-semibold text-slate-800">{STATUS_LABELS_FA[order.status]}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن جزئیات سفارش"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* 8-Step Stepper */}
          <div>
            <div className="text-xs font-semibold text-slate-500 mb-3">روند ۸ مرحله‌ای فروش تا انبار</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              {orderedStages.map((st) => {
                const isDone =
                  order.status === 'COMPLETED' ||
                  (order.status !== 'REJECTED_BY_SALES_MANAGER' && st.stepNumber < currentStepNum);
                const isCurrent =
                  order.status !== 'COMPLETED' && st.stepNumber === currentStepNum;
                return (
                  <div
                    key={st.stepKey}
                    className={`p-2.5 rounded-lg border text-right ${
                      isDone
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : isCurrent
                          ? 'bg-blue-50 border-blue-300 text-blue-950'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}
                  >
                    <div className="text-[11px] font-mono tabular-nums font-bold mb-1">
                      مرحله {toPersianDigits(st.stepNumber)}
                    </div>
                    <div className="text-[11px] font-semibold leading-snug">{st.title}</div>
                  </div>
                );
              })}
            </div>
            {activeStageConfig && (
              <p className="text-xs text-slate-600 mt-2.5">
                راهنمای مرحله جاری: {activeStageConfig.description}
              </p>
            )}
          </div>

          {/* Alerts */}
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {/* Core Details + PDF Buttons */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 border border-slate-200 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">مشخصات سفارش و مشتری</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-xs text-slate-500">نام مشتری / شرکت</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{order.customerName}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">شماره موبایل مشتری</div>
                  <div className="font-mono tabular-nums text-slate-900 mt-0.5 text-right" dir="ltr">
                    {order.customerMobile}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">مبلغ کل</div>
                  <div className="font-bold tabular-nums text-slate-900 mt-0.5">
                    {formatToman(order.totalAmount)} تومان
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">کارشناس فروش ثبت‌کننده</div>
                  <div className="text-slate-900 mt-0.5">{order.createdByName}</div>
                </div>
                {order.paymentType && (
                  <div className="sm:col-span-2 pt-2 border-t border-slate-100">
                    <div className="text-xs text-slate-500">وضعیت مالی و نحوه پرداخت</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {order.paymentType === 'CASH' ? 'نقدی' : 'چک'}
                      {order.paymentNotes ? ` — ${order.paymentNotes}` : ''}
                    </div>
                  </div>
                )}
                {order.fulfillmentType && (
                  <div className="sm:col-span-2 pt-2 border-t border-slate-100">
                    <div className="text-xs text-slate-500">تحویل انبار</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {order.fulfillmentType === 'SHIPPING' ? 'ارسال بار' : 'تحویل حضوری'}
                      {order.fulfillmentNotes ? ` — ${order.fulfillmentNotes}` : ''}
                    </div>
                  </div>
                )}
              </div>
              {order.lineItems && order.lineItems.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="text-xs font-semibold text-slate-700">اقلام سفارش</div>
                  <OrderLineItemsTable items={order.lineItems} totalAmount={order.totalAmount} />
                </div>
              )}
              {order.description && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs text-slate-500 mb-1">
                    {order.lineItems && order.lineItems.length > 0 ? 'توضیحات تکمیلی' : 'شرح سفارش'}
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{order.description}</p>
                </div>
              )}
            </div>

            {/* Documents & Customer Signature */}
            <div className="border border-slate-200 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">اسناد و امضای دیجیتال</h3>
              <div className="space-y-2.5">
                {order.proformaPdfUrl ? (
                  <button
                    type="button"
                    onClick={() => onOpenPdf(order.proformaPdfUrl, `پیش‌فاکتور ${order.orderCode}`)}
                    className="w-full py-2.5 px-3.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-blue-700" />
                    <span>مشاهده PDF پیش‌فاکتور</span>
                  </button>
                ) : (
                  <div className="w-full py-2.5 px-3.5 bg-slate-50 border border-dashed border-slate-200 text-slate-500 text-xs rounded-lg text-center">
                    فایل PDF پیش‌فاکتور بارگذاری نشده است.
                  </div>
                )}
                {order.finalInvoicePdfUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPdf(
                        order.finalInvoicePdfUrl!,
                        `فاکتور فروش ${order.invoiceNumber || order.orderCode}`,
                      )
                    }
                    className="w-full py-2.5 px-3.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FileText className="w-4 h-4" />
                    <span>مشاهده PDF فاکتور نهایی</span>
                  </button>
                )}
              </div>

              {order.customerSignatureUrl && (
                <div className="pt-3 border-t border-slate-200">
                  <div className="text-xs font-semibold text-slate-700 mb-2">امضای دیجیتال مشتری</div>
                  <div className="border border-slate-200 rounded-lg bg-slate-50 p-2">
                    <img
                      src={order.customerSignatureUrl}
                      alt={`امضای ${order.customerName}`}
                      className="w-full h-24 object-contain"
                    />
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1.5 space-y-0.5 tabular-nums">
                    <div>زمان ثبت: {formatJalaliDateTime(order.customerSignedAt)}</div>
                    {order.customerSignedIp && (
                      <div dir="ltr" className="text-right font-mono">
                        IP: {order.customerSignedIp}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Step Action Panels */}
          {canPerformStep(user, order, 'RESUBMIT_PROFORMA') && (
            <form onSubmit={handleResubmit} className="border border-amber-200 bg-amber-50/50 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-amber-900">اصلاح و ارسال مجدد پیش‌فاکتور</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="resubmit-amount" className="block text-xs font-medium text-slate-700 mb-1">
                    مبلغ اصلاح‌شده (تومان)
                  </label>
                  <input
                    id="resubmit-amount"
                    type="number"
                    required
                    value={resubmitAmount}
                    onChange={(e) => setResubmitAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="resubmit-pdf" className="block text-xs font-medium text-slate-700 mb-1">
                    فایل PDF جدید (اختیاری)
                  </label>
                  <input
                    id="resubmit-pdf"
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => setResubmitPdf(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-700"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="resubmit-desc" className="block text-xs font-medium text-slate-700 mb-1">
                  شرح اصلاحات
                </label>
                <textarea
                  id="resubmit-desc"
                  rows={2}
                  value={resubmitDesc}
                  onChange={(e) => setResubmitDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                ارسال مجدد به مدیر فروش
              </button>
            </form>
          )}

          {canPerformStep(user, order, 'MANAGER_APPROVE_PROFORMA') && (
            <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">مرحله ۲: بررسی پیش‌فاکتور توسط مدیر فروش</h3>
              <div>
                <label htmlFor="mgr-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  توضیحات / علت رد (در صورت رد کردن الزامی است)
                </label>
                <textarea
                  id="mgr-notes"
                  rows={2}
                  value={managerNotes}
                  onChange={(e) => setManagerNotes(e.target.value)}
                  placeholder="نظر یا علت برگشت پیش‌فاکتور را بنویسید..."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runJsonAction(
                      `/api/orders/${order.id}/manager-proforma`,
                      { decision: 'APPROVE', notes: managerNotes },
                      'پیش‌فاکتور تایید و به واحد مالی ارسال شد.',
                    )
                  }
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تایید پیش‌فاکتور و ارسال به مالی</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runJsonAction(
                      `/api/orders/${order.id}/manager-proforma`,
                      { decision: 'REJECT', notes: managerNotes },
                      'پیش‌فاکتور به کارشناس فروش برگشت داده شد.',
                    )
                  }
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                  <span>رد پیش‌فاکتور و برگشت</span>
                </button>
              </div>
            </div>
          )}

          {canPerformStep(user, order, 'FINANCE_APPROVE') && (
            <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">مرحله ۳: بررسی واحد مالی و تعیین نحوه تسویه</h3>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                  <input
                    type="radio"
                    name="paymentType"
                    checked={paymentType === 'CASH'}
                    onChange={() => setPaymentType('CASH')}
                  />
                  <span>نقدی (Cash)</span>
                </label>
                <label className="flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                  <input
                    type="radio"
                    name="paymentType"
                    checked={paymentType === 'CHECK'}
                    onChange={() => setPaymentType('CHECK')}
                  />
                  <span>چک (Check)</span>
                </label>
              </div>
              <div>
                <label htmlFor="finance-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  {paymentType === 'CHECK'
                    ? 'شماره چک، بانک و تاریخ سررسید (الزامی)'
                    : 'توضیحات مالی (اختیاری)'}
                </label>
                <input
                  id="finance-notes"
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder={paymentType === 'CHECK' ? 'مثلاً: چک صیادی شماره ۶۵۴۳۲۱ سررسید ۱۴۰۵/۰۵/۱۰' : 'مثلاً: واریز به حساب شرکت تایید شد'}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runJsonAction(
                    `/api/orders/${order.id}/finance`,
                    { paymentType, paymentNotes },
                    'تایید مالی ثبت و پرونده به کارشناس فروش ارجاع شد.',
                  )
                }
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                ثبت تایید مالی و ارجاع به کارشناس فروش
              </button>
            </div>
          )}

          {canPerformStep(user, order, 'SALES_CONFIRM_ACCOUNTING') && (
            <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">مرحله ۴: تایید نهایی کارشناس فروش و هماهنگی حسابداری</h3>
              <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={accountingChecked}
                  onChange={(e) => setAccountingChecked(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>هماهنگی نهایی مدارک و شرایط تسویه با واحد حسابداری انجام و تایید گردید.</span>
              </label>
              <div>
                <label htmlFor="sales-confirm-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  توضیحات تکمیلی (اختیاری)
                </label>
                <input
                  id="sales-confirm-notes"
                  type="text"
                  value={salesConfirmNotes}
                  onChange={(e) => setSalesConfirmNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                disabled={busy || !accountingChecked}
                onClick={() =>
                  void runJsonAction(
                    `/api/orders/${order.id}/sales-confirm`,
                    { confirmed: accountingChecked, notes: salesConfirmNotes },
                    'پرونده برای تایید نهایی مدیر فروش ارسال شد.',
                  )
                }
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                تایید و ارسال برای تایید نهایی مدیر فروش
              </button>
            </div>
          )}

          {canPerformStep(user, order, 'MANAGER_FINAL_APPROVE') && (
            <form onSubmit={handleFinalApprove} className="border border-blue-200 bg-blue-50/40 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">مرحله ۵: تایید نهایی مدیر فروش و صدور فاکتور رسمی</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="final-pdf-upload" className="block text-xs font-medium text-slate-700 mb-1">
                    آپلود PDF نهایی مهردار (اختیاری — در صورت خالی بودن روی پیش‌فاکتور مهر می‌خورد)
                  </label>
                  <input
                    id="final-pdf-upload"
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => setFinalPdfFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-700"
                  />
                </div>
                <div>
                  <label htmlFor="final-notes" className="block text-xs font-medium text-slate-700 mb-1">
                    یادداشت صدور فاکتور (اختیاری)
                  </label>
                  <input
                    id="final-notes"
                    type="text"
                    value={finalNotes}
                    onChange={(e) => setFinalNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                تایید نهایی، صدور شماره فاکتور و ارسال لینک به مشتری
              </button>
            </form>
          )}

          {order.status === 'READY_FOR_CUSTOMER' && (
            <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">مرحله ۶: لینک عمومی تایید و امضای دیجیتال مشتری</h3>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  readOnly
                  dir="ltr"
                  aria-label="لینک عمومی مشتری"
                  value={publicUrl}
                  className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg text-left"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>کپی لینک</span>
                </button>
                {canPerformStep(user, order, 'RESEND_CUSTOMER_SMS') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runJsonAction(`/api/orders/${order.id}/resend-sms`, {})}
                    className="px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>ارسال مجدد پیامک</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenPublicVerify(order.publicToken)}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>مشاهده صفحه مشتری</span>
                </button>
              </div>
            </div>
          )}

          {canPerformStep(user, order, 'DISPATCH_TO_WAREHOUSE') && (
            <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">مرحله ۷: ارسال به انبار توسط کاربر مجاز</h3>
              <div>
                <label htmlFor="dispatch-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  دستور ارسال / توضیحات برای انبار (اختیاری)
                </label>
                <input
                  id="dispatch-notes"
                  type="text"
                  value={dispatchNotes}
                  onChange={(e) => setDispatchNotes(e.target.value)}
                  placeholder="مثلاً: بسته‌بندی و آماده‌سازی جهت ارسال فوری"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runJsonAction(
                    `/api/orders/${order.id}/dispatch-warehouse`,
                    { notes: dispatchNotes },
                    'سفارش به واحد انبار ارسال شد.',
                  )
                }
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                <span>ارسال به انبار</span>
              </button>
            </div>
          )}

          {canPerformStep(user, order, 'WAREHOUSE_FULFILL') && (
            <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">مرحله ۸: اقدام واحد انبار و تکمیل سفارش</h3>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                  <input
                    type="radio"
                    name="fulfillmentType"
                    checked={fulfillmentType === 'SHIPPING'}
                    onChange={() => setFulfillmentType('SHIPPING')}
                  />
                  <span>ارسال بار (باربری / پیک)</span>
                </label>
                <label className="flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                  <input
                    type="radio"
                    name="fulfillmentType"
                    checked={fulfillmentType === 'IN_PERSON'}
                    onChange={() => setFulfillmentType('IN_PERSON')}
                  />
                  <span>تحویل حضوری</span>
                </label>
              </div>
              <div>
                <label htmlFor="warehouse-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  {fulfillmentType === 'SHIPPING'
                    ? 'مشخصات راننده / شماره بارنامه (الزامی)'
                    : 'نام تحویل‌گیرنده / توضیحات (اختیاری)'}
                </label>
                <input
                  id="warehouse-notes"
                  type="text"
                  value={fulfillmentNotes}
                  onChange={(e) => setFulfillmentNotes(e.target.value)}
                  placeholder={fulfillmentType === 'SHIPPING' ? 'مثلاً: راننده آقای محمدی - بارنامه ۹۸۲۴۱' : 'مثلاً: تحویل حضوری به نماینده شرکت'}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runJsonAction(
                    `/api/orders/${order.id}/warehouse-fulfill`,
                    { fulfillmentType, fulfillmentNotes },
                    'سفارش در انبار تکمیل و پیامک اطلاع‌رسانی ارسال شد.',
                  )
                }
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Truck className="w-4 h-4" />
                <span>ثبت تحویل و تکمیل نهایی سفارش</span>
              </button>
            </div>
          )}

          {/* Audit Timeline */}
          <div className="border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-4">تاریخچه و لاگ ممیزی گردش کار</h3>
            <div className="space-y-3">
              {(order.auditLogs || []).map((log) => (
                <div
                  key={log.id}
                  className="pb-3 border-b border-slate-100 last:border-0 last:pb-0 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      {log.action}
                      <span className="font-normal text-slate-500">
                        {' '}
                        · {log.actorName} ({log.actorRole})
                      </span>
                    </div>
                    {log.notes && <p className="text-xs text-slate-600 mt-1">{log.notes}</p>}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums shrink-0">
                    {formatJalaliDateTime(log.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
