import { STATUS_LABELS_FA, type Order, type OrderStatus, type SmsLog } from './workflow.ts';

export type InvoiceArchiveFilter =
  | 'ALL'
  | 'FINALIZED'
  | 'SENT_AWAITING_SIGN'
  | 'COMPLETED'
  | 'NOT_FINALIZED'
  | 'REJECTED';

export interface InvoiceSmsSummary {
  customerSmsStatus: SmsLog['status'] | null;
  customerSmsAt: string | null;
  customerSmsCount: number;
  lastSmsStatus: SmsLog['status'] | null;
  lastSmsAt: string | null;
  totalSmsCount: number;
}

export interface InvoiceReportRow {
  order: Order;
  isFinalized: boolean;
  category: 'COMPLETED' | 'FINALIZED_IN_PROGRESS' | 'REJECTED' | 'NOT_FINALIZED';
  reasonLabel: string;
  smsSummary: InvoiceSmsSummary;
}

export interface InvoiceReportSummary {
  totalCount: number;
  totalAmount: number;
  finalizedCount: number;
  finalizedAmount: number;
  sentAwaitingSignCount: number;
  completedCount: number;
  completedAmount: number;
  notFinalizedCount: number;
  notFinalizedAmount: number;
  rejectedCount: number;
  failedCustomerSmsCount: number;
}

const FINALIZED_STATUSES: ReadonlySet<OrderStatus> = new Set<OrderStatus>([
  'READY_FOR_CUSTOMER',
  'CUSTOMER_APPROVED',
  'PENDING_WAREHOUSE',
  'COMPLETED',
]);

export function isOrderFinalized(order: Pick<Order, 'status' | 'invoiceNumber'>): boolean {
  return FINALIZED_STATUSES.has(order.status) || Boolean(order.invoiceNumber);
}

export function classifyInvoiceCategory(
  order: Pick<Order, 'status' | 'invoiceNumber'>,
): InvoiceReportRow['category'] {
  if (order.status === 'COMPLETED') return 'COMPLETED';
  if (order.status === 'REJECTED_BY_SALES_MANAGER') return 'REJECTED';
  if (isOrderFinalized(order)) return 'FINALIZED_IN_PROGRESS';
  return 'NOT_FINALIZED';
}

export function getInvoiceStatusReason(order: Order): string {
  if (order.status === 'REJECTED_BY_SALES_MANAGER') {
    const rejectionLog = [...(order.auditLogs || [])]
      .reverse()
      .find((log) => log.toStatus === 'REJECTED_BY_SALES_MANAGER');
    if (rejectionLog?.notes?.trim()) {
      return `رد توسط مدیر فروش: ${rejectionLog.notes.trim()}`;
    }
    return 'رد شده توسط مدیر فروش در مرحله بررسی پیش‌فاکتور';
  }

  switch (order.status) {
    case 'PENDING_SALES_MANAGER_PROFORMA':
      return 'در انتظار بررسی و تایید اولیه پیش‌فاکتور توسط مدیر فروش';
    case 'PENDING_FINANCE':
      return 'در انتظار بررسی واحد مالی و تعیین نحوه تسویه (نقدی/چک)';
    case 'RETURNED_TO_SALES_REP':
      return 'نیاز به تایید هماهنگی حسابداری توسط کارشناس فروش';
    case 'PENDING_FINAL_SALES_MANAGER':
      return 'در انتظار تایید نهایی مدیر فروش و صدور شماره فاکتور رسمی';
    case 'READY_FOR_CUSTOMER':
      return 'فاکتور نهایی صادر و ارسال شده؛ در انتظار مشاهده و امضای دیجیتال مشتری';
    case 'CUSTOMER_APPROVED':
      return 'تایید و امضا شده توسط مشتری؛ در انتظار ارسال به واحد انبار';
    case 'PENDING_WAREHOUSE':
      return 'ارجاع‌شده به انبار؛ در انتظار ثبت ارسال بار یا تحویل حضوری';
    case 'COMPLETED':
      return order.fulfillmentType === 'SHIPPING'
        ? 'نهایی‌شده، ارسال بار ثبت شده و پرونده تکمیل است'
        : order.fulfillmentType === 'IN_PERSON'
          ? 'نهایی‌شده، تحویل حضوری ثبت شده و پرونده تکمیل است'
          : 'نهایی‌شده و تکمیل شده';
    default:
      return STATUS_LABELS_FA[order.status] || order.status;
  }
}

export function buildSmsSummaryForOrder(orderId: number, smsLogs: SmsLog[]): InvoiceSmsSummary {
  const relevant = smsLogs.filter((l) => l.orderId === orderId);
  if (relevant.length === 0) {
    return {
      customerSmsStatus: null,
      customerSmsAt: null,
      customerSmsCount: 0,
      lastSmsStatus: null,
      lastSmsAt: null,
      totalSmsCount: 0,
    };
  }

  const sortedDesc = [...relevant].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  // Customer invoice link SMS is triggered at stageKey === 'PENDING_FINAL_SALES_MANAGER'
  const customerLogs = sortedDesc.filter((l) => l.stageKey === 'PENDING_FINAL_SALES_MANAGER');

  return {
    customerSmsStatus: customerLogs[0]?.status ?? null,
    customerSmsAt: customerLogs[0]?.createdAt ?? null,
    customerSmsCount: customerLogs.length,
    lastSmsStatus: sortedDesc[0]?.status ?? null,
    lastSmsAt: sortedDesc[0]?.createdAt ?? null,
    totalSmsCount: sortedDesc.length,
  };
}

