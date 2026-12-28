import { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  KeyRound,
  Plus,
  Send,
  Tag,
  Trash2,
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
  createChannel,
  createChannelCategory,
  deleteChannel,
  deleteChannelCategory,
  fetchAdapters,
  fetchChannelCategories,
  fetchChannels,
  fetchJourneys,
  fetchTeamMembers,
  rotateChannelSecret,
  testChannelLead,
  updateChannel,
} from '../services/crmApi';
import type {
  CrmAdapterDescriptor,
  CrmChannelCategoryDto,
  CrmChannelDto,
  CrmJourneySummaryDto,
  CrmTeamMember,
} from '../types';

export default function CrmChannelsPage() {
  const [loading, setLoading] = useState(true);
  const [channels, setChannels] = useState<CrmChannelDto[]>([]);
  const [categories, setCategories] = useState<CrmChannelCategoryDto[]>([]);
  const [adapters, setAdapters] = useState<CrmAdapterDescriptor[]>([]);
  const [journeys, setJourneys] = useState<CrmJourneySummaryDto[]>([]);
  const [team, setTeam] = useState<CrmTeamMember[]>([]);

  const [catOpen, setCatOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catColor, setCatColor] = useState('#FF4E00');

  const [chOpen, setChOpen] = useState(false);
  const [editing, setEditing] = useState<CrmChannelDto | null>(null);
  const [secretBanner, setSecretBanner] = useState<{ channelName: string; secret: string } | null>(null);

  const [form, setForm] = useState({
    name: '',
    description: '',
    categoryId: '',
    adapterType: 'manual',
    connectionMode: 'manual' as 'manual' | 'api' | 'webhook' | 'import',
    journeyId: '',
    strategy: 'fixed' as 'fixed' | 'round_robin' | 'least_load',
    fixedAssigneeId: '',
    supervisorUserId: '',
    assigneePool: [] as string[],
    respectSchedule: true,
    respectLeave: true,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ch, cat, ad, jr, tm] = await Promise.all([
        fetchChannels(),
        fetchChannelCategories(),
        fetchAdapters(),
        fetchJourneys(),
        fetchTeamMembers(),
      ]);
      setChannels(ch.items);
      setCategories(cat.items);
      setAdapters(ad.items);
      setJourneys(jr.items);
      setTeam(tm.items);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Kanallar yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      description: '',
      categoryId: categories[0]?.id || '',
      adapterType: 'web_form_api',
      connectionMode: 'api',
      journeyId: journeys[0]?.id || '',
      strategy: 'fixed',
      fixedAssigneeId: team[0]?.id || '',
      supervisorUserId: team[0]?.id || '',
      assigneePool: team.map((u) => u.id),
      respectSchedule: true,
      respectLeave: true,
    });
    setChOpen(true);
  };

  const openEdit = (ch: CrmChannelDto) => {
    setEditing(ch);
    setForm({
      name: ch.name,
      description: ch.description,
      categoryId: ch.categoryId,
      adapterType: ch.adapterType,
      connectionMode: ch.connectionMode,
      journeyId: ch.journeyId || '',
      strategy: ch.assignmentRule?.strategy || 'fixed',
      fixedAssigneeId: ch.assignmentRule?.fixedAssigneeId || '',
      supervisorUserId: ch.assignmentRule?.supervisorUserId || '',
      assigneePool: ch.assignmentRule?.assigneePool || [],
      respectSchedule: ch.assignmentRule?.respectSchedule ?? true,
      respectLeave: ch.assignmentRule?.respectLeave ?? true,
    });
    setChOpen(true);
  };

  const handleSaveChannel = async () => {
    if (!form.name.trim() || !form.categoryId) {
      toast('Kanal adı və kateqoriyanı daxil edin.', 'warning');
      return;
    }
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      categoryId: form.categoryId,
      adapterType: form.adapterType,
      connectionMode: form.connectionMode,
      journeyId: form.journeyId || null,
      assignmentRule: {
        strategy: form.strategy,
        fixedAssigneeId: form.fixedAssigneeId || null,
        supervisorUserId: form.supervisorUserId || null,
        assigneePool: form.assigneePool,
        respectSchedule: form.respectSchedule,
        respectLeave: form.respectLeave,
      },
    };
    try {
      if (editing) {
        await updateChannel(editing.id, payload);
        toast('Kanal yeniləndi.', 'success');
      } else {
        const res = await createChannel(payload);
        if (res.item.webhookSecretOnce) {
          setSecretBanner({ channelName: res.item.name, secret: res.item.webhookSecretOnce });
        }
        toast('Yeni kanal yaradıldı.', 'success');
      }
      setChOpen(false);
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Kanal saxlanılmadı.', 'error');
    }
  };

  const togglePoolUser = (userId: string) => {
    setForm((prev) => ({
      ...prev,
      assigneePool: prev.assigneePool.includes(userId)
        ? prev.assigneePool.filter((id) => id !== userId)
        : [...prev.assigneePool, userId],
    }));
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">Müştəri Kanalları</h1>
          <p className="text-sm text-[var(--wo-text-muted)]">
            Sosial media, veb-form, zəng, e-poçt, webhook və plugin adapterlərini kod yazmadan qoşun.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setCatOpen(true)}>
            <Tag className="w-4 h-4" /> Kateqoriyalar
          </Button>
          <Button onClick={openCreate}>
            <Plus className="w-4 h-4" /> Yeni kanal
          </Button>
        </div>
      </div>

      {secretBanner && (
        <GlassCard className="border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm">
            <strong className="text-[var(--wo-text-primary)]">
              {secretBanner.channelName} — Webhook HMAC gizli açarı (yalnız bir dəfə göstərilir):
            </strong>
            <div className="font-mono text-xs mt-1 break-all">{secretBanner.secret}</div>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard.writeText(secretBanner.secret);
                toast('Kopyalandı.', 'success');
              }}
            >
              <Copy className="w-3.5 h-3.5" /> Kopyala
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSecretBanner(null)}>Bağla</Button>
          </div>
        </GlassCard>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-44 rounded-3xl" />
          <Skeleton className="h-44 rounded-3xl" />
        </div>
      ) : channels.length === 0 ? (
        <GlassCard className="p-8">
          <EmptyState
            title="Hələ kanal yaradılmayıb"
            description="İlk müraciət kanalını yaradın, müştəri yolu və məsul əməkdaş qaydası təyin edin."
            action={<Button onClick={openCreate}>Yeni kanal yarat</Button>}
          />
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {channels.map((ch) => (
            <GlassCard key={ch.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-[var(--wo-text-primary)]">{ch.name}</h3>
                    <Badge tone={ch.isActive ? 'success' : 'danger'}>
                      {ch.isActive ? 'Aktiv' : 'Deaktiv'}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[var(--wo-text-muted)] mt-1">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ch.category.color }} />
                    <span>{ch.category.name}</span>
                    <span>•</span>
                    <span>{ch.adapterType}</span>
                    <span>•</span>
                    <span>{ch.leadsCount} müraciət</span>
                  </div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => openEdit(ch)}>Redaktə</Button>
              </div>

              <div className="text-xs glass-surface-subtle rounded-xl p-2.5 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--wo-text-muted)]">Webhook:</span>
                  <code className="font-mono text-[11px] truncate">{ch.webhookUrl}</code>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--wo-text-muted)]">Yol:</span>
                  <strong>{ch.journey?.name || 'Bağlı deyil'}</strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--wo-text-muted)]">Bölgü:</span>
                  <strong>{ch.assignmentRule?.strategy || 'Təyin edilməyib'}</strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  size="sm"
                  onClick={async () => {
                    try {
                      const res = await testChannelLead(ch.id);
                      toast(`Test müraciəti yaradıldı: ${res.leadCode}`, 'success');
                      void loadAll();
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'Test alınmadı.', 'error');
                    }
                  }}
                >
                  <Send className="w-3.5 h-3.5" /> Test müraciəti göndər
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const res = await rotateChannelSecret(ch.id);
                    setSecretBanner({ channelName: ch.name, secret: res.webhookSecretOnce });
                  }}
                >
                  <KeyRound className="w-3.5 h-3.5" /> Açarı yenilə
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await deleteChannel(ch.id);
                    toast('Kanal deaktiv/silindi.', 'info');
                    void loadAll();
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {/* Channel Create/Edit Modal */}
      <Modal
        open={chOpen}
        onClose={() => setChOpen(false)}
        title={editing ? 'Kanalı redaktə et' : 'Yeni kanal yarat'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setChOpen(false)}>Ləğv et</Button>
            <Button onClick={() => void handleSaveChannel()}>Saxla</Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Kanal adı *" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} />
          <div>
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Kateqoriya *</label>
            <select
              value={form.categoryId}
              onChange={(e) => setForm((p) => ({ ...p, categoryId: e.target.value }))}
              className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            >
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Adapter (Plugin)</label>
            <select
              value={form.adapterType}
              onChange={(e) => setForm((p) => ({ ...p, adapterType: e.target.value }))}
              className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            >
              {adapters.map((a) => (
                <option key={a.adapterType} value={a.adapterType}>
                  {a.label} {a.status === 'plugin_ready' ? '(Plugin)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Qoşulma rejimi</label>
            <select
              value={form.connectionMode}
              onChange={(e) => setForm((p) => ({ ...p, connectionMode: e.target.value as 'manual' | 'api' | 'webhook' | 'import' }))}
              className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            >
              <option value="manual">Əl ilə daxiletmə</option>
              <option value="api">REST API (Veb-form)</option>
              <option value="webhook">Webhook (HMAC)</option>
              <option value="import">Fayl importu (CSV/Excel)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Bağlı müştəri yolu</label>
            <select
              value={form.journeyId}
              onChange={(e) => setForm((p) => ({ ...p, journeyId: e.target.value }))}
              className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            >
              <option value="">Yol seçilməyib</option>
              {journeys.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
            </select>
          </div>

          <div className="sm:col-span-2 h-px bg-[var(--wo-glass-border)] my-1" />

          <div>
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Bölgü üsulu</label>
            <select
              value={form.strategy}
              onChange={(e) => setForm((p) => ({ ...p, strategy: e.target.value as 'fixed' | 'round_robin' | 'least_load' }))}
              className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            >
              <option value="fixed">Sabit əməkdaş</option>
              <option value="round_robin">Növbəli bölgü (Round-Robin)</option>
              <option value="least_load">İş yükünə görə (Least-Load)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Nəzarətçi (Fallback)</label>
            <select
              value={form.supervisorUserId}
              onChange={(e) => setForm((p) => ({ ...p, supervisorUserId: e.target.value }))}
              className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            >
              <option value="">Seçilməyib</option>
              {team.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
            </select>
          </div>

          {form.strategy === 'fixed' ? (
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Sabit icraçı</label>
              <select
                value={form.fixedAssigneeId}
                onChange={(e) => setForm((p) => ({ ...p, fixedAssigneeId: e.target.value }))}
                className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
              >
                <option value="">Seçilməyib</option>
                {team.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
              </select>
            </div>
          ) : (
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">İcraçı hovuzu</label>
              <div className="flex flex-wrap gap-2">
                {team.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => togglePoolUser(u.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs border cursor-pointer ${
                      form.assigneePool.includes(u.id)
                        ? 'bg-[#FF4E00] text-white border-[#FF4E00]'
                        : 'glass-surface-subtle border-[var(--wo-glass-border)]'
                    }`}
                  >
                    {u.fullName}
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={form.respectSchedule} onChange={(e) => setForm((p) => ({ ...p, respectSchedule: e.target.checked }))} />
            İş saatlarını nəzərə al
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={form.respectLeave} onChange={(e) => setForm((p) => ({ ...p, respectLeave: e.target.checked }))} />
            Məzuniyyət və əvəzedicini nəzərə al
          </label>
        </div>
      </Modal>

      {/* Categories Modal */}
      <Modal
        open={catOpen}
        onClose={() => setCatOpen(false)}
        title="Kanal kateqoriyaları"
      >
        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <Input placeholder="Yeni kateqoriya adı" value={catName} onChange={(e) => setCatName(e.target.value)} />
            <input type="color" value={catColor} onChange={(e) => setCatColor(e.target.value)} className="h-10 w-12 rounded-xl border border-[var(--wo-glass-border)]" />
            <Button
              onClick={async () => {
                if (!catName.trim()) return;
                await createChannelCategory({ name: catName.trim(), color: catColor });
                setCatName('');
                void loadAll();
              }}
            >
              Əlavə et
            </Button>
          </div>
          <div className="flex flex-col gap-2 mt-2">
            {categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between px-3 py-2 rounded-xl glass-surface-subtle text-sm">
                <span className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full" style={{ backgroundColor: c.color }} />
                  {c.name} <span className="text-xs text-[var(--wo-text-muted)]">({c.channelsCount} kanal)</span>
                </span>
                {c.channelsCount === 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await deleteChannelCategory(c.id);
                      void loadAll();
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
