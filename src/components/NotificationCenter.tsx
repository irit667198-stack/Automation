import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  Send,
  Volume2,
  VolumeX,
  ExternalLink,
} from 'lucide-react';
import type { AppNotification } from '../shared/notifications';
import { formatJalaliDateTime, toPersianDigits } from '../shared/workflow';

interface NotificationCenterProps {
  notifications: AppNotification[];
  unreadCount: number;
  loading: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  permission: NotificationPermission;
  pushSupported: boolean;
  pushSubscribed: boolean;
  pushBusy: boolean;
  statusMessage: { type: 'ok' | 'error'; text: string } | null;
  onClearStatusMessage: () => void;
  onEnablePush: () => void;
  onDisablePush: () => void;
  onSendTest: () => void;
  onMarkAsRead: (id: number) => void;
  onMarkAllRead: () => void;
  onOpenOrder: (orderId: number) => void;
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  notifications,
  unreadCount,
  loading,
  soundEnabled,
  onToggleSound,
  permission,
  pushSupported,
  pushSubscribed,
  pushBusy,
  statusMessage,
  onClearStatusMessage,
  onEnablePush,
  onDisablePush,
  onSendTest,
  onMarkAsRead,
  onMarkAllRead,
  onOpenOrder,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const isDesktopActive = permission === 'granted';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          onClearStatusMessage();
        }}
        aria-label="اعلان‌های سامانه"
        className="relative p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
      >
        {unreadCount > 0 ? (
          <BellRing className="w-5 h-5 text-blue-600" />
        ) : (
          <Bell className="w-5 h-5" />
        )}
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -left-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none shadow-sm">
            {unreadCount > 99 ? '+۹۹' : toPersianDigits(String(unreadCount))}
          </span>
        )}
      </button>

      {open && (
        <div
          className="fixed sm:absolute top-14 sm:top-full left-3 right-3 sm:right-auto sm:left-0 sm:mt-2 sm:w-[390px] bg-white border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden"
          role="dialog"
          aria-label="مرکز اعلان‌ها"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900">اعلان‌های سامانه</span>
              {unreadCount > 0 && (
                <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-100 px-1.5 py-0.5 rounded-md">
                  {toPersianDigits(String(unreadCount))} جدید
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleSound}
                title={soundEnabled ? 'قطع صدای اعلان' : 'فعال‌سازی صدای اعلان'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white transition-colors cursor-pointer"
                aria-label={soundEnabled ? 'قطع صدای اعلان' : 'فعال‌سازی صدای اعلان'}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4 text-blue-600" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onSendTest}
                title="ارسال اعلان آزمایشی"
                className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-white transition-colors cursor-pointer"
                aria-label="ارسال اعلان آزمایشی"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-800 px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  خواندن همه
                </button>
              )}
            </div>
          </div>

          {/* Desktop / Web Push Bar */}
          <div className="px-4 py-2.5 border-b border-slate-100 bg-white flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800">
                  {pushSubscribed
                    ? 'اعلان روی سیستم فعال است (حتی با بسته بودن تب)'
                    : isDesktopActive
                      ? 'اعلان دسکتاپ فعال است'
                      : 'دریافت اعلان روی دسکتاپ و گوشی'}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {permission === 'denied'
                    ? 'مجوز اعلان در مرورگر مسدود شده است.'
                    : pushSubscribed
                      ? 'هر تغییر مرحله فوراً ارسال می‌شود.'
                      : 'با یک کلیک اعلان سیستم را روشن کنید.'}
                </p>
              </div>
              {pushSubscribed ? (
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={onDisablePush}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  <BellOff className="w-3.5 h-3.5" />
                  خاموش
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pushBusy || permission === 'denied'}
                  onClick={onEnablePush}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {pushBusy
                    ? 'در حال فعال‌سازی...'
                    : permission === 'denied'
                      ? 'مسدود در مرورگر'
                      : 'فعال‌سازی'}
                </button>
              )}
            </div>
            {statusMessage && (
              <div
                className={`text-[11px] px-2.5 py-1.5 rounded-lg border ${
                  statusMessage.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {statusMessage.text}
              </div>
            )}
          </div>

          {/* Notification List */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
            {loading && notifications.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">در حال بارگذاری اعلان‌ها...</div>
            ) : notifications.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <Bell className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-medium text-slate-500">هنوز اعلانی ثبت نشده است.</p>
                <p className="text-[11px] text-slate-400">
                  با ثبت یا تغییر وضعیت هر سفارش، اعلان آن به‌صورت خودکار اینجا نمایش داده می‌شود.
                </p>
              </div>
            ) : (
              notifications.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (!item.isRead) onMarkAsRead(item.id);
                    if (item.orderId) {
                      onOpenOrder(item.orderId);
                      setOpen(false);
                    }
                  }}
                  className={`w-full text-right px-4 py-3 transition-colors flex items-start gap-2.5 cursor-pointer ${
                    item.isRead ? 'bg-white hover:bg-slate-50' : 'bg-blue-50/50 hover:bg-blue-50/80'
                  }`}
                >
                  <span
                    className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                      item.isRead ? 'bg-slate-200' : 'bg-blue-600'
                    }`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-xs leading-5 ${item.isRead ? 'font-medium text-slate-700' : 'font-bold text-slate-900'}`}>
                        {item.title}
                      </p>
                      {item.orderId && (
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0 mt-1" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-5 mt-0.5 break-words">
                      {item.body}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {formatJalaliDateTime(item.createdAt)}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