export function buildInvoiceReportRows(orders: Order[], smsLogs: SmsLog[]): InvoiceReportRow[] {
  return orders.map((order) => {
    const finalized = isOrderFinalized(order);
    return {
      order,
      isFinalized: finalized,
      category: classifyInvoiceCategory(order),
      reasonLabel: getInvoiceStatusReason(order),
      smsSummary: buildSmsSummaryForOrder(order.id, smsLogs),
    };
  });
}

export function computeInvoiceReportSummary(rows: InvoiceReportRow[]): InvoiceReportSummary {
  let totalAmount = 0;
  let finalizedCount = 0;
  let finalizedAmount = 0;
  let sentAwaitingSignCount = 0;
  let completedCount = 0;
  let completedAmount = 0;
  let notFinalizedCount = 0;
  let notFinalizedAmount = 0;
  let rejectedCount = 0;
  let failedCustomerSmsCount = 0;

  for (const row of rows) {
    const amt = Number.isFinite(row.order.totalAmount) ? row.order.totalAmount : 0;
    totalAmount += amt;

    if (row.isFinalized) {
      finalizedCount += 1;
      finalizedAmount += amt;
    } else {
      notFinalizedCount += 1;
      notFinalizedAmount += amt;
    }

    if (row.order.status === 'READY_FOR_CUSTOMER') {
      sentAwaitingSignCount += 1;
    }
    if (row.order.status === 'COMPLETED') {
      completedCount += 1;
      completedAmount += amt;
    }
    if (row.order.status === 'REJECTED_BY_SALES_MANAGER') {
      rejectedCount += 1;
    }
    if (row.smsSummary.customerSmsStatus === 'FAILED') {
      failedCustomerSmsCount += 1;
    }
  }

  return {
    totalCount: rows.length,
    totalAmount,
    finalizedCount,
    finalizedAmount,
    sentAwaitingSignCount,
    completedCount,
    completedAmount,
    notFinalizedCount,
    notFinalizedAmount,
    rejectedCount,
    failedCustomerSmsCount,
  };
}

export function filterInvoiceReportRows(
  rows: InvoiceReportRow[],
  options: {
    filter: InvoiceArchiveFilter;
    query?: string;
    salesRepId?: number | null;
  },
): InvoiceReportRow[] {
  const q = (options.query || '').trim().toLowerCase();
  return rows.filter((row) => {
    const { order, isFinalized } = row;
    if (options.salesRepId && order.createdById !== options.salesRepId) return false;

    switch (options.filter) {
      case 'FINALIZED':
        if (!isFinalized) return false;
        break;
      case 'SENT_AWAITING_SIGN':
        if (order.status !== 'READY_FOR_CUSTOMER') return false;
        break;
      case 'COMPLETED':
        if (order.status !== 'COMPLETED') return false;
        break;
      case 'NOT_FINALIZED':
        if (isFinalized || order.status === 'REJECTED_BY_SALES_MANAGER') return false;
        break;
      case 'REJECTED':
        if (order.status !== 'REJECTED_BY_SALES_MANAGER') return false;
        break;
      case 'ALL':
      default:
        break;
    }

    if (!q) return true;
    return (
      order.orderCode.toLowerCase().includes(q) ||
      (order.invoiceNumber || '').toLowerCase().includes(q) ||
      order.customerName.toLowerCase().includes(q) ||
      order.customerMobile.toLowerCase().includes(q) ||
      order.createdByName.toLowerCase().includes(q) ||
      row.reasonLabel.toLowerCase().includes(q)
    );
  });
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function smsStatusLabelFa(status: SmsLog['status'] | null): string {
  switch (status) {
    case 'SENT':
      return 'ارسال موفق';
    case 'SENT_TEST':
      return 'آزمایشی (ثبت‌شده)';
    case 'FAILED':
      return 'خطا در ارسال';
    case 'SKIPPED':
      return 'ردشده';
    default:
      return 'ارسال‌نشده';
  }
}

export function generateInvoicesCsv(rows: InvoiceReportRow[]): string {
  const header = [
    'کد سفارش',
    'شماره فاکتور',
    'وضعیت نهایی‌سازی',
    'نام مشتری',
    'موبایل مشتری',
    'کارشناس فروش',
    'مبلغ کل (تومان)',
    'وضعیت',
    'علت نهایی‌نشدن / توضیح مرحله',
    'وضعیت پیامک فاکتور مشتری',
    'تاریخ امضای مشتری',
    'آخرین بروزرسانی',
  ];

  const lines = [header.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    const o = row.order;
    lines.push(
      [
        o.orderCode,
        o.invoiceNumber || '—',
        row.isFinalized ? 'نهایی‌شده' : 'نهایی‌نشده',
        o.customerName,
        o.customerMobile,
        o.createdByName,
        o.totalAmount,
        STATUS_LABELS_FA[o.status],
        row.reasonLabel,
        smsStatusLabelFa(row.smsSummary.customerSmsStatus),
        o.customerSignedAt || '—',
        o.updatedAt,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\n')}`;
}
