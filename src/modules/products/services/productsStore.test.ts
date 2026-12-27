import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addProductCategoryToList,
  createSeedProductCategories,
  createSeedProducts,
  deleteProductCategoryFromList,
  filterProductsList,
  renameProductCategoryInLists,
} from './productsStore';

const ORG = 'org-test';

test('seed categories and baseline products pr-1, pr-2, pr-3 remain intact', () => {
  const cats = createSeedProductCategories(ORG);
  const products = createSeedProducts(ORG);

  assert.deepEqual(
    cats.map((c) => c.name),
    ['Smartfon', 'Noutbuk', 'POS Avadanlıq']
  );
  assert.equal(products.length, 3);
  assert.equal(products[0].id, 'pr-1');
  assert.equal(products[0].category, 'Smartfon');
  assert.equal(products[1].id, 'pr-2');
  assert.equal(products[1].category, 'Noutbuk');
  assert.equal(products[2].id, 'pr-3');
  assert.equal(products[2].category, 'POS Avadanlıq');
});

test('addProductCategoryToList validates length and blocks case-insensitive duplicates', () => {
  const cats = createSeedProductCategories(ORG);

  const tooShort = addProductCategoryToList(cats, ORG, ' A ');
  assert.equal(tooShort.ok, false);

  const dup = addProductCategoryToList(cats, ORG, '  smartfon ');
  assert.equal(dup.ok, false);

  const added = addProductCategoryToList(cats, ORG, '  Planşetlər  ', 'iPad və Android');
  assert.equal(added.ok, true);
  if (added.ok) {
    assert.equal(added.created.name, 'Planşetlər');
    assert.equal(added.created.description, 'iPad və Android');
    assert.equal(added.categories.length, 4);
  }
});

test('renameProductCategoryInLists cascades to products and delete blocks categories in use', () => {
  const cats = createSeedProductCategories(ORG);
  const products = createSeedProducts(ORG);

  const smartfon = cats.find((c) => c.name === 'Smartfon');
  assert.ok(smartfon);

  const blockedDelete = deleteProductCategoryFromList(cats, products, smartfon.id);
  assert.equal(blockedDelete.ok, false);

  const renamed = renameProductCategoryInLists(
    cats,
    products,
    smartfon.id,
    'Mobil Cihazlar',
    'Smartfon və aksessuarlar'
  );
  assert.equal(renamed.ok, true);
  if (renamed.ok) {
    assert.equal(renamed.products[0].category, 'Mobil Cihazlar');
    assert.equal(renamed.categories[0].name, 'Mobil Cihazlar');
  }

  const unusedAdd = addProductCategoryToList(cats, ORG, 'Şəbəkə Avadanlığı');
  assert.equal(unusedAdd.ok, true);
  if (unusedAdd.ok) {
    const allowedDelete = deleteProductCategoryFromList(
      unusedAdd.categories,
      products,
      unusedAdd.created.id
    );
    assert.equal(allowedDelete.ok, true);
    if (allowedDelete.ok) {
      assert.equal(allowedDelete.categories.length, 3);
    }
  }
});

test('filterProductsList filters by category, status, and search query', () => {
  const products = createSeedProducts(ORG);

  assert.equal(
    filterProductsList(products, {
      search: '',
      statusFilter: 'all',
      categoryFilter: 'Noutbuk',
    }).length,
    1
  );

  assert.equal(
    filterProductsList(products, {
      search: 'sunmi',
      statusFilter: 'active',
      categoryFilter: 'all',
    }).length,
    1
  );

  assert.equal(
    filterProductsList(products, {
      search: 'iphone',
      statusFilter: 'pending',
      categoryFilter: 'Smartfon',
    }).length,
    1
  );
});
