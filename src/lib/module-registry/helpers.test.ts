import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAccessibleModules,
  findModuleByPath,
  groupModulesByCategory,
  isModuleAvailableForCategory,
  searchModules,
} from './helpers';
import type { ModuleManifest } from './types';
import {
  MENU_ALLOWED_CATEGORY_IDS,
  MENU_ALLOWED_SUBCATEGORY_IDS,
} from '../../config/site-categories';

const dummyComp = (() => null) as unknown as ModuleManifest['component'];
const dummyIcon = (() => null) as unknown as ModuleManifest['icon'];

const sampleModules: ModuleManifest[] = [
  {
    id: 'customers',
    group: 'erp',
    labelKey: 'modules.customers.title',
    icon: dummyIcon,
    route: '/erp/customers',
    component: dummyComp,
    permissions: ['erp:view'],
    order: 2,
  },
  {
    id: 'menu-management',
    group: 'erp',
    labelKey: 'modules.menu-management.title',
    icon: dummyIcon,
    route: '/erp/menu',
    component: dummyComp,
    permissions: ['erp:view'],
    allowedCategories: [...MENU_ALLOWED_CATEGORY_IDS],
    allowedSubCategories: [...MENU_ALLOWED_SUBCATEGORY_IDS],
    order: 3,
  },
  {
    id: 'dashboard',
    group: 'general',
    labelKey: 'modules.dashboard.title',
    icon: dummyIcon,
    route: '/',
    component: dummyComp,
    permissions: ['dashboard:view'],
    order: 1,
  },
  {
    id: 'audit-log',
    group: 'superadmin',
    labelKey: 'modules.audit-log.title',
    icon: dummyIcon,
    route: '/superadmin/audit-log',
    component: dummyComp,
    permissions: ['superadmin:view'],
    order: 4,
  },
];

test('filterAccessibleModules respects RBAC roles and feature flags', () => {
  const adminMods = filterAccessibleModules(sampleModules, 'Admin');
  assert.deepEqual(
    adminMods.map((m) => m.id),
    ['dashboard', 'customers', 'menu-management']
  );

  const superMods = filterAccessibleModules(sampleModules, 'SuperAdmin');
  assert.deepEqual(
    superMods.map((m) => m.id),
    ['dashboard', 'customers', 'menu-management', 'audit-log']
  );

  const userMods = filterAccessibleModules(sampleModules, 'User');
  assert.deepEqual(
    userMods.map((m) => m.id),
    ['dashboard']
  );
});

test('filterAccessibleModules shows menu-management ONLY for allowed food/hospitality categories', () => {
  const allowedPairs: Array<[string, string]> = [
    ['muessise-sayti', 'restoran-ve-kafe'],
    ['muessise-sayti', 'otel-ve-turizm'],
    ['seyahat-ve-turizm-sayti', 'otel-ve-qonaq-evi'],
    ['restoran-ve-qida-sayti', 'restoran'],
    ['restoran-ve-qida-sayti', 'kafe-ve-qehvexana'],
    ['restoran-ve-qida-sayti', 'fast-food'],
    ['restoran-ve-qida-sayti', 'sirniyyat-ve-corek-evi'],
    ['restoran-ve-qida-sayti', 'katering-xidmeti'],
    ['restoran-ve-qida-sayti', 'onlayn-yemek-sifarisi'],
    ['restoran-ve-qida-sayti', 'resept-blogu'],
    ['restoran-ve-qida-sayti', 'qida-catdirilmasi'],
  ];

  for (const [categoryId, subCategoryId] of allowedPairs) {
    const mods = filterAccessibleModules(sampleModules, 'Admin', [], {}, {
      categoryId,
      subCategoryId,
    });
    assert.ok(
      mods.some((m) => m.id === 'menu-management'),
      `Expected menu-management to be visible for ${categoryId} / ${subCategoryId}`
    );
  }

  const disallowedPairs: Array<[string, string]> = [
    ['onlayn-magaza', 'elektronika'],
    ['muessise-sayti', 'klinika-ve-tibb-merkezi'],
    ['seyahat-ve-turizm-sayti', 'turizm-agentliyi'],
    ['korporativ-sayt', 'holding'],
    ['diger-sayt-novleri', 'diger'],
  ];

  for (const [categoryId, subCategoryId] of disallowedPairs) {
    const mods = filterAccessibleModules(sampleModules, 'SuperAdmin', [], {}, {
      categoryId,
      subCategoryId,
    });
    assert.ok(
      !mods.some((m) => m.id === 'menu-management'),
      `Expected menu-management to be hidden for ${categoryId} / ${subCategoryId}`
    );
    assert.equal(
      isModuleAvailableForCategory(sampleModules[1], categoryId, subCategoryId),
      false
    );
  }
});

test('groupModulesByCategory orders groups according to MODULE_GROUPS', () => {
  const grouped = groupModulesByCategory(sampleModules);
  assert.deepEqual(
    grouped.map((g) => g.groupId),
    ['general', 'erp', 'superadmin']
  );
});

test('findModuleByPath resolves exact and nested detail routes', () => {
  assert.equal(findModuleByPath(sampleModules, '/')?.id, 'dashboard');
  assert.equal(findModuleByPath(sampleModules, '/erp/customers')?.id, 'customers');
  assert.equal(findModuleByPath(sampleModules, '/erp/customers/cust-42')?.id, 'customers');
});

test('searchModules matches translated Azerbaijani labels', () => {
  const dict: Record<string, string> = {
    'modules.customers.title': 'Müştərilər',
    'modules.menu-management.title': 'Menyu İdarəetməsi',
    'modules.dashboard.title': 'Ana Səhifə',
    'modules.audit-log.title': 'Audit Jurnalı',
    'groups.erp': 'ERP',
    'groups.general': 'Ümumi',
    'groups.superadmin': 'SuperAdmin',
  };
  const results = searchModules(sampleModules, 'müştəri', (k) => dict[k] ?? k);
  assert.deepEqual(
    results.map((m) => m.id),
    ['customers']
  );
});
