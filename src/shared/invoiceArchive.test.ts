import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvoiceReportRows,
  classifyInvoiceCategory,
  computeInvoiceReportSummary,
  escapeCsvCell,
  filterInvoiceReportRows,
  generateInvoicesCsv,
  getInvoiceStatusReason,
  isOrderFinalized,
} from './invoiceArchive';
import { canViewInvoiceArchive, getDefaultPermissionsForRole, type Order, type SmsLog } from './workflow';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: 1,
    orderCode: 'ORD-1405-1001',
    invoiceNumber: null,
    customerName: 'شرکت پارس',
    customerMobile: '09123456789',
    description: 'تست',
    totalAmount: 1000000,
    proformaPdfUrl: '/uploads/a.pdf',
    finalInvoicePdfUrl: null,
    status: 'PENDING_SALES_MANAGER_PROFORMA',
    paymentType: null,
    paymentNotes: null,
    salesRepConfirmed: false,
    publicToken: 'tok1',
    customerSignatureUrl: null,
    customerSignedAt: null,
    customerSignedIp: null,
    fulfillmentType: null,
    fulfillmentNotes: null,
    createdById: 2,
    createdByName: 'سارا احمدی',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    auditLogs: [],
    ...overrides,
  };
}

test('canViewInvoiceArchive grants access to admin, auditor role, and delegated permission only', () => {
  assert.equal(
    canViewInvoiceArchive({ role: 'ADMIN', isActive: true, permissions: getDefaultPermissionsForRole('ADMIN') }),
    true,
  );
  assert.equal(
    canViewInvoiceArchive({
      role: 'INVOICE_AUDITOR',
      isActive: true,
      permissions: getDefaultPermissionsForRole('INVOICE_AUDITOR'),
    }),
    true,
  );
  assert.equal(
    canViewInvoiceArchive({
      role: 'SALES_REP',
      isActive: true,
      permissions: getDefaultPermissionsForRole('SALES_REP'),
    }),
    false,
  );
  assert.equal(
    canViewInvoiceArchive({
      role: 'SALES_REP',
      isActive: true,
      permissions: { ...getDefaultPermissionsForRole('SALES_REP'), viewInvoiceArchive: true },
    }),
    true,
  );
  assert.equal(
    canViewInvoiceArchive({
      role: 'INVOICE_AUDITOR',
      isActive: false,
      permissions: getDefaultPermissionsForRole('INVOICE_AUDITOR'),
    }),
    false,
  );
});

test('invoice classification, rejection reason extraction, and KPI summary work accurately', () => {
  const rejected = makeOrder({
    id: 1,
    orderCode: 'ORD-1405-1001',
    status: 'REJECTED_BY_SALES_MANAGER',
    totalAmount: 2000000,
    auditLogs: [
      {
        id: 1,
        orderId: 1,
        userId: 3,
        actorName: 'رضا کریمی',
        actorRole: 'مدیر فروش',
        action: 'رد پیش‌فاکتور توسط مدیر فروش',
        fromStatus: 'PENDING_SALES_MANAGER_PROFORMA',
        toStatus: 'REJECTED_BY_SALES_MANAGER',
        notes: 'تخفیف بیش از سقف مجاز است',
        createdAt: '2026-12-02T10:00:00.000Z',
      },
    ],
  });
  const pendingFinance = makeOrder({
    id: 2,
    orderCode: 'ORD-1405-1002',
    status: 'PENDING_FINANCE',
    totalAmount: 3000000,
    createdById: 9,
    createdByName: 'علی نوری',
  });
  const sent = makeOrder({
    id: 3,
    orderCode: 'ORD-1405-1003',
    invoiceNumber: 'INV-1405-1001',
    status: 'READY_FOR_CUSTOMER',
    totalAmount: 5000000,
  });
  const completed = makeOrder({
    id: 4,
    orderCode: 'ORD-1405-1004',
    invoiceNumber: 'INV-1405-1002',
    status: 'COMPLETED',
    fulfillmentType: 'SHIPPING',
    totalAmount: 4000000,
  });

  const smsLogs: SmsLog[] = [
    {
      id: 1,
      orderId: 3,
      stageKey: 'PENDING_FINAL_SALES_MANAGER',
      recipientMobile: '09123456789',
      recipientName: 'شرکت پارس',
      message: 'فاکتور صادر شد',
      provider: 'MELIPAYAMAK',
      status: 'FAILED',
      providerResponse: 'invalid api key',
      createdAt: '2026-12-03T12:00:00.000Z',
    },
    {
      id: 2,
      orderId: 4,
      stageKey: 'PENDING_FINAL_SALES_MANAGER',
      recipientMobile: '09123456789',
      recipientName: 'شرکت پارس',
      message: 'فاکتور صادر شد',
      provider: 'MELIPAYAMAK',
      status: 'SENT',
      providerResponse: 'ok',
      createdAt: '2026-12-03T12:05:00.000Z',
    },
  ];

  assert.equal(isOrderFinalized(rejected), false);
  assert.equal(isOrderFinalized(pendingFinance), false);
  assert.equal(isOrderFinalized(sent), true);
  assert.equal(isOrderFinalized(completed), true);

  assert.equal(classifyInvoiceCategory(rejected), 'REJECTED');
  assert.equal(classifyInvoiceCategory(pendingFinance), 'NOT_FINALIZED');
  assert.equal(classifyInvoiceCategory(sent), 'FINALIZED_IN_PROGRESS');
  assert.equal(classifyInvoiceCategory(completed), 'COMPLETED');

  assert.ok(getInvoiceStatusReason(rejected).includes('تخفیف بیش از سقف مجاز است'));

  const rows = buildInvoiceReportRows([rejected, pendingFinance, sent, completed], smsLogs);
  const summary = computeInvoiceReportSummary(rows);

  assert.equal(summary.totalCount, 4);
  assert.equal(summary.totalAmount, 14000000);
  assert.equal(summary.finalizedCount, 2);
  assert.equal(summary.finalizedAmount, 9000000);
  assert.equal(summary.sentAwaitingSignCount, 1);
  assert.equal(summary.completedCount, 1);
  assert.equal(summary.completedAmount, 4000000);
  assert.equal(summary.notFinalizedCount, 2);
  assert.equal(summary.notFinalizedAmount, 5000000);
  assert.equal(summary.rejectedCount, 1);
  assert.equal(summary.failedCustomerSmsCount, 1);

  assert.equal(filterInvoiceReportRows(rows, { filter: 'FINALIZED' }).length, 2);
  assert.equal(filterInvoiceReportRows(rows, { filter: 'NOT_FINALIZED' }).length, 1);
  assert.equal(filterInvoiceReportRows(rows, { filter: 'REJECTED' }).length, 1);
  assert.equal(filterInvoiceReportRows(rows, { filter: 'ALL', salesRepId: 9 }).length, 1);
  assert.equal(filterInvoiceReportRows(rows, { filter: 'ALL', query: 'تخفیف' }).length, 1);
});

test('CSV export neutralizes formula injection and escapes quotes', () => {
  assert.equal(escapeCsvCell('=cmd|"/c calc"!A0'), '"\'=cmd|""/c calc""!A0"');
  assert.equal(escapeCsvCell('+989123456789'), '"\'+989123456789"');
  const rows = buildInvoiceReportRows([makeOrder({ customerName: 'شرکت "آلفا"' })], []);
  const csv = generateInvoicesCsv(rows);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"شرکت ""آلفا"""'));
});
