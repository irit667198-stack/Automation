import * as webpush from 'web-push';
import type { Server as SocketIOServer } from 'socket.io';
import {
  buildNotificationUrl,
  type AppNotification,
} from '../shared/notifications.ts';
import type { DatabaseStore } from './db.ts';

export interface NotifyUsersParams {
  store: DatabaseStore;
  io: SocketIOServer;
  userIds: number[];
  orderId: number | null;
  stageKey: string;
  title: string;
  body: string;
}

let configuredPublicKey = '';

function ensureVapidConfigured(store: DatabaseStore): { publicKey: string; privateKey: string } {
  let keys = store.getVapidKeys();
  if (!keys) {
    const generated = webpush.generateVAPIDKeys();
    keys = store.saveVapidKeys(generated.publicKey, generated.privateKey);
  }
  if (configuredPublicKey !== keys.publicKey) {
    const domain = store.getDomainSslSettings().domain.trim();
    const subject = domain ? `mailto:admin@${domain}` : 'mailto:admin@localhost';
    webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
    configuredPublicKey = keys.publicKey;
  }
  return keys;
}

export function getPublicVapidKey(store: DatabaseStore): string {
  return ensureVapidConfigured(store).publicKey;
}

async function sendWebPushToUser(
  store: DatabaseStore,
  userId: number,
  notification: AppNotification,
): Promise<{ sent: number; failed: number }> {
  const subs = store.listPushSubscriptionsForUser(userId);
  if (subs.length === 0) return { sent: 0, failed: 0 };

  ensureVapidConfigured(store);
  const payload = JSON.stringify({
    title: notification.title,
    body: notification.body,
    url: buildNotificationUrl(notification.orderId),
    orderId: notification.orderId,
    notificationId: notification.id,
    tag: `notif-${notification.stageKey}-${notification.orderId ?? 'sys'}-${notification.id}`,
  });

  let sent = 0;
  let failed = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          payload,
          { TTL: 60 * 60 * 24 },
        );
        sent += 1;
      } catch (err) {
        failed += 1;
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          store.deletePushSubscriptionByEndpoint(sub.endpoint);
        } else {
          console.warn('[PUSH] Delivery error:', (err as Error)?.message || statusCode);
        }
      }
    }),
  );

  return { sent, failed };
}

export function notifyUsers(params: NotifyUsersParams): AppNotification[] {
  const { store, io, userIds, orderId, stageKey, title, body } = params;
  const uniqueIds = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  const created: AppNotification[] = [];

  for (const uid of uniqueIds) {
    const user = store.getUserById(uid);
    if (!user || !user.isActive) continue;

    const notification = store.createNotification({
      userId: uid,
      orderId,
      stageKey,
      title,
      body,
    });
    created.push(notification);

    // 1. Instant in-app Socket.io notification (bell badge, toast, chime, desktop Notification API)
    io.to(`user:${uid}`).emit('notification:new', { notification });

    // 2. Closed-browser Web Push via Service Worker (non-blocking)
    queueMicrotask(() => {
      void sendWebPushToUser(store, uid, notification).catch((err) => {
        console.warn('[PUSH] Unexpected background error:', (err as Error)?.message);
      });
    });
  }

  return created;
}

export async function sendTestNotificationToUser(params: {
  store: DatabaseStore;
  io: SocketIOServer;
  userId: number;
}): Promise<{ notification: AppNotification; pushSent: number; pushFailed: number; subscriptionCount: number }> {
  const { store, io, userId } = params;
  const notification = store.createNotification({
    userId,
    orderId: null,
    stageKey: 'TEST_NOTIFICATION',
    title: 'اعلان آزمایشی سامانه',
    body: 'اعلان لحظه‌ای، زنگوله و سیستم پوش مرورگر شما با موفقیت متصل است.',
  });

  io.to(`user:${userId}`).emit('notification:new', { notification });
  const subs = store.listPushSubscriptionsForUser(userId);
  const pushResult = await sendWebPushToUser(store, userId, notification);

  return {
    notification,
    pushSent: pushResult.sent,
    pushFailed: pushResult.failed,
    subscriptionCount: subs.length,
  };
}
