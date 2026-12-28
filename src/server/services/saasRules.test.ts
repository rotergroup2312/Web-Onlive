import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkPlanLimit,
  computeEffectivePermissions,
  computeSubscriptionEndDate,
  evaluateSubscriptionLifecycle,
  extendEndDate,
  hasEffectivePermission,
  isMutatingPermissionCode,
  sanitizeAuditValue,
} from './saasRules';
import {
  buildOtpAuthUri,
  computeTotpCode,
  createTwoFactorChallengeToken,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
  verifyTwoFactorChallengeToken,
} from '../security/totp';

test('effective permissions enforce SuperAdmin *, Admin (Plan \\ DENY), User ((Plan \\ DENY) ∩ Role)', () => {
  assert.deepEqual(
    computeEffectivePermissions({
      role: 'SuperAdmin',
      planCodes: [],
      overrideDenyCodes: ['crm:customers:view'],
      roleCodes: [],
    }),
    ['*']
  );

  assert.deepEqual(
    computeEffectivePermissions({
      role: 'Admin',
      planCodes: ['crm:customers:view', 'crm:customers:delete', 'admin:audit_logs:export'],
      overrideDenyCodes: ['admin:audit_logs:export'],
      roleCodes: [],
    }),
    ['crm:customers:delete', 'crm:customers:view']
  );

  // User role requests a permission NOT in plan or denied by SuperAdmin -> MUST be excluded
  assert.deepEqual(
    computeEffectivePermissions({
      role: 'User',
      planCodes: ['crm:customers:view', 'crm:customers:edit', 'admin:audit_logs:export'],
      overrideDenyCodes: ['admin:audit_logs:export'],
      roleCodes: [
        'crm:customers:view',
        'crm:customers:delete',
        'admin:audit_logs:export',
      ],
    }),
    ['crm:customers:view']
  );

  assert.equal(hasEffectivePermission(['*'], 'any:screen:delete'), true);
  assert.equal(hasEffectivePermission(['crm:customers:view'], 'crm:customers:delete'), false);
  assert.equal(isMutatingPermissionCode('crm:customers:view'), false);
  assert.equal(isMutatingPermissionCode('crm:customers:export'), false);
  assert.equal(isMutatingPermissionCode('crm:customers:print'), false);
  assert.equal(isMutatingPermissionCode('crm:customers:create'), true);
  assert.equal(isMutatingPermissionCode('site:websites:custom:publish'), true);
});

test('subscription lifecycle computes 7/3/1 day alerts, 7-day grace period, and read-only transition', () => {
  const now = new Date('2026-06-01T12:00:00Z');
  const dayMs = 24 * 60 * 60 * 1000;

  assert.equal(
    evaluateSubscriptionLifecycle(
      { status: 'ACTIVE', endsAt: new Date(now.getTime() + 7 * dayMs), trialEndsAt: null, suspendedAt: null },
      now
    ).alertType,
    'SUBSCRIPTION_EXPIRING_7D'
  );
  assert.equal(
    evaluateSubscriptionLifecycle(
      { status: 'ACTIVE', endsAt: new Date(now.getTime() + 3 * dayMs), trialEndsAt: null, suspendedAt: null },
      now
    ).alertType,
    'SUBSCRIPTION_EXPIRING_3D'
  );
  assert.equal(
    evaluateSubscriptionLifecycle(
      { status: 'ACTIVE', endsAt: new Date(now.getTime() + 1 * dayMs), trialEndsAt: null, suspendedAt: null },
      now
    ).alertType,
    'SUBSCRIPTION_EXPIRING_1D'
  );

  // Expired 2 days ago -> inside 7-day GRACE period (still writable)
  const grace = evaluateSubscriptionLifecycle(
    { status: 'ACTIVE', endsAt: new Date(now.getTime() - 2 * dayMs), trialEndsAt: null, suspendedAt: null },
    now
  );
  assert.equal(grace.status, 'GRACE');
  assert.equal(grace.readOnly, false);
  assert.equal(grace.graceDaysRemaining, 5);
  assert.equal(grace.alertType, 'SUBSCRIPTION_GRACE');

  // Expired 8 days ago -> past 7-day grace -> READ_ONLY
  const readOnly = evaluateSubscriptionLifecycle(
    { status: 'ACTIVE', endsAt: new Date(now.getTime() - 8 * dayMs), trialEndsAt: null, suspendedAt: null },
    now
  );
  assert.equal(readOnly.status, 'READ_ONLY');
  assert.equal(readOnly.readOnly, true);
  assert.equal(readOnly.alertType, 'SUBSCRIPTION_READ_ONLY');

  // Unlimited plan
  assert.equal(computeSubscriptionEndDate(now, 'UNLIMITED', 0), null);
  const extended = extendEndDate(null, 'MONTH', 1, now);
  assert.ok(extended.getTime() > now.getTime());
});

