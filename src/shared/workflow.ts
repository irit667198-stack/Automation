export type UserRole =
  | 'ADMIN'
  | 'SALES_REP'
  | 'SALES_MANAGER'
  | 'FINANCE'
  | 'DISPATCHER'
  | 'WAREHOUSE'
  | 'INVOICE_AUDITOR';

export const VALID_USER_ROLES: readonly UserRole[] = [
  'ADMIN',
  'SALES_REP',
  'SALES_MANAGER',
  'FINANCE',
  'DISPATCHER',
  'WAREHOUSE',
  'INVOICE_AUDITOR',
] as const;

export interface UserPermissions {
  createProforma: boolean;
  approveProforma: boolean;
  approveFinance: boolean;
  finalSalesApproval: boolean;
  sendCustomerLink: boolean;
  warehouseDispatch: boolean;
  warehouseFulfillment: boolean;
  createOfficialChannels: boolean;
  viewInvoiceArchive: boolean;
  manageBackups: boolean;
  viewSepidar: boolean;
}

export interface UserPublic {
  id: number;
  fullName: string;
  username: string;
  mobile: string;
  role: UserRole;
  department: string;
  isActive: boolean;
  permissions: UserPermissions;
  createdAt: string;
}

export type OrderStatus =
  | 'PENDING_SALES_MANAGER_PROFORMA'
  | 'REJECTED_BY_SALES_MANAGER'
  | 'PENDING_FINANCE'
  | 'RETURNED_TO_SALES_REP'
  | 'PENDING_FINAL_SALES_MANAGER'
  | 'READY_FOR_CUSTOMER'
  | 'CUSTOMER_APPROVED'
  | 'PENDING_WAREHOUSE'
  | 'COMPLETED';

export type PaymentType = 'CASH' | 'CHECK';
export type FulfillmentType = 'SHIPPING' | 'IN_PERSON';

export interface WorkflowStageConfig {
  stepKey: OrderStatus | 'PROFORMA_CREATED';
  stepNumber: number;
  title: string;
  description: string;
  smsEnabled: boolean;
  smsTemplate: string;
  smsPatternCode?: string;
  smsPatternVars?: string;
}

export interface OrderAuditLog {
  id: number;
  orderId: number;
  userId: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  fromStatus: string | null;
  toStatus: string;
  notes: string;
  createdAt: string;
}

export interface OrderLineItem {
  title: string;
  code?: string;
  quantity: number;
  unitPrice: number;
  sepidarItemId?: number | null;
}

export interface Order {
  id: number;
  orderCode: string;
  invoiceNumber: string | null;
  customerName: string;
  customerMobile: string;
  description: string;
  lineItems?: OrderLineItem[];
  totalAmount: number;
  proformaPdfUrl: string;
  finalInvoicePdfUrl: string | null;
  status: OrderStatus;
  paymentType: PaymentType | null;
  paymentNotes: string | null;
  salesRepConfirmed: boolean;
  publicToken: string;
  customerSignatureUrl: string | null;
  customerSignedAt: string | null;
  customerSignedIp: string | null;
  fulfillmentType: FulfillmentType | null;
  fulfillmentNotes: string | null;
  createdById: number;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  auditLogs?: OrderAuditLog[];
}

export type SmsProvider = 'TEST' | 'KAVENEGAR' | 'MELIPAYAMAK';

export interface SmsSettings {
  isActive: boolean;
  provider: SmsProvider;
  apiKey: string;
  username: string;
  senderLine: string;
  patternCode: string;
  patternVars?: string;
}

export interface SystemSettings {
  systemTitle: string;
  companyName: string;
  companySubtitle: string;
  companyPhone: string;
  companyAddress: string;
  allowSelfRegistration: boolean;
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  systemTitle: 'اتوماسیون اداری و گردش کار فروش',
  companyName: 'سازمان نمونه',
  companySubtitle: 'مدیریت پیش‌فاکتور، امضای دیجیتال مشتری، پیامک و پیام‌رسان',
  companyPhone: '',
  companyAddress: '',
  allowSelfRegistration: false,
};

export interface SmsLog {
  id: number;
  orderId: number | null;
  stageKey: string;
  recipientMobile: string;
  recipientName: string;
  message: string;
  provider: SmsProvider;
  status: 'SENT' | 'SENT_TEST' | 'FAILED' | 'SKIPPED';
  providerResponse: string;
  createdAt: string;
}

