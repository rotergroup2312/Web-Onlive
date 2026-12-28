import assert from 'node:assert/strict';
import test from 'node:test';

function installMockLocalStorage() {
  const data = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => {
      data.clear();
    },
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size;
    },
  };
  (globalThis as Record<string, unknown>).window = { localStorage: mockStorage };
  return { data, mockStorage };
}

test('useAuthStore persists sessionToken, user, and SaaS context in localStorage and clears cleanly on logout', async () => {
  const { data } = installMockLocalStorage();
  const { useAuthStore } = await import('./useAuthStore');

  useAuthStore.getState().setAuthSession({
    token: 'tok_persist_test_123',
    databaseDriver: 'sqlite',
    user: {
      id: 'usr-1',
      fullName: 'Əli Məmmədov',
      email: 'ali@test.az',
      role: 'SuperAdmin',
      title: 'Administrator',
      organizationId: 'org-1',
      organizationName: 'Test Org',
      websiteId: 'site-1',
    },
  });

  useAuthStore.getState().setSaasContext({
    tenantId: 'tenant-1',
    tenantName: 'Test Tenant',
    effectivePermissions: ['crm:leads:view'],
  });

  const savedRaw = data.get('web-onlive-auth-v1');
  assert.ok(savedRaw, 'auth session must be persisted in localStorage');
  const saved = JSON.parse(savedRaw!) as {
    sessionToken: string;
    user: { id: string; email: string; role: string };
    tenantId: string;
    effectivePermissions: string[];
  };
  assert.equal(saved.sessionToken, 'tok_persist_test_123');
  assert.equal(saved.user.id, 'usr-1');
  assert.equal(saved.user.role, 'SuperAdmin');
  assert.equal(saved.tenantId, 'tenant-1');
  assert.deepEqual(saved.effectivePermissions, ['crm:leads:view']);

  useAuthStore.getState().logout();
  assert.equal(data.get('web-onlive-auth-v1'), undefined);
  assert.equal(useAuthStore.getState().isAuthenticated, false);
  assert.equal(useAuthStore.getState().sessionToken, null);
});
