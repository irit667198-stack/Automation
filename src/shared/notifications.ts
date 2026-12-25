export interface AppNotification {
  id: number;
  userId: number;
  orderId: number | null;
  stageKey: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export function validatePushSubscriptionPayload(raw: unknown): PushSubscriptionPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const endpoint = typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '';
  const keys = obj.keys && typeof obj.keys === 'object' ? (obj.keys as Record<string, unknown>) : null;
  const p256dh = typeof keys?.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys?.auth === 'string' ? keys.auth.trim() : '';

  if (!endpoint || !p256dh || !auth) return null;
  if (endpoint.length > 2048 || p256dh.length > 512 || auth.length > 256) return null;

  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return null;
  }

  const isLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalhost)) {
    return null;
  }

  return {
    endpoint,
    keys: {
      p256dh,
      auth,
    },
  };
}

export function dedupeNotifications(
  existing: AppNotification[],
  incoming: AppNotification,
  limit = 100,
): AppNotification[] {
  const merged = [incoming, ...existing.filter((item) => item.id !== incoming.id)];
  merged.sort((a, b) => b.id - a.id);
  return merged.slice(0, limit);
}

export function countUnreadNotifications(list: AppNotification[]): number {
  let count = 0;
  for (const item of list) {
    if (!item.isRead) count += 1;
  }
  return count;
}

export function buildNotificationUrl(orderId: number | null): string {
  if (orderId && Number.isInteger(orderId) && orderId > 0) {
    return `/?orderId=${orderId}`;
  }
  return '/';
}

export function extractOrderIdFromSearch(search: string): number | null {
  try {
    const params = new URLSearchParams(search || '');
    const raw = params.get('orderId');
    if (!raw) return null;
    const num = Number(raw);
    if (!Number.isInteger(num) || num <= 0) return null;
    return num;
  } catch {
    return null;
  }
}
