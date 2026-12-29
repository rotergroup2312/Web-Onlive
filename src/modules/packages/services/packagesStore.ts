import { syncCatalogState } from '../../../lib/firebase/firestoreSync';
import type { PackageCategoryItem, PackageRecordItem } from '../types';

export const DEFAULT_PACKAGE_CATEGORIES: Array<{ name: string; description: string }> = [
  { name: 'Startap', description: 'Yeni bizneslər üçün başlanğıc paketləri' },
  { name: 'Biznes', description: 'Orta ölçülü şirkətlər üçün kompleks paketlər' },
  { name: 'Korporativ', description: 'Böyük müəssisələr üçün fərdi həll paketləri' },
];

export function createSeedPackageCategories(organizationId: string): PackageCategoryItem[] {
  return DEFAULT_PACKAGE_CATEGORIES.map((c, idx) => ({
    id: `pkg-cat-${idx + 1}`,
    organizationId,
    name: c.name,
    description: c.description,
    createdAt: '2025-05-20T09:00:00Z',
  }));
}

export function createSeedPackages(organizationId: string): PackageRecordItem[] {
  return [
    {
      id: 'pk-1',
      organizationId,
      title: 'Veb Sayt + CRM Başlanğıc Paketi',
      subtitle: 'Domen + 5 səhifə + CRM',
      category: 'Biznes',
      status: 'active',
      amount: 1850,
      updatedAt: '2025-05-23T09:00:00Z',
    },
  ];
}

export function validatePackageCategoryName(
  rawName: string,
  existing: PackageCategoryItem[],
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
    return { ok: false, error: 'Bu adda paket kateqoriyası artıq mövcuddur' };
  }
  return { ok: true, name: trimmed };
}

export function addPackageCategoryToList(
  existing: PackageCategoryItem[],
  organizationId: string,
  rawName: string,
  rawDescription = ''
):
  | { ok: true; categories: PackageCategoryItem[]; created: PackageCategoryItem }
  | { ok: false; error: string } {
  const check = validatePackageCategoryName(rawName, existing);
  if (!check.ok) return check;

  const created: PackageCategoryItem = {
    id: `pkg-cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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

export function renamePackageCategoryInLists(
  categories: PackageCategoryItem[],
  packages: PackageRecordItem[],
  categoryId: string,
  rawNewName: string,
  rawDescription?: string
):
  | {
      ok: true;
      categories: PackageCategoryItem[];
      packages: PackageRecordItem[];
      oldName: string;
      newName: string;
    }
  | { ok: false; error: string } {
  const target = categories.find((c) => c.id === categoryId);
  if (!target) {
    return { ok: false, error: 'Kateqoriya tapılmadı' };
  }

  const check = validatePackageCategoryName(rawNewName, categories, categoryId);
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

  const nextPackages =
    oldName === newName
      ? packages
      : packages.map((p) =>
          p.category === oldName
            ? { ...p, category: newName, updatedAt: new Date().toISOString() }
            : p
        );

  return {
    ok: true,
    categories: nextCategories,
    packages: nextPackages,
    oldName,
    newName,
  };
}

export function deletePackageCategoryFromList(
  categories: PackageCategoryItem[],
  packages: PackageRecordItem[],
  categoryId: string
):
  | { ok: true; categories: PackageCategoryItem[]; removed: PackageCategoryItem }
  | { ok: false; error: string } {
  if (categories.length <= 1) {
    return { ok: false, error: 'Ən azı bir paket kateqoriyası qalmalıdır' };
  }

  const target = categories.find((c) => c.id === categoryId);
  if (!target) {
    return { ok: false, error: 'Silinəcək kateqoriya tapılmadı' };
  }

  const usedCount = packages.filter((p) => p.category === target.name).length;
  if (usedCount > 0) {
    return {
      ok: false,
      error: `"${target.name}" kateqoriyasında ${usedCount} paket var. Silmək üçün əvvəlcə paketlərin kateqoriyasını dəyişin.`,
    };
  }

  return {
    ok: true,
    categories: categories.filter((c) => c.id !== categoryId),
    removed: target,
  };
}

export function filterPackagesList(
  packages: PackageRecordItem[],
  opts: {
    search: string;
    statusFilter: string;
    categoryFilter: string;
  }
): PackageRecordItem[] {
  const q = opts.search.trim().toLocaleLowerCase('az');
  return packages.filter((item) => {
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

const STORAGE_PREFIX = 'wo:packages:v2:';
const LEGACY_STORAGE_PREFIX = 'wo:packages:v1:';

export interface PersistedPackagesState {
  categories: PackageCategoryItem[];
  packages: PackageRecordItem[];
}

export function loadPackagesState(organizationId: string): PersistedPackagesState {
  const empty: PersistedPackagesState = {
    categories: [],
    packages: [],
  };
  if (typeof window === 'undefined' || !window.localStorage) {
    return empty;
  }
  try {
    window.localStorage.removeItem(`${LEGACY_STORAGE_PREFIX}${organizationId}`);
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${organizationId}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedPackagesState>;
    const categories = Array.isArray(parsed.categories) ? parsed.categories : [];
    const packages = Array.isArray(parsed.packages) ? parsed.packages : [];
    return { categories, packages };
  } catch {
    return empty;
  }
}

export function savePackagesState(
  organizationId: string,
  state: PersistedPackagesState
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
  void syncCatalogState('packages', organizationId, state.categories, state.packages).catch(
    () => {}
  );
}
