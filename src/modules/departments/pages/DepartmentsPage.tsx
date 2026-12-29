import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmDialog,
  Drawer,
  GlassCard,
  Input,
  Modal,
  Select,
  Table,
  Tabs,
  Textarea,
  toast,
  type BadgeTone,
  type TableColumn,
} from '../../../components/ui';
import { useAudit } from '../../../lib/audit/useAudit';
import { onCloudHydrated } from '../../../lib/firebase/cloudEvents';
import { usePermission } from '../../../lib/rbac/usePermission';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { cn } from '../../../lib/utils/cn';
import { formatDateAz } from '../../../lib/utils/format';
import {
  addPositionToList,
  deletePositionFromList,
  DEPARTMENT_CATEGORIES,
  filterDepartmentsList,
  filterPositionsList,
  loadDepartmentsState,
  POSITION_LEVELS,
  saveDepartmentsState,
  syncPositionsOnDepartmentRename,
  updatePositionInList,
} from '../services/departmentsStore';
import type {
  DepartmentRecordItem,
  DepartmentStatus,
  PositionLevel,
  PositionRecordItem,
} from '../types';

const STATUS_META: Record<
  DepartmentStatus,
  { label: string; tone: BadgeTone }
> = {
  active: { label: 'Aktiv', tone: 'success' },
  pending: { label: 'Gözləmədə', tone: 'warning' },
  completed: { label: 'Tamamlandı', tone: 'info' },
  draft: { label: 'Qaralama', tone: 'neutral' },
};

