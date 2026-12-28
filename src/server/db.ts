import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  DEFAULT_SYSTEM_SETTINGS,
  DEFAULT_WORKFLOW_STAGES,
  getDefaultPermissionsForRole,
  type Conversation,
  type ConversationMember,
  type ConversationType,
  type Message,
  type Order,
  type OrderAuditLog,
  type OrderLineItem,
  type OrderStatus,
  type SmsLog,
  type SmsSettings,
  type SystemSettings,
  type UserPermissions,
  type UserPublic,
  type UserRole,
  type WorkflowStageConfig,
} from '../shared/workflow.ts';
import {
  DEFAULT_DOMAIN_SSL_SETTINGS,
  type DomainSslSettings,
} from '../shared/domainSsl.ts';
import {
  DEFAULT_BACKUP_SETTINGS,
  type BackupRecord,
  type BackupSettings,
} from '../shared/backup.ts';
import type {
  AppNotification,
  PushSubscriptionPayload,
} from '../shared/notifications.ts';
import {
  DEFAULT_SEPIDAR_SETTINGS,
  type SepidarAmountUnit,
  type SepidarEncMode,
  type SepidarSettings,
} from '../shared/sepidar.ts';
import { hashPassword } from './auth.ts';
import { generateSampleProformaPdf } from './pdf.ts';

const require = createRequire(import.meta.url);

export interface UserRecord extends UserPublic {
  passwordHash: string;
}

interface JsonDbState {
  counters: {
    userId: number;
    orderId: number;
    auditLogId: number;
    smsLogId: number;
    conversationId: number;
    messageId: number;
    invoiceSeq: number;
    backupId?: number;
    notificationId?: number;
    pushSubId?: number;
  };
  users: UserRecord[];
  workflowStages: WorkflowStageConfig[];
  systemSettings?: SystemSettings;
  domainSslSettings?: DomainSslSettings;
  backupSettings?: BackupSettings;
  backupHistory?: BackupRecord[];
  sepidarSettings?: SepidarSettings;
  notifications?: AppNotification[];
  pushSubscriptions?: {
    id: number;
    userId: number;
    endpoint: string;
    p256dh: string;
    auth: string;
    userAgent: string;
    createdAt: string;
  }[];
  vapidKeys?: { publicKey: string; privateKey: string } | null;
  smsSettings: SmsSettings;
  smsLogs: SmsLog[];
  orders: Order[];
  orderAuditLogs: OrderAuditLog[];
  conversations: {
    id: number;
    type: ConversationType;
    title: string;
    isOfficial: boolean;
    createdById: number;
    createdAt: string;
    members: { userId: number; isChannelAdmin: boolean }[];
    reads: Record<number, number>; // userId -> lastReadMessageId
  }[];
  messages: {
    id: number;
    conversationId: number;
    senderId: number;
    body: string;
    attachmentUrl: string | null;
    attachmentName: string | null;
    attachmentType: string | null;
    replyToId: number | null;
    createdAt: string;
  }[];
}

export interface DatabaseStore {
  engine: 'sqlite' | 'json';
  getUserById(id: number): UserPublic | null;
  getUserAuthByUsername(username: string): UserRecord | null;
  listUsers(): UserPublic[];
  listDispatchers(): UserPublic[];
  listUsersByPermission(perm: keyof UserPermissions): UserPublic[];
  createUser(input: {
    fullName: string;
    username: string;
    password: string;
    mobile: string;
    role: UserRole;
    department: string;
    isActive: boolean;
    permissions: UserPermissions;
  }): UserPublic;
  updateUser(
    id: number,
    input: {
      fullName: string;
      username: string;
      password?: string;
      mobile: string;
      role: UserRole;
      department: string;
      isActive: boolean;
      permissions: UserPermissions;
    },
  ): UserPublic | null;
  deleteUser(id: number): boolean;

  listWorkflowStages(): WorkflowStageConfig[];
  getWorkflowStage(stepKey: string): WorkflowStageConfig | null;
  updateWorkflowStage(
    stepKey: string,
    patch: Pick<
      WorkflowStageConfig,
      'title' | 'description' | 'smsEnabled' | 'smsTemplate' | 'smsPatternCode' | 'smsPatternVars'
    >,
  ): WorkflowStageConfig | null;

  getSystemSettings(): SystemSettings;
  updateSystemSettings(settings: SystemSettings): SystemSettings;

  getDomainSslSettings(): DomainSslSettings;
  updateDomainSslSettings(settings: DomainSslSettings): DomainSslSettings;

  getSepidarSettings(): SepidarSettings;
  updateSepidarSettings(settings: SepidarSettings): SepidarSettings;

  getBackupSettings(): BackupSettings;
  updateBackupSettings(settings: BackupSettings): BackupSettings;
  createBackupRecord(entry: Omit<BackupRecord, 'id' | 'createdAt'>): BackupRecord;
  listBackupRecords(): BackupRecord[];
  getBackupRecordById(id: number): BackupRecord | null;
  markBackupLocalDeleted(id: number): void;
  deleteBackupRecord(id: number): boolean;
  exportFullSnapshot(): Record<string, unknown>;

  getSmsSettings(): SmsSettings;
  updateSmsSettings(settings: SmsSettings): SmsSettings;
  createSmsLog(entry: Omit<SmsLog, 'id' | 'createdAt'>): SmsLog;
  listSmsLogs(search?: string): SmsLog[];
  listOrderSmsLogs(): SmsLog[];

  listOrders(): Order[];
  getOrderById(id: number): Order | null;
  getOrderByToken(token: string): Order | null;
  createOrder(input: {
    customerName: string;
    customerMobile: string;
    description: string;
    lineItems?: OrderLineItem[];
    totalAmount: number;
    proformaPdfUrl: string;
    createdById: number;
    createdByName: string;
    actorRole: string;
  }): Order;
  updateOrder(
    id: number,
    patch: Partial<Omit<Order, 'id' | 'orderCode' | 'createdAt' | 'auditLogs'>>,
    auditEntry?: Omit<OrderAuditLog, 'id' | 'orderId' | 'createdAt'>,
  ): Order | null;
  nextInvoiceNumber(): string;
  purgeAllOrders(): { deletedCount: number; uploadUrls: string[] };

  listConversationsForUser(userId: number): Conversation[];
  listAllConversationsAdmin(): Conversation[];
  getConversationById(convId: number, forUserId?: number): Conversation | null;
  findOrCreateDm(userIdA: number, userIdB: number): Conversation;
  createGroupOrChannel(input: {
    type: 'GROUP' | 'CHANNEL';
    title: string;
    isOfficial: boolean;
    createdById: number;
    memberIds: number[];
    adminIds?: number[];
  }): Conversation;
  updateConversationMembers(convId: number, memberIds: number[], adminIds?: number[]): Conversation | null;
  addUserToOfficialChannels(userId: number): number[];
  deleteConversation(convId: number): boolean;
  listMessages(convId: number): Message[];
  getMessageById(msgId: number): Message | null;
  createMessage(input: {
    conversationId: number;
    senderId: number;
    body: string;
    attachmentUrl?: string | null;
    attachmentName?: string | null;
    attachmentType?: string | null;
    replyToId?: number | null;
  }): Message;
  deleteMessage(msgId: number): { deleted: boolean; conversationId: number | null };
  markConversationRead(convId: number, userId: number): void;

  createNotification(entry: {
    userId: number;
    orderId: number | null;
    stageKey: string;
    title: string;
    body: string;
  }): AppNotification;
  listNotificationsForUser(userId: number, limit?: number): AppNotification[];
  markNotificationRead(userId: number, notificationId: number): boolean;
  markAllNotificationsRead(userId: number): number;
  getVapidKeys(): { publicKey: string; privateKey: string } | null;
  saveVapidKeys(publicKey: string, privateKey: string): { publicKey: string; privateKey: string };
  upsertPushSubscription(userId: number, sub: PushSubscriptionPayload, userAgent: string): void;
  listPushSubscriptionsForUser(userId: number): { endpoint: string; p256dh: string; auth: string }[];
  deletePushSubscriptionByEndpoint(endpoint: string, userId?: number): boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

function normalizeUserPermissions(role: UserRole, raw: Partial<UserPermissions> | null | undefined): UserPermissions {
  const defaults = getDefaultPermissionsForRole(role);
  return {
    ...defaults,
    ...(raw || {}),
    viewInvoiceArchive:
      role === 'ADMIN'
        ? true
        : typeof raw?.viewInvoiceArchive === 'boolean'
          ? raw.viewInvoiceArchive
          : defaults.viewInvoiceArchive,
    manageBackups:
      role === 'ADMIN'
        ? true
        : typeof raw?.manageBackups === 'boolean'
          ? raw.manageBackups
          : defaults.manageBackups,
    viewSepidar:
      role === 'ADMIN'
        ? true
        : typeof raw?.viewSepidar === 'boolean'
          ? raw.viewSepidar
          : defaults.viewSepidar,
  };
}

function sanitizeUser(row: UserRecord): UserPublic {
  const { passwordHash: _ignored, ...rest } = row;
  return {
    ...rest,
    permissions: normalizeUserPermissions(rest.role, rest.permissions),
  };
}

export async function initializeDatabase(dataDir: string, uploadsDir: string): Promise<DatabaseStore> {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });

  // Attempt SQLite via better-sqlite3 first
  try {
    const BetterSqlite3 = require('better-sqlite3');
    const sqlitePath = path.join(dataDir, 'app.db');
    const db = new BetterSqlite3(sqlitePath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    const store = createSqliteStore(db);
    await seedInitialData(store, uploadsDir);
    console.log(`[DB] Initialized SQLite database at ${sqlitePath}`);
    return store;
  } catch (err) {
    console.warn('[DB] better-sqlite3 unavailable, falling back to persistent JSON DB:', (err as Error).message);
    const jsonPath = path.join(dataDir, 'db.json');
    const store = createJsonStore(jsonPath);
    await seedInitialData(store, uploadsDir);
    console.log(`[DB] Initialized JSON database at ${jsonPath}`);
    return store;
  }
}

