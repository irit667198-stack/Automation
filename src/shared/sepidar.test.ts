import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SEPIDAR_SETTINGS,
  normalizeSepidarBaseUrl,
  normalizeSepidarCustomers,
  normalizeSepidarInvoices,
  normalizeSepidarItems,
  normalizeSepidarQuotations,
  parseSepidarSerial,
  formatSepidarOrderItemsSummary,
  formatThousandsInput,
  normalizeEnglishDigits,
  parseAmountInput,
  sumSepidarOrderLineItems,
  toPublicSepidarSettings,
  toTomanFromSepidarAmount,
  unwrapSepidarList,
  uuidToDotNetGuidBytesLE,
  uuidToRawBytesBE,
} from './sepidar.ts';

test('normalizeSepidarBaseUrl allows LAN HTTP URLs and blocks metadata or non-http schemes', () => {
  assert.equal(normalizeSepidarBaseUrl('http://192.168.6.12:7373/'), 'http://192.168.6.12:7373');
  assert.equal(normalizeSepidarBaseUrl('https://erp.example.com/api/'), 'https://erp.example.com/api');
  assert.equal(normalizeSepidarBaseUrl('http://169.254.169.254/latest/meta-data'), null);
  assert.equal(normalizeSepidarBaseUrl('http://metadata.google.internal/computeMetadata'), null);
  assert.equal(normalizeSepidarBaseUrl('ftp://192.168.6.12:7373'), null);
  assert.equal(normalizeSepidarBaseUrl('http://user:pass@192.168.6.12:7373'), null);
  assert.equal(normalizeSepidarBaseUrl('not-a-url'), null);
});

test('parseSepidarSerial validates 8-char serial (numeric prefix + alphanumeric suffix) and builds 16-byte AES key', () => {
  const parsed = parseSepidarSerial('10245678');
  assert.deepEqual(parsed, {
    serial: '10245678',
    integrationId: 1024,
    aesKeyUtf8: '1024567810245678',
  });
  const alphaParsed = parseSepidarSerial('1024Ab9Z');
  assert.deepEqual(alphaParsed, {
    serial: '1024Ab9Z',
    integrationId: 1024,
    aesKeyUtf8: '1024Ab9Z1024Ab9Z',
  });
  assert.equal(parseSepidarSerial('1234'), null);
  assert.equal(parseSepidarSerial('00001234'), null);
  assert.equal(parseSepidarSerial('abcd1234'), null);
  assert.equal(parseSepidarSerial('1024AB-1'), null);
});

test('toPublicSepidarSettings masks sensitive credentials and tokens', () => {
  const pub = toPublicSepidarSettings({
    ...DEFAULT_SEPIDAR_SETTINGS,
    enabled: true,
    serial: '12345678',
    integrationId: 1234,
    password: 'super-secret-password',
    publicKeyXml: '<RSAKeyValue><Modulus>abc</Modulus></RSAKeyValue>',
    token: 'jwt-secret-token',
  });
  assert.equal(pub.serialMasked, '1234••••');
  assert.equal(pub.hasPassword, true);
  assert.equal(pub.isRegistered, true);
  assert.equal(pub.hasActiveToken, true);
  assert.equal('password' in pub, false);
  assert.equal('publicKeyXml' in pub, false);
  assert.equal('token' in pub, false);
});