export default function DepartmentsPage() {
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const { can } = usePermission();
  const { logAction } = useAudit();

  const canCreate = can('erp:create');
  const canEdit = can('erp:edit');
  const canDelete = can('erp:delete');

  const [departments, setDepartments] = useState<DepartmentRecordItem[]>(
    () => loadDepartmentsState(activeOrgId).departments
  );
  const [positions, setPositions] = useState<PositionRecordItem[]>(
    () => loadDepartmentsState(activeOrgId).positions
  );

  const loadedOrgRef = useRef(activeOrgId);

  // Sync when switching organization or after cloud hydration
  useEffect(() => {
    const reload = () => {
      const loaded = loadDepartmentsState(activeOrgId);
      loadedOrgRef.current = activeOrgId;
      setDepartments(loaded.departments);
      setPositions(loaded.positions);
    };
    reload();
    setPosDeptFilter('all');
    return onCloudHydrated(reload);
  }, [activeOrgId]);

  // Persist per organization (skip mismatched transient render on org switch)
  useEffect(() => {
    if (loadedOrgRef.current !== activeOrgId) return;
    saveDepartmentsState(activeOrgId, { departments, positions });
  }, [activeOrgId, departments, positions]);

  // Inline "Vəzifə əlavə et" form state
  const [newPosTitle, setNewPosTitle] = useState('');
  const [newPosDeptId, setNewPosDeptId] = useState(
    () => departments[0]?.id ?? 'general'
  );
  const [newPosLevel, setNewPosLevel] = useState<PositionLevel>('Mütəxəssis');
  const [newPosDesc, setNewPosDesc] = useState('');
  const [newPosError, setNewPosError] = useState('');
  const [posDeptFilter, setPosDeptFilter] = useState('all');

  // Position Edit / Create Modal & Delete
  const [posModalOpen, setPosModalOpen] = useState(false);
  const [editingPosition, setEditingPosition] =
    useState<PositionRecordItem | null>(null);
  const [posFormTitle, setPosFormTitle] = useState('');
  const [posFormDeptId, setPosFormDeptId] = useState('general');
  const [posFormLevel, setPosFormLevel] =
    useState<PositionLevel>('Mütəxəssis');
  const [posFormDesc, setPosFormDesc] = useState('');
  const [posFormStatus, setPosFormStatus] = useState<'active' | 'draft'>(
    'active'
  );
  const [posFormError, setPosFormError] = useState('');
  const [deletePosTarget, setDeletePosTarget] =
    useState<PositionRecordItem | null>(null);

  // Department table filters & modals
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<DepartmentRecordItem | null>(
    null
  );
  const [selectedDept, setSelectedDept] =
    useState<DepartmentRecordItem | null>(null);
  const [deleteDeptTarget, setDeleteDeptTarget] =
    useState<DepartmentRecordItem | null>(null);

  // Department Form fields
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formCategory, setFormCategory] = useState(DEPARTMENT_CATEGORIES[0]);
  const [formStatus, setFormStatus] = useState<DepartmentStatus>('active');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');

  // Ensure default deptId stays valid if departments change
  useEffect(() => {
    if (
      newPosDeptId !== 'general' &&
      !departments.some((d) => d.id === newPosDeptId)
    ) {
      setNewPosDeptId(departments[0]?.id ?? 'general');
    }
  }, [departments, newPosDeptId]);

  const departmentOptions = useMemo(
    () => [
      ...departments.map((d) => ({ value: d.id, label: d.title })),
      { value: 'general', label: 'Ümumi (Şöbəsiz)' },
    ],
    [departments]
  );

  const filteredPositions = useMemo(
    () =>
      filterPositionsList(positions, {
        departmentFilter: posDeptFilter,
      }),
    [positions, posDeptFilter]
  );

  const filteredDepartments = useMemo(
    () => filterDepartmentsList(departments, { search, statusFilter }),
    [departments, search, statusFilter]
  );

  const positionCountByDept = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of positions) {
      map.set(p.departmentId, (map.get(p.departmentId) ?? 0) + 1);
    }
    return map;
  }, [positions]);

  // Inline create position
  const handleInlineAddPosition = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    const res = addPositionToList(positions, departments, activeOrgId, {
      title: newPosTitle,
      departmentId: newPosDeptId,
      level: newPosLevel,
      description: newPosDesc,
    });
    if (!res.ok) {
      setNewPosError(res.error);
      return;
    }
    setPositions(res.positions);
    setNewPosTitle('');
    setNewPosDesc('');
    setNewPosError('');
    logAction({
      module: 'departments',
      action: 'create',
      target: res.created.title,
      details: `Yeni vəzifə yaradıldı (${res.created.departmentName} · ${res.created.level}).`,
    });
    toast(`"${res.created.title}" vəzifəsi əlavə edildi`, 'success');
  };

  const openCreatePositionModal = () => {
    setEditingPosition(null);
    setPosFormTitle('');
    setPosFormDeptId(
      posDeptFilter !== 'all'
        ? posDeptFilter
        : departments[0]?.id ?? 'general'
    );
    setPosFormLevel('Mütəxəssis');
    setPosFormDesc('');
    setPosFormStatus('active');
    setPosFormError('');
    setPosModalOpen(true);
  };

  const openEditPositionModal = (pos: PositionRecordItem) => {
    setEditingPosition(pos);
    setPosFormTitle(pos.title);
    setPosFormDeptId(pos.departmentId);
    setPosFormLevel(pos.level);
    setPosFormDesc(pos.description);
    setPosFormStatus(pos.status);
    setPosFormError('');
    setPosModalOpen(true);
  };

  const handleSavePositionModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingPosition) {
      if (!canEdit) return;
      const res = updatePositionInList(
        positions,
        departments,
        editingPosition.id,
        {
          title: posFormTitle,
          departmentId: posFormDeptId,
          level: posFormLevel,
          description: posFormDesc,
          status: posFormStatus,
        }
      );
      if (!res.ok) {
        setPosFormError(res.error);
        return;
      }
      setPositions(res.positions);
      logAction({
        module: 'departments',
        action: 'update',
        target: res.updated.title,
        details: `Vəzifə yeniləndi (${res.updated.departmentName}).`,
      });
      toast('Vəzifə yeniləndi', 'success');
    } else {
      if (!canCreate) return;
      const res = addPositionToList(positions, departments, activeOrgId, {
        title: posFormTitle,
        departmentId: posFormDeptId,
        level: posFormLevel,
        description: posFormDesc,
        status: posFormStatus,
      });
      if (!res.ok) {
        setPosFormError(res.error);
        return;
      }
      setPositions(res.positions);
      logAction({
        module: 'departments',
        action: 'create',
        target: res.created.title,
        details: `Yeni vəzifə yaradıldı (${res.created.departmentName}).`,
      });
      toast(`"${res.created.title}" vəzifəsi əlavə edildi`, 'success');
    }
    setPosModalOpen(false);
  };

  const handleDeletePositionConfirm = () => {
    if (!deletePosTarget) return;
    const res = deletePositionFromList(positions, deletePosTarget.id);
    if (!res.ok) {
      toast(res.error, 'error');
      setDeletePosTarget(null);
      return;
    }
    setPositions(res.positions);
    logAction({
      module: 'departments',
      action: 'delete',
      target: res.removed.title,
      severity: 'warning',
    });
    toast(`"${res.removed.title}" vəzifəsi silindi`, 'info');
    setDeletePosTarget(null);
  };

  // Department CRUD handlers
  const openCreateDepartment = () => {
    setEditingDept(null);
    setFormTitle('');
    setFormSubtitle('');
    setFormCategory(DEPARTMENT_CATEGORIES[0]);
    setFormStatus('active');
    setFormNotes('');
    setFormError('');
    setDeptModalOpen(true);
  };

  const openEditDepartment = (item: DepartmentRecordItem) => {
    setEditingDept(item);
    setFormTitle(item.title);
    setFormSubtitle(item.subtitle);
    setFormCategory(item.category);
    setFormStatus(item.status);
    setFormNotes(item.notes ?? '');
    setFormError('');
    setDeptModalOpen(true);
  };

  const handleSubmitDepartment = (e: React.FormEvent) => {
    e.preventDefault();
    if (formTitle.trim().length < 2) {
      setFormError('Ad sahəsi ən azı 2 simvol olmalıdır');
      return;
    }

    if (editingDept) {
      const nextTitle = formTitle.trim();
      setDepartments((prev) =>
        prev.map((d) =>
          d.id === editingDept.id
            ? {
                ...d,
                title: nextTitle,
                subtitle: formSubtitle.trim() || 'Məlumat yeniləndi',
                category: formCategory,
                status: formStatus,
                notes: formNotes.trim(),
                updatedAt: new Date().toISOString(),
              }
            : d
        )
      );
      if (nextTitle !== editingDept.title) {
        setPositions((prev) =>
          syncPositionsOnDepartmentRename(prev, editingDept.id, nextTitle)
        );
      }
      logAction({
        module: 'departments',
        action: 'update',
        target: nextTitle,
        details: 'Şöbə məlumatları yeniləndi.',
      });
      toast('Şöbə yeniləndi', 'success');
    } else {
      const created: DepartmentRecordItem = {
        id: `dp-${Date.now()}`,
        organizationId: activeOrgId,
        title: formTitle.trim(),
        subtitle: formSubtitle.trim() || formCategory || 'Yeni şöbə',
        category: formCategory,
        status: formStatus,
        notes: formNotes.trim(),
        updatedAt: new Date().toISOString(),
      };
      setDepartments((prev) => [created, ...prev]);
      logAction({
        module: 'departments',
        action: 'create',
        target: created.title,
        details: 'Yeni şöbə yaradıldı.',
      });
      toast('Yeni şöbə əlavə edildi', 'success');
    }
    setDeptModalOpen(false);
  };

  const handleDeleteDepartment = () => {
    if (!deleteDeptTarget) return;
    setDepartments((prev) => prev.filter((d) => d.id !== deleteDeptTarget.id));
    setPositions((prev) =>
      prev.map((p) =>
        p.departmentId === deleteDeptTarget.id
          ? { ...p, departmentId: 'general', departmentName: 'Ümumi' }
          : p
      )
    );
    if (posDeptFilter === deleteDeptTarget.id) {
      setPosDeptFilter('all');
    }
    logAction({
      module: 'departments',
      action: 'delete',
      target: deleteDeptTarget.title,
      severity: 'warning',
    });
    toast(`"${deleteDeptTarget.title}" silindi`, 'info');
    if (selectedDept?.id === deleteDeptTarget.id) setSelectedDept(null);
    setDeleteDeptTarget(null);
  };

  const columns: TableColumn<DepartmentRecordItem>[] = [
    {
      key: 'title',
      header: 'Şöbə',
      sortable: true,
      sortAccessor: (r) => r.title,
      render: (r) => (
        <div className="flex flex-col min-w-0">
          <span className="font-semibold text-[var(--wo-text-primary)] truncate">
            {r.title}
          </span>
          <span className="text-xs text-[var(--wo-text-muted)] truncate">
            {r.subtitle}
          </span>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Kateqoriya',
      sortable: true,
      sortAccessor: (r) => r.category,
      render: (r) => (
        <span className="text-xs text-[var(--wo-text-secondary)]">
          {r.category}
        </span>
      ),
    },
    {
      key: 'positionsCount',
      header: 'Vəzifə sayı',
      align: 'center',
      render: (r) => (
        <Badge tone="neutral">{positionCountByDept.get(r.id) ?? 0}</Badge>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortAccessor: (r) => r.status,
      render: (r) => (
        <Badge tone={STATUS_META[r.status].tone}>
          {STATUS_META[r.status].label}
        </Badge>
      ),
    },
    {
      key: 'updatedAt',
      header: 'Yenilənmə',
      sortable: true,
      sortAccessor: (r) => r.updatedAt,
      render: (r) => (
        <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
          {formatDateAz(r.updatedAt, 'dd MMM yyyy')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Əməliyyatlar',
      align: 'right',
      render: (r) => (
        <div
          className="inline-flex items-center justify-end gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${r.title} bax`}
            onClick={() => setSelectedDept(r)}
          >
            <Eye className="w-4 h-4" />
          </Button>
          {canEdit && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${r.title} redaktə et`}
              onClick={() => openEditDepartment(r)}
            >
              <Pencil className="w-4 h-4" />
            </Button>
          )}
          {canDelete && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${r.title} sil`}
              onClick={() => setDeleteDeptTarget(r)}
            >
              <Trash2 className="w-4 h-4 text-red-500" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Şöbələr və Vəzifələr
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Şirkət şöbələri, rəhbərlər və vəzifə iyerarxiyası
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {canCreate && (
            <>
              <Button
                variant="secondary"
                onClick={openCreatePositionModal}
                leftIcon={<UserPlus className="w-4 h-4" />}
              >
                Yeni vəzifə
              </Button>
              <Button
                onClick={openCreateDepartment}
                leftIcon={<Plus className="w-4 h-4" />}
              >
                Yeni şöbə
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Vəzifələr bölməsi */}
      <GlassCard data-testid="positions-section">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#FF4E00]/15 text-[#FF4E00] flex items-center justify-center shrink-0">
                <Briefcase className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
                  Vəzifələr
                </h2>
                <p className="text-xs text-[var(--wo-text-muted)]">
                  Şöbələr üzrə yeni vəzifələr yaradın, səviyyə təyin edin və idarə edin
                </p>
              </div>
            </div>
            <Badge tone="neutral">{positions.length} vəzifə</Badge>
          </div>

          {canCreate && (
            <form
              onSubmit={handleInlineAddPosition}
              className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr_0.8fr_1fr_auto] gap-3 items-start p-3.5 rounded-2xl border border-[var(--wo-glass-border)] bg-[var(--wo-surface-subtle)]"
            >
              <Input
                value={newPosTitle}
                onChange={(e) => {
                  setNewPosTitle(e.target.value);
                  setNewPosError('');
                }}
                error={newPosError}
                placeholder="Yeni vəzifə adı (məs. QA Mühəndisi)"
                aria-label="Yeni vəzifə adı"
              />
              <Select
                aria-label="Vəzifə şöbəsi"
                value={newPosDeptId}
                onChange={(e) => setNewPosDeptId(e.target.value)}
                options={departmentOptions}
              />
              <Select
                aria-label="Vəzifə səviyyəsi"
                value={newPosLevel}
                onChange={(e) =>
                  setNewPosLevel(e.target.value as PositionLevel)
                }
                options={POSITION_LEVELS.map((lvl) => ({
                  value: lvl,
                  label: lvl,
                }))}
              />
              <Input
                value={newPosDesc}
                onChange={(e) => setNewPosDesc(e.target.value)}
                placeholder="Öhdəlik / qısa təsvir (istəyə bağlı)"
                aria-label="Vəzifə təsviri"
              />
              <Button
                type="submit"
                leftIcon={<UserPlus className="w-4 h-4" />}
                className="w-full md:w-auto"
              >
                Vəzifə əlavə et
              </Button>
            </form>
          )}

          {/* Şöbə üzrə süzgəc çipləri */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPosDeptFilter('all')}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5',
                posDeptFilter === 'all'
                  ? 'bg-[#FF4E00] text-white border-[#FF4E00]'
                  : 'border-[var(--wo-glass-border)] bg-[var(--wo-surface-subtle)] text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
              )}
            >
              <span>Bütün şöbələr</span>
              <span className="opacity-80 tabular-nums">({positions.length})</span>
            </button>
            {departments.map((dept) => {
              const count = positionCountByDept.get(dept.id) ?? 0;
              const isSelected = posDeptFilter === dept.id;
              return (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() =>
                    setPosDeptFilter(isSelected ? 'all' : dept.id)
                  }
                  className={cn(
                    'px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5',
                    isSelected
                      ? 'border-[#FF4E00] bg-[#FF4E00]/15 text-[#FF4E00]'
                      : 'border-[var(--wo-glass-border)] bg-[var(--wo-surface-subtle)] text-[var(--wo-text-primary)]'
                  )}
                >
                  <span>{dept.title}</span>
                  <span className="text-[11px] opacity-70 tabular-nums">
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Vəzifələr siyahısı */}
          {filteredPositions.length === 0 ? (
            <div className="p-6 rounded-2xl border border-dashed border-[var(--wo-glass-border)] text-center text-xs text-[var(--wo-text-muted)]">
              Seçilmiş şöbə üzrə hələ vəzifə əlavə edilməyib.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredPositions.map((pos) => (
                <div
                  key={pos.id}
                  className="p-3.5 rounded-2xl border border-[var(--wo-glass-border)] bg-[var(--wo-surface-subtle)] flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-[var(--wo-text-primary)] truncate">
                          {pos.title}
                        </h3>
                        <Badge
                          tone={pos.status === 'active' ? 'success' : 'neutral'}
                        >
                          {pos.level}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#FF4E00] font-medium mt-0.5 truncate">
                        {pos.departmentName}
                      </p>
                    </div>
                    {(canEdit || canDelete) && (
                      <div className="inline-flex items-center gap-1 shrink-0">
                        {canEdit && (
                          <button
                            type="button"
                            aria-label={`${pos.title} vəzifəsini redaktə et`}
                            onClick={() => openEditPositionModal(pos)}
                            className="p-1.5 rounded-lg text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            aria-label={`${pos.title} vəzifəsini sil`}
                            onClick={() => setDeletePosTarget(pos)}
                            className="p-1.5 rounded-lg text-[var(--wo-text-muted)] hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {pos.description && (
                    <p className="text-xs text-[var(--wo-text-muted)] line-clamp-2">
                      {pos.description}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </GlassCard>

      {/* Şöbələr cədvəli */}
      <GlassCard>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div className="w-full lg:max-w-sm">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Şöbə üzrə axtar..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Şöbə üzrə axtar"
            />
          </div>
          <Tabs
            activeId={statusFilter}
            onChange={setStatusFilter}
            items={[
              { id: 'all', label: 'Hamısı', count: departments.length },
              {
                id: 'active',
                label: 'Aktiv',
                count: departments.filter((r) => r.status === 'active').length,
              },
              {
                id: 'pending',
                label: 'Gözləmədə',
                count: departments.filter((r) => r.status === 'pending').length,
              },
              {
                id: 'completed',
                label: 'Tamamlandı',
                count: departments.filter((r) => r.status === 'completed')
                  .length,
              },
            ]}
          />
        </div>

        <Table
          data={filteredDepartments}
          columns={columns}
          rowKey={(r) => r.id}
          onRowClick={(r) => setSelectedDept(r)}
          emptyAction={
            canCreate ? (
              <Button
                onClick={openCreateDepartment}
                leftIcon={<Plus className="w-4 h-4" />}
              >
                İlk şöbəni yarat
              </Button>
            ) : undefined
          }
        />
      </GlassCard>

      {/* Create / Edit Position Modal */}
      <Modal
        open={posModalOpen}
        onClose={() => setPosModalOpen(false)}
        title={editingPosition ? 'Vəzifəni redaktə et' : 'Yeni vəzifə'}
      >
        <form onSubmit={handleSavePositionModal} className="flex flex-col gap-4">
          <Input
            label="Vəzifə adı"
            required
            value={posFormTitle}
            onChange={(e) => {
              setPosFormTitle(e.target.value);
              setPosFormError('');
            }}
            error={posFormError}
            placeholder="Məs. Satış Meneceri"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Aid olduğu şöbə"
              value={posFormDeptId}
              onChange={(e) => setPosFormDeptId(e.target.value)}
              options={departmentOptions}
            />
            <Select
              label="Səviyyə"
              value={posFormLevel}
              onChange={(e) => setPosFormLevel(e.target.value as PositionLevel)}
              options={POSITION_LEVELS.map((lvl) => ({
                value: lvl,
                label: lvl,
              }))}
            />
          </div>
          <Select
            label="Status"
            value={posFormStatus}
            onChange={(e) =>
              setPosFormStatus(e.target.value as 'active' | 'draft')
            }
            options={[
              { value: 'active', label: 'Aktiv' },
              { value: 'draft', label: 'Qaralama' },
            ]}
          />
          <Textarea
            label="Vəzifə öhdəlikləri / təsvir"
            value={posFormDesc}
            onChange={(e) => setPosFormDesc(e.target.value)}
            placeholder="Əsas məsuliyyətlər və tələblər..."
          />
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setPosModalOpen(false)}
            >
              Ləğv et
            </Button>
            <Button type="submit">Yadda saxla</Button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Department Modal */}
      <Modal
        open={deptModalOpen}
        onClose={() => setDeptModalOpen(false)}
        title={editingDept ? 'Şöbə redaktə et' : 'Yeni şöbə'}
      >
        <form onSubmit={handleSubmitDepartment} className="flex flex-col gap-4">
          <Input
            label="Ad / Başlıq"
            required
            value={formTitle}
            onChange={(e) => {
              setFormTitle(e.target.value);
              setFormError('');
            }}
            error={formError}
            placeholder="Məs. Korporativ Satış Şöbəsi"
          />
          <Input
            label="Qısa izah"
            value={formSubtitle}
            onChange={(e) => setFormSubtitle(e.target.value)}
            placeholder="Rəhbər və əməkdaş sayı"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Kateqoriya"
              value={formCategory}
              onChange={(e) => setFormCategory(e.target.value)}
              options={DEPARTMENT_CATEGORIES.map((c) => ({
                value: c,
                label: c,
              }))}
            />
            <Select
              label="Status"
              value={formStatus}
              onChange={(e) =>
                setFormStatus(e.target.value as DepartmentStatus)
              }
              options={[
                { value: 'active', label: 'Aktiv' },
                { value: 'pending', label: 'Gözləmədə' },
                { value: 'completed', label: 'Tamamlandı' },
                { value: 'draft', label: 'Qaralama' },
              ]}
            />
          </div>
          <Textarea
            label="Əlavə qeydlər"
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
            placeholder="İstəyə bağlı qeyd..."
          />
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDeptModalOpen(false)}
            >
              Ləğv et
            </Button>
            <Button type="submit">Yadda saxla</Button>
          </div>
        </form>
      </Modal>

      {/* Department Detail Drawer */}
      <Drawer
        open={Boolean(selectedDept)}
        onClose={() => setSelectedDept(null)}
        title={selectedDept?.title}
        subtitle={selectedDept?.category}
      >
        {selectedDept && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <Badge tone={STATUS_META[selectedDept.status].tone}>
                {STATUS_META[selectedDept.status].label}
              </Badge>
              <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
                {formatDateAz(selectedDept.updatedAt)}
              </span>
            </div>
            <div className="glass-surface-subtle rounded-2xl p-4 space-y-3 text-sm">
              <div>
                <span className="text-xs text-[var(--wo-text-muted)] block">
                  Təsvir
                </span>
                <span className="font-medium text-[var(--wo-text-primary)]">
                  {selectedDept.subtitle}
                </span>
              </div>
              <div>
                <span className="text-xs text-[var(--wo-text-muted)] block">
                  Bu şöbədəki vəzifələr
                </span>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {positions
                    .filter((p) => p.departmentId === selectedDept.id)
                    .map((p) => (
                      <Badge key={p.id} tone="neutral">
                        {p.title} ({p.level})
                      </Badge>
                    ))}
                  {positions.filter((p) => p.departmentId === selectedDept.id)
                    .length === 0 && (
                    <span className="text-xs text-[var(--wo-text-muted)]">
                      Vəzifə təyin edilməyib
                    </span>
                  )}
                </div>
              </div>
              {selectedDept.notes && (
                <div>
                  <span className="text-xs text-[var(--wo-text-muted)] block">
                    Qeydlər
                  </span>
                  <p className="text-[var(--wo-text-secondary)] mt-0.5 leading-relaxed">
                    {selectedDept.notes}
                  </p>
                </div>
              )}
            </div>
            <div className="flex gap-2">
              {canEdit && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const item = selectedDept;
                    setSelectedDept(null);
                    openEditDepartment(item);
                  }}
                  leftIcon={<Pencil className="w-4 h-4" />}
                >
                  Redaktə et
                </Button>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteDeptTarget)}
        onClose={() => setDeleteDeptTarget(null)}
        onConfirm={handleDeleteDepartment}
        title="Şöbəni silmək istəyirsiniz?"
        description={`"${deleteDeptTarget?.title ?? ''}" sistemdən birdəfəlik silinəcək.`}
        confirmLabel="Sil"
      />

      <ConfirmDialog
        open={Boolean(deletePosTarget)}
        onClose={() => setDeletePosTarget(null)}
        onConfirm={handleDeletePositionConfirm}
        title="Vəzifəni silmək istəyirsiniz?"
        description={`"${deletePosTarget?.title ?? ''}" vəzifəsi silinəcək.`}
        confirmLabel="Sil"
      />
    </div>
  );
}
