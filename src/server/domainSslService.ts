import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import tls from 'node:tls';
import { promisify } from 'node:util';
import {
  buildCertbotHelperCommand,
  buildOneTimeSudoSetupCommand,
  isPrivateOrLoopbackIp,
  isValidDomainName,
  isValidEmail,
  SSL_HELPER_INSTALLED_PATH,
  type DomainCheckResult,
  type DomainSslStatus,
} from '../shared/domainSsl.ts';

const execFileAsync = promisify(execFile);

function formatIssuerName(issuer: tls.PeerCertificate['issuer'] | undefined): string | null {
  if (!issuer) return null;
  if (typeof issuer.O === 'string' && issuer.O.trim()) return issuer.O.trim();
  if (typeof issuer.CN === 'string' && issuer.CN.trim()) return issuer.CN.trim();
  return null;
}

export async function checkDomainDnsAndTls(domain: string): Promise<DomainCheckResult> {
  const checkedAt = new Date().toISOString();
  if (!isValidDomainName(domain)) {
    return {
      domain,
      dnsIps: [],
      sslValid: false,
      sslIssuer: null,
      sslValidTo: null,
      daysRemaining: null,
      error: 'نام دامنه واردشده معتبر نیست.',
      checkedAt,
    };
  }

  let dnsIps: string[] = [];
  try {
    dnsIps = await dns.resolve4(domain);
  } catch {
    return {
      domain,
      dnsIps: [],
      sslValid: false,
      sslIssuer: null,
      sslValidTo: null,
      daysRemaining: null,
      error: 'رکورد DNS (A Record) برای این دامنه پیدا نشد یا در حال انتشار است.',
      checkedAt,
    };
  }

  if (dnsIps.length === 0) {
    return {
      domain,
      dnsIps: [],
      sslValid: false,
      sslIssuer: null,
      sslValidTo: null,
      daysRemaining: null,
      error: 'هیچ آی‌پی عمومی برای این دامنه ثبت نشده است.',
      checkedAt,
    };
  }

  // SSRF protection: refuse to connect to private/loopback/metadata IPs
  if (dnsIps.some((ip) => isPrivateOrLoopbackIp(ip))) {
    return {
      domain,
      dnsIps,
      sslValid: false,
      sslIssuer: null,
      sslValidTo: null,
      daysRemaining: null,
      error: 'این دامنه به یک آدرس شبکه داخلی یا غیرعمومی اشاره می‌کند و امکان بررسی TLS آن از سرور وجود ندارد.',
      checkedAt,
    };
  }

  const targetIp = dnsIps[0];
  return new Promise<DomainCheckResult>((resolve) => {
    let settled = false;
    const finish = (result: DomainCheckResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const socket = tls.connect(
      {
        host: targetIp,
        port: 443,
        servername: domain,
        rejectUnauthorized: true,
        timeout: 7000,
      },
      () => {
        const cert = socket.getPeerCertificate();
        const validToRaw = cert?.valid_to ? new Date(cert.valid_to) : null;
        const validToIso = validToRaw && !Number.isNaN(validToRaw.getTime()) ? validToRaw.toISOString() : null;
        const daysRemaining = validToRaw && !Number.isNaN(validToRaw.getTime())
          ? Math.floor((validToRaw.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
          : null;
        const authorized = socket.authorized;
        socket.end();
        finish({
          domain,
          dnsIps,
          sslValid: authorized,
          sslIssuer: formatIssuerName(cert?.issuer),
          sslValidTo: validToIso,
          daysRemaining,
          error: authorized ? null : 'گواهی SSL دریافت‌شده معتبر یا مورد تایید نیست.',
          checkedAt,
        });
      },
    );

    socket.setTimeout(7000);
    socket.on('timeout', () => {
      socket.destroy();
      finish({
        domain,
        dnsIps,
        sslValid: false,
        sslIssuer: null,
        sslValidTo: null,
        daysRemaining: null,
        error: 'پاسخی از پورت ۴۴۳ این دامنه دریافت نشد (پورت 443 یا فایروال/روتر را بررسی کنید).',
        checkedAt,
      });
    });

    socket.on('error', (err) => {
      const code = (err as NodeJS.ErrnoException).code || '';
      const msg =
        code === 'ERR_TLS_CERT_ALTNAME_INVALID'
          ? 'گواهی SSL فعلی با این نام دامنه مطابقت ندارد.'
          : code === 'CERT_HAS_EXPIRED'
            ? 'گواهی SSL این دامنه منقضی شده است.'
            : code === 'ECONNREFUSED'
              ? 'ارتباط روی پورت ۴۴۳ رد شد (سرویس HTTPS هنوز روی سرور فعال نیست یا فوروارد نشده است).'
              : `عدم امکان تایید گواهی SSL (${code || err.message}).`;
      finish({
        domain,
        dnsIps,
        sslValid: false,
        sslIssuer: null,
        sslValidTo: null,
        daysRemaining: null,
        error: msg,
        checkedAt,
      });
    });
  });
}

export async function provisionDomainSslOnServer(
  domain: string,
  email: string,
): Promise<{
  ok: boolean;
  status: DomainSslStatus;
  message: string;
  output?: string;
  manualCommand?: string;
  oneTimeSetupCommand?: string;
}> {
  if (!isValidDomainName(domain)) {
    return {
      ok: false,
      status: 'FAILED',
      message: 'نام دامنه معتبر نیست (مثال صحیح: auto.example.ir).',
    };
  }
  if (!isValidEmail(email)) {
    return {
      ok: false,
      status: 'FAILED',
      message: 'ایمیل معتبر برای ثبت گواهی Let’s Encrypt وارد نمایید.',
    };
  }

  const manualCommand = buildCertbotHelperCommand(domain, email);
  const oneTimeSetupCommand = buildOneTimeSudoSetupCommand();

  // Check if the audited root helper script has been installed on this Ubuntu server
  if (!fs.existsSync(SSL_HELPER_INSTALLED_PATH)) {
    return {
      ok: false,
      status: 'MANUAL_SETUP_REQUIRED',
      message:
        'تنظیمات دامنه ذخیره شد، اما ابزار خودکار صدور SSL روی این سرور هنوز نصب نشده است. برای فعال‌سازی صدور خودکار با یک کلیک، دستور راه‌اندازی یک‌باره زیر را روی سرور اوبونتو اجرا کنید یا دستور مستقیم صدور گواهی را بزنید.',
      manualCommand,
      oneTimeSetupCommand,
    };
  }

  try {
    // Strictly avoid shell execution; pass validated domain/email as separate argv items
    const { stdout, stderr } = await execFileAsync(
      'sudo',
      ['-n', SSL_HELPER_INSTALLED_PATH, domain, email],
      {
        shell: false,
        timeout: 120000,
        maxBuffer: 1024 * 1024,
      },
    );
    const combinedOutput = [stdout, stderr].filter(Boolean).join('\n').trim().slice(0, 2000);
    return {
      ok: true,
      status: 'ACTIVE',
      message: `تنظیمات Nginx و گواهی SSL با موفقیت برای https://${domain} صادر و فعال شد.`,
      output: combinedOutput,
    };
  } catch (err) {
    const e = err as Error & { stdout?: string; stderr?: string };
    const combined = [e.stderr, e.stdout, e.message].filter(Boolean).join('\n').trim().slice(0, 2000);

    // If sudo -n requires password, guide user to the one-time sudoers setup
    if (/a password is required|password is required|sudoers/i.test(combined)) {
      return {
        ok: false,
        status: 'MANUAL_SETUP_REQUIRED',
        message:
          'مجوز اجرای خودکار اسکریپت SSL بدون رمز sudo روی این سرور تنظیم نشده است. دستور راه‌اندازی یک‌باره زیر را روی اوبونتو اجرا کنید تا دکمه صدور خودکار فعال شود.',
        output: combined,
        manualCommand,
        oneTimeSetupCommand,
      };
    }

    return {
      ok: false,
      status: 'FAILED',
      message: 'اجرای خودکار Nginx / Certbot ناموفق بود. جزئیات خروجی سرور را بررسی کنید.',
      output: combined,
      manualCommand,
    };
  }
}
