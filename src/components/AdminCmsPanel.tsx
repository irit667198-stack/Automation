import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Info,
  KeyRound,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_SYSTEM_SETTINGS,
  formatJalaliDateTime,
  getDefaultPermissionsForRole,
  ROLE_LABELS_FA,
  toPersianDigits,
  type Conversation,
  type Message,
  type Order,
  type SmsLog,
  type SmsProvider,
  type SmsSettings,
  type SystemSettings,
  type UserPermissions,
  type UserPublic,
  type UserRole,
  type WorkflowStageConfig,
} from '../shared/workflow';
import { apiRequest } from '../utils/api';
import { BackupManagementView } from './BackupManagementView';
import { DomainSslTab } from './DomainSslTab';
import { InvoiceArchiveView } from './InvoiceArchiveView';
import { SepidarIntegrationView } from './SepidarIntegrationView';

type AdminTab = 'users' | 'invoices' | 'workflow' | 'sms' | 'messenger' | 'sepidar' | 'backups' | 'domain' | 'system';

const PERMISSION_LABELS: { key: keyof UserPermissions; label: string }[] = [
  { key: 'createProforma', label: 'ثبت پیش‌فاکتور' },
  { key: 'approveProforma', label: 'تایید پیش‌فاکتور (مدیر فروش)' },
  { key: 'approveFinance', label: 'تایید واحد مالی' },
  { key: 'finalSalesApproval', label: 'تایید نهایی مدیر فروش' },
  { key: 'sendCustomerLink', label: 'ارسال لینک مشتری' },
  { key: 'warehouseDispatch', label: 'کاربر مجاز ارسال به انبار (پس از تایید مشتری)' },
  { key: 'warehouseFulfillment', label: 'اقدام و تکمیل انبار' },
  { key: 'createOfficialChannels', label: 'ایجاد کانال‌های رسمی' },
  { key: 'viewInvoiceArchive', label: 'مشاهده و نظارت بر بایگانی فاکتورها' },
  { key: 'viewSepidar', label: 'مشاهده اطلاعات حسابداری سپیدار' },
  { key: 'manageBackups', label: 'بکاپ‌گیری و دانلود نسخه پشتیبان' },
];

const SMS_VARIABLES = ['{customer}', '{invoice_no}', '{link}', '{amount}', '{order_id}'];

interface AdminCmsPanelProps {
  token: string;
  currentUser: UserPublic;
  onWorkflowStagesChanged: (stages: WorkflowStageConfig[]) => void;
  onMessengerChanged: () => void;
  onSystemSettingsChanged: (settings: SystemSettings) => void;
  onOrderUpdated: (order: Order) => void;
  onOpenPublicVerify: (publicToken: string) => void;
}

