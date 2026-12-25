import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNotificationUrl,
  countUnreadNotifications,
  dedupeNotifications,
  extractOrderIdFromSearch,
  validatePushSubscriptionPayload,
  type AppNotification,
} from './notifications';

test('validatePushSubscriptionPayload enforces HTTPS endpoints and required keys', () => {
  const valid = validatePushSubscriptionPayload({
    endpoint: 'https://fcm.googleapis.com/fcm/send/sample-endpoint',
    keys: {
      p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
      auth: 'tBHItJI5svbpez7KI4CCXg',
    },
  });
  assert.ok(valid);
  assert.equal(valid.endpoint, 'https://fcm.googleapis.com/fcm/send/sample-endpoint');

  // Reject insecure non-local HTTP endpoint
  assert.equal(
    validatePushSubscriptionPayload({
      endpoint: 'http://evil.example.com/push',
      keys: { p256dh: 'abc', auth: 'def' },
    }),
    null,
  );

  // Reject missing keys
  assert.equal(
    validatePushSubscriptionPayload({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: { p256dh: 'only-one' },
    }),
    null,
  );
});

test('dedupeNotifications keeps newest-first unique items and counts unread accurately', () => {
  const make = (id: number, isRead: boolean): AppNotification => ({
    id,
    userId: 1,
    orderId: id,
    stageKey: 'PROFORMA_CREATED',
    title: `T${id}`,
    body: `B${id}`,
    isRead,
    createdAt: '2026-12-25T00:00:00.000Z',
  });

  const list = [make(2, false), make(1, true)];
  // Re-adding id=2 replaces without duplicating
  const afterDup = dedupeNotifications(list, make(2, true));
  assert.equal(afterDup.length, 2);
  assert.equal(afterDup[0].id, 2);
  assert.equal(afterDup[0].isRead, true);
  assert.equal(countUnreadNotifications(afterDup), 0);

  const afterNew = dedupeNotifications(list, make(3, false));
  assert.equal(afterNew.length, 3);
  assert.equal(afterNew[0].id, 3);
  assert.equal(countUnreadNotifications(afterNew), 2);
});

test('notification deep-link helpers round-trip orderId safely', () => {
  assert.equal(buildNotificationUrl(42), '/?orderId=42');
  assert.equal(buildNotificationUrl(null), '/');
  assert.equal(extractOrderIdFromSearch('?orderId=42'), 42);
  assert.equal(extractOrderIdFromSearch('?orderId=abc'), null);
  assert.equal(extractOrderIdFromSearch('?orderId=-5'), null);
});