export type ConversationType = 'DM' | 'GROUP' | 'CHANNEL';

export interface ConversationMember {
  userId: number;
  fullName: string;
  username: string;
  department: string;
  isChannelAdmin: boolean;
}

export interface Message {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  senderDepartment: string;
  body: string;
  attachmentUrl: string | null;
  attachmentName: string | null;
  attachmentType: string | null;
  replyToId: number | null;
  replyToSenderName: string | null;
  replyToBody: string | null;
  createdAt: string;
}

export interface Conversation {
  id: number;
  type: ConversationType;
  title: string;
  isOfficial: boolean;
  createdById: number;
  createdAt: string;
  members: ConversationMember[];
  lastMessage: Message | null;
  unreadCount: number;
}

export const ROLE_LABELS_FA: Record<UserRole, string> = {
  ADMIN: 'مدیر سیستم',
  SALES_REP: 'کارشناس فروش',
  SALES_MANAGER: 'مدیر فروش',
  FINANCE: 'واحد مالی',
  DISPATCHER: 'مسئول ارسال به انبار',
  WAREHOUSE: 'سرپرست انبار',
  INVOICE_AUDITOR: 'ناظر فاکتورها',
};

export const STATUS_LABELS_FA: Record<OrderStatus, string> = {
  PENDING_SALES_MANAGER_PROFORMA: 'در انتظار تایید پیش‌فاکتور (مدیر فروش)',
  REJECTED_BY_SALES_MANAGER: 'رد شده توسط مدیر فروش',
  PENDING_FINANCE: 'در انتظار بررسی واحد مالی',
  RETURNED_TO_SALES_REP: 'ارجاع به کارشناس فروش (هماهنگی حسابداری)',
  PENDING_FINAL_SALES_MANAGER: 'در انتظار تایید نهایی مدیر فروش',
  READY_FOR_CUSTOMER: 'در انتظار امضای مشتری',
  CUSTOMER_APPROVED: 'تایید شده توسط مشتری (آماده ارسال به انبار)',
  PENDING_WAREHOUSE: 'در انتظار اقدام انبار',
  COMPLETED: 'تکمیل و تحویل شده',
};

export const STATUS_STEP_NUMBER: Record<OrderStatus, number> = {
  PENDING_SALES_MANAGER_PROFORMA: 2,
  REJECTED_BY_SALES_MANAGER: 1,
  PENDING_FINANCE: 3,
  RETURNED_TO_SALES_REP: 4,
  PENDING_FINAL_SALES_MANAGER: 5,
  READY_FOR_CUSTOMER: 6,
  CUSTOMER_APPROVED: 7,
  PENDING_WAREHOUSE: 8,
  COMPLETED: 8,
};

