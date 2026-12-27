import crypto from 'node:crypto';
import {
  normalizeSepidarBaseUrl,
  normalizeSepidarCustomers,
  normalizeSepidarInvoices,
  normalizeSepidarItems,
  normalizeSepidarQuotations,
  normalizeSepidarStocks,
  parseSepidarSerial,
  uuidToDotNetGuidBytesLE,
  uuidToRawBytesBE,
  type SepidarCustomer,
  type SepidarEncMode,
  type SepidarInvoice,
  type SepidarItem,
  type SepidarQuotation,
  type SepidarStock,
} from '../shared/sepidar.ts';
import type { DatabaseStore } from './db.ts';

const REQUEST_TIMEOUT_MS = 12_000;
const CACHE_TTL_MS = 60_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const resourceCache = new Map<string, CacheEntry<unknown>>();

export function clearSepidarCache(): void {
  resourceCache.clear();
}

function getCached<T>(key: string): T | null {
  const entry = resourceCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    resourceCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs = CACHE_TTL_MS): void {
  resourceCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function hashPasswordMd5(password: string): string {
  return crypto.createHash('md5').update(password, 'utf8').digest('hex').toLowerCase();
}

export function buildRegisterDevicePayload(serialRaw: string): {
  integrationId: number;
  aesKey: Buffer;
  body: { IntegrationID: number; Cypher: string; IV: string };
} {
  const parsed = parseSepidarSerial(serialRaw);
  if (!parsed) {
    throw new Error('سریال دستگاه سپیدار باید ۸ کاراکتر باشد (۴ کاراکتر اول عدد و بقیه عدد یا حرف انگلیسی).');
  }
  const aesKey = Buffer.from(parsed.aesKeyUtf8, 'utf8');
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-128-cbc', aesKey, iv);
  let encrypted = cipher.update(String(parsed.integrationId), 'utf8', 'base64');
  encrypted += cipher.final('base64');
  return {
    integrationId: parsed.integrationId,
    aesKey,
    body: {
      IntegrationID: parsed.integrationId,
      Cypher: encrypted,
      IV: iv.toString('base64'),
    },
  };
}

export function decryptRegisterDeviceResponse(
  aesKey: Buffer,
  cypherBase64: string,
  ivBase64: string,
): string {
  const iv = Buffer.from(ivBase64, 'base64');
  const decipher = crypto.createDecipheriv('aes-128-cbc', aesKey, iv);
  let decrypted = decipher.update(cypherBase64, 'base64', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted.trim();
}

function base64ToBase64Url(b64: string): string {
  return b64.replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function parseRsaPublicKeyXmlToKeyObject(xml: string): crypto.KeyObject {
  const modMatch = xml.match(/<Modulus>([^<]+)<\/Modulus>/i);
  const expMatch = xml.match(/<Exponent>([^<]+)<\/Exponent>/i);
  if (!modMatch || !expMatch) {
    throw new Error('کلید عمومی دریافتی از سپیدار معتبر نیست (فرمت RSAKeyValue یافت نشد).');
  }
  const n = base64ToBase64Url(modMatch[1]);
  const e = base64ToBase64Url(expMatch[1]);
  return crypto.createPublicKey({
    key: { kty: 'RSA', n, e },
    format: 'jwk',
  });
}

const ENC_MODE_ORDER: readonly SepidarEncMode[] = [
  'raw_be',
  'raw_le',
  'utf8',
  'raw_be_oaep',
  'raw_le_oaep',
] as const;

export function buildArbitraryCodeHeaders(
  publicKeyXml: string,
  mode: SepidarEncMode = 'raw_be',
): {
  ArbitraryCode: string;
  EncArbitraryCode: string;
} {
  const publicKey = parseRsaPublicKeyXmlToKeyObject(publicKeyXml);
  const arbitraryCode = crypto.randomUUID();

  let plainBytes: Buffer;
  let padding: number = crypto.constants.RSA_PKCS1_PADDING;

  if (mode === 'raw_be') {
    plainBytes = Buffer.from(uuidToRawBytesBE(arbitraryCode));
  } else if (mode === 'raw_le') {
    plainBytes = Buffer.from(uuidToDotNetGuidBytesLE(arbitraryCode));
  } else if (mode === 'raw_be_oaep') {
    plainBytes = Buffer.from(uuidToRawBytesBE(arbitraryCode));
    padding = crypto.constants.RSA_PKCS1_OAEP_PADDING;
  } else if (mode === 'raw_le_oaep') {
    plainBytes = Buffer.from(uuidToDotNetGuidBytesLE(arbitraryCode));
    padding = crypto.constants.RSA_PKCS1_OAEP_PADDING;
  } else {
    plainBytes = Buffer.from(arbitraryCode, 'utf8');
  }

  const encrypted = crypto.publicEncrypt(
    {
      key: publicKey,
      padding,
    },
    plainBytes,
  );
  return {
    ArbitraryCode: arbitraryCode,
    EncArbitraryCode: encrypted.toString('base64'),
  };
}

function isKeyMismatchError(status: number, msg: string): boolean {
  if (status !== 401 && status !== 400) return false;
  const lower = msg.toLowerCase();
  return (
    msg.includes('عدم تطابق') ||
    msg.includes('کلید') ||
    lower.includes('api') ||
    lower.includes('arbitrary') ||
    lower.includes('mismatch') ||
    lower.includes('decrypt')
  );
}

function friendlyNetworkError(err: unknown, baseUrl: string): string {
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e?.cause?.code || '';
  if (e?.name === 'AbortError' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ETIMEDOUT') {
    return `اتصال به سرور سپیدار (${baseUrl}) بیش از حد طول کشید. از روشن بودن سرویس‌دهنده سپیدار و دسترسی شبکه مطمئن شوید.`;
  }
  if (code === 'ECONNREFUSED') {
    return `پورت وب‌سرویس در آدرس ${baseUrl} پاسخ نمی‌دهد. بررسی کنید سپیدار در حالت سرویس‌دهنده فعال باشد و فایروال ویندوز پورت را نبسته باشد.`;
  }
  if (code === 'ENOTFOUND' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return `دسترسی شبکه به سرور سپیدار (${baseUrl}) برقرار نشد.`;
  }
  return e?.message || 'خطای نامشخص در ارتباط با وب‌سرویس سپیدار.';
}

async function fetchJsonWithTimeout(url: string, init: RequestInit): Promise<{ status: number; json: unknown; text: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, text };
  } finally {
    clearTimeout(timeout);
  }
}

function extractApiErrorMessage(json: unknown, text: string, status: number): string {
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    const msg = obj.Message ?? obj.message ?? obj.Error ?? obj.error ?? obj.ExceptionMessage;
    if (typeof msg === 'string' && msg.trim()) {
      return `${msg.trim()} (کد ${status})`;
    }
  }
  if (status === 401) return 'احراز هویت با سپیدار ناموفق بود. نام کاربری، رمز عبور یا ثبت دستگاه را بررسی کنید.';
  if (status === 403) return 'کاربر سپیدار مجوز دسترسی به این بخش را ندارد.';
  if (status === 404) return 'مسیر وب‌سرویس روی این نسخه سپیدار یافت نشد.';
  return text.trim().slice(0, 200) || `خطای وب‌سرویس سپیدار (کد ${status})`;
}

