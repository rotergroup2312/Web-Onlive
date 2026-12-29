import { syncDepartmentsState } from '../../../lib/firebase/firestoreSync';
import type {
  DepartmentRecordItem,
  PositionLevel,
  PositionRecordItem,
} from '../types';

export const DEPARTMENT_CATEGORIES = ['Satış', 'Texniki', 'Maliyyə', 'Marketinq'];

export const POSITION_LEVELS: PositionLevel[] = [
  'Mütəxəssis',
  'Rəhbər',
  'Senior',
  'Orta (Middle)',
  'Junior',
];

export function createSeedDepartments(
  organizationId: string
): DepartmentRecordItem[] {
  return [
    {
      id: 'dp-1',
      organizationId,
      title: 'Korporativ Satış Şöbəsi',
      subtitle: 'Rəhbər: Nigar Həsənova · 8 əməkdaş',
      category: 'Satış',
      status: 'active',
      updatedAt: '2025-05-22T12:00:00Z',
    },
    {
      id: 'dp-2',
      organizationId,
      title: 'İT və Veb İnkişaf Şöbəsi',
      subtitle: 'Rəhbər: Murad Əliyev · 6 əməkdaş',
      category: 'Texniki',
      status: 'active',
      updatedAt: '2025-05-21T11:00:00Z',
    },
  ];
}

export function createSeedPositions(
  organizationId: string
): PositionRecordItem[] {
  return [
    {
      id: 'pos-1',
      organizationId,
      title: 'Satış Meneceri',
      departmentId: 'dp-1',
      departmentName: 'Korporativ Satış Şöbəsi',
      level: 'Rəhbər',
      description: 'B2B və korporativ müştəri portfelinin idarə edilməsi',
      status: 'active',
      updatedAt: '2025-05-22T12:00:00Z',
    },
    {
      id: 'pos-2',
      organizationId,
      title: 'Baş Mühəndis',
      departmentId: 'dp-2',
      departmentName: 'İT və Veb İnkişaf Şöbəsi',
      level: 'Rəhbər',
      description: 'Texniki arxitektura və komanda koordinasiyası',
      status: 'active',
      updatedAt: '2025-05-21T11:00:00Z',
    },
    {
      id: 'pos-3',
      organizationId,
      title: 'Full-Stack Proqramçı',
      departmentId: 'dp-2',
      departmentName: 'İT və Veb İnkişaf Şöbəsi',
      level: 'Senior',
      description: 'Veb platforma və ERP modullarının hazırlanması',
      status: 'active',
      updatedAt: '2025-05-21T11:30:00Z',
    },
  ];
}

export function validatePositionTitle(
  rawTitle: string,
  existing: PositionRecordItem[],
  departmentId: string,
  excludeId?: string
): { ok: true; title: string } | { ok: false; error: string } {
  const trimmed = rawTitle.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2) {
    return { ok: false, error: 'Vəzifə adı ən azı 2 simvol olmalıdır' };
  }
  if (trimmed.length > 80) {
    return { ok: false, error: 'Vəzifə adı maksimum 80 simvol ola bilər' };
  }
  const normalized = trimmed.toLocaleLowerCase('az');
  const duplicate = existing.some(
    (p) =>
      p.id !== excludeId &&
      p.departmentId === departmentId &&
      p.title.toLocaleLowerCase('az') === normalized
  );
  if (duplicate) {
    return {
      ok: false,
      error: 'Bu şöbədə eyni adda vəzifə artıq mövcuddur',
    };
  }
  return { ok: true, title: trimmed };
}