export const DEFAULT_WORKFLOW_STAGES: WorkflowStageConfig[] = [
  {
    stepKey: 'PROFORMA_CREATED',
    stepNumber: 1,
    title: 'ثبت پیش‌فاکتور توسط کارشناس فروش',
    description: 'کارشناس فروش مشخصات مشتری، مبلغ کل و فایل PDF پیش‌فاکتور را ثبت و برای مدیر فروش ارسال می‌کند.',
    smsEnabled: true,
    smsTemplate: 'سفارش جدید {order_id} برای مشتری {customer} به مبلغ {amount} تومان ثبت شد و در انتظار تایید پیش‌فاکتور شماست.',
  },
  {
    stepKey: 'PENDING_SALES_MANAGER_PROFORMA',
    stepNumber: 2,
    title: 'بررسی و تایید پیش‌فاکتور (مدیر فروش)',
    description: 'مدیر فروش فایل پیش‌فاکتور را بررسی کرده و آن را تایید یا با ذکر دلیل به کارشناس فروش برمی‌گرداند.',
    smsEnabled: true,
    smsTemplate: 'پیش‌فاکتور سفارش {order_id} ({customer}) توسط مدیر فروش تایید و به واحد مالی ارجاع شد.',
  },
  {
    stepKey: 'PENDING_FINANCE',
    stepNumber: 3,
    title: 'بررسی واحد مالی و تعیین نحوه پرداخت',
    description: 'واحد مالی نوع تسویه (نقدی یا چک به همراه شماره چک و سررسید) را مشخص و به کارشناس فروش ارجاع می‌دهد.',
    smsEnabled: true,
    smsTemplate: 'بررسی مالی سفارش {order_id} ({customer}) انجام شد. لطفاً جهت هماهنگی نهایی با حسابداری اقدام نمایید.',
  },
  {
    stepKey: 'RETURNED_TO_SALES_REP',
    stepNumber: 4,
    title: 'تایید نهایی کارشناس فروش و هماهنگی حسابداری',
    description: 'کارشناس فروش پس از هماهنگی نهایی با حسابداری، تیک تایید را ثبت و پرونده را برای تایید نهایی مدیر فروش ارسال می‌کند.',
    smsEnabled: true,
    smsTemplate: 'سفارش {order_id} ({customer}) پس از هماهنگی حسابداری برای تایید نهایی مدیر فروش ارسال گردید.',
  },
  {
    stepKey: 'PENDING_FINAL_SALES_MANAGER',
    stepNumber: 5,
    title: 'تایید نهایی مدیر فروش و صدور فاکتور رسمی',
    description: 'با تایید نهایی مدیر فروش، پیش‌فاکتور به فاکتور رسمی با شماره یکتا تبدیل و لینک مشتری صادر می‌شود.',
    smsEnabled: true,
    smsTemplate: 'مشتری گرامی {customer}، فاکتور شماره {invoice_no} به مبلغ {amount} تومان صادر شد. جهت مشاهده و امضای دیجیتال وارد لینک شوید: {link}',
  },
  {
    stepKey: 'READY_FOR_CUSTOMER',
    stepNumber: 6,
    title: 'مشاهده و امضای دیجیتال توسط مشتری',
    description: 'مشتری بدون نیاز به ورود، فایل فاکتور نهایی را مشاهده و تاییدیه و امضای دیجیتال خود را ثبت می‌کند.',
    smsEnabled: true,
    smsTemplate: 'فاکتور {invoice_no} ({customer}) توسط مشتری تایید و امضا شد. لطفاً جهت ارسال به انبار اقدام نمایید.',
  },
  {
    stepKey: 'CUSTOMER_APPROVED',
    stepNumber: 7,
    title: 'ارسال به انبار توسط کاربر مجاز',
    description: 'کاربر دارای دسترسی ارسال به انبار، پرونده امضاشده را تایید و به واحد انبار ارجاع می‌دهد.',
    smsEnabled: true,
    smsTemplate: 'سفارش و فاکتور {invoice_no} ({customer}) به انبار ارجاع داده شد. لطفاً جهت ارسال یا تحویل اقدام کنید.',
  },
  {
    stepKey: 'PENDING_WAREHOUSE',
    stepNumber: 8,
    title: 'اقدام انبار (ارسال بار یا تحویل حضوری)',
    description: 'واحد انبار روش تحویل (ارسال بار با مشخصات راننده/بارنامه یا تحویل حضوری) را ثبت و سفارش را تکمیل می‌کند.',
    smsEnabled: true,
    smsTemplate: 'مشتری گرامی {customer}، سفارش شما با شماره فاکتور {invoice_no} از انبار ترخیص و تکمیل گردید.',
  },
];

export type WorkflowAction =
  | 'RESUBMIT_PROFORMA'
  | 'MANAGER_APPROVE_PROFORMA'
  | 'MANAGER_REJECT_PROFORMA'
  | 'FINANCE_APPROVE'
  | 'SALES_CONFIRM_ACCOUNTING'
  | 'MANAGER_FINAL_APPROVE'
  | 'RESEND_CUSTOMER_SMS'
  | 'CUSTOMER_SIGN'
  | 'DISPATCH_TO_WAREHOUSE'
  | 'WAREHOUSE_FULFILL';