export async function registerSepidarDevice(store: DatabaseStore): Promise<{ integrationId: number; registeredAt: string }> {
  const settings = store.getSepidarSettings();
  const baseUrl = normalizeSepidarBaseUrl(settings.baseUrl);
  if (!baseUrl) {
    throw new Error('آدرس سرور سپیدار معتبر نیست.');
  }

  const { integrationId, aesKey, body } = buildRegisterDevicePayload(settings.serial);
  let res: { status: number; json: unknown; text: string };
  try {
    res = await fetchJsonWithTimeout(`${baseUrl}/api/Devices/Register/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        GenerationVersion: settings.generationVersion || '110',
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    const msg = friendlyNetworkError(err, baseUrl);
    store.updateSepidarSettings({ ...settings, lastError: msg });
    throw new Error(msg);
  }

  if (res.status < 200 || res.status >= 300 || !res.json || typeof res.json !== 'object') {
    const msg = extractApiErrorMessage(res.json, res.text, res.status);
    store.updateSepidarSettings({ ...settings, lastError: msg });
    throw new Error(msg);
  }

  const payload = res.json as Record<string, unknown>;
  const cypher = typeof payload.Cypher === 'string' ? payload.Cypher : '';
  const iv = typeof payload.IV === 'string' ? payload.IV : '';
  if (!cypher || !iv) {
    const msg = 'پاسخ ثبت دستگاه سپیدار ناقص است (فیلد Cypher یا IV دریافت نشد).';
    store.updateSepidarSettings({ ...settings, lastError: msg });
    throw new Error(msg);
  }

  const publicKeyXml = decryptRegisterDeviceResponse(aesKey, cypher, iv);
  // Validate XML key immediately so bad decryption fails fast
  parseRsaPublicKeyXmlToKeyObject(publicKeyXml);

  const registeredAt = new Date().toISOString();
  store.updateSepidarSettings({
    ...settings,
    baseUrl,
    integrationId,
    publicKeyXml,
    token: '',
    tokenObtainedAt: null,
    registeredAt,
    lastError: null,
  });
  clearSepidarCache();
  return { integrationId, registeredAt };
}

export async function loginSepidar(store: DatabaseStore): Promise<string> {
  const settings = store.getSepidarSettings();
  const baseUrl = normalizeSepidarBaseUrl(settings.baseUrl);
  if (!baseUrl) throw new Error('آدرس سرور سپیدار معتبر نیست.');
  if (!settings.publicKeyXml || !settings.integrationId) {
    throw new Error('ابتدا باید دستگاه را از طریق دکمه «ثبت دستگاه در سپیدار» رجیستر کنید.');
  }
  if (!settings.username.trim() || !settings.password) {
    throw new Error('نام کاربری و رمز عبور سپیدار ثبت نشده است.');
  }

  const preferredMode: SepidarEncMode = settings.encMode && ENC_MODE_ORDER.includes(settings.encMode)
    ? settings.encMode
    : 'raw_be';
  const candidateModes: SepidarEncMode[] = [
    preferredMode,
    ...ENC_MODE_ORDER.filter((m) => m !== preferredMode),
  ];

  let lastMsg = '';
  for (const mode of candidateModes) {
    const arbHeaders = buildArbitraryCodeHeaders(settings.publicKeyXml, mode);
    let res: { status: number; json: unknown; text: string };
    try {
      res = await fetchJsonWithTimeout(`${baseUrl}/api/users/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          GenerationVersion: settings.generationVersion || '110',
          IntegrationID: String(settings.integrationId),
          ...arbHeaders,
        },
        body: JSON.stringify({
          UserName: settings.username.trim(),
          PasswordHash: hashPasswordMd5(settings.password),
        }),
      });
    } catch (err) {
      const msg = friendlyNetworkError(err, baseUrl);
      store.updateSepidarSettings({ ...settings, lastError: msg });
      throw new Error(msg);
    }

    if (res.status >= 200 && res.status < 300 && res.json && typeof res.json === 'object') {
      const data = res.json as Record<string, unknown>;
      const token = String(data.Token ?? data.token ?? data.accessToken ?? '').trim();
      if (!token) {
        const msg = 'ورود به سپیدار پاسخ داد اما توکن احراز هویت دریافت نشد.';
        store.updateSepidarSettings({ ...settings, lastError: msg });
        throw new Error(msg);
      }

      store.updateSepidarSettings({
        ...settings,
        token,
        tokenObtainedAt: new Date().toISOString(),
        lastError: null,
        encMode: mode,
      });
      console.log(`[SEPIDAR] Login succeeded using encMode=${mode}`);
      return token;
    }

    const msg = extractApiErrorMessage(res.json, res.text, res.status);
    lastMsg = msg;
    if (!isKeyMismatchError(res.status, msg)) {
      const cleanUser = settings.username.trim();
      const cleanVersion = settings.generationVersion || '110';
      console.warn(
        `[SEPIDAR] Login rejected status=${res.status} integrationId=${settings.integrationId} username="${cleanUser}" genVersion=${cleanVersion} encMode=${mode} body=${res.text.slice(0, 300)}`,
      );
      const enrichedMsg =
        res.status === 403 && msg.includes('انطباق')
          ? `${msg} | ارسال‌شده به سپیدار ← شناسه دستگاه (IntegrationID): ${settings.integrationId}، نام کاربری: «${cleanUser}»، نسخه: ${cleanVersion}`
          : msg;
      store.updateSepidarSettings({ ...settings, lastError: enrichedMsg });
      throw new Error(`ورود به سپیدار ناموفق بود: ${enrichedMsg}`);
    }
  }

  const finalMsg = `عدم تطابق کلید در ورود به سپیدار (${lastMsg}). لطفاً دوباره دکمه «ثبت دستگاه (Register)» را بزنید و عدد نسخه API (GenerationVersion مثل 110 یا 111) را بررسی کنید.`;
  store.updateSepidarSettings({ ...settings, lastError: finalMsg });
  throw new Error(finalMsg);
}

