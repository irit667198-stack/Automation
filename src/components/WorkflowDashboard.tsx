import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Plus, Search, Upload, X, AlertCircle } from 'lucide-react';
import {
  canPerformStep,
  formatJalaliDateTime,
  formatToman,
  STATUS_LABELS_FA,
  STATUS_STEP_NUMBER,
  toPersianDigits,
  type Order,
  type OrderStatus,
  type UserPublic,
  type WorkflowStageConfig,
} from '../shared/workflow';
import {
  formatThousandsInput,
  parseAmountInput,
  sumSepidarOrderLineItems,
  type SepidarAmountUnit,
  type SepidarOrderLineItem,
} from '../shared/sepidar';
import { apiRequest } from '../utils/api';
import { OrderDetailModal } from './OrderDetailModal';
import { PdfViewerModal } from './PdfViewerModal';
import {
  SepidarCustomerInput,
  SepidarItemPicker,
  type SepidarCustomerOption,
} from './SepidarLookupFields';

interface WorkflowDashboardProps {
  user: UserPublic;
  token: string;
  orders: Order[];
  stages: WorkflowStageConfig[];
  loading: boolean;
  onRefresh: () => void;
  onOrderUpdated: (order: Order) => void;
  onOpenPublicVerify: (publicToken: string) => void;
  focusOrderId?: number | null;
  onFocusOrderHandled?: () => void;
}

type FilterMode = 'ALL' | 'MY_ACTION' | 'CUSTOMER' | 'WAREHOUSE' | 'COMPLETED';

function needsUserAction(user: UserPublic, order: Order): boolean {
  return (
    canPerformStep(user, order, 'RESUBMIT_PROFORMA') ||
    canPerformStep(user, order, 'MANAGER_APPROVE_PROFORMA') ||
    canPerformStep(user, order, 'FINANCE_APPROVE') ||
    canPerformStep(user, order, 'SALES_CONFIRM_ACCOUNTING') ||
    canPerformStep(user, order, 'MANAGER_FINAL_APPROVE') ||
    canPerformStep(user, order, 'DISPATCH_TO_WAREHOUSE') ||
    canPerformStep(user, order, 'WAREHOUSE_FULFILL')
  );
}

function statusTextTone(status: OrderStatus): string {
  if (status === 'COMPLETED') return 'text-emerald-700';
  if (status === 'REJECTED_BY_SALES_MANAGER') return 'text-red-700';
  if (status === 'READY_FOR_CUSTOMER' || status === 'CUSTOMER_APPROVED') return 'text-blue-700';
  return 'text-amber-700';
}

