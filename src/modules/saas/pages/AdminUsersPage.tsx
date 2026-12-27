import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, Trash2, Users } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  GlassCard,
  Input,
  Modal,
  Select,
  Skeleton,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import {
  createTenantUserApi,
  deleteTenantUserApi,
  fetchTenantRoles,
  fetchTenantSubscription,
  fetchTenantUsers,
  resetTenantUserPasswordApi,
  updateTenantUserApi,
} from '../services/saasApi';
import type { TenantRoleDto, TenantUserDto } from '../types';

export default function AdminUsersPage() {
  const subscription = useAuthStore((s) => s.subscription);
  const setSaasContext = useAuthStore((s) => s.setSaasContext);
  const readOnly = Boolean(subscription?.readOnly);

  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<TenantUserDto[]>([]);
  const [roles, setRoles] = useState<TenantRoleDto[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<TenantUserDto | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [title, setTitle] = useState('');
  const [tenantRoleId, setTenantRoleId] = useState('');
  const [saving, setSaving] = useState(false);

  const [resetTarget, setResetTarget] = useState<TenantUserDto | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetting, setResetting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<TenantUserDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [usersRes, rolesRes, subRes] = await Promise.all([
        fetchTenantUsers(),
        fetchTenantRoles(),
        fetchTenantSubscription(),
      ]);
      setUsers(usersRes.items);
      setRoles(rolesRes.items);
      setSaasContext({
        subscription: subRes.subscription,
        permissionsVersion: subRes.permissionsVersion,
        deniedOverrideCodes: subRes.deniedOverrideCodes,
      });
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'İstifadəçiləri yükləmək alınmadı.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [setSaasContext]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const maxUsers = subscription?.limits.maxUsers ?? 0;
  const currentUsers = subscription?.usage.users ?? users.length;
  const userLimitReached = maxUsers > 0 && currentUsers >= maxUsers;

  const openCreateModal = () => {
    setEditingUser(null);
    setFullName('');
    setEmail('');
    setPassword('');
    setTitle('');
    setTenantRoleId(roles.find((r) => r.isActive)?.id ?? '');
    setFormOpen(true);
  };

  const openEditModal = (user: TenantUserDto) => {
    setEditingUser(user);
    setFullName(user.fullName);
    setEmail(user.email);
    setPassword('');
    setTitle(user.title);
    setTenantRoleId(user.tenantRoleId ?? '');
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!fullName.trim()) {
      toast('Ad və soyad daxil edin.', 'warning');
      return;
    }
    if (!tenantRoleId) {
      toast('İstifadəçi üçün vəzifə seçin.', 'warning');
      return;
    }
    setSaving(true);
    try {
      if (editingUser) {
        await updateTenantUserApi(editingUser.id, {
          fullName: fullName.trim(),
          title: title.trim(),
          tenantRoleId,
        });
        toast('İstifadəçi yeniləndi', 'success');
      } else {
        if (!email.trim() || password.length < 8) {
          toast('Düzgün e-poçt və ən azı 8 simvollu şifrə daxil edin.', 'warning');
          setSaving(false);
          return;
        }
        await createTenantUserApi({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          title: title.trim(),
          tenantRoleId,
        });
        toast('Yeni istifadəçi yaradıldı', 'success');
      }
      setFormOpen(false);
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Əməliyyat zamanı xəta baş verdi.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (user: TenantUserDto) => {
    try {
      await updateTenantUserApi(user.id, { isActive: !user.isActive });
      toast(user.isActive ? 'İstifadəçi deaktiv edildi' : 'İstifadəçi aktiv edildi', 'success');
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Status dəyişdirilə bilmədi.',
        'error'
      );
    }
  };

  const handleResetPassword = async () => {
    if (!resetTarget || newPassword.length < 8) {
      toast('Yeni şifrə ən azı 8 simvol olmalıdır.', 'warning');
      return;
    }
    setResetting(true);
    try {
      await resetTenantUserPasswordApi(resetTarget.id, newPassword);
      toast('Şifrə sıfırlandı', 'success');
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Şifrə sıfırlana bilmədi.',
        'error'
      );
    } finally {
      setResetting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteTenantUserApi(deleteTarget.id);
      toast('İstifadəçi silindi', 'success');
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'İstifadəçi silinə bilmədi.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const roleOptions = roles.map((r) => ({
    value: r.id,
    label: r.isActive ? r.name : `${r.name} (deaktiv)`,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
            İstifadəçilər
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1 tabular-nums">
            Təşkilat istifadəçiləri: {currentUsers} / {maxUsers > 0 ? maxUsers : 'Limitsiz'}
            {userLimitReached ? ' · Limitə çatılıb' : ''}
          </p>
        </div>
        <Button onClick={openCreateModal} disabled={readOnly || userLimitReached}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Yeni istifadəçi</span>
        </Button>
      </div>

      {userLimitReached && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300"
        >
          Plan üzrə maksimum istifadəçi limitinə ({currentUsers} / {maxUsers}) çatılıb. Mövcud istifadəçilər qorunur, yeni istifadəçi yaratmaq üçün planı yüksəldin.
        </div>
      )}

      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-4 flex flex-col gap-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : users.length === 0 ? (
          <div className="p-10 text-center">
            <Users className="w-10 h-10 text-[#FF4E00] mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm text-[var(--wo-text-muted)]">
              Hələ əlavə edilmiş istifadəçi yoxdur.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[var(--wo-glass-border)] text-xs text-[var(--wo-text-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">İstifadəçi</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Vəzifə</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Son giriş</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Əməliyyatlar
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--wo-glass-border)]">
                {users.map((u) => (
                  <tr
                    key={u.id}
                    className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[var(--wo-text-primary)]">
                        {u.fullName}
                      </div>
                      <div className="text-xs text-[var(--wo-text-muted)]">
                        {u.email}
                        {u.title ? ` · ${u.title}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--wo-text-secondary)] whitespace-nowrap">
                      {u.tenantRole?.name || 'Təyin edilməyib'}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => void handleToggleActive(u)}
                        className={`font-semibold cursor-pointer disabled:opacity-50 ${
                          u.isActive
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[var(--wo-text-muted)]'
                        }`}
                      >
                        {u.isActive ? 'Aktiv' : 'Deaktiv'}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--wo-text-muted)] tabular-nums whitespace-nowrap">
                      {u.lastLoginAt
                        ? new Date(u.lastLoginAt).toLocaleString('az-AZ')
                        : 'Heç vaxt'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={readOnly}
                          aria-label={`${u.fullName} redaktə et`}
                          onClick={() => openEditModal(u)}
                        >
                          <Pencil className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={readOnly}
                          aria-label={`${u.fullName} şifrəsini sıfırla`}
                          onClick={() => {
                            setResetTarget(u);
                            setNewPassword('');
                          }}
                        >
                          <KeyRound className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={readOnly}
                          aria-label={`${u.fullName} sil`}
                          onClick={() => setDeleteTarget(u)}
                        >
                          <Trash2 className="w-4 h-4 text-red-500" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingUser ? 'İstifadəçini redaktə et' : 'Yeni istifadəçi yarat'}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Ləğv et
            </Button>
            <Button onClick={() => void handleSave()} loading={saving} disabled={readOnly}>
              Yadda saxla
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Input
            label="Ad və Soyad"
            required
            placeholder="Məs. Leyla Əliyeva"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
          {!editingUser && (
            <>
              <Input
                label="E-poçt ünvanı"
                type="email"
                required
                placeholder="leyla@sirket.az"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Input
                label="İlkin şifrə (ən azı 8 simvol)"
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </>
          )}
          <Input
            label="Təşkilatdakı başlıq (ixtiyari)"
            placeholder="Məs. Baş mühasib"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Select
            label="Vəzifə (Rol)"
            required
            placeholder="Vəzifə seçin"
            options={roleOptions}
            value={tenantRoleId}
            onChange={(e) => setTenantRoleId(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title="Şifrəni sıfırla"
        description={resetTarget ? `${resetTarget.fullName} (${resetTarget.email})` : ''}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetTarget(null)}>
              Ləğv et
            </Button>
            <Button onClick={() => void handleResetPassword()} loading={resetting}>
              Yenilə
            </Button>
          </>
        }
      >
        <Input
          label="Yeni şifrə (ən azı 8 simvol)"
          type="password"
          required
          placeholder="Yeni güclü şifrə"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title="İstifadəçini sil"
        description={
          deleteTarget
            ? `"${deleteTarget.fullName}" hesabını silmək istədiyinizə əminsiniz? Bütün aktiv sessiyaları dərhal ləğv ediləcək.`
            : ''
        }
        confirmLabel="Sil"
        loading={deleting}
        danger
      />
    </div>
  );
}
