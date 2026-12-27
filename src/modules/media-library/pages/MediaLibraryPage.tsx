import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  FileImage,
  FileText,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UploadCloud,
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
  Skeleton,
  Table,
  Tabs,
  Textarea,
  toast,
  type BadgeTone,
  type TableColumn,
} from '../../../components/ui';
import { useAudit } from '../../../lib/audit/useAudit';
import { usePermission } from '../../../lib/rbac/usePermission';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { cn } from '../../../lib/utils/cn';
import { formatDateAz } from '../../../lib/utils/format';
import {
  extractFileNameFromUrl,
  formatMediaBytes,
  isAllowedMediaExtension,
  isPreviewableImageUrl,
  MEDIA_UPLOAD_LIMITS,
  validateMediaLinkUrl,
} from '../services/mediaValidation';
import {
  createMediaItemApi,
  deleteMediaItemApi,
  fetchMediaLibraryItems,
  updateMediaItemApi,
  uploadMediaFileApi,
} from '../services/mediaLibraryApi';
import type {
  MediaItemStatus,
  MediaLibraryItemDto,
  MediaSourceType,
} from '../types';

const CATEGORIES = ['Banner', 'Məhsul', 'Loqo', 'Sənəd'];

const STATUS_META: Record<MediaItemStatus, { label: string; tone: BadgeTone }> = {
  active: { label: 'Aktiv', tone: 'success' },
  pending: { label: 'Gözləmədə', tone: 'warning' },
  completed: { label: 'Tamamlandı', tone: 'info' },
  draft: { label: 'Qaralama', tone: 'neutral' },
};

