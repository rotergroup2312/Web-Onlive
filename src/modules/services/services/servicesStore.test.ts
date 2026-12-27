import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addServiceCategoryToList,
  createSeedServiceCategories,
  createSeedServices,
  deleteServiceCategoryFromList,
  filterServicesList,
  renameServiceCategoryInLists,
} from './servicesStore';

test('seed categories and baseline services sv-1, sv-2 remain intact', () => {
  const cats = createSeedServiceCategories('org-1');
  const svcs = createSeedServices('org-1');
  assert.deepEqual(
    cats.map((c) => c.name),
    ['İT Dəstək', 'Quraşdırma', 'Konsultasiya']
  );
  assert.equal(svcs.length, 2);
  assert.equal(svcs[0].id, 'sv-1');
  assert.equal(svcs[1].id, 'sv-2');
});

test('addServiceCategoryToList validates length and prevents case-insensitive duplicates', () => {
  const initial = createSeedServiceCategories('org-1');

  const tooShort = addServiceCategoryToList(initial, 'org-1', 'A');
  assert.equal(tooShort.ok, false);

  const dup = addServiceCategoryToList(initial, 'org-1', 'it dəstək');
  assert.equal(dup.ok, false);

  const added = addServiceCategoryToList(
    initial,
    'org-1',
    'Kibertəhlükəsizlik',
    'Audit və mühafizə'
  );
  assert.equal(added.ok, true);
  if (added.ok) {
    assert.equal(added.categories.length, 4);
    assert.equal(added.created.name, 'Kibertəhlükəsizlik');
  }
});

test('renameServiceCategoryInLists updates assigned services and delete blocks categories in use', () => {
  const cats = createSeedServiceCategories('org-1');
  const svcs = createSeedServices('org-1');

  // Cannot delete Quraşdırma because sv-1 uses it
  const blockedDelete = deleteServiceCategoryFromList(cats, svcs, 'svc-cat-2');
  assert.equal(blockedDelete.ok, false);

  // Can delete Konsultasiya because 0 services use it
  const okDelete = deleteServiceCategoryFromList(cats, svcs, 'svc-cat-3');
  assert.equal(okDelete.ok, true);

  // Renaming Quraşdırma cascades to sv-1
  const renamed = renameServiceCategoryInLists(
    cats,
    svcs,
    'svc-cat-2',
    'Sistem İnteqrasiyası'
  );
  assert.equal(renamed.ok, true);
  if (renamed.ok) {
    assert.equal(renamed.services[0].category, 'Sistem İnteqrasiyası');
  }
});

test('filterServicesList filters by category, status, and search query', () => {
  const svcs = createSeedServices('org-1');
  assert.equal(
    filterServicesList(svcs, { search: '', statusFilter: 'all', categoryFilter: 'İT Dəstək' })
      .length,
    1
  );
  assert.equal(
    filterServicesList(svcs, { search: 'erp', statusFilter: 'all', categoryFilter: 'all' })
      .length,
    1
  );
});
