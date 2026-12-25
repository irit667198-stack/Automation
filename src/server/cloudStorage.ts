import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import {
  normalizeCloudPrefix,
  validateCloudUrl,
  type BackupSettings,
} from '../shared/backup.ts';
import { isPrivateOrLoopbackIp } from '../shared/domainSsl.ts';

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986Path(pathStr: string): string {
  return pathStr
    .split('/')
    .map((segment) =>
      encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`),
    )
    .join('/');
}

async function assertSafeRemoteHost(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  const validated = validateCloudUrl(rawUrl);
  if (!validated.ok || !validated.normalized) {
    return { ok: false, error: validated.error || 'آدرس سرور ابری نامعتبر است.' };
  }
  const url = new URL(validated.normalized);
  const host = url.hostname;

  // Reject direct private/loopback literals
  if (host.toLowerCase() === 'localhost' || isPrivateOrLoopbackIp(host)) {
    return { ok: false, error: 'آدرس سرور ابری نباید آدرس داخلی یا loopback باشد.' };
  }

  // If hostname is not a literal IPv4, resolve DNS and block private/metadata IPs
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    try {
      const addresses = await dns.resolve4(host);
      if (addresses.length > 0 && addresses.some((ip) => isPrivateOrLoopbackIp(ip))) {
        return { ok: false, error: 'دامنه مقصد ابری به آدرس داخلی/غیرعمومی اشاره می‌کند.' };
      }
    } catch {
      return { ok: false, error: 'امکان یافتن IP دامنه سرویس ابری (DNS) وجود ندارد.' };
    }
  }
  return { ok: true, url };
}

function buildS3Target(
  settings: BackupSettings,
  filename: string,
): { targetUrl: string; hostHeader: string; canonicalUri: string; cloudPath: string } | { error: string } {
  const bucket = (settings.s3Bucket || '').trim();
  if (!bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    return { error: 'نام Bucket سرویس S3 معتبر نیست.' };
  }
  const endpointCheck = validateCloudUrl(settings.s3Endpoint);
  if (!endpointCheck.ok || !endpointCheck.normalized) {
    return { error: endpointCheck.error || 'آدرس Endpoint سرویس S3 نامعتبر است.' };
  }
  const baseUrl = new URL(endpointCheck.normalized);
  const prefix = normalizeCloudPrefix(settings.s3Prefix);
  const objectKey = prefix ? `${prefix}/${filename}` : filename;
  const encodedKey = encodeRfc3986Path(objectKey);

  if (settings.s3ForcePathStyle) {
    const basePath = baseUrl.pathname.replace(/\/+$/, '');
    const canonicalUri = `${basePath}/${encodeURIComponent(bucket)}/${encodedKey}`;
    const targetUrl = `${baseUrl.protocol}//${baseUrl.host}${canonicalUri}`;
    return {
      targetUrl,
      hostHeader: baseUrl.host,
      canonicalUri,
      cloudPath: `s3://${bucket}/${objectKey}`,
    };
  }

  const hostHeader = `${bucket}.${baseUrl.host}`;
  const basePath = baseUrl.pathname.replace(/\/+$/, '');
  const canonicalUri = `${basePath}/${encodedKey}`;
  const targetUrl = `${baseUrl.protocol}//${hostHeader}${canonicalUri}`;
  return {
    targetUrl,
    hostHeader,
    canonicalUri,
    cloudPath: `s3://${bucket}/${objectKey}`,
  };
}