export const AdminCmsPanel: React.FC<AdminCmsPanelProps> = ({
  token,
  currentUser,
  onWorkflowStagesChanged,
  onMessengerChanged,
  onSystemSettingsChanged,
  onOrderUpdated,
  onOpenPublicVerify,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Tab 1: Users
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserPublic | null>(null);
  const [formFullName, setFormFullName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formMobile, setFormMobile] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('SALES_REP');
  const [formDepartment, setFormDepartment] = useState('');
  const [formActive, setFormActive] = useState(true);
  const [formPerms, setFormPerms] = useState<UserPermissions>(getDefaultPermissionsForRole('SALES_REP'));

  // Tab 2: Workflow Stages
  const [stages, setStages] = useState<WorkflowStageConfig[]>([]);

  // Tab 3: SMS Settings & Logs
  const [smsSettings, setSmsSettings] = useState<SmsSettings>({
    isActive: true,
    provider: 'TEST',
    apiKey: '',
    username: '',
    senderLine: '',
    patternCode: '',
    patternVars: '',
  });
  const [smsLogs, setSmsLogs] = useState<SmsLog[]>([]);
  const [smsSearch, setSmsSearch] = useState('');
  const [savedSmsSnapshot, setSavedSmsSnapshot] = useState('');
  const [testMobile, setTestMobile] = useState('');
  const [testMessage, setTestMessage] = useState('این یک پیامک آزمایشی از سامانه اتوماسیون اداری است.');
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: SmsLog['status'];
    provider: SmsProvider;
    providerResponse: string;
  } | null>(null);

  // Tab 4: Messenger Moderation
  const [adminConvs, setAdminConvs] = useState<Conversation[]>([]);
  const [newChannelTitle, setNewChannelTitle] = useState('');
  const [selectedConvForMod, setSelectedConvForMod] = useState<Conversation | null>(null);
  const [convModMessages, setConvModMessages] = useState<Message[]>([]);

  // Tab 5: System & Company Settings
  const [systemSettings, setSystemSettings] = useState<SystemSettings>({ ...DEFAULT_SYSTEM_SETTINGS });

  // Delete User Confirm Modal
  const [deleteUserTarget, setDeleteUserTarget] = useState<UserPublic | null>(null);
  const [deleteUserBusy, setDeleteUserBusy] = useState(false);

  // Admin Self Password Change
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // Admin Purge All Invoices Modal
  const [purgeModalOpen, setPurgeModalOpen] = useState(false);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');
  const [purgePassword, setPurgePassword] = useState('');
  const [purgeError, setPurgeError] = useState('');
  const [purgeBusy, setPurgeBusy] = useState(false);

  async function loadUsers() {
    const res = await apiRequest<{ users: UserPublic[] }>('/api/admin/users', { token });
    setUsers(res.users);
  }

  async function loadStages() {
    const res = await apiRequest<{ stages: WorkflowStageConfig[] }>('/api/admin/workflow-stages', { token });
    setStages(res.stages);
    onWorkflowStagesChanged(res.stages);
  }

  async function loadSms(search = smsSearch) {
    const [settingsRes, logsRes] = await Promise.all([
      apiRequest<{ settings: SmsSettings }>('/api/admin/sms-settings', { token }),
      apiRequest<{ logs: SmsLog[] }>(`/api/admin/sms-logs?q=${encodeURIComponent(search)}`, { token }),
    ]);
    setSmsSettings(settingsRes.settings);
    setSavedSmsSnapshot(JSON.stringify(settingsRes.settings));
    setSmsLogs(logsRes.logs);
  }

  async function loadAdminMessenger() {
    const res = await apiRequest<{ conversations: Conversation[] }>('/api/admin/messenger/conversations', {
      token,
    });
    setAdminConvs(res.conversations);
  }

  async function loadSystemSettings() {
    const res = await apiRequest<{ settings: SystemSettings }>('/api/admin/system-settings', { token });
    setSystemSettings(res.settings);
    onSystemSettingsChanged(res.settings);
  }

  useEffect(() => {
    setError('');
    setNotice('');
    if (activeTab === 'users') void loadUsers().catch((e) => setError((e as Error).message));
    if (activeTab === 'workflow') void loadStages().catch((e) => setError((e as Error).message));
    if (activeTab === 'sms') void loadSms().catch((e) => setError((e as Error).message));
    if (activeTab === 'messenger') {
      void Promise.all([loadUsers(), loadAdminMessenger()]).catch((e) => setError((e as Error).message));
    }
    if (activeTab === 'system') void loadSystemSettings().catch((e) => setError((e as Error).message));
  }, [activeTab]);

  function openCreateUserModal() {
    setEditingUser(null);
    setFormFullName('');
    setFormUsername('');
    setFormPassword('');
    setFormMobile('');
    setFormRole('SALES_REP');
    setFormDepartment(ROLE_LABELS_FA.SALES_REP);
    setFormActive(true);
    setFormPerms(getDefaultPermissionsForRole('SALES_REP'));
    setUserModalOpen(true);
  }

  function openEditUserModal(u: UserPublic) {
    setEditingUser(u);
    setFormFullName(u.fullName);
    setFormUsername(u.username);
    setFormPassword('');
    setFormMobile(u.mobile);
    setFormRole(u.role);
    setFormDepartment(u.department);
    setFormActive(u.isActive);
    setFormPerms({ ...u.permissions });
    setUserModalOpen(true);
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      if (editingUser) {
        await apiRequest(`/api/admin/users/${editingUser.id}`, {
          method: 'PUT',
          token,
          body: {
            fullName: formFullName,
            username: formUsername,
            password: formPassword || undefined,
            mobile: formMobile,
            role: formRole,
            department: formDepartment,
            isActive: formActive,
            permissions: formPerms,
          },
        });
        setNotice(`اطلاعات و دسترسی‌های «${formFullName}» ذخیره شد.`);
      } else {
        await apiRequest('/api/admin/users', {
          method: 'POST',
          token,
          body: {
            fullName: formFullName,
            username: formUsername,
            password: formPassword,
            mobile: formMobile,
            role: formRole,
            department: formDepartment,
            isActive: formActive,
            permissions: formPerms,
          },
        });
        setNotice(`کاربر جدید «${formFullName}» ایجاد شد.`);
      }
      setUserModalOpen(false);
      await loadUsers();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleTogglePermissionInline(u: UserPublic, permKey: keyof UserPermissions) {
    setError('');
    try {
      const updatedPerms = { ...u.permissions, [permKey]: !u.permissions[permKey] };
      await apiRequest(`/api/admin/users/${u.id}`, {
        method: 'PUT',
        token,
        body: { permissions: updatedPerms },
      });
      await loadUsers();
      setNotice(`دسترسی «${u.fullName}» بروزرسانی شد.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleConfirmDeleteUser() {
    if (!deleteUserTarget) return;
    setError('');
    setNotice('');
    setDeleteUserBusy(true);
    try {
      await apiRequest(`/api/admin/users/${deleteUserTarget.id}`, { method: 'DELETE', token });
      const deletedName = deleteUserTarget.fullName;
      setDeleteUserTarget(null);
      await loadUsers();
      setNotice(`کاربر «${deletedName}» با موفقیت حذف شد.`);
    } catch (err) {
      setError((err as Error).message);
      setDeleteUserTarget(null);
    } finally {
      setDeleteUserBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const nextPassword = pwNew.trim();
    if (nextPassword.length < 6) {
      setError('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.');
      return;
    }
    if (nextPassword !== pwConfirm.trim()) {
      setError('رمز عبور جدید و تکرار آن یکسان نیستند.');
      return;
    }
    setPwBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/auth/change-password', {
        method: 'POST',
        token,
        body: {
          currentPassword: pwCurrent,
          newPassword: nextPassword,
        },
      });
      setPwCurrent('');
      setPwNew('');
      setPwConfirm('');
      setNotice(res.message || 'رمز عبور شما با موفقیت تغییر یافت.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPwBusy(false);
    }
  }

  async function handlePurgeAllOrders(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setPurgeError('');
    if (purgeConfirmText.trim() !== 'حذف همه') {
      setPurgeError('برای تایید پاکسازی، عبارت «حذف همه» را دقیق وارد کنید.');
      return;
    }
    if (!purgePassword) {
      setPurgeError('لطفاً رمز عبور مدیر سیستم را وارد کنید.');
      return;
    }
    setPurgeBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; deletedCount: number; message: string }>(
        '/api/admin/orders/purge-all',
        {
          method: 'POST',
          token,
          body: {
            confirmText: purgeConfirmText.trim(),
            password: purgePassword,
          },
        },
      );
      setPurgeModalOpen(false);
      setPurgeConfirmText('');
      setPurgePassword('');
      setPurgeError('');
      setNotice(
        res.message ||
          `${toPersianDigits(res.deletedCount)} فاکتور و سفارش به‌طور کامل پاکسازی شدند.`,
      );
    } catch (err) {
      setPurgeError((err as Error).message);
    } finally {
      setPurgeBusy(false);
    }
  }

  async function handleSaveStage(stage: WorkflowStageConfig) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/admin/workflow-stages/${encodeURIComponent(stage.stepKey)}`, {
        method: 'PUT',
        token,
        body: {
          title: stage.title,
          description: stage.description,
          smsEnabled: stage.smsEnabled,
          smsTemplate: stage.smsTemplate,
          smsPatternCode: stage.smsPatternCode || '',
          smsPatternVars: stage.smsPatternVars || '',
        },
      });
      await loadStages();
      setNotice(`تنظیمات مرحله ${toPersianDigits(stage.stepNumber)} ذخیره شد.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSaveSmsSettings(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ settings: SmsSettings }>('/api/admin/sms-settings', {
        method: 'PUT',
        token,
        body: smsSettings,
      });
      setSmsSettings(res.settings);
      setSavedSmsSnapshot(JSON.stringify(res.settings));
      setNotice('تنظیمات درگاه پیامک ذخیره شد.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSendTestSms(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setTestResult(null);
    setTestSending(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        status: SmsLog['status'];
        provider: SmsProvider;
        providerResponse: string;
        log: SmsLog;
      }>('/api/admin/sms-test', {
        method: 'POST',
        token,
        body: {
          mobile: testMobile.trim(),
          message: testMessage.trim(),
        },
      });
      setTestResult({
        status: res.status,
        provider: res.provider,
        providerResponse: res.providerResponse,
      });
      setSmsLogs((prev) => [res.log, ...prev]);
      setNotice(
        res.status === 'SENT_TEST'
          ? 'پیامک آزمایشی در حالت کنسول/تست ثبت شد.'
          : 'پیامک آزمایشی با موفقیت به درگاه ارسال شد.',
      );
    } catch (err) {
      const msg = (err as Error).message || 'خطا در ارسال پیامک آزمایشی.';
      setTestResult({
        status: 'FAILED',
        provider: smsSettings.provider,
        providerResponse: msg,
      });
      void apiRequest<{ logs: SmsLog[] }>(`/api/admin/sms-logs?q=${encodeURIComponent(smsSearch)}`, {
        token,
      })
        .then((r) => setSmsLogs(r.logs))
        .catch(() => undefined);
    } finally {
      setTestSending(false);
    }
  }

  const hasUnsavedSmsChanges =
    savedSmsSnapshot !== '' && savedSmsSnapshot !== JSON.stringify(smsSettings);

  async function handleCreateOfficialChannel(e: React.FormEvent) {
    e.preventDefault();
    if (!newChannelTitle.trim()) return;
    setError('');
    try {
      await apiRequest('/api/admin/messenger/channels', {
        method: 'POST',
        token,
        body: { title: newChannelTitle.trim(), memberIds: users.map((u) => u.id) },
      });
      setNewChannelTitle('');
      await loadAdminMessenger();
      onMessengerChanged();
      setNotice('کانال رسمی جدید ایجاد و تمامی کاربران به آن اضافه شدند.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleInspectConv(conv: Conversation) {
    setSelectedConvForMod(conv);
    try {
      const res = await apiRequest<{ messages: Message[] }>(
        `/api/messenger/conversations/${conv.id}/messages`,
        { token },
      );
      setConvModMessages(res.messages);
    } catch {
      setConvModMessages([]);
    }
  }

  async function handleDeleteConv(convId: number) {
    try {
      await apiRequest(`/api/admin/messenger/conversations/${convId}`, { method: 'DELETE', token });
      if (selectedConvForMod?.id === convId) {
        setSelectedConvForMod(null);
        setConvModMessages([]);
      }
      await loadAdminMessenger();
      onMessengerChanged();
      setNotice('کانال یا گروه حذف شد.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDeleteMessage(msgId: number) {
    try {
      await apiRequest(`/api/admin/messenger/messages/${msgId}`, { method: 'DELETE', token });
      setConvModMessages((prev) => prev.filter((m) => m.id !== msgId));
      setNotice('پیام حذف شد.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSaveSystemSettings(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ settings: SystemSettings }>('/api/admin/system-settings', {
        method: 'PUT',
        token,
        body: systemSettings,
      });
      setSystemSettings(res.settings);
      onSystemSettingsChanged(res.settings);
      setNotice('مشخصات سامانه و شرکت با موفقیت ذخیره و اعمال شد.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">پنل مدیریت جامع و داینامیک (CMS)</h1>
          <p className="text-xs text-slate-500 mt-1">
            تنظیم ماتریس دسترسی کاربران، شخصی‌سازی مراحل گردش کار، درگاه پیامک، مشخصات شرکت و نظارت بر پیام‌رسان
          </p>
        </div>
      </div>

      {/* 9 CMS Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit max-w-full">
        {(
          [
            { id: 'users', label: 'کاربران و دسترسی‌ها' },
            { id: 'invoices', label: 'بایگانی فاکتورها' },
            { id: 'workflow', label: 'مراحل گردش کار' },
            { id: 'sms', label: 'پیامک و گزارشات' },
            { id: 'messenger', label: 'مدیریت پیام‌رسان' },
            { id: 'sepidar', label: 'اتصال سپیدار' },
            { id: 'backups', label: 'بکاپ‌گیری' },
            { id: 'domain', label: 'دامنه و SSL' },
            { id: 'system', label: 'مشخصات سامانه' },
          ] as { id: AdminTab; label: string }[]
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === t.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: Users & Granular Permission Matrix */}
      {activeTab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">فهرست کاربران و ماتریس دسترسی‌ها</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                تعیین دقیق دسترسی‌های هر کاربر از جمله «کاربر مجاز ارسال به انبار» پس از تایید مشتری
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('system')}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-4 h-4" />
                <span>تغییر رمز عبور من</span>
              </button>
              <button
                type="button"
                onClick={openCreateUserModal}
                className="px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>افزودن کاربر</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-3 px-3 whitespace-nowrap">کاربر</th>
                  <th className="py-3 px-3 whitespace-nowrap">موبایل</th>
                  <th className="py-3 px-3 whitespace-nowrap">نقش و وضعیت</th>
                  {PERMISSION_LABELS.map((p) => (
                    <th key={p.key} className="py-3 px-2 text-center min-w-[85px]">
                      {p.label}
                    </th>
                  ))}
                  <th className="py-3 px-3 text-left whitespace-nowrap">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{u.fullName}</div>
                      <div className="text-[11px] text-slate-500 font-mono" dir="ltr">
                        {u.username}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums" dir="ltr">
                      {u.mobile}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="text-slate-800 font-medium">{ROLE_LABELS_FA[u.role]}</div>
                      <div className={u.isActive ? 'text-emerald-700' : 'text-red-600'}>
                        {u.isActive ? 'فعال' : 'غیرفعال'}
                      </div>
                    </td>
                    {PERMISSION_LABELS.map((p) => {
                      const lockedForAdmin =
                        u.role === 'ADMIN' && (p.key === 'viewInvoiceArchive' || p.key === 'manageBackups' || p.key === 'viewSepidar');
                      return (
                        <td key={p.key} className="py-3 px-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${p.label} برای ${u.fullName}`}
                            checked={lockedForAdmin ? true : u.permissions[p.key]}
                            disabled={lockedForAdmin}
                            title={
                              lockedForAdmin
                                ? 'مدیر سیستم همیشه به این بخش دسترسی کامل دارد'
                                : undefined
                            }
                            onChange={() => void handleTogglePermissionInline(u, p.key)}
                            className="w-4 h-4 rounded border-slate-300 text-blue-700 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                          />
                        </td>
                      );
                    })}
                    <td className="py-3 px-3 whitespace-nowrap text-left">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditUserModal(u)}
                          aria-label={`ویرایش ${u.fullName}`}
                          className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {u.id !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() => setDeleteUserTarget(u)}
                            aria-label={`حذف ${u.fullName}`}
                            className="p-1.5 text-slate-600 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: Invoice Archive & Monitoring */}
      {activeTab === 'invoices' && (
        <InvoiceArchiveView
          token={token}
          user={currentUser}
          onOrderUpdated={onOrderUpdated}
          onOpenPublicVerify={onOpenPublicVerify}
        />
      )}

      {/* TAB 2: Dynamic Workflow CMS */}
      {activeTab === 'workflow' && (
        <div className="space-y-4">
          {stages.map((st, idx) => (
            <div key={st.stepKey} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-blue-700 tabular-nums">
                    مرحله {toPersianDigits(st.stepNumber)}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-xs font-mono text-slate-500">{st.stepKey}</span>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={st.smsEnabled}
                    onChange={(e) => {
                      const next = [...stages];
                      next[idx] = { ...st, smsEnabled: e.target.checked };
                      setStages(next);
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-blue-700"
                  />
                  <span>ارسال پیامک خودکار برای این مرحله فعال باشد</span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">عنوان فارسی مرحله</label>
                  <input
                    type="text"
                    value={st.title}
                    onChange={(e) => {
                      const next = [...stages];
                      next[idx] = { ...st, title: e.target.value };
                      setStages(next);
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">توضیحات راهنمای مرحله</label>
                  <input
                    type="text"
                    value={st.description}
                    onChange={(e) => {
                      const next = [...stages];
                      next[idx] = { ...st, description: e.target.value };
                      setStages(next);
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-medium text-slate-700">متن الگوی پیامک (SMS Template)</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SMS_VARIABLES.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => {
                          const next = [...stages];
                          next[idx] = { ...st, smsTemplate: `${st.smsTemplate} ${v}`.trim() };
                          setStages(next);
                        }}
                        className="px-2 py-0.5 text-[11px] font-mono bg-slate-100 hover:bg-blue-50 text-slate-700 rounded cursor-pointer"
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={st.smsTemplate}
                  onChange={(e) => {
                    const next = [...stages];
                    next[idx] = { ...st, smsTemplate: e.target.value };
                    setStages(next);
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    کد الگوی اختصاصی این مرحله (اختیاری - ملی‌پیامک / کاوه‌نگار)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={st.smsPatternCode || ''}
                    onChange={(e) => {
                      const next = [...stages];
                      next[idx] = { ...st, smsPatternCode: e.target.value };
                      setStages(next);
                    }}
                    placeholder="خالی = استفاده از کد الگوی عمومی"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    ترتیب متغیرهای الگو (جداشده با <code className="font-mono">;</code>)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={st.smsPatternVars || ''}
                    onChange={(e) => {
                      const next = [...stages];
                      next[idx] = { ...st, smsPatternVars: e.target.value };
                      setStages(next);
                    }}
                    placeholder={
                      st.stepKey === 'PENDING_FINAL_SALES_MANAGER'
                        ? 'customer;invoice_no;amount;token'
                        : 'invoice_no;message'
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <p className="md:col-span-2 text-[11px] text-slate-500">
                  متغیرهای قابل استفاده: <code className="font-mono" dir="ltr">invoice_no</code>،{' '}
                  <code className="font-mono" dir="ltr">order_id</code>،{' '}
                  <code className="font-mono" dir="ltr">customer</code>،{' '}
                  <code className="font-mono" dir="ltr">amount</code>،{' '}
                  <code className="font-mono" dir="ltr">token</code>،{' '}
                  <code className="font-mono" dir="ltr">link</code>،{' '}
                  <code className="font-mono" dir="ltr">message</code>.
                  مثال الگو در ملی‌پیامک (فاکتور رسمی):{' '}
                  <span className="font-medium text-slate-700">
                    «مشتری گرامی {'{0}'}، فاکتور شماره {'{1}'} به مبلغ {'{2}'} تومان صادر شد.»
                  </span>
                </p>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleSaveStage(st)}
                  className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  ذخیره تنظیمات مرحله {toPersianDigits(st.stepNumber)}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: SMS Gateway & Logs */}
      {activeTab === 'sms' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveSmsSettings} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">تنظیمات درگاه پیامک</h2>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={smsSettings.isActive}
                  onChange={(e) => setSmsSettings({ ...smsSettings, isActive: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>سرویس پیامک فعال باشد</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="sms-provider" className="block text-xs font-medium text-slate-700 mb-1">
                  ارائه‌دهنده پیامک
                </label>
                <select
                  id="sms-provider"
                  value={smsSettings.provider}
                  onChange={(e) =>
                    setSmsSettings({ ...smsSettings, provider: e.target.value as SmsProvider })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="TEST">حالت آزمایشی / کنسول (Test/Console)</option>
                  <option value="KAVENEGAR">کاوه‌نگار (Kavenegar)</option>
                  <option value="MELIPAYAMAK">ملی‌پیامک (Melipayamak)</option>
                </select>
              </div>

              <div>
                <label htmlFor="sms-sender" className="block text-xs font-medium text-slate-700 mb-1">
                  شماره خط ارسال‌کننده
                </label>
                <input
                  id="sms-sender"
                  type="text"
                  dir="ltr"
                  value={smsSettings.senderLine}
                  onChange={(e) => setSmsSettings({ ...smsSettings, senderLine: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>

              <div>
                <label htmlFor="sms-pattern" className="block text-xs font-medium text-slate-700 mb-1">
                  کد الگو / پترن (اختیاری)
                </label>
                <input
                  id="sms-pattern"
                  type="text"
                  dir={smsSettings.patternCode ? 'ltr' : 'rtl'}
                  value={smsSettings.patternCode}
                  onChange={(e) => setSmsSettings({ ...smsSettings, patternCode: e.target.value })}
                  placeholder={
                    smsSettings.provider === 'KAVENEGAR'
                      ? 'مثلاً: office-notify'
                      : smsSettings.provider === 'MELIPAYAMAK'
                        ? 'مثلاً: 123456'
                        : 'خالی = ارسال مستقیم متن'
                  }
                  className={`w-full px-3 py-2 text-sm border border-slate-300 rounded-lg ${
                    smsSettings.patternCode ? 'font-mono text-left' : 'text-right'
                  }`}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  خالی بگذارید تا متن کامل از خط ارسال‌کننده فرستاده شود.
                </p>
              </div>

              <div>
                <label htmlFor="sms-username" className="block text-xs font-medium text-slate-700 mb-1">
                  نام کاربری (برای ملی‌پیامک)
                </label>
                <input
                  id="sms-username"
                  type="text"
                  dir="ltr"
                  value={smsSettings.username}
                  onChange={(e) => setSmsSettings({ ...smsSettings, username: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="sms-apikey" className="block text-xs font-medium text-slate-700 mb-1">
                  کلید API یا رمز وب‌سرویس
                </label>
                <input
                  id="sms-apikey"
                  type="password"
                  dir="ltr"
                  value={smsSettings.apiKey}
                  onChange={(e) => setSmsSettings({ ...smsSettings, apiKey: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>

              {smsSettings.provider === 'MELIPAYAMAK' && (
                <div className="sm:col-span-2 lg:col-span-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="sms-pattern-vars" className="text-xs font-semibold text-slate-800">
                      ترتیب متغیرهای الگوی عمومی ملی‌پیامک (جداشده با <code className="font-mono">;</code>)
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSmsSettings({ ...smsSettings, patternVars: 'invoice_no;message' })}
                        className="px-2 py-0.5 text-[11px] bg-white hover:bg-blue-50 border border-slate-300 rounded text-slate-700 cursor-pointer"
                      >
                        فاکتور + متن پیام
                      </button>
                      <button
                        type="button"
                        onClick={() => setSmsSettings({ ...smsSettings, patternVars: 'invoice_no;customer;amount;message' })}
                        className="px-2 py-0.5 text-[11px] bg-white hover:bg-blue-50 border border-slate-300 rounded text-slate-700 cursor-pointer"
                      >
                        فاکتور + مشتری + مبلغ + پیام
                      </button>
                      <button
                        type="button"
                        onClick={() => setSmsSettings({ ...smsSettings, patternVars: '' })}
                        className="px-2 py-0.5 text-[11px] bg-white hover:bg-slate-100 border border-slate-300 rounded text-slate-500 cursor-pointer"
                      >
                        تک‌متغیره (قدیمی)
                      </button>
                    </div>
                  </div>
                  <input
                    id="sms-pattern-vars"
                    type="text"
                    dir="ltr"
                    value={smsSettings.patternVars || ''}
                    onChange={(e) => setSmsSettings({ ...smsSettings, patternVars: e.target.value })}
                    placeholder="مثال: invoice_no;message (خالی = ارسال فقط متن در {0})"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono text-left bg-white"
                  />
                </div>
              )}
            </div>

            {/* Pattern Code Guide */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5 text-xs text-slate-700">
              <div className="flex items-center gap-1.5 font-bold text-slate-900">
                <Info className="w-4 h-4 text-blue-700 shrink-0" />
                <span>راهنمای کد الگو / پترن پیامک</span>
              </div>
              <ul className="space-y-1.5 pr-4 list-disc leading-relaxed">
                <li>
                  <span className="font-semibold text-slate-900">بدون کد الگو (خالی):</span>{' '}
                  متن کامل فارسی تنظیم‌شده در تب «مدیریت مراحل گردش کار» مستقیماً از طریق شماره خط ارسال‌کننده فرستاده می‌شود (مناسب خطوط خدماتی اختصاصی).
                </li>
                <li>
                  <span className="font-semibold text-slate-900">کاوه‌نگار (Kavenegar):</span>{' '}
                  نام انگلیسی الگوی تاییدشده در پنل کاوه‌نگار (بخش اعتبارسنجی / Lookup) را وارد کنید. سامانه مقدار{' '}
                  <code className="inline-block px-1 py-0.5 bg-white border border-slate-200 rounded font-mono text-[11px]" dir="ltr">
                    %token
                  </code>{' '}
                  را برابر کد سفارش/فاکتور (بدون فاصله) و{' '}
                  <code className="inline-block px-1 py-0.5 bg-white border border-slate-200 rounded font-mono text-[11px]" dir="ltr">
                    %token20
                  </code>{' '}
                  را برابر متن پیام ارسال می‌کند. نمونه متن الگو:{' '}
                  <span className="inline-flex items-center gap-1 font-medium text-slate-900 bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                    <span>اطلاع‌رسانی سامانه</span>
                    <code className="font-mono text-[11px]" dir="ltr">%token</code>
                    <span>:</span>
                    <code className="font-mono text-[11px]" dir="ltr">%token20</code>
                  </span>
                </li>
                <li>
                  <span className="font-semibold text-slate-900">ملی‌پیامک (Melipayamak):</span>{' '}
                  شناسه عددی الگوی تاییدشده (<code className="font-mono text-[11px]" dir="ltr">bodyId</code>) را وارد کنید.
                  ملی‌پیامک الگوهای تک‌متغیره مثل «اطلاع‌رسانی سامانه:{'{0}'}» را به دلیل نامشخص بودن موضوع فاکتور رد می‌کند؛
                  حتماً عبارت ثابت مثل <strong>«فاکتور شماره {'{0}'}»</strong> را در متن الگو بنویسید و در فیلد بالا مقدار{' '}
                  <code className="inline-block px-1 py-0.5 bg-white border border-slate-200 rounded font-mono text-[11px]" dir="ltr">
                    invoice_no;message
                  </code>{' '}
                  را قرار دهید. نمونه الگوی قابل تایید:{' '}
                  <span className="inline-block font-medium text-slate-900 bg-white border border-slate-200 px-1.5 py-0.5 rounded mt-1">
                    فاکتور شماره {'{0}'} — {'{1}'}
                  </span>
                  {' '}(یا برای هر مرحله در تب «مدیریت مراحل گردش کار» کد الگوی اختصاصی ثبت کنید).
                </li>
              </ul>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                ذخیره تنظیمات درگاه
              </button>
            </div>
          </form>

          {/* Test SMS Card */}
          <form onSubmit={handleSendTestSms} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">ارسال پیامک آزمایشی (تست درگاه)</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  برای اطمینان از صحت کلید API، شماره خط یا کد الگو، یک پیامک تست به شماره دلخواه ارسال کنید.
                </p>
              </div>
              {hasUnsavedSmsChanges && (
                <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                  تغییرات ذخیره نشده — تست با آخرین تنظیمات ذخیره‌شده انجام می‌شود.
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="sms-test-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                  شماره موبایل گیرنده تست
                </label>
                <input
                  id="sms-test-mobile"
                  type="tel"
                  dir="ltr"
                  required
                  value={testMobile}
                  onChange={(e) => setTestMobile(e.target.value)}
                  placeholder="09123456789"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="sms-test-message" className="block text-xs font-medium text-slate-700 mb-1">
                  متن پیامک تست
                </label>
                <input
                  id="sms-test-message"
                  type="text"
                  required
                  maxLength={500}
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {testResult && (
              <div
                role={testResult.status === 'FAILED' ? 'alert' : 'status'}
                className={`p-3 rounded-lg border text-xs space-y-1 ${
                  testResult.status === 'FAILED'
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : testResult.status === 'SENT'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-blue-50 border-blue-200 text-blue-800'
                }`}
              >
                <div className="font-bold">
                  {testResult.status === 'SENT_TEST'
                    ? 'نتیجه: ثبت‌شده در حالت آزمایشی (Console Mode)'
                    : testResult.status === 'SENT'
                      ? 'نتیجه: ارسال موفق به درگاه پیامک'
                      : 'نتیجه: خطا در ارسال پیامک'}
                </div>
                <div className="font-mono text-[11px] break-all opacity-90" dir="ltr">
                  {testResult.providerResponse}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={testSending}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{testSending ? 'در حال ارسال...' : 'ارسال پیامک تست'}</span>
              </button>
            </div>
          </form>

          {/* SMS Logs Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">گزارش پیامک‌های ارسال‌شده</h2>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="جستجو در گزارش پیامک‌ها"
                    value={smsSearch}
                    onChange={(e) => {
                      setSmsSearch(e.target.value);
                      void loadSms(e.target.value);
                    }}
                    placeholder="جستجوی شماره، نام یا متن..."
                    className="pr-8 pl-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadSms(smsSearch)}
                  className="px-3 py-1.5 text-xs bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  بروزرسانی
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3">گیرنده</th>
                    <th className="py-2.5 px-3">موبایل</th>
                    <th className="py-2.5 px-3">مرحله</th>
                    <th className="py-2.5 px-3">متن پیامک</th>
                    <th className="py-2.5 px-3">وضعیت</th>
                    <th className="py-2.5 px-3">زمان</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {smsLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        هنوز پیامکی ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    smsLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                          {log.recipientName}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap" dir="ltr">
                          {log.recipientMobile}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {log.stageKey === 'ADMIN_TEST' ? 'تست مدیر (ADMIN_TEST)' : log.stageKey}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 max-w-md">{log.message}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              log.status === 'FAILED'
                                ? 'text-red-700'
                                : log.status === 'SENT'
                                  ? 'text-emerald-700'
                                  : log.status === 'SKIPPED'
                                    ? 'text-slate-500'
                                    : 'text-blue-700'
                            }`}
                          >
                            {log.status === 'SENT_TEST'
                              ? 'آزمایشی (ثبت‌شده)'
                              : log.status === 'SENT'
                                ? 'ارسال موفق'
                                : log.status === 'SKIPPED'
                                  ? 'ردشده'
                                  : 'خطا'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-500 whitespace-nowrap">
                          {formatJalaliDateTime(log.createdAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Messenger Moderation */}
      {activeTab === 'messenger' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateOfficialChannel}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-end gap-3"
          >
            <div className="flex-1">
              <label htmlFor="official-channel-title" className="block text-xs font-medium text-slate-700 mb-1">
                ایجاد کانال رسمی جدید (تمام کاربران عضو می‌شوند)
              </label>
              <input
                id="official-channel-title"
                type="text"
                required
                value={newChannelTitle}
                onChange={(e) => setNewChannelTitle(e.target.value)}
                placeholder="مثلاً: بخشنامه‌های انبار و فروش"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
            >
              ایجاد کانال رسمی
            </button>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 text-sm font-bold text-slate-900">
                فهرست کانال‌ها و گروه‌های سازمان
              </div>
              <div className="divide-y divide-slate-100">
                {adminConvs.map((c) => (
                  <div key={c.id} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">{c.title}</div>
                      <div className="text-xs text-slate-500">
                        {c.type === 'CHANNEL' ? 'کانال' : c.type === 'GROUP' ? 'گروه' : 'خصوصی'} ·{' '}
                        {toPersianDigits(c.members.length)} عضو
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleInspectConv(c)}
                        className="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                      >
                        مشاهده پیام‌ها
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteConv(c.id)}
                        aria-label={`حذف ${c.title}`}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 text-sm font-bold text-slate-900">
                {selectedConvForMod
                  ? `پیام‌های «${selectedConvForMod.title}»`
                  : 'یک گفتگو را برای بررسی پیام‌ها انتخاب کنید'}
              </div>
              <div className="p-4 max-h-96 overflow-y-auto space-y-2.5">
                {!selectedConvForMod ? (
                  <div className="text-xs text-slate-400 text-center py-8">
                    برای مشاهده یا حذف پیام‌ها، روی «مشاهده پیام‌ها» کلیک کنید.
                  </div>
                ) : convModMessages.length === 0 ? (
                  <div className="text-xs text-slate-400 text-center py-8">پیامی وجود ندارد.</div>
                ) : (
                  convModMessages.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 border border-slate-200 rounded-lg flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900">
                          {m.senderName}{' '}
                          <span className="font-normal text-slate-400 tabular-nums">
                            · {formatJalaliDateTime(m.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 mt-1 break-words">{m.body}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMessage(m.id)}
                        aria-label="حذف پیام"
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: Sepidar ERP Integration */}
      {activeTab === 'sepidar' && (
        <SepidarIntegrationView token={token} isAdmin />
      )}

      {/* TAB: Backup Management */}
      {activeTab === 'backups' && (
        <BackupManagementView token={token} user={currentUser} isAdmin />
      )}

      {/* TAB: Domain & Automated SSL */}
      {activeTab === 'domain' && <DomainSslTab token={token} />}

      {/* TAB 5: System & Company Settings */}
      {activeTab === 'system' && (
        <div className="space-y-6 max-w-3xl">
          <form onSubmit={handleSaveSystemSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">مشخصات شرکت و تنظیمات عمومی سامانه</h2>
              <p className="text-xs text-slate-500 mt-1">
                این اطلاعات در صفحه ورود، منوی کناری، عنوان مرورگر و برگه تایید فاکتور مشتریان نمایش داده می‌شود.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="sys-company-name" className="block text-xs font-medium text-slate-700 mb-1">
                  نام شرکت / سازمان
                </label>
                <input
                  id="sys-company-name"
                  type="text"
                  required
                  value={systemSettings.companyName}
                  onChange={(e) => setSystemSettings({ ...systemSettings, companyName: e.target.value })}
                  placeholder="مثلاً: شرکت بازرگانی و فنی پارس"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="sys-title" className="block text-xs font-medium text-slate-700 mb-1">
                  عنوان اصلی سامانه
                </label>
                <input
                  id="sys-title"
                  type="text"
                  required
                  value={systemSettings.systemTitle}
                  onChange={(e) => setSystemSettings({ ...systemSettings, systemTitle: e.target.value })}
                  placeholder="اتوماسیون اداری و گردش کار فروش"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="sys-subtitle" className="block text-xs font-medium text-slate-700 mb-1">
                  توضیحات کوتاه یا شعار زیرعنوان (صفحه ورود)
                </label>
                <input
                  id="sys-subtitle"
                  type="text"
                  value={systemSettings.companySubtitle}
                  onChange={(e) => setSystemSettings({ ...systemSettings, companySubtitle: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="sys-phone" className="block text-xs font-medium text-slate-700 mb-1">
                  شماره تماس پشتیبانی / شرکت
                </label>
                <input
                  id="sys-phone"
                  type="text"
                  dir="ltr"
                  value={systemSettings.companyPhone}
                  onChange={(e) => setSystemSettings({ ...systemSettings, companyPhone: e.target.value })}
                  placeholder="021-88000000"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>

              <div>
                <label htmlFor="sys-address" className="block text-xs font-medium text-slate-700 mb-1">
                  آدرس شرکت
                </label>
                <input
                  id="sys-address"
                  type="text"
                  value={systemSettings.companyAddress}
                  onChange={(e) => setSystemSettings({ ...systemSettings, companyAddress: e.target.value })}
                  placeholder="تهران، ..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={systemSettings.allowSelfRegistration}
                  onChange={(e) =>
                    setSystemSettings({ ...systemSettings, allowSelfRegistration: e.target.checked })
                  }
                  className="w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>امکان ثبت‌نام کاربران جدید در صفحه ورود اصلی فعال باشد</span>
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                ذخیره مشخصات سامانه
              </button>
            </div>
          </form>

          {/* Admin Self Password Change */}
          <form onSubmit={handleChangePassword} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">تغییر رمز عبور من (مدیر سیستم)</h2>
                <p className="text-xs text-slate-500 mt-1">
                  برای تغییر رمز عبور حساب فعلی خود ({currentUser.fullName} ·{' '}
                  <span className="font-mono" dir="ltr">{currentUser.username}</span>)، ابتدا رمز فعلی را وارد کنید.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="admin-pw-current" className="block text-xs font-medium text-slate-700 mb-1">
                  رمز عبور فعلی
                </label>
                <input
                  id="admin-pw-current"
                  type="password"
                  dir="ltr"
                  required
                  autoComplete="current-password"
                  value={pwCurrent}
                  onChange={(e) => setPwCurrent(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>
              <div>
                <label htmlFor="admin-pw-new" className="block text-xs font-medium text-slate-700 mb-1">
                  رمز عبور جدید (حداقل ۶ کاراکتر)
                </label>
                <input
                  id="admin-pw-new"
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={pwNew}
                  onChange={(e) => setPwNew(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>
              <div>
                <label htmlFor="admin-pw-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                  تکرار رمز عبور جدید
                </label>
                <input
                  id="admin-pw-confirm"
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={pwConfirm}
                  onChange={(e) => setPwConfirm(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={pwBusy}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {pwBusy ? 'در حال ثبت...' : 'تغییر رمز عبور'}
              </button>
            </div>
          </form>

          {/* Danger Zone: Purge All Invoices for Clean Handover */}
          <div className="bg-red-50/60 border border-red-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-red-900">
                  پاکسازی کامل فاکتورها و سفارش‌ها (تحویل خام سامانه)
                </h2>
                <p className="text-xs text-red-800 mt-1 leading-relaxed">
                  این عملیات مخصوص مدیر سیستم است و تمام پیش‌فاکتورها، فاکتورهای نهایی، تاریخچه تاییدها، فایل‌های PDF و امضای مشتریان، اعلان‌ها و لاگ‌های پیامک مرتبط با سفارش‌ها را به‌طور دائم حذف می‌کند و شماره‌گذاری سفارش‌ها و فاکتورها را دوباره از <span className="font-mono font-bold">1001</span> آغاز می‌کند.
                </p>
                <p className="text-xs text-slate-700 mt-1.5">
                  کاربران و دسترسی‌ها، مراحل گردش کار، تنظیمات پیامک، اتصال سپیدار، دامنه و SSL، بکاپ‌ها و پیام‌رسان دست‌نخورده باقی می‌مانند.
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setPurgeConfirmText('');
                  setPurgePassword('');
                  setPurgeError('');
                  setPurgeModalOpen(true);
                }}
                className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>پاکسازی کامل تمام فاکتورها</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User Create/Edit Modal */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingUser ? 'ویرایش کاربر' : 'افزودن کاربر جدید'}
            className="w-full max-w-2xl max-h-[90vh] bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingUser ? `ویرایش کاربر: ${editingUser.fullName}` : 'افزودن کاربر جدید'}
              </h3>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                aria-label="بستن"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="u-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                    نام و نام خانوادگی
                  </label>
                  <input
                    id="u-fullname"
                    type="text"
                    required
                    value={formFullName}
                    onChange={(e) => setFormFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="u-username" className="block text-xs font-medium text-slate-700 mb-1">
                    نام کاربری
                  </label>
                  <input
                    id="u-username"
                    type="text"
                    dir="ltr"
                    required
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <div>
                  <label htmlFor="u-password" className="block text-xs font-medium text-slate-700 mb-1">
                    {editingUser ? 'رمز عبور جدید (در صورت عدم تغییر خالی بگذارید)' : 'رمز عبور'}
                  </label>
                  <input
                    id="u-password"
                    type="password"
                    dir="ltr"
                    required={!editingUser}
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <div>
                  <label htmlFor="u-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                    شماره موبایل
                  </label>
                  <input
                    id="u-mobile"
                    type="text"
                    dir="ltr"
                    required
                    value={formMobile}
                    onChange={(e) => setFormMobile(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <div>
                  <label htmlFor="u-role" className="block text-xs font-medium text-slate-700 mb-1">
                    نقش سازمانی
                  </label>
                  <select
                    id="u-role"
                    value={formRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setFormRole(nextRole);
                      if (!editingUser) {
                        setFormDepartment(ROLE_LABELS_FA[nextRole]);
                        setFormPerms(getDefaultPermissionsForRole(nextRole));
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(ROLE_LABELS_FA) as UserRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS_FA[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="u-dept" className="block text-xs font-medium text-slate-700 mb-1">
                    واحد / دپارتمان
                  </label>
                  <input
                    id="u-dept"
                    type="text"
                    required
                    value={formDepartment}
                    onChange={(e) => setFormDepartment(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>حساب کاربری فعال باشد</span>
              </label>

              <div className="pt-2 border-t border-slate-200">
                <div className="text-xs font-bold text-slate-900 mb-2.5">دسترسی‌های جزئی (Granular Permissions)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PERMISSION_LABELS.map((p) => {
                    const lockedForAdmin =
                      formRole === 'ADMIN' && (p.key === 'viewInvoiceArchive' || p.key === 'manageBackups' || p.key === 'viewSepidar');
                    return (
                      <label
                        key={p.key}
                        className="flex items-center gap-2 p-2 border border-slate-200 rounded-lg text-xs text-slate-800 cursor-pointer hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={lockedForAdmin ? true : formPerms[p.key]}
                          disabled={lockedForAdmin}
                          onChange={(e) =>
                            setFormPerms((prev) => ({ ...prev, [p.key]: e.target.checked }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-blue-700 disabled:opacity-60"
                        />
                        <span>{p.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  ذخیره کاربر
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {deleteUserTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="تایید حذف کاربر"
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-4 h-4" />
                <h3 className="text-sm font-bold text-slate-900">تایید حذف کاربر</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteUserTarget(null)}
                disabled={deleteUserBusy}
                aria-label="بستن"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700 leading-relaxed">
              <p>
                آیا از حذف کاربر <strong className="text-slate-900">{deleteUserTarget.fullName}</strong>{' '}
                (<span className="font-mono" dir="ltr">{deleteUserTarget.username}</span>) اطمینان دارید؟
              </p>
              <p className="text-red-700 font-medium">
                این عمل قابل بازگشت نیست و دسترسی این کاربر به سامانه بلافاصله قطع می‌شود.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteUserBusy}
                onClick={() => setDeleteUserTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={deleteUserBusy}
                onClick={() => void handleConfirmDeleteUser()}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:bg-red-400 rounded-lg cursor-pointer"
              >
                {deleteUserBusy ? 'در حال حذف...' : 'بله، حذف شود'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Purge All Invoices Confirmation Modal */}
      {purgeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="تایید پاکسازی کامل فاکتورها"
            className="w-full max-w-lg bg-white border border-red-200 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-red-100 bg-red-50 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-800">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="text-sm font-bold">هشدار: پاکسازی کامل تمام فاکتورها و سفارش‌ها</h3>
              </div>
              <button
                type="button"
                onClick={() => setPurgeModalOpen(false)}
                disabled={purgeBusy}
                aria-label="بستن"
                className="p-1.5 text-red-700 hover:text-red-900 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePurgeAllOrders} className="p-5 space-y-4">
              {purgeError && (
                <div role="alert" className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{purgeError}</span>
                </div>
              )}
              <p className="text-xs text-slate-700 leading-relaxed">
                تمام فاکتورها، پیش‌فاکتورها، فایل‌های PDF و امضاهای مشتریان، لاگ‌های تایید و پیامک‌های سفارش‌ها به‌طور دائم حذف می‌شوند و شماره فاکتور بعدی از <span className="font-mono font-bold">1001</span> شروع خواهد شد.
                <strong className="block mt-1.5 text-red-700">این عملیات به هیچ عنوان قابل بازگشت نیست.</strong>
              </p>

              <div>
                <label htmlFor="purge-confirm-text" className="block text-xs font-medium text-slate-700 mb-1">
                  برای تایید، دقیقاً عبارت <strong className="text-red-700">حذف همه</strong> را بنویسید:
                </label>
                <input
                  id="purge-confirm-text"
                  type="text"
                  required
                  value={purgeConfirmText}
                  onChange={(e) => setPurgeConfirmText(e.target.value)}
                  placeholder="حذف همه"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="purge-admin-password" className="block text-xs font-medium text-slate-700 mb-1">
                  رمز عبور فعلی مدیر سیستم:
                </label>
                <input
                  id="purge-admin-password"
                  type="password"
                  dir="ltr"
                  required
                  autoComplete="current-password"
                  value={purgePassword}
                  onChange={(e) => setPurgePassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={purgeBusy}
                  onClick={() => setPurgeModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={purgeBusy || purgeConfirmText.trim() !== 'حذف همه' || !purgePassword}
                  className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:bg-red-300 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                >
                  {purgeBusy ? 'در حال پاکسازی...' : 'تایید و پاکسازی کامل'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
