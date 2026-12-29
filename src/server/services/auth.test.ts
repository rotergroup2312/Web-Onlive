import assert from 'node:assert/strict';
import test from 'node:test';
import { prisma } from '../db/prisma';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  parseBearerToken,
  parseRequestSessionTokens,
  verifyPassword,
} from '../security/authCrypto';
import {
  bootstrapInitialAdmin,
  getAuthStatus,
  getSessionUser,
  loginUserAccount,
  revokeSessionToken,
} from './authService';

test('scrypt password hashing and session token helpers work safely', async () => {
  const hash = await hashPassword('StrongPass!2026');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(hash.includes('StrongPass!2026'), false);
  assert.equal(await verifyPassword('StrongPass!2026', hash), true);
  assert.equal(await verifyPassword('WrongPass!2026', hash), false);
  assert.equal(await verifyPassword('StrongPass!2026', 'invalid-hash'), false);

  const token = generateSessionToken();
  assert.ok(token.length >= 32);
  const hashed = hashSessionToken(token);
  assert.equal(hashed.length, 64);
  assert.equal(hashed.includes(token), false);
  assert.equal(parseBearerToken(`Bearer ${token}`), token);
  assert.equal(parseBearerToken('Basic abc'), null);

  const secureCookie = buildSessionCookieHeader(token, { secure: true });
  assert.ok(secureCookie.includes('HttpOnly'));
  assert.ok(secureCookie.includes('SameSite=None'));
  assert.ok(secureCookie.includes('Secure'));
  assert.ok(secureCookie.includes('Partitioned'));

  const clearSecureCookie = buildClearSessionCookieHeader({ secure: true });
  assert.ok(clearSecureCookie.includes('Max-Age=0'));
  assert.ok(clearSecureCookie.includes('Partitioned'));

  const localCookie = buildSessionCookieHeader(token, { secure: false });
  assert.ok(localCookie.includes('SameSite=Lax'));
  assert.equal(localCookie.includes('Partitioned'), false);

  const candidates = parseRequestSessionTokens({
    authorization: 'Bearer stale_token_123',
    cookie: `other=1; wo_session=${encodeURIComponent(token)}`,
  });
  assert.deepEqual(candidates, ['stale_token_123', token]);
});

test('one-time bootstrap creates initial SuperAdmin, locks public signup, and handles login/logout', async () => {
  const testEmail = 'bootstrap-admin-test@example.invalid';
  const password = 'TestAdminPass#99';

  try {
    const bootstrapped = await bootstrapInitialAdmin({
      fullName: 'Bootstrap Test',
      companyName: 'Test Alpha MMC',
      email: testEmail,
      password,
    });

    assert.equal(bootstrapped.user.email, testEmail);
    assert.equal(bootstrapped.user.role, 'SuperAdmin');
    assert.equal(JSON.stringify(bootstrapped).includes(password), false);
    assert.equal('passwordHash' in bootstrapped.user, false);

    // Calling bootstrap a second time MUST fail with 403
    await assert.rejects(
      () =>
        bootstrapInitialAdmin({
          fullName: 'Second Attempt',
          companyName: 'Dup MMC',
          email: 'second@example.invalid',
          password,
        }),
      (err: unknown) =>
        (err as { status?: number; code?: string }).status === 403 &&
        (err as { code?: string }).code === 'SETUP_ALREADY_COMPLETED'
    );

    // Wrong password rejected with 401
    await assert.rejects(
      () => loginUserAccount({ email: testEmail, password: 'WrongPassword123' }),
      (err: unknown) => (err as { status?: number }).status === 401
    );

    // Valid login succeeds
    const loginRes = await loginUserAccount({ email: testEmail, password });
    assert.ok('token' in loginRes && loginRes.token.length >= 32);
    if (!('token' in loginRes)) return;

    const status = await getAuthStatus();
    assert.equal(status.hasUsers, true);
    assert.equal(status.needsSetup, false);

    // Session verification succeeds
    const verified = await getSessionUser(loginRes.token);
    assert.equal(verified?.user.email, testEmail);

    // Revoking session invalidates token immediately
    await revokeSessionToken(loginRes.token);
    const afterLogout = await getSessionUser(loginRes.token);
    assert.equal(afterLogout, null);
  } finally {
    await prisma.userAccount.deleteMany({ where: { email: testEmail } });
    await prisma.packageAuditLog.deleteMany({
      where: { actorName: 'Bootstrap Test' },
    });
  }
});