export async function uploadBackupToCloud(
  settings: BackupSettings,
  filename: string,
  payload: Buffer,
  contentType = 'application/gzip',
): Promise<{ status: 'SKIPPED' | 'UPLOADED' | 'FAILED'; cloudPath: string; message: string }> {
  if (settings.cloudProvider === 'NONE') {
    return {
      status: 'SKIPPED',
      cloudPath: '',
      message: 'آپلود ابری غیرفعال است.',
    };
  }

  if (settings.cloudProvider === 'S3_COMPATIBLE') {
    if (!settings.s3AccessKey.trim() || !settings.s3SecretKey.trim()) {
      return {
        status: 'FAILED',
        cloudPath: '',
        message: 'کلید دسترسی (Access Key) یا کلید محرمانه (Secret Key) سرویس S3 وارد نشده است.',
      };
    }

    const built = buildS3Target(settings, filename);
    if ('error' in built) {
      return { status: 'FAILED', cloudPath: '', message: built.error };
    }

    const safeCheck = await assertSafeRemoteHost(built.targetUrl);
    if (!safeCheck.ok) {
      return { status: 'FAILED', cloudPath: built.cloudPath, message: safeCheck.error };
    }

    const region = (settings.s3Region || 'us-east-1').trim() || 'us-east-1';
    const service = 's3';
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(payload);

    const canonicalHeaders =
      `content-type:${contentType}\n` +
      `host:${built.hostHeader}\n` +
      `x-amz-content-sha256:${payloadHash}\n` +
      `x-amz-date:${amzDate}\n`;
    const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

    const canonicalRequest = [
      'PUT',
      built.canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${settings.s3SecretKey.trim()}`, dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, service);
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const authorization =
      `AWS4-HMAC-SHA256 Credential=${settings.s3AccessKey.trim()}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    try {
      const response = await fetch(built.targetUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
          'x-amz-content-sha256': payloadHash,
          'x-amz-date': amzDate,
          Authorization: authorization,
        },
        body: new Uint8Array(payload),
        signal: AbortSignal.timeout(45000),
      });

      if (!response.ok) {
        const errBody = (await response.text()).slice(0, 300);
        return {
          status: 'FAILED',
          cloudPath: built.cloudPath,
          message: `خطای سرویس S3 (${response.status}): ${errBody || response.statusText}`,
        };
      }
      return {
        status: 'UPLOADED',
        cloudPath: built.cloudPath,
        message: 'فایل بکاپ با موفقیت در فضای ابری S3 آپلود شد.',
      };
    } catch (err) {
      return {
        status: 'FAILED',
        cloudPath: built.cloudPath,
        message: `خطا در ارتباط با سرویس S3: ${(err as Error).message}`,
      };
    }
  }

  if (settings.cloudProvider === 'WEBDAV') {
    const safeBase = await assertSafeRemoteHost(settings.webdavUrl);
    if (!safeBase.ok) {
      return { status: 'FAILED', cloudPath: '', message: safeBase.error };
    }
    if (!settings.webdavUsername.trim() || !settings.webdavPassword.trim()) {
      return {
        status: 'FAILED',
        cloudPath: '',
        message: 'نام کاربری یا رمز عبور WebDAV وارد نشده است.',
      };
    }

    const targetUrl = `${safeBase.url.toString().replace(/\/+$/, '')}/${encodeURIComponent(filename)}`;
    const basicAuth = Buffer.from(
      `${settings.webdavUsername.trim()}:${settings.webdavPassword.trim()}`,
    ).toString('base64');

    try {
      const response = await fetch(targetUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
          Authorization: `Basic ${basicAuth}`,
        },
        body: new Uint8Array(payload),
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) {
        const errBody = (await response.text()).slice(0, 300);
        return {
          status: 'FAILED',
          cloudPath: targetUrl,
          message: `خطای WebDAV (${response.status}): ${errBody || response.statusText}`,
        };
      }
      return {
        status: 'UPLOADED',
        cloudPath: targetUrl,
        message: 'فایل بکاپ با موفقیت روی WebDAV آپلود شد.',
      };
    } catch (err) {
      return {
        status: 'FAILED',
        cloudPath: targetUrl,
        message: `خطا در ارتباط با WebDAV: ${(err as Error).message}`,
      };
    }
  }

  return { status: 'SKIPPED', cloudPath: '', message: 'ارائه‌دهنده ابری نامشخص است.' };
}