test('plan limits block additions at or above limit (including after downgrade)', () => {
  const ok = checkPlanLimit('users', 4, 5, 1);
  assert.equal(ok.allowed, true);

  const atLimit = checkPlanLimit('users', 5, 5, 1);
  assert.equal(atLimit.allowed, false);
  assert.equal(atLimit.code, 'PLAN_LIMIT_REACHED');

  // Downgrade scenario: 10 existing users, new plan max is 5
  const downgraded = checkPlanLimit('users', 10, 5, 1);
  assert.equal(downgraded.allowed, false);
  assert.ok(downgraded.message.includes('10 / 5'));

  // Zero limit blocks creation
  const zeroOrg = checkPlanLimit('organizations', 0, 0, 1);
  assert.equal(zeroOrg.allowed, false);
  assert.equal(zeroOrg.code, 'PLAN_LIMIT_REACHED');
  assert.ok(zeroOrg.message.includes('0'));

  // Negative (-1) means unlimited
  const unlimitedOrg = checkPlanLimit('organizations', 999, -1, 1);
  assert.equal(unlimitedOrg.allowed, true);
  assert.equal(unlimitedOrg.code, 'OK');
  assert.equal(unlimitedOrg.max, -1);

  const unlimitedSite = checkPlanLimit('websites', 500, -1, 1);
  assert.equal(unlimitedSite.allowed, true);
});

test('audit sanitizer redacts passwords, tokens, and secrets', () => {
  const clean = sanitizeAuditValue({
    email: 'admin@example.az',
    password: 'SecretPassword123',
    nested: { apiKey: 'sk-123456', recoveryCodes: ['AA-BB'] },
  }) as Record<string, unknown>;
  assert.equal(clean.email, 'admin@example.az');
  assert.equal(clean.password, '[REDACTED]');
  assert.equal((clean.nested as Record<string, unknown>).apiKey, '[REDACTED]');
  assert.equal((clean.nested as Record<string, unknown>).recoveryCodes, '[REDACTED]');
});

test('TOTP 2FA secret, verification, recovery codes, and challenge token work reliably', () => {
  const secret = generateTotpSecret();
  const nowMs = 1_700_000_000_000;
  const code = computeTotpCode(secret, nowMs);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code, nowMs), true);
  assert.equal(verifyTotpCode(secret, '000000', nowMs), code === '000000');

  const uri = buildOtpAuthUri({ issuer: 'Web Onlive', accountEmail: 'a@b.az', secret });
  assert.ok(uri.startsWith('otpauth://totp/'));

  const recovery = generateRecoveryCodes(8);
  assert.equal(recovery.length, 8);
  assert.notEqual(hashRecoveryCode(recovery[0]), recovery[0]);

  const challenge = createTwoFactorChallengeToken('usr_123', nowMs);
  assert.equal(verifyTwoFactorChallengeToken(challenge, nowMs + 1000)?.userId, 'usr_123');
  assert.equal(verifyTwoFactorChallengeToken(challenge, nowMs + 10 * 60 * 1000), null);
  assert.equal(verifyTwoFactorChallengeToken(`${challenge}x`, nowMs + 1000), null);
});
