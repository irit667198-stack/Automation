import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMelipayamakPatternText,
  canPerformStep,
  formatToman,
  getDefaultPermissionsForRole,
  getNextStatus,
  renderSmsTemplate,
  toPersianDigits,
  type OrderStatus,
} from './workflow';

test('8-step workflow state machine transitions strictly in order', () => {
  let status: OrderStatus | null = 'PENDING_SALES_MANAGER_PROFORMA';

  // Step 2: reject -> resubmit -> approve
  status = getNextStatus(status, 'MANAGER_REJECT_PROFORMA');
  assert.equal(status, 'REJECTED_BY_SALES_MANAGER');

  status = getNextStatus(status, 'RESUBMIT_PROFORMA');
  assert.equal(status, 'PENDING_SALES_MANAGER_PROFORMA');

  status = getNextStatus(status, 'MANAGER_APPROVE_PROFORMA');
  assert.equal(status, 'PENDING_FINANCE');

  // Step 3: finance approve -> returned to sales rep
  status = getNextStatus(status, 'FINANCE_APPROVE');
  assert.equal(status, 'RETURNED_TO_SALES_REP');

  // Step 4: sales rep accounting confirm -> pending final sales manager
  status = getNextStatus(status, 'SALES_CONFIRM_ACCOUNTING');
  assert.equal(status, 'PENDING_FINAL_SALES_MANAGER');

  // Step 5: final sales manager approve -> ready for customer
  status = getNextStatus(status, 'MANAGER_FINAL_APPROVE');
  assert.equal(status, 'READY_FOR_CUSTOMER');

  // Step 6: customer sign -> customer approved
  status = getNextStatus(status, 'CUSTOMER_SIGN');
  assert.equal(status, 'CUSTOMER_APPROVED');

  // Step 7: dispatch to warehouse -> pending warehouse
  status = getNextStatus(status, 'DISPATCH_TO_WAREHOUSE');
  assert.equal(status, 'PENDING_WAREHOUSE');

  // Step 8: warehouse fulfill -> completed
  status = getNextStatus(status, 'WAREHOUSE_FULFILL');
  assert.equal(status, 'COMPLETED');

  // Invalid skip from PENDING_FINANCE directly to COMPLETED is rejected
  assert.equal(getNextStatus('PENDING_FINANCE', 'WAREHOUSE_FULFILL'), null);
});

test('granular permission checks enforce warehouse dispatcher and sales rep ownership', () => {
  const salesRep1 = {
    id: 2,
    role: 'SALES_REP' as const,
    isActive: true,
    permissions: getDefaultPermissionsForRole('SALES_REP'),
  };
  const salesRep2 = {
    id: 99,
    role: 'SALES_REP' as const,
    isActive: true,
    permissions: getDefaultPermissionsForRole('SALES_REP'),
  };
  const dispatcher = {
    id: 5,
    role: 'DISPATCHER' as const,
    isActive: true,
    permissions: getDefaultPermissionsForRole('DISPATCHER'),
  };
  const warehouse = {
    id: 6,
    role: 'WAREHOUSE' as const,
    isActive: true,
    permissions: getDefaultPermissionsForRole('WAREHOUSE'),
  };

  // Only creator salesRep1 can confirm accounting for their order
  assert.equal(
    canPerformStep(salesRep1, { status: 'RETURNED_TO_SALES_REP', createdById: 2 }, 'SALES_CONFIRM_ACCOUNTING'),
    true,
  );
  assert.equal(
    canPerformStep(salesRep2, { status: 'RETURNED_TO_SALES_REP', createdById: 2 }, 'SALES_CONFIRM_ACCOUNTING'),
    false,
  );

  // Only designated dispatcher can dispatch to warehouse, not warehouse or sales rep
  assert.equal(
    canPerformStep(dispatcher, { status: 'CUSTOMER_APPROVED', createdById: 2 }, 'DISPATCH_TO_WAREHOUSE'),
    true,
  );
  assert.equal(
    canPerformStep(salesRep1, { status: 'CUSTOMER_APPROVED', createdById: 2 }, 'DISPATCH_TO_WAREHOUSE'),
    false,
  );
  assert.equal(
    canPerformStep(warehouse, { status: 'CUSTOMER_APPROVED', createdById: 2 }, 'DISPATCH_TO_WAREHOUSE'),
    false,
  );

  // Inactive user cannot perform any action
  assert.equal(
    canPerformStep({ ...dispatcher, isActive: false }, { status: 'CUSTOMER_APPROVED', createdById: 2 }, 'DISPATCH_TO_WAREHOUSE'),
    false,
  );
});

test('SMS template rendering and Persian number formatting work cleanly', () => {
  const rendered = renderSmsTemplate(
    'مشتری {customer} فاکتور {invoice_no} مبلغ {amount} لینک {link}',
    {
      customer: 'شرکت پارس',
      invoice_no: 'INV-1405-1001',
      amount: '۱۲٬۵۰۰٬۰۰۰',
      link: 'https://example.com/verify-invoice/abc',
    },
  );
  assert.equal(rendered, 'مشتری شرکت پارس فاکتور INV-1405-1001 مبلغ ۱۲٬۵۰۰٬۰۰۰ لینک https://example.com/verify-invoice/abc');
  assert.equal(toPersianDigits('09120000001'), '۰۹۱۲۰۰۰۰۰۰۱');
  assert.ok(formatToman(12500000).length > 0);
});

test('buildMelipayamakPatternText handles single-var fallback, multi-var specs, and semicolon escaping', () => {
  // Legacy empty argsTemplate sends sanitized single message
  assert.equal(
    buildMelipayamakPatternText('', {}, 'سلام; تست پیامک', 'INV-1405-1001'),
    'سلام، تست پیامک',
  );

  // Two-variable pattern: invoice_no;message
  assert.equal(
    buildMelipayamakPatternText(
      'invoice_no;message',
      { order_id: 'ORD-1405-1001', invoice_no: 'INV-1405-1005' },
      'سفارش شما تایید شد; ممنون',
      'ORD-1405-1001',
    ),
    'INV-1405-1005;سفارش شما تایید شد، ممنون',
  );

  // Four-variable customer invoice pattern with braces
  assert.equal(
    buildMelipayamakPatternText(
      '{customer};{invoice_no};{amount};{token}',
      {
        customer: 'شرکت پارس',
        invoice_no: 'INV-1405-1009',
        amount: '۸۲٬۵۰۰٬۰۰۰',
        token: 'abc123token',
      },
      'fallback',
      'ORD-1405-1009',
    ),
    'شرکت پارس;INV-1405-1009;۸۲٬۵۰۰٬۰۰۰;abc123token',
  );
});
