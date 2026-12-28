import { useEffect, useState } from 'react';
import { AlertCircle, Globe } from 'lucide-react';
import {
  DEFAULT_CATEGORY_ID,
  DEFAULT_SUBCATEGORY_ID,
  getCategoryLabel,
} from '../../config/site-categories';
import {
  normalizeDomainSlug,
  useAuthStore,
  type WebsiteTenant,
} from '../../lib/store/useAuthStore';
import type { PlanTier } from '../../lib/rbac/types';
import { fetchAuthMeApi } from '../../modules/auth/services/authApi';
import {
  createTenantWebsiteApi,
  fetchTenantOrganizations,
} from '../../modules/saas/services/saasApi';
import { useAudit } from '../../lib/audit/useAudit';
import { Button, Checkbox, Input, Modal, Select, Textarea, toast } from '../ui';
import { SiteCategoryPicker } from './SiteCategoryPicker';

const THEME_OPTIONS = [
  { value: 'modern', label: 'Modern (Biznes & SaaS)' },
  { value: 'classic', label: 'Classic (Korporativ)' },
  { value: 'elegant', label: 'Elegant (Premium)' },
  { value: 'pizza-house', label: 'Pizza House' },
  { value: 'pizzamania', label: 'Pizzamania' },
  { value: 'randevu-cafe', label: 'Randevu Cafe' },
  { value: 'speech-academy', label: 'Speech Academy' },
  { value: 'warm-gourmet', label: 'Warm Gourmet' },
  { value: 'by-salmanov', label: 'By Salmanov' },
];

export interface CreateWebsiteModalProps {
  open: boolean;
  onClose: () => void;
  defaultOrganizationId?: string;
  onCreated?: (site: WebsiteTenant) => void;
}

function fmtLimit(max: number) {
  return max < 0 ? 'Limitsiz' : String(max);
}

