import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import {
  canTakeBackups,
  canViewInvoiceArchive,
  canViewSepidar,
  DEFAULT_SYSTEM_SETTINGS,
  type Conversation,
  type Message,
  type Order,
  type SystemSettings,
  type UserPublic,
  type WorkflowStageConfig,
} from './shared/workflow';
import {
  extractOrderIdFromSearch,
  type AppNotification,
} from './shared/notifications';
import { apiRequest } from './utils/api';
import { useNotifications } from './hooks/useNotifications';
import { AdminCmsPanel } from './components/AdminCmsPanel';
import { BackupManagementView } from './components/BackupManagementView';
import { InvoiceArchiveView } from './components/InvoiceArchiveView';
import { LoginScreen } from './components/LoginScreen';
import { MessengerView } from './components/MessengerView';
import { NotificationCenter } from './components/NotificationCenter';
import { NotificationToasts } from './components/NotificationToasts';
import { PublicVerifyInvoicePage } from './components/PublicVerifyInvoicePage';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SepidarIntegrationView } from './components/SepidarIntegrationView';
import { Sidebar, type ActiveTab } from './components/Sidebar';
import { WorkflowDashboard } from './components/WorkflowDashboard';

function extractVerifyTokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/verify-invoice\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserPublic | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('workflow');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [systemSettings, setSystemSettings] = useState<SystemSettings>({ ...DEFAULT_SYSTEM_SETTINGS });

  // Workflow state
  const [orders, setOrders] = useState<Order[]>([]);
  const [stages, setStages] = useState<WorkflowStageConfig[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [focusOrderId, setFocusOrderId] = useState<number | null>(() =>
    extractOrderIdFromSearch(window.location.search),
  );

  // Messenger state
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<number[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<number, Message[]>>({});

  const handleOpenOrderFromNotification = useCallback((orderId: number) => {
    setActiveTab('workflow');
    setFocusOrderId(orderId);
  }, []);

  const notif = useNotifications({
    token,
    onOpenOrder: handleOpenOrderFromNotification,
  });

  const incomingNotifRef = useRef(notif.handleIncomingNotification);
  useEffect(() => {
    incomingNotifRef.current = notif.handleIncomingNotification;
  }, [notif.handleIncomingNotification]);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    apiRequest<{ settings: SystemSettings }>('/api/public/settings')
      .then((res) => {
        if (res.settings) setSystemSettings(res.settings);
      })
      .catch(() => {
        // fallback to defaults
      });
  }, []);

  useEffect(() => {
    document.title = systemSettings.companyName
      ? `${systemSettings.systemTitle} | ${systemSettings.companyName}`
      : systemSettings.systemTitle;
  }, [systemSettings]);

  const navigateSpa = useCallback((nextPath: string) => {
    window.history.pushState({}, '', nextPath);
    setPathname(nextPath);
  }, []);

  const fetchOrders = useCallback(async (authToken: string) => {
    setOrdersLoading(true);
    try {
      const res = await apiRequest<{ orders: Order[]; stages: WorkflowStageConfig[] }>('/api/orders', {
        token: authToken,
      });
      setOrders(res.orders);
      setStages(res.stages);
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const fetchConversations = useCallback(async (authToken: string) => {
    try {
      const res = await apiRequest<{ conversations: Conversation[]; onlineUserIds: number[] }>(
        '/api/messenger/conversations',
        { token: authToken },
      );
      setConversations(res.conversations);
      setOnlineUserIds(res.onlineUserIds);
      setActiveConvId((prev) => {
        if (prev && res.conversations.some((c) => c.id === prev)) return prev;
        return res.conversations[0]?.id ?? null;
      });
    } catch {
      // ignore transient errors
    }
  }, []);

  // Load initial data + connect Socket.io when authenticated
  useEffect(() => {
    if (!token || !user) return;
    void fetchOrders(token);
    void fetchConversations(token);

    const socket: Socket = io({
      auth: { token },
    });

    socket.on('presence:update', (payload: { onlineUserIds: number[] }) => {
      setOnlineUserIds(payload.onlineUserIds || []);
    });

    socket.on('order:updated', (payload: { order: Order }) => {
      const updated = payload.order;
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === updated.id);
        if (exists) return prev.map((o) => (o.id === updated.id ? updated : o));
        return [updated, ...prev];
      });
    });

    socket.on('orders:purged', () => {
      setOrders([]);
    });

    socket.on('message:new', (payload: { message: Message }) => {
      const msg = payload.message;
      setMessagesByConv((prev) => {
        const existing = prev[msg.conversationId] || [];
        if (existing.some((m) => m.id === msg.id)) return prev;
        return { ...prev, [msg.conversationId]: [...existing, msg] };
      });
    });

    socket.on('message:deleted', (payload: { messageId: number; conversationId: number }) => {
      setMessagesByConv((prev) => {
        const list = prev[payload.conversationId];
        if (!list) return prev;
        return {
          ...prev,
          [payload.conversationId]: list.filter((m) => m.id !== payload.messageId),
        };
      });
    });

    socket.on('conversation:updated', () => {
      void fetchConversations(token);
    });

    socket.on('conversation:deleted', (payload: { conversationId: number }) => {
      setConversations((prev) => prev.filter((c) => c.id !== payload.conversationId));
      setActiveConvId((prev) => (prev === payload.conversationId ? null : prev));
    });

    socket.on('system:settings_updated', (payload: { settings: SystemSettings }) => {
      if (payload.settings) {
        setSystemSettings(payload.settings);
      }
    });

    socket.on('notification:new', (payload: { notification?: AppNotification }) => {
      if (payload?.notification) {
        incomingNotifRef.current(payload.notification);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [token, user, fetchOrders, fetchConversations]);

  const unreadMessagesCount = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations],
  );

  const activeOrdersCount = useMemo(
    () => orders.filter((o) => o.status !== 'COMPLETED').length,
    [orders],
  );

  const handleOrderUpdated = useCallback((updated: Order) => {
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === updated.id);
      if (exists) return prev.map((o) => (o.id === updated.id ? updated : o));
      return [updated, ...prev];
    });
  }, []);

  // Public customer invoice verification route (No login required)
  const verifyToken = extractVerifyTokenFromPath(pathname);
  if (verifyToken) {
    return (
      <PublicVerifyInvoicePage
        publicToken={verifyToken}
        onBackToApp={user ? () => navigateSpa('/') : undefined}
      />
    );
  }

  // Unauthenticated -> Login screen
  if (!token || !user) {
    return (
      <LoginScreen
        systemSettings={systemSettings}
        onSuccess={(newToken, loggedUser) => {
          setToken(newToken);
          setUser(loggedUser);
          setActiveTab(loggedUser.role === 'INVOICE_AUDITOR' ? 'invoices' : 'workflow');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <Sidebar
        user={user}
        systemSettings={systemSettings}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        unreadMessagesCount={unreadMessagesCount}
        activeOrdersCount={activeOrdersCount}
        onLogout={() => {
          setToken(null);
          setUser(null);
          setOrders([]);
          setConversations([]);
          setMessagesByConv({});
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Top Header Bar (Desktop & Mobile) */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="باز کردن منو"
              className="lg:hidden p-2 -mr-2 text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-bold text-slate-900 truncate">
              {systemSettings.companyName || systemSettings.systemTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <NotificationCenter
              notifications={notif.notifications}
              unreadCount={notif.unreadCount}
              loading={notif.loading}
              soundEnabled={notif.soundEnabled}
              onToggleSound={notif.toggleSound}
              permission={notif.permission}
              pushSupported={notif.pushSupported}
              pushSubscribed={notif.pushSubscribed}
              pushBusy={notif.pushBusy}
              statusMessage={notif.statusMessage}
              onClearStatusMessage={notif.clearStatusMessage}
              onEnablePush={() => void notif.enableDesktopAndPush()}
              onDisablePush={() => void notif.disablePush()}
              onSendTest={() => void notif.sendTestNotification()}
              onMarkAsRead={(id) => void notif.markAsRead(id)}
              onMarkAllRead={() => void notif.markAllAsRead()}
              onOpenOrder={handleOpenOrderFromNotification}
            />
            <span className="hidden sm:inline text-xs text-slate-500 border-r border-slate-200 pr-2.5 mr-0.5 truncate max-w-[140px]">
              {user.fullName}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto">
          {activeTab === 'workflow' && (
            <WorkflowDashboard
              user={user}
              token={token}
              orders={orders}
              stages={stages}
              loading={ordersLoading}
              onRefresh={() => void fetchOrders(token)}
              onOrderUpdated={handleOrderUpdated}
              onOpenPublicVerify={(pubToken) => navigateSpa(`/verify-invoice/${pubToken}`)}
              focusOrderId={focusOrderId}
              onFocusOrderHandled={() => {
                setFocusOrderId(null);
                if (window.location.search.includes('orderId=')) {
                  window.history.replaceState({}, '', window.location.pathname);
                }
              }}
            />
          )}

          {activeTab === 'messenger' && (
            <MessengerView
              user={user}
              token={token}
              conversations={conversations}
              onlineUserIds={onlineUserIds}
              activeConvId={activeConvId}
              onSelectConv={setActiveConvId}
              messagesByConv={messagesByConv}
              onMessagesLoaded={(convId, msgs) =>
                setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }))
              }
              onMessageSent={(msg) =>
                setMessagesByConv((prev) => {
                  const list = prev[msg.conversationId] || [];
                  if (list.some((m) => m.id === msg.id)) return prev;
                  return { ...prev, [msg.conversationId]: [...list, msg] };
                })
              }
              onConversationsRefresh={() => void fetchConversations(token)}
            />
          )}

          {activeTab === 'invoices' && canViewInvoiceArchive(user) && (
            <InvoiceArchiveView
              token={token}
              user={user}
              standalone
              onOrderUpdated={handleOrderUpdated}
              onOpenPublicVerify={(pubToken) => navigateSpa(`/verify-invoice/${pubToken}`)}
            />
          )}

          {activeTab === 'sepidar' && canViewSepidar(user) && (
            <SepidarIntegrationView token={token} isAdmin={user.role === 'ADMIN'} standalone />
          )}

          {activeTab === 'backups' && canTakeBackups(user) && (
            <BackupManagementView token={token} user={user} isAdmin={false} standalone />
          )}

          {activeTab === 'admin' && user.role === 'ADMIN' && (
            <AdminCmsPanel
              token={token}
              currentUser={user}
              onWorkflowStagesChanged={setStages}
              onMessengerChanged={() => void fetchConversations(token)}
              onSystemSettingsChanged={setSystemSettings}
              onOrderUpdated={handleOrderUpdated}
              onOpenPublicVerify={(pubToken) => navigateSpa(`/verify-invoice/${pubToken}`)}
            />
          )}
        </main>
      </div>

      <NotificationToasts
        toasts={notif.toasts}
        onDismiss={notif.dismissToast}
        onOpen={(toast) => {
          notif.dismissToast(toast.id);
          if (!toast.notification.isRead) {
            void notif.markAsRead(toast.notification.id);
          }
          if (toast.notification.orderId) {
            handleOpenOrderFromNotification(toast.notification.orderId);
          }
        }}
      />
    </div>
  );
}
