import assert from 'node:assert/strict';
import test from 'node:test';
import { prisma } from '../db/prisma';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  parseBearerToken,
  verifyPassword,
} from '../security/authCrypto';
import {
  getAuthStatus,
  getSessionUser,
  loginUserAccount,
  registerUserAccount,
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
});

test('SQL register, duplicate rejection, login, session verification, and logout revocation', async () => {
  const testEmail1 = 'auth-test-1@example.invalid';
  const testEmail2 = 'auth-test-2@example.invalid';
  const password1 = 'TestFirstPass#99';
  const password2 = 'TestSecondPass#88';

  const priorCount = await prisma.userAccount.count();

  try {
    const firstReg = await registerUserAccount({
      fullName: 'Birinci Test',
      companyName: 'Test Alpha MMC',
      email: testEmail1,
      password: password1,
    });

    assert.equal(firstReg.user.email, testEmail1);
    assert.equal(
      firstReg.user.role,
      priorCount === 0 ? 'SuperAdmin' : 'Admin'
    );
    assert.equal(JSON.stringify(firstReg).includes(password1), false);
    assert.equal('passwordHash' in firstReg.user, false);

    // Second registration gets Admin role
    const secondReg = await registerUserAccount({
      fullName: 'İkinci Test',
      companyName: 'Test Beta MMC',
      email: testEmail2,
      password: password2,
    });
    assert.equal(secondReg.user.role, 'Admin');

    // Duplicate email rejected with 409
    await assert.rejects(
      () =>
        registerUserAccount({
          fullName: 'Duplicate User',
          companyName: 'Dup MMC',
          email: testEmail1,
          password: password1,
        }),
      (err: unknown) => (err as { status?: number; code?: string }).status === 409
    );

    // Wrong password rejected with 401
    await assert.rejects(
      () => loginUserAccount({ email: testEmail1, password: 'WrongPassword123' }),
      (err: unknown) => (err as { status?: number }).status === 401
    );

    // Valid login succeeds and returns active session token
    const loginRes = await loginUserAccount({
      email: testEmail1,
      password: password1,
    });
    assert.ok(loginRes.token.length >= 32);

    const status = await getAuthStatus();
    assert.equal(status.hasUsers, true);
    assert.equal(status.needsSetup, false);

    // Session verification succeeds
    const verified = await getSessionUser(loginRes.token);
    assert.equal(verified?.user.email, testEmail1);

    // Revoking session invalidates token immediately
    await revokeSessionToken(loginRes.token);
    const afterLogout = await getSessionUser(loginRes.token);
    assert.equal(afterLogout, null);
  } finally {
    await prisma.userAccount.deleteMany({
      where: { email: { in: [testEmail1, testEmail2] } },
    });
    await prisma.packageAuditLog.deleteMany({
      where: {
        actorName: { in: ['Birinci Test', 'İkinci Test'] },
      },
    });
  }
});
