export type SepidarAmountUnit = 'RIAL' | 'TOMAN';
export type SepidarEncMode = 'raw_be' | 'raw_le' | 'utf8' | 'raw_be_oaep' | 'raw_le_oaep';

export interface SepidarSettings {
  enabled: boolean;
  baseUrl: string;
  serial: string;
  integrationId: number | null;
  generationVersion: string;
  username: string;
  password: string;
  publicKeyXml: string;
  token: string;
  tokenObtainedAt: string | null;
  registeredAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  amountUnit: SepidarAmountUnit;
  encMode?: SepidarEncMode;
}

export interface SepidarPublicSettings {
  enabled: boolean;
  baseUrl: string;
  serialMasked: string;
  hasSerial: boolean;
  integrationId: number | null;
  generationVersion: string;
  username: string;
  hasPassword: boolean;
  isRegistered: boolean;
  hasActiveToken: boolean;
  tokenObtainedAt: string | null;
  registeredAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  amountUnit: SepidarAmountUnit;
}

export const DEFAULT_SEPIDAR_SETTINGS: SepidarSettings = {
  enabled: false,
  baseUrl: 'http://192.168.6.12:7373',
  serial: '',
  integrationId: null,
  generationVersion: '110',
  username: '',
  password: '',
  publicKeyXml: '',
  token: '',
  tokenObtainedAt: null,
  registeredAt: null,
  lastSyncAt: null,
  lastError: null,
  amountUnit: 'RIAL',
  encMode: 'raw_be',
};

export interface SepidarCustomer {
  id: number;
  code: string;
  title: string;
  phoneNumber: string;
  mobile: string;
  economicCode: string;
  nationalId: string;
  address: string;
  isActive: boolean;
}

export interface SepidarStock {
  id: number;
  code: string;
  title: string;
  isActive: boolean;
}

export interface SepidarStockBreakdown {
  stockId: number;
  stockTitle: string;
  quantity: number;
}

export interface SepidarItem {
  id: number;
  code: string;
  title: string;
  barcode: string;
  isActive: boolean;
  price: number | null;
  totalInventory: number;
  stockBreakdown: SepidarStockBreakdown[];
}

export interface SepidarQuotation {
  id: number;
  number: string;
  date: string;
  customerId: number | null;
  customerTitle: string;
  price: number;
  discount: number;
  tax: number;
  netPrice: number;
  isClosed: boolean;
}

export interface SepidarInvoice {
  id: number;
  number: string;
  date: string;
  customerId: number | null;
  customerTitle: string;
  quotationRef: number | null;
  price: number;
  discount: number;
  tax: number;
  netPrice: number;
}

function maskSerial(serial: string): string {
  const s = serial.trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return `${s.slice(0, 4)}••••`;
}

export function toPublicSepidarSettings(settings: SepidarSettings): SepidarPublicSettings {
  return {
    enabled: Boolean(settings.enabled),
    baseUrl: settings.baseUrl,
    serialMasked: maskSerial(settings.serial),
    hasSerial: Boolean(settings.serial.trim()),
    integrationId: settings.integrationId,
    generationVersion: settings.generationVersion || '110',
    username: settings.username,
    hasPassword: Boolean(settings.password),
    isRegistered: Boolean(settings.publicKeyXml && settings.integrationId),
    hasActiveToken: Boolean(settings.token),
    tokenObtainedAt: settings.tokenObtainedAt,
    registeredAt: settings.registeredAt,
    lastSyncAt: settings.lastSyncAt,
    lastError: settings.lastError,
    amountUnit: settings.amountUnit === 'TOMAN' ? 'TOMAN' : 'RIAL',
  };
}

/**
 * Validates and normalizes a Sepidar Web Service base URL.
 * Intentionally allows private LAN IPv4 addresses (like http://192.168.6.12:7373)
 * while blocking cloud metadata hosts and non-http(s) schemes.
 */
export function normalizeSepidarBaseUrl(raw: string): string | null {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal')
  ) {
    return null;
  }

  return `${parsed.protocol}//${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`.replace(/\/+$/, '');
}

