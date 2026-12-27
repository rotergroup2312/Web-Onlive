import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPackageCategoryToList,
  createSeedPackageCategories,
  createSeedPackages,
  deletePackageCategoryFromList,
  filterPackagesList,
  renamePackageCategoryInLists,
} from './packagesStore';

const ORG = 'org-test';

test('seed categories and baseline package pk-1 remain intact', () => {
  const cats = createSeedPackageCategories(ORG);
  const packages = createSeedPackages(ORG);

  assert.deepEqual(
    cats.map((c) => c.name),
    ['Startap', 'Biznes', 'Korporativ']
  );
  assert.equal(packages.length, 1);
  assert.equal(packages[0].id, 'pk-1');
  assert.equal(packages[0].category, 'Biznes');
});

test('addPackageCategoryToList validates length and blocks case-insensitive duplicates', () => {
  const cats = createSeedPackageCategories(ORG);

  const tooShort = addPackageCategoryToList(cats, ORG, ' X ');
  assert.equal(tooShort.ok, false);

  const dup = addPackageCategoryToList(cats, ORG, '  biznes ');
  assert.equal(dup.ok, false);

  const added = addPackageCategoryToList(cats, ORG, '  E-Ticarət  ', 'Onlayn mağaza paketləri');
  assert.equal(added.ok, true);
  if (added.ok) {
    assert.equal(added.created.name, 'E-Ticarət');
    assert.equal(added.created.description, 'Onlayn mağaza paketləri');
    assert.equal(added.categories.length, 4);
  }
});

test('renamePackageCategoryInLists cascades to packages and delete blocks categories in use', () => {
  const cats = createSeedPackageCategories(ORG);
  const packages = createSeedPackages(ORG);

  const biznes = cats.find((c) => c.name === 'Biznes');
  assert.ok(biznes);

  const blockedDelete = deletePackageCategoryFromList(cats, packages, biznes.id);
  assert.equal(blockedDelete.ok, false);

  const renamed = renamePackageCategoryInLists(
    cats,
    packages,
    biznes.id,
    'KOB Biznes',
    'Kiçik və orta bizneslər üçün'
  );
  assert.equal(renamed.ok, true);
  if (renamed.ok) {
    assert.equal(renamed.packages[0].category, 'KOB Biznes');
    assert.equal(renamed.categories[1].name, 'KOB Biznes');
  }

  const startap = cats.find((c) => c.name === 'Startap');
  assert.ok(startap);
  const allowedDelete = deletePackageCategoryFromList(cats, packages, startap.id);
  assert.equal(allowedDelete.ok, true);
  if (allowedDelete.ok) {
    assert.equal(allowedDelete.categories.length, 2);
  }
});

test('filterPackagesList filters by category, status, and search query', () => {
  const packages = createSeedPackages(ORG);

  assert.equal(
    filterPackagesList(packages, {
      search: '',
      statusFilter: 'all',
      categoryFilter: 'Biznes',
    }).length,
    1
  );

  assert.equal(
    filterPackagesList(packages, {
      search: '',
      statusFilter: 'all',
      categoryFilter: 'Startap',
    }).length,
    0
  );

  assert.equal(
    filterPackagesList(packages, {
      search: 'crm',
      statusFilter: 'active',
      categoryFilter: 'Biznes',
    }).length,
    1
  );
});