test('unwrapSepidarList and normalizers handle paginated envelopes and Sepidar API typos', () => {
  assert.equal(unwrapSepidarList([{ id: 1 }]).length, 1);
  assert.equal(unwrapSepidarList({ Result: [{ id: 1 }, { id: 2 }] }).length, 2);

  const customers = normalizeSepidarCustomers({
    Result: [
      { CustomerID: 10, Code: 'C-10', Title: 'شرکت پارس', PhoneNumber: '02188887777', Mobile: '09121112233' },
    ],
  });
  assert.equal(customers[0].id, 10);
  assert.equal(customers[0].title, 'شرکت پارس');

  const items = normalizeSepidarItems({
    itemsPayload: [{ ItemID: 5, Code: 'I-5', Title: 'کالای تست' }],
    pricesPayload: { Result: [{ ItemRef: 5, Fee: 2500000 }] },
    inventoriesPayload: {
      Result: [
        { ItemRef: 5, StockeRef: 1, Qunatity: 12 },
        { ItemRef: 5, StockRef: 2, Quantity: 3 },
      ],
    },
    stocksPayload: [
      { StockID: 1, Code: '1', Title: 'انبار مرکزی' },
      { StockID: 2, Code: '2', Title: 'انبار شعبه' },
    ],
  });
  assert.equal(items[0].price, 2500000);
  assert.equal(items[0].totalInventory, 15);
  assert.equal(items[0].stockBreakdown[0].stockTitle, 'انبار مرکزی');
  assert.equal(items[0].stockBreakdown[1].quantity, 3);

  const map = new Map([[10, 'شرکت پارس']]);
  const quotes = normalizeSepidarQuotations([{ ID: 7, Number: '101', CustomerRef: 10, Price: 100, Discount: 10, Tax: 9, NetPrice: 99 }], map);
  assert.equal(quotes[0].customerTitle, 'شرکت پارس');
  assert.equal(quotes[0].netPrice, 99);

  const invoices = normalizeSepidarInvoices([{ InvoiceID: 9, Number: '202', CustomerRef: 10, QuotationRef: 7, NetPrice: 5000000 }], map);
  assert.equal(invoices[0].quotationRef, 7);
  assert.equal(invoices[0].customerTitle, 'شرکت پارس');
});

test('uuidToRawBytesBE and uuidToDotNetGuidBytesLE produce exact 16-byte RFC and .NET Guid layouts', () => {
  const sample = '01020304-0506-0708-090a-0b0c0d0e0f10';
  const be = Buffer.from(uuidToRawBytesBE(sample)).toString('hex');
  assert.equal(be, '0102030405060708090a0b0c0d0e0f10');
  const le = Buffer.from(uuidToDotNetGuidBytesLE(sample)).toString('hex');
  assert.equal(le, '0403020106050807090a0b0c0d0e0f10');
  assert.throws(() => uuidToRawBytesBE('not-a-uuid'));
});

test('toTomanFromSepidarAmount, sumSepidarOrderLineItems, and formatSepidarOrderItemsSummary work accurately', () => {
  assert.equal(toTomanFromSepidarAmount(1_500_000, 'RIAL'), 150_000);
  assert.equal(toTomanFromSepidarAmount(150_000, 'TOMAN'), 150_000);
  assert.equal(toTomanFromSepidarAmount(null, 'RIAL'), null);
  assert.equal(toTomanFromSepidarAmount(-5, 'RIAL'), null);

  const items = [
    { itemId: 1, code: '101', title: 'کابل شبکه', quantity: 2, unitPriceToman: 150_000, sepidarPriceRaw: 1_500_000, inventory: 10 },
    { itemId: 2, code: '', title: 'سوکت RJ45', quantity: 5, unitPriceToman: 10_000, sepidarPriceRaw: 100_000, inventory: 50 },
  ];
  assert.equal(sumSepidarOrderLineItems(items), 350_000);
  const summary = formatSepidarOrderItemsSummary(items);
  assert.match(summary, /1\. کابل شبکه \(کد 101\) × 2 — فی: 150,000 تومان — جمع: 300,000 تومان/);
  assert.match(summary, /2\. سوکت RJ45 × 5 — فی: 10,000 تومان — جمع: 50,000 تومان/);
});

test('normalizeEnglishDigits, parseAmountInput, and formatThousandsInput format prices cleanly', () => {
  assert.equal(normalizeEnglishDigits('۱٬۲۵۰٬۰۰۰'), '1٬250٬000');
  assert.equal(parseAmountInput('۱۵,۰۰۰,۰۰۰'), 15_000_000);
  assert.equal(parseAmountInput('1,234,567'), 1_234_567);
  assert.equal(parseAmountInput(''), 0);
  assert.equal(formatThousandsInput(15_000_000), '15,000,000');
  assert.equal(formatThousandsInput('۱۵۰۰۰۰۰'), '1,500,000');
  assert.equal(formatThousandsInput('000500'), '500');
  assert.equal(formatThousandsInput(''), '');
});


