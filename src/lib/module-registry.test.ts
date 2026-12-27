import test from 'node:test';
import assert from 'node:assert/strict';
import { lazy } from 'react';
import { LayoutDashboard } from 'lucide-react';
import {
  CORE_MODULE_REGISTRY,
  MODULE_REGISTRY,
  createModuleRegistry,
  registry,
  type ModuleManifest,
} from './module-registry';

test('CORE_MODULE_REGISTRY includes Dashboard, Customers, Orders, and CRM Pipeline', () => {
  const ids = CORE_MODULE_REGISTRY.map((m) => m.id);
  assert.ok(ids.includes('dashboard'), 'missing dashboard module');
  assert.ok(ids.includes('customers'), 'missing customers module');
  assert.ok(ids.includes('orders'), 'missing orders module');
  assert.ok(ids.includes('crm-pipeline'), 'missing crm-pipeline module');
  assert.equal(CORE_MODULE_REGISTRY.length, 4);
});

test('MODULE_REGISTRY central array includes core modules with valid routes and permissions', () => {
  const expected: Record<string, { route: string; group: string; permission: string }> = {
    dashboard: { route: '/', group: 'general', permission: 'dashboard:view' },
    customers: { route: '/erp/customers', group: 'erp', permission: 'erp:view' },
    orders: { route: '/sales/orders', group: 'sales', permission: 'sales:view' },
    'crm-pipeline': { route: '/crm/pipeline', group: 'crm', permission: 'crm:view' },
  };

  for (const [id, spec] of Object.entries(expected)) {
    const mod = MODULE_REGISTRY.find((m) => m.id === id);
    assert.ok(mod, `central registry should include ${id}`);
    assert.equal(mod.route, spec.route);
    assert.equal(mod.group, spec.group);
    assert.ok(mod.permissions.includes(spec.permission));
    assert.ok(mod.labelKey.length > 0);
  }
});

test('Registry interface resolves by id, route, group, breadcrumbs, and route configs', () => {
  assert.equal(registry.hasModule('dashboard'), true);
  assert.equal(registry.getById('customers')?.route, '/erp/customers');
  assert.equal(registry.getByRoute('/sales/orders/ord-100')?.id, 'orders');

  const crmModules = registry.getByGroup('crm');
  assert.ok(crmModules.some((m) => m.id === 'crm-pipeline'));

  const crumbs = registry.getBreadcrumbs('/crm/pipeline');
  assert.deepEqual(crumbs, [
    { labelKey: 'groups.crm' },
    { labelKey: 'modules.crm-pipeline.title', route: '/crm/pipeline' },
  ]);

  const routeConfigs = registry.getRouteConfigs();
  const pipelineRoute = routeConfigs.find((r) => r.id === 'crm-pipeline');
  assert.ok(pipelineRoute);
  assert.equal(pipelineRoute.route, '/crm/pipeline');
  assert.equal(pipelineRoute.planRequired, 'growth');
});

test('Registry getAccessible enforces RBAC permissions across roles', () => {
  const userAccessible = registry.getAccessible({ role: 'User' }).map((m) => m.id);
  assert.ok(userAccessible.includes('dashboard'));
  assert.ok(userAccessible.includes('orders'));
  assert.ok(!userAccessible.includes('crm-pipeline'));
  assert.ok(!userAccessible.includes('customers'));

  const adminAccessible = registry.getAccessible({ role: 'Admin' }).map((m) => m.id);
  assert.ok(adminAccessible.includes('dashboard'));
  assert.ok(adminAccessible.includes('customers'));
  assert.ok(adminAccessible.includes('orders'));
  assert.ok(adminAccessible.includes('crm-pipeline'));
});

test('createModuleRegistry supports dynamic module registration without duplicates', () => {
  const isolated = createModuleRegistry(CORE_MODULE_REGISTRY);
  assert.equal(isolated.getAll().length, 4);

  const customModule: ModuleManifest = {
    id: 'custom-reports',
    group: 'general',
    labelKey: 'modules.customReports.title',
    icon: LayoutDashboard,
    route: '/custom-reports',
    component: lazy(() => Promise.resolve({ default: () => null })),
    permissions: ['dashboard:view'],
    order: 99,
  };

  isolated.register(customModule);
  assert.equal(isolated.getAll().length, 5);
  assert.equal(isolated.getByRoute('/custom-reports')?.id, 'custom-reports');

  // Re-registering same id updates rather than duplicating
  isolated.register({ ...customModule, route: '/reports-v2' });
  assert.equal(isolated.getAll().length, 5);
  assert.equal(isolated.getById('custom-reports')?.route, '/reports-v2');
});