export function canPerformStep(
  user: Pick<UserPublic, 'id' | 'role' | 'permissions' | 'isActive'>,
  order: Pick<Order, 'status' | 'createdById'>,
  action: WorkflowAction,
): boolean {
  if (!user.isActive) return false;
  const isAdmin = user.role === 'ADMIN';

  switch (action) {
    case 'RESUBMIT_PROFORMA':
      return (
        order.status === 'REJECTED_BY_SALES_MANAGER' &&
        (isAdmin || (user.permissions.createProforma && order.createdById === user.id))
      );
    case 'MANAGER_APPROVE_PROFORMA':
    case 'MANAGER_REJECT_PROFORMA':
      return (
        order.status === 'PENDING_SALES_MANAGER_PROFORMA' &&
        (isAdmin || user.permissions.approveProforma)
      );
    case 'FINANCE_APPROVE':
      return (
        order.status === 'PENDING_FINANCE' &&
        (isAdmin || user.permissions.approveFinance)
      );
    case 'SALES_CONFIRM_ACCOUNTING':
      return (
        order.status === 'RETURNED_TO_SALES_REP' &&
        (isAdmin || (user.permissions.createProforma && order.createdById === user.id))
      );
    case 'MANAGER_FINAL_APPROVE':
      return (
        order.status === 'PENDING_FINAL_SALES_MANAGER' &&
        (isAdmin || user.permissions.finalSalesApproval)
      );
    case 'RESEND_CUSTOMER_SMS':
      return (
        order.status === 'READY_FOR_CUSTOMER' &&
        (isAdmin || user.permissions.sendCustomerLink || order.createdById === user.id)
      );
    case 'DISPATCH_TO_WAREHOUSE':
      return (
        order.status === 'CUSTOMER_APPROVED' &&
        (isAdmin || user.permissions.warehouseDispatch)
      );
    case 'WAREHOUSE_FULFILL':
      return (
        order.status === 'PENDING_WAREHOUSE' &&
        (isAdmin || user.permissions.warehouseFulfillment)
      );
    case 'CUSTOMER_SIGN':
      return order.status === 'READY_FOR_CUSTOMER';
    default:
      return false;
  }
}

export function getNextStatus(currentStatus: OrderStatus, action: WorkflowAction): OrderStatus | null {
  switch (action) {
    case 'RESUBMIT_PROFORMA':
      return currentStatus === 'REJECTED_BY_SALES_MANAGER' ? 'PENDING_SALES_MANAGER_PROFORMA' : null;
    case 'MANAGER_APPROVE_PROFORMA':
      return currentStatus === 'PENDING_SALES_MANAGER_PROFORMA' ? 'PENDING_FINANCE' : null;
    case 'MANAGER_REJECT_PROFORMA':
      return currentStatus === 'PENDING_SALES_MANAGER_PROFORMA' ? 'REJECTED_BY_SALES_MANAGER' : null;
    case 'FINANCE_APPROVE':
      return currentStatus === 'PENDING_FINANCE' ? 'RETURNED_TO_SALES_REP' : null;
    case 'SALES_CONFIRM_ACCOUNTING':
      return currentStatus === 'RETURNED_TO_SALES_REP' ? 'PENDING_FINAL_SALES_MANAGER' : null;
    case 'MANAGER_FINAL_APPROVE':
      return currentStatus === 'PENDING_FINAL_SALES_MANAGER' ? 'READY_FOR_CUSTOMER' : null;
    case 'CUSTOMER_SIGN':
      return currentStatus === 'READY_FOR_CUSTOMER' ? 'CUSTOMER_APPROVED' : null;
    case 'DISPATCH_TO_WAREHOUSE':
      return currentStatus === 'CUSTOMER_APPROVED' ? 'PENDING_WAREHOUSE' : null;
    case 'WAREHOUSE_FULFILL':
      return currentStatus === 'PENDING_WAREHOUSE' ? 'COMPLETED' : null;
    default:
      return null;
  }
}

export function renderSmsTemplate(
  template: string,
  vars: Record<string, string | number | null | undefined>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) => {
    const val = vars[key];
    return val !== undefined && val !== null ? String(val) : '';
  });
}

export function sanitizeMelipayamakValue(value: string): string {
  // Melipayamak BaseServiceNumber splits multiple args by semicolon `;`
  return value.replace(/;/g, '،').trim();
}

export function buildMelipayamakPatternText(
  argsTemplate: string | undefined,
  vars: Record<string, string | number | null | undefined>,
  fallbackMessage: string,
  fallbackCodeToken: string,
): string {
  const raw = (argsTemplate || '').trim();
  if (!raw) {
    return sanitizeMelipayamakValue(fallbackMessage);
  }
  const mergedVars: Record<string, string | number | null | undefined> = {
    code: fallbackCodeToken,
    message: fallbackMessage,
    ...vars,
  };
  if (!mergedVars.invoice_no) {
    mergedVars.invoice_no = mergedVars.order_id || fallbackCodeToken;
  }
  if (!mergedVars.order_id) {
    mergedVars.order_id = mergedVars.invoice_no || fallbackCodeToken;
  }

  const segments = raw
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (segments.length === 0) {
    return sanitizeMelipayamakValue(fallbackMessage);
  }

  return segments
    .map((seg) => {
      // Allow both bare variable names (e.g. "invoice_no") and template braces (e.g. "{invoice_no}")
      const expr = /^[a-zA-Z0-9_]+$/.test(seg) ? `{${seg}}` : seg;
      return sanitizeMelipayamakValue(renderSmsTemplate(expr, mergedVars));
    })
    .join(';');
}