async function authenticatedGet(
  store: DatabaseStore,
  endpointPath: string,
  allowRetry = true,
): Promise<unknown> {
  const settings = store.getSepidarSettings();
  if (!settings.enabled) {
    throw new Error('اتصال به سپیدار هنوز در پنل مدیریت فعال نشده است.');
  }
  const baseUrl = normalizeSepidarBaseUrl(settings.baseUrl);
  if (!baseUrl) {
    throw new Error('آدرس سرور سپیدار معتبر نیست.');
  }
  if (!settings.publicKeyXml || !settings.integrationId) {
    throw new Error('دستگاه سپیدار هنوز ثبت (Register) نشده است.');
  }

  const token = settings.token || (await loginSepidar(store));
  const activeSettings = store.getSepidarSettings();
  const arbHeaders = buildArbitraryCodeHeaders(
    activeSettings.publicKeyXml,
    activeSettings.encMode || 'raw_be',
  );

  let res: { status: number; json: unknown; text: string };
  try {
    res = await fetchJsonWithTimeout(`${baseUrl}${endpointPath}`, {
      method: 'GET',
      headers: {
        GenerationVersion: settings.generationVersion || '110',
        IntegrationID: String(settings.integrationId),
        Authorization: `Bearer ${token}`,
        ...arbHeaders,
      },
    });
  } catch (err) {
    const msg = friendlyNetworkError(err, baseUrl);
    store.updateSepidarSettings({ ...store.getSepidarSettings(), lastError: msg });
    throw new Error(msg);
  }

  if (res.status === 401 && allowRetry) {
    store.updateSepidarSettings({ ...store.getSepidarSettings(), token: '', tokenObtainedAt: null });
    await loginSepidar(store);
    return authenticatedGet(store, endpointPath, false);
  }

  if (res.status < 200 || res.status >= 300) {
    const msg = extractApiErrorMessage(res.json, res.text, res.status);
    store.updateSepidarSettings({ ...store.getSepidarSettings(), lastError: msg });
    throw new Error(msg);
  }

  store.updateSepidarSettings({
    ...store.getSepidarSettings(),
    lastSyncAt: new Date().toISOString(),
    lastError: null,
  });

  return res.json;
}

