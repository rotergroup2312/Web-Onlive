import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test, { after, before } from 'node:test';

// Force an isolated temporary SQLite database before Prisma is imported
const tempDbPath = path.resolve(process.cwd(), 'prisma', 'test-stage7.db');
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes('test-stage7.db')) {
  process.env.DATABASE_URL = `file:${tempDbPath}`;
}

import { createApiApp } from '../app';
import { prisma } from '../db/prisma';
import { bootstrapDatabase } from '../db/bootstrap';
import { computeTotpCode } from '../security/totp';
import { runSubscriptionLifecycleCheck } from './subscriptionScheduler';

let server: http.Server;
let baseUrl: string;

interface ApiResult<T = Record<string, unknown>> {
  status: number;
  body: T;
}

async function api<T = Record<string, unknown>>(
  method: string,
  urlPath: string,
  opts: { token?: string; body?: unknown } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
  }
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, body: parsed as T };
}

before(async () => {
  await bootstrapDatabase();
  const app = createApiApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await prisma.$disconnect();
  for (const suffix of ['', '-journal', '-shm', '-wal']) {
    const file = `${tempDbPath}${suffix}`;
    if (fs.existsSync(file)) {
      fs.rmSync(file, { force: true });
    }
  }
});

test('full end-to-end SaaS RBAC, cross-tenant isolation, limits, lifecycle, 2FA, and audit sanitization', async () => {
  // 1. Public registration MUST be removed (404)
  const regRes = await api('POST', '/api/auth/register', {
    body: { email: 'hacker@evil.test', password: 'Password123!', fullName: 'Hacker' },
  });
  assert.equal(regRes.status, 404);

  // 2. Unauthenticated access to SuperAdmin & Tenant APIs MUST return 401
  assert.equal((await api('GET', '/api/superadmin/plans')).status, 401);
  assert.equal((await api('GET', '/api/tenant/roles')).status, 401);
  assert.equal((await api('GET', '/api/notifications')).status, 401);

  // 3. One-time SuperAdmin bootstrap succeeds once, second attempt blocked with 403
  const superPwd = 'SuperPass#2026!';
  const boot1 = await api<{ token: string; user: { id: string; role: string } }>(
    'POST',
    '/api/auth/bootstrap',
    {
      body: {
        fullName: 'Platform SuperAdmin',
        companyName: 'Web Onlive HQ',
        email: 'super@stage7.test',
        password: superPwd,
      },
    }
  );
  assert.equal(boot1.status, 201);
  assert.equal(boot1.body.user.role, 'SuperAdmin');
  const superToken = boot1.body.token;
  assert.ok(superToken.length >= 32);

  const boot2 = await api('POST', '/api/auth/bootstrap', {
    body: {
      fullName: 'Duplicate SuperAdmin',
      companyName: 'Evil HQ',
      email: 'dup@stage7.test',
      password: superPwd,
    },
  });
  assert.equal(boot2.status, 403);

  // 4. SuperAdmin fetches dynamic Permission Catalog and creates a custom plan
  const catalogRes = await api<{ items: Array<{ id: string; code: string }> }>(
    'GET',
    '/api/superadmin/permissions',
    { token: superToken }
  );
  assert.equal(catalogRes.status, 200);
  const byCode = new Map(catalogRes.body.items.map((p) => [p.code, p.id]));
  assert.ok(byCode.has('admin:roles:view'));
  assert.ok(byCode.has('admin:roles:create'));
  assert.ok(byCode.has('admin:users:create'));
  assert.ok(byCode.has('admin:users:delete'));
  assert.ok(byCode.has('crm:customers:view'));
  assert.ok(byCode.has('crm:customers:delete'));

  const planPermCodes = [
    'admin:subscription:view',
    'admin:roles:view',
    'admin:roles:create',
    'admin:roles:edit',
    'admin:roles:delete',
    'admin:roles:custom:clone',
    'admin:users:view',
    'admin:users:create',
    'admin:users:edit',
    'admin:users:delete',
    'admin:users:custom:reset_password',
    'admin:audit_logs:view',
    'crm:customers:view',
    'crm:customers:create',
    'site:organizations:view',
    'site:organizations:create',
    'site:organizations:edit',
    'site:organizations:delete',
    'site:websites:view',
    'site:websites:create',
    'site:websites:edit',
    'site:websites:delete',
  ];
  const createPlanRes = await api<{ plan: { id: string; code: string } }>(
    'POST',
    '/api/superadmin/plans',
    {
      token: superToken,
      body: {
        code: 'stage7-custom',
        name: 'Stage 7 Plan',
        description: 'Isolated integration test plan',
        price: 49,
        currency: 'AZN',
        durationUnit: 'MONTH',
        durationValue: 1,
        trialDays: 0,
        maxOrganizations: 2,
        maxWebsites: 3,
        maxUsers: 2,
        maxStorageMb: 500,
        permissionIds: planPermCodes.map((c) => byCode.get(c)!),
      },
    }
  );
  assert.equal(createPlanRes.status, 201);
  const planId = createPlanRes.body.plan.id;

  // Clone plan check
  const clonePlanRes = await api<{ plan: { id: string; isActive: boolean } }>(
    'POST',
    `/api/superadmin/plans/${planId}/clone`,
    { token: superToken }
  );
  assert.equal(clonePlanRes.status, 201);
  assert.notEqual(clonePlanRes.body.plan.id, planId);

  // 5. Create Tenant A (Admin A) and Tenant B (Admin B)
  const adminAPwd = 'AdminAPass#2026!';
  const tenantARes = await api<{ tenant: { id: string; permissionsVersion: number } }>(
    'POST',
    '/api/superadmin/tenants',
    {
      token: superToken,
      body: {
        tenantName: 'Tenant Alpha',
        adminFullName: 'Admin Alpha',
        adminEmail: 'admin-a@stage7.test',
        adminPassword: adminAPwd,
        planId,
        useTrial: false,
      },
    }
  );
  assert.equal(tenantARes.status, 201);
  const tenantAId = tenantARes.body.tenant.id;
  const initialPermVersionA = tenantARes.body.tenant.permissionsVersion;

  const adminBPwd = 'AdminBPass#2026!';
  const tenantBRes = await api<{ tenant: { id: string } }>(
    'POST',
    '/api/superadmin/tenants',
    {
      token: superToken,
      body: {
        tenantName: 'Tenant Beta',
        adminFullName: 'Admin Beta',
        adminEmail: 'admin-b@stage7.test',
        adminPassword: adminBPwd,
        planId,
        useTrial: false,
      },
    }
  );
  assert.equal(tenantBRes.status, 201);

  const loginA = await api<{ token: string }>('POST', '/api/auth/login', {
    body: { email: 'admin-a@stage7.test', password: adminAPwd },
  });
  assert.equal(loginA.status, 200);
  const adminAToken = loginA.body.token;

  const loginB = await api<{ token: string }>('POST', '/api/auth/login', {
    body: { email: 'admin-b@stage7.test', password: adminBPwd },
  });
  assert.equal(loginB.status, 200);
  const adminBToken = loginB.body.token;

  // Admin A MUST NOT access /api/superadmin/*
  assert.equal((await api('GET', '/api/superadmin/tenants', { token: adminAToken })).status, 403);

  // 6. Admin A attempts privilege escalation (permission NOT in plan: crm:customers:delete)
  const escalationRes = await api('POST', '/api/tenant/roles', {
    token: adminAToken,
    body: {
      name: 'Escalated Role',
      description: 'Tries to grant out-of-plan permission',
      permissionIds: [byCode.get('crm:customers:view')!, byCode.get('crm:customers:delete')!],
    },
  });
  assert.equal(escalationRes.status, 403);

  // Admin A creates valid Role A & User A; Admin B creates Role B & User B
  const roleARes = await api<{ role: { id: string } }>('POST', '/api/tenant/roles', {
    token: adminAToken,
    body: {
      name: 'Viewer Alpha',
      description: 'Read-only CRM',
      permissionIds: [byCode.get('crm:customers:view')!],
    },
  });
  assert.equal(roleARes.status, 201);
  const roleAId = roleARes.body.role.id;

  const roleBRes = await api<{ role: { id: string } }>('POST', '/api/tenant/roles', {
    token: adminBToken,
    body: {
      name: 'Viewer Beta',
      description: 'Beta secret role',
      permissionIds: [byCode.get('crm:customers:view')!],
    },
  });
  assert.equal(roleBRes.status, 201);
  const roleBId = roleBRes.body.role.id;

  const userAPwd = 'UserAPass#2026!';
  const userARes = await api<{ user: { id: string } }>('POST', '/api/tenant/users', {
    token: adminAToken,
    body: {
      fullName: 'User Alpha',
      email: 'user-a@stage7.test',
      password: userAPwd,
      title: 'Operator',
      tenantRoleId: roleAId,
    },
  });
  assert.equal(userARes.status, 201);
  const userAId = userARes.body.user.id;

  const userBRes = await api<{ user: { id: string } }>('POST', '/api/tenant/users', {
    token: adminBToken,
    body: {
      fullName: 'User Beta',
      email: 'user-b@stage7.test',
      password: 'UserBPass#2026!',
      title: 'Operator',
      tenantRoleId: roleBId,
    },
  });
  assert.equal(userBRes.status, 201);
  const userBId = userBRes.body.user.id;

  // 7. Strict cross-tenant isolation: Admin A cannot see, edit, delete, or reset Beta's role/user
  const listRolesA = await api<{ items: Array<{ id: string }> }>('GET', '/api/tenant/roles', {
    token: adminAToken,
  });
  assert.equal(listRolesA.body.items.some((r) => r.id === roleBId), false);
  assert.equal(
    (await api('GET', `/api/tenant/roles/${roleBId}`, { token: adminAToken })).status,
    404
  );
  assert.equal(
    (await api('DELETE', `/api/tenant/roles/${roleBId}`, { token: adminAToken })).status,
    404
  );

  const listUsersA = await api<{ items: Array<{ id: string }> }>('GET', '/api/tenant/users', {
    token: adminAToken,
  });
  assert.equal(listUsersA.body.items.some((u) => u.id === userBId), false);
  assert.equal(
    (await api('GET', `/api/tenant/users/${userBId}`, { token: adminAToken })).status,
    404
  );
  assert.equal(
    (await api('PUT', `/api/tenant/users/${userBId}`, {
      token: adminAToken,
      body: { fullName: 'Hacked Name' },
    })).status,
    404
  );
  assert.equal(
    (await api('DELETE', `/api/tenant/users/${userBId}`, { token: adminAToken })).status,
    404
  );

  // Admin A audit logs MUST NOT contain Beta records
  const auditA = await api<{ items: Array<{ tenantId: string | null }> }>(
    'GET',
    '/api/tenant/audit-logs',
    { token: adminAToken }
  );
  assert.equal(auditA.status, 200);
  assert.ok(auditA.body.items.every((row) => row.tenantId === tenantAId));

  // User A effective permissions check & blocking from admin endpoints
  const loginUserA = await api<{ token: string }>('POST', '/api/auth/login', {
    body: { email: 'user-a@stage7.test', password: userAPwd },
  });
  assert.equal(loginUserA.status, 200);
  const userAToken = loginUserA.body.token;
  const userAMe = await api<{ effectivePermissions: string[] }>('GET', '/api/auth/me', {
    token: userAToken,
  });
  assert.deepEqual(userAMe.body.effectivePermissions, ['crm:customers:view']);
  assert.equal((await api('GET', '/api/tenant/users', { token: userAToken })).status, 403);
  assert.equal((await api('POST', '/api/tenant/roles', {
    token: userAToken,
    body: { name: 'Self', permissionIds: [] },
  })).status, 403);

  // 8. Per-Admin DENY override propagates immediately & blocks granting denied perm
  const overrideRes = await api<{ tenant: { permissionsVersion: number } }>(
    'PUT',
    `/api/superadmin/tenants/${tenantAId}/overrides`,
    {
      token: superToken,
      body: {
        overrides: [
          { permissionId: byCode.get('admin:users:delete')!, reason: 'Security policy' },
        ],
      },
    }
  );
  assert.equal(overrideRes.status, 200);
  assert.ok(overrideRes.body.tenant.permissionsVersion > initialPermVersionA);

  // Admin A now CANNOT delete User A because SuperAdmin denied admin:users:delete
  assert.equal(
    (await api('DELETE', `/api/tenant/users/${userAId}`, { token: adminAToken })).status,
    403
  );
  // Admin A CANNOT assign the denied permission to a role
  const deniedAssign = await api('POST', '/api/tenant/roles', {
    token: adminAToken,
    body: {
      name: 'Bypass Attempt',
      permissionIds: [byCode.get('admin:users:delete')!],
    },
  });
  assert.equal(deniedAssign.status, 403);

  // 9. Plan limit enforcement & downgrade preserves existing data
  // maxUsers counts staff users (excluding the Admin account). With maxUsers = 2:
  // User A is #1 -> #2 succeeds, #3 fails with 403 PLAN_LIMIT_REACHED.
  const secondStaff = await api<{ user: { id: string } }>('POST', '/api/tenant/users', {
    token: adminAToken,
    body: {
      fullName: 'Staff Two',
      email: 'staff2@stage7.test',
      password: 'Staff2Pass#2026!',
      tenantRoleId: roleAId,
    },
  });
  assert.equal(secondStaff.status, 201);

  const overLimit = await api<{ error?: string }>('POST', '/api/tenant/users', {
    token: adminAToken,
    body: {
      fullName: 'Extra User',
      email: 'extra@stage7.test',
      password: 'ExtraPass#2026!',
      tenantRoleId: roleAId,
    },
  });
  assert.equal(overLimit.status, 403);
  assert.equal(overLimit.body.error, 'PLAN_LIMIT_REACHED');

  // Downgrade plan maxUsers to 1 -> existing users (Admin + 2 staff = 3) MUST stay intact
  const downgradeRes = await api('PUT', `/api/superadmin/plans/${planId}`, {
    token: superToken,
    body: { maxUsers: 1 },
  });
  assert.equal(downgradeRes.status, 200);
  const afterDowngradeUsers = await api<{ items: Array<{ id: string }> }>(
    'GET',
    '/api/tenant/users',
    { token: adminAToken }
  );
  assert.equal(afterDowngradeUsers.status, 200);
  assert.equal(afterDowngradeUsers.body.items.length, 3); // Existing users preserved!
  const createAfterDowngrade = await api<{ error?: string }>('POST', '/api/tenant/users', {
    token: adminAToken,
    body: {
      fullName: 'Extra User 2',
      email: 'extra2@stage7.test',
      password: 'ExtraPass#2026!',
      tenantRoleId: roleAId,
    },
  });
  assert.equal(createAfterDowngrade.status, 403);
  assert.equal(createAfterDowngrade.body.error, 'PLAN_LIMIT_REACHED');

  // 9b. Organization & Website creation limits (maxOrganizations=2, maxWebsites=3)
  const initialOrgsRes = await api<{
    items: Array<{ id: string; websites: Array<{ id: string }> }>;
    usage: { organizations: number; websites: number };
    limits: { maxOrganizations: number; maxWebsites: number };
  }>('GET', '/api/tenant/organizations', { token: adminAToken });
  assert.equal(initialOrgsRes.status, 200);
  const startOrgs = initialOrgsRes.body.usage.organizations;
  const startSites = initialOrgsRes.body.usage.websites;
  assert.equal(startOrgs, 1);

  const org1 = await api<{ organization: { id: string; websites: Array<{ id: string }> } }>(
    'POST',
    '/api/tenant/organizations',
    {
      token: adminAToken,
      body: {
        name: 'Alpha Org 1',
        city: 'Bakı',
        createInitialWebsite: true,
        initialSiteDomain: 'alpha1.az',
      },
    }
  );
  assert.equal(org1.status, 201, `org1 failed: ${JSON.stringify(org1.body)}`);
  const org1Id = org1.body.organization.id;

  // 3rd org exceeds maxOrganizations=2 -> 403 PLAN_LIMIT_REACHED
  const orgOverLimit = await api<{ error?: string }>('POST', '/api/tenant/organizations', {
    token: adminAToken,
    body: { name: 'Alpha Org Over Limit', createInitialWebsite: false },
  });
  assert.equal(orgOverLimit.status, 403);
  assert.equal(orgOverLimit.body.error, 'PLAN_LIMIT_REACHED');

  // Fill remaining website quota up to maxWebsites=3
  const usedSitesNow = startSites + 1;
  const sitesToCreate = Math.max(0, 3 - usedSitesNow);
  for (let i = 0; i < sitesToCreate; i++) {
    const extraSite = await api<{ website: { id: string } }>('POST', '/api/tenant/websites', {
      token: adminAToken,
      body: { organizationId: org1Id, name: `alpha-extra-${i}.az`, domain: `alpha-extra-${i}.az` },
    });
    assert.equal(extraSite.status, 201);
  }

  // Next website exceeds maxWebsites=3 -> 403 PLAN_LIMIT_REACHED
  const siteOverLimit = await api<{ error?: string }>('POST', '/api/tenant/websites', {
    token: adminAToken,
    body: { organizationId: org1Id, name: 'alpha-over.az', domain: 'alpha-over.az' },
  });
  assert.equal(siteOverLimit.status, 403);
  assert.equal(siteOverLimit.body.error, 'PLAN_LIMIT_REACHED');

  // Cross-tenant isolation: Admin B CANNOT create a website inside Admin A's organization or delete it
  const crossSite = await api('POST', '/api/tenant/websites', {
    token: adminBToken,
    body: { organizationId: org1Id, name: 'evil.az', domain: 'evil.az' },
  });
  assert.equal(crossSite.status, 404);
  assert.equal(
    (await api('DELETE', `/api/tenant/organizations/${org1Id}`, { token: adminBToken })).status,
    404
  );

  // Unlimited (-1) allows creating beyond previous caps immediately
  const unlimitedRes = await api('PUT', `/api/superadmin/plans/${planId}`, {
    token: superToken,
    body: { maxOrganizations: -1, maxWebsites: -1 },
  });
  assert.equal(unlimitedRes.status, 200);
  const orgUnlimited = await api<{ organization: { id: string } }>(
    'POST',
    '/api/tenant/organizations',
    {
      token: adminAToken,
      body: { name: 'Alpha Org Unlimited', createInitialWebsite: true, initialSiteDomain: 'unl.az' },
    }
  );
  assert.equal(orgUnlimited.status, 201);

  // Set limits to 0 -> existing orgs remain, new creation blocked
  const zeroRes = await api('PUT', `/api/superadmin/plans/${planId}`, {
    token: superToken,
    body: { maxOrganizations: 0, maxWebsites: 0 },
  });
  assert.equal(zeroRes.status, 200);
  const blockedZero = await api<{ error?: string }>('POST', '/api/tenant/organizations', {
    token: adminAToken,
    body: { name: 'Blocked Zero', createInitialWebsite: false },
  });
  assert.equal(blockedZero.status, 403);
  assert.equal(blockedZero.body.error, 'PLAN_LIMIT_REACHED');

  // 10. Expiration notifications (7/3/1 days idempotent), 7-day GRACE, and READ_ONLY mode
  const subA = await prisma.adminSubscription.findFirstOrThrow({
    where: { tenantId: tenantAId, isCurrent: true },
  });
  const baseNow = new Date();
  const dayMs = 24 * 60 * 60 * 1000;

  for (const days of [7, 3, 1]) {
    await prisma.adminSubscription.update({
      where: { id: subA.id },
      data: { endsAt: new Date(baseNow.getTime() + days * dayMs), status: 'ACTIVE' },
    });
    const run1 = await runSubscriptionLifecycleCheck(baseNow);
    const run2 = await runSubscriptionLifecycleCheck(baseNow);
    assert.ok(run1.notificationsCreated >= 1, `Expected ${days}d alert on first run`);
    assert.equal(run2.notificationsCreated, 0, `Expected idempotency for ${days}d alert on second run`);
  }

  // Expired 2 days ago -> GRACE (writable)
  await prisma.adminSubscription.update({
    where: { id: subA.id },
    data: { endsAt: new Date(baseNow.getTime() - 2 * dayMs), status: 'ACTIVE' },
  });
  await runSubscriptionLifecycleCheck(baseNow);
  const graceSub = await prisma.adminSubscription.findUniqueOrThrow({ where: { id: subA.id } });
  assert.equal(graceSub.status, 'GRACE');
  const roleInGrace = await api<{ role: { id: string } }>('POST', '/api/tenant/roles', {
    token: adminAToken,
    body: { name: 'Grace Role', permissionIds: [byCode.get('crm:customers:view')!] },
  });
  assert.equal(roleInGrace.status, 201);

  // Expired 10 days ago -> READ_ONLY (GET works, mutations blocked, data preserved)
  await prisma.adminSubscription.update({
    where: { id: subA.id },
    data: { endsAt: new Date(baseNow.getTime() - 10 * dayMs), status: 'GRACE' },
  });
  await runSubscriptionLifecycleCheck(baseNow);
  const roSub = await prisma.adminSubscription.findUniqueOrThrow({ where: { id: subA.id } });
  assert.equal(roSub.status, 'READ_ONLY');

  assert.equal((await api('GET', '/api/tenant/roles', { token: adminAToken })).status, 200);
  const blockedMutation = await api<{ error?: string }>('POST', '/api/tenant/roles', {
    token: adminAToken,
    body: { name: 'Blocked Role', permissionIds: [] },
  });
  assert.equal(blockedMutation.status, 403);
  assert.equal(blockedMutation.body.error, 'SUBSCRIPTION_READ_ONLY');

  // Verify Tenant A received in-app expiration notifications
  const notifsA = await api<{ items: Array<{ type: string }>; unreadCount: number }>(
    'GET',
    '/api/notifications',
    { token: adminAToken }
  );
  assert.equal(notifsA.status, 200);
  const typesA = new Set(notifsA.body.items.map((n) => n.type));
  assert.ok(typesA.has('SUBSCRIPTION_EXPIRING_7D'));
  assert.ok(typesA.has('SUBSCRIPTION_EXPIRING_3D'));
  assert.ok(typesA.has('SUBSCRIPTION_EXPIRING_1D'));
  assert.ok(typesA.has('SUBSCRIPTION_GRACE'));
  assert.ok(typesA.has('SUBSCRIPTION_READ_ONLY'));

  // 11. Optional TOTP 2FA lifecycle & single-use recovery codes
  const setup2fa = await api<{ secret: string; otpAuthUri: string }>(
    'POST',
    '/api/auth/2fa/setup',
    { token: adminAToken }
  );
  assert.equal(setup2fa.status, 200);
  const validCode = computeTotpCode(setup2fa.body.secret);

  const enable2fa = await api<{ enabled: boolean; recoveryCodes: string[] }>(
    'POST',
    '/api/auth/2fa/enable',
    { token: adminAToken, body: { code: validCode } }
  );
  assert.equal(enable2fa.status, 200);
  assert.equal(enable2fa.body.enabled, true);
  assert.equal(enable2fa.body.recoveryCodes.length, 8);
  const firstRecovery = enable2fa.body.recoveryCodes[0];

  // Login now requires 2FA challenge
  const challengeRes = await api<{ requiresTwoFactor: boolean; challengeToken: string }>(
    'POST',
    '/api/auth/login',
    { body: { email: 'admin-a@stage7.test', password: adminAPwd } }
  );
  assert.equal(challengeRes.status, 200);
  assert.equal(challengeRes.body.requiresTwoFactor, true);

  // Wrong code rejected
  const bad2fa = await api('POST', '/api/auth/2fa/verify', {
    body: { challengeToken: challengeRes.body.challengeToken, code: '000000' },
  });
  assert.equal(bad2fa.status, 401);

  // Recovery code succeeds ONCE
  const recoveryLogin1 = await api<{ token: string }>('POST', '/api/auth/2fa/verify', {
    body: { challengeToken: challengeRes.body.challengeToken, code: firstRecovery },
  });
  assert.equal(recoveryLogin1.status, 200);
  assert.ok(recoveryLogin1.body.token.length >= 32);

  // Reusing the SAME recovery code MUST fail
  const challengeRes2 = await api<{ challengeToken: string }>('POST', '/api/auth/login', {
    body: { email: 'admin-a@stage7.test', password: adminAPwd },
  });
  const recoveryLogin2 = await api('POST', '/api/auth/2fa/verify', {
    body: { challengeToken: challengeRes2.body.challengeToken, code: firstRecovery },
  });
  assert.equal(recoveryLogin2.status, 401);

  // Valid TOTP code succeeds and can disable 2FA
  const totpLogin = await api<{ token: string }>('POST', '/api/auth/2fa/verify', {
    body: {
      challengeToken: challengeRes2.body.challengeToken,
      code: computeTotpCode(setup2fa.body.secret),
    },
  });
  assert.equal(totpLogin.status, 200);

  const disable2fa = await api('POST', '/api/auth/2fa/disable', {
    token: totpLogin.body.token,
    body: { password: adminAPwd, code: computeTotpCode(setup2fa.body.secret) },
  });
  assert.equal(disable2fa.status, 200);

  // 12. Audit log sanitization: NO plaintext secrets or passwords anywhere in AuditLog
  const globalAudit = await api<{ items: unknown[] }>(
    'GET',
    '/api/superadmin/audit-logs?limit=200',
    { token: superToken }
  );
  assert.equal(globalAudit.status, 200);
  const serialized = JSON.stringify(globalAudit.body.items);
  assert.equal(serialized.includes(superPwd), false);
  assert.equal(serialized.includes(adminAPwd), false);
  assert.equal(serialized.includes(userAPwd), false);
  assert.equal(serialized.includes(setup2fa.body.secret), false);
  assert.equal(serialized.includes(firstRecovery), false);
});
