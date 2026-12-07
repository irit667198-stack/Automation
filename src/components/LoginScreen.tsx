import React, { useState } from 'react';
import { Building2, Lock, UserCheck, UserPlus, AlertCircle } from 'lucide-react';
import { apiRequest } from '../utils/api';
import type { SystemSettings, UserPublic } from '../shared/workflow';

interface LoginScreenProps {
  systemSettings: SystemSettings;
  onSuccess: (token: string, user: UserPublic) => void;
}

const DEMO_ACCOUNTS = [
  { label: 'مدیر سیستم', username: 'admin', pass: 'admin123', role: 'Admin' },
  { label: 'کارشناس فروش', username: 'sales1', pass: '123456', role: 'Sales Rep' },
  { label: 'مدیر فروش', username: 'manager1', pass: '123456', role: 'Sales Mgr' },
  { label: 'واحد مالی', username: 'finance1', pass: '123456', role: 'Finance' },
  { label: 'ارسال به انبار', username: 'dispatcher1', pass: '123456', role: 'Dispatcher' },
  { label: 'سرپرست انبار', username: 'warehouse1', pass: '123456', role: 'Warehouse' },
];

export const LoginScreen: React.FC<LoginScreenProps> = ({ systemSettings, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');

  // Login form
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Register form
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regDepartment, setRegDepartment] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const effectiveMode = systemSettings.allowSelfRegistration ? mode : 'login';

  async function submitLogin(userVal: string, passVal: string) {
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: UserPublic }>('/api/auth/login', {
        method: 'POST',
        body: { username: userVal, password: passVal },
      });
      onSuccess(data.token, data.user);
    } catch (err) {
      setError((err as Error).message || 'ورود ناموفق بود.');
    } finally {
      setLoading(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitLogin(username, password);
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (regPassword !== regConfirmPassword) {
      setError('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: UserPublic }>('/api/auth/register', {
        method: 'POST',
        body: {
          fullName: regFullName,
          username: regUsername,
          mobile: regMobile,
          department: regDepartment || 'واحد فروش',
          password: regPassword,
        },
      });
      onSuccess(data.token, data.user);
    } catch (err) {
      setError((err as Error).message || 'ثبت‌نام ناموفق بود.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-7 sm:p-8">
        <div className="flex items-start gap-3 mb-6">
          <div className="w-11 h-11 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0 mt-0.5">
            <Building2 className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            {systemSettings.companyName && (
              <div className="text-xs font-semibold text-blue-700 mb-0.5 truncate">
                {systemSettings.companyName}
              </div>
            )}
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
              {systemSettings.systemTitle}
            </h1>
            {systemSettings.companySubtitle && (
              <p className="text-xs text-slate-500 mt-1">{systemSettings.companySubtitle}</p>
            )}
          </div>
        </div>

        {systemSettings.allowSelfRegistration && (
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                effectiveMode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ورود به سامانه
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                effectiveMode === 'register'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ثبت‌نام کاربر جدید
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {effectiveMode === 'login' ? (
          <>
            <form onSubmit={handleFormSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-username" className="block text-sm font-medium text-slate-700 mb-1.5">
                  نام کاربری
                </label>
                <input
                  id="login-username"
                  type="text"
                  dir="ltr"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 text-left font-mono"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                  رمز عبور
                </label>
                <input
                  id="login-password"
                  type="password"
                  dir="ltr"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 text-left font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>{loading ? 'در حال بررسی...' : 'ورود به سامانه'}</span>
              </button>
            </form>

            <div className="mt-7 pt-5 border-t border-slate-200">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-3">
                <UserCheck className="w-4 h-4 text-slate-500" />
                <span>ورود سریع با حساب‌های نمونه:</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.username}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setUsername(acc.username);
                      setPassword(acc.pass);
                      void submitLogin(acc.username, acc.pass);
                    }}
                    className="text-right px-3 py-2 border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-slate-800">{acc.label}</div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5" dir="ltr">
                      {acc.username}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="reg-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                نام و نام خانوادگی
              </label>
              <input
                id="reg-fullname"
                type="text"
                required
                value={regFullName}
                onChange={(e) => setRegFullName(e.target.value)}
                placeholder="مثلاً: علی محمدی"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-username" className="block text-xs font-medium text-slate-700 mb-1">
                  نام کاربری (انگلیسی)
                </label>
                <input
                  id="reg-username"
                  type="text"
                  dir="ltr"
                  required
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  placeholder="ali.mohammadi"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono text-left focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="reg-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                  شماره موبایل
                </label>
                <input
                  id="reg-mobile"
                  type="tel"
                  dir="ltr"
                  required
                  value={regMobile}
                  onChange={(e) => setRegMobile(e.target.value)}
                  placeholder="09120000000"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono text-left focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-dept" className="block text-xs font-medium text-slate-700 mb-1">
                واحد سازمانی (اختیاری)
              </label>
              <input
                id="reg-dept"
                type="text"
                value={regDepartment}
                onChange={(e) => setRegDepartment(e.target.value)}
                placeholder="واحد فروش"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 mb-1">
                  رمز عبور (حداقل ۶ کاراکتر)
                </label>
                <input
                  id="reg-password"
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono text-left focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="reg-confirm-password" className="block text-xs font-medium text-slate-700 mb-1">
                  تکرار رمز عبور
                </label>
                <input
                  id="reg-confirm-password"
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono text-left focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <p className="text-[11px] text-slate-500">
              حساب جدید با دسترسی پایه ایجاد می‌شود و در صورت نیاز مدیر سیستم می‌تواند دسترسی‌های تکمیلی را فعال کند.
            </p>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>{loading ? 'در حال ثبت‌نام...' : 'ثبت‌نام و ورود به سامانه'}</span>
            </button>
          </form>
        )}

        {(systemSettings.companyPhone || systemSettings.companyAddress) && (
          <div className="mt-6 pt-4 border-t border-slate-100 text-[11px] text-slate-500 space-y-1 text-center">
            {systemSettings.companyPhone && (
              <div className="font-mono tabular-nums" dir="ltr">
                {systemSettings.companyPhone}
              </div>
            )}
            {systemSettings.companyAddress && <div>{systemSettings.companyAddress}</div>}
          </div>
        )}
      </div>
    </div>
  );
};