async function seedInitialData(store: DatabaseStore, uploadsDir: string): Promise<void> {
  const existingUsers = store.listUsers();
  if (existingUsers.length > 0) return;

  const admin = store.createUser({
    fullName: 'مدیر کل سامانه',
    username: 'admin',
    password: 'admin123',
    mobile: '09120000000',
    role: 'ADMIN',
    department: 'مدیریت فناوری و سیستم',
    isActive: true,
    permissions: getDefaultPermissionsForRole('ADMIN'),
  });

  const salesRep = store.createUser({
    fullName: 'سارا احمدی',
    username: 'sales1',
    password: '123456',
    mobile: '09120000001',
    role: 'SALES_REP',
    department: 'واحد فروش',
    isActive: true,
    permissions: getDefaultPermissionsForRole('SALES_REP'),
  });

  store.createUser({
    fullName: 'رضا کریمی',
    username: 'manager1',
    password: '123456',
    mobile: '09120000002',
    role: 'SALES_MANAGER',
    department: 'مدیریت فروش',
    isActive: true,
    permissions: getDefaultPermissionsForRole('SALES_MANAGER'),
  });

  store.createUser({
    fullName: 'مریم حسینی',
    username: 'finance1',
    password: '123456',
    mobile: '09120000003',
    role: 'FINANCE',
    department: 'واحد مالی و حسابداری',
    isActive: true,
    permissions: getDefaultPermissionsForRole('FINANCE'),
  });

  const dispatcher = store.createUser({
    fullName: 'امیرحسین مرادی',
    username: 'dispatcher1',
    password: '123456',
    mobile: '09120000004',
    role: 'DISPATCHER',
    department: 'هماهنگی ارسال انبار',
    isActive: true,
    permissions: getDefaultPermissionsForRole('DISPATCHER'),
  });

  const warehouse = store.createUser({
    fullName: 'حسین رضایی',
    username: 'warehouse1',
    password: '123456',
    mobile: '09120000005',
    role: 'WAREHOUSE',
    department: 'واحد انبار و لجستیک',
    isActive: true,
    permissions: getDefaultPermissionsForRole('WAREHOUSE'),
  });

  const allUserIds = store.listUsers().map((u) => u.id);

  // Seed official announcement channel
  const officialChannel = store.createGroupOrChannel({
    type: 'CHANNEL',
    title: 'اطلاعیه‌ها',
    isOfficial: true,
    createdById: admin.id,
    memberIds: allUserIds,
    adminIds: [admin.id],
  });

  store.createMessage({
    conversationId: officialChannel.id,
    senderId: admin.id,
    body: 'به سامانه یکپارچه اتوماسیون اداری و پیام‌رسان سازمانی خوش آمدید. اطلاعیه‌های رسمی شرکت و بخشنامه‌های فروش و انبار در این کانال منتشر می‌شود.',
  });

  // Seed a Sales-Warehouse team group
  const opsGroup = store.createGroupOrChannel({
    type: 'GROUP',
    title: 'هماهنگی فروش و انبار',
    isOfficial: false,
    createdById: salesRep.id,
    memberIds: [admin.id, salesRep.id, dispatcher.id, warehouse.id],
    adminIds: [admin.id, salesRep.id],
  });

  store.createMessage({
    conversationId: opsGroup.id,
    senderId: salesRep.id,
    body: 'سلام همکاران گرامی، پیش‌فاکتورهای تاییدشده مشتری از امروز به‌صورت خودکار با امضای دیجیتال ثبت می‌شوند.',
  });

  // Generate 2 sample PDFs and seed 2 realistic orders
  const samplePdf1Name = 'sample-proforma-1001.pdf';
  const samplePdf2Name = 'sample-invoice-1002.pdf';
  await generateSampleProformaPdf(path.join(uploadsDir, samplePdf1Name), {
    orderCode: 'ORD-1405-1001',
    totalAmount: 145000000,
    customerRef: 'Pars Industrial Co',
  });
  await generateSampleProformaPdf(path.join(uploadsDir, samplePdf2Name), {
    orderCode: 'ORD-1405-1002',
    invoiceNumber: 'INV-1405-1001',
    totalAmount: 82500000,
    customerRef: 'Tehran Tech Group',
  });

  store.createOrder({
    customerName: 'شرکت صنایع فلزی پارس',
    customerMobile: '09123456789',
    description: 'تامین ۲۰ عدد شیر برقی صنعتی و متعلقات تابلو برق طبق پیش‌فاکتور پیوست',
    totalAmount: 145000000,
    proformaPdfUrl: `/uploads/${samplePdf1Name}`,
    createdById: salesRep.id,
    createdByName: salesRep.fullName,
    actorRole: 'کارشناس فروش',
  });

  const order2 = store.createOrder({
    customerName: 'گروه مهندسی نوین تهران',
    customerMobile: '09129876543',
    description: 'پکیج تجهیزات شبکه و سرور رک‌مونت به همراه گارانتی ۲۴ ماهه',
    totalAmount: 82500000,
    proformaPdfUrl: `/uploads/${samplePdf2Name}`,
    createdById: salesRep.id,
    createdByName: salesRep.fullName,
    actorRole: 'کارشناس فروش',
  });

  const invNo = store.nextInvoiceNumber();
  store.updateOrder(
    order2.id,
    {
      status: 'READY_FOR_CUSTOMER',
      paymentType: 'CHECK',
      paymentNotes: 'چک صیادی بنفش شماره ۴۴۸۲۹۱ سررسید ۱۴۰۵/۰۴/۱۵',
      salesRepConfirmed: true,
      invoiceNumber: invNo,
      finalInvoicePdfUrl: `/uploads/${samplePdf2Name}`,
    },
    {
      userId: admin.id,
      actorName: 'رضا کریمی',
      actorRole: 'مدیر فروش',
      action: 'تایید نهایی و صدور فاکتور',
      fromStatus: 'PENDING_FINAL_SALES_MANAGER',
      toStatus: 'READY_FOR_CUSTOMER',
      notes: `فاکتور رسمی ${invNo} صادر و آماده امضای مشتری شد.`,
    },
  );
}