export const WorkflowDashboard: React.FC<WorkflowDashboardProps> = ({
  user,
  token,
  orders,
  stages,
  loading,
  onOrderUpdated,
  onOpenPublicVerify,
  focusOrderId,
  onFocusOrderHandled,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [pdfModal, setPdfModal] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    if (!focusOrderId) return;
    if (orders.some((o) => o.id === focusOrderId)) {
      setSelectedOrderId(focusOrderId);
      onFocusOrderHandled?.();
    }
  }, [focusOrderId, orders, onFocusOrderHandled]);

  // Create New Order Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [description, setDescription] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [proformaPdf, setProformaPdf] = useState<File | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState('');
  const [sepidarLookup, setSepidarLookup] = useState<{ available: boolean; amountUnit: SepidarAmountUnit }>({
    available: false,
    amountUnit: 'RIAL',
  });
  const [selectedSepidarItems, setSelectedSepidarItems] = useState<SepidarOrderLineItem[]>([]);

  useEffect(() => {
    if (!createOpen) return;
    let cancelled = false;
    apiRequest<{ available: boolean; amountUnit: SepidarAmountUnit }>('/api/sepidar/lookup/status', { token })
      .then((res) => {
        if (!cancelled) {
          setSepidarLookup({
            available: Boolean(res.available),
            amountUnit: res.amountUnit === 'TOMAN' ? 'TOMAN' : 'RIAL',
          });
        }
      })
      .catch(() => {
        if (!cancelled) setSepidarLookup({ available: false, amountUnit: 'RIAL' });
      });
    return () => {
      cancelled = true;
    };
  }, [createOpen, token]);

  function handleSepidarCustomerSelected(customer: SepidarCustomerOption) {
    setCustomerName(customer.title);
    const phone = (customer.mobile || customer.phoneNumber || '').trim();
    if (phone) {
      setCustomerMobile(phone);
    }
  }

  function handleSepidarItemsChanged(nextItems: SepidarOrderLineItem[]) {
    setSelectedSepidarItems(nextItems);
    const nextTotal = sumSepidarOrderLineItems(nextItems);
    if (nextTotal > 0) {
      setTotalAmount(formatThousandsInput(nextTotal));
    } else if (nextItems.length === 0) {
      setTotalAmount('');
    }
  }

  const canCreate = user.role === 'ADMIN' || user.permissions.createProforma;

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId],
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (filter === 'MY_ACTION' && !needsUserAction(user, o)) return false;
      if (filter === 'CUSTOMER' && o.status !== 'READY_FOR_CUSTOMER' && o.status !== 'CUSTOMER_APPROVED') return false;
      if (filter === 'WAREHOUSE' && o.status !== 'PENDING_WAREHOUSE' && o.status !== 'CUSTOMER_APPROVED') return false;
      if (filter === 'COMPLETED' && o.status !== 'COMPLETED') return false;
      if (!q) return true;
      return (
        o.orderCode.toLowerCase().includes(q) ||
        (o.invoiceNumber || '').toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerMobile.includes(q)
      );
    });
  }, [orders, filter, search, user]);

  const metrics = useMemo(() => {
    const total = orders.length;
    const myPending = orders.filter((o) => needsUserAction(user, o)).length;
    const waitingCustomerOrWarehouse = orders.filter(
      (o) =>
        o.status === 'READY_FOR_CUSTOMER' ||
        o.status === 'CUSTOMER_APPROVED' ||
        o.status === 'PENDING_WAREHOUSE',
    ).length;
    const completed = orders.filter((o) => o.status === 'COMPLETED').length;
    return { total, myPending, waitingCustomerOrWarehouse, completed };
  }, [orders, user]);

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCreateError('');
    const numericTotal = parseAmountInput(totalAmount);
    if (numericTotal <= 0) {
      setCreateError('لطفاً مبلغ کل معتبر وارد کنید.');
      return;
    }
    const cleanedItems = selectedSepidarItems
      .filter((it) => it.title.trim() && it.quantity > 0)
      .map((it) => ({
        title: it.title.trim(),
        code: it.code || undefined,
        quantity: it.quantity,
        unitPrice: Math.max(0, Math.round(it.unitPriceToman)),
        sepidarItemId: it.itemId > 0 ? it.itemId : null,
      }));
    if (cleanedItems.length === 0 && !description.trim()) {
      setCreateError('حداقل یک ردیف کالا اضافه کنید یا توضیحات سفارش را وارد نمایید.');
      return;
    }
    setCreateBusy(true);
    try {
      const fd = new FormData();
      fd.append('customerName', customerName.trim());
      fd.append('customerMobile', customerMobile.trim());
      fd.append('description', description.trim());
      fd.append('totalAmount', String(numericTotal));
      if (cleanedItems.length > 0) {
        fd.append('lineItems', JSON.stringify(cleanedItems));
      }
      if (proformaPdf) {
        fd.append('proformaPdf', proformaPdf);
      }

      const res = await apiRequest<{ order: Order }>('/api/orders', {
        method: 'POST',
        token,
        body: fd,
        isFormData: true,
      });
      onOrderUpdated(res.order);
      setCreateOpen(false);
      setCustomerName('');
      setCustomerMobile('');
      setDescription('');
      setTotalAmount('');
      setProformaPdf(null);
      setSelectedSepidarItems([]);
      setSelectedOrderId(res.order.id);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreateBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">کارتابل گردش کار فروش تا انبار</h1>
          <p className="text-xs text-slate-500 mt-1">
            پیگیری پرونده‌ها در ۸ مرحله از ثبت پیش‌فاکتور تا امضای دیجیتال مشتری و تحویل انبار
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>ثبت پیش‌فاکتور جدید</span>
          </button>
        )}
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">کل سفارش‌ها</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {toPersianDigits(metrics.total)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">نیاز به اقدام شما</div>
          <div className="text-2xl font-bold text-blue-700 tabular-nums mt-1">
            {toPersianDigits(metrics.myPending)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">در صف مشتری و انبار</div>
          <div className="text-2xl font-bold text-amber-700 tabular-nums mt-1">
            {toPersianDigits(metrics.waitingCustomerOrWarehouse)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">تکمیل و تحویل‌شده</div>
          <div className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
            {toPersianDigits(metrics.completed)}
          </div>
        </div>
      </div>

      {/* Search + Segmented Filters */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="جستجوی سفارش"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو بر اساس کد سفارش، شماره فاکتور، نام مشتری یا موبایل..."
              className="w-full pr-9 pl-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'ALL', label: 'همه سفارش‌ها' },
                { id: 'MY_ACTION', label: 'نیاز به اقدام من' },
                { id: 'CUSTOMER', label: 'در انتظار مشتری' },
                { id: 'WAREHOUSE', label: 'مرحله انبار' },
                { id: 'COMPLETED', label: 'تکمیل‌شده' },
              ] as { id: FilterMode; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Orders Table */}
        {loading ? (
          <div className="p-8 space-y-3">
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-slate-600">هیچ سفارشی با این فیلتر یافت نشد.</p>
            {canCreate && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="mt-3 px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
              >
                ثبت اولین پیش‌فاکتور
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">کد / شماره فاکتور</th>
                  <th className="py-3 px-4">مشتری</th>
                  <th className="py-3 px-4">مبلغ کل (تومان)</th>
                  <th className="py-3 px-4">مرحله و وضعیت</th>
                  <th className="py-3 px-4">آخرین بروزرسانی</th>
                  <th className="py-3 px-4 text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredOrders.map((order) => {
                  const actionable = needsUserAction(user, order);
                  const stepNo = STATUS_STEP_NUMBER[order.status];
                  return (
                    <tr key={order.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums" dir="ltr">
                          {order.orderCode}
                        </div>
                        {order.invoiceNumber && (
                          <div className="text-xs font-mono text-emerald-700 tabular-nums mt-0.5" dir="ltr">
                            {order.invoiceNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{order.customerName}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums" dir="ltr">
                          {order.customerMobile}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-semibold tabular-nums text-slate-900">
                        {formatToman(order.totalAmount)}
                      </td>
                      <td className="py-3 px-4">
                        <div className={`text-xs font-semibold ${statusTextTone(order.status)}`}>
                          مرحله {toPersianDigits(stepNo)} از ۸ · {STATUS_LABELS_FA[order.status]}
                        </div>
                        {actionable && (
                          <div className="text-[11px] font-semibold text-blue-700 mt-0.5">
                            آماده اقدام شما
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-500 tabular-nums">
                        {formatJalaliDateTime(order.updatedAt)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-left">
                        <button
                          type="button"
                          onClick={() => setSelectedOrderId(order.id)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-blue-700 hover:text-white rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{actionable ? 'بررسی و اقدام' : 'مشاهده'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Proforma Order Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="ثبت پیش‌فاکتور جدید"
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h2 className="text-base font-bold text-slate-900">مرحله ۱: ثبت پیش‌فاکتور جدید</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="بستن فرم ثبت پیش‌فاکتور"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-6 space-y-4 overflow-y-auto">
              {createError && (
                <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{createError}</span>
                </div>
              )}

              <SepidarCustomerInput
                id="new-customer-name"
                token={token}
                sepidarAvailable={sepidarLookup.available}
                value={customerName}
                onChange={setCustomerName}
                onSelectCustomer={handleSepidarCustomerSelected}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="new-customer-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                    شماره موبایل مشتری
                  </label>
                  <input
                    id="new-customer-mobile"
                    type="text"
                    dir="ltr"
                    required
                    value={customerMobile}
                    onChange={(e) => setCustomerMobile(e.target.value)}
                    placeholder="09123456789"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <div>
                  <label htmlFor="new-total-amount" className="block text-xs font-medium text-slate-700 mb-1">
                    مبلغ کل (تومان)
                  </label>
                  <input
                    id="new-total-amount"
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(formatThousandsInput(e.target.value))}
                    placeholder="50,000,000"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left tabular-nums"
                  />
                </div>
              </div>

              <SepidarItemPicker
                token={token}
                sepidarAvailable={sepidarLookup.available}
                amountUnit={sepidarLookup.amountUnit}
                selectedItems={selectedSepidarItems}
                onChangeItems={handleSepidarItemsChanged}
              />

              <div>
                <label htmlFor="new-order-desc" className="block text-xs font-medium text-slate-700 mb-1">
                  {selectedSepidarItems.length > 0 ? 'توضیحات تکمیلی سفارش (اختیاری)' : 'شرح اقلام و توضیحات سفارش'}
                </label>
                <textarea
                  id="new-order-desc"
                  rows={2}
                  required={selectedSepidarItems.length === 0}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="شرایط تحویل، تخفیف یا یادداشت تکمیلی..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="new-proforma-pdf" className="block text-xs font-medium text-slate-700 mb-1">
                  فایل PDF پیش‌فاکتور <span className="text-slate-400 font-normal">(اختیاری)</span>
                </label>
                <div className="border border-dashed border-slate-300 rounded-lg p-3 bg-slate-50 flex items-center justify-between gap-2">
                  <input
                    id="new-proforma-pdf"
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => setProformaPdf(e.target.files?.[0] || null)}
                    className="text-xs text-slate-700 w-full"
                  />
                  <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={createBusy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  {createBusy ? 'در حال ثبت...' : 'ثبت و ارسال برای مدیر فروش'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedOrder && (
        <OrderDetailModal
          order={selectedOrder}
          stages={stages}
          user={user}
          token={token}
          onClose={() => setSelectedOrderId(null)}
          onUpdated={(updated) => onOrderUpdated(updated)}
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
