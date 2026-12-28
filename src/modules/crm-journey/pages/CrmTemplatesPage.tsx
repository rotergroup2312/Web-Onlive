import { useCallback, useEffect, useState } from 'react';
import { Bell, Save } from 'lucide-react';
import { Badge, Button, GlassCard, Input, Skeleton, toast } from '../../../components/ui';
import { fetchTemplates, saveTemplateApi } from '../services/crmApi';
import type { CrmTemplateDto } from '../types';

const VARS = [
  '{{customer_name}}',
  '{{lead_code}}',
  '{{channel_name}}',
  '{{stage_title}}',
  '{{task_title}}',
  '{{due_at}}',
  '{{assignee_name}}',
];

export default function CrmTemplatesPage() {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<CrmTemplateDto[]>([]);
  const [editing, setEditing] = useState<CrmTemplateDto | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTemplates();
      setItems(res.items);
      if (!editing && res.items[0]) setEditing(res.items[0]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Şablonlar yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [editing]);

  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    if (!editing) return;
    try {
      await saveTemplateApi({
        templateKey: editing.templateKey,
        channel: editing.channel,
        subject: editing.subject,
        bodyTemplate: editing.bodyTemplate,
        isActive: editing.isActive,
      });
      toast('Şablon saxlanıldı.', 'success');
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Saxlanılmadı.', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">Bildiriş Şablonları</h1>
        <p className="text-sm text-[var(--wo-text-muted)]">
          Sistemdaxili, E-poçt, Telegram, WhatsApp və SMS şablonlarını dəyişənlərlə idarə edin.
        </p>
      </div>

      {loading ? (
        <Skeleton className="h-64 rounded-3xl" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <GlassCard className="flex flex-col gap-2">
            {items.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setEditing(tpl)}
                className={`text-left px-3.5 py-2.5 rounded-xl cursor-pointer flex items-center justify-between ${
                  editing?.id === tpl.id ? 'bg-[#FF4E00] text-white' : 'glass-surface-subtle'
                }`}
              >
                <div>
                  <div className="text-sm font-semibold">{tpl.templateKey}</div>
                  <div className="text-[11px] opacity-80">{tpl.channel}</div>
                </div>
                <Badge tone={tpl.isActive ? 'success' : 'neutral'}>{tpl.isActive ? 'Aktiv' : 'Passiv'}</Badge>
              </button>
            ))}
          </GlassCard>

          <GlassCard className="lg:col-span-2 flex flex-col gap-4">
            {editing && (
              <>
                <div className="flex items-center gap-2 font-bold">
                  <Bell className="w-5 h-5 text-[#FF4E00]" />
                  {editing.templateKey} — {editing.channel}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {VARS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() =>
                        setEditing((p) =>
                          p ? { ...p, bodyTemplate: `${p.bodyTemplate} ${v}` } : p
                        )
                      }
                      className="px-2 py-1 rounded-lg text-[11px] font-mono glass-surface-subtle border border-[var(--wo-glass-border)] cursor-pointer hover:border-[#FF4E00]"
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <Input
                  label="Başlıq (Subject)"
                  value={editing.subject}
                  onChange={(e) => setEditing((p) => (p ? { ...p, subject: e.target.value } : p))}
                />
                <div>
                  <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Mətn şablonu</label>
                  <textarea
                    rows={6}
                    value={editing.bodyTemplate}
                    onChange={(e) =>
                      setEditing((p) => (p ? { ...p, bodyTemplate: e.target.value } : p))
                    }
                    className="w-full rounded-xl px-3 py-2 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
                  />
                </div>
                <div className="flex justify-end">
                  <Button onClick={() => void handleSave()}>
                    <Save className="w-4 h-4" /> Şablonu saxla
                  </Button>
                </div>
              </>
            )}
          </GlassCard>
        </div>
      )}
    </div>
  );
}
