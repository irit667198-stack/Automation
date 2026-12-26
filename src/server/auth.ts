import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import {
  canTakeBackups,
  canViewInvoiceArchive,
  canViewSepidar,
  type UserPublic,
} from '../shared/workflow.ts';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (!configured || configured === 'change_me') {
    return EPHEMERAL_FALLBACK_SECRET;
  }
  return configured;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export interface JwtPayload {
  userId: number;
  username: string;
  role: string;
}

export function signToken(user: Pick<UserPublic, 'id' | 'username' | 'role'>): string {
  const payload: JwtPayload = {
    userId: user.id,
    username: user.username,
    role: user.role,
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '7d' });
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (typeof decoded === 'object' && decoded !== null && 'userId' in decoded) {
      return decoded as JwtPayload;
    }
    return null;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  authUser?: UserPublic;
}

export function createAuthMiddleware(getUserById: (id: number) => UserPublic | null) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'احراز هویت انجام نشده است. لطفاً وارد شوید.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست یا منقضی شده است.' });
      return;
    }
    const user = getUserById(payload.userId);
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'حساب کاربری غیرفعال است یا یافت نشد.' });
      return;
    }
    req.authUser = user;
    next();
  };
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'دسترسی به این بخش فقط برای مدیر سیستم مجاز است.' });
    return;
  }
  next();
}

export function requireInvoiceReportAccess(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || !canViewInvoiceArchive(req.authUser)) {
    res.status(403).json({
      error: 'دسترسی به بایگانی و گزارش فاکتورها فقط برای مدیر سیستم، ناظر فاکتورها یا کاربران دارای مجوز مجاز است.',
    });
    return;
  }
  next();
}

export function requireBackupAccess(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || !canTakeBackups(req.authUser)) {
    res.status(403).json({
      error: 'دسترسی به پشتیبان‌گیری برای حساب کاربری شما فعال نشده است.',
    });
    return;
  }
  next();
}

export function requireSepidarAccess(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || !canViewSepidar(req.authUser)) {
    res.status(403).json({
      error: 'دسترسی به اطلاعات سپیدار برای حساب کاربری شما فعال نشده است.',
    });
    return;
  }
  next();
}
