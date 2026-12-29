import { syncCatalogState } from '../../../lib/firebase/firestoreSync';
import type { ServiceCategoryItem, ServiceRecordItem } from '../types';

export const DEFAULT_SERVICE_CATEGORIES: Array<{ name: string; description: string }> = [
  { name: 'İT Dəstək', description: 'Texniki dəstək və SLA xidmətləri' },
  { name: 'Quraşdırma', description: 'Sistem və avadanlıq quraşdırılması' },
  { name: 'Konsultasiya', description: 'Biznes və texnoloji məsləhət' },
];

export function createSeedServiceCategories(organizationId: string): ServiceCategoryItem[] {
  return DEFAULT_SERVICE_CATEGORIES.map((c, idx) => ({
    id: `svc-cat-${idx + 1}`,
    organizationId,
    name: c.name,
    description: c.description,
    createdAt: '2025-05-20T09:00:00Z',
  }));
}

export function createSeedServices(organizationId: string): ServiceRecordItem[] {
  return [
    {
      id: 'sv-1',
      organizationId,
      title: 'ERP Sistem Quraşdırılması',
      subtitle: '5 iş günü · komanda təlimi daxil',
      category: 'Quraşdırma',
      status: 'active',
      amount: 1200,
      updatedAt: '2025-05-24T10:00:00Z',
    },
    {
      id: 'sv-2',
      organizationId,
      title: 'Aylıq Texniki Dəstək SLA',
      subtitle: '24/7 prioritet cavablandırma',
      category: 'İT Dəstək',
      status: 'active',
      amount: 350,
      updatedAt: '2025-05-22T16:00:00Z',
    },
  ];
}

export function validateServiceCategoryName(
  rawName: string,
  existing: ServiceCategoryItem[],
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
    return { ok: false, error: 'Bu adda xidmət kateqoriyası artıq mövcuddur' };
  }
  return { ok: true, name: trimmed };
}

export function addServiceCategoryToList(
  existing: ServiceCategoryItem[],
  organizationId: string,
  rawName: string,
  rawDescription = ''
): { ok: true; categories: ServiceCategoryItem[]; created: ServiceCategoryItem } | { ok: false; error: string } {
  const check = validateServiceCategoryName(rawName, existing);
  if (!check.ok) return check;

  const created: ServiceCategoryItem = {
    id: `svc-cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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

export function renameServiceCategoryInLists(
  categories: ServiceCategoryItem[],
  services: ServiceRecordItem[],
  categoryId: string,
  rawNewName: string,
  rawDescription?: string
):
  | {
      ok: true;
      categories: ServiceCategoryItem[];
      services: ServiceRecordItem[];
      oldName: string;
      newName: string;
    }
  | { ok: false; error: string } {
  const target = categories.find((c) => c.id === categoryId);
  if (!target) {
    return { ok: false, error: 'Kateqoriya tapılmadı' };
  }

  const check = validateServiceCategoryName(rawNewName, categories, categoryId);
  if (!check.ok) return check;

  const oldName = target.name;
  const newName = check.name;

  const nextCategories = categories.map((c) =>
    c.id === categoryId
      ? {
          ...c,
          name: newName,
          description:
            rawDescription !== undefined ? rawDescription.trim().slice(0, 200) : c.description,
        }
      : c
  );

  const nextServices =
    oldName === newName
      ? services
      : services.map((s) =>
          s.category === oldName
            ? { ...s, category: newName, updatedAt: new Date().toISOString() }
            : s
        );

  return {
    ok: true,
    categories: nextCategories,
    services: nextServices,
    oldName,
    newName,
  };
}

export function deleteServiceCategoryFromList(
  categories: ServiceCategoryItem[],
  services: ServiceRecordItem[],
  categoryId: string
): { ok: true; categories: ServiceCategoryItem[]; removed: ServiceCategoryItem } | { ok: false; error: string } {
  if (categories.length <= 1) {
    return { ok: false, error: 'Ən azı bir xidmət kateqoriyası qalmalıdır' };
  }

  const target = categories.find((c) => c.id === categoryId);
  if (!target) {
    return { ok: false, error: 'Silinəcək kateqoriya tapılmadı' };
  }

  const usedCount = services.filter((s) => s.category === target.name).length;
  if (usedCount > 0) {
    return {
      ok: false,
      error: `"${target.name}" kateqoriyasında ${usedCount} xidmət var. Silmək üçün əvvəlcə xidmətlərin kateqoriyasını dəyişin.`,
    };
  }

  return {
    ok: true,
    categories: categories.filter((c) => c.id !== categoryId),
    removed: target,
  };
}

export function filterServicesList(
  services: ServiceRecordItem[],
  opts: {
    search: string;
    statusFilter: string;
    categoryFilter: string;
  }
): ServiceRecordItem[] {
  const q = opts.search.trim().toLocaleLowerCase('az');
  return services.filter((item) => {
    if (opts.statusFilter !== 'all' && item.status !== opts.statusFilter) return false;
    if (opts.categoryFilter !== 'all' && item.category !== opts.categoryFilter) return false;
    if (!q) return true;
    return (
      item.title.toLocaleLowerCase('az').includes(q) ||
      item.subtitle.toLocaleLowerCase('az').includes(q) ||
      item.category.toLocaleLowerCase('az').includes(q)
    );
  });
}

const STORAGE_PREFIX = 'wo:services:v2:';
const LEGACY_STORAGE_PREFIX = 'wo:services:v1:';

export interface PersistedServicesState {
  categories: ServiceCategoryItem[];
  services: ServiceRecordItem[];
}

export function loadServicesState(organizationId: string): PersistedServicesState {
  const empty: PersistedServicesState = {
    categories: [],
    services: [],
  };
  if (typeof window === 'undefined' || !window.localStorage) {
    return empty;
  }
  try {
    window.localStorage.removeItem(`${LEGACY_STORAGE_PREFIX}${organizationId}`);
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${organizationId}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedServicesState>;
    const categories = Array.isArray(parsed.categories) ? parsed.categories : [];
    const services = Array.isArray(parsed.services) ? parsed.services : [];
    return { categories, services };
  } catch {
    return empty;
  }
}

export function saveServicesState(
  organizationId: string,
  state: PersistedServicesState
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
  void syncCatalogState('services', organizationId, state.categories, state.services).catch(
    () => {}
  );
}
