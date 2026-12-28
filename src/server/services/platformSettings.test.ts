import assert from 'node:assert/strict';
import test from 'node:test';
import type { TenantRequestContext } from '../security/middleware';
import {
  buildSecretHint,
  decryptSecret,
  encryptSecret,
} from '../security/secretsVault';
import { prisma } from '../db/prisma';
import {
  clearPlatformSettingSecret,
  getPlatformSettingsOverview,
  savePlatformSetting,
} from './platformSettingsService';

const superAdminCtx: TenantRequestContext = {
  tenantId: 'org-baku-elektronika',
  websiteId: 'site-baku-main',
  actorName: 'Test SuperAdmin',
  actorRole: 'SuperAdmin',
};

const nonSuperRoles = ['Admin', 'Manager', 'Employee', 'User'] as const;

test('secretsVault AES-256-GCM encrypt/decrypt round-trip and hint masking', () => {
  const secret = 'sk-ant-api03-TEST_SECRET_9f8e7d6c';
  const encrypted = encryptSecret(secret);
  assert.ok(encrypted.startsWith('v1:'));
  assert.equal(encrypted.includes(secret), false);
  assert.equal(decryptSecret(encrypted), secret);
  assert.equal(buildSecretHint(secret), '••••7d6c');
  assert.equal(decryptSecret('corrupted-payload'), null);
});

test('strict SuperAdmin RBAC rejects Admin, Manager, Employee, and User', async () => {
  for (const role of nonSuperRoles) {
    const ctx: TenantRequestContext = {
      ...superAdminCtx,
      actorRole: role,
    };
    await assert.rejects(
      () => getPlatformSettingsOverview(ctx),
      (err: unknown) => (err as { status?: number; code?: string }).status === 403
    );
    await assert.rejects(
      () =>
        savePlatformSetting(ctx, 'gemini', {
          enabled: false,
          config: {
            baseUrl: 'https://generativelanguage.googleapis.com',
            defaultModel: 'gemini-2.5-flash',
          },
        }),
      (err: unknown) => (err as { status?: number }).status === 403
    );
    await assert.rejects(
      () => clearPlatformSettingSecret(ctx, 'gemini'),
      (err: unknown) => (err as { status?: number }).status === 403
    );
  }
});

test('SuperAdmin can save, preserve, mask, and clear encrypted AI secret without plaintext exposure', async () => {
  const rawSecret = 'AIzaSyTEST_FAKE_KEY_8844';
  const previousRow = await prisma.platformIntegrationSetting.findUnique({
    where: { providerKey: 'gemini' },
  });

  try {
    const saved = await savePlatformSetting(superAdminCtx, 'gemini', {
      enabled: true,
      config: {
        baseUrl: 'https://generativelanguage.googleapis.com',
        defaultModel: 'gemini-2.5-flash',
        timeoutSeconds: 30,
        maxTokens: 2048,
        temperature: 0.7,
        organizationOrProjectId: 'proj-test',
        notes: 'Integration test',
      },
      secret: rawSecret,
    });

    assert.equal(saved.enabled, true);
    assert.equal(saved.hasSecret, true);
    assert.equal(saved.secretHint, '••••8844');
    assert.equal(JSON.stringify(saved).includes(rawSecret), false);

    // Updating without secret preserves existing encrypted secret
    const updatedWithoutSecret = await savePlatformSetting(superAdminCtx, 'gemini', {
      enabled: true,
      config: {
        baseUrl: 'https://generativelanguage.googleapis.com',
        defaultModel: 'gemini-2.5-pro',
        timeoutSeconds: 45,
        maxTokens: 4096,
        temperature: 0.5,
        organizationOrProjectId: 'proj-test',
        notes: 'Updated model only',
      },
    });
    assert.equal(updatedWithoutSecret.hasSecret, true);
    assert.equal(updatedWithoutSecret.secretHint, '••••8844');

    const overview = await getPlatformSettingsOverview(superAdminCtx);
    assert.equal(JSON.stringify(overview).includes(rawSecret), false);
    assert.equal(overview.settings.ai.gemini.secretHint, '••••8844');

    // Confirm raw DB row does not contain plaintext secret
    const dbRow = await prisma.platformIntegrationSetting.findUnique({
      where: { providerKey: 'gemini' },
    });
    assert.ok(dbRow?.encryptedSecret?.startsWith('v1:'));
    assert.equal(dbRow?.encryptedSecret?.includes(rawSecret), false);

    // Clearing secret removes it and disables cloud AI provider
    const cleared = await clearPlatformSettingSecret(superAdminCtx, 'gemini');
    assert.equal(cleared.hasSecret, false);
    assert.equal(cleared.secretHint, null);
    assert.equal(cleared.enabled, false);
  } finally {
    if (previousRow) {
      await prisma.platformIntegrationSetting.upsert({
        where: { providerKey: 'gemini' },
        create: previousRow,
        update: previousRow,
      });
    } else {
      await prisma.platformIntegrationSetting.deleteMany({
        where: { providerKey: 'gemini' },
      });
    }
    await prisma.packageAuditLog.deleteMany({
      where: {
        tenantId: 'platform',
        actorName: 'Test SuperAdmin',
      },
    });
  }
});

