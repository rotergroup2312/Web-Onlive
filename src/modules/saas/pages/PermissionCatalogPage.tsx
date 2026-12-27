import { useCallback, useEffect, useState } from 'react';
import { Plus, Power, ShieldAlert } from 'lucide-react';
import {
  Button,
  Checkbox,
  GlassCard,
  Input,
  Modal,
  Skeleton,
  toast,
} from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import {
  createPermissionCatalogItem,
  fetchPermissionCatalog,
  togglePermissionCatalogItem,
} from '../services/saasApi';
import type { PermissionCatalogItem } from '../types';

export default function PermissionCatalogPage() {
  const role = useAuthStore((s) => s.user.role);
  const isSuperAdmin = role === 'SuperAdmin';

  const [items, setItems] = useState<PermissionCatalogItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    moduleKey: '',
    moduleLabel: '',
    screenKey: '',
    screenLabel: '',
    actionKey: '',
    actionLabel: '',
    isCustom: true,
    description: '',
  });

  const loadData = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchPermissionCatalog(true);
      setItems(res.items);
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Kataloq yüklənmədi.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async () => {
    setSaving(true);
    try {
      await createPermissionCatalogItem(form);
      toast('Yeni icazə əlavə edildi', 'success');
      setModalOpen(false);
      setForm({
        moduleKey: '',
        moduleLabel: '',
        screenKey: '',
        screenLabel: '',
        actionKey: '',
        actionLabel: '',
        isCustom: true,
        description: '',
      });
      await loadData();
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Əlavə etmək olmadı.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (item: PermissionCatalogItem) => {
    try {
      await togglePermissionCatalogItem(item.id, !item.isActive);
      toast(
        item.isActive ? 'İcazə deaktiv edildi' : 'İcazə aktivləşdirildi',
        'info',
        item.code
      );
      await loadData();
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Dəyişiklik alınmadı.');
    }
  };

  if (!isSuperAdmin) {
    return (
      <GlassCard className="max-w-xl mx-auto my-10 p-8 text-center flex flex-col items-center gap-3">
        <ShieldAlert className="w-8 h-8 text-red-500" aria-hidden="true" />
        <h1 className="text-lg font-bold">Giriş məhdudlaşdırılıb</h1>
      </GlassCard>
    );
  }

  const filtered = items.filter((i) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      i.code.toLowerCase().includes(q) ||
      i.moduleLabel.toLowerCase().includes(q) ||
      i.screenLabel.toLowerCase().includes(q) ||
      i.actionLabel.toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
            Dinamik İcazə Kataloqu
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Kod dəyişmədən yeni modul, ekran və ekrana xas əlavə funksiyalar əlavə edin.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="w-4 h-4" />
          Yeni İcazə
        </Button>
      </div>

      <div className="max-w-sm">
        <Input
          placeholder="Modul, ekran və ya kod axtar..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-5 flex flex-col gap-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[var(--wo-glass-border)] text-xs text-[var(--wo-text-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Modul</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Ekran</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Funksiya</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Kod</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Əməliyyat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--wo-glass-border)]">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                    <td className="px-4 py-2.5 text-xs font-medium">{item.moduleLabel}</td>
                    <td className="px-4 py-2.5 text-xs text-[var(--wo-text-secondary)]">
                      {item.screenLabel}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {item.actionLabel}
                      {item.isCustom ? ' · xüsusi' : ''}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-mono text-[var(--wo-text-muted)]">
                      {item.code}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <span className={item.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--wo-text-muted)]'}>
                        {item.isActive ? 'Aktiv' : 'Deaktiv'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button variant="ghost" size="sm" onClick={() => void handleToggle(item)}>
                        <Power className="w-3.5 h-3.5" />
                        {item.isActive ? 'Deaktiv et' : 'Aktiv et'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Kataloqa Yeni İcazə Əlavə Et"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Ləğv et
            </Button>
            <Button onClick={() => void handleCreate()} loading={saving}>
              Əlavə et
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Modul açarı (ing.)"
              placeholder="məs. logistics"
              value={form.moduleKey}
              onChange={(e) => setForm((f) => ({ ...f, moduleKey: e.target.value }))}
            />
            <Input
              label="Modul adı"
              placeholder="Məs. Logistika"
              value={form.moduleLabel}
              onChange={(e) => setForm((f) => ({ ...f, moduleLabel: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Ekran açarı (ing.)"
              placeholder="məs. deliveries"
              value={form.screenKey}
              onChange={(e) => setForm((f) => ({ ...f, screenKey: e.target.value }))}
            />
            <Input
              label="Ekran adı"
              placeholder="Məs. Çatdırılmalar"
              value={form.screenLabel}
              onChange={(e) => setForm((f) => ({ ...f, screenLabel: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Funksiya açarı (ing.)"
              placeholder="məs. dispatch"
              value={form.actionKey}
              onChange={(e) => setForm((f) => ({ ...f, actionKey: e.target.value }))}
            />
            <Input
              label="Funksiya adı"
              placeholder="Məs. Kuryerə təyin et"
              value={form.actionLabel}
              onChange={(e) => setForm((f) => ({ ...f, actionLabel: e.target.value }))}
            />
          </div>
          <Checkbox
            checked={form.isCustom}
            onChange={(e) => setForm((f) => ({ ...f, isCustom: e.target.checked }))}
            label="Ekrana xas əlavə (custom) funksiya kimi işarələ"
          />
          <Input
            label="Qısa təsvir"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
        </div>
      </Modal>
    </div>
  );
}
