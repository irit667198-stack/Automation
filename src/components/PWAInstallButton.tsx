import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstalled, isIOS, canPrompt, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!canPrompt && !isIOS)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (canPrompt) {
            void promptInstall();
          } else {
            setShowIOSGuide(true);
          }
        }}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors cursor-pointer shrink-0"
        title="نصب سامانه روی سیستم یا موبایل برای دریافت سریع اعلان‌ها"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">نصب اپلیکیشن</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-sm w-full p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">نصب سامانه روی آیفون و آیپد</h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 leading-6 space-y-2">
              <p>برای دریافت اعلان‌ها روی گوشی آیفون، سامانه را به صفحه اصلی اضافه کنید:</p>
              <ol className="list-decimal list-inside space-y-1.5 text-slate-700">
                <li className="flex items-center gap-1.5">
                  <span>دکمه اشتراک‌گذاری</span>
                  <Share className="w-3.5 h-3.5 text-blue-600 inline shrink-0" />
                  <span>پایین مرورگر Safari را بزنید.</span>
                </li>
                <li>گزینه <strong>Add to Home Screen</strong> را انتخاب کنید.</li>
                <li>پس از باز کردن آیکون جدید، زنگوله را بزنید و اعلان را فعال کنید.</li>
              </ol>
            </div>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
            >
              متوجه شدم
            </button>
          </div>
        </div>
      )}
    </>
  );
};
