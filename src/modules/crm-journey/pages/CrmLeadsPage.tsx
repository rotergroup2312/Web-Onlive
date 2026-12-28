import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Filter,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  Badge,
  Button,
  EmptyState,
  GlassCard,
  Input,
  Modal,
  Skeleton,
  toast,
} from '../../../components/ui';
import {
  createManualLead,
  fetchChannelCategories,
  fetchChannels,
  fetchLeads,
  fetchTeamMembers,
  formatDateTimeAz,
  importLeadsFile,
} from '../services/crmApi';
import type {
  CrmChannelCategoryDto,
  CrmChannelDto,
  CrmLeadListItem,
  CrmTeamMember,
} from '../types';

const STATUS_META: Record<string, { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }> = {
  NEW: { label: 'Yeni', tone: 'info' },
  IN_PROGRESS: { label: 'İcrada', tone: 'warning' },
  WAITING: { label: 'Gözləmədə', tone: 'neutral' },
  WON: { label: 'Satış (Uğurlu)', tone: 'success' },
  LOST: { label: 'İtirildi', tone: 'danger' },
};

export default function CrmLeadsPage() {
  const [loading, setLoading] = useState(true);
  const [leads, setLeads] = useState<CrmLeadListItem[]>([]);
  const [channels, setChannels] = useState<CrmChannelDto[]>([]);
  const [categories, setCategories] = useState<CrmChannelCategoryDto[]>([]);
  const [team, setTeam] = useState<CrmTeamMember[]>([]);

  const [filterChannelId, setFilterChannelId] = useState('');
  const [filterCategoryId, setFilterCategoryId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterAssigneeId, setFilterAssigneeId] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importChannelId, setImportChannelId] = useState('');

  const [form, setForm] = useState({
    channelId: '',
    firstName: '',
    lastName: '',
    companyName: '',
    phone: '',
    email: '',
    estimatedValue: '',
    summary: '',
  });

  const loadRefs = useCallback(async () => {
    try {
      const [chRes, catRes, teamRes] = await Promise.all([
        fetchChannels(),
        fetchChannelCategories(),
        fetchTeamMembers(),
      ]);
      setChannels(chRes.items);
      setCategories(catRes.items);
      setTeam(teamRes.items);
      if (!form.channelId && chRes.items[0]) {
        setForm((prev) => ({ ...prev, channelId: chRes.items[0].id }));
      }
      if (!importChannelId && chRes.items[0]) {
        setImportChannelId(chRes.items[0].id);
      }
    } catch {
      // Handled by main loader
    }
  }, [form.channelId, importChannelId]);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchLeads({
        channelId: filterChannelId || undefined,
        categoryId: filterCategoryId || undefined,
        status: filterStatus || undefined,
        assignedUserId: filterAssigneeId || undefined,
        from: filterFrom || undefined,
        to: filterTo || undefined,
      });
      setLeads(res.items);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Müraciətlər yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [filterChannelId, filterCategoryId, filterStatus, filterAssigneeId, filterFrom, filterTo]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  const handleCreate = async () => {
    if (!form.channelId || !form.firstName.trim()) {
      toast('Kanal seçin və müştəri adını daxil edin.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await createManualLead({
        channelId: form.channelId,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        companyName: form.companyName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        estimatedValue: Number(form.estimatedValue) || 0,
        summary: form.summary.trim(),
      });
      toast(
        res.matchedExisting
          ? `Müraciət yaradıldı (${res.lead.leadCode}) — mövcud müştəriyə bağlandı.`
          : `Yeni müraciət yaradıldı (${res.lead.leadCode}).`,
        'success'
      );
      setCreateOpen(false);
      setForm((p) => ({
        ...p,
        firstName: '',
        lastName: '',
        companyName: '',
        phone: '',
        email: '',
        estimatedValue: '',
        summary: '',
      }));
      void loadLeads();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Müraciət yaradılmadı.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleImport = async () => {
    if (!importChannelId || !importFile) {
      toast('Kanal və CSV/Excel faylı seçin.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await importLeadsFile(importChannelId, importFile);
      toast(`${res.completed}/${res.totalRows} müraciət uğurla import edildi.`, 'success');
      setImportOpen(false);
      setImportFile(null);
      void loadLeads();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'İmport xətası.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
            Müraciətlər
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-0.5">
            Bütün kanallardan daxil olan vahid müraciət siyahısı və icra vəziyyəti.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => void loadLeads()}>
            <RefreshCw className="w-4 h-4" /> Yenilə
          </Button>
          <Button variant="secondary" onClick={() => setImportOpen(true)}>
            <Upload className="w-4 h-4" /> CSV/Excel import
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Yeni müraciət
          </Button>
        </div>
      </div>

      {/* Filters */}
      <GlassCard className="p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--wo-text-muted)] mb-3">
          <Filter className="w-3.5 h-3.5" /> Filtrlər
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <select
            value={filterChannelId}
            onChange={(e) => setFilterChannelId(e.target.value)}
            className="h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
          >
            <option value="">Bütün kanallar</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>{ch.name}</option>
            ))}
          </select>
          <select
            value={filterCategoryId}
            onChange={(e) => setFilterCategoryId(e.target.value)}
            className="h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
          >
            <option value="">Bütün kateqoriyalar</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>{cat.name}</option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
          >
            <option value="">Bütün statuslar</option>
            {Object.entries(STATUS_META).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
          <select
            value={filterAssigneeId}
            onChange={(e) => setFilterAssigneeId(e.target.value)}
            className="h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
          >
            <option value="">Bütün əməkdaşlar</option>
            {team.map((u) => (
              <option key={u.id} value={u.id}>{u.fullName}</option>
            ))}
          </select>
          <Input
            type="date"
            value={filterFrom}
            onChange={(e) => setFilterFrom(e.target.value)}
            aria-label="Başlanğıc tarix"
          />
          <Input
            type="date"
            value={filterTo}
            onChange={(e) => setFilterTo(e.target.value)}
            aria-label="Son tarix"
          />
        </div>
      </GlassCard>

      {/* Table */}
      <GlassCard className="overflow-hidden p-0">
        {loading ? (
          <div className="p-5 flex flex-col gap-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : leads.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title="Müraciət tapılmadı"
              description={
                channels.length === 0
                  ? 'Başlamaq üçün əvvəlcə Kanallar bölməsində ilk kanalınızı yaradın.'
                  : 'Seçilmiş filtrlərə uyğun müraciət yoxdur.'
              }
              action={
                channels.length === 0 ? (
                  <Link to="/crm/channels">
                    <Button>Kanallara keç</Button>
                  </Link>
                ) : (
                  <Button onClick={() => setCreateOpen(true)}>Yeni müraciət əlavə et</Button>
                )
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[var(--wo-glass-border)] text-xs uppercase text-[var(--wo-text-muted)]">
                <tr>
                  <th className="px-4 py-3">Kod</th>
                  <th className="px-4 py-3">Müştəri</th>
                  <th className="px-4 py-3">Kanal / Kateqoriya</th>
                  <th className="px-4 py-3">Mərhələ</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Məsul əməkdaş</th>
                  <th className="px-4 py-3">Məbləğ</th>
                  <th className="px-4 py-3">Tarix</th>
                  <th className="px-4 py-3 text-right">Əməliyyat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--wo-glass-border)]">
                {leads.map((lead) => {
                  const st = STATUS_META[lead.status] ?? { label: lead.status, tone: 'neutral' as const };
                  const custName =
                    [lead.customer.firstName, lead.customer.lastName].filter(Boolean).join(' ') ||
                    lead.customer.companyName ||
                    'Müştəri';
                  return (
                    <tr key={lead.id} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                      <td className="px-4 py-3 font-mono font-semibold text-[var(--wo-text-primary)]">
                        {lead.leadCode}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--wo-text-primary)]">{custName}</div>
                        <div className="text-xs text-[var(--wo-text-muted)]">
                          {lead.customer.phoneMasked || lead.customer.emailMasked || lead.customer.companyName || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--wo-text-primary)]">{lead.channel.name}</div>
                        <span
                          className="inline-flex items-center gap-1.5 text-xs text-[var(--wo-text-muted)] mt-0.5"
                        >
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: lead.category.color }}
                          />
                          {lead.category.name}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[var(--wo-text-secondary)]">
                        {lead.currentStage?.title || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                      <td className="px-4 py-3 text-[var(--wo-text-secondary)]">
                        {lead.assignedUserName || 'Təyin edilməyib'}
                      </td>
                      <td className="px-4 py-3 font-medium whitespace-nowrap">
                        {lead.estimatedValue > 0 ? `${lead.estimatedValue} ${lead.currency}` : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--wo-text-muted)] whitespace-nowrap">
                        {formatDateTimeAz(lead.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link to={`/crm/leads/${lead.id}`}>
                          <Button variant="ghost" size="sm">
                            Aç <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Manual Create Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Yeni müraciət əlavə et"
        description="Əl ilə daxil edilən müraciət seçilmiş kanalın müştəri yoluna və bölgü qaydasına yönləndirilir."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Ləğv et</Button>
            <Button loading={saving} onClick={() => void handleCreate()}>Yarat</Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Kanal *</label>
            <select
              value={form.channelId}
              onChange={(e) => setForm((p) => ({ ...p, channelId: e.target.value }))}
              className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            >
              <option value="">Kanal seçin...</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.name} ({ch.category.name})</option>
              ))}
            </select>
          </div>
          <Input
            label="Ad *"
            value={form.firstName}
            onChange={(e) => setForm((p) => ({ ...p, firstName: e.target.value }))}
          />
          <Input
            label="Soyad"
            value={form.lastName}
            onChange={(e) => setForm((p) => ({ ...p, lastName: e.target.value }))}
          />
          <Input
            label="Telefon"
            placeholder="+994501234567"
            value={form.phone}
            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
          />
          <Input
            label="E-poçt"
            type="email"
            placeholder="name@company.az"
            value={form.email}
            onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
          />
          <Input
            label="Şirkət"
            value={form.companyName}
            onChange={(e) => setForm((p) => ({ ...p, companyName: e.target.value }))}
          />
          <Input
            label="Təxmini məbləğ (AZN)"
            type="number"
            value={form.estimatedValue}
            onChange={(e) => setForm((p) => ({ ...p, estimatedValue: e.target.value }))}
          />
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Müraciət məzmunu</label>
            <textarea
              rows={3}
              value={form.summary}
              onChange={(e) => setForm((p) => ({ ...p, summary: e.target.value }))}
              className="w-full rounded-xl px-3 py-2 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            />
          </div>
        </div>
      </Modal>

      {/* Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="CSV / Excel faylından import"
        description="Sütun adları: ad (first_name), soyad (last_name), telefon (phone), e_poct (email), sirket (company), qeyd (summary)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setImportOpen(false)}>Ləğv et</Button>
            <Button loading={saving} onClick={() => void handleImport()}>İmport et</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div>
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Hədəf kanal *</label>
            <select
              value={importChannelId}
              onChange={(e) => setImportChannelId(e.target.value)}
              className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            >
              <option value="">Kanal seçin...</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.name}</option>
              ))}
            </select>
          </div>
          <input
            type="file"
            accept=".csv,.xlsx"
            onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
            className="text-sm text-[var(--wo-text-primary)]"
          />
        </div>
      </Modal>
    </div>
  );
}
