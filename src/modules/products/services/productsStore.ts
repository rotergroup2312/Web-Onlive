import { syncCatalogState } from '../../../lib/firebase/firestoreSync';
import type { ProductCategoryItem, ProductRecordItem } from '../types';

export const DEFAULT_PRODUCT_CATEGORIES: Array<{ name: string; description: string }> = [
  { name: 'Smartfon', description: 'Mobil telefonlar və smart cihazlar' },
  { name: 'Noutbuk', description: 'Noutbuklar və iş stansiyaları' },
  { name: 'POS Avadanlıq', description: 'Kassa terminalları və barkod skanerləri' },
];

export function createSeedProductCategories(organizationId: string): ProductCategoryItem[] {
  return DEFAULT_PRODUCT_CATEGORIES.map((c, idx) => ({
    id: `prd-cat-${idx + 1}`,
    organizationId,
    name: c.name,
    description: c.description,
    createdAt: '2025-05-20T09:00:00Z',
  }));
}

export function createSeedProducts(organizationId: string): ProductRecordItem[] {
  return [
    {
      id: 'pr-1',
      organizationId,
      title: 'iPhone 15 Pro 256GB (Qalıq: 2 ədəd)',
      subtitle: 'SKU-IP15P-256 · Kritik stok',
      category: 'Smartfon',
      status: 'pending',
      amount: 2499,
      updatedAt: '2025-05-24T13:30:00Z',
    },
    {
      id: 'pr-2',
      organizationId,
      title: 'MacBook Pro 14" M3 Pro (Qalıq: 14 ədəd)',
      subtitle: 'SKU-MBP14-M3 · Mərkəzi anbar',
      category: 'Noutbuk',
      status: 'active',
      amount: 4290,
      updatedAt: '2025-05-23T15:00:00Z',
    },
    {
      id: 'pr-3',
      organizationId,
      title: 'Sunmi T2 Smart POS Terminal (Qalıq: 19)',
      subtitle: 'SKU-POS-T2 · Satışa hazır',
      category: 'POS Avadanlıq',
      status: 'active',
      amount: 890,
      updatedAt: '2025-05-22T11:20:00Z',
    },
  ];
}

export function validateProductCategoryName(
  rawName: string,
  existing: ProductCategoryItem[],
  excludeId?: string
): { ok: true; name: string } | { ok: false; error: string } {
  const trimmed = rawName.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2) {
    return { ok: false, error: 'Kateqoriya adı ən azı 2 simvol olmalıdır' };
  }
  if (trimmed.length > 60) {
    return { ok: false, error: 'Kateqoriya adı maksimum 60 simvol ola bilər' };
  }
  const normalized = trimmed.toLocaleLowerCase('az');
  const duplicate = existing.some(
    (c) => c.id !== excludeId && c.name.toLocaleLowerCase('az') === normalized
  );
  if (duplicate) {
    return { ok: false, error: 'Bu adda məhsul kateqoriyası artıq mövcuddur' };
  }
  return { ok: true, name: trimmed };
}