function readImageDimensions(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = `${img.naturalWidth}×${img.naturalHeight}`;
      URL.revokeObjectURL(objectUrl);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

function MediaThumbnail({
  url,
  title,
  mimeType,
  sourceType,
  size = 'sm',
}: {
  url: string;
  title: string;
  mimeType?: string | null;
  sourceType: MediaSourceType;
  size?: 'sm' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [url]);

  const showImg = Boolean(url && !imgFailed && isPreviewableImageUrl(url, mimeType));

  if (size === 'lg') {
    return (
      <div className="w-full rounded-2xl border border-[var(--wo-glass-border)] bg-black/20 overflow-hidden flex items-center justify-center min-h-[180px] max-h-[280px]">
        {showImg ? (
          <img
            src={url}
            alt={title}
            onError={() => setImgFailed(true)}
            className="max-h-[260px] w-auto object-contain p-2"
          />
        ) : (
          <div className="flex flex-col items-center gap-2 py-8 px-4 text-center">
            {mimeType === 'application/pdf' ? (
              <FileText className="w-10 h-10 text-[#FF4E00]" />
            ) : sourceType === 'link' ? (
              <Link2 className="w-10 h-10 text-[#FF4E00]" />
            ) : (
              <FileImage className="w-10 h-10 text-[var(--wo-text-muted)]" />
            )}
            <span className="text-xs text-[var(--wo-text-muted)] break-all max-w-sm">
              {url || 'Önbaxış mövcud deyil'}
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-10 h-10 rounded-xl border border-[var(--wo-glass-border)] bg-black/20 overflow-hidden flex items-center justify-center shrink-0">
      {showImg ? (
        <img
          src={url}
          alt={title}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : sourceType === 'link' ? (
        <Link2 className="w-4 h-4 text-[#FF4E00]" />
      ) : (
        <FileImage className="w-4 h-4 text-[var(--wo-text-muted)]" />
      )}
    </div>
  );
}

export default function MediaLibraryPage() {
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const activeWebsiteId = useAuthStore((s) => s.activeWebsiteId);
  const { can } = usePermission();
  const { logAction } = useAudit();

  const canCreate = can('site:create');
  const canEdit = can('site:edit');
  const canDelete = can('site:delete');

  const [records, setRecords] = useState<MediaLibraryItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MediaLibraryItemDto | null>(null);
  const [selected, setSelected] = useState<MediaLibraryItemDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaLibraryItemDto | null>(null);

  // Form fields
  const [sourceType, setSourceType] = useState<MediaSourceType>('upload');
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formCategory, setFormCategory] = useState(CATEGORIES[0]);
  const [formStatus, setFormStatus] = useState<MediaItemStatus>('active');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');

  // Upload state
  const [uploadedAssetId, setUploadedAssetId] = useState<string | null>(null);
  const [uploadedUrl, setUploadedUrl] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedMimeType, setUploadedMimeType] = useState<string | null>(null);
  const [uploadedSizeBytes, setUploadedSizeBytes] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [dragging, setDragging] = useState(false);

  // Link state
  const [linkUrl, setLinkUrl] = useState('');
  const [fetchToServer, setFetchToServer] = useState(false);
  const [linkError, setLinkError] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchMediaLibraryItems();
      setRecords(list);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Media faylları yüklənə bilmədi',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, activeWebsiteId]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('az');
    return records.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLocaleLowerCase('az').includes(q) ||
        item.subtitle.toLocaleLowerCase('az').includes(q) ||
        item.category.toLocaleLowerCase('az').includes(q) ||
        item.url.toLocaleLowerCase('az').includes(q)
      );
    });
  }, [records, search, statusFilter]);

  const resetModalForm = () => {
    setFormTitle('');
    setFormSubtitle('');
    setFormCategory(CATEGORIES[0]);
    setFormStatus('active');
    setFormNotes('');
    setFormError('');
    setSourceType('upload');
    setUploadedAssetId(null);
    setUploadedUrl('');
    setUploadedFileName(null);
    setUploadedMimeType(null);
    setUploadedSizeBytes(null);
    setUploadError('');
    setLinkUrl('');
    setFetchToServer(false);
    setLinkError('');
  };

  const openCreate = () => {
    setEditing(null);
    resetModalForm();
    setModalOpen(true);
  };

  const openEdit = (item: MediaLibraryItemDto) => {
    setEditing(item);
    setFormTitle(item.title);
    setFormSubtitle(item.subtitle);
    setFormCategory(item.category);
    setFormStatus(item.status);
    setFormNotes(item.notes ?? '');
    setFormError('');
    setSourceType(item.sourceType);
    if (item.sourceType === 'link') {
      setLinkUrl(item.url);
      setUploadedAssetId(null);
      setUploadedUrl('');
      setUploadedFileName(null);
      setUploadedMimeType(item.mimeType);
      setUploadedSizeBytes(item.sizeBytes);
    } else {
      setUploadedAssetId(item.assetId);
      setUploadedUrl(item.url);
      setUploadedFileName(item.fileName ?? item.title);
      setUploadedMimeType(item.mimeType);
      setUploadedSizeBytes(item.sizeBytes);
      setLinkUrl('');
    }
    setFetchToServer(false);
    setUploadError('');
    setLinkError('');
    setModalOpen(true);
  };

  const handleFileSelect = async (file: File | undefined) => {
    if (!file) return;
    setUploadError('');

    if (!isAllowedMediaExtension(file.name)) {
      setUploadError(
        'Yalnız png, jpg, jpeg, webp, gif, svg, pdf və woff2 formatları dəstəklənir.'
      );
      return;
    }
    if (file.size > MEDIA_UPLOAD_LIMITS.MAX_FILE_BYTES) {
      setUploadError('Fayl ölçüsü maksimum 10 MB limitini aşır.');
      return;
    }

    setUploading(true);
    try {
      const [dims, uploaded] = await Promise.all([
        readImageDimensions(file),
        uploadMediaFileApi(file),
      ]);
      setUploadedAssetId(uploaded.assetId);
      setUploadedUrl(uploaded.url);
      setUploadedFileName(uploaded.fileName);
      setUploadedMimeType(uploaded.mimeType);
      setUploadedSizeBytes(uploaded.sizeBytes);
      if (!formTitle.trim()) {
        setFormTitle(uploaded.fileName);
        setFormError('');
      }
      if (!formSubtitle.trim()) {
        const sizeLabel = formatMediaBytes(uploaded.sizeBytes);
        setFormSubtitle([dims, sizeLabel].filter(Boolean).join(' · '));
      }
      toast(`"${uploaded.fileName}" faylı yükləndi`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Fayl yüklənə bilmədi';
      setUploadError(msg);
      toast(msg, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleCopyUrl = async (url: string) => {
    if (!url) return;
    const fullUrl = url.startsWith('/') ? `${window.location.origin}${url}` : url;
    try {
      await navigator.clipboard.writeText(fullUrl);
      toast('Media linki buferə kopyalandı', 'success');
    } catch {
      toast('Link kopyalana bilmədi', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formTitle.trim().length < 2) {
      setFormError('Ad sahəsi ən azı 2 simvol olmalıdır');
      return;
    }

    if (uploading) {
      toast('Fayl yüklənməsi tamamlanana qədər gözləyin', 'info');
      return;
    }

    if (sourceType === 'upload') {
      if (!uploadedAssetId && !uploadedUrl) {
        setUploadError('Zəhmət olmasa cihazdan bir fayl seçib yükləyin.');
        return;
      }
    } else {
      const check = validateMediaLinkUrl(linkUrl, false);
      if (!check.ok) {
        setLinkError(check.error);
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        title: formTitle.trim(),
        subtitle: formSubtitle.trim(),
        category: formCategory,
        status: formStatus,
        sourceType,
        url: sourceType === 'link' ? linkUrl.trim() : uploadedUrl,
        assetId: sourceType === 'upload' ? uploadedAssetId : null,
        fileName: sourceType === 'upload' ? uploadedFileName : null,
        mimeType: sourceType === 'upload' ? uploadedMimeType : null,
        sizeBytes: sourceType === 'upload' ? uploadedSizeBytes : null,
        notes: formNotes.trim(),
        fetchToServer: sourceType === 'link' ? fetchToServer : false,
      };

      if (editing) {
        const updated = await updateMediaItemApi(editing.id, payload);
        setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        logAction({
          module: 'media-library',
          action: 'update',
          target: updated.title,
          details: 'Media faylı məlumatları yeniləndi.',
        });
        toast('Fayl yeniləndi', 'success');
      } else {
        const created = await createMediaItemApi(payload);
        setRecords((prev) => [created, ...prev]);
        logAction({
          module: 'media-library',
          action: 'create',
          target: created.title,
          details:
            sourceType === 'link'
              ? 'Yeni media linklə əlavə edildi.'
              : 'Yeni media faylı yükləndi.',
        });
        toast('Yeni fayl əlavə edildi', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Fayl saxlanılarkən xəta baş verdi',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMediaItemApi(deleteTarget.id);
      setRecords((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      logAction({
        module: 'media-library',
        action: 'delete',
        target: deleteTarget.title,
        severity: 'warning',
      });
      toast(`"${deleteTarget.title}" silindi`, 'info');
      if (selected?.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Silmək mümkün olmadı', 'error');
    }
  };

  const linkValidation = useMemo(
    () => (linkUrl.trim() ? validateMediaLinkUrl(linkUrl, false) : null),
    [linkUrl]
  );

  const columns: TableColumn<MediaLibraryItemDto>[] = [
    {
      key: 'title',
      header: 'Fayl',
      sortable: true,
      sortAccessor: (r) => r.title,
      render: (r) => (
        <div className="flex items-center gap-3 min-w-0">
          <MediaThumbnail
            url={r.url}
            title={r.title}
            mimeType={r.mimeType}
            sourceType={r.sourceType}
            size="sm"
          />
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-[var(--wo-text-primary)] truncate">
                {r.title}
              </span>
              <span
                className={cn(
                  'text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 inline-flex items-center gap-1',
                  r.sourceType === 'link'
                    ? 'bg-sky-500/15 text-sky-400'
                    : 'bg-[#FF4E00]/15 text-[#FF4E00]'
                )}
              >
                {r.sourceType === 'link' ? 'Link' : 'Fayl'}
              </span>
            </div>
            <span className="text-xs text-[var(--wo-text-muted)] truncate">
              {r.subtitle}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Kateqoriya',
      sortable: true,
      sortAccessor: (r) => r.category,
      render: (r) => (
        <span className="text-xs text-[var(--wo-text-secondary)]">{r.category}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortAccessor: (r) => r.status,
      render: (r) => (
        <Badge tone={STATUS_META[r.status].tone}>{STATUS_META[r.status].label}</Badge>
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
          {r.url && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${r.title} linkini kopyala`}
              onClick={() => void handleCopyUrl(r.url)}
            >
              <Copy className="w-4 h-4" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${r.title} bax`}
            onClick={() => setSelected(r)}
          >
            <Eye className="w-4 h-4" />
          </Button>
          {canEdit && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${r.title} redaktə et`}
              onClick={() => openEdit(r)}
            >
              <Pencil className="w-4 h-4" />
            </Button>
          )}
          {canDelete && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${r.title} sil`}
              onClick={() => setDeleteTarget(r)}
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Media Kitabxanası
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Veb sayt və kampaniyalar üçün optimallaşdırılmış vizual fayllar
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {canCreate && (
            <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
              Yeni fayl
            </Button>
          )}
        </div>
      </div>

      <GlassCard>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div className="w-full lg:max-w-sm">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Fayl üzrə axtar..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Fayl üzrə axtar"
            />
          </div>
          <Tabs
            activeId={statusFilter}
            onChange={setStatusFilter}
            items={[
              { id: 'all', label: 'Hamısı', count: records.length },
              {
                id: 'active',
                label: 'Aktiv',
                count: records.filter((r) => r.status === 'active').length,
              },
              {
                id: 'pending',
                label: 'Gözləmədə',
                count: records.filter((r) => r.status === 'pending').length,
              },
              {
                id: 'completed',
                label: 'Tamamlandı',
                count: records.filter((r) => r.status === 'completed').length,
              },
            ]}
          />
        </div>

        {loading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-12 rounded-2xl" />
            <Skeleton className="h-12 rounded-2xl" />
          </div>
        ) : (
          <Table
            data={filtered}
            columns={columns}
            rowKey={(r) => r.id}
            onRowClick={(r) => setSelected(r)}
            emptyAction={
              canCreate ? (
                <Button onClick={openCreate} leftIcon={<Plus className="w-4 h-4" />}>
                  İlk faylı əlavə et
                </Button>
              ) : undefined
            }
          />
        )}
      </GlassCard>

      {/* Create / Edit Media Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving && !uploading) setModalOpen(false);
        }}
        title={editing ? 'Fayl redaktə et' : 'Yeni fayl'}
        size="lg"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {/* Source Type Switcher: File Upload vs Link */}
          <div className="flex flex-col gap-3 rounded-2xl border border-[var(--wo-glass-border)] p-4 bg-[var(--wo-surface-subtle)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-sm font-bold text-[var(--wo-text-primary)]">
                Fayl mənbəyi
              </span>
              <div className="inline-flex p-1 rounded-xl border border-[var(--wo-glass-border)] bg-black/15">
                <button
                  type="button"
                  onClick={() => {
                    setSourceType('upload');
                    setLinkError('');
                  }}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                    sourceType === 'upload'
                      ? 'bg-[#FF4E00] text-white'
                      : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
                  )}
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  Fayl yüklə
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceType('link');
                    setUploadError('');
                  }}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                    sourceType === 'link'
                      ? 'bg-[#FF4E00] text-white'
                      : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)]'
                  )}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Link ilə daxil et
                </button>
              </div>
            </div>

            {sourceType === 'upload' ? (
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    void handleFileSelect(e.dataTransfer.files?.[0]);
                  }}
                  className={cn(
                    'w-full rounded-2xl border-2 border-dashed p-5 flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer',
                    dragging
                      ? 'border-[#FF4E00] bg-[#FF4E00]/10'
                      : 'border-[var(--wo-glass-border-strong)] hover:border-[#FF4E00]/70 bg-black/10'
                  )}
                >
                  {uploading ? (
                    <Loader2 className="w-7 h-7 text-[#FF4E00] animate-spin" />
                  ) : (
                    <UploadCloud className="w-7 h-7 text-[#FF4E00]" />
                  )}
                  <span className="text-sm font-semibold text-[var(--wo-text-primary)]">
                    {uploading
                      ? 'Fayl yoxlanılır və serverə yüklənir...'
                      : 'Fayl seçmək üçün klikləyin və ya buraya sürükləyin'}
                  </span>
                  <span className="text-xs text-[var(--wo-text-muted)]">
                    Maks. 10 MB · PNG, JPG, WEBP, GIF, SVG, PDF, WOFF2
                  </span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.pdf,.woff2"
                  className="sr-only"
                  data-testid="media-file-input"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    void handleFileSelect(f);
                  }}
                />

                {uploadError && (
                  <div
                    data-testid="media-upload-error"
                    className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{uploadError}</span>
                  </div>
                )}

                {uploadedUrl && (
                  <div className="flex items-center gap-3 p-3 rounded-xl border border-[var(--wo-glass-border)] bg-black/15">
                    <MediaThumbnail
                      url={uploadedUrl}
                      title={uploadedFileName || formTitle || 'Fayl'}
                      mimeType={uploadedMimeType}
                      sourceType="upload"
                      size="sm"
                    />
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-xs font-semibold text-[var(--wo-text-primary)] truncate inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        {uploadedFileName || 'Yüklənmiş fayl'}
                      </span>
                      <span className="text-[11px] text-[var(--wo-text-muted)] truncate">
                        {[uploadedMimeType, formatMediaBytes(uploadedSizeBytes)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <Input
                  label="Media linki (URL)"
                  type="url"
                  value={linkUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    setLinkUrl(val);
                    setLinkError('');
                    const trimmed = val.trim();
                    if (trimmed && !formTitle.trim()) {
                      const check = validateMediaLinkUrl(trimmed, false);
                      if (check.ok) {
                        setFormTitle(extractFileNameFromUrl(check.normalizedUrl));
                        setFormError('');
                      }
                    }
                  }}
                  error={
                    linkError ||
                    (linkValidation && !linkValidation.ok ? linkValidation.error : '')
                  }
                  placeholder="https://cdn.example.com/banner-2025.webp"
                />

                <label className="flex items-center gap-2.5 text-xs text-[var(--wo-text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={fetchToServer}
                    onChange={(e) => setFetchToServer(e.target.checked)}
                    className="rounded border-[var(--wo-glass-border)] accent-[#FF4E00]"
                  />
                  <span>
                    Faylı serverə endirib saxla (uzaq şəkil/SVG yerli arxivə köçürülür)
                  </span>
                </label>

                {linkValidation?.ok && (
                  <MediaThumbnail
                    url={linkValidation.normalizedUrl}
                    title={formTitle || 'Link önbaxışı'}
                    sourceType="link"
                    size="lg"
                  />
                )}
              </div>
            )}
          </div>

          <Input
            label="Ad / Başlıq"
            required
            value={formTitle}
            onChange={(e) => {
              setFormTitle(e.target.value);
              setFormError('');
            }}
            error={formError}
            placeholder="Məs. hero-kampaniya-yaz.webp"
          />

          <Input
            label="Qısa izah"
            value={formSubtitle}
            onChange={(e) => setFormSubtitle(e.target.value)}
            placeholder="Məs. 1920×1080 · 214 KB"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Kateqoriya"
              value={formCategory}
              onChange={(e) => setFormCategory(e.target.value)}
              options={CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
            <Select
              label="Status"
              value={formStatus}
              onChange={(e) => setFormStatus(e.target.value as MediaItemStatus)}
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
            rows={2}
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
            placeholder="İstəyə bağlı qeyd..."
          />

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              disabled={saving || uploading}
              onClick={() => setModalOpen(false)}
            >
              Ləğv et
            </Button>
            <Button type="submit" loading={saving} disabled={uploading}>
              Yadda saxla
            </Button>
          </div>
        </form>
      </Modal>

      {/* Media Detail Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title}
        subtitle={selected?.category}
      >
        {selected && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Badge tone={STATUS_META[selected.status].tone}>
                  {STATUS_META[selected.status].label}
                </Badge>
                <Badge tone={selected.sourceType === 'link' ? 'info' : 'neutral'}>
                  {selected.sourceType === 'link' ? 'Xarici link' : 'Server faylı'}
                </Badge>
              </div>
              <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
                {formatDateAz(selected.updatedAt)}
              </span>
            </div>

            {selected.url && (
              <MediaThumbnail
                url={selected.url}
                title={selected.title}
                mimeType={selected.mimeType}
                sourceType={selected.sourceType}
                size="lg"
              />
            )}

            <div className="glass-surface-subtle rounded-2xl p-4 space-y-3 text-sm">
              <div>
                <span className="text-xs text-[var(--wo-text-muted)] block">Təsvir</span>
                <span className="font-medium text-[var(--wo-text-primary)]">
                  {selected.subtitle}
                </span>
              </div>
              {selected.url && (
                <div>
                  <span className="text-xs text-[var(--wo-text-muted)] block">
                    Media ünvanı (URL)
                  </span>
                  <div className="flex items-center gap-2 mt-1">
                    <code className="text-xs font-mono text-[var(--wo-text-primary)] bg-black/25 px-2.5 py-1.5 rounded-lg break-all flex-1">
                      {selected.url}
                    </code>
                    <Button
                      size="icon"
                      variant="secondary"
                      aria-label="Linki kopyala"
                      onClick={() => void handleCopyUrl(selected.url)}
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              )}
              {(selected.mimeType || selected.sizeBytes) && (
                <div>
                  <span className="text-xs text-[var(--wo-text-muted)] block">
                    Fayl məlumatı
                  </span>
                  <span className="text-xs text-[var(--wo-text-secondary)]">
                    {[selected.mimeType, formatMediaBytes(selected.sizeBytes)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              )}
              {selected.notes && (
                <div>
                  <span className="text-xs text-[var(--wo-text-muted)] block">Qeydlər</span>
                  <p className="text-[var(--wo-text-secondary)] mt-0.5 leading-relaxed">
                    {selected.notes}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {canEdit && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const item = selected;
                    setSelected(null);
                    openEdit(item);
                  }}
                  leftIcon={<Pencil className="w-4 h-4" />}
                >
                  Redaktə et
                </Button>
              )}
              {selected.url && selected.sourceType === 'link' && (
                <a
                  href={selected.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)] hover:border-[#FF4E00] transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  Linki aç
                </a>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Faylı silmək istəyirsiniz?"
        description={`"${deleteTarget?.title ?? ''}" sistemdən birdəfəlik silinəcək.`}
        confirmLabel="Sil"
      />
    </div>
  );
}