export function CreateWebsiteModal({
  open,
  onClose,
  defaultOrganizationId,
  onCreated,
}: CreateWebsiteModalProps) {
  const userRole = useAuthStore((s) => s.user.role);
  const sessionToken = useAuthStore((s) => s.sessionToken);
  const subscription = useAuthStore((s) => s.subscription);
  const organizations = useAuthStore((s) => s.organizations);
  const activeOrganizationId = useAuthStore((s) => s.activeOrganizationId);
  const setOrganizations = useAuthStore((s) => s.setOrganizations);
  const setSaasContext = useAuthStore((s) => s.setSaasContext);
  const createWebsiteLocal = useAuthStore((s) => s.createWebsite);
  const { logAction } = useAudit();

  const [organizationId, setOrganizationId] = useState(
    defaultOrganizationId || activeOrganizationId
  );
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [domainManuallyEdited, setDomainManuallyEdited] = useState(false);
  const [themeId, setThemeId] = useState('modern');
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [categoryId, setCategoryId] = useState<string>(DEFAULT_CATEGORY_ID);
  const [subCategoryId, setSubCategoryId] = useState<string>(DEFAULT_SUBCATEGORY_ID);
  const [description, setDescription] = useState('');
  const [switchToNew, setSwitchToNew] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isSuperAdmin = userRole === 'SuperAdmin';
  const siteLimit = subscription?.limits.maxWebsites ?? null;
  const siteUsed = subscription?.usage.websites ?? 0;
  const siteLimitReached =
    !isSuperAdmin && siteLimit !== null && siteLimit >= 0 && siteUsed >= siteLimit;

  useEffect(() => {
    if (!open) return;
    const targetOrgId = defaultOrganizationId || activeOrganizationId;
    const targetOrg =
      organizations.find((o) => o.id === targetOrgId) ?? organizations[0];
    setOrganizationId(targetOrg?.id ?? '');
    setCategoryId(targetOrg?.categoryId || DEFAULT_CATEGORY_ID);
    setSubCategoryId(targetOrg?.subCategoryId || DEFAULT_SUBCATEGORY_ID);
    setName('');
    setDomain('');
    setDomainManuallyEdited(false);
    setThemeId('modern');
    setStatus('draft');
    setDescription('');
    setSwitchToNew(true);
    setError('');
  }, [open, defaultOrganizationId, activeOrganizationId, organizations]);

  const handleOrgChange = (nextOrgId: string) => {
    setOrganizationId(nextOrgId);
    const org = organizations.find((o) => o.id === nextOrgId);
    if (org) {
      setCategoryId(org.categoryId || DEFAULT_CATEGORY_ID);
      setSubCategoryId(org.subCategoryId || DEFAULT_SUBCATEGORY_ID);
    }
  };

  const handleNameChange = (val: string) => {
    setName(val);
    if (!domainManuallyEdited) {
      setDomain(val.trim() ? normalizeDomainSlug(val).name : '');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!organizationId) {
      setError('Saytın bağlı olacağı müəssisə seçilməlidir');
      return;
    }
    if (name.trim().length < 2 && domain.trim().length < 2) {
      setError('Sayt adı və ya domen daxil edilməlidir');
      return;
    }
    if (siteLimitReached) {
      setError(
        siteLimit === 0
          ? 'Bu abunəlik planında sayt yaratmağa icazə verilmir (limit: 0).'
          : `Plan üzrə maksimum sayt limitinə çatmısınız (${siteUsed} / ${siteLimit}).`
      );
      return;
    }

    const parentOrg = organizations.find((o) => o.id === organizationId);
    setSubmitting(true);
    try {
      if (sessionToken) {
        const res = await createTenantWebsiteApi({
          organizationId,
          name: name.trim() || normalizeDomainSlug(domain).name,
          domain: domain.trim() || name.trim(),
          themeId,
          status,
          categoryId,
          subCategoryId,
          description: description.trim(),
        });

        const [orgRes, me] = await Promise.all([
          fetchTenantOrganizations(),
          fetchAuthMeApi(sessionToken).catch(() => null),
        ]);
        setOrganizations(
          orgRes.items.map((o) => ({
            id: o.id,
            name: o.name,
            industry: o.industry,
            categoryId: o.categoryId,
            subCategoryId: o.subCategoryId,
            plan: (o.plan === 'starter' || o.plan === 'growth' || o.plan === 'pro' || o.plan === 'enterprise'
              ? o.plan
              : 'starter') as PlanTier,
            city: o.city,
            description: o.description,
            createdAt: o.createdAt,
            websites: o.websites,
          })),
          switchToNew ? { organizationId, websiteId: res.website.id } : undefined
        );
        if (me) {
          setSaasContext({
            tenantId: me.tenantId ?? null,
            tenantName: me.tenantName ?? null,
            tenantRoleName: me.tenantRoleName ?? null,
            permissionsVersion: me.permissionsVersion,
            twoFactorEnabled: me.twoFactorEnabled,
            effectivePermissions: me.effectivePermissions ?? [],
            deniedOverrideCodes: me.deniedOverrideCodes ?? [],
            subscription: me.subscription ?? null,
          });
        }

        toast(`"${res.website.name}" saytı "${parentOrg?.name ?? ''}" müəssisəsinə əlavə edildi`, 'success');
        onCreated?.(res.website);
        onClose();
        return;
      }

      const created = createWebsiteLocal({
        organizationId,
        name: name.trim() || normalizeDomainSlug(domain).name,
        domain: domain.trim() || name.trim(),
        themeId,
        status,
        categoryId,
        subCategoryId,
        description: description.trim(),
        switchToNew,
      });

      if (!created) return;

      logAction({
        module: 'my-website',
        action: 'create',
        target: created.name,
        details: `Müəssisə: ${parentOrg?.name ?? organizationId} · Kateqoriya: ${getCategoryLabel(
          categoryId,
          subCategoryId
        )}`,
      });
      toast(`"${created.name}" saytı "${parentOrg?.name}" müəssisəsinə əlavə edildi`, 'success');
      onCreated?.(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sayt yaradılarkən xəta baş verdi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Yeni sayt yarat"
      description="Sayt seçilmiş müəssisəyə bağlanır və aktiv abunəlik planınızın sayt limiti daxilində yaradılır."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Ləğv et
          </Button>
          <Button
            type="submit"
            form="create-website-form"
            loading={submitting}
            disabled={siteLimitReached || organizations.length === 0}
          >
            Sayt yarat
          </Button>
        </>
      }
    >
      <form
        id="create-website-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-4"
        noValidate
      >
        {!isSuperAdmin && subscription && (
          <div
            className={`flex items-start gap-2.5 rounded-2xl p-3 text-xs border ${
              siteLimitReached
                ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                : 'bg-black/[0.03] dark:bg-white/[0.04] border-[var(--wo-glass-border)] text-[var(--wo-text-secondary)]'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="tabular-nums">
              <strong>{subscription.planName}</strong> planı · Sayt limiti:{' '}
              <strong>
                {siteUsed} / {fmtLimit(subscription.limits.maxWebsites)}
              </strong>
              {siteLimitReached && (
                <p className="mt-1 font-medium">
                  Maksimum sayt limitinə çatmısınız. Yeni sayt yaratmaq üçün planınızı yüksəldin.
                </p>
              )}
            </div>
          </div>
        )}

        <Select
          label="Bağlı olduğu müəssisə"
          required
          value={organizationId}
          onChange={(e) => handleOrgChange(e.target.value)}
          options={organizations.map((org) => ({
            value: org.id,
            label: `${org.name} (${org.websites.length} sayt)`,
          }))}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Sayt adı"
            required
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="Məs. delivery.qehveevi.az"
            error={error}
          />
          <Input
            label="Domen ünvanı"
            leftIcon={<Globe className="w-4 h-4" />}
            value={domain}
            onChange={(e) => {
              setDomainManuallyEdited(true);
              setDomain(e.target.value);
            }}
            placeholder="delivery.qehveevi.az"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label="Tema"
            value={themeId}
            onChange={(e) => setThemeId(e.target.value)}
            options={THEME_OPTIONS}
          />
          <Select
            label="Başlanğıc status"
            value={status}
            onChange={(e) => setStatus(e.target.value as 'draft' | 'published')}
            options={[
              { value: 'draft', label: 'Qaralama' },
              { value: 'published', label: 'Yayımlanıb' },
            ]}
          />
        </div>

        <SiteCategoryPicker
          label="Sayt kateqoriyası (müəssisədən miras alınır, dəyişdirilə bilər)"
          categoryId={categoryId}
          subCategoryId={subCategoryId}
          onChange={(cat, sub) => {
            setCategoryId(cat);
            setSubCategoryId(sub);
          }}
        />

        <Textarea
          label="Qısa təsvir"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Bu saytın məqsədi (məs. onlayn menyu, B2B portal, kampaniya landing səhifəsi)..."
        />

        <Checkbox
          label="Yaradıldıqdan sonra bu saytı aktiv et"
          checked={switchToNew}
          onChange={(e) => setSwitchToNew(e.target.checked)}
        />
      </form>
    </Modal>
  );
}