export function addProductCategoryToList(
  existing: ProductCategoryItem[],
  organizationId: string,
  rawName: string,
  rawDescription = ''
):
  | { ok: true; categories: ProductCategoryItem[]; created: ProductCategoryItem }
  | { ok: false; error: string } {
  const check = validateProductCategoryName(rawName, existing);
  if (!check.ok) return check;

  const created: ProductCategoryItem = {
    id: `prd-cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    organizationId,
    name: check.name,
    description: rawDescription.trim().slice(0, 200),
    createdAt: new Date().toISOString(),
  };

  return {
    ok: true,
    categories: [...existing, created],
    created,
  };
}

export function renameProductCategoryInLists(
  categories: ProductCategoryItem[],
  products: ProductRecordItem[],
  categoryId: string,
  rawNewName: string,
  rawDescription?: string
):
  | {
      ok: true;
      categories: ProductCategoryItem[];
      products: ProductRecordItem[];
      oldName: string;
      newName: string;
    }
  | { ok: false; error: string } {
  const target = categories.find((c) => c.id === categoryId);
  if (!target) {
    return { ok: false, error: 'Kateqoriya tapılmadı' };
  }

  const check = validateProductCategoryName(rawNewName, categories, categoryId);
  if (!check.ok) return check;

  const oldName = target.name;
  const newName = check.name;

  const nextCategories = categories.map((c) =>
    c.id === categoryId
      ? {
          ...c,
          name: newName,
          description:
            rawDescription !== undefined
              ? rawDescription.trim().slice(0, 200)
              : c.description,
        }
      : c
  );

  const nextProducts =
    oldName === newName
      ? products
      : products.map((p) =>
          p.category === oldName
            ? { ...p, category: newName, updatedAt: new Date().toISOString() }
            : p
        );

  return {
    ok: true,
    categories: nextCategories,
    products: nextProducts,
    oldName,
    newName,
  };
}

export function deleteProductCategoryFromList(
  categories: ProductCategoryItem[],
  products: ProductRecordItem[],
  categoryId: string
):
  | { ok: true; categories: ProductCategoryItem[]; removed: ProductCategoryItem }
  | { ok: false; error: string } {
  if (categories.length <= 1) {
    return { ok: false, error: 'Ən azı bir məhsul kateqoriyası qalmalıdır' };
  }

  const target = categories.find((c) => c.id === categoryId);
  if (!target) {
    return { ok: false, error: 'Silinəcək kateqoriya tapılmadı' };
  }

  const usedCount = products.filter((p) => p.category === target.name).length;
  if (usedCount > 0) {
    return {
      ok: false,
      error: `"${target.name}" kateqoriyasında ${usedCount} məhsul var. Silmək üçün əvvəlcə məhsulların kateqoriyasını dəyişin.`,
    };
  }

  return {
    ok: true,
    categories: categories.filter((c) => c.id !== categoryId),
    removed: target,
  };
}

export function filterProductsList(
  products: ProductRecordItem[],
  opts: {
    search: string;
    statusFilter: string;
    categoryFilter: string;
  }
): ProductRecordItem[] {
  const q = opts.search.trim().toLocaleLowerCase('az');
  return products.filter((item) => {
    if (opts.statusFilter !== 'all' && item.status !== opts.statusFilter) return false;
    if (opts.categoryFilter !== 'all' && item.category !== opts.categoryFilter) {
      return false;
    }
    if (!q) return true;
    return (
      item.title.toLocaleLowerCase('az').includes(q) ||
      item.subtitle.toLocaleLowerCase('az').includes(q) ||
      item.category.toLocaleLowerCase('az').includes(q)
    );
  });
}

const STORAGE_PREFIX = 'wo:products:v2:';
const LEGACY_STORAGE_PREFIX = 'wo:products:v1:';

export interface PersistedProductsState {
  categories: ProductCategoryItem[];
  products: ProductRecordItem[];
}

export function loadProductsState(organizationId: string): PersistedProductsState {
  const empty: PersistedProductsState = {
    categories: [],
    products: [],
  };
  if (typeof window === 'undefined' || !window.localStorage) {
    return empty;
  }
  try {
    window.localStorage.removeItem(`${LEGACY_STORAGE_PREFIX}${organizationId}`);
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${organizationId}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedProductsState>;
    const categories = Array.isArray(parsed.categories) ? parsed.categories : [];
    const products = Array.isArray(parsed.products) ? parsed.products : [];
    return { categories, products };
  } catch {
    return empty;
  }
}

export function saveProductsState(
  organizationId: string,
  state: PersistedProductsState
): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(
        `${STORAGE_PREFIX}${organizationId}`,
        JSON.stringify(state)
      );
    } catch {
      // ignore storage quota errors gracefully
    }
  }
  void syncCatalogState('products', organizationId, state.categories, state.products).catch(
    () => {}
  );
}
