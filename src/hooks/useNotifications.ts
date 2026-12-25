import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildNotificationUrl,
  countUnreadNotifications,
  dedupeNotifications,
  type AppNotification,
} from '../shared/notifications';
import { apiRequest } from '../utils/api';

const SOUND_STORAGE_KEY = 'office_automation_notif_sound';
const TOAST_AUTO_DISMISS_MS = 6000;

export interface ToastNotification {
  id: number;
  notification: AppNotification;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function playGentleChime(): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number, gainPeak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    playTone(587.33, now, 0.16, 0.08);
    playTone(880, now + 0.12, 0.24, 0.07);

    window.setTimeout(() => {
      void ctx.close().catch(() => {
        // ignore close errors
      });
    }, 600);
  } catch {
    // browsers may block autoplay audio before user gesture
  }
}

export function useNotifications(params: {
  token: string | null;
  onOpenOrder: (orderId: number) => void;
}) {
  const { token, onOpenOrder } = params;
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(SOUND_STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default',
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushSupported] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window,
  );
  const [pushBusy, setPushBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const toastTimersRef = useRef<Map<number, number>>(new Map());
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const onOpenOrderRef = useRef(onOpenOrder);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    onOpenOrderRef.current = onOpenOrder;
  }, [onOpenOrder]);

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (notification: AppNotification) => {
      setToasts((prev) => {
        const filtered = prev.filter((t) => t.id !== notification.id);
        return [{ id: notification.id, notification }, ...filtered].slice(0, 4);
      });
      const existingTimer = toastTimersRef.current.get(notification.id);
      if (existingTimer) window.clearTimeout(existingTimer);
      const timer = window.setTimeout(() => {
        dismissToast(notification.id);
      }, TOAST_AUTO_DISMISS_MS);
      toastTimersRef.current.set(notification.id, timer);
    },
    [dismissToast],
  );

  // Clear timers on unmount
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  // Register Service Worker + listen for click-to-open messages from sw.js
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    let active = true;
    navigator.serviceWorker
      .register('/sw.js')
      .then(async (reg) => {
        if (!active) return;
        swRegRef.current = reg;
        if ('PushManager' in window) {
          const existing = await reg.pushManager.getSubscription();
          if (active) setPushSubscribed(Boolean(existing));
        }
      })
      .catch(() => {
        // SW registration can fail on unsupported origins
      });

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; orderId?: number | null } | null;
      if (data?.type === 'NOTIFICATION_OPEN' && data.orderId && Number.isInteger(data.orderId)) {
        onOpenOrderRef.current(data.orderId);
      }
    };

    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, []);

  const fetchNotifications = useCallback(async (authToken: string) => {
    setLoading(true);
    try {
      const res = await apiRequest<{ notifications: AppNotification[] }>('/api/notifications', {
        token: authToken,
      });
      setNotifications(res.notifications || []);
    } catch {
      // ignore transient fetch errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token) {
      setNotifications([]);
      setToasts([]);
      setStatusMessage(null);
      return;
    }
    void fetchNotifications(token);
  }, [token, fetchNotifications]);

  // Keep existing browser push subscription synced with the current logged-in user
  useEffect(() => {
    if (!token || !pushSupported) return;
    navigator.serviceWorker.ready
      .then(async (reg) => {
        swRegRef.current = reg;
        const sub = await reg.pushManager.getSubscription();
        setPushSubscribed(Boolean(sub));
        if (sub) {
          await apiRequest('/api/notifications/push-subscribe', {
            method: 'POST',
            token,
            body: { subscription: sub.toJSON() },
          }).catch(() => {
            // ignore background resync errors
          });
        }
      })
      .catch(() => {
        // ignore
      });
  }, [token, pushSupported]);

  const handleIncomingNotification = useCallback(
    (incoming: AppNotification) => {
      setNotifications((prev) => dedupeNotifications(prev, incoming, 100));
      showToast(incoming);

      if (soundEnabledRef.current) {
        playGentleChime();
      }

      // Layer 2: Desktop Notification API fallback when tab is in background / hidden
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        document.hidden
      ) {
        try {
          const nativeNotif = new Notification(incoming.title, {
            body: incoming.body,
            icon: '/pwa-192x192.png',
            tag: `live-${incoming.id}`,
            dir: 'rtl',
            lang: 'fa',
          });
          nativeNotif.onclick = () => {
            window.focus();
            if (incoming.orderId) {
              onOpenOrderRef.current(incoming.orderId);
            } else {
              window.history.pushState({}, '', buildNotificationUrl(null));
            }
            nativeNotif.close();
          };
        } catch {
          // Some mobile browsers require Service Worker showNotification instead
        }
      }
    },
    [showToast],
  );

  const markAsRead = useCallback(
    async (notificationId: number) => {
      if (!token) return;
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n)),
      );
      try {
        await apiRequest(`/api/notifications/${notificationId}/read`, {
          method: 'POST',
          token,
        });
      } catch {
        // keep optimistic read state
      }
    },
    [token],
  );

  const markAllAsRead = useCallback(async () => {
    if (!token) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      await apiRequest('/api/notifications/read-all', {
        method: 'POST',
        token,
      });
    } catch {
      // ignore
    }
  }, [token]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SOUND_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      if (next) playGentleChime();
      return next;
    });
  }, []);

  const enableDesktopAndPush = useCallback(async () => {
    if (!token) return;
    setStatusMessage(null);
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setStatusMessage({ type: 'error', text: 'مرورگر شما از اعلان سیستمی پشتیبانی نمی‌کند.' });
      return;
    }

    setPushBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        setStatusMessage({
          type: 'error',
          text: 'اجازه نمایش اعلان در مرورگر رد شد. از تنظیمات مرورگر آن را مجاز کنید.',
        });
        return;
      }

      if (pushSupported) {
        const reg = swRegRef.current || (await navigator.serviceWorker.ready);
        swRegRef.current = reg;
        const { publicKey } = await apiRequest<{ publicKey: string }>('/api/notifications/vapid-public-key', {
          token,
        });

        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey),
          });
        }

        await apiRequest('/api/notifications/push-subscribe', {
          method: 'POST',
          token,
          body: { subscription: sub.toJSON() },
        });
        setPushSubscribed(true);
        setStatusMessage({
          type: 'ok',
          text: 'اعلان دسکتاپ و پوش مرورگر (حتی با بسته بودن تب) فعال شد.',
        });
      } else {
        setStatusMessage({
          type: 'ok',
          text: 'اعلان دسکتاپ فعال شد (پوش پس‌زمینه روی این مرورگر در دسترس نیست).',
        });
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: (err as Error).message || 'خطا در فعال‌سازی اعلان مرورگر.',
      });
    } finally {
      setPushBusy(false);
    }
  }, [token, pushSupported]);

  const disablePush = useCallback(async () => {
    if (!token || !pushSupported) return;
    setStatusMessage(null);
    setPushBusy(true);
    try {
      const reg = swRegRef.current || (await navigator.serviceWorker.ready);
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await apiRequest('/api/notifications/push-unsubscribe', {
          method: 'POST',
          token,
          body: { endpoint: sub.endpoint },
        });
        await sub.unsubscribe();
      }
      setPushSubscribed(false);
      setStatusMessage({ type: 'ok', text: 'اعلان پس‌زمینه روی این دستگاه غیرفعال شد.' });
    } catch {
      setStatusMessage({ type: 'error', text: 'خطا در غیرفعال‌سازی اعلان پس‌زمینه.' });
    } finally {
      setPushBusy(false);
    }
  }, [token, pushSupported]);

  const sendTestNotification = useCallback(async () => {
    if (!token) return;
    setStatusMessage(null);
    try {
      const res = await apiRequest<{
        notification: AppNotification;
        pushSent: number;
        subscriptionCount: number;
      }>('/api/notifications/test', {
        method: 'POST',
        token,
      });
      setNotifications((prev) => dedupeNotifications(prev, res.notification, 100));
      setStatusMessage({
        type: 'ok',
        text:
          res.subscriptionCount > 0
            ? `اعلان آزمایشی ثبت شد و به ${res.pushSent} دستگاه پوش ارسال گردید.`
            : 'اعلان آزمایشی داخل سامانه ارسال شد.',
      });
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message || 'ارسال تست انجام نشد.' });
    }
  }, [token]);

  const unreadCount = countUnreadNotifications(notifications);

  return {
    notifications,
    unreadCount,
    loading,
    toasts,
    dismissToast,
    soundEnabled,
    toggleSound,
    permission,
    pushSupported,
    pushSubscribed,
    pushBusy,
    statusMessage,
    clearStatusMessage: () => setStatusMessage(null),
    handleIncomingNotification,
    markAsRead,
    markAllAsRead,
    enableDesktopAndPush,
    disablePush,
    sendTestNotification,
    refresh: () => (token ? void fetchNotifications(token) : undefined),
  };
}
