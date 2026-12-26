export type SepidarAmountUnit = 'RIAL' | 'TOMAN';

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
  if (!/^\d{8}$/.test(serial)) {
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
