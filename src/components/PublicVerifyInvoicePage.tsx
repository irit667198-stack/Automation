import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eraser,
  FileText,
  PenTool,
  ArrowRight,
} from 'lucide-react';
import {
  formatJalaliDateTime,
  formatToman,
  STATUS_LABELS_FA,
  type OrderLineItem,
  type OrderStatus,
  type SystemSettings,
} from '../shared/workflow';
import { apiRequest } from '../utils/api';
import { OrderLineItemsTable } from './SepidarLookupFields';

interface PublicInvoiceData {
  orderCode: string;
  invoiceNumber: string | null;
  customerName: string;
  customerMobile: string;
  description: string;
  lineItems?: OrderLineItem[];
  totalAmount: number;
  paymentType: 'CASH' | 'CHECK' | null;
  paymentNotes: string | null;
  pdfUrl: string;
  status: OrderStatus;
  customerSignatureUrl: string | null;
  customerSignedAt: string | null;
  createdByName: string;
}

interface PublicVerifyInvoicePageProps {
  publicToken: string;
  onBackToApp?: () => void;
}

export const PublicVerifyInvoicePage: React.FC<PublicVerifyInvoicePageProps> = ({
  publicToken,
  onBackToApp,
}) => {
  const [invoice, setInvoice] = useState<PublicInvoiceData | null>(null);
  const [companyInfo, setCompanyInfo] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [signedSuccess, setSignedSuccess] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ invoice: PublicInvoiceData; systemSettings?: SystemSettings }>(
      `/api/public/invoice/${encodeURIComponent(publicToken)}`,
    )
      .then((res) => {
        if (!active) return;
        setInvoice(res.invoice);
        if (res.systemSettings) setCompanyInfo(res.systemSettings);
        setLoadError('');
      })
      .catch((err) => {
        if (!active) return;
        setLoadError((err as Error).message || 'فاکتور یافت نشد.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [publicToken]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, [invoice?.status]);

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    drawingRef.current = true;
    setHasDrawn(true);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !canvasRef.current) return;
    drawingRef.current = false;
    try {
      canvasRef.current.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError('');
    if (!confirmed) {
      setSubmitError('لطفاً ابتدا تیک «تایید نهایی فاکتور» را فعال نمایید.');
      return;
    }
    if (!hasDrawn || !canvasRef.current) {
      setSubmitError('لطفاً امضای خود را داخل کادر امضا رسم کنید.');
      return;
    }
    setSubmitting(true);
    try {
      const signatureDataUrl = canvasRef.current.toDataURL('image/png');
      const res = await apiRequest<{ order: PublicInvoiceData }>(
        `/api/public/invoice/${encodeURIComponent(publicToken)}/sign`,
        {
          method: 'POST',
          body: { confirmed: true, signatureDataUrl },
        },
      );
      setInvoice((prev) =>
        prev
          ? {
              ...prev,
              status: res.order.status,
              customerSignatureUrl: res.order.customerSignatureUrl,
              customerSignedAt: res.order.customerSignedAt,
            }
          : prev,
      );
      setSignedSuccess(true);
    } catch (err) {
      setSubmitError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-sm text-slate-600">در حال بارگذاری اطلاعات فاکتور...</div>
      </div>
    );
  }

  if (loadError || !invoice) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-red-600 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">خطا در دسترسی به فاکتور</h1>
          <p className="text-sm text-slate-600">{loadError || 'لینک فاکتور نامعتبر است.'}</p>
        </div>
      </div>
    );
  }

  const alreadySigned = invoice.status !== 'READY_FOR_CUSTOMER';

  return (
    <div className="min-h-screen bg-slate-50 py-6 px-4">
      <div className="max-w-3xl mx-auto space-y-5">
        {onBackToApp && (
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به سامانه اتوماسیون</span>
          </button>
        )}

        {/* Header Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-200">
            <div>
              {companyInfo?.companyName && (
                <div className="text-xs font-semibold text-blue-700 mb-0.5">
                  {companyInfo.companyName}
                  {companyInfo.companyPhone ? ` · ${companyInfo.companyPhone}` : ''}
                </div>
              )}
              <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                تاییدیه و امضای دیجیتال فاکتور فروش
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                شماره فاکتور:{' '}
                <span className="font-mono font-bold text-slate-900" dir="ltr">
                  {invoice.invoiceNumber || invoice.orderCode}
                </span>
              </p>
            </div>
            <div className="text-xs font-semibold text-blue-800">
              {STATUS_LABELS_FA[invoice.status]}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <div className="text-xs text-slate-500">خریدار / مشتری</div>
              <div className="font-semibold text-slate-900 mt-0.5">{invoice.customerName}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">مبلغ قابل پرداخت</div>
              <div className="font-bold text-slate-900 tabular-nums mt-0.5">
                {formatToman(invoice.totalAmount)} تومان
              </div>
            </div>
            {invoice.lineItems && invoice.lineItems.length > 0 && (
              <div className="sm:col-span-2">
                <div className="text-xs text-slate-500 mb-1.5">اقلام فاکتور</div>
                <OrderLineItemsTable items={invoice.lineItems} totalAmount={invoice.totalAmount} />
              </div>
            )}
            {invoice.description && (
              <div className="sm:col-span-2">
                <div className="text-xs text-slate-500">
                  {invoice.lineItems && invoice.lineItems.length > 0 ? 'توضیحات تکمیلی' : 'شرح فاکتور'}
                </div>
                <p className="text-slate-700 mt-0.5 leading-relaxed whitespace-pre-line">{invoice.description}</p>
              </div>
            )}
            {invoice.paymentType && (
              <div className="sm:col-span-2">
                <div className="text-xs text-slate-500">شرایط پرداخت</div>
                <div className="text-slate-800 font-medium mt-0.5">
                  {invoice.paymentType === 'CASH' ? 'نقدی' : 'چک'}
                  {invoice.paymentNotes ? ` — ${invoice.paymentNotes}` : ''}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Final Invoice PDF Viewer & Download */}
        {invoice.pdfUrl && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <FileText className="w-4 h-4 text-blue-700" />
              <span>نسخه رسمی PDF فاکتور</span>
            </div>
            <a
              href={invoice.pdfUrl}
              download
              className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>دانلود فایل PDF</span>
            </a>
          </div>
          <div className="h-56 sm:h-72 bg-slate-100 relative">
            <object
              data={invoice.pdfUrl}
              type="application/pdf"
              aria-label="فاکتور نهایی فروش"
              className="w-full h-full"
            >
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-2">
                <FileText className="w-8 h-8 text-slate-400" />
                <p className="text-xs text-slate-600">
                  مرورگر شما پیش‌نمایش مستقیم PDF را پشتیبانی نمی‌کند. لطفاً فایل فاکتور را دانلود و بررسی کنید.
                </p>
                <a
                  href={invoice.pdfUrl}
                  download
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg"
                >
                  دریافت فایل PDF فاکتور
                </a>
              </div>
            </object>
          </div>
        </div>
        )}

        {/* Signature Section */}
        {alreadySigned || signedSuccess ? (
          <div className="bg-white border border-emerald-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-emerald-700">
              <CheckCircle2 className="w-6 h-6 shrink-0" />
              <div>
                <h2 className="text-base font-bold">فاکتور با موفقیت تایید و امضا شد</h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  زمان ثبت: {formatJalaliDateTime(invoice.customerSignedAt)} · سفارش جهت پردازش به واحد ارسال ارجاع گردید.
                </p>
              </div>
            </div>
            {invoice.customerSignatureUrl && (
              <div className="border border-slate-200 rounded-lg bg-slate-50 p-3 max-w-sm">
                <div className="text-xs text-slate-500 mb-1.5">امضای ثبت‌شده:</div>
                <img
                  src={invoice.customerSignatureUrl}
                  alt="امضای مشتری"
                  className="w-full h-28 object-contain bg-white rounded border border-slate-100"
                />
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PenTool className="w-4 h-4 text-blue-700" />
                <h2 className="text-sm font-bold text-slate-900">امضای دیجیتال مشتری</h2>
              </div>
              <button
                type="button"
                onClick={clearCanvas}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>پاک کردن امضا</span>
              </button>
            </div>

            {submitError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="border-2 border-dashed border-slate-300 rounded-xl overflow-hidden bg-white">
              <canvas
                ref={canvasRef}
                data-testid="signature-canvas"
                width={640}
                height={220}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full h-44 sm:h-52 touch-none cursor-crosshair block"
              />
            </div>
            <p className="text-xs text-slate-500">
              با ماوس یا انگشت خود داخل کادر بالا امضا کنید.
            </p>

            <label className="flex items-start gap-2.5 text-sm font-medium text-slate-800 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded border-slate-300 text-blue-700"
              />
              <span>تایید نهایی فاکتور — تمامی اقلام، مبلغ و شرایط مندرج در فاکتور فوق مورد تایید اینجانب است.</span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {submitting ? 'در حال ثبت امضا...' : 'ثبت تاییدیه و امضای نهایی'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