test('SuperAdmin can manage CRM_PII_KEY and CRM_PII_HMAC_KEY with live runtime sync and validation', async () => {
  const {
    computeBlindIndex,
    decryptPii,
    encryptPii,
    getCrmKeySourceInfo,
  } = await import('./crm/piiCrypto');
  const { testPlatformSetting } = await import('./platformSettingsService');

  const prevEnc = await prisma.platformIntegrationSetting.findUnique({
    where: { providerKey: 'crm_pii_key' },
  });
  const prevHmac = await prisma.platformIntegrationSetting.findUnique({
    where: { providerKey: 'crm_pii_hmac_key' },
  });

  const encKey = 'a1b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef';
  const hmacKey = 'f0e1d2c3b4a5968778695a4b3c2d1e0ffedcba0987654321fedcba0987654321';

  try {
    // Reject too-short key
    await assert.rejects(
      () =>
        savePlatformSetting(superAdminCtx, 'crm_pii_key', {
          enabled: true,
          config: { notes: 'short' },
          secret: 'too-short',
        }),
      (err: unknown) => (err as { status?: number }).status === 422
    );

    const beforeIndex = computeBlindIndex('tenant-test', 'phone', '+994501112233');

    const savedEnc = await savePlatformSetting(superAdminCtx, 'crm_pii_key', {
      enabled: true,
      config: { notes: 'CRM test key' },
      secret: encKey,
    });
    assert.equal(savedEnc.hasSecret, true);
    assert.equal(savedEnc.enabled, true);
    assert.equal(JSON.stringify(savedEnc).includes(encKey), false);

    const savedHmac = await savePlatformSetting(superAdminCtx, 'crm_pii_hmac_key', {
      enabled: true,
      config: { notes: 'CRM test hmac' },
      secret: hmacKey,
    });
    assert.equal(savedHmac.hasSecret, true);
    assert.equal(JSON.stringify(savedHmac).includes(hmacKey), false);

    const sources = getCrmKeySourceInfo();
    assert.equal(sources.encryptionSource, 'admin_panel');
    assert.equal(sources.hmacSource, 'admin_panel');

    const ciphertext = encryptPii('+994501112233');
    assert.ok(ciphertext);
    assert.equal(decryptPii(ciphertext), '+994501112233');

    const afterIndex = computeBlindIndex('tenant-test', 'phone', '+994501112233');
    assert.notEqual(beforeIndex, afterIndex);

    const encTest = await testPlatformSetting(superAdminCtx, 'crm_pii_key');
    assert.equal(encTest.status, 'OK');
    assert.equal(encTest.message.includes(encKey), false);

    const hmacTest = await testPlatformSetting(superAdminCtx, 'crm_pii_hmac_key');
    assert.equal(hmacTest.status, 'OK');
    assert.equal(hmacTest.message.includes(hmacKey), false);

    const clearedEnc = await clearPlatformSettingSecret(superAdminCtx, 'crm_pii_key');
    assert.equal(clearedEnc.hasSecret, false);
    assert.equal(clearedEnc.enabled, false);
  } finally {
    if (prevEnc) {
      await prisma.platformIntegrationSetting.upsert({
        where: { providerKey: 'crm_pii_key' },
        create: prevEnc,
        update: prevEnc,
      });
    } else {
      await prisma.platformIntegrationSetting.deleteMany({
        where: { providerKey: 'crm_pii_key' },
      });
    }
    if (prevHmac) {
      await prisma.platformIntegrationSetting.upsert({
        where: { providerKey: 'crm_pii_hmac_key' },
        create: prevHmac,
        update: prevHmac,
      });
    } else {
      await prisma.platformIntegrationSetting.deleteMany({
        where: { providerKey: 'crm_pii_hmac_key' },
      });
    }
    const { loadCrmRuntimeSettingsFromDb } = await import('./platformSettingsService');
    await loadCrmRuntimeSettingsFromDb();
    await prisma.packageAuditLog.deleteMany({
      where: { tenantId: 'platform', actorName: 'Test SuperAdmin' },
    });
  }
});

