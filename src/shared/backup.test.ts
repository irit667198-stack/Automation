import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BACKUP_SETTINGS,
  evaluateScheduledBackupSlot,
  isValidTimeSlot,
  normalizeScheduleTimes,
  sanitizeBackupFilename,
  toPublicBackupSettings,
  validateCloudUrl,
} from './backup';
import { canTakeBackups, getDefaultPermissionsForRole } from './workflow';

test('canTakeBackups allows admin and users with manageBackups permission only', () => {
  assert.equal(
    canTakeBackups({ role: 'ADMIN', isActive: true, permissions: getDefaultPermissionsForRole('ADMIN') }),
    true,
  );
  assert.equal(
    canTakeBackups({ role: 'SALES_REP', isActive: true, permissions: getDefaultPermissionsForRole('SALES_REP') }),
    false,
  );
  assert.equal(
    canTakeBackups({
      role: 'FINANCE',
      isActive: true,
      permissions: { ...getDefaultPermissionsForRole('FINANCE'), manageBackups: true },
    }),
    true,
  );
  assert.equal(
    canTakeBackups({
      role: 'FINANCE',
      isActive: false,
      permissions: { ...getDefaultPermissionsForRole('FINANCE'), manageBackups: true },
    }),
    false,
  );
});

test('schedule time validation and duplicate-safe slot evaluation work cleanly', () => {
  assert.equal(isValidTimeSlot('02:00'), true);
  assert.equal(isValidTimeSlot('23:59'), true);
  assert.equal(isValidTimeSlot('24:00'), false);
  assert.equal(isValidTimeSlot('9:5'), false);

  assert.deepEqual(normalizeScheduleTimes(['14:00', '02:00', '14:00', 'invalid']), ['02:00', '14:00']);

  const utcTime = new Date('2026-12-24T02:00:15.000Z');
  const first = evaluateScheduledBackupSlot(utcTime, {
    autoEnabled: true,
    scheduleTimes: ['02:00'],
    timezone: 'UTC',
    lastScheduledSlot: null,
    saveLocal: true,
    cloudProvider: 'NONE',
  });
  assert.equal(first.shouldRun, true);
  assert.equal(first.slotKey, '2026-12-24 02:00 UTC');

  const second = evaluateScheduledBackupSlot(utcTime, {
    autoEnabled: true,
    scheduleTimes: ['02:00'],
    timezone: 'UTC',
    lastScheduledSlot: first.slotKey,
    saveLocal: true,
    cloudProvider: 'NONE',
  });
  assert.equal(second.shouldRun, false);

  const disabled = evaluateScheduledBackupSlot(utcTime, {
    autoEnabled: false,
    scheduleTimes: ['02:00'],
    timezone: 'UTC',
    lastScheduledSlot: null,
    saveLocal: true,
    cloudProvider: 'NONE',
  });
  assert.equal(disabled.shouldRun, false);
});

test('toPublicBackupSettings masks secrets and sanitizeBackupFilename prevents path traversal', () => {
  const pub = toPublicBackupSettings({
    ...DEFAULT_BACKUP_SETTINGS,
    s3SecretKey: 'super-secret-key',
    webdavPassword: 'secret-password',
  });
  assert.equal(pub.s3SecretKeySet, true);
  assert.equal(pub.webdavPasswordSet, true);
  assert.equal('s3SecretKey' in pub, false);
  assert.equal('webdavPassword' in pub, false);

  assert.equal(sanitizeBackupFilename('backup-20261224-020000-ab12cd.json.gz'), 'backup-20261224-020000-ab12cd.json.gz');
  assert.equal(sanitizeBackupFilename('../secret.json.gz'), null);
  assert.equal(sanitizeBackupFilename('backup-1/evil.json.gz'), null);
  assert.equal(sanitizeBackupFilename('app.db'), null);

  assert.equal(validateCloudUrl('https://s3.ir-thr-at1.arvanstorage.ir/').normalized, 'https://s3.ir-thr-at1.arvanstorage.ir');
  assert.equal(validateCloudUrl('ftp://example.com').ok, false);
});