export function addPositionToList(
  existing: PositionRecordItem[],
  departments: DepartmentRecordItem[],
  organizationId: string,
  input: {
    title: string;
    departmentId: string;
    level: PositionLevel;
    description?: string;
    status?: 'active' | 'draft';
  }
):
  | { ok: true; positions: PositionRecordItem[]; created: PositionRecordItem }
  | { ok: false; error: string } {
  const dept = departments.find((d) => d.id === input.departmentId);
  const departmentId = dept ? dept.id : 'general';
  const departmentName = dept ? dept.title : 'Ümumi';

  const check = validatePositionTitle(input.title, existing, departmentId);
  if (!check.ok) return check;

  const created: PositionRecordItem = {
    id: `pos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    organizationId,
    title: check.title,
    departmentId,
    departmentName,
    level: input.level,
    description: (input.description ?? '').trim().slice(0, 240),
    status: input.status ?? 'active',
    updatedAt: new Date().toISOString(),
  };

  return {
    ok: true,
    positions: [created, ...existing],
    created,
  };
}

export function updatePositionInList(
  existing: PositionRecordItem[],
  departments: DepartmentRecordItem[],
  positionId: string,
  input: {
    title: string;
    departmentId: string;
    level: PositionLevel;
    description?: string;
    status?: 'active' | 'draft';
  }
):
  | { ok: true; positions: PositionRecordItem[]; updated: PositionRecordItem }
  | { ok: false; error: string } {
  const current = existing.find((p) => p.id === positionId);
  if (!current) {
    return { ok: false, error: 'Vəzifə tapılmadı' };
  }

  const dept = departments.find((d) => d.id === input.departmentId);
  const departmentId = dept ? dept.id : 'general';
  const departmentName = dept ? dept.title : 'Ümumi';

  const check = validatePositionTitle(
    input.title,
    existing,
    departmentId,
    positionId
  );
  if (!check.ok) return check;

  const updated: PositionRecordItem = {
    ...current,
    title: check.title,
    departmentId,
    departmentName,
    level: input.level,
    description:
      input.description !== undefined
        ? input.description.trim().slice(0, 240)
        : current.description,
    status: input.status ?? current.status,
    updatedAt: new Date().toISOString(),
  };

  return {
    ok: true,
    positions: existing.map((p) => (p.id === positionId ? updated : p)),
    updated,
  };
}

export function deletePositionFromList(
  existing: PositionRecordItem[],
  positionId: string
):
  | { ok: true; positions: PositionRecordItem[]; removed: PositionRecordItem }
  | { ok: false; error: string } {
  const target = existing.find((p) => p.id === positionId);
  if (!target) {
    return { ok: false, error: 'Silinəcək vəzifə tapılmadı' };
  }
  return {
    ok: true,
    positions: existing.filter((p) => p.id !== positionId),
    removed: target,
  };
}

export function syncPositionsOnDepartmentRename(
  positions: PositionRecordItem[],
  departmentId: string,
  newDepartmentTitle: string
): PositionRecordItem[] {
  return positions.map((p) =>
    p.departmentId === departmentId
      ? { ...p, departmentName: newDepartmentTitle }
      : p
  );
}

export function filterPositionsList(
  positions: PositionRecordItem[],
  opts: { departmentFilter: string; search?: string }
): PositionRecordItem[] {
  const q = (opts.search ?? '').trim().toLocaleLowerCase('az');
  return positions.filter((p) => {
    if (
      opts.departmentFilter !== 'all' &&
      p.departmentId !== opts.departmentFilter
    ) {
      return false;
    }
    if (!q) return true;
    return (
      p.title.toLocaleLowerCase('az').includes(q) ||
      p.departmentName.toLocaleLowerCase('az').includes(q) ||
      p.level.toLocaleLowerCase('az').includes(q) ||
      p.description.toLocaleLowerCase('az').includes(q)
    );
  });
}

export function filterDepartmentsList(
  departments: DepartmentRecordItem[],
  opts: { search: string; statusFilter: string }
): DepartmentRecordItem[] {
  const q = opts.search.trim().toLocaleLowerCase('az');
  return departments.filter((item) => {
    if (opts.statusFilter !== 'all' && item.status !== opts.statusFilter) {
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

const STORAGE_PREFIX = 'wo:departments:v2:';
const LEGACY_STORAGE_PREFIX = 'wo:departments:v1:';

export interface PersistedDepartmentsState {
  departments: DepartmentRecordItem[];
  positions: PositionRecordItem[];
}

export function loadDepartmentsState(
  organizationId: string
): PersistedDepartmentsState {
  const empty: PersistedDepartmentsState = {
    departments: [],
    positions: [],
  };
  if (typeof window === 'undefined' || !window.localStorage) {
    return empty;
  }
  try {
    window.localStorage.removeItem(`${LEGACY_STORAGE_PREFIX}${organizationId}`);
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${organizationId}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedDepartmentsState>;
    const departments = Array.isArray(parsed.departments) ? parsed.departments : [];
    const positions = Array.isArray(parsed.positions) ? parsed.positions : [];
    return { departments, positions };
  } catch {
    return empty;
  }
}

export function saveDepartmentsState(
  organizationId: string,
  state: PersistedDepartmentsState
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
  void syncDepartmentsState(organizationId, state.departments, state.positions).catch(
    () => {}
  );
}
