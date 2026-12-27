import { useCallback, useEffect, useState } from 'react';
import { Copy, Pencil, Plus, Trash2, Shield } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  GlassCard,
  Input,
  Modal,
  Skeleton,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { PermissionMatrixTree } from '../components/PermissionMatrixTree';
import {
  cloneTenantRoleApi,
  createTenantRoleApi,
  deleteTenantRoleApi,
  fetchTenantAvailablePermissions,
  fetchTenantRoles,
  updateTenantRoleApi,
} from '../services/saasApi';
import type { PermissionCatalogItem, TenantRoleDto } from '../types';

export default function AdminRolesPage() {
  const subscription = useAuthStore((s) => s.subscription);
  const readOnly = Boolean(subscription?.readOnly);

  const [loading, setLoading] = useState(true);
  const [roles, setRoles] = useState<TenantRoleDto[]>([]);
  const [availablePerms, setAvailablePerms] = useState<PermissionCatalogItem[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<TenantRoleDto | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<TenantRoleDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rolesRes, permsRes] = await Promise.all([
        fetchTenantRoles(),
        fetchTenantAvailablePermissions(),
      ]);
      setRoles(rolesRes.items);
      setAvailablePerms(permsRes.items);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Vəzifələri yükləmək alınmadı.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingRole(null);
    setName('');
    setDescription('');
    setSelectedIds(new Set());
    setModalOpen(true);
  };

  const openEditModal = (role: TenantRoleDto) => {
    const allowedSet = new Set(availablePerms.map((p) => p.id));
    setEditingRole(role);
    setName(role.name);
    setDescription(role.description);
    setSelectedIds(new Set(role.permissionIds.filter((id) => allowedSet.has(id))));
    setModalOpen(true);
  };

  const handleToggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleMany = (ids: string[], checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast('Vəzifə adını daxil edin.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const permissionIds = Array.from(selectedIds);
      if (editingRole) {
        await updateTenantRoleApi(editingRole.id, {
          name: name.trim(),
          description: description.trim(),
          permissionIds,
        });
        toast('Vəzifə yeniləndi', 'success');
      } else {
        await createTenantRoleApi({
          name: name.trim(),
          description: description.trim(),
          permissionIds,
        });
        toast('Yeni vəzifə yaradıldı', 'success');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Vəzifəni yadda saxlamaq alınmadı.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleClone = async (role: TenantRoleDto) => {
    try {
      await cloneTenantRoleApi(role.id);
      toast(`"${role.name}" kopyalandı`, 'success');
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Vəzifəni kopyalamaq alınmadı.',
        'error'
      );
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteTenantRoleApi(deleteTarget.id);
      toast('Vəzifə silindi', 'success');
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Vəzifəni silmək alınmadı.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
            Vəzifələr və İcazələr
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Yalnız aktiv planınıza daxil olan və məhdudlaşdırılmamış icazələri vəzifələrə verə bilərsiniz.
          </p>
        </div>
        <Button onClick={openCreateModal} disabled={readOnly}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Yeni vəzifə</span>
        </Button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Skeleton className="h-44 rounded-3xl" />
          <Skeleton className="h-44 rounded-3xl" />
          <Skeleton className="h-44 rounded-3xl" />
        </div>
      ) : roles.length === 0 ? (
        <GlassCard className="p-10 text-center">
          <Shield className="w-10 h-10 text-[#FF4E00] mx-auto mb-3" aria-hidden="true" />
          <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
            Hələ vəzifə yaradılmayıb
          </h2>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            İstifadəçilərinizə dəqiq icazə vermək üçün ilk vəzifəni yaradın.
          </p>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {roles.map((role) => (
            <GlassCard key={role.id} className="flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-bold text-[var(--wo-text-primary)] leading-snug">
                    {role.name}
                  </h2>
                  <span
                    className={`text-xs font-semibold shrink-0 ${
                      role.isActive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-[var(--wo-text-muted)]'
                    }`}
                  >
                    {role.isActive ? 'Aktiv' : 'Deaktiv'}
                  </span>
                </div>
                <p className="text-xs text-[var(--wo-text-muted)] mt-1.5 leading-relaxed">
                  {role.description || 'Təsvir əlavə edilməyib.'}
                </p>
              </div>

              <div className="flex flex-col gap-3 pt-3 border-t border-[var(--wo-glass-border)]">
                <div className="flex items-center gap-3 text-xs text-[var(--wo-text-secondary)] tabular-nums">
                  <span>{role.permissionIds.length} icazə</span>
                  <span>·</span>
                  <span>{role.userCount} istifadəçi</span>
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={readOnly}
                    aria-label={`${role.name} vəzifəsini redaktə et`}
                    onClick={() => openEditModal(role)}
                  >
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={readOnly}
                    aria-label={`${role.name} vəzifəsini kopyala`}
                    onClick={() => void handleClone(role)}
                  >
                    <Copy className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={readOnly || role.isSystem}
                    aria-label={`${role.name} vəzifəsini sil`}
                    onClick={() => setDeleteTarget(role)}
                  >
                    <Trash2 className="w-4 h-4 text-red-500" />
                  </Button>
                </div>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingRole ? `Vəzifəni redaktə et · ${editingRole.name}` : 'Yeni vəzifə yarat'}
        description="Aşağıdakı siyahı yalnız planınıza daxil olan və SuperAdmin tərəfindən icazə verilən əməliyyatlardır."
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Ləğv et
            </Button>
            <Button onClick={() => void handleSave()} loading={saving} disabled={readOnly}>
              Yadda saxla
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Vəzifə adı"
              required
              placeholder="Məs. Satış meneceri"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              label="Təsvir"
              placeholder="Qısa vəzifə izahı"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs text-[var(--wo-text-muted)]">
              <span className="font-semibold text-[var(--wo-text-secondary)]">
                İcazə ağacı (Modul → Ekran → Funksiya)
              </span>
              <span className="tabular-nums">
                Seçilib: {selectedIds.size} / {availablePerms.length}
              </span>
            </div>
            <PermissionMatrixTree
              items={availablePerms}
              selectedIds={selectedIds}
              onToggleId={handleToggleId}
              onToggleMany={handleToggleMany}
              disabled={readOnly}
              emptyText="Planınızda təyin edilə bilən icazə tapılmadı."
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title="Vəzifəni sil"
        description={
          deleteTarget
            ? `"${deleteTarget.name}" vəzifəsini silmək istədiyinizə əminsiniz? Bu əməliyyat geri qaytarılmır.`
            : ''
        }
        confirmLabel="Sil"
        loading={deleting}
        danger
      />
    </div>
  );
}
