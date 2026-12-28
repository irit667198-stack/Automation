import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { Server as SocketIOServer } from 'socket.io';
import {
  canPerformStep,
  formatToman,
  getDefaultPermissionsForRole,
  getNextStatus,
  ROLE_LABELS_FA,
  VALID_USER_ROLES,
  type FulfillmentType,
  type OrderLineItem,
  type PaymentType,
  type SmsProvider,
  type UserPermissions,
  type UserRole,
} from './src/shared/workflow.ts';
import {
  buildInvoiceReportRows,
  computeInvoiceReportSummary,
} from './src/shared/invoiceArchive.ts';
import {
  isValidDomainName,
  isValidEmail,
  normalizeDomainInput,
  resolvePublicCustomerBaseUrl,
} from './src/shared/domainSsl.ts';
import {
  evaluateScheduledBackupSlot,
  normalizeCloudPrefix,
  normalizeScheduleTimes,
  toPublicBackupSettings,
  validateCloudUrl,
  type BackupCloudProvider,
} from './src/shared/backup.ts';
import {
  createAuthMiddleware,
  requireAdmin,
  requireBackupAccess,
  requireInvoiceReportAccess,
  requireSepidarAccess,
  signToken,
  verifyPassword,
  verifyToken,
  type AuthenticatedRequest,
} from './src/server/auth.ts';
import { initializeDatabase } from './src/server/db.ts';
import {
  checkDomainDnsAndTls,
  provisionDomainSslOnServer,
} from './src/server/domainSslService.ts';
import {
  resolveSafeBackupPath,
  runSystemBackup,
  testCloudBackupUpload,
} from './src/server/backupService.ts';
import {
  countUnreadNotifications,
  validatePushSubscriptionPayload,
} from './src/shared/notifications.ts';
import {
  getPublicVapidKey,
  notifyUsers,
  sendTestNotificationToUser,
} from './src/server/notifications.ts';
import {
  formatSepidarOrderItemsSummary,
  normalizeSepidarBaseUrl,
  parseAmountInput,
  parseSepidarSerial,
  toPublicSepidarSettings,
  toTomanFromSepidarAmount,
  type SepidarAmountUnit,
} from './src/shared/sepidar.ts';
import {
  clearSepidarCache,
  getSepidarCustomers,
  getSepidarInvoices,
  getSepidarItems,
  getSepidarQuotations,
  getSepidarStocks,
  registerSepidarDevice,
  testSepidarConnection,
} from './src/server/sepidarService.ts';
import { stampFinalInvoicePdf } from './src/server/pdf.ts';
import { sendSingleSms, triggerWorkflowSmsAsync } from './src/server/sms.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const BACKUPS_DIR = path.resolve(process.cwd(), 'backups');
const DIST_DIR = path.resolve(process.cwd(), 'dist');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

function extractRequestProtoAndHost(req: express.Request): { proto: string; host: string } {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = String(Array.isArray(protoHeader) ? protoHeader[0] : protoHeader || req.protocol || 'http');
  const hostHeader = req.headers['x-forwarded-host'];
  const host = String(Array.isArray(hostHeader) ? hostHeader[0] : hostHeader || req.get('host') || '');
  return { proto, host };
}

function safeUploadPathFromUrl(urlPath: string): string | null {
  if (!urlPath.startsWith('/uploads/')) return null;
  const rel = urlPath.slice('/uploads/'.length);
  const resolved = path.resolve(UPLOADS_DIR, rel);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
    const safeExt = ext && ext.length <= 10 ? ext : '.bin';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
});