/**
 * Sepidar uses an 8-character device serial:
 * - IntegrationID = numeric value of first 4 digits
 * - AES-128-CBC key = serial concatenated twice (16 UTF-8 bytes)
 */
export function parseSepidarSerial(raw: string): {
  serial: string;
  integrationId: number;
  aesKeyUtf8: string;
} | null {
  const serial = (raw || '').trim();
  if (!/^\d{4}[A-Za-z0-9]{4}$/.test(serial)) {
    return null;
  }
  const integrationId = Number(serial.slice(0, 4));
  if (!Number.isInteger(integrationId) || integrationId <= 0) {
    return null;
  }
  return {
    serial,
    integrationId,
    aesKeyUtf8: serial.repeat(2),
  };
}

/**
 * Converts a standard UUID string to 16 raw big-endian bytes (RFC 4122 / Python uuid.bytes).
 */
export function uuidToRawBytesBE(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, '').trim();
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) {
    throw new Error('Invalid UUID format');
  }
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Converts a standard UUID string to 16 raw little-endian .NET Guid.ToByteArray() bytes.
 * First 3 segments are reversed (4, 2, 2 bytes); last 2 segments stay big-endian (8 bytes).
 */
export function uuidToDotNetGuidBytesLE(uuid: string): Uint8Array {
  const be = uuidToRawBytesBE(uuid);
  const out = new Uint8Array(16);
  // Data1 (4 bytes LE)
  out[0] = be[3];
  out[1] = be[2];
  out[2] = be[1];
  out[3] = be[0];
  // Data2 (2 bytes LE)
  out[4] = be[5];
  out[5] = be[4];
  // Data3 (2 bytes LE)
  out[6] = be[7];
  out[7] = be[6];
  // Data4 (8 bytes BE)
  out.set(be.subarray(8, 16), 8);
  return out;
}

export function unwrapSepidarList(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
  }
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    const candidate = obj.Result ?? obj.result ?? obj.Data ?? obj.data ?? obj.Items ?? obj.items;
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
    }
  }
  return [];
}

function asStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function asNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function asBool(val: unknown, fallback = true): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  return fallback;
}

export function normalizeSepidarCustomers(payload: unknown): SepidarCustomer[] {
  return unwrapSepidarList(payload).map((row) => {
    const id = asNum(row.CustomerID ?? row.ID ?? row.id);
    const addresses = Array.isArray(row.Addresses) ? row.Addresses : [];
    const firstAddr = addresses[0] && typeof addresses[0] === 'object' ? (addresses[0] as Record<string, unknown>) : null;
    return {
      id,
      code: asStr(row.Code ?? row.code ?? row.Number),
      title: asStr(row.Title ?? row.FullName ?? row.Name ?? row.title) || `مشتری ${id}`,
      phoneNumber: asStr(row.PhoneNumber ?? row.Phone ?? row.Tel ?? firstAddr?.PhoneNumber),
      mobile: asStr(row.Mobile ?? row.CellPhone ?? firstAddr?.Mobile),
      economicCode: asStr(row.EconomicCode ?? row.economicCode),
      nationalId: asStr(row.NationalID ?? row.NationalCode ?? row.nationalId),
      address: asStr(row.Address ?? firstAddr?.Address),
      isActive: asBool(row.IsActive ?? row.isActive, true),
    };
  });
}

export function normalizeSepidarStocks(payload: unknown): SepidarStock[] {
  return unwrapSepidarList(payload).map((row) => {
    const id = asNum(row.StockID ?? row.ID ?? row.id);
    return {
      id,
      code: asStr(row.Code ?? row.code),
      title: asStr(row.Title ?? row.Name ?? row.title) || `انبار ${id}`,
      isActive: asBool(row.IsActive ?? row.isActive, true),
    };
  });
}