export async function testSepidarConnection(store: DatabaseStore): Promise<{
  ok: boolean;
  latencyMs: number;
  stockCount: number;
  message: string;
}> {
  const started = Date.now();
  const settings = store.getSepidarSettings();
  if (!settings.enabled) {
    throw new Error('ابتدا گزینه «فعال‌سازی اتصال سپیدار» را روشن و ذخیره کنید.');
  }
  await loginSepidar(store);
  const stocksRaw = await authenticatedGet(store, '/api/Stocks', false);
  const stocks = normalizeSepidarStocks(stocksRaw);
  const latencyMs = Date.now() - started;
  return {
    ok: true,
    latencyMs,
    stockCount: stocks.length,
    message: `اتصال با سرور سپیدار برقرار شد (${stocks.length} انبار شناسایی شد، زمان پاسخ: ${latencyMs} میلی‌ثانیه).`,
  };
}

export async function getSepidarCustomers(store: DatabaseStore, forceRefresh = false): Promise<SepidarCustomer[]> {
  const key = 'customers';
  if (!forceRefresh) {
    const cached = getCached<SepidarCustomer[]>(key);
    if (cached) return cached;
  }
  const raw = await authenticatedGet(store, '/api/Customers');
  const normalized = normalizeSepidarCustomers(raw);
  setCached(key, normalized);
  return normalized;
}

export async function getSepidarStocks(store: DatabaseStore, forceRefresh = false): Promise<SepidarStock[]> {
  const key = 'stocks';
  if (!forceRefresh) {
    const cached = getCached<SepidarStock[]>(key);
    if (cached) return cached;
  }
  const raw = await authenticatedGet(store, '/api/Stocks');
  const normalized = normalizeSepidarStocks(raw);
  setCached(key, normalized);
  return normalized;
}