async function startServer(): Promise<void> {
  const store = await initializeDatabase(DATA_DIR, UPLOADS_DIR);
  const app = express();

  function getActiveBaseUrl(req: express.Request): string {
    const domainCfg = store.getDomainSslSettings();
    const { proto, host } = extractRequestProtoAndHost(req);
    return resolvePublicCustomerBaseUrl({
      adminDomain: domainCfg.domain,
      adminUseHttps: domainCfg.useHttps,
      envBaseUrl: process.env.APP_BASE_URL,
      requestProto: proto,
      requestHost: host,
    });
  }
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: false,
    },
  });

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Serve /uploads safely with path confinement
  app.get('/uploads/:filename', (req, res) => {
    const rawName = path.basename(req.params.filename || '');
    const resolved = path.resolve(UPLOADS_DIR, rawName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'فایل مورد نظر یافت نشد.' });
      return;
    }
    res.sendFile(resolved);
  });

  const requireAuth = createAuthMiddleware((id) => store.getUserById(id));

  // Online presence tracking via Socket.io
  const userSocketCount = new Map<number, number>();
  function getOnlineUserIds(): number[] {
    return Array.from(userSocketCount.entries())
      .filter(([, count]) => count > 0)
      .map(([uid]) => uid);
  }

  io.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : typeof socket.handshake.headers.authorization === 'string' &&
            socket.handshake.headers.authorization.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7)
          : '';
    if (!token) {
      next(new Error('UNAUTHORIZED'));
      return;
    }
    const payload = verifyToken(token);
    if (!payload) {
      next(new Error('UNAUTHORIZED'));
      return;
    }
    const user = store.getUserById(payload.userId);
    if (!user || !user.isActive) {
      next(new Error('UNAUTHORIZED'));
      return;
    }
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    if (!user) return;
    socket.join(`user:${user.id}`);

    const convs = store.listConversationsForUser(user.id);
    for (const c of convs) {
      socket.join(`conv:${c.id}`);
    }

    userSocketCount.set(user.id, (userSocketCount.get(user.id) ?? 0) + 1);
    io.emit('presence:update', { onlineUserIds: getOnlineUserIds() });

    socket.on('conversation:join', (convId: number) => {
      const conv = store.getConversationById(Number(convId), user.id);
      if (conv && conv.members.some((m) => m.userId === user.id)) {
        socket.join(`conv:${conv.id}`);
      }
    });

    socket.on('disconnect', () => {
      const nextCount = Math.max(0, (userSocketCount.get(user.id) ?? 1) - 1);
      if (nextCount === 0) {
        userSocketCount.delete(user.id);
      } else {
        userSocketCount.set(user.id, nextCount);
      }
      io.emit('presence:update', { onlineUserIds: getOnlineUserIds() });
    });
  });

  function emitOrderUpdated(orderId: number): void {
    const order = store.getOrderById(orderId);
    if (order) {
      io.emit('order:updated', { order });
    }
  }

  function joinUsersToConversationRoom(convId: number, userIds: number[]): void {
    for (const uid of userIds) {
      io.in(`user:${uid}`).socketsJoin(`conv:${convId}`);
    }
  }

  // ==========================================
  // Auth Routes
  // ==========================================
  app.post('/api/auth/login', (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!username || !password) {
      res.status(400).json({ error: 'نام کاربری و رمز عبور الزامی است.' });
      return;
    }
    const userRec = store.getUserAuthByUsername(username);
    if (!userRec || !verifyPassword(password, userRec.passwordHash)) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
      return;
    }
    if (!userRec.isActive) {
      res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است. با مدیر سیستم تماس بگیرید.' });
      return;
    }
    const publicUser = store.getUserById(userRec.id)!;
    const token = signToken(publicUser);
    res.json({ token, user: publicUser });
  });

  app.post('/api/auth/register', (req, res) => {
    const sys = store.getSystemSettings();
    if (!sys.allowSelfRegistration) {
      res.status(403).json({ error: 'ثبت‌نام عمومی کاربران توسط مدیر سامانه غیرفعال شده است.' });
      return;
    }
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : '';
    const rawDept = typeof req.body?.department === 'string' ? req.body.department.trim() : '';
    const department = rawDept ? rawDept.slice(0, 60) : 'واحد فروش';

    if (fullName.length < 2 || fullName.length > 80) {
      res.status(400).json({ error: 'نام و نام خانوادگی معتبر وارد نمایید (حداقل ۲ کاراکتر).' });
      return;
    }
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      res.status(400).json({ error: 'نام کاربری باید بین ۳ تا ۳۲ کاراکتر و شامل حروف انگلیسی، عدد یا . _ - باشد.' });
      return;
    }
    if (password.length < 6 || password.length > 100) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد.' });
      return;
    }
    if (!/^[0-9+\-\s]{7,20}$/.test(mobile)) {
      res.status(400).json({ error: 'شماره موبایل معتبر وارد نمایید.' });
      return;
    }
    if (store.getUserAuthByUsername(username)) {
      res.status(409).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
      return;
    }

    // Security: never accept role/permissions/isActive from public registration
    const createdUser = store.createUser({
      fullName,
      username,
      password,
      mobile,
      role: 'SALES_REP',
      department,
      isActive: true,
      permissions: getDefaultPermissionsForRole('SALES_REP'),
    });
    store.addUserToOfficialChannels(createdUser.id);
    const token = signToken(createdUser);
    res.status(201).json({ token, user: createdUser });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser!;
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

    if (!currentPassword) {
      res.status(400).json({ error: 'لطفاً رمز عبور فعلی را وارد کنید.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 100) {
      res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' });
      return;
    }

    const userRec = store.getUserAuthByUsername(authUser.username);
    if (!userRec || !verifyPassword(currentPassword, userRec.passwordHash)) {
      res.status(400).json({ error: 'رمز عبور فعلی اشتباه است.' });
      return;
    }

    store.updateUser(authUser.id, {
      fullName: authUser.fullName,
      username: authUser.username,
      password: newPassword,
      mobile: authUser.mobile,
      role: authUser.role,
      department: authUser.department,
      isActive: authUser.isActive,
      permissions: authUser.permissions,
    });

    res.json({ ok: true, message: 'رمز عبور با موفقیت تغییر یافت.' });
  });

  app.get('/api/public/settings', (req, res) => {
    res.json({
      settings: store.getSystemSettings(),
      publicBaseUrl: getActiveBaseUrl(req),
    });
  });

  // ==========================================
  // Public Customer Verification Routes (No Login)
  // ==========================================
  app.get('/api/public/invoice/:token', (req, res) => {
    const token = String(req.params.token || '').trim();
    const order = store.getOrderByToken(token);
    if (!order) {
      res.status(404).json({ error: 'فاکتور مورد نظر یافت نشد یا لینک نامعتبر است.' });
      return;
    }
    res.json({
      invoice: {
        orderCode: order.orderCode,
        invoiceNumber: order.invoiceNumber,
        customerName: order.customerName,
        customerMobile: order.customerMobile,
        description: order.description,
        lineItems: order.lineItems || [],
        totalAmount: order.totalAmount,
        paymentType: order.paymentType,
        paymentNotes: order.paymentNotes,
        pdfUrl: order.finalInvoicePdfUrl || order.proformaPdfUrl,
        status: order.status,
        customerSignatureUrl: order.customerSignatureUrl,
        customerSignedAt: order.customerSignedAt,
        createdByName: order.createdByName,
      },
      systemSettings: store.getSystemSettings(),
    });
  });

  app.post('/api/public/invoice/:token/sign', (req, res) => {
    const token = String(req.params.token || '').trim();
    const order = store.getOrderByToken(token);
    if (!order) {
      res.status(404).json({ error: 'فاکتور مورد نظر یافت نشد.' });
      return;
    }
    if (order.status !== 'READY_FOR_CUSTOMER') {
      res.status(400).json({ error: 'این فاکتور قبلاً تایید شده یا در وضعیت امضا قرار ندارد.' });
      return;
    }
    const confirmed = Boolean(req.body?.confirmed);
    const signatureDataUrl = typeof req.body?.signatureDataUrl === 'string' ? req.body.signatureDataUrl : '';
    if (!confirmed) {
      res.status(400).json({ error: 'لطفاً تیک «تایید نهایی فاکتور» را فعال نمایید.' });
      return;
    }
    const pngPrefix = 'data:image/png;base64,';
    if (!signatureDataUrl.startsWith(pngPrefix)) {
      res.status(400).json({ error: 'فرمت امضای دیجیتال نامعتبر است.' });
      return;
    }
    const base64Body = signatureDataUrl.slice(pngPrefix.length);
    const pngBuffer = Buffer.from(base64Body, 'base64');
    if (pngBuffer.length < 150 || pngBuffer.length > 2 * 1024 * 1024) {
      res.status(400).json({ error: 'لطفاً امضای خود را داخل کادر رسم نمایید.' });
      return;
    }
    // Verify PNG magic signature bytes
    const isPngMagic =
      pngBuffer[0] === 0x89 && pngBuffer[1] === 0x50 && pngBuffer[2] === 0x4e && pngBuffer[3] === 0x47;
    if (!isPngMagic) {
      res.status(400).json({ error: 'تصویر امضا معتبر نیست.' });
      return;
    }

    const sigFilename = `signature-${order.id}-${Date.now()}.png`;
    fs.writeFileSync(path.join(UPLOADS_DIR, sigFilename), pngBuffer);
    const signedAt = new Date().toISOString();
    const forwardedIp = req.headers['x-forwarded-for'];
    const clientIp =
      (Array.isArray(forwardedIp) ? forwardedIp[0] : forwardedIp?.split(',')[0]?.trim()) ||
      req.ip ||
      'unknown';

    const nextStatus = getNextStatus(order.status, 'CUSTOMER_SIGN')!;
    const updated = store.updateOrder(
      order.id,
      {
        status: nextStatus,
        customerSignatureUrl: `/uploads/${sigFilename}`,
        customerSignedAt: signedAt,
        customerSignedIp: clientIp,
      },
      {
        userId: null,
        actorName: order.customerName,
        actorRole: 'مشتری',
        action: 'تایید و امضای دیجیتال مشتری',
        fromStatus: order.status,
        toStatus: nextStatus,
        notes: `امضای دیجیتال مشتری با IP ${clientIp} ثبت شد.`,
      },
    );

    // Notify Admin-designated Warehouse Dispatcher(s) AND Sales Rep
    const dispatchers = store.listDispatchers();
    const salesRep = store.getUserById(order.createdById);
    const recipients = [
      ...dispatchers.map((d) => ({ mobile: d.mobile, name: d.fullName })),
      ...(salesRep ? [{ mobile: salesRep.mobile, name: salesRep.fullName }] : []),
    ];

    triggerWorkflowSmsAsync({
      store,
      orderId: order.id,
      stageKey: 'READY_FOR_CUSTOMER',
      recipients,
      variables: {
        order_id: order.orderCode,
        invoice_no: order.invoiceNumber || order.orderCode,
        customer: order.customerName,
        amount: formatToman(order.totalAmount),
        link: `${getActiveBaseUrl(req)}/verify-invoice/${order.publicToken}`,
        token: order.publicToken,
      },
    });

    notifyUsers({
      store,
      io,
      userIds: [
        ...dispatchers.map((d) => d.id),
        ...(salesRep ? [salesRep.id] : []),
      ],
      orderId: order.id,
      stageKey: 'READY_FOR_CUSTOMER',
      title: `امضای مشتری ثبت شد (${order.invoiceNumber || order.orderCode})`,
      body: `مشتری ${order.customerName} فاکتور به مبلغ ${formatToman(order.totalAmount)} تومان را امضا کرد.`,
    });

    emitOrderUpdated(order.id);
    res.json({ order: updated });
  });

  // ==========================================
  // Workflow Orders Routes (8-Step State Machine)
  // ==========================================
  app.get('/api/orders', requireAuth, (_req, res) => {
    res.json({
      orders: store.listOrders(),
      stages: store.listWorkflowStages(),
    });
  });

  app.get('/api/orders/:id', requireAuth, (req, res) => {
    const order = store.getOrderById(Number(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'سفارش یافت نشد.' });
      return;
    }
    res.json({ order, stages: store.listWorkflowStages() });
  });

  // Step 1: Proforma Creation (Sales Rep)
  app.post('/api/orders', requireAuth, upload.single('proformaPdf'), (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (user.role !== 'ADMIN' && !user.permissions.createProforma) {
      res.status(403).json({ error: 'شما مجوز ثبت پیش‌فاکتور ندارید.' });
      return;
    }
    const customerName = typeof req.body?.customerName === 'string' ? req.body.customerName.trim() : '';
    const customerMobile = typeof req.body?.customerMobile === 'string' ? req.body.customerMobile.trim() : '';
    const rawDescription = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const totalAmount =
      typeof req.body?.totalAmount === 'string'
        ? parseAmountInput(req.body.totalAmount)
        : Number(req.body?.totalAmount);

    let lineItems: OrderLineItem[] = [];
    if (typeof req.body?.lineItems === 'string' && req.body.lineItems.trim()) {
      try {
        const parsed = JSON.parse(req.body.lineItems);
        if (Array.isArray(parsed)) {
          lineItems = parsed
            .slice(0, 200)
            .map((raw): OrderLineItem | null => {
              if (!raw || typeof raw !== 'object') return null;
              const row = raw as Record<string, unknown>;
              const title = typeof row.title === 'string' ? row.title.trim() : '';
              const code = typeof row.code === 'string' ? row.code.trim() : undefined;
              const quantity = Number(row.quantity);
              const unitPrice = Math.max(0, Math.round(Number(row.unitPrice) || 0));
              const sepidarItemId =
                row.sepidarItemId !== undefined && row.sepidarItemId !== null && Number.isFinite(Number(row.sepidarItemId))
                  ? Number(row.sepidarItemId)
                  : null;
              if (!title || !Number.isFinite(quantity) || quantity <= 0) return null;
              return { title, code, quantity, unitPrice, sepidarItemId };
            })
            .filter((it): it is OrderLineItem => it !== null);
        }
      } catch {
        res.status(400).json({ error: 'فرمت لیست اقلام سفارش نامعتبر است.' });
        return;
      }
    }

    const description =
      rawDescription ||
      (lineItems.length > 0
        ? formatSepidarOrderItemsSummary(
            lineItems.map((it) => ({
              itemId: it.sepidarItemId ?? 0,
              code: it.code || '',
              title: it.title,
              quantity: it.quantity,
              unitPriceToman: it.unitPrice,
              sepidarPriceRaw: null,
              inventory: 0,
            })),
          )
        : '');

    if (!customerName || !customerMobile || (!description && lineItems.length === 0) || !Number.isFinite(totalAmount) || totalAmount <= 0) {
      res.status(400).json({ error: 'لطفاً نام مشتری، شماره موبایل، اقلام یا شرح سفارش و مبلغ معتبر را وارد نمایید.' });
      return;
    }

    const order = store.createOrder({
      customerName,
      customerMobile,
      description,
      lineItems,
      totalAmount,
      proformaPdfUrl: req.file ? `/uploads/${req.file.filename}` : '',
      createdById: user.id,
      createdByName: user.fullName,
      actorRole: ROLE_LABELS_FA[user.role],
    });

    const salesManagers = store.listUsersByPermission('approveProforma');
    triggerWorkflowSmsAsync({
      store,
      orderId: order.id,
      stageKey: 'PROFORMA_CREATED',
      recipients: salesManagers.map((m) => ({ mobile: m.mobile, name: m.fullName })),
      variables: {
        order_id: order.orderCode,
        customer: order.customerName,
        amount: formatToman(order.totalAmount),
      },
    });

    notifyUsers({
      store,
      io,
      userIds: salesManagers.map((m) => m.id),
      orderId: order.id,
      stageKey: 'PROFORMA_CREATED',
      title: `پیش‌فاکتور جدید (${order.orderCode})`,
      body: `${user.fullName} پیش‌فاکتور جدیدی برای ${order.customerName} به مبلغ ${formatToman(order.totalAmount)} تومان ثبت کرد.`,
    });

    emitOrderUpdated(order.id);
    res.status(201).json({ order });
  });

  // Resubmit after Sales Manager rejection
  app.post('/api/orders/:id/resubmit', requireAuth, upload.single('proformaPdf'), (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const order = store.getOrderById(Number(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'سفارش یافت نشد.' });
      return;
    }
    if (!canPerformStep(user, order, 'RESUBMIT_PROFORMA')) {
      res.status(403).json({ error: 'امکان ارسال مجدد در این مرحله برای شما وجود ندارد.' });
      return;
    }
    const nextStatus = getNextStatus(order.status, 'RESUBMIT_PROFORMA')!;
    const description =
      typeof req.body?.description === 'string' && req.body.description.trim()
        ? req.body.description.trim()
        : order.description;
    const totalAmount =
      req.body?.totalAmount && Number.isFinite(Number(req.body.totalAmount)) && Number(req.body.totalAmount) > 0
        ? Number(req.body.totalAmount)
        : order.totalAmount;
    const proformaPdfUrl = req.file ? `/uploads/${req.file.filename}` : order.proformaPdfUrl;
    const notes = typeof req.body?.notes === 'string' && req.body.notes.trim() ? req.body.notes.trim() : 'پیش‌فاکتور اصلاح و مجدداً ارسال شد.';

    const updated = store.updateOrder(
      order.id,
      { status: nextStatus, description, totalAmount, proformaPdfUrl },
      {
        userId: user.id,
        actorName: user.fullName,
        actorRole: ROLE_LABELS_FA[user.role],
        action: 'اصلاح و ارسال مجدد پیش‌فاکتور',
        fromStatus: order.status,
        toStatus: nextStatus,
        notes,
      },
    );

    const salesManagers = store.listUsersByPermission('approveProforma');
    triggerWorkflowSmsAsync({
      store,
      orderId: order.id,
      stageKey: 'PROFORMA_CREATED',
      recipients: salesManagers.map((m) => ({ mobile: m.mobile, name: m.fullName })),
      variables: {
        order_id: order.orderCode,
        customer: order.customerName,
        amount: formatToman(totalAmount),
      },
    });

    notifyUsers({
      store,
      io,
      userIds: salesManagers.map((m) => m.id),
      orderId: order.id,
      stageKey: 'PROFORMA_CREATED',
      title: `ارسال مجدد پیش‌فاکتور (${order.orderCode})`,
      body: `${user.fullName} پیش‌فاکتور ${order.customerName} را اصلاح و مجدداً ارسال کرد.`,
    });

    emitOrderUpdated(order.id);
    res.json({ order: updated });
  });

  // Step 2: Sales Manager Proforma Review
  app.post('/api/orders/:id/manager-proforma', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const order = store.getOrderById(Number(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'سفارش یافت نشد.' });
      return;
    }
    const decision = req.body?.decision === 'REJECT' ? 'REJECT' : 'APPROVE';
    const action = decision === 'APPROVE' ? 'MANAGER_APPROVE_PROFORMA' : 'MANAGER_REJECT_PROFORMA';
    if (!canPerformStep(user, order, action)) {
      res.status(403).json({ error: 'شما مجوز بررسی پیش‌فاکتور در این مرحله را ندارید.' });
      return;
    }
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    if (decision === 'REJECT' && !notes) {
      res.status(400).json({ error: 'هنگام رد پیش‌فاکتور، درج علت رد الزامی است.' });
      return;
    }

    const nextStatus = getNextStatus(order.status, action)!;
    const updated = store.updateOrder(
      order.id,
      { status: nextStatus },
      {
        userId: user.id,
        actorName: user.fullName,
        actorRole: ROLE_LABELS_FA[user.role],
        action: decision === 'APPROVE' ? 'تایید پیش‌فاکتور توسط مدیر فروش' : 'رد پیش‌فاکتور توسط مدیر فروش',
        fromStatus: order.status,
        toStatus: nextStatus,
        notes: notes || (decision === 'APPROVE' ? 'پیش‌فاکتور تایید و به واحد مالی ارسال شد.' : ''),
      },
    );

    if (decision === 'APPROVE') {
      const financeUsers = store.listUsersByPermission('approveFinance');
      triggerWorkflowSmsAsync({
        store,
        orderId: order.id,
        stageKey: 'PENDING_SALES_MANAGER_PROFORMA',
        recipients: financeUsers.map((u) => ({ mobile: u.mobile, name: u.fullName })),
        variables: {
          order_id: order.orderCode,
          customer: order.customerName,
          amount: formatToman(order.totalAmount),
        },
      });
      notifyUsers({
        store,
        io,
        userIds: financeUsers.map((u) => u.id),
        orderId: order.id,
        stageKey: 'PENDING_SALES_MANAGER_PROFORMA',
        title: `پرونده در انتظار تایید مالی (${order.orderCode})`,
        body: `پیش‌فاکتور ${order.customerName} (${formatToman(order.totalAmount)} تومان) توسط ${user.fullName} تایید و به واحد مالی ارسال شد.`,
      });
    } else {
      const salesRep = store.getUserById(order.createdById);
      if (salesRep) {
        triggerWorkflowSmsAsync({
          store,
          orderId: order.id,
          stageKey: 'PROFORMA_CREATED',
          recipients: [{ mobile: salesRep.mobile, name: salesRep.fullName }],
          variables: {
            order_id: order.orderCode,
            customer: order.customerName,
            amount: formatToman(order.totalAmount),
          },
          fallbackMessage: `پیش‌فاکتور سفارش ${order.orderCode} (${order.customerName}) توسط مدیر فروش رد شد. علت: ${notes}`,
        });
        notifyUsers({
          store,
          io,
          userIds: [salesRep.id],
          orderId: order.id,
          stageKey: 'REJECTED_BY_SALES_MANAGER',
          title: `رد پیش‌فاکتور (${order.orderCode})`,
          body: `پیش‌فاکتور ${order.customerName} رد شد. علت: ${notes}`,
        });
      }
    }

    emitOrderUpdated(order.id);
    res.json({ order: updated });
  });

  // Step 3: Finance Review & Payment Type
  app.post('/api/orders/:id/finance', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const order = store.getOrderById(Number(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'سفارش یافت نشد.' });
      return;
    }
    if (!canPerformStep(user, order, 'FINANCE_APPROVE')) {
      res.status(403).json({ error: 'شما مجوز تایید واحد مالی را ندارید.' });
      return;
    }
    const paymentType: PaymentType | null =
      req.body?.paymentType === 'CASH' || req.body?.paymentType === 'CHECK' ? req.body.paymentType : null;
    if (!paymentType) {
      res.status(400).json({ error: 'لطفاً نحوه پرداخت (نقدی یا چک) را مشخص کنید.' });
      return;
    }
    const paymentNotes = typeof req.body?.paymentNotes === 'string' ? req.body.paymentNotes.trim() : '';
    if (paymentType === 'CHECK' && !paymentNotes) {
      res.status(400).json({ error: 'برای پرداخت چکی، ثبت شماره چک و تاریخ سررسید الزامی است.' });
      return;
    }

    const nextStatus = getNextStatus(order.status, 'FINANCE_APPROVE')!;
    const paymentLabel = paymentType === 'CASH' ? 'نقدی' : 'چک';
    const updated = store.updateOrder(
      order.id,
      {
        status: nextStatus,
        paymentType,
        paymentNotes: paymentNotes || `پرداخت ${paymentLabel}`,
      },
      {
        userId: user.id,
        actorName: user.fullName,
        actorRole: ROLE_LABELS_FA[user.role],
        action: `تایید مالی (${paymentLabel})`,
        fromStatus: order.status,
        toStatus: nextStatus,
        notes: paymentNotes ? `نحوه تسویه: ${paymentLabel} — ${paymentNotes}` : `نحوه تسویه: ${paymentLabel}`,
      },
    );

    const salesRep = store.getUserById(order.createdById);
    if (salesRep) {
      triggerWorkflowSmsAsync({
        store,
        orderId: order.id,
        stageKey: 'PENDING_FINANCE',
        recipients: [{ mobile: salesRep.mobile, name: salesRep.fullName }],
        variables: {
          order_id: order.orderCode,
          customer: order.customerName,
          amount: formatToman(order.totalAmount),
        },
      });
      notifyUsers({
        store,
        io,
        userIds: [salesRep.id],
        orderId: order.id,
        stageKey: 'PENDING_FINANCE',
        title: `تایید واحد مالی (${order.orderCode})`,
        body: `سفارش ${order.customerName} به صورت ${paymentLabel} تایید شد. منتظر تایید نهایی شما و حسابداری است.`,
      });
    }

    emitOrderUpdated(order.id);
    res.json({ order: updated });
  });

  // Step 4: Final Confirmation by Sales Rep & Accounting
  app.post('/api/orders/:id/sales-confirm', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const order = store.getOrderById(Number(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'سفارش یافت نشد.' });
      return;
    }
    if (!canPerformStep(user, order, 'SALES_CONFIRM_ACCOUNTING')) {
      res.status(403).json({ error: 'فقط کارشناس فروش ثبت‌کننده سفارش (یا مدیر سیستم) مجاز به تایید این مرحله است.' });
      return;
    }
    if (!req.body?.confirmed) {
      res.status(400).json({ error: 'تایید هماهنگی نهایی با حسابداری الزامی است.' });
      return;
    }
    const notes = typeof req.body?.notes === 'string' && req.body.notes.trim()
      ? req.body.notes.trim()
      : 'هماهنگی نهایی با حسابداری انجام و تایید شد.';

    const nextStatus = getNextStatus(order.status, 'SALES_CONFIRM_ACCOUNTING')!;
    const updated = store.updateOrder(
      order.id,
      {
        status: nextStatus,
        salesRepConfirmed: true,
      },
      {
        userId: user.id,
        actorName: user.fullName,
        actorRole: ROLE_LABELS_FA[user.role],
        action: 'تایید نهایی کارشناس فروش و حسابداری',
        fromStatus: order.status,
        toStatus: nextStatus,
        notes,
      },
    );

    const managers = store.listUsersByPermission('finalSalesApproval');
    triggerWorkflowSmsAsync({
      store,
      orderId: order.id,
      stageKey: 'RETURNED_TO_SALES_REP',
      recipients: managers.map((m) => ({ mobile: m.mobile, name: m.fullName })),
      variables: {
        order_id: order.orderCode,
        customer: order.customerName,
        amount: formatToman(order.totalAmount),
      },
    });

    notifyUsers({
      store,
      io,
      userIds: managers.map((m) => m.id),
      orderId: order.id,
      stageKey: 'RETURNED_TO_SALES_REP',
      title: `آماده تایید نهایی مدیر فروش (${order.orderCode})`,
      body: `${user.fullName} هماهنگی حسابداری سفارش ${order.customerName} را تایید کرد.`,
    });

    emitOrderUpdated(order.id);
    res.json({ order: updated });
  });

  // Step 5: Final Sales Manager Approval & Invoice Conversion
  app.post(
    '/api/orders/:id/final-approve',
    requireAuth,
    upload.single('finalInvoicePdf'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const order = store.getOrderById(Number(req.params.id));
      if (!order) {
        res.status(404).json({ error: 'سفارش یافت نشد.' });
        return;
      }
      if (!canPerformStep(user, order, 'MANAGER_FINAL_APPROVE')) {
        res.status(403).json({ error: 'شما مجوز تایید نهایی و صدور فاکتور فروش را ندارید.' });
        return;
      }

      const invoiceNumber = order.invoiceNumber || store.nextInvoiceNumber();
      let finalInvoicePdfUrl = order.proformaPdfUrl;

      if (req.file) {
        finalInvoicePdfUrl = `/uploads/${req.file.filename}`;
      } else {
        const sourcePath = safeUploadPathFromUrl(order.proformaPdfUrl);
        const stampedName = `invoice-${invoiceNumber}-${Date.now()}.pdf`;
        const destPath = path.join(UPLOADS_DIR, stampedName);
        if (sourcePath && fs.existsSync(sourcePath)) {
          await stampFinalInvoicePdf(sourcePath, destPath, invoiceNumber, order.orderCode, order.totalAmount);
          finalInvoicePdfUrl = `/uploads/${stampedName}`;
        }
      }

      const nextStatus = getNextStatus(order.status, 'MANAGER_FINAL_APPROVE')!;
      const notes =
        typeof req.body?.notes === 'string' && req.body.notes.trim()
          ? req.body.notes.trim()
          : `فاکتور رسمی با شماره ${invoiceNumber} صادر و لینک مشتری فعال شد.`;

      const updated = store.updateOrder(
        order.id,
        {
          status: nextStatus,
          invoiceNumber,
          finalInvoicePdfUrl,
        },
        {
          userId: user.id,
          actorName: user.fullName,
          actorRole: ROLE_LABELS_FA[user.role],
          action: 'تایید نهایی و تبدیل به فاکتور فروش',
          fromStatus: order.status,
          toStatus: nextStatus,
          notes,
        },
      );

      const publicLink = `${getActiveBaseUrl(req)}/verify-invoice/${order.publicToken}`;
      triggerWorkflowSmsAsync({
        store,
        orderId: order.id,
        stageKey: 'PENDING_FINAL_SALES_MANAGER',
        recipients: [{ mobile: order.customerMobile, name: order.customerName }],
        variables: {
          order_id: order.orderCode,
          invoice_no: invoiceNumber,
          customer: order.customerName,
          amount: formatToman(order.totalAmount),
          link: publicLink,
          token: order.publicToken,
        },
      });

      const archiveWatchers = store.listUsersByPermission('viewInvoiceArchive');
      notifyUsers({
        store,
        io,
        userIds: [order.createdById, ...archiveWatchers.map((u) => u.id)],
        orderId: order.id,
        stageKey: 'PENDING_FINAL_SALES_MANAGER',
        title: `فاکتور رسمی صادر شد (${invoiceNumber})`,
        body: `فاکتور سفارش ${order.customerName} به مبلغ ${formatToman(order.totalAmount)} تومان صادر و لینک امضا برای مشتری فعال شد.`,
      });

      emitOrderUpdated(order.id);
      res.json({ order: updated, publicLink });
    },
  );

  // Step 6 Helper: Resend Customer SMS
  app.post('/api/orders/:id/resend-sms', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const order = store.getOrderById(Number(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'سفارش یافت نشد.' });
      return;
    }
    if (!canPerformStep(user, order, 'RESEND_CUSTOMER_SMS')) {
      res.status(403).json({ error: 'شما مجوز ارسال مجدد پیامک مشتری را ندارید.' });
      return;
    }

    const publicLink = `${getActiveBaseUrl(req)}/verify-invoice/${order.publicToken}`;
    triggerWorkflowSmsAsync({
      store,
      orderId: order.id,
      stageKey: 'PENDING_FINAL_SALES_MANAGER',
      recipients: [{ mobile: order.customerMobile, name: order.customerName }],
      variables: {
        order_id: order.orderCode,
        invoice_no: order.invoiceNumber || order.orderCode,
        customer: order.customerName,
        amount: formatToman(order.totalAmount),
        link: publicLink,
        token: order.publicToken,
      },
    });

    res.json({ ok: true, publicLink, message: 'پیامک لینک تایید فاکتور در صف ارسال قرار گرفت.' });
  });

  // Step 7: Dispatch to Warehouse (only Admin-designated Dispatcher)
  app.post('/api/orders/:id/dispatch-warehouse', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const order = store.getOrderById(Number(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'سفارش یافت نشد.' });
      return;
    }
    if (!canPerformStep(user, order, 'DISPATCH_TO_WAREHOUSE')) {
      res.status(403).json({ error: 'فقط کاربر مجاز ارسال به انبار امکان اجرای این مرحله را دارد.' });
      return;
    }

    const nextStatus = getNextStatus(order.status, 'DISPATCH_TO_WAREHOUSE')!;
    const notes =
      typeof req.body?.notes === 'string' && req.body.notes.trim()
        ? req.body.notes.trim()
        : 'پرونده پس از بررسی امضای مشتری به واحد انبار ارسال شد.';

    const updated = store.updateOrder(
      order.id,
      { status: nextStatus },
      {
        userId: user.id,
        actorName: user.fullName,
        actorRole: ROLE_LABELS_FA[user.role],
        action: 'ارسال به انبار توسط کاربر مجاز',
        fromStatus: order.status,
        toStatus: nextStatus,
        notes,
      },
    );

    const warehouseUsers = store.listUsersByPermission('warehouseFulfillment');
    triggerWorkflowSmsAsync({
      store,
      orderId: order.id,
      stageKey: 'CUSTOMER_APPROVED',
      recipients: warehouseUsers.map((w) => ({ mobile: w.mobile, name: w.fullName })),
      variables: {
        order_id: order.orderCode,
        invoice_no: order.invoiceNumber || order.orderCode,
        customer: order.customerName,
        amount: formatToman(order.totalAmount),
      },
    });

    notifyUsers({
      store,
      io,
      userIds: warehouseUsers.map((w) => w.id),
      orderId: order.id,
      stageKey: 'CUSTOMER_APPROVED',
      title: `سفارش جدید برای انبار (${order.invoiceNumber || order.orderCode})`,
      body: `پرونده ${order.customerName} توسط ${user.fullName} جهت آماده‌سازی و ارسال به انبار ارجاع شد.`,
    });

    emitOrderUpdated(order.id);
    res.json({ order: updated });
  });

  // Step 8: Warehouse Fulfillment
  app.post('/api/orders/:id/warehouse-fulfill', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const order = store.getOrderById(Number(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'سفارش یافت نشد.' });
      return;
    }
    if (!canPerformStep(user, order, 'WAREHOUSE_FULFILL')) {
      res.status(403).json({ error: 'شما مجوز ثبت اقدام انبار را ندارید.' });
      return;
    }

    const fulfillmentType: FulfillmentType | null =
      req.body?.fulfillmentType === 'SHIPPING' || req.body?.fulfillmentType === 'IN_PERSON'
        ? req.body.fulfillmentType
        : null;
    if (!fulfillmentType) {
      res.status(400).json({ error: 'لطفاً نوع تحویل (ارسال بار یا تحویل حضوری) را انتخاب کنید.' });
      return;
    }
    const fulfillmentNotes = typeof req.body?.fulfillmentNotes === 'string' ? req.body.fulfillmentNotes.trim() : '';
    if (fulfillmentType === 'SHIPPING' && !fulfillmentNotes) {
      res.status(400).json({ error: 'برای ارسال بار، ثبت مشخصات راننده، بارنامه یا کد رهگیری الزامی است.' });
      return;
    }

    const nextStatus = getNextStatus(order.status, 'WAREHOUSE_FULFILL')!;
    const typeLabel = fulfillmentType === 'SHIPPING' ? 'ارسال بار' : 'تحویل حضوری';
    const updated = store.updateOrder(
      order.id,
      {
        status: nextStatus,
        fulfillmentType,
        fulfillmentNotes: fulfillmentNotes || typeLabel,
      },
      {
        userId: user.id,
        actorName: user.fullName,
        actorRole: ROLE_LABELS_FA[user.role],
        action: `تکمیل انبار (${typeLabel})`,
        fromStatus: order.status,
        toStatus: nextStatus,
        notes: fulfillmentNotes ? `${typeLabel} — ${fulfillmentNotes}` : typeLabel,
      },
    );

    const salesRep = store.getUserById(order.createdById);
    const recipients = [
      { mobile: order.customerMobile, name: order.customerName },
      ...(salesRep ? [{ mobile: salesRep.mobile, name: salesRep.fullName }] : []),
    ];
    triggerWorkflowSmsAsync({
      store,
      orderId: order.id,
      stageKey: 'PENDING_WAREHOUSE',
      recipients,
      variables: {
        order_id: order.orderCode,
        invoice_no: order.invoiceNumber || order.orderCode,
        customer: order.customerName,
        amount: formatToman(order.totalAmount),
      },
    });

    if (salesRep) {
      notifyUsers({
        store,
        io,
        userIds: [salesRep.id],
        orderId: order.id,
        stageKey: 'PENDING_WAREHOUSE',
        title: `تکمیل سفارش در انبار (${order.invoiceNumber || order.orderCode})`,
        body: `سفارش ${order.customerName} به صورت ${typeLabel} تکمیل و پرونده بسته شد.`,
      });
    }

    emitOrderUpdated(order.id);
    res.json({ order: updated });
  });

  // ==========================================
  // Admin CMS Panel Routes
  // ==========================================
  function sanitizePermissionsPatch(
    base: UserPermissions,
    raw: unknown,
  ): UserPermissions {
    const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    return {
      createProforma: typeof src.createProforma === 'boolean' ? src.createProforma : base.createProforma,
      approveProforma: typeof src.approveProforma === 'boolean' ? src.approveProforma : base.approveProforma,
      approveFinance: typeof src.approveFinance === 'boolean' ? src.approveFinance : base.approveFinance,
      finalSalesApproval: typeof src.finalSalesApproval === 'boolean' ? src.finalSalesApproval : base.finalSalesApproval,
      sendCustomerLink: typeof src.sendCustomerLink === 'boolean' ? src.sendCustomerLink : base.sendCustomerLink,
      warehouseDispatch: typeof src.warehouseDispatch === 'boolean' ? src.warehouseDispatch : base.warehouseDispatch,
      warehouseFulfillment:
        typeof src.warehouseFulfillment === 'boolean' ? src.warehouseFulfillment : base.warehouseFulfillment,
      createOfficialChannels:
        typeof src.createOfficialChannels === 'boolean' ? src.createOfficialChannels : base.createOfficialChannels,
      viewInvoiceArchive:
        typeof src.viewInvoiceArchive === 'boolean' ? src.viewInvoiceArchive : base.viewInvoiceArchive,
      manageBackups:
        typeof src.manageBackups === 'boolean' ? src.manageBackups : base.manageBackups,
      viewSepidar:
        typeof src.viewSepidar === 'boolean' ? src.viewSepidar : base.viewSepidar,
    };
  }

  // Invoice Archive & Monitoring Report (Admin, INVOICE_AUDITOR, or viewInvoiceArchive permission)
  app.get('/api/admin/invoices-report', requireAuth, requireInvoiceReportAccess, (_req, res) => {
    const orders = store.listOrders();
    const smsLogs = store.listOrderSmsLogs();
    const rows = buildInvoiceReportRows(orders, smsLogs);
    const summary = computeInvoiceReportSummary(rows);
    const salesRepMap = new Map<number, string>();
    for (const order of orders) {
      if (!salesRepMap.has(order.createdById)) {
        salesRepMap.set(order.createdById, order.createdByName);
      }
    }
    const salesReps = Array.from(salesRepMap.entries()).map(([id, fullName]) => ({ id, fullName }));
    res.json({
      rows,
      summary,
      salesReps,
      stages: store.listWorkflowStages(),
    });
  });

  app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
    res.json({ users: store.listUsers() });
  });

  app.post('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : '';
    const rawRole = typeof req.body?.role === 'string' ? req.body.role : 'SALES_REP';
    const role: UserRole = (VALID_USER_ROLES as readonly string[]).includes(rawRole)
      ? (rawRole as UserRole)
      : 'SALES_REP';
    const department = typeof req.body?.department === 'string' ? req.body.department.trim() : ROLE_LABELS_FA[role];
    const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : true;
    const permissions = sanitizePermissionsPatch(getDefaultPermissionsForRole(role), req.body?.permissions);

    if (!fullName || !username || !password || !mobile) {
      res.status(400).json({ error: 'نام کامل، نام کاربری، رمز عبور و شماره موبایل الزامی هستند.' });
      return;
    }
    if (store.getUserAuthByUsername(username)) {
      res.status(409).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
      return;
    }

    const user = store.createUser({
      fullName,
      username,
      password,
      mobile,
      role,
      department,
      isActive,
      permissions,
    });
    res.status(201).json({ user });
  });

  app.put('/api/admin/users/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = store.getUserById(id);
    if (!existing) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : existing.fullName;
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : existing.username;
    const password = typeof req.body?.password === 'string' ? req.body.password : undefined;
    const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : existing.mobile;
    const rawRole = typeof req.body?.role === 'string' ? req.body.role : existing.role;
    const role: UserRole = (VALID_USER_ROLES as readonly string[]).includes(rawRole)
      ? (rawRole as UserRole)
      : existing.role;
    const department =
      typeof req.body?.department === 'string' ? req.body.department.trim() : existing.department;
    const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive;
    const permissions = sanitizePermissionsPatch(existing.permissions, req.body?.permissions);

    if (id === req.authUser!.id && (!isActive || role !== 'ADMIN')) {
      res.status(400).json({ error: 'نمی‌توانید حساب مدیر فعلی خود را غیرفعال یا نقش آن را تغییر دهید.' });
      return;
    }

    if (password !== undefined && password.length > 0 && (password.length < 6 || password.length > 100)) {
      res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' });
      return;
    }

    const other = store.getUserAuthByUsername(username);
    if (other && other.id !== id) {
      res.status(409).json({ error: 'این نام کاربری متعلق به کاربر دیگری است.' });
      return;
    }

    const updated = store.updateUser(id, {
      fullName,
      username,
      password,
      mobile,
      role,
      department,
      isActive,
      permissions,
    });
    res.json({ user: updated });
  });

  app.delete('/api/admin/users/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (id === req.authUser!.id) {
      res.status(400).json({ error: 'حذف حساب کاربری که با آن وارد شده‌اید مجاز نیست.' });
      return;
    }
    const target = store.getUserById(id);
    if (!target) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }
    if (target.role === 'ADMIN') {
      const adminCount = store.listUsers().filter((u) => u.role === 'ADMIN' && u.isActive).length;
      if (adminCount <= 1) {
        res.status(400).json({ error: 'حذف تنها مدیر فعال سامانه مجاز نیست.' });
        return;
      }
    }
    const ok = store.deleteUser(id);
    if (!ok) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }
    res.json({ ok: true });
  });

  // Admin-only full purge of orders/invoices for clean system handover
  app.post('/api/admin/orders/purge-all', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser!;
    const confirmText = typeof req.body?.confirmText === 'string' ? req.body.confirmText.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (confirmText !== 'حذف همه') {
      res.status(400).json({ error: 'برای تایید پاکسازی کامل، عبارت «حذف همه» را دقیق وارد کنید.' });
      return;
    }
    const userRec = store.getUserAuthByUsername(authUser.username);
    if (!userRec || !password || !verifyPassword(password, userRec.passwordHash)) {
      res.status(400).json({ error: 'رمز عبور مدیر سیستم صحیح نیست.' });
      return;
    }

    const { deletedCount, uploadUrls } = store.purgeAllOrders();

    // Safely delete only files belonging to purged orders within UPLOADS_DIR
    const uniqueUrls = Array.from(new Set(uploadUrls));
    for (const urlPath of uniqueUrls) {
      const filePath = safeUploadPathFromUrl(urlPath);
      if (filePath && fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // Ignore individual file removal failure
        }
      }
    }

    io.emit('orders:purged');
    res.json({
      ok: true,
      deletedCount,
      message: `${deletedCount} فاکتور و سفارش به‌طور کامل پاکسازی شدند و شماره‌گذاری از ابتدا تنظیم شد.`,
    });
  });

  // Tab 2: Workflow Stages CMS
  app.get('/api/admin/workflow-stages', requireAuth, requireAdmin, (_req, res) => {
    res.json({ stages: store.listWorkflowStages() });
  });

  app.put('/api/admin/workflow-stages/:stepKey', requireAuth, requireAdmin, (req, res) => {
    const stepKey = String(req.params.stepKey || '');
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const smsEnabled = Boolean(req.body?.smsEnabled);
    const smsTemplate = typeof req.body?.smsTemplate === 'string' ? req.body.smsTemplate : '';
    const smsPatternCode = typeof req.body?.smsPatternCode === 'string' ? req.body.smsPatternCode.trim() : '';
    const smsPatternVars = typeof req.body?.smsPatternVars === 'string' ? req.body.smsPatternVars.trim() : '';
    if (!title) {
      res.status(400).json({ error: 'عنوان فارسی مرحله نمی‌تواند خالی باشد.' });
      return;
    }
    const updated = store.updateWorkflowStage(stepKey, {
      title,
      description,
      smsEnabled,
      smsTemplate,
      smsPatternCode,
      smsPatternVars,
    });
    if (!updated) {
      res.status(404).json({ error: 'مرحله مورد نظر یافت نشد.' });
      return;
    }
    res.json({ stage: updated });
  });

  // System & Company Profile Settings (Admin)
  app.get('/api/admin/system-settings', requireAuth, requireAdmin, (_req, res) => {
    res.json({ settings: store.getSystemSettings() });
  });

  app.put('/api/admin/system-settings', requireAuth, requireAdmin, (req, res) => {
    const systemTitle = typeof req.body?.systemTitle === 'string' ? req.body.systemTitle.trim() : '';
    const companyName = typeof req.body?.companyName === 'string' ? req.body.companyName.trim() : '';
    const companySubtitle = typeof req.body?.companySubtitle === 'string' ? req.body.companySubtitle.trim() : '';
    const companyPhone = typeof req.body?.companyPhone === 'string' ? req.body.companyPhone.trim() : '';
    const companyAddress = typeof req.body?.companyAddress === 'string' ? req.body.companyAddress.trim() : '';
    const allowSelfRegistration = req.body?.allowSelfRegistration !== undefined
      ? Boolean(req.body.allowSelfRegistration)
      : true;

    if (!systemTitle || !companyName) {
      res.status(400).json({ error: 'عنوان سامانه و نام شرکت نمی‌توانند خالی باشند.' });
      return;
    }

    const updated = store.updateSystemSettings({
      systemTitle: systemTitle.slice(0, 100),
      companyName: companyName.slice(0, 100),
      companySubtitle: companySubtitle.slice(0, 200),
      companyPhone: companyPhone.slice(0, 40),
      companyAddress: companyAddress.slice(0, 250),
      allowSelfRegistration,
    });
    io.emit('system:settings_updated', { settings: updated });
    res.json({ settings: updated });
  });

  // Domain & Automated SSL Management (Admin Only)
  app.get('/api/admin/domain-ssl', requireAuth, requireAdmin, (req, res) => {
    const settings = store.getDomainSslSettings();
    res.json({
      settings,
      activeBaseUrl: getActiveBaseUrl(req),
      envBaseUrl: process.env.APP_BASE_URL?.trim() || '',
    });
  });

  app.put('/api/admin/domain-ssl', requireAuth, requireAdmin, (req, res) => {
    const rawDomain = typeof req.body?.domain === 'string' ? req.body.domain : '';
    const domain = rawDomain.trim() ? normalizeDomainInput(rawDomain) : '';
    const useHttps = req.body?.useHttps !== undefined ? Boolean(req.body.useHttps) : true;
    const sslEmail = typeof req.body?.sslEmail === 'string' ? req.body.sslEmail.trim() : '';

    if (domain && !isValidDomainName(domain)) {
      res.status(400).json({ error: 'نام دامنه معتبر نیست (مثال صحیح: auto.example.ir بدون http یا /).' });
      return;
    }
    if (sslEmail && !isValidEmail(sslEmail)) {
      res.status(400).json({ error: 'ایمیل واردشده برای گواهی SSL معتبر نیست.' });
      return;
    }

    const existing = store.getDomainSslSettings();
    const domainChanged = domain !== existing.domain;
    const updated = store.updateDomainSslSettings({
      domain,
      useHttps,
      sslEmail,
      lastSslStatus: domainChanged ? 'UNCONFIGURED' : existing.lastSslStatus,
      lastSslMessage: domainChanged ? '' : existing.lastSslMessage,
      lastSslUpdatedAt: domainChanged ? null : existing.lastSslUpdatedAt,
    });

    res.json({
      settings: updated,
      activeBaseUrl: getActiveBaseUrl(req),
    });
  });

  app.post('/api/admin/domain-ssl/check', requireAuth, requireAdmin, async (req, res) => {
    const current = store.getDomainSslSettings();
    const rawDomain = typeof req.body?.domain === 'string' && req.body.domain.trim()
      ? req.body.domain
      : current.domain;
    const domain = normalizeDomainInput(rawDomain);
    if (!isValidDomainName(domain)) {
      res.status(400).json({ error: 'ابتدا یک نام دامنه معتبر وارد کنید (مثال: auto.example.ir).' });
      return;
    }
    const result = await checkDomainDnsAndTls(domain);
    res.json({ result });
  });

  app.post('/api/admin/domain-ssl/provision', requireAuth, requireAdmin, async (req, res) => {
    const current = store.getDomainSslSettings();
    const rawDomain = typeof req.body?.domain === 'string' && req.body.domain.trim()
      ? req.body.domain
      : current.domain;
    const domain = normalizeDomainInput(rawDomain);
    const sslEmail =
      typeof req.body?.sslEmail === 'string' && req.body.sslEmail.trim()
        ? req.body.sslEmail.trim()
        : current.sslEmail;

    if (!isValidDomainName(domain)) {
      res.status(400).json({ error: 'نام دامنه معتبر نیست (مثال صحیح: auto.example.ir).' });
      return;
    }
    if (!isValidEmail(sslEmail)) {
      res.status(400).json({ error: 'برای صدور گواهی SSL وارد کردن ایمیل معتبر الزامی است.' });
      return;
    }

    // Save domain & email preference before attempting server-side provisioning
    store.updateDomainSslSettings({
      ...current,
      domain,
      sslEmail,
      useHttps: true,
    });

    const outcome = await provisionDomainSslOnServer(domain, sslEmail);
    const saved = store.updateDomainSslSettings({
      domain,
      sslEmail,
      useHttps: true,
      lastSslStatus: outcome.status,
      lastSslMessage: outcome.message,
      lastSslUpdatedAt: new Date().toISOString(),
    });

    res.status(outcome.status === 'FAILED' ? 502 : 200).json({
      ok: outcome.ok,
      status: outcome.status,
      message: outcome.message,
      output: outcome.output,
      manualCommand: outcome.manualCommand,
      oneTimeSetupCommand: outcome.oneTimeSetupCommand,
      settings: saved,
      activeBaseUrl: getActiveBaseUrl(req),
    });
  });

  // ==========================================
  // Backup & Restore Routes (Admin + delegated manageBackups users)
  // ==========================================
  app.get('/api/backups', requireAuth, requireBackupAccess, (_req, res) => {
    const settings = store.getBackupSettings();
    const backups = store.listBackupRecords();
    const localFiles = backups.filter((b) => b.localSaved && !b.localDeleted);
    const totalLocalBytes = localFiles.reduce((sum, b) => sum + (b.sizeBytes || 0), 0);
    const latestSuccess = backups.find((b) => b.status === 'SUCCESS' || b.status === 'PARTIAL') ?? null;

    res.json({
      backups,
      summary: {
        totalCount: backups.length,
        localCount: localFiles.length,
        totalLocalBytes,
        latestSuccessAt: latestSuccess?.createdAt ?? null,
        latestStatus: backups[0]?.status ?? null,
        autoEnabled: settings.autoEnabled,
        scheduleTimes: settings.scheduleTimes,
        timezone: settings.timezone,
        cloudProvider: settings.cloudProvider,
        saveLocal: settings.saveLocal,
        includeUploads: settings.includeUploads,
        retentionCount: settings.retentionCount,
      },
    });
  });

  app.post('/api/backups/run', requireAuth, requireBackupAccess, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const record = await runSystemBackup({
      store,
      backupsDir: BACKUPS_DIR,
      uploadsDir: UPLOADS_DIR,
      triggerType: 'MANUAL',
      createdById: user.id,
      createdByName: user.fullName,
    });
    res.status(record.status === 'FAILED' ? 500 : 201).json({
      backup: record,
      error: record.status === 'FAILED' ? record.errorMessage || 'تهیه بکاپ با خطا مواجه شد.' : undefined,
    });
  });

  app.get('/api/backups/:filename/download', requireAuth, requireBackupAccess, (req, res) => {
    const safePath = resolveSafeBackupPath(BACKUPS_DIR, String(req.params.filename || ''));
    if (!safePath) {
      res.status(400).json({ error: 'نام فایل بکاپ نامعتبر است.' });
      return;
    }
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'فایل بکاپ روی سرور یافت نشد (ممکن است طبق سیاست نگهداری پاک شده باشد).' });
      return;
    }
    res.download(safePath, path.basename(safePath));
  });

  app.get('/api/admin/backup-settings', requireAuth, requireAdmin, (_req, res) => {
    res.json({ settings: toPublicBackupSettings(store.getBackupSettings()) });
  });

  app.put('/api/admin/backup-settings', requireAuth, requireAdmin, (req, res) => {
    const current = store.getBackupSettings();
    const autoEnabled = Boolean(req.body?.autoEnabled);
    const scheduleTimes = normalizeScheduleTimes(req.body?.scheduleTimes);
    const timezone = req.body?.timezone === 'UTC' ? 'UTC' : 'Asia/Tehran';
    const rawRetention = Number(req.body?.retentionCount);
    const retentionCount = Number.isFinite(rawRetention)
      ? Math.max(1, Math.min(200, Math.floor(rawRetention)))
      : current.retentionCount;
    const includeUploads =
      req.body?.includeUploads !== undefined ? Boolean(req.body.includeUploads) : current.includeUploads;
    const saveLocal = req.body?.saveLocal !== undefined ? Boolean(req.body.saveLocal) : current.saveLocal;

    const rawProvider = req.body?.cloudProvider;
    const cloudProvider: BackupCloudProvider =
      rawProvider === 'S3_COMPATIBLE' || rawProvider === 'WEBDAV' ? rawProvider : 'NONE';

    if (autoEnabled && scheduleTimes.length === 0) {
      res.status(400).json({ error: 'برای فعال‌سازی بکاپ خودکار، حداقل یک ساعت معتبر (HH:MM) اضافه کنید.' });
      return;
    }
    if (!saveLocal && cloudProvider === 'NONE') {
      res.status(400).json({ error: 'حداقل یکی از مقاصد ذخیره‌سازی (محلی یا ابری) باید فعال باشد.' });
      return;
    }

    let s3Endpoint = typeof req.body?.s3Endpoint === 'string' ? req.body.s3Endpoint.trim() : current.s3Endpoint;
    const s3Region = typeof req.body?.s3Region === 'string' ? req.body.s3Region.trim() || 'us-east-1' : current.s3Region;
    const s3Bucket = typeof req.body?.s3Bucket === 'string' ? req.body.s3Bucket.trim() : current.s3Bucket;
    const s3AccessKey = typeof req.body?.s3AccessKey === 'string' ? req.body.s3AccessKey.trim() : current.s3AccessKey;
    const s3SecretKeyInput = typeof req.body?.s3SecretKey === 'string' ? req.body.s3SecretKey.trim() : '';
    const clearS3Secret = Boolean(req.body?.clearS3Secret);
    const s3SecretKey = clearS3Secret ? '' : s3SecretKeyInput || current.s3SecretKey;
    const s3Prefix = normalizeCloudPrefix(
      typeof req.body?.s3Prefix === 'string' ? req.body.s3Prefix : current.s3Prefix,
    );
    const s3ForcePathStyle =
      req.body?.s3ForcePathStyle !== undefined ? Boolean(req.body.s3ForcePathStyle) : current.s3ForcePathStyle;

    let webdavUrl = typeof req.body?.webdavUrl === 'string' ? req.body.webdavUrl.trim() : current.webdavUrl;
    const webdavUsername =
      typeof req.body?.webdavUsername === 'string' ? req.body.webdavUsername.trim() : current.webdavUsername;
    const webdavPasswordInput = typeof req.body?.webdavPassword === 'string' ? req.body.webdavPassword : '';
    const clearWebdavPassword = Boolean(req.body?.clearWebdavPassword);
    const webdavPassword = clearWebdavPassword ? '' : webdavPasswordInput || current.webdavPassword;

    if (cloudProvider === 'S3_COMPATIBLE') {
      const endpointCheck = validateCloudUrl(s3Endpoint);
      if (!endpointCheck.ok) {
        res.status(400).json({ error: `آدرس Endpoint سرویس S3 نامعتبر است: ${endpointCheck.error}` });
        return;
      }
      s3Endpoint = endpointCheck.normalized!;
      if (!s3Bucket || !s3AccessKey || !s3SecretKey) {
        res.status(400).json({ error: 'برای سرویس S3، تکمیل نام Bucket، کلید دسترسی (Access Key) و Secret Key الزامی است.' });
        return;
      }
    }

    if (cloudProvider === 'WEBDAV') {
      const urlCheck = validateCloudUrl(webdavUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: `آدرس WebDAV نامعتبر است: ${urlCheck.error}` });
        return;
      }
      webdavUrl = urlCheck.normalized!;
    }

    const updated = store.updateBackupSettings({
      autoEnabled,
      scheduleTimes: scheduleTimes.length > 0 ? scheduleTimes : ['02:00'],
      timezone,
      retentionCount,
      includeUploads,
      saveLocal,
      cloudProvider,
      s3Endpoint,
      s3Region,
      s3Bucket,
      s3AccessKey,
      s3SecretKey,
      s3Prefix,
      s3ForcePathStyle,
      webdavUrl,
      webdavUsername,
      webdavPassword,
      lastScheduledSlot: current.lastScheduledSlot,
    });

    res.json({ settings: toPublicBackupSettings(updated) });
  });

  app.post('/api/admin/backup-settings/test-cloud', requireAuth, requireAdmin, async (_req, res) => {
    const result = await testCloudBackupUpload(store);
    res.status(result.ok ? 200 : 502).json(result);
  });

  app.delete('/api/admin/backups/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const rec = store.getBackupRecordById(id);
    if (!rec) {
      res.status(404).json({ error: 'رکورد بکاپ یافت نشد.' });
      return;
    }
    const safePath = resolveSafeBackupPath(BACKUPS_DIR, rec.filename);
    if (safePath && fs.existsSync(safePath)) {
      try {
        fs.unlinkSync(safePath);
      } catch {
        // ignore missing/unlink race
      }
    }
    store.deleteBackupRecord(id);
    res.json({ ok: true });
  });

  // Tab 3: SMS Gateway & Logs
  app.get('/api/admin/sms-settings', requireAuth, requireAdmin, (_req, res) => {
    res.json({ settings: store.getSmsSettings() });
  });

  app.put('/api/admin/sms-settings', requireAuth, requireAdmin, (req, res) => {
    const provider: SmsProvider =
      req.body?.provider === 'KAVENEGAR' || req.body?.provider === 'MELIPAYAMAK' ? req.body.provider : 'TEST';
    const settings = store.updateSmsSettings({
      isActive: Boolean(req.body?.isActive),
      provider,
      apiKey: typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '',
      username: typeof req.body?.username === 'string' ? req.body.username.trim() : '',
      senderLine: typeof req.body?.senderLine === 'string' ? req.body.senderLine.trim() : '',
      patternCode: typeof req.body?.patternCode === 'string' ? req.body.patternCode.trim() : '',
      patternVars: typeof req.body?.patternVars === 'string' ? req.body.patternVars.trim() : '',
    });
    res.json({ settings });
  });

  app.post('/api/admin/sms-test', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : '';
    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const message = (rawMessage || 'این یک پیامک آزمایشی از سامانه اتوماسیون اداری است.').slice(0, 500);

    if (!/^09\d{9}$|^\+?\d{10,15}$/.test(mobile)) {
      res.status(400).json({ error: 'شماره موبایل گیرنده معتبر نیست (مثال: 09123456789).' });
      return;
    }

    const settings = store.getSmsSettings();
    if (!settings.isActive) {
      res.status(400).json({ error: 'سرویس پیامک در حال حاضر غیرفعال است. ابتدا تیک فعال‌سازی را ذخیره کنید.' });
      return;
    }

    const recipientName = req.authUser?.fullName ? `تست (${req.authUser.fullName})` : 'تست مدیر سیستم';
    const testLink = `${getActiveBaseUrl(req)}/verify-invoice/sample-token`;
    const result = await sendSingleSms({
      settings,
      mobile,
      recipientName,
      stageKey: 'ADMIN_TEST',
      message,
      codeToken: 'INV-1405-1001',
      variables: {
        order_id: 'ORD-1405-1001',
        invoice_no: 'INV-1405-1001',
        customer: 'مشتری آزمایشی',
        amount: '۱,۲۵۰,۰۰۰',
        token: 'sample-token',
        link: testLink,
        message,
      },
    });

    const log = store.createSmsLog({
      orderId: null,
      stageKey: 'ADMIN_TEST',
      recipientMobile: mobile,
      recipientName,
      message,
      provider: settings.provider,
      status: result.status,
      providerResponse: result.providerResponse,
    });

    res.status(result.status === 'FAILED' ? 502 : 200).json({
      ok: result.status !== 'FAILED',
      status: result.status,
      provider: settings.provider,
      providerResponse: result.providerResponse,
      log,
      error: result.status === 'FAILED' ? `ارسال ناموفق: ${result.providerResponse}` : undefined,
    });
  });

  app.get('/api/admin/sms-logs', requireAuth, requireAdmin, (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    res.json({ logs: store.listSmsLogs(q) });
  });

  // Tab 4: Messenger Moderation (Admin)
  app.get('/api/admin/messenger/conversations', requireAuth, requireAdmin, (_req, res) => {
    res.json({ conversations: store.listAllConversationsAdmin() });
  });

  app.post('/api/admin/messenger/channels', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title) {
      res.status(400).json({ error: 'عنوان کانال رسمی الزامی است.' });
      return;
    }
    const memberIds: number[] = Array.isArray(req.body?.memberIds) && req.body.memberIds.length > 0
      ? req.body.memberIds.map(Number)
      : store.listUsers().map((u) => u.id);
    const adminIds: number[] = Array.isArray(req.body?.adminIds)
      ? req.body.adminIds.map(Number)
      : [user.id];

    const channel = store.createGroupOrChannel({
      type: 'CHANNEL',
      title,
      isOfficial: true,
      createdById: user.id,
      memberIds,
      adminIds,
    });
    joinUsersToConversationRoom(channel.id, channel.members.map((m) => m.userId));
    io.emit('conversation:updated', { conversationId: channel.id });
    res.status(201).json({ conversation: channel });
  });

  app.put('/api/admin/messenger/conversations/:id/members', requireAuth, requireAdmin, (req, res) => {
    const convId = Number(req.params.id);
    const memberIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(Number) : [];
    const adminIds = Array.isArray(req.body?.adminIds) ? req.body.adminIds.map(Number) : undefined;
    const updated = store.updateConversationMembers(convId, memberIds, adminIds);
    if (!updated) {
      res.status(404).json({ error: 'گفتگو یا کانال یافت نشد.' });
      return;
    }
    joinUsersToConversationRoom(convId, updated.members.map((m) => m.userId));
    io.emit('conversation:updated', { conversationId: convId });
    res.json({ conversation: updated });
  });

  app.delete('/api/admin/messenger/conversations/:id', requireAuth, requireAdmin, (req, res) => {
    const convId = Number(req.params.id);
    const deleted = store.deleteConversation(convId);
    if (!deleted) {
      res.status(404).json({ error: 'کانال یا گروه یافت نشد.' });
      return;
    }
    io.emit('conversation:deleted', { conversationId: convId });
    res.json({ ok: true });
  });

  app.delete('/api/admin/messenger/messages/:id', requireAuth, requireAdmin, (req, res) => {
    const msgId = Number(req.params.id);
    const result = store.deleteMessage(msgId);
    if (!result.deleted || !result.conversationId) {
      res.status(404).json({ error: 'پیام یافت نشد.' });
      return;
    }
    io.to(`conv:${result.conversationId}`).emit('message:deleted', {
      messageId: msgId,
      conversationId: result.conversationId,
    });
    res.json({ ok: true });
  });

  // ==========================================
  // Real-Time Team Messenger Routes
  // ==========================================
  app.get('/api/messenger/users', requireAuth, (_req, res) => {
    const users = store
      .listUsers()
      .filter((u) => u.isActive)
      .map((u) => ({
        id: u.id,
        fullName: u.fullName,
        username: u.username,
        department: u.department,
        role: u.role,
      }));
    res.json({ users, onlineUserIds: getOnlineUserIds() });
  });

  app.get('/api/messenger/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const conversations = store.listConversationsForUser(user.id);
    res.json({ conversations, onlineUserIds: getOnlineUserIds() });
  });

  app.post('/api/messenger/conversations/dm', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const targetUserId = Number(req.body?.targetUserId);
    if (!targetUserId || targetUserId === user.id) {
      res.status(400).json({ error: 'کاربر مقصد معتبر نیست.' });
      return;
    }
    const target = store.getUserById(targetUserId);
    if (!target || !target.isActive) {
      res.status(404).json({ error: 'کاربر مورد نظر یافت نشد.' });
      return;
    }
    const conv = store.findOrCreateDm(user.id, targetUserId);
    joinUsersToConversationRoom(conv.id, [user.id, targetUserId]);
    io.to(`user:${user.id}`).to(`user:${targetUserId}`).emit('conversation:updated', { conversationId: conv.id });
    res.json({ conversation: conv });
  });

  app.post('/api/messenger/conversations/group', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const type = req.body?.type === 'CHANNEL' ? 'CHANNEL' : 'GROUP';
    if (type === 'CHANNEL' && user.role !== 'ADMIN' && !user.permissions.createOfficialChannels) {
      res.status(403).json({ error: 'ایجاد کانال فقط برای مدیران یا کاربران دارای دسترسی کانال مجاز است.' });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title) {
      res.status(400).json({ error: 'عنوان گروه یا کانال را وارد کنید.' });
      return;
    }
    const memberIds: number[] = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(Number) : [];
    const conv = store.createGroupOrChannel({
      type,
      title,
      isOfficial: type === 'CHANNEL',
      createdById: user.id,
      memberIds: [user.id, ...memberIds],
      adminIds: [user.id],
    });
    joinUsersToConversationRoom(conv.id, conv.members.map((m) => m.userId));
    for (const m of conv.members) {
      io.to(`user:${m.userId}`).emit('conversation:updated', { conversationId: conv.id });
    }
    res.status(201).json({ conversation: conv });
  });

  app.put('/api/messenger/conversations/:id/members', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const convId = Number(req.params.id);
    const conv = store.getConversationById(convId, user.id);
    if (!conv) {
      res.status(404).json({ error: 'گفتگو یافت نشد.' });
      return;
    }
    const isConvAdmin = conv.members.some((m) => m.userId === user.id && m.isChannelAdmin);
    if (user.role !== 'ADMIN' && conv.createdById !== user.id && !isConvAdmin) {
      res.status(403).json({ error: 'فقط سازنده یا مدیر گروه مجاز به مدیریت اعضا است.' });
      return;
    }
    const memberIds: number[] = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(Number) : [];
    const updated = store.updateConversationMembers(convId, Array.from(new Set([conv.createdById, ...memberIds])));
    if (updated) {
      joinUsersToConversationRoom(convId, updated.members.map((m) => m.userId));
      io.emit('conversation:updated', { conversationId: convId });
    }
    res.json({ conversation: updated });
  });

  app.get('/api/messenger/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const convId = Number(req.params.id);
    const conv = store.getConversationById(convId, user.id);
    if (!conv) {
      res.status(404).json({ error: 'گفتگو یافت نشد.' });
      return;
    }
    const isMember = conv.members.some((m) => m.userId === user.id);
    if (!isMember && user.role !== 'ADMIN') {
      res.status(403).json({ error: 'شما عضو این گفتگو نیستید.' });
      return;
    }
    store.markConversationRead(convId, user.id);
    const messages = store.listMessages(convId);
    res.json({ messages });
  });

  app.post(
    '/api/messenger/conversations/:id/messages',
    requireAuth,
    upload.single('attachment'),
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const convId = Number(req.params.id);
      const conv = store.getConversationById(convId, user.id);
      if (!conv) {
        res.status(404).json({ error: 'گفتگو یافت نشد.' });
        return;
      }
      const member = conv.members.find((m) => m.userId === user.id);
      if (!member) {
        res.status(403).json({ error: 'شما عضو این گفتگو نیستید.' });
        return;
      }
      if (conv.type === 'CHANNEL' && user.role !== 'ADMIN' && !member.isChannelAdmin) {
        res.status(403).json({ error: 'در کانال‌های اطلاع‌رسانی فقط مدیران کانال امکان ارسال پیام دارند.' });
        return;
      }

      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      const replyToId = req.body?.replyToId ? Number(req.body.replyToId) : null;
      if (!body && !req.file) {
        res.status(400).json({ error: 'متن پیام یا فایل پیوست را وارد نمایید.' });
        return;
      }

      const message = store.createMessage({
        conversationId: convId,
        senderId: user.id,
        body: body || (req.file ? `فایل پیوست: ${req.file.originalname}` : ''),
        attachmentUrl: req.file ? `/uploads/${req.file.filename}` : null,
        attachmentName: req.file ? req.file.originalname : null,
        attachmentType: req.file ? req.file.mimetype : null,
        replyToId,
      });

      io.to(`conv:${convId}`).emit('message:new', { message });
      for (const m of conv.members) {
        io.to(`user:${m.userId}`).emit('conversation:updated', { conversationId: convId });
      }
      res.status(201).json({ message });
    },
  );

  app.post('/api/messenger/conversations/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const convId = Number(req.params.id);
    store.markConversationRead(convId, user.id);
    io.to(`user:${user.id}`).emit('conversation:updated', { conversationId: convId });
    res.json({ ok: true });
  });

  // ==========================================
  // Sepidar ERP Integration Routes
  // ==========================================
  app.get('/api/admin/sepidar/settings', requireAuth, requireAdmin, (_req, res) => {
    const settings = store.getSepidarSettings();
    res.json({ settings: toPublicSepidarSettings(settings) });
  });

  app.put('/api/admin/sepidar/settings', requireAuth, requireAdmin, (req, res) => {
    const current = store.getSepidarSettings();
    const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : current.enabled;
    const rawBaseUrl = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : current.baseUrl;
    const baseUrl = normalizeSepidarBaseUrl(rawBaseUrl);
    if (!baseUrl) {
      res.status(400).json({ error: 'آدرس سرور سپیدار معتبر نیست (مثال: http://192.168.6.12:7373).' });
      return;
    }

    let serial = current.serial;
    let integrationId = current.integrationId;
    let serialChanged = false;
    const rawSerial = typeof req.body?.serial === 'string' ? req.body.serial.trim() : '';
    if (rawSerial) {
      const parsedSerial = parseSepidarSerial(rawSerial);
      if (!parsedSerial) {
        res.status(400).json({ error: 'سریال دستگاه سپیدار باید ۸ کاراکتر باشد (۴ کاراکتر اول عدد و بقیه عدد یا حرف انگلیسی).' });
        return;
      }
      if (parsedSerial.serial !== current.serial) {
        serialChanged = true;
      }
      serial = parsedSerial.serial;
      integrationId = parsedSerial.integrationId;
    } else if (enabled && !serial) {
      res.status(400).json({ error: 'برای فعال‌سازی اتصال سپیدار، وارد کردن سریال ۸ کاراکتری دستگاه الزامی است.' });
      return;
    }

    const generationVersionRaw =
      typeof req.body?.generationVersion === 'string' ? req.body.generationVersion.trim() : current.generationVersion;
    const generationVersion = /^\d{1,6}$/.test(generationVersionRaw) ? generationVersionRaw : current.generationVersion || '110';
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : current.username;
    const newPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const password = newPassword.length > 0 ? newPassword : current.password;
    const amountUnit: SepidarAmountUnit =
      req.body?.amountUnit === 'TOMAN' ? 'TOMAN' : req.body?.amountUnit === 'RIAL' ? 'RIAL' : current.amountUnit;

    const endpointChanged = baseUrl !== current.baseUrl;
    const credsChanged = username !== current.username || newPassword.length > 0;
    const resetRegistration = endpointChanged || serialChanged;

    const updated = store.updateSepidarSettings({
      ...current,
      enabled,
      baseUrl,
      serial,
      integrationId,
      generationVersion,
      username,
      password,
      amountUnit,
      publicKeyXml: resetRegistration ? '' : current.publicKeyXml,
      registeredAt: resetRegistration ? null : current.registeredAt,
      token: resetRegistration || credsChanged ? '' : current.token,
      tokenObtainedAt: resetRegistration || credsChanged ? null : current.tokenObtainedAt,
      lastError: resetRegistration ? null : current.lastError,
    });

    if (resetRegistration || credsChanged) {
      clearSepidarCache();
    }

    res.json({ settings: toPublicSepidarSettings(updated) });
  });

  app.post('/api/admin/sepidar/register', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const result = await registerSepidarDevice(store);
      res.json({
        ok: true,
        ...result,
        settings: toPublicSepidarSettings(store.getSepidarSettings()),
        message: `دستگاه با شناسه ${result.integrationId} با موفقیت در سپیدار ثبت شد.`,
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/sepidar/test', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const result = await testSepidarConnection(store);
      res.json({
        ...result,
        settings: toPublicSepidarSettings(store.getSepidarSettings()),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Read-only Sepidar data endpoints (Admin + delegated viewSepidar users)
  app.get('/api/sepidar/status', requireAuth, requireSepidarAccess, (_req, res) => {
    const s = store.getSepidarSettings();
    res.json({
      enabled: s.enabled,
      isRegistered: Boolean(s.publicKeyXml && s.integrationId),
      amountUnit: s.amountUnit,
      lastSyncAt: s.lastSyncAt,
      lastError: s.lastError,
    });
  });

  app.get('/api/sepidar/customers', requireAuth, requireSepidarAccess, async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      let customers = await getSepidarCustomers(store, refresh);
      if (q) {
        customers = customers.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            c.code.toLowerCase().includes(q) ||
            c.phoneNumber.includes(q) ||
            c.mobile.includes(q),
        );
      }
      res.json({ customers, total: customers.length });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  app.get('/api/sepidar/stocks', requireAuth, requireSepidarAccess, async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const stocks = await getSepidarStocks(store, refresh);
      res.json({ stocks, total: stocks.length });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  app.get('/api/sepidar/items', requireAuth, requireSepidarAccess, async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      let items = await getSepidarItems(store, refresh);
      if (q) {
        items = items.filter(
          (it) =>
            it.title.toLowerCase().includes(q) ||
            it.code.toLowerCase().includes(q) ||
            it.barcode.toLowerCase().includes(q),
        );
      }
      res.json({ items, total: items.length });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  app.get('/api/sepidar/quotations', requireAuth, requireSepidarAccess, async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      let quotations = await getSepidarQuotations(store, refresh);
      if (q) {
        quotations = quotations.filter(
          (row) =>
            row.number.toLowerCase().includes(q) ||
            row.customerTitle.toLowerCase().includes(q),
        );
      }
      res.json({ quotations, total: quotations.length });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  app.get('/api/sepidar/invoices', requireAuth, requireSepidarAccess, async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      let invoices = await getSepidarInvoices(store, refresh);
      if (q) {
        invoices = invoices.filter(
          (row) =>
            row.number.toLowerCase().includes(q) ||
            row.customerTitle.toLowerCase().includes(q),
        );
      }
      res.json({ invoices, total: invoices.length });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // Read-only Sepidar lookup endpoints for Proforma Creation autocomplete
  // Accessible to Admin, viewSepidar, or createProforma users
  const requireSepidarLookupAccess = (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) => {
    const user = req.authUser;
    if (
      !user ||
      (user.role !== 'ADMIN' && !user.permissions.viewSepidar && !user.permissions.createProforma)
    ) {
      res.status(403).json({ error: 'شما مجوز جستجو در اطلاعات سپیدار را ندارید.' });
      return;
    }
    next();
  };

  app.get('/api/sepidar/lookup/status', requireAuth, requireSepidarLookupAccess, (_req, res) => {
    const s = store.getSepidarSettings();
    res.json({
      available: Boolean(s.enabled && s.publicKeyXml && s.integrationId),
      amountUnit: s.amountUnit === 'TOMAN' ? 'TOMAN' : 'RIAL',
    });
  });

  app.get('/api/sepidar/lookup/customers', requireAuth, requireSepidarLookupAccess, async (req, res) => {
    const s = store.getSepidarSettings();
    if (!s.enabled || !s.publicKeyXml || !s.integrationId) {
      res.json({ customers: [], available: false });
      return;
    }
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const refresh = req.query.refresh === '1';
      let customers = await getSepidarCustomers(store, refresh);
      if (q) {
        customers = customers.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            c.code.toLowerCase().includes(q) ||
            c.phoneNumber.includes(q) ||
            c.mobile.includes(q),
        );
      }
      const compact = customers.slice(0, 25).map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        mobile: c.mobile,
        phoneNumber: c.phoneNumber,
      }));
      res.json({ customers: compact, available: true });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  app.get('/api/sepidar/lookup/items', requireAuth, requireSepidarLookupAccess, async (req, res) => {
    const s = store.getSepidarSettings();
    if (!s.enabled || !s.publicKeyXml || !s.integrationId) {
      res.json({ items: [], available: false, amountUnit: s.amountUnit === 'TOMAN' ? 'TOMAN' : 'RIAL' });
      return;
    }
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const refresh = req.query.refresh === '1';
      const sourceUnit: SepidarAmountUnit = s.amountUnit === 'TOMAN' ? 'TOMAN' : 'RIAL';
      let items = await getSepidarItems(store, refresh);
      if (q) {
        items = items.filter(
          (it) =>
            it.title.toLowerCase().includes(q) ||
            it.code.toLowerCase().includes(q) ||
            it.barcode.toLowerCase().includes(q),
        );
      }
      const compact = items.slice(0, 25).map((it) => ({
        id: it.id,
        code: it.code,
        title: it.title,
        price: it.price,
        priceToman: toTomanFromSepidarAmount(it.price, sourceUnit),
        totalInventory: it.totalInventory,
      }));
      res.json({ items: compact, available: true, amountUnit: sourceUnit });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // ==========================================
  // Notifications & Web Push Routes (User-Scoped)
  // ==========================================
  app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const notifications = store.listNotificationsForUser(user.id, 100);
    const unreadCount = countUnreadNotifications(notifications);
    res.json({ notifications, unreadCount });
  });

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'شناسه اعلان معتبر نیست.' });
      return;
    }
    const ok = store.markNotificationRead(user.id, id);
    if (!ok) {
      res.status(404).json({ error: 'اعلان یافت نشد.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const updated = store.markAllNotificationsRead(user.id);
    res.json({ ok: true, updated });
  });

  app.get('/api/notifications/vapid-public-key', requireAuth, (_req, res) => {
    try {
      const publicKey = getPublicVapidKey(store);
      res.json({ publicKey });
    } catch (err) {
      console.error('[PUSH] Failed to provide VAPID public key:', err);
      res.status(500).json({ error: 'خطا در آماده‌سازی کلید اعلان مرورگر.' });
    }
  });

  app.post('/api/notifications/push-subscribe', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const validated = validatePushSubscriptionPayload(req.body?.subscription ?? req.body);
    if (!validated) {
      res.status(400).json({ error: 'اطلاعات اشتراک اعلان مرورگر نامعتبر است.' });
      return;
    }
    const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : '';
    store.upsertPushSubscription(user.id, validated, userAgent);
    res.status(201).json({ ok: true });
  });

  app.post('/api/notifications/push-unsubscribe', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    if (!endpoint) {
      res.status(400).json({ error: 'آدرس اشتراک اعلان ارسال نشده است.' });
      return;
    }
    store.deletePushSubscriptionByEndpoint(endpoint, user.id);
    res.json({ ok: true });
  });

  app.post('/api/notifications/test', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    try {
      const result = await sendTestNotificationToUser({
        store,
        io,
        userId: user.id,
      });
      res.json(result);
    } catch (err) {
      console.error('[PUSH] Failed to send test notification:', err);
      res.status(500).json({ error: 'ارسال اعلان آزمایشی انجام نشد.' });
    }
  });

  // ==========================================
  // Frontend Serving (Vite Dev Middleware or Built dist/)
  // ==========================================
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (
        req.path.startsWith('/api/') ||
        req.path.startsWith('/uploads/') ||
        req.path.startsWith('/socket.io/')
      ) {
        next();
        return;
      }
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  // Automated Scheduled Backup Loop (checks every 30s with overlap guard)
  let scheduledBackupRunning = false;
  setInterval(() => {
    if (scheduledBackupRunning) return;
    const settings = store.getBackupSettings();
    const evalResult = evaluateScheduledBackupSlot(new Date(), settings);
    if (!evalResult.shouldRun || !evalResult.slotKey) return;
    scheduledBackupRunning = true;
    runSystemBackup({
      store,
      backupsDir: BACKUPS_DIR,
      uploadsDir: UPLOADS_DIR,
      triggerType: 'SCHEDULED',
      createdById: null,
      createdByName: 'زمان‌بند خودکار سامانه',
      slotKey: evalResult.slotKey,
    })
      .then((rec) => {
        console.log(`[BACKUP] Scheduled backup ${rec.filename} finished with status ${rec.status}`);
      })
      .catch((err) => {
        console.error('[BACKUP] Scheduled backup error:', err);
      })
      .finally(() => {
        scheduledBackupRunning = false;
      });
  }, 30_000);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[SERVER] Unified Persian Office Automation running on http://0.0.0.0:${PORT} (DB: ${store.engine})`);
  });
}

startServer().catch((err) => {
  console.error('[FATAL] Failed to start server:', err);
  process.exit(1);
});