export function normalizeSepidarItems(params: {
  itemsPayload: unknown;
  pricesPayload: unknown;
  inventoriesPayload: unknown;
  stocksPayload: unknown;
}): SepidarItem[] {
  const stocks = normalizeSepidarStocks(params.stocksPayload);
  const stockTitleById = new Map<number, string>();
  for (const s of stocks) {
    stockTitleById.set(s.id, s.title);
  }

  // PriceNoteItems: pick latest positive Fee per ItemRef
  const priceByItemId = new Map<number, number>();
  for (const row of unwrapSepidarList(params.pricesPayload)) {
    const itemRef = asNum(row.ItemRef ?? row.ItemID ?? row.itemRef);
    const fee = asNum(row.Fee ?? row.Price ?? row.fee, -1);
    if (itemRef > 0 && fee >= 0) {
      priceByItemId.set(itemRef, fee);
    }
  }

  // Inventories: handle Sepidar's known typos ("StockeRef" and "Qunatity") gracefully
  const breakdownByItemId = new Map<number, Map<number, number>>();
  for (const row of unwrapSepidarList(params.inventoriesPayload)) {
    const itemRef = asNum(row.ItemRef ?? row.ItemID ?? row.itemRef);
    const stockRef = asNum(row.StockRef ?? row.StockeRef ?? row.StockID ?? row.stockRef);
    const qty = asNum(row.Quantity ?? row.Qunatity ?? row.quantity, 0);
    if (itemRef <= 0) continue;

    let perStock = breakdownByItemId.get(itemRef);
    if (!perStock) {
      perStock = new Map<number, number>();
      breakdownByItemId.set(itemRef, perStock);
    }
    perStock.set(stockRef, (perStock.get(stockRef) || 0) + qty);
  }

  return unwrapSepidarList(params.itemsPayload).map((row) => {
    const id = asNum(row.ItemID ?? row.ID ?? row.id);
    const perStock = breakdownByItemId.get(id);
    const stockBreakdown: SepidarStockBreakdown[] = [];
    let totalInventory = 0;

    if (perStock) {
      for (const [stockId, quantity] of perStock.entries()) {
        totalInventory += quantity;
        stockBreakdown.push({
          stockId,
          stockTitle: stockTitleById.get(stockId) || (stockId > 0 ? `انبار ${stockId}` : 'موجودی کل'),
          quantity,
        });
      }
    }

    const fallbackPrice = row.SalePrice ?? row.Price ?? row.Fee;
    const price = priceByItemId.has(id)
      ? priceByItemId.get(id)!
      : fallbackPrice !== undefined && fallbackPrice !== null && Number.isFinite(Number(fallbackPrice))
        ? Number(fallbackPrice)
        : null;

    return {
      id,
      code: asStr(row.Code ?? row.code),
      title: asStr(row.Title ?? row.Name ?? row.title) || `کالا ${id}`,
      barcode: asStr(row.Barcode ?? row.barcode),
      isActive: asBool(row.IsActive ?? row.isActive, true),
      price,
      totalInventory,
      stockBreakdown,
    };
  });
}

export function normalizeSepidarQuotations(
  payload: unknown,
  customerTitleById: Map<number, string>,
): SepidarQuotation[] {
  return unwrapSepidarList(payload).map((row) => {
    const id = asNum(row.ID ?? row.QuotationID ?? row.id);
    const customerIdRaw = row.CustomerRef ?? row.CustomerID ?? row.customerRef;
    const customerId = customerIdRaw ? asNum(customerIdRaw, 0) || null : null;
    const customerTitle =
      asStr(row.CustomerTitle ?? row.CustomerName) ||
      (customerId ? customerTitleById.get(customerId) || `مشتری ${customerId}` : '—');
    const price = asNum(row.Price ?? row.GrossPrice ?? 0);
    const discount = asNum(row.Discount ?? 0);
    const tax = asNum(row.Tax ?? row.TaxAmount ?? 0) + asNum(row.Duty ?? 0);
    const netPrice = asNum(row.NetPrice ?? price - discount + tax);

    return {
      id,
      number: asStr(row.Number ?? row.Code ?? id),
      date: asStr(row.Date ?? row.IssueDate ?? row.CreatedAt),
      customerId,
      customerTitle,
      price,
      discount,
      tax,
      netPrice,
      isClosed: Boolean(row.IsClosed ?? row.Closed ?? false),
    };
  });
}

