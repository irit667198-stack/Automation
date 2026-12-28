export type DomainSslStatus = 'UNCONFIGURED' | 'ACTIVE' | 'MANUAL_SETUP_REQUIRED' | 'FAILED';

export interface DomainSslSettings {
  domain: string;
  useHttps: boolean;
  sslEmail: string;
  lastSslStatus: DomainSslStatus;
  lastSslMessage: string;
  lastSslUpdatedAt: string | null;
}

export const DEFAULT_DOMAIN_SSL_SETTINGS: DomainSslSettings = {
  domain: '',
  useHttps: true,
  sslEmail: '',
  lastSslStatus: 'UNCONFIGURED',
  lastSslMessage: '',
  lastSslUpdatedAt: null,
};

export interface DomainCheckResult {
  domain: string;
  dnsIps: string[];
  sslValid: boolean;
  sslIssuer: string | null;
  sslValidTo: string | null;
  daysRemaining: number | null;
  error: string | null;
  checkedAt: string;
}

export interface DomainProvisionResult {
  ok: boolean;
  status: DomainSslStatus;
  message: string;
  output?: string;
  manualCommand?: string;
  oneTimeSetupCommand?: string;
  settings: DomainSslSettings;
}

const DOMAIN_REGEX =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/;

export function normalizeDomainInput(raw: string): string {
  let cleaned = (raw || '').trim().toLowerCase();
  cleaned = cleaned.replace(/^https?:\/\//, '');
  cleaned = cleaned.split('/')[0] || '';
  cleaned = cleaned.split('?')[0] || '';
  cleaned = cleaned.split('#')[0] || '';
  cleaned = cleaned.replace(/:\d+$/, '');
  cleaned = cleaned.replace(/\.+$/, '');
  return cleaned;
}

export function isValidDomainName(domain: string): boolean {
  const value = (domain || '').trim().toLowerCase();
  if (!value) return false;
  if (value === 'localhost' || value.endsWith('.localhost') || value.endsWith('.local')) {
    return false;
  }
  // Reject IPv4 literals
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return false;
  return DOMAIN_REGEX.test(value);
}

export function isValidEmail(email: string): boolean {
  const value = (email || '').trim();
  if (!value || value.length > 160) return false;
  return EMAIL_REGEX.test(value);
}

export function isPrivateOrLoopbackIp(ip: string): boolean {
  const clean = (ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (clean.startsWith('::ffff:')) {
    const mapped = clean.slice('::ffff:'.length);
    if (mapped.includes('.')) return isPrivateOrLoopbackIp(mapped);
  }

  // IPv6 private/loopback/link-local
  if (clean.includes(':')) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('fe80:') || clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true;
    }
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
    return false;
  }

  // IPv4 validation
  const parts = clean.split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;

  const [a, b] = nums;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  return false;
}

export function buildPublicBaseUrl(domain: string, useHttps: boolean): string {
  const normalized = normalizeDomainInput(domain);
  if (!isValidDomainName(normalized)) return '';
  return `${useHttps ? 'https' : 'http'}://${normalized}`;
}

export const DEFAULT_PUBLIC_CUSTOMER_BASE_URL = 'https://auto.hotspotnet.ir';

function isPublicHostOrUrl(rawUrlOrHost: string): boolean {
  const normalized = normalizeDomainInput(rawUrlOrHost);
  if (!normalized) return false;
  if (normalized === 'localhost' || normalized.endsWith('.localhost') || normalized.endsWith('.local')) {
    return false;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(normalized)) {
    return !isPrivateOrLoopbackIp(normalized);
  }
  return isValidDomainName(normalized);
}

/**
 * Resolves the public URL used inside customer-facing SMS verification links.
 * Never leaks private LAN hosts (e.g. 192.168.6.13:3000) or localhost when
 * employees access the app internally.
 */
export function resolvePublicCustomerBaseUrl(input: {
  adminDomain?: string;
  adminUseHttps?: boolean;
  envBaseUrl?: string;
  requestProto?: string;
  requestHost?: string;
  fallbackBaseUrl?: string;
}): string {
  const fromAdmin = buildPublicBaseUrl(input.adminDomain || '', input.adminUseHttps !== false);
  if (fromAdmin) {
    return fromAdmin;
  }

  const envUrl = (input.envBaseUrl || '').trim().replace(/\/+$/, '');
  if (envUrl && isPublicHostOrUrl(envUrl)) {
    return envUrl;
  }

  const host = (input.requestHost || '').trim();
  if (host && isPublicHostOrUrl(host)) {
    const proto = input.requestProto === 'https' ? 'https' : 'http';
    return `${proto}://${host}`.replace(/\/+$/, '');
  }

  return (input.fallbackBaseUrl || DEFAULT_PUBLIC_CUSTOMER_BASE_URL).replace(/\/+$/, '');
}

export const SSL_HELPER_INSTALLED_PATH = '/usr/local/sbin/office-automation-ssl';

export function buildCertbotHelperCommand(domain: string, email: string): string {
  const safeDomain = normalizeDomainInput(domain);
  const safeEmail = (email || '').trim();
  if (!isValidDomainName(safeDomain) || !isValidEmail(safeEmail)) return '';
  return `sudo bash /var/www/office-automation/scripts/setup-domain-ssl.sh ${safeDomain} ${safeEmail}`;
}

export function buildOneTimeSudoSetupCommand(): string {
  return [
    'sudo install -m 0755 /var/www/office-automation/scripts/setup-domain-ssl.sh /usr/local/sbin/office-automation-ssl',
    'echo "$(whoami) ALL=(root) NOPASSWD: /usr/local/sbin/office-automation-ssl *" | sudo tee /etc/sudoers.d/office-automation-ssl > /dev/null',
    'sudo chmod 0440 /etc/sudoers.d/office-automation-ssl',
    'sudo visudo -cf /etc/sudoers.d/office-automation-ssl',
  ].join(' && \\\n');
}