// ==========================================
// SQLite Store Implementation
// ==========================================
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createSqliteStore(db: any): DatabaseStore {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      mobile TEXT NOT NULL,
      role TEXT NOT NULL,
      department TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      permissions_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workflow_stages (
      step_key TEXT PRIMARY KEY,
      step_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      sms_enabled INTEGER NOT NULL DEFAULT 1,
      sms_template TEXT NOT NULL,
      sms_pattern_code TEXT NOT NULL DEFAULT '',
      sms_pattern_vars TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      system_title TEXT NOT NULL,
      company_name TEXT NOT NULL,
      company_subtitle TEXT NOT NULL,
      company_phone TEXT NOT NULL DEFAULT '',
      company_address TEXT NOT NULL DEFAULT '',
      allow_self_registration INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS domain_ssl_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      domain TEXT NOT NULL DEFAULT '',
      use_https INTEGER NOT NULL DEFAULT 1,
      ssl_email TEXT NOT NULL DEFAULT '',
      last_ssl_status TEXT NOT NULL DEFAULT 'UNCONFIGURED',
      last_ssl_message TEXT NOT NULL DEFAULT '',
      last_ssl_updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS backup_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      auto_enabled INTEGER NOT NULL DEFAULT 0,
      schedule_times_json TEXT NOT NULL DEFAULT '["02:00"]',
      timezone TEXT NOT NULL DEFAULT 'Asia/Tehran',
      retention_count INTEGER NOT NULL DEFAULT 14,
      include_uploads INTEGER NOT NULL DEFAULT 1,
      save_local INTEGER NOT NULL DEFAULT 1,
      cloud_provider TEXT NOT NULL DEFAULT 'NONE',
      s3_endpoint TEXT NOT NULL DEFAULT '',
      s3_region TEXT NOT NULL DEFAULT 'us-east-1',
      s3_bucket TEXT NOT NULL DEFAULT '',
      s3_access_key TEXT NOT NULL DEFAULT '',
      s3_secret_key TEXT NOT NULL DEFAULT '',
      s3_prefix TEXT NOT NULL DEFAULT 'office-automation-backups',
      s3_force_path_style INTEGER NOT NULL DEFAULT 1,
      webdav_url TEXT NOT NULL DEFAULT '',
      webdav_username TEXT NOT NULL DEFAULT '',
      webdav_password TEXT NOT NULL DEFAULT '',
      last_scheduled_slot TEXT
    );

    CREATE TABLE IF NOT EXISTS sepidar_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 0,
      base_url TEXT NOT NULL DEFAULT 'http://192.168.6.12:7373',
      serial TEXT NOT NULL DEFAULT '',
      integration_id INTEGER,
      generation_version TEXT NOT NULL DEFAULT '110',
      username TEXT NOT NULL DEFAULT '',
      password TEXT NOT NULL DEFAULT '',
      public_key_xml TEXT NOT NULL DEFAULT '',
      token TEXT NOT NULL DEFAULT '',
      token_obtained_at TEXT,
      registered_at TEXT,
      last_sync_at TEXT,
      last_error TEXT,
      amount_unit TEXT NOT NULL DEFAULT 'RIAL',
      enc_mode TEXT NOT NULL DEFAULT 'raw_be'
    );

    CREATE TABLE IF NOT EXISTS backup_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      created_by_id INTEGER,
      created_by_name TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      includes_uploads INTEGER NOT NULL DEFAULT 1,
      local_saved INTEGER NOT NULL DEFAULT 0,
      local_deleted INTEGER NOT NULL DEFAULT 0,
      cloud_provider TEXT NOT NULL DEFAULT 'NONE',
      cloud_status TEXT NOT NULL DEFAULT 'SKIPPED',
      cloud_path TEXT NOT NULL DEFAULT '',
      cloud_message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sms_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_active INTEGER NOT NULL DEFAULT 1,
      provider TEXT NOT NULL DEFAULT 'TEST',
      api_key TEXT NOT NULL DEFAULT '',
      username TEXT NOT NULL DEFAULT '',
      sender_line TEXT NOT NULL DEFAULT '',
      pattern_code TEXT NOT NULL DEFAULT '',
      pattern_vars TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS sms_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER,
      stage_key TEXT NOT NULL,
      recipient_mobile TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      message TEXT NOT NULL,
      provider TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_response TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sequences (
      name TEXT PRIMARY KEY,
      val INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      invoice_number TEXT,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL,
      description TEXT NOT NULL,
      line_items TEXT NOT NULL DEFAULT '[]',
      total_amount REAL NOT NULL,
      proforma_pdf_url TEXT NOT NULL,
      final_invoice_pdf_url TEXT,
      status TEXT NOT NULL,
      payment_type TEXT,
      payment_notes TEXT,
      sales_rep_confirmed INTEGER NOT NULL DEFAULT 0,
      public_token TEXT NOT NULL UNIQUE,
      customer_signature_url TEXT,
      customer_signed_at TEXT,
      customer_signed_ip TEXT,
      fulfillment_type TEXT,
      fulfillment_notes TEXT,
      created_by_id INTEGER NOT NULL,
      created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      user_id INTEGER,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      notes TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      is_official INTEGER NOT NULL DEFAULT 0,
      created_by_id INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      is_channel_admin INTEGER NOT NULL DEFAULT 0,
      last_read_message_id INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      sender_id INTEGER NOT NULL,
      body TEXT NOT NULL,
      attachment_url TEXT,
      attachment_name TEXT,
      attachment_type TEXT,
      reply_to_id INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      order_id INTEGER,
      stage_key TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications (user_id, id DESC);

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vapid_keys (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      public_key TEXT NOT NULL,
      private_key TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Safe schema migrations for existing SQLite databases
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stageCols = db.prepare('PRAGMA table_info(workflow_stages)').all().map((c: any) => String(c.name));
  if (!stageCols.includes('sms_pattern_code')) {
    db.exec("ALTER TABLE workflow_stages ADD COLUMN sms_pattern_code TEXT NOT NULL DEFAULT ''");
  }
  if (!stageCols.includes('sms_pattern_vars')) {
    db.exec("ALTER TABLE workflow_stages ADD COLUMN sms_pattern_vars TEXT NOT NULL DEFAULT ''");
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const smsCols = db.prepare('PRAGMA table_info(sms_settings)').all().map((c: any) => String(c.name));
  if (!smsCols.includes('pattern_vars')) {
    db.exec("ALTER TABLE sms_settings ADD COLUMN pattern_vars TEXT NOT NULL DEFAULT ''");
  }

  // Ensure default workflow stages, sms_settings, and sequences exist
  const stageCount = db.prepare('SELECT COUNT(*) as c FROM workflow_stages').get().c;
  if (stageCount === 0) {
    const insertStage = db.prepare(
      'INSERT INTO workflow_stages (step_key, step_number, title, description, sms_enabled, sms_template, sms_pattern_code, sms_pattern_vars) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const s of DEFAULT_WORKFLOW_STAGES) {
      insertStage.run(
        s.stepKey,
        s.stepNumber,
        s.title,
        s.description,
        s.smsEnabled ? 1 : 0,
        s.smsTemplate,
        s.smsPatternCode || '',
        s.smsPatternVars || '',
      );
    }
  }

  const sysRow = db.prepare('SELECT id FROM system_settings WHERE id = 1').get();
  if (!sysRow) {
    db.prepare(
      `INSERT INTO system_settings (id, system_title, company_name, company_subtitle, company_phone, company_address, allow_self_registration)
       VALUES (1, ?, ?, ?, ?, ?, ?)`,
    ).run(
      DEFAULT_SYSTEM_SETTINGS.systemTitle,
      DEFAULT_SYSTEM_SETTINGS.companyName,
      DEFAULT_SYSTEM_SETTINGS.companySubtitle,
      DEFAULT_SYSTEM_SETTINGS.companyPhone,
      DEFAULT_SYSTEM_SETTINGS.companyAddress,
      DEFAULT_SYSTEM_SETTINGS.allowSelfRegistration ? 1 : 0,
    );
  }

  // One-time migration: disable public self-registration by default on existing installs
  // (future admin toggles inside the CMS panel are preserved across restarts).
  const disableSelfRegMig = db
    .prepare("SELECT val FROM sequences WHERE name = 'mig_disable_self_reg_v1'")
    .get();
  if (!disableSelfRegMig) {
    db.prepare('UPDATE system_settings SET allow_self_registration = 0 WHERE id = 1').run();
    db.prepare("INSERT INTO sequences (name, val) VALUES ('mig_disable_self_reg_v1', 1)").run();
  }

  const domainSslRow = db.prepare('SELECT id FROM domain_ssl_settings WHERE id = 1').get();
  if (!domainSslRow) {
    db.prepare(
      `INSERT INTO domain_ssl_settings (id, domain, use_https, ssl_email, last_ssl_status, last_ssl_message, last_ssl_updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?)`,
    ).run(
      DEFAULT_DOMAIN_SSL_SETTINGS.domain,
      DEFAULT_DOMAIN_SSL_SETTINGS.useHttps ? 1 : 0,
      DEFAULT_DOMAIN_SSL_SETTINGS.sslEmail,
      DEFAULT_DOMAIN_SSL_SETTINGS.lastSslStatus,
      DEFAULT_DOMAIN_SSL_SETTINGS.lastSslMessage,
      DEFAULT_DOMAIN_SSL_SETTINGS.lastSslUpdatedAt,
    );
  }

  const sepidarCols = db.prepare('PRAGMA table_info(sepidar_settings)').all() as { name: string }[];
  if (!sepidarCols.some((c) => c.name === 'enc_mode')) {
    db.exec(`ALTER TABLE sepidar_settings ADD COLUMN enc_mode TEXT NOT NULL DEFAULT 'raw_be'`);
  }

  const orderCols = db.prepare('PRAGMA table_info(orders)').all() as { name: string }[];
  if (!orderCols.some((c) => c.name === 'line_items')) {
    db.exec(`ALTER TABLE orders ADD COLUMN line_items TEXT NOT NULL DEFAULT '[]'`);
  }

  const sepidarSettingsRow = db.prepare('SELECT id FROM sepidar_settings WHERE id = 1').get();
  if (!sepidarSettingsRow) {
    db.prepare(
      `INSERT INTO sepidar_settings (
        id, enabled, base_url, serial, integration_id, generation_version,
        username, password, public_key_xml, token, token_obtained_at,
        registered_at, last_sync_at, last_error, amount_unit
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      DEFAULT_SEPIDAR_SETTINGS.enabled ? 1 : 0,
      DEFAULT_SEPIDAR_SETTINGS.baseUrl,
      DEFAULT_SEPIDAR_SETTINGS.serial,
      DEFAULT_SEPIDAR_SETTINGS.integrationId,
      DEFAULT_SEPIDAR_SETTINGS.generationVersion,
      DEFAULT_SEPIDAR_SETTINGS.username,
      DEFAULT_SEPIDAR_SETTINGS.password,
      DEFAULT_SEPIDAR_SETTINGS.publicKeyXml,
      DEFAULT_SEPIDAR_SETTINGS.token,
      DEFAULT_SEPIDAR_SETTINGS.tokenObtainedAt,
      DEFAULT_SEPIDAR_SETTINGS.registeredAt,
      DEFAULT_SEPIDAR_SETTINGS.lastSyncAt,
      DEFAULT_SEPIDAR_SETTINGS.lastError,
      DEFAULT_SEPIDAR_SETTINGS.amountUnit,
    );
  }

  const backupSettingsRow = db.prepare('SELECT id FROM backup_settings WHERE id = 1').get();
  if (!backupSettingsRow) {
    db.prepare(
      `INSERT INTO backup_settings (
        id, auto_enabled, schedule_times_json, timezone, retention_count, include_uploads, save_local,
        cloud_provider, s3_endpoint, s3_region, s3_bucket, s3_access_key, s3_secret_key, s3_prefix,
        s3_force_path_style, webdav_url, webdav_username, webdav_password, last_scheduled_slot
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      DEFAULT_BACKUP_SETTINGS.autoEnabled ? 1 : 0,
      JSON.stringify(DEFAULT_BACKUP_SETTINGS.scheduleTimes),
      DEFAULT_BACKUP_SETTINGS.timezone,
      DEFAULT_BACKUP_SETTINGS.retentionCount,
      DEFAULT_BACKUP_SETTINGS.includeUploads ? 1 : 0,
      DEFAULT_BACKUP_SETTINGS.saveLocal ? 1 : 0,
      DEFAULT_BACKUP_SETTINGS.cloudProvider,
      DEFAULT_BACKUP_SETTINGS.s3Endpoint,
      DEFAULT_BACKUP_SETTINGS.s3Region,
      DEFAULT_BACKUP_SETTINGS.s3Bucket,
      DEFAULT_BACKUP_SETTINGS.s3AccessKey,
      DEFAULT_BACKUP_SETTINGS.s3SecretKey,
      DEFAULT_BACKUP_SETTINGS.s3Prefix,
      DEFAULT_BACKUP_SETTINGS.s3ForcePathStyle ? 1 : 0,
      DEFAULT_BACKUP_SETTINGS.webdavUrl,
      DEFAULT_BACKUP_SETTINGS.webdavUsername,
      DEFAULT_BACKUP_SETTINGS.webdavPassword,
      DEFAULT_BACKUP_SETTINGS.lastScheduledSlot,
    );
  }

  const smsRow = db.prepare('SELECT id FROM sms_settings WHERE id = 1').get();
  if (!smsRow) {
    db.prepare(
      "INSERT INTO sms_settings (id, is_active, provider, api_key, username, sender_line, pattern_code) VALUES (1, 1, 'TEST', '', '', '10004346', '')",
    ).run();
  }

  const seqRow = db.prepare("SELECT val FROM sequences WHERE name = 'invoice_seq'").get();
  if (!seqRow) {
    db.prepare("INSERT INTO sequences (name, val) VALUES ('invoice_seq', 1000)").run();
  }
  const orderSeqRow = db.prepare("SELECT val FROM sequences WHERE name = 'order_seq'").get();
  if (!orderSeqRow) {
    db.prepare("INSERT INTO sequences (name, val) VALUES ('order_seq', 1000)").run();
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function mapUser(row: any): UserRecord {
    return {
      id: row.id,
      fullName: row.full_name,
      username: row.username,
      passwordHash: row.password_hash,
      mobile: row.mobile,
      role: row.role as UserRole,
      department: row.department,
      isActive: Boolean(row.is_active),
      permissions: normalizeUserPermissions(row.role as UserRole, JSON.parse(row.permissions_json) as Partial<UserPermissions>),
      createdAt: row.created_at,
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function mapOrder(row: any, includeLogs = true): Order {
    const order: Order = {
      id: row.id,
      orderCode: row.order_code,
      invoiceNumber: row.invoice_number,
      customerName: row.customer_name,
      customerMobile: row.customer_mobile,
      description: row.description,
      lineItems: (() => {
        try {
          const parsed = row.line_items ? JSON.parse(row.line_items) : [];
          return Array.isArray(parsed) ? (parsed as OrderLineItem[]) : [];
        } catch {
          return [];
        }
      })(),
      totalAmount: Number(row.total_amount),
      proformaPdfUrl: row.proforma_pdf_url,
      finalInvoicePdfUrl: row.final_invoice_pdf_url,
      status: row.status as OrderStatus,
      paymentType: row.payment_type,
      paymentNotes: row.payment_notes,
      salesRepConfirmed: Boolean(row.sales_rep_confirmed),
      publicToken: row.public_token,
      customerSignatureUrl: row.customer_signature_url,
      customerSignedAt: row.customer_signed_at,
      customerSignedIp: row.customer_signed_ip,
      fulfillmentType: row.fulfillment_type,
      fulfillmentNotes: row.fulfillment_notes,
      createdById: row.created_by_id,
      createdByName: row.created_by_name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    if (includeLogs) {
      const logs = db
        .prepare('SELECT * FROM order_audit_logs WHERE order_id = ? ORDER BY id ASC')
        .all(row.id)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((l: any) => ({
          id: l.id,
          orderId: l.order_id,
          userId: l.user_id,
          actorName: l.actor_name,
          actorRole: l.actor_role,
          action: l.action,
          fromStatus: l.from_status,
          toStatus: l.to_status,
          notes: l.notes,
          createdAt: l.created_at,
        }));
      order.auditLogs = logs;
    }
    return order;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function mapMessage(row: any): Message {
    const sender = db.prepare('SELECT full_name, department FROM users WHERE id = ?').get(row.sender_id);
    let replyToSenderName: string | null = null;
    let replyToBody: string | null = null;
    if (row.reply_to_id) {
      const parent = db.prepare('SELECT sender_id, body FROM messages WHERE id = ?').get(row.reply_to_id);
      if (parent) {
        const parentSender = db.prepare('SELECT full_name FROM users WHERE id = ?').get(parent.sender_id);
        replyToSenderName = parentSender?.full_name ?? 'کاربر';
        replyToBody = parent.body;
      }
    }
    return {
      id: row.id,
      conversationId: row.conversation_id,
      senderId: row.sender_id,
      senderName: sender?.full_name ?? 'کاربر حذف‌شده',
      senderDepartment: sender?.department ?? '',
      body: row.body,
      attachmentUrl: row.attachment_url,
      attachmentName: row.attachment_name,
      attachmentType: row.attachment_type,
      replyToId: row.reply_to_id,
      replyToSenderName,
      replyToBody,
      createdAt: row.created_at,
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function mapConversation(row: any, forUserId?: number): Conversation {
    const memberRows = db
      .prepare(
        `SELECT cm.user_id, cm.is_channel_admin, cm.last_read_message_id, u.full_name, u.username, u.department
         FROM conversation_members cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.conversation_id = ?`,
      )
      .all(row.id);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const members: ConversationMember[] = memberRows.map((m: any) => ({
      userId: m.user_id,
      fullName: m.full_name,
      username: m.username,
      department: m.department,
      isChannelAdmin: Boolean(m.is_channel_admin),
    }));

    const lastMsgRow = db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1')
      .get(row.id);

    let unreadCount = 0;
    if (forUserId !== undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const myMember = memberRows.find((m: any) => m.user_id === forUserId);
      const lastReadId = myMember?.last_read_message_id ?? 0;
      const countRow = db
        .prepare(
          'SELECT COUNT(*) as c FROM messages WHERE conversation_id = ? AND id > ? AND sender_id != ?',
        )
        .get(row.id, lastReadId, forUserId);
      unreadCount = countRow?.c ?? 0;
    }

    let computedTitle = row.title;
    if (row.type === 'DM' && forUserId !== undefined) {
      const other = members.find((m) => m.userId !== forUserId);
      if (other) computedTitle = other.fullName;
    }

    return {
      id: row.id,
      type: row.type as ConversationType,
      title: computedTitle,
      isOfficial: Boolean(row.is_official),
      createdById: row.created_by_id,
      createdAt: row.created_at,
      members,
      lastMessage: lastMsgRow ? mapMessage(lastMsgRow) : null,
      unreadCount,
    };
  }

  return {
    engine: 'sqlite',
    getUserById(id) {
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      return row ? sanitizeUser(mapUser(row)) : null;
    },
    getUserAuthByUsername(username) {
      const row = db.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').get(username.trim());
      return row ? mapUser(row) : null;
    },
    listUsers() {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return db.prepare('SELECT * FROM users ORDER BY id ASC').all().map((r: any) => sanitizeUser(mapUser(r)));
    },
    listDispatchers() {
      return this.listUsers().filter((u) => u.isActive && u.permissions.warehouseDispatch);
    },
    listUsersByPermission(perm) {
      return this.listUsers().filter((u) => u.isActive && (u.permissions[perm] || u.role === 'ADMIN'));
    },
    createUser(input) {
      const createdAt = nowIso();
      const passwordHash = hashPassword(input.password);
      const info = db
        .prepare(
          `INSERT INTO users (full_name, username, password_hash, mobile, role, department, is_active, permissions_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.fullName,
          input.username.trim(),
          passwordHash,
          input.mobile.trim(),
          input.role,
          input.department,
          input.isActive ? 1 : 0,
          JSON.stringify(input.permissions),
          createdAt,
        );
      return this.getUserById(Number(info.lastInsertRowid))!;
    },
    updateUser(id, input) {
      const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!existing) return null;
      const passwordHash = input.password && input.password.trim().length > 0
        ? hashPassword(input.password.trim())
        : existing.password_hash;
      db.prepare(
        `UPDATE users SET full_name = ?, username = ?, password_hash = ?, mobile = ?, role = ?, department = ?, is_active = ?, permissions_json = ?
         WHERE id = ?`,
      ).run(
        input.fullName,
        input.username.trim(),
        passwordHash,
        input.mobile.trim(),
        input.role,
        input.department,
        input.isActive ? 1 : 0,
        JSON.stringify(input.permissions),
        id,
      );
      return this.getUserById(id);
    },
    deleteUser(id) {
      const res = db.prepare('DELETE FROM users WHERE id = ?').run(id);
      return res.changes > 0;
    },

    listWorkflowStages() {
      return db
        .prepare('SELECT * FROM workflow_stages ORDER BY step_number ASC')
        .all()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((r: any) => ({
          stepKey: r.step_key,
          stepNumber: r.step_number,
          title: r.title,
          description: r.description,
          smsEnabled: Boolean(r.sms_enabled),
          smsTemplate: r.sms_template,
          smsPatternCode: r.sms_pattern_code || '',
          smsPatternVars: r.sms_pattern_vars || '',
        }));
    },
    getWorkflowStage(stepKey) {
      const r = db.prepare('SELECT * FROM workflow_stages WHERE step_key = ?').get(stepKey);
      if (!r) return null;
      return {
        stepKey: r.step_key,
        stepNumber: r.step_number,
        title: r.title,
        description: r.description,
        smsEnabled: Boolean(r.sms_enabled),
        smsTemplate: r.sms_template,
        smsPatternCode: r.sms_pattern_code || '',
        smsPatternVars: r.sms_pattern_vars || '',
      };
    },
    updateWorkflowStage(stepKey, patch) {
      const res = db
        .prepare(
          'UPDATE workflow_stages SET title = ?, description = ?, sms_enabled = ?, sms_template = ?, sms_pattern_code = ?, sms_pattern_vars = ? WHERE step_key = ?',
        )
        .run(
          patch.title,
          patch.description,
          patch.smsEnabled ? 1 : 0,
          patch.smsTemplate,
          (patch.smsPatternCode || '').trim(),
          (patch.smsPatternVars || '').trim(),
          stepKey,
        );
      if (res.changes === 0) return null;
      return this.getWorkflowStage(stepKey);
    },

    getSystemSettings() {
      const r = db.prepare('SELECT * FROM system_settings WHERE id = 1').get();
      if (!r) return { ...DEFAULT_SYSTEM_SETTINGS };
      return {
        systemTitle: r.system_title,
        companyName: r.company_name,
        companySubtitle: r.company_subtitle,
        companyPhone: r.company_phone,
        companyAddress: r.company_address,
        allowSelfRegistration: Boolean(r.allow_self_registration),
      };
    },
    updateSystemSettings(settings) {
      db.prepare(
        `UPDATE system_settings SET
          system_title = ?, company_name = ?, company_subtitle = ?,
          company_phone = ?, company_address = ?, allow_self_registration = ?
         WHERE id = 1`,
      ).run(
        settings.systemTitle,
        settings.companyName,
        settings.companySubtitle,
        settings.companyPhone,
        settings.companyAddress,
        settings.allowSelfRegistration ? 1 : 0,
      );
      return this.getSystemSettings();
    },

    getDomainSslSettings() {
      const r = db.prepare('SELECT * FROM domain_ssl_settings WHERE id = 1').get();
      if (!r) return { ...DEFAULT_DOMAIN_SSL_SETTINGS };
      return {
        domain: r.domain || '',
        useHttps: Boolean(r.use_https),
        sslEmail: r.ssl_email || '',
        lastSslStatus: r.last_ssl_status || 'UNCONFIGURED',
        lastSslMessage: r.last_ssl_message || '',
        lastSslUpdatedAt: r.last_ssl_updated_at || null,
      };
    },
    updateDomainSslSettings(settings) {
      db.prepare(
        `UPDATE domain_ssl_settings SET
          domain = ?, use_https = ?, ssl_email = ?,
          last_ssl_status = ?, last_ssl_message = ?, last_ssl_updated_at = ?
         WHERE id = 1`,
      ).run(
        settings.domain,
        settings.useHttps ? 1 : 0,
        settings.sslEmail,
        settings.lastSslStatus,
        settings.lastSslMessage,
        settings.lastSslUpdatedAt,
      );
      return this.getDomainSslSettings();
    },

    getSepidarSettings() {
      const r = db.prepare('SELECT * FROM sepidar_settings WHERE id = 1').get();
      if (!r) return { ...DEFAULT_SEPIDAR_SETTINGS };
      return {
        enabled: Boolean(r.enabled),
        baseUrl: r.base_url || DEFAULT_SEPIDAR_SETTINGS.baseUrl,
        serial: r.serial || '',
        integrationId: r.integration_id === null || r.integration_id === undefined ? null : Number(r.integration_id),
        generationVersion: r.generation_version || '110',
        username: r.username || '',
        password: r.password || '',
        publicKeyXml: r.public_key_xml || '',
        token: r.token || '',
        tokenObtainedAt: r.token_obtained_at || null,
        registeredAt: r.registered_at || null,
        lastSyncAt: r.last_sync_at || null,
        lastError: r.last_error || null,
        amountUnit: (r.amount_unit === 'TOMAN' ? 'TOMAN' : 'RIAL') as SepidarAmountUnit,
        encMode: (r.enc_mode || 'raw_be') as SepidarEncMode,
      };
    },
    updateSepidarSettings(settings) {
      db.prepare(
        `UPDATE sepidar_settings SET
          enabled = ?,
          base_url = ?,
          serial = ?,
          integration_id = ?,
          generation_version = ?,
          username = ?,
          password = ?,
          public_key_xml = ?,
          token = ?,
          token_obtained_at = ?,
          registered_at = ?,
          last_sync_at = ?,
          last_error = ?,
          amount_unit = ?,
          enc_mode = ?
         WHERE id = 1`,
      ).run(
        settings.enabled ? 1 : 0,
        settings.baseUrl,
        settings.serial,
        settings.integrationId,
        settings.generationVersion,
        settings.username,
        settings.password,
        settings.publicKeyXml,
        settings.token,
        settings.tokenObtainedAt,
        settings.registeredAt,
        settings.lastSyncAt,
        settings.lastError,
        settings.amountUnit === 'TOMAN' ? 'TOMAN' : 'RIAL',
        settings.encMode || 'raw_be',
      );
      return this.getSepidarSettings();
    },

    getBackupSettings() {
      const r = db.prepare('SELECT * FROM backup_settings WHERE id = 1').get();
      if (!r) return { ...DEFAULT_BACKUP_SETTINGS, scheduleTimes: [...DEFAULT_BACKUP_SETTINGS.scheduleTimes] };
      let scheduleTimes = [...DEFAULT_BACKUP_SETTINGS.scheduleTimes];
      try {
        const parsed = JSON.parse(r.schedule_times_json);
        if (Array.isArray(parsed)) scheduleTimes = parsed;
      } catch {
        // fallback to default
      }
      return {
        autoEnabled: Boolean(r.auto_enabled),
        scheduleTimes,
        timezone: r.timezone === 'UTC' ? 'UTC' : 'Asia/Tehran',
        retentionCount: Number(r.retention_count) || 14,
        includeUploads: Boolean(r.include_uploads),
        saveLocal: Boolean(r.save_local),
        cloudProvider: r.cloud_provider || 'NONE',
        s3Endpoint: r.s3_endpoint || '',
        s3Region: r.s3_region || 'us-east-1',
        s3Bucket: r.s3_bucket || '',
        s3AccessKey: r.s3_access_key || '',
        s3SecretKey: r.s3_secret_key || '',
        s3Prefix: r.s3_prefix || '',
        s3ForcePathStyle: Boolean(r.s3_force_path_style),
        webdavUrl: r.webdav_url || '',
        webdavUsername: r.webdav_username || '',
        webdavPassword: r.webdav_password || '',
        lastScheduledSlot: r.last_scheduled_slot || null,
      };
    },
    updateBackupSettings(settings) {
      db.prepare(
        `UPDATE backup_settings SET
          auto_enabled = ?, schedule_times_json = ?, timezone = ?, retention_count = ?,
          include_uploads = ?, save_local = ?, cloud_provider = ?, s3_endpoint = ?, s3_region = ?,
          s3_bucket = ?, s3_access_key = ?, s3_secret_key = ?, s3_prefix = ?, s3_force_path_style = ?,
          webdav_url = ?, webdav_username = ?, webdav_password = ?, last_scheduled_slot = ?
         WHERE id = 1`,
      ).run(
        settings.autoEnabled ? 1 : 0,
        JSON.stringify(settings.scheduleTimes),
        settings.timezone,
        settings.retentionCount,
        settings.includeUploads ? 1 : 0,
        settings.saveLocal ? 1 : 0,
        settings.cloudProvider,
        settings.s3Endpoint,
        settings.s3Region,
        settings.s3Bucket,
        settings.s3AccessKey,
        settings.s3SecretKey,
        settings.s3Prefix,
        settings.s3ForcePathStyle ? 1 : 0,
        settings.webdavUrl,
        settings.webdavUsername,
        settings.webdavPassword,
        settings.lastScheduledSlot,
      );
      return this.getBackupSettings();
    },
    createBackupRecord(entry) {
      const createdAt = nowIso();
      const info = db
        .prepare(
          `INSERT INTO backup_history (
            filename, trigger_type, created_by_id, created_by_name, size_bytes, includes_uploads,
            local_saved, local_deleted, cloud_provider, cloud_status, cloud_path, cloud_message,
            status, error_message, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          entry.filename,
          entry.triggerType,
          entry.createdById,
          entry.createdByName,
          entry.sizeBytes,
          entry.includesUploads ? 1 : 0,
          entry.localSaved ? 1 : 0,
          entry.localDeleted ? 1 : 0,
          entry.cloudProvider,
          entry.cloudStatus,
          entry.cloudPath,
          entry.cloudMessage,
          entry.status,
          entry.errorMessage,
          createdAt,
        );
      return this.getBackupRecordById(Number(info.lastInsertRowid))!;
    },
    listBackupRecords() {
      const rows = db.prepare('SELECT * FROM backup_history ORDER BY id DESC LIMIT 200').all();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return rows.map((r: any) => ({
        id: r.id,
        filename: r.filename,
        triggerType: r.trigger_type,
        createdById: r.created_by_id,
        createdByName: r.created_by_name,
        sizeBytes: Number(r.size_bytes) || 0,
        includesUploads: Boolean(r.includes_uploads),
        localSaved: Boolean(r.local_saved),
        localDeleted: Boolean(r.local_deleted),
        cloudProvider: r.cloud_provider,
        cloudStatus: r.cloud_status,
        cloudPath: r.cloud_path || '',
        cloudMessage: r.cloud_message || '',
        status: r.status,
        errorMessage: r.error_message || '',
        createdAt: r.created_at,
      }));
    },
    getBackupRecordById(id) {
      const r = db.prepare('SELECT * FROM backup_history WHERE id = ?').get(id);
      if (!r) return null;
      return {
        id: r.id,
        filename: r.filename,
        triggerType: r.trigger_type,
        createdById: r.created_by_id,
        createdByName: r.created_by_name,
        sizeBytes: Number(r.size_bytes) || 0,
        includesUploads: Boolean(r.includes_uploads),
        localSaved: Boolean(r.local_saved),
        localDeleted: Boolean(r.local_deleted),
        cloudProvider: r.cloud_provider,
        cloudStatus: r.cloud_status,
        cloudPath: r.cloud_path || '',
        cloudMessage: r.cloud_message || '',
        status: r.status,
        errorMessage: r.error_message || '',
        createdAt: r.created_at,
      };
    },
    markBackupLocalDeleted(id) {
      db.prepare('UPDATE backup_history SET local_deleted = 1 WHERE id = ?').run(id);
    },
    deleteBackupRecord(id) {
      const res = db.prepare('DELETE FROM backup_history WHERE id = ?').run(id);
      return res.changes > 0;
    },
    exportFullSnapshot() {
      const safeDump = (table: string) => db.prepare(`SELECT * FROM ${table}`).all();
      return {
        users: safeDump('users'),
        workflow_stages: safeDump('workflow_stages'),
        system_settings: safeDump('system_settings'),
        domain_ssl_settings: safeDump('domain_ssl_settings'),
        sepidar_settings: safeDump('sepidar_settings'),
        sms_settings: safeDump('sms_settings'),
        sms_logs: safeDump('sms_logs'),
        sequences: safeDump('sequences'),
        orders: safeDump('orders'),
        order_audit_logs: safeDump('order_audit_logs'),
        conversations: safeDump('conversations'),
        conversation_members: safeDump('conversation_members'),
        messages: safeDump('messages'),
        backup_settings: safeDump('backup_settings'),
        backup_history: safeDump('backup_history'),
        notifications: safeDump('notifications'),
        push_subscriptions: safeDump('push_subscriptions'),
        vapid_keys: safeDump('vapid_keys'),
      };
    },

    getSmsSettings() {
      const r = db.prepare('SELECT * FROM sms_settings WHERE id = 1').get();
      return {
        isActive: Boolean(r.is_active),
        provider: r.provider,
        apiKey: r.api_key,
        username: r.username,
        senderLine: r.sender_line,
        patternCode: r.pattern_code,
        patternVars: r.pattern_vars || '',
      };
    },
    updateSmsSettings(settings) {
      db.prepare(
        'UPDATE sms_settings SET is_active = ?, provider = ?, api_key = ?, username = ?, sender_line = ?, pattern_code = ?, pattern_vars = ? WHERE id = 1',
      ).run(
        settings.isActive ? 1 : 0,
        settings.provider,
        settings.apiKey,
        settings.username,
        settings.senderLine,
        settings.patternCode,
        (settings.patternVars || '').trim(),
      );
      return this.getSmsSettings();
    },
    createSmsLog(entry) {
      const createdAt = nowIso();
      const info = db
        .prepare(
          `INSERT INTO sms_logs (order_id, stage_key, recipient_mobile, recipient_name, message, provider, status, provider_response, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          entry.orderId,
          entry.stageKey,
          entry.recipientMobile,
          entry.recipientName,
          entry.message,
          entry.provider,
          entry.status,
          entry.providerResponse,
          createdAt,
        );
      return {
        id: Number(info.lastInsertRowid),
        ...entry,
        createdAt,
      };
    },
    listSmsLogs(search) {
      const q = search?.trim();
      const rows = q
        ? db
            .prepare(
              `SELECT * FROM sms_logs
               WHERE recipient_mobile LIKE ? OR recipient_name LIKE ? OR message LIKE ? OR stage_key LIKE ?
               ORDER BY id DESC LIMIT 200`,
            )
            .all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
        : db.prepare('SELECT * FROM sms_logs ORDER BY id DESC LIMIT 200').all();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return rows.map((r: any) => ({
        id: r.id,
        orderId: r.order_id,
        stageKey: r.stage_key,
        recipientMobile: r.recipient_mobile,
        recipientName: r.recipient_name,
        message: r.message,
        provider: r.provider,
        status: r.status,
        providerResponse: r.provider_response,
        createdAt: r.created_at,
      }));
    },
    listOrderSmsLogs() {
      const rows = db
        .prepare('SELECT * FROM sms_logs WHERE order_id IS NOT NULL ORDER BY id DESC LIMIT 2000')
        .all();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return rows.map((r: any) => ({
        id: r.id,
        orderId: r.order_id,
        stageKey: r.stage_key,
        recipientMobile: r.recipient_mobile,
        recipientName: r.recipient_name,
        message: r.message,
        provider: r.provider,
        status: r.status,
        providerResponse: r.provider_response,
        createdAt: r.created_at,
      }));
    },

    listOrders() {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return db.prepare('SELECT * FROM orders ORDER BY id DESC').all().map((r: any) => mapOrder(r, true));
    },
    getOrderById(id) {
      const r = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
      return r ? mapOrder(r, true) : null;
    },
    getOrderByToken(token) {
      const r = db.prepare('SELECT * FROM orders WHERE public_token = ?').get(token);
      return r ? mapOrder(r, true) : null;
    },
    createOrder(input) {
      db.prepare("UPDATE sequences SET val = val + 1 WHERE name = 'order_seq'").run();
      const seqVal = db.prepare("SELECT val FROM sequences WHERE name = 'order_seq'").get().val;
      const orderCode = `ORD-1405-${seqVal}`;
      const publicToken = crypto.randomBytes(18).toString('hex');
      const createdAt = nowIso();
      const info = db
        .prepare(
          `INSERT INTO orders (
            order_code, invoice_number, customer_name, customer_mobile, description, line_items, total_amount,
            proforma_pdf_url, final_invoice_pdf_url, status, payment_type, payment_notes,
            sales_rep_confirmed, public_token, customer_signature_url, customer_signed_at, customer_signed_ip,
            fulfillment_type, fulfillment_notes, created_by_id, created_by_name, created_at, updated_at
          ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, NULL, 'PENDING_SALES_MANAGER_PROFORMA', NULL, NULL, 0, ?, NULL, NULL, NULL, NULL, NULL, ?, ?, ?, ?)`,
        )
        .run(
          orderCode,
          input.customerName,
          input.customerMobile,
          input.description,
          JSON.stringify(input.lineItems || []),
          input.totalAmount,
          input.proformaPdfUrl,
          publicToken,
          input.createdById,
          input.createdByName,
          createdAt,
          createdAt,
        );
      const orderId = Number(info.lastInsertRowid);
      db.prepare(
        `INSERT INTO order_audit_logs (order_id, user_id, actor_name, actor_role, action, from_status, to_status, notes, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'PENDING_SALES_MANAGER_PROFORMA', ?, ?)`,
      ).run(
        orderId,
        input.createdById,
        input.createdByName,
        input.actorRole,
        'ثبت پیش‌فاکتور جدید',
        'پیش‌فاکتور ثبت و جهت بررسی به مدیر فروش ارسال شد.',
        createdAt,
      );
      return this.getOrderById(orderId)!;
    },
    updateOrder(id, patch, auditEntry) {
      const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
      if (!existing) return null;
      const updatedAt = nowIso();
      const next = {
        invoice_number: patch.invoiceNumber !== undefined ? patch.invoiceNumber : existing.invoice_number,
        customer_name: patch.customerName !== undefined ? patch.customerName : existing.customer_name,
        customer_mobile: patch.customerMobile !== undefined ? patch.customerMobile : existing.customer_mobile,
        description: patch.description !== undefined ? patch.description : existing.description,
        line_items: patch.lineItems !== undefined ? JSON.stringify(patch.lineItems) : existing.line_items || '[]',
        total_amount: patch.totalAmount !== undefined ? patch.totalAmount : existing.total_amount,
        proforma_pdf_url: patch.proformaPdfUrl !== undefined ? patch.proformaPdfUrl : existing.proforma_pdf_url,
        final_invoice_pdf_url:
          patch.finalInvoicePdfUrl !== undefined ? patch.finalInvoicePdfUrl : existing.final_invoice_pdf_url,
        status: patch.status !== undefined ? patch.status : existing.status,
        payment_type: patch.paymentType !== undefined ? patch.paymentType : existing.payment_type,
        payment_notes: patch.paymentNotes !== undefined ? patch.paymentNotes : existing.payment_notes,
        sales_rep_confirmed:
          patch.salesRepConfirmed !== undefined ? (patch.salesRepConfirmed ? 1 : 0) : existing.sales_rep_confirmed,
        customer_signature_url:
          patch.customerSignatureUrl !== undefined ? patch.customerSignatureUrl : existing.customer_signature_url,
        customer_signed_at:
          patch.customerSignedAt !== undefined ? patch.customerSignedAt : existing.customer_signed_at,
        customer_signed_ip:
          patch.customerSignedIp !== undefined ? patch.customerSignedIp : existing.customer_signed_ip,
        fulfillment_type:
          patch.fulfillmentType !== undefined ? patch.fulfillmentType : existing.fulfillment_type,
        fulfillment_notes:
          patch.fulfillmentNotes !== undefined ? patch.fulfillmentNotes : existing.fulfillment_notes,
      };
      db.prepare(
        `UPDATE orders SET
          invoice_number = ?, customer_name = ?, customer_mobile = ?, description = ?, line_items = ?, total_amount = ?,
          proforma_pdf_url = ?, final_invoice_pdf_url = ?, status = ?, payment_type = ?, payment_notes = ?,
          sales_rep_confirmed = ?, customer_signature_url = ?, customer_signed_at = ?, customer_signed_ip = ?,
          fulfillment_type = ?, fulfillment_notes = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        next.invoice_number,
        next.customer_name,
        next.customer_mobile,
        next.description,
        next.line_items,
        next.total_amount,
        next.proforma_pdf_url,
        next.final_invoice_pdf_url,
        next.status,
        next.payment_type,
        next.payment_notes,
        next.sales_rep_confirmed,
        next.customer_signature_url,
        next.customer_signed_at,
        next.customer_signed_ip,
        next.fulfillment_type,
        next.fulfillment_notes,
        updatedAt,
        id,
      );

      if (auditEntry) {
        db.prepare(
          `INSERT INTO order_audit_logs (order_id, user_id, actor_name, actor_role, action, from_status, to_status, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          auditEntry.userId,
          auditEntry.actorName,
          auditEntry.actorRole,
          auditEntry.action,
          auditEntry.fromStatus,
          auditEntry.toStatus,
          auditEntry.notes,
          updatedAt,
        );
      }

      return this.getOrderById(id);
    },
    nextInvoiceNumber() {
      db.prepare("UPDATE sequences SET val = val + 1 WHERE name = 'invoice_seq'").run();
      const val = db.prepare("SELECT val FROM sequences WHERE name = 'invoice_seq'").get().val;
      return `INV-1405-${val}`;
    },
    purgeAllOrders() {
      const rows = db
        .prepare('SELECT proforma_pdf_url, final_invoice_pdf_url, customer_signature_url FROM orders')
        .all() as {
        proforma_pdf_url: string;
        final_invoice_pdf_url: string | null;
        customer_signature_url: string | null;
      }[];
      const uploadUrls: string[] = [];
      for (const r of rows) {
        if (r.proforma_pdf_url) uploadUrls.push(r.proforma_pdf_url);
        if (r.final_invoice_pdf_url) uploadUrls.push(r.final_invoice_pdf_url);
        if (r.customer_signature_url) uploadUrls.push(r.customer_signature_url);
      }

      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM order_audit_logs').run();
        const delOrders = db.prepare('DELETE FROM orders').run();
        db.prepare('DELETE FROM sms_logs WHERE order_id IS NOT NULL').run();
        db.prepare('DELETE FROM notifications WHERE order_id IS NOT NULL').run();
        db.prepare("UPDATE sequences SET val = 1000 WHERE name = 'order_seq'").run();
        db.prepare("UPDATE sequences SET val = 1000 WHERE name = 'invoice_seq'").run();
        db.exec('COMMIT');
        return { deletedCount: Number(delOrders.changes || 0), uploadUrls };
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },

    listConversationsForUser(userId) {
      const rows = db
        .prepare(
          `SELECT c.* FROM conversations c
           JOIN conversation_members cm ON cm.conversation_id = c.id
           WHERE cm.user_id = ?
           ORDER BY c.is_official DESC, c.id ASC`,
        )
        .all(userId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return rows.map((r: any) => mapConversation(r, userId));
    },
    listAllConversationsAdmin() {
      const rows = db.prepare('SELECT * FROM conversations ORDER BY is_official DESC, id ASC').all();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return rows.map((r: any) => mapConversation(r));
    },
    getConversationById(convId, forUserId) {
      const r = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
      return r ? mapConversation(r, forUserId) : null;
    },
    findOrCreateDm(userIdA, userIdB) {
      const existing = db
        .prepare(
          `SELECT c.* FROM conversations c
           WHERE c.type = 'DM'
             AND EXISTS (SELECT 1 FROM conversation_members m1 WHERE m1.conversation_id = c.id AND m1.user_id = ?)
             AND EXISTS (SELECT 1 FROM conversation_members m2 WHERE m2.conversation_id = c.id AND m2.user_id = ?)
             AND (SELECT COUNT(*) FROM conversation_members m3 WHERE m3.conversation_id = c.id) = 2
           LIMIT 1`,
        )
        .get(userIdA, userIdB);
      if (existing) {
        return mapConversation(existing, userIdA);
      }
      const createdAt = nowIso();
      const info = db
        .prepare(
          "INSERT INTO conversations (type, title, is_official, created_by_id, created_at) VALUES ('DM', 'گفتگوی خصوصی', 0, ?, ?)",
        )
        .run(userIdA, createdAt);
      const convId = Number(info.lastInsertRowid);
      const insertMember = db.prepare(
        'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, is_channel_admin, last_read_message_id) VALUES (?, ?, 0, 0)',
      );
      insertMember.run(convId, userIdA);
      insertMember.run(convId, userIdB);
      return this.getConversationById(convId, userIdA)!;
    },
    createGroupOrChannel(input) {
      const createdAt = nowIso();
      const info = db
        .prepare(
          'INSERT INTO conversations (type, title, is_official, created_by_id, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(input.type, input.title, input.isOfficial ? 1 : 0, input.createdById, createdAt);
      const convId = Number(info.lastInsertRowid);
      const uniqueMembers = Array.from(new Set([input.createdById, ...input.memberIds]));
      const adminSet = new Set([input.createdById, ...(input.adminIds ?? [])]);
      const insertMember = db.prepare(
        'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, is_channel_admin, last_read_message_id) VALUES (?, ?, ?, 0)',
      );
      for (const uid of uniqueMembers) {
        insertMember.run(convId, uid, adminSet.has(uid) ? 1 : 0);
      }
      return this.getConversationById(convId, input.createdById)!;
    },
    updateConversationMembers(convId, memberIds, adminIds) {
      const existing = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
      if (!existing) return null;
      const existingMembers = db
        .prepare('SELECT user_id, is_channel_admin, last_read_message_id FROM conversation_members WHERE conversation_id = ?')
        .all(convId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const readMap = new Map<number, number>(existingMembers.map((m: any) => [m.user_id, m.last_read_message_id]));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const oldAdminSet = new Set(existingMembers.filter((m: any) => m.is_channel_admin).map((m: any) => m.user_id));
      const nextAdminSet = adminIds ? new Set(adminIds) : oldAdminSet;

      db.prepare('DELETE FROM conversation_members WHERE conversation_id = ?').run(convId);
      const insertMember = db.prepare(
        'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, is_channel_admin, last_read_message_id) VALUES (?, ?, ?, ?)',
      );
      for (const uid of Array.from(new Set(memberIds))) {
        insertMember.run(convId, uid, nextAdminSet.has(uid) ? 1 : 0, readMap.get(uid) ?? 0);
      }
      return this.getConversationById(convId);
    },
    addUserToOfficialChannels(userId) {
      const channels = db
        .prepare("SELECT id FROM conversations WHERE type = 'CHANNEL' AND is_official = 1")
        .all();
      const insertMember = db.prepare(
        'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, is_channel_admin, last_read_message_id) VALUES (?, ?, 0, 0)',
      );
      const joinedIds: number[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const ch of channels as any[]) {
        insertMember.run(ch.id, userId);
        joinedIds.push(ch.id);
      }
      return joinedIds;
    },
    deleteConversation(convId) {
      db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(convId);
      db.prepare('DELETE FROM conversation_members WHERE conversation_id = ?').run(convId);
      const res = db.prepare('DELETE FROM conversations WHERE id = ?').run(convId);
      return res.changes > 0;
    },
    listMessages(convId) {
      return db
        .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC')
        .all(convId)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((r: any) => mapMessage(r));
    },
    getMessageById(msgId) {
      const r = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
      return r ? mapMessage(r) : null;
    },
    createMessage(input) {
      const createdAt = nowIso();
      const info = db
        .prepare(
          `INSERT INTO messages (conversation_id, sender_id, body, attachment_url, attachment_name, attachment_type, reply_to_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.conversationId,
          input.senderId,
          input.body,
          input.attachmentUrl ?? null,
          input.attachmentName ?? null,
          input.attachmentType ?? null,
          input.replyToId ?? null,
          createdAt,
        );
      const msgId = Number(info.lastInsertRowid);
      // Sender automatically reads up to their own message
      db.prepare(
        'UPDATE conversation_members SET last_read_message_id = MAX(last_read_message_id, ?) WHERE conversation_id = ? AND user_id = ?',
      ).run(msgId, input.conversationId, input.senderId);
      return this.getMessageById(msgId)!;
    },
    deleteMessage(msgId) {
      const row = db.prepare('SELECT conversation_id FROM messages WHERE id = ?').get(msgId);
      if (!row) return { deleted: false, conversationId: null };
      db.prepare('DELETE FROM messages WHERE id = ?').run(msgId);
      return { deleted: true, conversationId: row.conversation_id };
    },
    markConversationRead(convId, userId) {
      const last = db
        .prepare('SELECT MAX(id) as maxId FROM messages WHERE conversation_id = ?')
        .get(convId);
      const maxId = last?.maxId ?? 0;
      db.prepare(
        'UPDATE conversation_members SET last_read_message_id = MAX(last_read_message_id, ?) WHERE conversation_id = ? AND user_id = ?',
      ).run(maxId, convId, userId);
    },

    createNotification(entry) {
      const createdAt = nowIso();
      const info = db
        .prepare(
          `INSERT INTO notifications (user_id, order_id, stage_key, title, body, is_read, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)`,
        )
        .run(entry.userId, entry.orderId, entry.stageKey, entry.title, entry.body, createdAt);
      return {
        id: Number(info.lastInsertRowid),
        userId: entry.userId,
        orderId: entry.orderId,
        stageKey: entry.stageKey,
        title: entry.title,
        body: entry.body,
        isRead: false,
        createdAt,
      };
    },
    listNotificationsForUser(userId, limit = 60) {
      const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
      const rows = db
        .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?')
        .all(userId, safeLimit);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return rows.map((r: any) => ({
        id: r.id,
        userId: r.user_id,
        orderId: r.order_id ?? null,
        stageKey: r.stage_key,
        title: r.title,
        body: r.body,
        isRead: Boolean(r.is_read),
        createdAt: r.created_at,
      }));
    },
    markNotificationRead(userId, notificationId) {
      const res = db
        .prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
        .run(notificationId, userId);
      return res.changes > 0;
    },
    markAllNotificationsRead(userId) {
      const res = db
        .prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0')
        .run(userId);
      return res.changes;
    },
    getVapidKeys() {
      const r = db.prepare('SELECT public_key, private_key FROM vapid_keys WHERE id = 1').get();
      if (!r) return null;
      return { publicKey: r.public_key, privateKey: r.private_key };
    },
    saveVapidKeys(publicKey, privateKey) {
      db.prepare(
        `INSERT INTO vapid_keys (id, public_key, private_key, created_at)
         VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET public_key = excluded.public_key, private_key = excluded.private_key`,
      ).run(publicKey, privateKey, nowIso());
      return { publicKey, privateKey };
    },
    upsertPushSubscription(userId, sub, userAgent) {
      db.prepare(
        `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET
           user_id = excluded.user_id,
           p256dh = excluded.p256dh,
           auth = excluded.auth,
           user_agent = excluded.user_agent,
           created_at = excluded.created_at`,
      ).run(userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, userAgent.slice(0, 300), nowIso());
    },
    listPushSubscriptionsForUser(userId) {
      const rows = db
        .prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?')
        .all(userId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return rows.map((r: any) => ({
        endpoint: r.endpoint,
        p256dh: r.p256dh,
        auth: r.auth,
      }));
    },
    deletePushSubscriptionByEndpoint(endpoint, userId) {
      const res =
        userId !== undefined
          ? db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(endpoint, userId)
          : db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
      return res.changes > 0;
    },
  };
}

// ==========================================
// JSON Fallback Store Implementation
// ==========================================
function createJsonStore(jsonPath: string): DatabaseStore {
  function loadState(): JsonDbState {
    if (fs.existsSync(jsonPath)) {
      const raw = fs.readFileSync(jsonPath, 'utf-8');
      const parsed = JSON.parse(raw) as JsonDbState;
      if (!parsed.systemSettings) {
        parsed.systemSettings = { ...DEFAULT_SYSTEM_SETTINGS };
      }
      if (!parsed.domainSslSettings) {
        parsed.domainSslSettings = { ...DEFAULT_DOMAIN_SSL_SETTINGS };
      }
      if (!parsed.sepidarSettings) {
        parsed.sepidarSettings = { ...DEFAULT_SEPIDAR_SETTINGS };
      }
      if (!parsed.backupSettings) {
        parsed.backupSettings = { ...DEFAULT_BACKUP_SETTINGS, scheduleTimes: [...DEFAULT_BACKUP_SETTINGS.scheduleTimes] };
      }
      if (!Array.isArray(parsed.backupHistory)) {
        parsed.backupHistory = [];
      }
      if (typeof parsed.counters.backupId !== 'number') {
        parsed.counters.backupId = parsed.backupHistory.reduce((max, r) => Math.max(max, r.id), 0);
      }
      if (!Array.isArray(parsed.notifications)) {
        parsed.notifications = [];
      }
      if (!Array.isArray(parsed.pushSubscriptions)) {
        parsed.pushSubscriptions = [];
      }
      if (typeof parsed.counters.notificationId !== 'number') {
        parsed.counters.notificationId = parsed.notifications.reduce((max, n) => Math.max(max, n.id), 0);
      }
      if (typeof parsed.counters.pushSubId !== 'number') {
        parsed.counters.pushSubId = parsed.pushSubscriptions.reduce((max, s) => Math.max(max, s.id), 0);
      }
      return parsed;
    }
    return {
      counters: {
        userId: 0,
        orderId: 0,
        auditLogId: 0,
        smsLogId: 0,
        conversationId: 0,
        messageId: 0,
        invoiceSeq: 1000,
        backupId: 0,
        notificationId: 0,
        pushSubId: 0,
      },
      users: [],
      workflowStages: DEFAULT_WORKFLOW_STAGES.map((s) => ({ ...s })),
      systemSettings: { ...DEFAULT_SYSTEM_SETTINGS },
      domainSslSettings: { ...DEFAULT_DOMAIN_SSL_SETTINGS },
      sepidarSettings: { ...DEFAULT_SEPIDAR_SETTINGS },
      backupSettings: { ...DEFAULT_BACKUP_SETTINGS, scheduleTimes: [...DEFAULT_BACKUP_SETTINGS.scheduleTimes] },
      backupHistory: [],
      notifications: [],
      pushSubscriptions: [],
      vapidKeys: null,
      smsSettings: {
        isActive: true,
        provider: 'TEST',
        apiKey: '',
        username: '',
        senderLine: '10004346',
        patternCode: '',
        patternVars: '',
      },
      smsLogs: [],
      orders: [],
      orderAuditLogs: [],
      conversations: [],
      messages: [],
    };
  }

  let state: JsonDbState = loadState();

  function persist(): void {
    const tmpPath = `${jsonPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, jsonPath);
  }

  if (!fs.existsSync(jsonPath)) {
    persist();
  }

  function mapMessage(m: JsonDbState['messages'][number]): Message {
    const sender = state.users.find((u) => u.id === m.senderId);
    let replyToSenderName: string | null = null;
    let replyToBody: string | null = null;
    if (m.replyToId) {
      const parent = state.messages.find((pm) => pm.id === m.replyToId);
      if (parent) {
        const parentSender = state.users.find((u) => u.id === parent.senderId);
        replyToSenderName = parentSender?.fullName ?? 'کاربر';
        replyToBody = parent.body;
      }
    }
    return {
      ...m,
      senderName: sender?.fullName ?? 'کاربر حذف‌شده',
      senderDepartment: sender?.department ?? '',
      replyToSenderName,
      replyToBody,
    };
  }

  function mapConversation(c: JsonDbState['conversations'][number], forUserId?: number): Conversation {
    const members: ConversationMember[] = c.members
      .map((m) => {
        const u = state.users.find((user) => user.id === m.userId);
        if (!u) return null;
        return {
          userId: u.id,
          fullName: u.fullName,
          username: u.username,
          department: u.department,
          isChannelAdmin: m.isChannelAdmin,
        };
      })
      .filter((x): x is ConversationMember => x !== null);

    const convMsgs = state.messages.filter((m) => m.conversationId === c.id);
    const lastMsg = convMsgs.length > 0 ? mapMessage(convMsgs[convMsgs.length - 1]) : null;
    let unreadCount = 0;
    if (forUserId !== undefined) {
      const lastReadId = c.reads[forUserId] ?? 0;
      unreadCount = convMsgs.filter((m) => m.id > lastReadId && m.senderId !== forUserId).length;
    }

    let computedTitle = c.title;
    if (c.type === 'DM' && forUserId !== undefined) {
      const other = members.find((m) => m.userId !== forUserId);
      if (other) computedTitle = other.fullName;
    }

    return {
      id: c.id,
      type: c.type,
      title: computedTitle,
      isOfficial: c.isOfficial,
      createdById: c.createdById,
      createdAt: c.createdAt,
      members,
      lastMessage: lastMsg,
      unreadCount,
    };
  }

  return {
    engine: 'json',
    getUserById(id) {
      const u = state.users.find((x) => x.id === id);
      return u ? sanitizeUser(u) : null;
    },
    getUserAuthByUsername(username) {
      const target = username.trim().toLowerCase();
      return state.users.find((x) => x.username.toLowerCase() === target) ?? null;
    },
    listUsers() {
      return state.users.map(sanitizeUser);
    },
    listDispatchers() {
      return this.listUsers().filter((u) => u.isActive && u.permissions.warehouseDispatch);
    },
    listUsersByPermission(perm) {
      return this.listUsers().filter((u) => u.isActive && (u.permissions[perm] || u.role === 'ADMIN'));
    },
    createUser(input) {
      state.counters.userId += 1;
      const rec: UserRecord = {
        id: state.counters.userId,
        fullName: input.fullName,
        username: input.username.trim(),
        passwordHash: hashPassword(input.password),
        mobile: input.mobile.trim(),
        role: input.role,
        department: input.department,
        isActive: input.isActive,
        permissions: input.permissions,
        createdAt: nowIso(),
      };
      state.users.push(rec);
      persist();
      return sanitizeUser(rec);
    },
    updateUser(id, input) {
      const idx = state.users.findIndex((u) => u.id === id);
      if (idx === -1) return null;
      const existing = state.users[idx];
      state.users[idx] = {
        ...existing,
        fullName: input.fullName,
        username: input.username.trim(),
        passwordHash: input.password && input.password.trim() ? hashPassword(input.password.trim()) : existing.passwordHash,
        mobile: input.mobile.trim(),
        role: input.role,
        department: input.department,
        isActive: input.isActive,
        permissions: input.permissions,
      };
      persist();
      return sanitizeUser(state.users[idx]);
    },
    deleteUser(id) {
      const before = state.users.length;
      state.users = state.users.filter((u) => u.id !== id);
      if (state.users.length !== before) {
        persist();
        return true;
      }
      return false;
    },

    listWorkflowStages() {
      return [...state.workflowStages].sort((a, b) => a.stepNumber - b.stepNumber);
    },
    getWorkflowStage(stepKey) {
      return state.workflowStages.find((s) => s.stepKey === stepKey) ?? null;
    },
    updateWorkflowStage(stepKey, patch) {
      const stage = state.workflowStages.find((s) => s.stepKey === stepKey);
      if (!stage) return null;
      stage.title = patch.title;
      stage.description = patch.description;
      stage.smsEnabled = patch.smsEnabled;
      stage.smsTemplate = patch.smsTemplate;
      stage.smsPatternCode = (patch.smsPatternCode || '').trim();
      stage.smsPatternVars = (patch.smsPatternVars || '').trim();
      persist();
      return stage;
    },

    getSystemSettings() {
      return { ...(state.systemSettings || DEFAULT_SYSTEM_SETTINGS) };
    },
    updateSystemSettings(settings) {
      state.systemSettings = { ...settings };
      persist();
      return { ...state.systemSettings };
    },

    getDomainSslSettings() {
      return { ...(state.domainSslSettings || DEFAULT_DOMAIN_SSL_SETTINGS) };
    },
    updateDomainSslSettings(settings) {
      state.domainSslSettings = { ...settings };
      persist();
      return { ...state.domainSslSettings };
    },

    getSepidarSettings() {
      return { ...DEFAULT_SEPIDAR_SETTINGS, ...(state.sepidarSettings || {}) };
    },
    updateSepidarSettings(settings) {
      state.sepidarSettings = { ...settings };
      persist();
      return this.getSepidarSettings();
    },

    getBackupSettings() {
      const cfg = state.backupSettings || DEFAULT_BACKUP_SETTINGS;
      return { ...cfg, scheduleTimes: [...cfg.scheduleTimes] };
    },
    updateBackupSettings(settings) {
      state.backupSettings = { ...settings, scheduleTimes: [...settings.scheduleTimes] };
      persist();
      return this.getBackupSettings();
    },
    createBackupRecord(entry) {
      state.counters.backupId = (state.counters.backupId || 0) + 1;
      const rec: BackupRecord = {
        id: state.counters.backupId,
        ...entry,
        createdAt: nowIso(),
      };
      if (!state.backupHistory) state.backupHistory = [];
      state.backupHistory.unshift(rec);
      persist();
      return rec;
    },
    listBackupRecords() {
      return [...(state.backupHistory || [])].slice(0, 200);
    },
    getBackupRecordById(id) {
      return (state.backupHistory || []).find((r) => r.id === id) ?? null;
    },
    markBackupLocalDeleted(id) {
      const rec = (state.backupHistory || []).find((r) => r.id === id);
      if (rec) {
        rec.localDeleted = true;
        persist();
      }
    },
    deleteBackupRecord(id) {
      const list = state.backupHistory || [];
      const before = list.length;
      state.backupHistory = list.filter((r) => r.id !== id);
      if (state.backupHistory.length !== before) {
        persist();
        return true;
      }
      return false;
    },
    exportFullSnapshot() {
      return JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    },

    getSmsSettings() {
      return { patternVars: '', ...state.smsSettings };
    },
    updateSmsSettings(settings) {
      state.smsSettings = { ...settings, patternVars: (settings.patternVars || '').trim() };
      persist();
      return { ...state.smsSettings };
    },
    createSmsLog(entry) {
      state.counters.smsLogId += 1;
      const log: SmsLog = {
        id: state.counters.smsLogId,
        ...entry,
        createdAt: nowIso(),
      };
      state.smsLogs.unshift(log);
      persist();
      return log;
    },
    listSmsLogs(search) {
      const q = search?.trim().toLowerCase();
      const filtered = q
        ? state.smsLogs.filter(
            (l) =>
              l.recipientMobile.toLowerCase().includes(q) ||
              l.recipientName.toLowerCase().includes(q) ||
              l.message.toLowerCase().includes(q) ||
              l.stageKey.toLowerCase().includes(q),
          )
        : state.smsLogs;
      return filtered.slice(0, 200);
    },
    listOrderSmsLogs() {
      return state.smsLogs.filter((l) => l.orderId !== null).slice(0, 2000);
    },

    listOrders() {
      return [...state.orders]
        .sort((a, b) => b.id - a.id)
        .map((o) => ({
          ...o,
          auditLogs: state.orderAuditLogs.filter((l) => l.orderId === o.id),
        }));
    },
    getOrderById(id) {
      const o = state.orders.find((x) => x.id === id);
      if (!o) return null;
      return { ...o, auditLogs: state.orderAuditLogs.filter((l) => l.orderId === o.id) };
    },
    getOrderByToken(token) {
      const o = state.orders.find((x) => x.publicToken === token);
      if (!o) return null;
      return { ...o, auditLogs: state.orderAuditLogs.filter((l) => l.orderId === o.id) };
    },
    createOrder(input) {
      state.counters.orderId += 1;
      const id = state.counters.orderId;
      const orderCode = `ORD-1405-${1000 + id}`;
      const createdAt = nowIso();
      const order: Order = {
        id,
        orderCode,
        invoiceNumber: null,
        customerName: input.customerName,
        customerMobile: input.customerMobile,
        description: input.description,
        lineItems: input.lineItems || [],
        totalAmount: input.totalAmount,
        proformaPdfUrl: input.proformaPdfUrl,
        finalInvoicePdfUrl: null,
        status: 'PENDING_SALES_MANAGER_PROFORMA',
        paymentType: null,
        paymentNotes: null,
        salesRepConfirmed: false,
        publicToken: crypto.randomBytes(18).toString('hex'),
        customerSignatureUrl: null,
        customerSignedAt: null,
        customerSignedIp: null,
        fulfillmentType: null,
        fulfillmentNotes: null,
        createdById: input.createdById,
        createdByName: input.createdByName,
        createdAt,
        updatedAt: createdAt,
      };
      state.orders.push(order);
      state.counters.auditLogId += 1;
      state.orderAuditLogs.push({
        id: state.counters.auditLogId,
        orderId: id,
        userId: input.createdById,
        actorName: input.createdByName,
        actorRole: input.actorRole,
        action: 'ثبت پیش‌فاکتور جدید',
        fromStatus: null,
        toStatus: 'PENDING_SALES_MANAGER_PROFORMA',
        notes: 'پیش‌فاکتور ثبت و جهت بررسی به مدیر فروش ارسال شد.',
        createdAt,
      });
      persist();
      return this.getOrderById(id)!;
    },
    updateOrder(id, patch, auditEntry) {
      const idx = state.orders.findIndex((o) => o.id === id);
      if (idx === -1) return null;
      const updatedAt = nowIso();
      state.orders[idx] = {
        ...state.orders[idx],
        ...patch,
        updatedAt,
      };
      if (auditEntry) {
        state.counters.auditLogId += 1;
        state.orderAuditLogs.push({
          id: state.counters.auditLogId,
          orderId: id,
          ...auditEntry,
          createdAt: updatedAt,
        });
      }
      persist();
      return this.getOrderById(id);
    },
    nextInvoiceNumber() {
      state.counters.invoiceSeq += 1;
      persist();
      return `INV-1405-${state.counters.invoiceSeq}`;
    },
    purgeAllOrders() {
      const uploadUrls: string[] = [];
      for (const o of state.orders) {
        if (o.proformaPdfUrl) uploadUrls.push(o.proformaPdfUrl);
        if (o.finalInvoicePdfUrl) uploadUrls.push(o.finalInvoicePdfUrl);
        if (o.customerSignatureUrl) uploadUrls.push(o.customerSignatureUrl);
      }
      const deletedCount = state.orders.length;
      state.orders = [];
      state.orderAuditLogs = [];
      state.smsLogs = state.smsLogs.filter((l) => l.orderId == null);
      state.notifications = (state.notifications ?? []).filter((n) => n.orderId == null);
      state.counters.orderId = 0;
      state.counters.auditLogId = 0;
      state.counters.invoiceSeq = 1000;
      persist();
      return { deletedCount, uploadUrls };
    },

    listConversationsForUser(userId) {
      return state.conversations
        .filter((c) => c.members.some((m) => m.userId === userId))
        .sort((a, b) => Number(b.isOfficial) - Number(a.isOfficial) || a.id - b.id)
        .map((c) => mapConversation(c, userId));
    },
    listAllConversationsAdmin() {
      return [...state.conversations]
        .sort((a, b) => Number(b.isOfficial) - Number(a.isOfficial) || a.id - b.id)
        .map((c) => mapConversation(c));
    },
    getConversationById(convId, forUserId) {
      const c = state.conversations.find((x) => x.id === convId);
      return c ? mapConversation(c, forUserId) : null;
    },
    findOrCreateDm(userIdA, userIdB) {
      const existing = state.conversations.find(
        (c) =>
          c.type === 'DM' &&
          c.members.length === 2 &&
          c.members.some((m) => m.userId === userIdA) &&
          c.members.some((m) => m.userId === userIdB),
      );
      if (existing) return mapConversation(existing, userIdA);
      state.counters.conversationId += 1;
      const conv = {
        id: state.counters.conversationId,
        type: 'DM' as const,
        title: 'گفتگوی خصوصی',
        isOfficial: false,
        createdById: userIdA,
        createdAt: nowIso(),
        members: [
          { userId: userIdA, isChannelAdmin: false },
          { userId: userIdB, isChannelAdmin: false },
        ],
        reads: {},
      };
      state.conversations.push(conv);
      persist();
      return mapConversation(conv, userIdA);
    },
    createGroupOrChannel(input) {
      state.counters.conversationId += 1;
      const uniqueMembers = Array.from(new Set([input.createdById, ...input.memberIds]));
      const adminSet = new Set([input.createdById, ...(input.adminIds ?? [])]);
      const conv = {
        id: state.counters.conversationId,
        type: input.type,
        title: input.title,
        isOfficial: input.isOfficial,
        createdById: input.createdById,
        createdAt: nowIso(),
        members: uniqueMembers.map((uid) => ({ userId: uid, isChannelAdmin: adminSet.has(uid) })),
        reads: {},
      };
      state.conversations.push(conv);
      persist();
      return mapConversation(conv, input.createdById);
    },
    updateConversationMembers(convId, memberIds, adminIds) {
      const conv = state.conversations.find((c) => c.id === convId);
      if (!conv) return null;
      const oldAdminSet = new Set(conv.members.filter((m) => m.isChannelAdmin).map((m) => m.userId));
      const nextAdminSet = adminIds ? new Set(adminIds) : oldAdminSet;
      conv.members = Array.from(new Set(memberIds)).map((uid) => ({
        userId: uid,
        isChannelAdmin: nextAdminSet.has(uid),
      }));
      persist();
      return mapConversation(conv);
    },
    addUserToOfficialChannels(userId) {
      const joinedIds: number[] = [];
      for (const conv of state.conversations) {
        if (conv.type === 'CHANNEL' && conv.isOfficial) {
          if (!conv.members.some((m) => m.userId === userId)) {
            conv.members.push({ userId, isChannelAdmin: false });
          }
          joinedIds.push(conv.id);
        }
      }
      if (joinedIds.length > 0) persist();
      return joinedIds;
    },
    deleteConversation(convId) {
      const before = state.conversations.length;
      state.conversations = state.conversations.filter((c) => c.id !== convId);
      state.messages = state.messages.filter((m) => m.conversationId !== convId);
      if (state.conversations.length !== before) {
        persist();
        return true;
      }
      return false;
    },
    listMessages(convId) {
      return state.messages.filter((m) => m.conversationId === convId).map(mapMessage);
    },
    getMessageById(msgId) {
      const m = state.messages.find((x) => x.id === msgId);
      return m ? mapMessage(m) : null;
    },
    createMessage(input) {
      state.counters.messageId += 1;
      const msg = {
        id: state.counters.messageId,
        conversationId: input.conversationId,
        senderId: input.senderId,
        body: input.body,
        attachmentUrl: input.attachmentUrl ?? null,
        attachmentName: input.attachmentName ?? null,
        attachmentType: input.attachmentType ?? null,
        replyToId: input.replyToId ?? null,
        createdAt: nowIso(),
      };
      state.messages.push(msg);
      const conv = state.conversations.find((c) => c.id === input.conversationId);
      if (conv) {
        conv.reads[input.senderId] = Math.max(conv.reads[input.senderId] ?? 0, msg.id);
      }
      persist();
      return mapMessage(msg);
    },
    deleteMessage(msgId) {
      const msg = state.messages.find((m) => m.id === msgId);
      if (!msg) return { deleted: false, conversationId: null };
      state.messages = state.messages.filter((m) => m.id !== msgId);
      persist();
      return { deleted: true, conversationId: msg.conversationId };
    },
    markConversationRead(convId, userId) {
      const conv = state.conversations.find((c) => c.id === convId);
      if (!conv) return;
      const maxId = state.messages
        .filter((m) => m.conversationId === convId)
        .reduce((max, m) => Math.max(max, m.id), 0);
      conv.reads[userId] = Math.max(conv.reads[userId] ?? 0, maxId);
      persist();
    },

    createNotification(entry) {
      state.counters.notificationId = (state.counters.notificationId || 0) + 1;
      const item: AppNotification = {
        id: state.counters.notificationId,
        userId: entry.userId,
        orderId: entry.orderId,
        stageKey: entry.stageKey,
        title: entry.title,
        body: entry.body,
        isRead: false,
        createdAt: nowIso(),
      };
      if (!state.notifications) state.notifications = [];
      state.notifications.unshift(item);
      persist();
      return item;
    },
    listNotificationsForUser(userId, limit = 60) {
      return (state.notifications || [])
        .filter((n) => n.userId === userId)
        .slice(0, Math.max(1, Math.min(200, Math.floor(limit))));
    },
    markNotificationRead(userId, notificationId) {
      const target = (state.notifications || []).find(
        (n) => n.id === notificationId && n.userId === userId,
      );
      if (!target) return false;
      target.isRead = true;
      persist();
      return true;
    },
    markAllNotificationsRead(userId) {
      let count = 0;
      for (const n of state.notifications || []) {
        if (n.userId === userId && !n.isRead) {
          n.isRead = true;
          count += 1;
        }
      }
      if (count > 0) persist();
      return count;
    },
    getVapidKeys() {
      return state.vapidKeys ? { ...state.vapidKeys } : null;
    },
    saveVapidKeys(publicKey, privateKey) {
      state.vapidKeys = { publicKey, privateKey };
      persist();
      return { publicKey, privateKey };
    },
    upsertPushSubscription(userId, sub, userAgent) {
      if (!state.pushSubscriptions) state.pushSubscriptions = [];
      const existing = state.pushSubscriptions.find((s) => s.endpoint === sub.endpoint);
      if (existing) {
        existing.userId = userId;
        existing.p256dh = sub.keys.p256dh;
        existing.auth = sub.keys.auth;
        existing.userAgent = userAgent.slice(0, 300);
        existing.createdAt = nowIso();
      } else {
        state.counters.pushSubId = (state.counters.pushSubId || 0) + 1;
        state.pushSubscriptions.push({
          id: state.counters.pushSubId,
          userId,
          endpoint: sub.endpoint,
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
          userAgent: userAgent.slice(0, 300),
          createdAt: nowIso(),
        });
      }
      persist();
    },
    listPushSubscriptionsForUser(userId) {
      return (state.pushSubscriptions || [])
        .filter((s) => s.userId === userId)
        .map((s) => ({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }));
    },
    deletePushSubscriptionByEndpoint(endpoint, userId) {
      const list = state.pushSubscriptions || [];
      const before = list.length;
      state.pushSubscriptions = list.filter(
        (s) => !(s.endpoint === endpoint && (userId === undefined || s.userId === userId)),
      );
      if (state.pushSubscriptions.length !== before) {
        persist();
        return true;
      }
      return false;
    },
  };
}
