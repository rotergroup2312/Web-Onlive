import { useEffect, useState } from 'react';
import { Building2, CheckCircle2, Globe, Plus, Rocket, Tag } from 'lucide-react';
import {
  DEFAULT_CATEGORY_ID,
  DEFAULT_SUBCATEGORY_ID,
  getCategoryLabel,
} from '../../../config/site-categories';
import { normalizeDomainSlug, useAuthStore } from '../../../lib/store/useAuthStore';
import { useAudit } from '../../../lib/audit/useAudit';
import { onCloudHydrated } from '../../../lib/firebase/cloudEvents';
import { cloudSaveSiteConfig } from '../../../lib/firebase/firestoreSync';
import { updateTenantWebsiteApi } from '../../saas/services/saasApi';
import { cn } from '../../../lib/utils/cn';
import { Badge, Button, GlassCard, Input, Select, Textarea, toast } from '../../../components/ui';
import { CreateWebsiteModal } from '../../../components/shared/CreateWebsiteModal';
import { SiteCategoryPicker } from '../../../components/shared/SiteCategoryPicker';

const SEO_STORAGE_PREFIX = 'web-onlive-site-seo-v1:';

interface PersistedSiteSeo {
  seoTitle: string;
  seoDescription: string;
  headCode: string;
}

