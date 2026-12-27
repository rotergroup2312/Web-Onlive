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
