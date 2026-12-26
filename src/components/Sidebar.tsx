import React from 'react';
import {
  ClipboardList,
  DatabaseBackup,
  FileSearch,
  Link2,
  LogOut,
  MessageSquare,
  Settings2,
  X,
  Building2,
} from 'lucide-react';
import {
  canTakeBackups,
  canViewInvoiceArchive,
  canViewSepidar,
  ROLE_LABELS_FA,
  toPersianDigits,
  type SystemSettings,
  type UserPublic,
} from '../shared/workflow';

export type ActiveTab = 'workflow' | 'messenger' | 'invoices' | 'sepidar' | 'backups' | 'admin';

interface SidebarProps {
  user: UserPublic;
  systemSettings: SystemSettings;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  unreadMessagesCount: number;
  activeOrdersCount: number;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  systemSettings,
  activeTab,
  onSelectTab,
  unreadMessagesCount,
  activeOrdersCount,
  onLogout,
  mobileOpen,
  onCloseMobile,
}) => {
  const navItems: {
    id: ActiveTab;
    label: string;
    icon: React.ReactNode;
    count?: number;
    visible: boolean;
  }[] = [
    {
      id: 'workflow',
      label: 'گردش کار فروش و انبار',
      icon: <ClipboardList className="w-4 h-4 shrink-0" />,
      count: activeOrdersCount,
      visible: true,
    },
    {
      id: 'messenger',
      label: 'پیام‌رسان سازمانی',
      icon: <MessageSquare className="w-4 h-4 shrink-0" />,
      count: unreadMessagesCount,
      visible: true,
    },
    {
      id: 'invoices',
      label: 'نظارت بر فاکتورها',
      icon: <FileSearch className="w-4 h-4 shrink-0" />,
      visible: user.role !== 'ADMIN' && canViewInvoiceArchive(user),
    },
    {
      id: 'sepidar',
      label: 'اطلاعات سپیدار',
      icon: <Link2 className="w-4 h-4 shrink-0" />,
      visible: user.role !== 'ADMIN' && canViewSepidar(user),
    },
    {
      id: 'backups',
      label: 'پشتیبان‌گیری',
      icon: <DatabaseBackup className="w-4 h-4 shrink-0" />,
      visible: user.role !== 'ADMIN' && canTakeBackups(user),
    },
    {
      id: 'admin',
      label: 'پنل مدیریت (CMS)',
      icon: <Settings2 className="w-4 h-4 shrink-0" />,
      visible: user.role === 'ADMIN',
    },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-l border-slate-200 w-64">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate">
              {systemSettings.companyName || systemSettings.systemTitle}
            </div>
            {systemSettings.companyName && (
              <div className="text-[11px] text-slate-500 truncate">{systemSettings.systemTitle}</div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="بستن منو"
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="منوی اصلی" className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems
          .filter((item) => item.visible)
          .map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-50 text-blue-800 border border-blue-200'
                    : 'text-slate-700 hover:bg-slate-100 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0 truncate">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span
                    className={`text-xs font-semibold tabular-nums px-1.5 py-0.5 rounded ${
                      item.id === 'messenger'
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600 bg-slate-100'
                    }`}
                  >
                    {toPersianDigits(item.count)}
                  </span>
                )}
              </button>
            );
          })}
      </nav>

      <div className="p-4 border-t border-slate-200 space-y-3">
        <div>
          <div className="text-sm font-semibold text-slate-900 truncate">{user.fullName}</div>
          <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span>{ROLE_LABELS_FA[user.role]}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{user.department}</span>
          </div>
          <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5" dir="ltr">
            {user.mobile}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>خروج از سامانه</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{sidebarContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={onCloseMobile} aria-hidden="true" />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
