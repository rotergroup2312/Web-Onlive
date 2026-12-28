import { useEffect, useState } from 'react';
import { AlertCircle, Building2, Globe } from 'lucide-react';
import {
  DEFAULT_CATEGORY_ID,
  DEFAULT_SUBCATEGORY_ID,
  getCategoryLabel,
} from '../../config/site-categories';
import {
  normalizeDomainSlug,
  useAuthStore,
  type OrganizationTenant,
  type WebsiteTenant,
} from '../../lib/store/useAuthStore';
import type { PlanTier } from '../../lib/rbac/types';
import { fetchAuthMeApi } from '../../modules/auth/services/authApi';
import {
  createTenantOrganizationApi,
  fetchTenantOrganizations,
  updateTenantOrganizationApi,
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

export interface CreateOrganizationModalProps {
  open: boolean;
  onClose: () => void;
  editingOrganization?: OrganizationTenant | null;
  onCreated?: (org: OrganizationTenant) => void;
}

function fmtLimit(max: number) {
  return max < 0 ? 'Limitsiz' : String(max);
}

export function CreateOrganizationModal({
  open,
  onClose,
  editingOrganization = null,
  onCreated,
}: CreateOrganizationModalProps) {
  const userRole = useAuthStore((s) => s.user.role);
  const sessionToken = useAuthStore((s) => s.sessionToken);
  const subscription = useAuthStore((s) => s.subscription);
  const setOrganizations = useAuthStore((s) => s.setOrganizations);
  const setSaasContext = useAuthStore((s) => s.setSaasContext);
  const createOrganizationLocal = useAuthStore((s) => s.createOrganization);
  const updateOrganizationLocal = useAuthStore((s) => s.updateOrganization);
  const { logAction } = useAudit();

  const [name, setName] = useState('');
  const [city, setCity] = useState('Bakı');
  const [categoryId, setCategoryId] = useState<string>(DEFAULT_CATEGORY_ID);
  const [subCategoryId, setSubCategoryId] = useState<string>(DEFAULT_SUBCATEGORY_ID);
  const [description, setDescription] = useState('');

  const [createInitialWebsite, setCreateInitialWebsite] = useState(true);
  const [initialSiteDomain, setInitialSiteDomain] = useState('');
  const [domainManuallyEdited, setDomainManuallyEdited] = useState(false);
  const [initialSiteThemeId, setInitialSiteThemeId] = useState('modern');
  const [switchToNew, setSwitchToNew] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isSuperAdmin = userRole === 'SuperAdmin';
  const orgLimit = subscription?.limits.maxOrganizations ?? null;
  const orgUsed = subscription?.usage.organizations ?? 0;
  const siteLimit = subscription?.limits.maxWebsites ?? null;
  const siteUsed = subscription?.usage.websites ?? 0;

  const orgLimitReached =
    !editingOrganization && !isSuperAdmin && orgLimit !== null && orgLimit >= 0 && orgUsed >= orgLimit;
  const siteLimitReached =
    !editingOrganization && !isSuperAdmin && siteLimit !== null && siteLimit >= 0 && siteUsed >= siteLimit;

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingOrganization) {
      setName(editingOrganization.name);
      setCity(editingOrganization.city);
      setCategoryId(editingOrganization.categoryId || DEFAULT_CATEGORY_ID);
      setSubCategoryId(editingOrganization.subCategoryId || DEFAULT_SUBCATEGORY_ID);
      setDescription(editingOrganization.description ?? '');
      setCreateInitialWebsite(false);
    } else {
      setName('');
      setCity('Bakı');
      setCategoryId(DEFAULT_CATEGORY_ID);
      setSubCategoryId(DEFAULT_SUBCATEGORY_ID);
      setDescription('');
      setCreateInitialWebsite(!siteLimitReached);
      setInitialSiteDomain('');
      setDomainManuallyEdited(false);
      setInitialSiteThemeId('modern');
      setSwitchToNew(true);
    }
  }, [open, editingOrganization, siteLimitReached]);

  const handleNameChange = (nextName: string) => {
    setName(nextName);
    if (!editingOrganization && !domainManuallyEdited) {
      setInitialSiteDomain(nextName.trim() ? normalizeDomainSlug(nextName).name : '');
    }
  };

  const syncFromServer = async (switchTo?: { organizationId?: string; websiteId?: string }) => {
    try {
      const [orgRes, me] = await Promise.all([
        fetchTenantOrganizations(),
        sessionToken ? fetchAuthMeApi(sessionToken) : Promise.resolve(null),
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
          websites: o.websites as WebsiteTenant[],
        })),
        switchTo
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
    } catch {
      // Non-fatal
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) {
      setError('Müəssisə adı ən azı 2 simvol olmalıdır');
      return;
    }

    if (orgLimitReached) {
      setError(
        orgLimit === 0
          ? 'Bu abunəlik planında müəssisə yaratmağa icazə verilmir (limit: 0).'
          : `Plan üzrə maksimum müəssisə limitinə çatmısınız (${orgUsed} / ${orgLimit}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const categoryLabel = getCategoryLabel(categoryId, subCategoryId);

      if (sessionToken) {
        if (editingOrganization) {
          await updateTenantOrganizationApi(editingOrganization.id, {
            name: name.trim(),
            city: city.trim() || 'Bakı',
            categoryId,
            subCategoryId,
            industry: categoryLabel,
            description: description.trim(),
          });
          await syncFromServer();
          toast(`"${name.trim()}" müəssisəsi yeniləndi`, 'success');
          onClose();
          return;
        }

        const shouldCreateInitialSite = createInitialWebsite && !siteLimitReached;
        const res = await createTenantOrganizationApi({
          name: name.trim(),
          city: city.trim() || 'Bakı',
          categoryId,
          subCategoryId,
          industry: categoryLabel,
          description: description.trim(),
          createInitialWebsite: shouldCreateInitialSite,
          initialSiteName: initialSiteDomain.trim() || undefined,
          initialSiteDomain: initialSiteDomain.trim() || undefined,
          initialSiteThemeId,
        });

        await syncFromServer(
          switchToNew
            ? {
                organizationId: res.organization.id,
                websiteId: res.organization.websites[0]?.id,
              }
            : undefined
        );

        const mappedOrg: OrganizationTenant = {
          id: res.organization.id,
          name: res.organization.name,
          industry: res.organization.industry,
          categoryId: res.organization.categoryId,
          subCategoryId: res.organization.subCategoryId,
          plan: (res.organization.plan === 'starter' ||
          res.organization.plan === 'growth' ||
          res.organization.plan === 'pro' ||
          res.organization.plan === 'enterprise'
            ? res.organization.plan
            : 'starter') as PlanTier,
          city: res.organization.city,
          description: res.organization.description,
          createdAt: res.organization.createdAt,
          websites: res.organization.websites,
        };
        toast(`"${mappedOrg.name}" müəssisəsi yaradıldı`, 'success');
        onCreated?.(mappedOrg);
        onClose();
        return;
      }

      // Fallback only if no server session token exists
      if (editingOrganization) {
        updateOrganizationLocal(editingOrganization.id, {
          name: name.trim(),
          city: city.trim() || 'Bakı',
          categoryId,
          subCategoryId,
          description: description.trim(),
        });
        onClose();
        return;
      }

      const created = createOrganizationLocal({
        name: name.trim(),
        city: city.trim() || 'Bakı',
        categoryId,
        subCategoryId,
        description: description.trim(),
        createInitialWebsite,
        initialSiteName: initialSiteDomain.trim() || undefined,
        initialSiteDomain: initialSiteDomain.trim() || undefined,
        initialSiteThemeId,
        switchToNew,
      });
      logAction({
        module: 'organizations',
        action: 'create',
        target: created.name,
        details: `Yeni müəssisə (${categoryLabel})`,
      });
      toast(`"${created.name}" müəssisəsi yaradıldı`, 'success');
      onCreated?.(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Əməliyyat zamanı xəta baş verdi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editingOrganization ? 'Müəssisəni redaktə et' : 'Yeni müəssisə yarat'}
      description="Müəssisə yaratmaq aktiv abunəlik planınızın limitləri daxilində aparılır."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Ləğv et
          </Button>
          <Button
            type="submit"
            form="create-organization-form"
            loading={submitting}
            disabled={orgLimitReached}
          >
            {editingOrganization ? 'Dəyişiklikləri yadda saxla' : 'Müəssisə yarat'}
          </Button>
        </>
      }
    >
      <form
        id="create-organization-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-4"
        noValidate
      >
        {!editingOrganization && !isSuperAdmin && subscription && (
          <div
            className={`flex items-start gap-2.5 rounded-2xl p-3 text-xs border ${
              orgLimitReached
                ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                : 'bg-black/[0.03] dark:bg-white/[0.04] border-[var(--wo-glass-border)] text-[var(--wo-text-secondary)]'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="tabular-nums">
              <strong>{subscription.planName}</strong> planı · Müəssisə:{' '}
              <strong>
                {orgUsed} / {fmtLimit(subscription.limits.maxOrganizations)}
              </strong>{' '}
              · Sayt:{' '}
              <strong>
                {siteUsed} / {fmtLimit(subscription.limits.maxWebsites)}
              </strong>
              {orgLimitReached && (
                <p className="mt-1 font-medium">
                  Maksimum müəssisə limitinə çatmısınız. Yeni müəssisə yaratmaq üçün planınızı yüksəldin.
                </p>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Müəssisə adı"
            required
            leftIcon={<Building2 className="w-4 h-4" />}
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="Məs. Qəhvə Evi MMC"
            error={error}
          />
          <Input
            label="Şəhər"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Bakı"
          />
        </div>

        <SiteCategoryPicker
          label="Müəssisə kateqoriyası"
          categoryId={categoryId}
          subCategoryId={subCategoryId}
          onChange={(cat, sub) => {
            setCategoryId(cat);
            setSubCategoryId(sub);
          }}
        />

        <Textarea
          label="Müəssisə haqqında qısa məlumat"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Fəaliyyət istiqaməti, filiallar və ya qeydlər..."
        />

        {!editingOrganization && (
          <div className="flex flex-col gap-3 rounded-2xl glass-surface-subtle p-4">
            <Checkbox
              label={
                siteLimitReached
                  ? `İlkin sayt yaratmaq mümkün deyil (sayt limiti: ${siteUsed} / ${fmtLimit(
                      siteLimit ?? 0
                    )})`
                  : 'Bu müəssisə üçün ilkin saytı da dərhal yarat'
              }
              checked={createInitialWebsite && !siteLimitReached}
              disabled={siteLimitReached}
              onChange={(e) => setCreateInitialWebsite(e.target.checked)}
            />

            {createInitialWebsite && !siteLimitReached && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <Input
                  label="İlkin sayt domeni"
                  leftIcon={<Globe className="w-4 h-4" />}
                  value={initialSiteDomain}
                  onChange={(e) => {
                    setDomainManuallyEdited(true);
                    setInitialSiteDomain(e.target.value);
                  }}
                  placeholder="qehveevi.az"
                />
                <Select
                  label="Başlanğıc tema"
                  value={initialSiteThemeId}
                  onChange={(e) => setInitialSiteThemeId(e.target.value)}
                  options={THEME_OPTIONS}
                />
              </div>
            )}

            <Checkbox
              label="Yaradıldıqdan sonra bu müəssisəyə keçid et"
              checked={switchToNew}
              onChange={(e) => setSwitchToNew(e.target.checked)}
            />
          </div>
        )}
      </form>
    </Modal>
  );
}