test('Telegram bot config validates chatId, masks token, and rejects bad token format on test', async () => {
  const { testPlatformSetting } = await import('./platformSettingsService');
  const prevTg = await prisma.platformIntegrationSetting.findUnique({
    where: { providerKey: 'telegram' },
  });
  const fakeToken = '999999999:AAFakeTokenValueForTestingOnly12345';

  try {
    await assert.rejects(
      () =>
        savePlatformSetting(superAdminCtx, 'telegram', {
          enabled: true,
          config: { defaultChatId: 'invalid chat id!', notes: '' },
          secret: fakeToken,
        })
    );

    const saved = await savePlatformSetting(superAdminCtx, 'telegram', {
      enabled: true,
      config: { defaultChatId: '-1001234567890', notes: 'Sales channel' },
      secret: fakeToken,
    });
    assert.equal(saved.hasSecret, true);
    assert.equal((saved.config as { defaultChatId?: string }).defaultChatId, '-1001234567890');
    assert.equal(JSON.stringify(saved).includes(fakeToken), false);

    const badTest = await testPlatformSetting(superAdminCtx, 'telegram', {
      config: { defaultChatId: '-1001234567890', notes: '' },
      secret: 'not-a-valid-token',
    });
    assert.equal(badTest.status, 'FAILED');
    assert.equal(badTest.message.includes('not-a-valid-token'), false);

    const cleared = await clearPlatformSettingSecret(superAdminCtx, 'telegram');
    assert.equal(cleared.hasSecret, false);
    assert.equal(cleared.enabled, false);
  } finally {
    if (prevTg) {
      await prisma.platformIntegrationSetting.upsert({
        where: { providerKey: 'telegram' },
        create: prevTg,
        update: prevTg,
      });
    } else {
      await prisma.platformIntegrationSetting.deleteMany({
        where: { providerKey: 'telegram' },
      });
    }
    await prisma.packageAuditLog.deleteMany({
      where: { tenantId: 'platform', actorName: 'Test SuperAdmin' },
    });
  }
});

test('HTTP /api/platform-settings rejects spoofed X-Actor-Role header without valid session', async () => {
  const http = await import('node:http');
  const { createApiApp } = await import('../app');
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/platform-settings`, {
      headers: {
        'X-Actor-Role': 'SuperAdmin',
        'X-Actor-Name': 'Spoofer',
      },
    });
    assert.equal(res.status, 401);
  } finally {
    server.close();
  }
});
