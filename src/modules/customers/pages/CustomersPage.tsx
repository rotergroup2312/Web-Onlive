import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  Eye,
  GitMerge,
  Paperclip,
  Plus,
  Search,
  Settings2,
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
import { useAuthStore } from '../../../lib/store/useAuthStore';
import {
  createCustomerApi,
  createCustomerField,
  deleteCustomerAttachmentApi,
  deleteCustomerField,
  fetchCustomerDetail,
  fetchCustomerFields,
  fetchCustomers,
  fetchDuplicates,
  formatDateTimeAz,
  mergeCustomersApi,
  revealCustomerPiiApi,
  uploadCustomerAttachmentApi,
} from '../../crm-journey/services/crmApi';
import type {
  CrmCustomerDetailDto,
  CrmCustomerFieldDefDto,
  CrmCustomerListItem,
  CrmDuplicateProposalDto,
} from '../../crm-journey/types';

export default function CustomersPage() {
  const token = useAuthStore((s) => s.sessionToken);
  const [tab, setTab] = useState<'list' | 'duplicates' | 'fields'>('list');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState<CrmCustomerListItem[]>([]);
  const [fields, setFields] = useState<CrmCustomerFieldDefDto[]>([]);
  const [duplicates, setDuplicates] = useState<CrmDuplicateProposalDto[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<CrmCustomerDetailDto | null>(null);
  const [revealedPii, setRevealedPii] = useState<{ phone: string; email: string } | null>(null);

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    companyName: '',
    phone: '',
    email: '',
    notes: '',
    customFields: {} as Record<string, string>,
  });

  const [newField, setNewField] = useState({
    fieldKey: '',
    label: '',
    fieldType: 'text' as CrmCustomerFieldDefDto['fieldType'],
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, fRes, dRes] = await Promise.all([
        fetchCustomers(search),
        fetchCustomerFields(),
        fetchDuplicates(),
      ]);
      setCustomers(cRes.items);
      setFields(fRes.items);
      setDuplicates(dRes.items);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Müştərilər yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openDetail = async (id: string) => {
    try {
      setRevealedPii(null);
      const res = await fetchCustomerDetail(id);
      setDetail(res.customer);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Müştəri kartı yüklənmədi.', 'error');
    }
  };

  const handleCreate = async () => {
    if (!form.firstName.trim()) {
      toast('Müştəri adını daxil edin.', 'warning');
      return;
    }
    try {
      const res = await createCustomerApi(form);
      toast(
        res.duplicateProposalCreated
          ? 'Müştəri yaradıldı — dublikat aşkarlandı və birləşdirmə təklifi açıldı.'
          : 'Müştəri kartı yaradıldı.',
        res.duplicateProposalCreated ? 'warning' : 'success'
      );
      setCreateOpen(false);
      setForm({ firstName: '', lastName: '', companyName: '', phone: '', email: '', notes: '', customFields: {} });
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Yaratmaq alınmadı.', 'error');
    }
  };

  const handleUploadAttachment = async (customerId: string, file: File) => {
    try {
      await uploadCustomerAttachmentApi(customerId, file);
      toast('Fayl yükləndi.', 'success');
      void openDetail(customerId);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Fayl yüklənmədi.', 'error');
    }
  };

  const handleDownloadAttachment = async (attachmentId: string, fileName: string) => {
    const res = await fetch(`/api/crm/customers/attachments/${encodeURIComponent(attachmentId)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      toast('Faylı endirmək alınmadı.', 'error');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">Müştərilər</h1>
          <p className="text-sm text-[var(--wo-text-muted)]">
            Real verilənlər bazası, şifrələnmiş telefon/e-poçt, dublikat birləşdirmə və tam müraciət tarixçəsi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={tab === 'list' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('list')}>
            Müştərilər ({customers.length})
          </Button>
          <Button variant={tab === 'duplicates' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('duplicates')}>
            <GitMerge className="w-3.5 h-3.5" /> Dublikatlar ({duplicates.length})
          </Button>
          <Button variant={tab === 'fields' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('fields')}>
            <Settings2 className="w-3.5 h-3.5" /> Əlavə sahələr
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Yeni müştəri
          </Button>
        </div>
      </div>

      {tab === 'list' && (
        <>
          <GlassCard className="p-3">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-[var(--wo-text-muted)]" />
              <Input
                placeholder="Ad, soyad, şirkət və ya tam telefon/e-poçt ilə axtar..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </GlassCard>

          <GlassCard className="p-0 overflow-hidden">
            {loading ? (
              <div className="p-5 flex flex-col gap-3">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : customers.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  title="Müştəri tapılmadı"
                  description="Yeni müştəri kartı əlavə edin və ya CRM kanallarından gələn müraciətləri gözləyin."
                  action={<Button onClick={() => setCreateOpen(true)}>Müştəri əlavə et</Button>}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-[var(--wo-glass-border)] text-xs uppercase text-[var(--wo-text-muted)]">
                    <tr>
                      <th className="px-4 py-3">Ad / Şirkət</th>
                      <th className="px-4 py-3">Telefon (maskalı)</th>
                      <th className="px-4 py-3">E-poçt (maskalı)</th>
                      <th className="px-4 py-3">Müraciətlər</th>
                      <th className="px-4 py-3">Fayllar</th>
                      <th className="px-4 py-3 text-right">Əməliyyat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--wo-glass-border)]">
                    {customers.map((c) => (
                      <tr key={c.id} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[var(--wo-text-primary)]">
                            {c.firstName} {c.lastName}
                          </div>
                          {c.companyName && (
                            <div className="text-xs text-[var(--wo-text-muted)]">{c.companyName}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">{c.phoneMasked || '—'}</td>
                        <td className="px-4 py-3 font-mono text-xs">{c.emailMasked || '—'}</td>
                        <td className="px-4 py-3"><Badge tone="info">{c.leadsCount}</Badge></td>
                        <td className="px-4 py-3 text-xs">{c.attachmentsCount}</td>
                        <td className="px-4 py-3 text-right">
                          <Button size="sm" variant="secondary" onClick={() => void openDetail(c.id)}>
                            Kartı aç
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </>
      )}

      {tab === 'duplicates' && (
        <GlassCard className="flex flex-col gap-3">
          {duplicates.length === 0 ? (
            <EmptyState title="Dublikat təklifi yoxdur" description="Telefon və ya e-poçt uyğunluğu tapıldıqda burada görünəcək." />
          ) : (
            duplicates.map((dup) => (
              <div key={dup.id} className="p-4 rounded-2xl glass-surface-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-sm">
                  <Badge tone="warning">Uyğunluq: {dup.matchReason}</Badge>
                  <div className="mt-2">
                    <strong>Əsas:</strong> {dup.primaryCustomer.firstName} {dup.primaryCustomer.lastName} ({dup.primaryCustomer.phoneMasked || dup.primaryCustomer.emailMasked})
                  </div>
                  <div>
                    <strong>Dublikat:</strong> {dup.duplicateCustomer.firstName} {dup.duplicateCustomer.lastName} ({dup.duplicateCustomer.phoneMasked || dup.duplicateCustomer.emailMasked})
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={async () => {
                    await mergeCustomersApi({
                      primaryId: dup.primaryCustomer.id,
                      duplicateId: dup.duplicateCustomer.id,
                      proposalId: dup.id,
                    });
                    toast('Müştərilər uğurla birləşdirildi.', 'success');
                    void loadAll();
                  }}
                >
                  <GitMerge className="w-3.5 h-3.5" /> Birləşdir
                </Button>
              </div>
            ))
          )}
        </GlassCard>
      )}

      {tab === 'fields' && (
        <GlassCard className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <Input
              label="Sahə açarı (ing.)"
              placeholder="voen"
              value={newField.fieldKey}
              onChange={(e) => setNewField((p) => ({ ...p, fieldKey: e.target.value }))}
            />
            <Input
              label="Görünən ad"
              placeholder="VÖEN"
              value={newField.label}
              onChange={(e) => setNewField((p) => ({ ...p, label: e.target.value }))}
            />
            <select
              value={newField.fieldType}
              onChange={(e) => setNewField((p) => ({ ...p, fieldType: e.target.value as CrmCustomerFieldDefDto['fieldType'] }))}
              className="h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
            >
              <option value="text">Mətn</option>
              <option value="number">Rəqəm</option>
              <option value="date">Tarix</option>
              <option value="checkbox">Seçim (Bəli/Xeyr)</option>
            </select>
            <Button
              onClick={async () => {
                if (!newField.fieldKey.trim() || !newField.label.trim()) return;
                await createCustomerField(newField);
                setNewField({ fieldKey: '', label: '', fieldType: 'text' });
                toast('Əlavə sahə yaradıldı.', 'success');
                void loadAll();
              }}
            >
              <Plus className="w-4 h-4" /> Əlavə et
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            {fields.map((f) => (
              <div key={f.id} className="flex items-center justify-between px-4 py-2.5 rounded-xl glass-surface-subtle text-sm">
                <span>
                  <strong>{f.label}</strong> <code className="text-xs text-[var(--wo-text-muted)]">({f.fieldKey} • {f.fieldType})</code>
                </span>
                <Button size="sm" variant="ghost" onClick={async () => { await deleteCustomerField(f.id); void loadAll(); }}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Create Customer Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Yeni müştəri kartı"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Ləğv et</Button>
            <Button onClick={() => void handleCreate()}>Yarat</Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Ad *" value={form.firstName} onChange={(e) => setForm((p) => ({ ...p, firstName: e.target.value }))} />
          <Input label="Soyad" value={form.lastName} onChange={(e) => setForm((p) => ({ ...p, lastName: e.target.value }))} />
          <Input label="Şirkət" value={form.companyName} onChange={(e) => setForm((p) => ({ ...p, companyName: e.target.value }))} />
          <Input label="Telefon" placeholder="+994501234567" value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} />
          <Input label="E-poçt" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} />
          <Input label="Qeydlər" value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} />
          {fields.map((f) => (
            <Input
              key={f.id}
              label={f.label}
              type={f.fieldType === 'number' ? 'number' : f.fieldType === 'date' ? 'date' : 'text'}
              value={form.customFields[f.fieldKey] ?? ''}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  customFields: { ...p.customFields, [f.fieldKey]: e.target.value },
                }))
              }
            />
          ))}
        </div>
      </Modal>

      {/* Customer Detail Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        size="lg"
        title={detail ? `${detail.firstName} ${detail.lastName}` : ''}
      >
        {detail && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl glass-surface-subtle text-sm">
              <div>
                <div>Telefon: <strong className="font-mono">{revealedPii ? revealedPii.phone || '—' : detail.phoneMasked || '—'}</strong></div>
                <div>E-poçt: <strong className="font-mono">{revealedPii ? revealedPii.email || '—' : detail.emailMasked || '—'}</strong></div>
              </div>
              {!revealedPii && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      const pii = await revealCustomerPiiApi(detail.id);
                      setRevealedPii(pii);
                      toast('Əlaqə açıldı və audit edildi.', 'info');
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'İcazə yoxdur.', 'error');
                    }
                  }}
                >
                  <Eye className="w-3.5 h-3.5" /> Göstər (audit edilir)
                </Button>
              )}
            </div>

            <div>
              <h3 className="text-sm font-bold mb-2 flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-[#FF4E00]" /> Fayllar
              </h3>
              <input
                type="file"
                className="text-xs mb-2"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadAttachment(detail.id, file);
                }}
              />
              <div className="flex flex-col gap-1.5">
                {detail.attachments.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-xs px-3 py-2 rounded-xl glass-surface-subtle">
                    <span>{a.fileName} ({Math.round(a.sizeBytes / 1024)} KB)</span>
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => void handleDownloadAttachment(a.id, a.fileName)}>
                        <Download className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await deleteCustomerAttachmentApi(a.id);
                          void openDetail(detail.id);
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-bold mb-2">Bütün müraciətlər və kanallar</h3>
              <div className="flex flex-col gap-2">
                {detail.leads.map((l) => (
                  <Link
                    key={l.id}
                    to={`/crm/leads/${l.id}`}
                    className="flex items-center justify-between px-3 py-2.5 rounded-xl glass-surface-subtle text-xs hover:border-[#FF4E00]"
                    onClick={() => setDetail(null)}
                  >
                    <span>
                      <strong className="font-mono">{l.leadCode}</strong> — {l.channel.name} ({l.category.name})
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge tone="neutral">{l.currentStage?.title || l.status}</Badge>
                      <span className="text-[var(--wo-text-muted)]">{formatDateTimeAz(l.createdAt)}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
