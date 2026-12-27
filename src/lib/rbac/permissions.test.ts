import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPermission, isPlanSufficient } from './permissions';

test('SuperAdmin has access to every permission including superadmin scopes', () => {
  assert.equal(hasPermission('SuperAdmin', 'superadmin:manage'), true);
  assert.equal(hasPermission('SuperAdmin', ['erp:delete', 'crm:manage']), true);
});

test('Admin has full tenant access but not superadmin scope', () => {
  assert.equal(hasPermission('Admin', 'erp:delete'), true);
  assert.equal(hasPermission('Admin', 'crm:edit'), true);
  assert.equal(hasPermission('Admin', 'superadmin:view'), false);
});

test('Employee and User permissions are properly scoped', () => {
  assert.equal(hasPermission('Employee', 'crm:create'), true);
  assert.equal(hasPermission('Employee', 'crm:delete'), false);
  assert.equal(hasPermission('User', 'dashboard:view'), true);
  assert.equal(hasPermission('User', 'erp:view'), false);
});

test('custom user-level permissions extend base role', () => {
  assert.equal(hasPermission('User', 'crm:view', ['crm:view']), true);
});

test('isPlanSufficient compares plan hierarchy accurately', () => {
  assert.equal(isPlanSufficient('starter', 'starter'), true);
  assert.equal(isPlanSufficient('starter', 'pro'), false);
  assert.equal(isPlanSufficient('pro', 'growth'), true);
  assert.equal(isPlanSufficient('enterprise', 'pro'), true);
  assert.equal(isPlanSufficient('starter', undefined), true);
});