export function normalizeSepidarInvoices(
  payload: unknown,
  customerTitleById: Map<number, string>,
): SepidarInvoice[] {
  return unwrapSepidarList(payload).map((row) => {
    const id = asNum(row.InvoiceID ?? row.ID ?? row.id);
    const customerIdRaw = row.CustomerRef ?? row.CustomerID ?? row.customerRef;
    const customerId = customerIdRaw ? asNum(customerIdRaw, 0) || null : null;
    const customerTitle =
      asStr(row.CustomerTitle ?? row.CustomerName) ||
      (customerId ? customerTitleById.get(customerId) || `مشتری ${customerId}` : '—');
    const quotationRefRaw = row.QuotationRef ?? row.quotationRef;
    const quotationRef = quotationRefRaw ? asNum(quotationRefRaw, 0) || null : null;
    const price = asNum(row.Price ?? row.GrossPrice ?? 0);
    const discount = asNum(row.Discount ?? 0);
    const tax = asNum(row.Tax ?? row.TaxAmount ?? 0) + asNum(row.Duty ?? 0);
    const netPrice = asNum(row.NetPrice ?? price - discount + tax);

    return {
      id,
      number: asStr(row.Number ?? row.Code ?? id),
      date: asStr(row.Date ?? row.IssueDate ?? row.CreatedAt),
      customerId,
      customerTitle,
      quotationRef,
      price,
      discount,
      tax,
      netPrice,
    };
  });
}

export interface SepidarOrderLineItem {
  itemId: number;
  code: string;
  title: string;
  quantity: number;
  unitPriceToman: number;
  sepidarPriceRaw: number | null;
  inventory: number;
}

/**
 * Converts a raw Sepidar price to Toman (the workflow order currency).
 * Sepidar defaults to RIAL, so amounts are divided by 10 when sourceUnit === 'RIAL'.
 */
export function toTomanFromSepidarAmount(
  amount: number | null | undefined,
  sourceUnit: SepidarAmountUnit,
): number | null {
  if (amount === null || amount === undefined || !Number.isFinite(amount) || amount < 0) {
    return null;
  }
  return sourceUnit === 'RIAL' ? Math.round(amount / 10) : Math.round(amount);
}

export function sumSepidarOrderLineItems(items: SepidarOrderLineItem[]): number {
  let total = 0;
  for (const item of items) {
    const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 0;
    const price = Number.isFinite(item.unitPriceToman) && item.unitPriceToman >= 0 ? item.unitPriceToman : 0;
    total += Math.round(qty * price);
  }
  return total;
}

export function formatSepidarOrderItemsSummary(items: SepidarOrderLineItem[]): string {
  const valid = items.filter((it) => it.title.trim() && it.quantity > 0);
  if (valid.length === 0) return '';
  return valid
    .map((item, idx) => {
      const codePart = item.code ? ` (کد ${item.code})` : '';
      const lineTotal = Math.round(item.quantity * Math.max(0, item.unitPriceToman));
      const unitStr = Math.max(0, Math.round(item.unitPriceToman)).toLocaleString('en-US');
      const totalStr = lineTotal.toLocaleString('en-US');
      return `${idx + 1}. ${item.title}${codePart} × ${item.quantity} — فی: ${unitStr} تومان — جمع: ${totalStr} تومان`;
    })
    .join('\n');
}

export function normalizeEnglishDigits(raw: string): string {
  return String(raw || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function parseAmountInput(raw: string | number): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }
  const digitsOnly = normalizeEnglishDigits(raw).replace(/[^\d]/g, '');
  if (!digitsOnly) return 0;
  const n = Number(digitsOnly);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

export function formatThousandsInput(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return '';
    return Math.round(raw).toLocaleString('en-US');
  }
  const digitsOnly = normalizeEnglishDigits(raw).replace(/[^\d]/g, '');
  if (!digitsOnly) return '';
  const stripped = digitsOnly.replace(/^0+(?=\d)/, '');
  return stripped.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}