export function toPersianDigits(input: string | number): string {
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => persianDigits[Number(d)] ?? d);
}

export function formatToman(amount: number): string {
  if (!Number.isFinite(amount)) return '۰';
  const formatted = new Intl.NumberFormat('fa-IR').format(Math.round(amount));
  return formatted;
}

export function formatJalaliDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function canViewInvoiceArchive(
  user: Pick<UserPublic, 'role' | 'permissions' | 'isActive'>,
): boolean {
  if (!user.isActive) return false;
  return (
    user.role === 'ADMIN' ||
    user.role === 'INVOICE_AUDITOR' ||
    Boolean(user.permissions?.viewInvoiceArchive)
  );
}

export function canTakeBackups(
  user: Pick<UserPublic, 'role' | 'permissions' | 'isActive'>,
): boolean {
  if (!user.isActive) return false;
  return user.role === 'ADMIN' || Boolean(user.permissions?.manageBackups);
}

export function canViewSepidar(
  user: Pick<UserPublic, 'role' | 'permissions' | 'isActive'>,
): boolean {
  if (!user.isActive) return false;
  return user.role === 'ADMIN' || Boolean(user.permissions?.viewSepidar);
}

export function getDefaultPermissionsForRole(role: UserRole): UserPermissions {
  switch (role) {
    case 'ADMIN':
      return {
        createProforma: true,
        approveProforma: true,
        approveFinance: true,
        finalSalesApproval: true,
        sendCustomerLink: true,
        warehouseDispatch: true,
        warehouseFulfillment: true,
        createOfficialChannels: true,
        viewInvoiceArchive: true,
        manageBackups: true,
        viewSepidar: true,
      };
    case 'SALES_REP':
      return {
        createProforma: true,
        approveProforma: false,
        approveFinance: false,
        finalSalesApproval: false,
        sendCustomerLink: true,
        warehouseDispatch: false,
        warehouseFulfillment: false,
        createOfficialChannels: false,
        viewInvoiceArchive: false,
        manageBackups: false,
        viewSepidar: false,
      };
    case 'SALES_MANAGER':
      return {
        createProforma: false,
        approveProforma: true,
        approveFinance: false,
        finalSalesApproval: true,
        sendCustomerLink: true,
        warehouseDispatch: false,
        warehouseFulfillment: false,
        createOfficialChannels: true,
        viewInvoiceArchive: false,
        manageBackups: false,
        viewSepidar: false,
      };
    case 'FINANCE':
      return {
        createProforma: false,
        approveProforma: false,
        approveFinance: true,
        finalSalesApproval: false,
        sendCustomerLink: false,
        warehouseDispatch: false,
        warehouseFulfillment: false,
        createOfficialChannels: false,
        viewInvoiceArchive: false,
        manageBackups: false,
        viewSepidar: false,
      };
    case 'DISPATCHER':
      return {
        createProforma: false,
        approveProforma: false,
        approveFinance: false,
        finalSalesApproval: false,
        sendCustomerLink: false,
        warehouseDispatch: true,
        warehouseFulfillment: false,
        createOfficialChannels: false,
        viewInvoiceArchive: false,
        manageBackups: false,
        viewSepidar: false,
      };
    case 'WAREHOUSE':
      return {
        createProforma: false,
        approveProforma: false,
        approveFinance: false,
        finalSalesApproval: false,
        sendCustomerLink: false,
        warehouseDispatch: false,
        warehouseFulfillment: true,
        createOfficialChannels: false,
        viewInvoiceArchive: false,
        manageBackups: false,
        viewSepidar: false,
      };
    case 'INVOICE_AUDITOR':
      return {
        createProforma: false,
        approveProforma: false,
        approveFinance: false,
        finalSalesApproval: false,
        sendCustomerLink: false,
        warehouseDispatch: false,
        warehouseFulfillment: false,
        createOfficialChannels: false,
        viewInvoiceArchive: true,
        manageBackups: false,
        viewSepidar: false,
      };
  }
}
