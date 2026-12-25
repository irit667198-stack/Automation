import React from 'react';
import { BellRing, X } from 'lucide-react';
import type { ToastNotification } from '../hooks/useNotifications';

interface NotificationToastsProps {
  toasts: ToastNotification[];
  onDismiss: (id: number) => void;
  onOpen: (toast: ToastNotification) => void;
}

export const NotificationToasts: React.FC<NotificationToastsProps> = ({
  toasts,
  onDismiss,
  onOpen,
}) => {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 left-4 z-50 flex flex-col gap-2.5 w-[min(360px,calc(100vw-2rem))] pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto bg-white border border-blue-200 shadow-lg rounded-xl p-3.5 flex items-start gap-3 transition-all"
        >
          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <button
            type="button"
            onClick={() => onOpen(toast)}
            className="flex-1 min-w-0 text-right cursor-pointer"
          >
            <p className="text-xs font-bold text-slate-900 leading-5 truncate">
              {toast.notification.title}
            </p>
            <p className="text-[11px] text-slate-600 leading-5 mt-0.5 line-clamp-2">
              {toast.notification.body}
            </p>
          </button>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="بستن اعلان"
            className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