export async function getSepidarItems(store: DatabaseStore, forceRefresh = false): Promise<SepidarItem[]> {
  const key = 'items';
  if (!forceRefresh) {
    const cached = getCached<SepidarItem[]>(key);
    if (cached) return cached;
  }
  const [itemsPayload, pricesPayload, inventoriesPayload, stocksPayload] = await Promise.all([
    authenticatedGet(store, '/api/Items'),
    authenticatedGet(store, '/api/PriceNoteItems').catch(() => []),
    authenticatedGet(store, '/api/Items/Inventories').catch(() => []),
    authenticatedGet(store, '/api/Stocks').catch(() => []),
  ]);
  const normalized = normalizeSepidarItems({
    itemsPayload,
    pricesPayload,
    inventoriesPayload,
    stocksPayload,
  });
  setCached(key, normalized);
  return normalized;
}

async function authenticatedGetWithFallback(
  store: DatabaseStore,
  endpointPaths: string[],
  resourceLabel: string,
): Promise<unknown> {
  const settings = store.getSepidarSettings();
  const baseUrl = settings.baseUrl.replace(/\/+$/, '');
  let lastErr: Error | null = null;
  for (const path of endpointPaths) {
    try {
      return await authenticatedGet(store, path);
    } catch (err) {
      const e = err as Error;
      lastErr = e;
      const isNotFound = e.message.includes('404') || e.message.includes('پیدا نشد') || e.message.includes('یافت نشد');
      if (!isNotFound) throw e;
      console.warn(`[SEPIDAR] 404 on ${resourceLabel} path=${path} message=${e.message}`);
    }
  }
  const lastMsg = lastErr?.message || '';
  if (lastMsg.includes('404') || lastMsg.includes('پیدا نشد') || lastMsg.includes('یافت نشد')) {
    throw new Error(
      `مسیر دریافت ${resourceLabel} در این نسخه یا لایسنس سپیدار فعال نیست (کد 404). برای بررسی مسیرهای فعال می‌توانید آدرس ${baseUrl}/swagger را روی سرور سپیدار باز کنید.`,
    );
  }
  throw lastErr || new Error(`مسیر دریافت ${resourceLabel} در سپیدار یافت نشد.`);
}

export async function getSepidarQuotations(store: DatabaseStore, forceRefresh = false): Promise<SepidarQuotation[]> {
  const key = 'quotations';
  if (!forceRefresh) {
    const cached = getCached<SepidarQuotation[]>(key);
    if (cached) return cached;
  }
  const [raw, customers] = await Promise.all([
    authenticatedGetWithFallback(
      store,
      [
        '/api/Quotations',
        '/api/Quotations/',
        '/api/quotations',
        '/api/Quotations/Paginated?limit=100&offset=0',
        '/api/Quotations/Paginated/?limit=100&offset=0',
        '/api/quotations/Paginated/?limit=100&offset=0',
      ],
      'پیش‌فاکتورها',
    ),
    getSepidarCustomers(store, forceRefresh).catch(() => [] as SepidarCustomer[]),
  ]);
  const customerMap = new Map(customers.map((c) => [c.id, c.title]));
  const normalized = normalizeSepidarQuotations(raw, customerMap);
  setCached(key, normalized);
  return normalized;
}

export async function getSepidarInvoices(store: DatabaseStore, forceRefresh = false): Promise<SepidarInvoice[]> {
  const key = 'invoices';
  if (!forceRefresh) {
    const cached = getCached<SepidarInvoice[]>(key);
    if (cached) return cached;
  }
  const [raw, customers] = await Promise.all([
    authenticatedGetWithFallback(
      store,
      [
        '/api/invoices/Paginated/?limit=100&offset=0',
        '/api/invoices/Paginated?limit=100&offset=0',
        '/api/Invoices/Paginated/?limit=100&offset=0',
        '/api/Invoices/Paginated?limit=100&offset=0',
        '/api/invoices',
        '/api/Invoices',
      ],
      'فاکتورهای فروش',
    ),
    getSepidarCustomers(store, forceRefresh).catch(() => [] as SepidarCustomer[]),
  ]);
  const customerMap = new Map(customers.map((c) => [c.id, c.title]));
  const normalized = normalizeSepidarInvoices(raw, customerMap);
  setCached(key, normalized);
  return normalized;
}
