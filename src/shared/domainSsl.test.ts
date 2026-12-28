import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCertbotHelperCommand,
  buildPublicBaseUrl,
  isPrivateOrLoopbackIp,
  isValidDomainName,
  isValidEmail,
  normalizeDomainInput,
  resolvePublicCustomerBaseUrl,
} from './domainSsl';

test('normalizeDomainInput cleans protocol, paths, ports, and trailing slashes', () => {
  assert.equal(normalizeDomainInput('  HTTPS://Auto.HotspotNet.ir/verify-invoice/abc  '), 'auto.hotspotnet.ir');
  assert.equal(normalizeDomainInput('http://example.com:8080/'), 'example.com');
  assert.equal(normalizeDomainInput('auto.hotspotnet.ir.'), 'auto.hotspotnet.ir');
});

test('isValidDomainName strictly allows valid public hostnames and rejects injection or local hosts', () => {
  assert.equal(isValidDomainName('auto.hotspotnet.ir'), true);
  assert.equal(isValidDomainName('sub-1.example.co.ir'), true);
  assert.equal(isValidDomainName('localhost'), false);
  assert.equal(isValidDomainName('app.local'), false);
  assert.equal(isValidDomainName('127.0.0.1'), false);
  assert.equal(isValidDomainName('185.131.30.25'), false);
  assert.equal(isValidDomainName('example.com; rm -rf /'), false);
  assert.equal(isValidDomainName('example.com && whoami'), false);
  assert.equal(isValidDomainName('*.example.com'), false);
  assert.equal(isValidDomainName('singlelabel'), false);
});

test('isValidEmail validates basic email format cleanly', () => {
  assert.equal(isValidEmail('admin@hotspotnet.ir'), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail('a@b;whoami.com'), false);
});

test('isPrivateOrLoopbackIp blocks private, loopback, link-local, and metadata addresses', () => {
  assert.equal(isPrivateOrLoopbackIp('127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackIp('10.0.0.5'), true);
  assert.equal(isPrivateOrLoopbackIp('172.16.1.1'), true);
  assert.equal(isPrivateOrLoopbackIp('172.31.255.254'), true);
  assert.equal(isPrivateOrLoopbackIp('192.168.6.13'), true);
  assert.equal(isPrivateOrLoopbackIp('169.254.169.254'), true);
  assert.equal(isPrivateOrLoopbackIp('::1'), true);
  assert.equal(isPrivateOrLoopbackIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackIp('fc00::1'), true);
  assert.equal(isPrivateOrLoopbackIp('fe80::1'), true);

  // Public IPs must be allowed
  assert.equal(isPrivateOrLoopbackIp('185.131.30.25'), false);
  assert.equal(isPrivateOrLoopbackIp('172.32.0.1'), false);
  assert.equal(isPrivateOrLoopbackIp('8.8.8.8'), false);
});

test('buildPublicBaseUrl and buildCertbotHelperCommand validate inputs before building strings', () => {
  assert.equal(buildPublicBaseUrl('https://Auto.HotspotNet.ir/', true), 'https://auto.hotspotnet.ir');
  assert.equal(buildPublicBaseUrl('auto.hotspotnet.ir', false), 'http://auto.hotspotnet.ir');
  assert.equal(buildPublicBaseUrl('localhost', true), '');
  assert.equal(
    buildCertbotHelperCommand('auto.hotspotnet.ir', 'admin@hotspotnet.ir'),
    'sudo bash /var/www/office-automation/scripts/setup-domain-ssl.sh auto.hotspotnet.ir admin@hotspotnet.ir',
  );
  assert.equal(buildCertbotHelperCommand('bad;cmd', 'admin@hotspotnet.ir'), '');
});

test('resolvePublicCustomerBaseUrl never emits LAN or localhost URLs for customer SMS links', () => {
  // Configured admin domain always wins, even if request came from local LAN IP
  assert.equal(
    resolvePublicCustomerBaseUrl({
      adminDomain: 'auto.hotspotnet.ir',
      adminUseHttps: true,
      requestProto: 'http',
      requestHost: '192.168.6.13:3000',
    }),
    'https://auto.hotspotnet.ir',
  );

  // Without admin domain, LAN host falls back to public fallback domain
  assert.equal(
    resolvePublicCustomerBaseUrl({
      adminDomain: '',
      envBaseUrl: 'http://192.168.6.12:3000',
      requestProto: 'http',
      requestHost: '192.168.6.13:3000',
    }),
    'https://auto.hotspotnet.ir',
  );

  // Localhost also falls back to public domain
  assert.equal(
    resolvePublicCustomerBaseUrl({
      requestProto: 'http',
      requestHost: 'localhost:3000',
    }),
    'https://auto.hotspotnet.ir',
  );

  // Valid public envBaseUrl is honored when admin domain is blank
  assert.equal(
    resolvePublicCustomerBaseUrl({
      envBaseUrl: 'https://portal.example.ir/',
      requestProto: 'http',
      requestHost: '192.168.6.13:3000',
    }),
    'https://portal.example.ir',
  );

  // Valid external requestHost is honored when no admin domain or env URL is set
  assert.equal(
    resolvePublicCustomerBaseUrl({
      requestProto: 'https',
      requestHost: 'auto.hotspotnet.ir',
    }),
    'https://auto.hotspotnet.ir',
  );
});