function loadSiteSeo(siteId: string, fallbackName: string): PersistedSiteSeo {
  const fallback: PersistedSiteSeo = {
    seoTitle: `${fallbackName} — Rəsmi Veb Sayt`,
    seoDescription: 'Müasir məhsul və xidmətlər, onlayn sifariş və sürətli çatdırılma.',
    headCode: '<!-- Google Analytics / Meta Pixel -->',
  };
  if (!siteId || typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(`${SEO_STORAGE_PREFIX}${siteId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedSiteSeo>;
    return {
      seoTitle: typeof parsed.seoTitle === 'string' ? parsed.seoTitle : fallback.seoTitle,
      seoDescription:
        typeof parsed.seoDescription === 'string'
          ? parsed.seoDescription
          : fallback.seoDescription,
      headCode: typeof parsed.headCode === 'string' ? parsed.headCode : fallback.headCode,
    };
  } catch {
    return fallback;
  }
}

function saveSiteSeo(siteId: string, data: PersistedSiteSeo): void {
  if (!siteId) return;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(`${SEO_STORAGE_PREFIX}${siteId}`, JSON.stringify(data));
    } catch {
      // ignore storage quota errors
    }
  }
  void cloudSaveSiteConfig(siteId, data).catch(() => {});
}

export default function MyWebsitePage() {
  const sessionToken = useAuthStore((s) => s.sessionToken);
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const setActiveTenant = useAuthStore((s) => s.setActiveTenant);
  const updateWebsite = useAuthStore((s) => s.updateWebsite);
  const { logAction } = useAudit();

  const [siteModalOpen, setSiteModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [domain, setDomain] = useState(activeWebsite.name);
  const [status, setStatus] = useState<'published' | 'draft'>(activeWebsite.status);
  const [categoryId, setCategoryId] = useState(
    activeWebsite.categoryId || activeOrg.categoryId || DEFAULT_CATEGORY_ID
  );
  const [subCategoryId, setSubCategoryId] = useState(
    activeWebsite.subCategoryId || activeOrg.subCategoryId || DEFAULT_SUBCATEGORY_ID
  );
  const [seoTitle, setSeoTitle] = useState(
    () => loadSiteSeo(activeWebsite.id, activeWebsite.name).seoTitle
  );
  const [seoDescription, setSeoDescription] = useState(
    () => loadSiteSeo(activeWebsite.id, activeWebsite.name).seoDescription
  );
  const [headCode, setHeadCode] = useState(
    () => loadSiteSeo(activeWebsite.id, activeWebsite.name).headCode
  );

  useEffect(() => {
    setDomain(activeWebsite.name);
    setStatus(activeWebsite.status);
    setCategoryId(activeWebsite.categoryId || activeOrg.categoryId || DEFAULT_CATEGORY_ID);
    setSubCategoryId(
      activeWebsite.subCategoryId || activeOrg.subCategoryId || DEFAULT_SUBCATEGORY_ID
    );
    const reloadSeo = () => {
      const savedSeo = loadSiteSeo(activeWebsite.id, activeWebsite.name);
      setSeoTitle(savedSeo.seoTitle);
      setSeoDescription(savedSeo.seoDescription);
      setHeadCode(savedSeo.headCode);
    };
    reloadSeo();
    return onCloudHydrated(reloadSeo);
  }, [
    activeWebsite.id,
    activeWebsite.name,
    activeWebsite.status,
    activeWebsite.categoryId,
    activeWebsite.subCategoryId,
    activeOrg.categoryId,
    activeOrg.subCategoryId,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWebsite.id) return;
    const normalized = normalizeDomainSlug(domain);
    setSaving(true);
    try {
      if (sessionToken) {
        await updateTenantWebsiteApi(activeWebsite.id, {
          name: normalized.name,
          domain: normalized.domain,
          status,
          categoryId,
          subCategoryId,
        });
      }
      updateWebsite(activeOrg.id, activeWebsite.id, {
        name: normalized.name,
        domain: normalized.domain,
        status,
        categoryId,
        subCategoryId,
      });
      saveSiteSeo(activeWebsite.id, { seoTitle, seoDescription, headCode });
      logAction({
        module: 'my-website',
        action: 'update_seo',
        target: normalized.name,
        details: `Müəssisə: ${activeOrg.name} · Kateqoriya: ${getCategoryLabel(
          categoryId,
          subCategoryId
        )}`,
      });
      toast('Sayt və SEO tənzimləmələri yadda saxlanıldı', 'success');
    } catch (err) {
      toast(
        'Sayt yenilənmədi',
        'error',
        err instanceof Error ? err.message : 'Xəta baş verdi.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Mənim Saytım
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--wo-text-secondary)]">
              <Building2 className="w-3.5 h-3.5 text-[#FF4E00]" />
              {activeOrg.name}
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <Tag className="w-3.5 h-3.5 text-[#FF4E00]" />
              {getCategoryLabel(categoryId, subCategoryId)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Badge tone={status === 'published' ? 'success' : 'warning'}>
            {status === 'published' ? 'Yayımlanıb · SSL Aktiv' : 'Qaralama'}
          </Badge>
          <Button
            onClick={() => setSiteModalOpen(true)}
            leftIcon={<Plus className="w-4 h-4" />}
          >
            Yeni sayt yarat
          </Button>
        </div>
      </div>

      {/* Organization Multi-Site Switcher */}
      <GlassCard padding="sm" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[var(--wo-text-secondary)]">
            "{activeOrg.name}" müəssisəsinə bağlı saytlar ({activeOrg.websites.length})
          </span>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {activeOrg.websites.map((site) => {
            const isSelected = site.id === activeWebsite.id;
            return (
              <button
                key={site.id}
                type="button"
                onClick={() => setActiveTenant(activeOrg.id, site.id)}
                className={cn(
                  'min-h-[42px] px-3.5 py-2 rounded-2xl text-xs font-semibold flex items-center gap-2 border transition-colors cursor-pointer',
                  isSelected
                    ? 'bg-[#FF4E00] text-white border-[#FF4E00] shadow-[0_6px_16px_rgba(255,78,0,0.3)]'
                    : 'glass-surface-subtle text-[var(--wo-text-secondary)] border-[var(--wo-glass-border)] hover:border-[#FF4E00]/50'
                )}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>{site.name}</span>
                {isSelected && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      </GlassCard>

      <GlassCard>
        <form onSubmit={handleSave} className="flex flex-col gap-4 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Əsas Domen"
              leftIcon={<Globe className="w-4 h-4" />}
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
            />
            <Select
              label="Yayımlanma statusu"
              value={status}
              onChange={(e) => setStatus(e.target.value as 'published' | 'draft')}
              options={[
                { value: 'published', label: 'Yayımlanıb (Canlı)' },
                { value: 'draft', label: 'Qaralama' },
              ]}
            />
          </div>

          <SiteCategoryPicker
            label="Sayt Kateqoriyası"
            categoryId={categoryId}
            subCategoryId={subCategoryId}
            onChange={(cat, sub) => {
              setCategoryId(cat);
              setSubCategoryId(sub);
            }}
          />

          <Input
            label="SEO Başlıq (Meta & OpenGraph Title)"
            value={seoTitle}
            onChange={(e) => setSeoTitle(e.target.value)}
          />
          <Textarea
            label="SEO Təsvir (Meta Description)"
            value={seoDescription}
            onChange={(e) => setSeoDescription(e.target.value)}
          />
          <Textarea
            label="Xüsusi Header / Footer Kodu"
            rows={4}
            value={headCode}
            onChange={(e) => setHeadCode(e.target.value)}
          />
          <div className="flex justify-end pt-2">
            <Button type="submit" loading={saving} leftIcon={<Rocket className="w-4 h-4" />}>
              Yadda saxla və yayımla
            </Button>
          </div>
        </form>
      </GlassCard>

      <CreateWebsiteModal
        open={siteModalOpen}
        onClose={() => setSiteModalOpen(false)}
        defaultOrganizationId={activeOrg.id}
      />
    </div>
  );
}

