import React, { useState } from 'react';
import { Building2, Lock, UserCheck, AlertCircle } from 'lucide-react';
import { apiRequest } from '../utils/api';
import type { UserPublic } from '../shared/workflow';

interface LoginScreenProps {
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

export const LoginScreen: React.FC<LoginScreenProps> = ({ onSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">اتوماسیون اداری و گردش کار فروش</h1>
            <p className="text-xs text-slate-500 mt-0.5">مدیریت پیش‌فاکتور، امضای دیجیتال مشتری، پیامک و پیام‌رسان</p>
          </div>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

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
      </div>
    </div>
  );
};
