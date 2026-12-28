import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GitBranch, Plus } from 'lucide-react';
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
  createJourneyApi,
  fetchJourneys,
  formatDateTimeAz,
} from '../services/crmApi';
import type { CrmJourneySummaryDto } from '../types';

export default function CrmJourneysPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<CrmJourneySummaryDto[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchJourneys();
      setItems(res.items);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Yollar yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    if (!name.trim()) {
      toast('Yolun adını daxil edin.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await createJourneyApi({ name: name.trim(), description: description.trim() });
      toast('Yeni müştəri yolu yaradıldı.', 'success');
      setCreateOpen(false);
      setName('');
      setDescription('');
      navigate(`/crm/journeys/${res.journey.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Yaratmaq alınmadı.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">Müştəri Yolları</h1>
          <p className="text-sm text-[var(--wo-text-muted)]">
            Qaralama/aktiv versiyalı drag-and-drop konstruktor və avtomatlaşdırma qaydaları.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" /> Yeni yol yarat
        </Button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-36 rounded-3xl" />
          <Skeleton className="h-36 rounded-3xl" />
        </div>
      ) : items.length === 0 ? (
        <GlassCard className="p-8">
          <EmptyState
            title="Müştəri yolu yoxdur"
            description="İlk müştəri yolunu yaradın, mərhələləri vizual qurub kanallara bağlayın."
            action={<Button onClick={() => setCreateOpen(true)}>İlk yolu yarat</Button>}
          />
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((j) => (
            <GlassCard key={j.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#FF4E00]/15 text-[#FF4E00] flex items-center justify-center shrink-0">
                    <GitBranch className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[var(--wo-text-primary)]">{j.name}</h3>
                    <p className="text-xs text-[var(--wo-text-muted)]">
                      {j.channelsCount} kanal • {j.leadsCount} müraciət
                    </p>
                  </div>
                </div>
              </div>
              {j.description && (
                <p className="text-xs text-[var(--wo-text-secondary)]">{j.description}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {j.activeVersionNumber !== null && (
                  <Badge tone="success">Aktiv: v{j.activeVersionNumber}</Badge>
                )}
                {j.draftVersionNumber !== null && (
                  <Badge tone="warning">Qaralama: v{j.draftVersionNumber}</Badge>
                )}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[var(--wo-glass-border)] mt-auto">
                <span className="text-[11px] text-[var(--wo-text-muted)]">
                  Yenilənib: {formatDateTimeAz(j.updatedAt)}
                </span>
                <Link to={`/crm/journeys/${j.id}`}>
                  <Button size="sm">Konstruktoru aç</Button>
                </Link>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Yeni müştəri yolu"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Ləğv et</Button>
            <Button loading={saving} onClick={() => void handleCreate()}>Yarat və aç</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Input label="Yolun adı *" value={name} onChange={(e) => setName(e.target.value)} placeholder="Məs: Standart satış yolu" />
          <Input label="Təsvir" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}
