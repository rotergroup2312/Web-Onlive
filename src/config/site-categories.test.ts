import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CATEGORY_ID,
  DEFAULT_SUBCATEGORY_ID,
  SITE_CATEGORIES,
  getCategoryById,
  getCategoryLabel,
  getSubCategoryById,
  getTotalSubCategoryCount,
  searchSiteCategories,
} from './site-categories';
import { normalizeDomainSlug, useAuthStore } from '../lib/store/useAuthStore';

test('SITE_CATEGORIES defines all 25 categories and 196 subcategories', () => {
  assert.equal(SITE_CATEGORIES.length, 25);
  assert.equal(getTotalSubCategoryCount(), 196);
});

test('Default category and subcategory resolve to diger-sayt-novleri / diger', () => {
  const defaultCat = getCategoryById(undefined);
  assert.equal(defaultCat.id, DEFAULT_CATEGORY_ID);
  assert.equal(defaultCat.name, 'Digər Sayt Növləri');
  assert.equal(defaultCat.isDefault, true);

  const defaultSub = getSubCategoryById(DEFAULT_CATEGORY_ID, DEFAULT_SUBCATEGORY_ID);
  assert.equal(defaultSub.id, 'diger');
  assert.equal(defaultSub.name, 'Digər');
  assert.equal(
    getCategoryLabel(DEFAULT_CATEGORY_ID, DEFAULT_SUBCATEGORY_ID),
    'Digər Sayt Növləri · Digər'
  );
});

test('searchSiteCategories finds Azerbaijani categories and subcategories accurately', () => {
  const dental = searchSiteCategories('stomatoloji');
  assert.equal(dental.length, 1);
  assert.equal(dental[0].category.id, 'sehiyye-ve-saglamliq-sayti');
  assert.equal(dental[0].subCategory.id, 'stomatoloji-klinika');

  const saas = searchSiteCategories('saas');
  assert.ok(saas.some((m) => m.category.id === 'reqemsal-mehsul-ve-saas'));
});

test('normalizeDomainSlug produces clean .az hosts and https URLs', () => {
  assert.deepEqual(normalizeDomainSlug('Qəhvə Evi MMC'), {
    name: 'qehve-evi-mmc.az',
    domain: 'https://qehve-evi-mmc.az',
  });
  assert.deepEqual(normalizeDomainSlug('Şəhər İdman Mərkəzi'), {
    name: 'seher-idman-merkezi.az',
    domain: 'https://seher-idman-merkezi.az',
  });
  assert.deepEqual(normalizeDomainSlug('https://shop.example.com/'), {
    name: 'shop.example.com',
    domain: 'https://shop.example.com',
  });
});

test('useAuthStore creates organization with category and links multiple websites to it', () => {
  const store = useAuthStore.getState();
  const org = store.createOrganization({
    name: 'Abşeron Tibb Mərkəzi',
    categoryId: 'sehiyye-ve-saglamliq-sayti',
    subCategoryId: 'stomatoloji-klinika',
    city: 'Bakı',
    plan: 'pro',
    initialSiteName: 'abserondent.az',
    initialSiteDomain: 'abserondent.az',
  });

  assert.equal(org.categoryId, 'sehiyye-ve-saglamliq-sayti');
  assert.equal(org.subCategoryId, 'stomatoloji-klinika');
  assert.equal(org.websites.length, 1);
  assert.equal(org.websites[0].organizationId, org.id);

  // Add a second website linked to the same organization
  const secondSite = useAuthStore.getState().createWebsite({
    organizationId: org.id,
    name: 'lab.abserondent.az',
    domain: 'lab.abserondent.az',
    categoryId: 'sehiyye-ve-saglamliq-sayti',
    subCategoryId: 'laboratoriya',
    status: 'published',
  });

  assert.ok(secondSite);
  assert.equal(secondSite.organizationId, org.id);

  const updatedOrg = useAuthStore
    .getState()
    .organizations.find((o) => o.id === org.id);
  assert.ok(updatedOrg);
  assert.equal(updatedOrg.websites.length, 2);
  assert.equal(useAuthStore.getState().activeWebsiteId, secondSite.id);

  // Updating org category updates inherited websites while preserving customized ones
  useAuthStore.getState().updateOrganization(org.id, {
    categoryId: 'muessise-sayti',
    subCategoryId: 'otel-ve-turizm',
  });
  const afterUpdate = useAuthStore
    .getState()
    .organizations.find((o) => o.id === org.id)!;
  assert.equal(afterUpdate.websites[0].subCategoryId, 'otel-ve-turizm');
  assert.equal(afterUpdate.websites[1].subCategoryId, 'laboratoriya');
});
