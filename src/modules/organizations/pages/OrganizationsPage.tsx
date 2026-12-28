import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  MapPin,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  SITE_CATEGORIES,
  getCategoryLabel,
} from '../../../config/site-categories';
import {
  useAuthStore,
  type OrganizationTenant,
  type WebsiteTenant,
} from '../../../lib/store/useAuthStore';
import type { PlanTier } from '../../../lib/rbac/types';
import { fetchAuthMeApi } from '../../auth/services/authApi';
import {
  deleteTenantOrganizationApi,
  deleteTenantWebsiteApi,
  fetchTenantOrganizations,
} from '../../saas/services/saasApi';
import { useAudit } from '../../../lib/audit/useAudit';
import { Can } from '../../../lib/rbac/usePermission';
import { cn } from '../../../lib/utils/cn';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  GlassCard,
  Input,
  Select,
  toast,
} from '../../../components/ui';
import { CreateOrganizationModal } from '../../../components/shared/CreateOrganizationModal';
import { CreateWebsiteModal } from '../../../components/shared/CreateWebsiteModal';

export default function OrganizationsPage() {
  const navigate = useNavigate();
  const organizations = useAuthStore((s) => s.organizations);
  const activeOrgId = useAuthStore((s) => s.activeOrganizationId);
  const activeWebsiteId = useAuthStore((s) => s.activeWebsiteId);
  const sessionToken = useAuthStore((s) => s.sessionToken);
  const subscription = useAuthStore((s) => s.subscription);
  const setActiveTenant = useAuthStore((s) => s.setActiveTenant);
  const setOrganizations = useAuthStore((s) => s.setOrganizations);
  const setSaasContext = useAuthStore((s) => s.setSaasContext);
  const deleteOrganization = useAuthStore((s) => s.deleteOrganization);
  const deleteWebsite = useAuthStore((s) => s.deleteWebsite);
  const { logAction } = useAudit();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [orgModalOpen, setOrgModalOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<OrganizationTenant | null>(null);
  const [siteModalOrgId, setSiteModalOrgId] = useState<string | null>(null);
  const [siteModalOpen, setSiteModalOpen] = useState(false);

  const [deleteOrgTarget, setDeleteOrgTarget] = useState<OrganizationTenant | null>(null);
  const [deleteSiteTarget, setDeleteSiteTarget] = useState<{
    org: OrganizationTenant;
    site: WebsiteTenant;
  } | null>(null);

  const filteredOrgs = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('az');
    return organizations.filter((org) => {
      if (categoryFilter !== 'all' && org.categoryId !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const catLabel = getCategoryLabel(org.categoryId, org.subCategoryId).toLocaleLowerCase('az');
      const siteMatch = org.websites.some(
        (w) =>
          w.name.toLocaleLowerCase('az').includes(q) ||
          w.domain.toLocaleLowerCase('az').includes(q)
      );
      return (
        org.name.toLocaleLowerCase('az').includes(q) ||
        org.city.toLocaleLowerCase('az').includes(q) ||
        catLabel.includes(q) ||
        siteMatch
      );
    });
  }, [organizations, search, categoryFilter]);

  const totalSites = useMemo(
    () => organizations.reduce((sum, o) => sum + o.websites.length, 0),
    [organizations]
  );

  const publishedSites = useMemo(
    () =>
      organizations.reduce(
        (sum, o) => sum + o.websites.filter((w) => w.status === 'published').length,
        0
      ),
    [organizations]
  );

  const openCreateOrg = () => {
    setEditingOrg(null);
    setOrgModalOpen(true);
  };

  const openEditOrg = (org: OrganizationTenant) => {
    setEditingOrg(org);
    setOrgModalOpen(true);
  };

  const openCreateSiteFor = (orgId?: string) => {
    setSiteModalOrgId(orgId ?? activeOrgId);
    setSiteModalOpen(true);
  };

  const syncAfterDelete = async () => {
    try {
      const [orgRes, me] = await Promise.all([
        fetchTenantOrganizations(),
        sessionToken ? fetchAuthMeApi(sessionToken).catch(() => null) : Promise.resolve(null),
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
        }))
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

  const handleConfirmDeleteOrg = async () => {
    if (!deleteOrgTarget) return;
    try {
      if (sessionToken) {
        await deleteTenantOrganizationApi(deleteOrgTarget.id);
        await syncAfterDelete();
      } else {
        deleteOrganization(deleteOrgTarget.id);
      }
      logAction({
        module: 'organizations',
        action: 'delete',
        target: deleteOrgTarget.name,
        severity: 'warning',
      });
      toast(`"${deleteOrgTarget.name}" silindi`, 'info');
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Müəssisə silinmədi.');
    }
    setDeleteOrgTarget(null);
  };

  const handleConfirmDeleteSite = async () => {
    if (!deleteSiteTarget) return;
    try {
      if (sessionToken) {
        await deleteTenantWebsiteApi(deleteSiteTarget.site.id);
        await syncAfterDelete();
      } else {
        deleteWebsite(deleteSiteTarget.org.id, deleteSiteTarget.site.id);
      }
      logAction({
        module: 'my-website',
        action: 'delete',
        target: deleteSiteTarget.site.name,
        details: `Müəssisə: ${deleteSiteTarget.org.name}`,
        severity: 'warning',
      });
      toast(`"${deleteSiteTarget.site.name}" saytı silindi`, 'info');
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Sayt silinmədi.');
    }
    setDeleteSiteTarget(null);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Müəssisələr və Saytlar
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Müəssisə yaradın, kateqoriyasını təyin edin və hər müəssisə daxilində çoxsaylı saytları idarə edin
          </p>
        </div>

        <Can permission="erp:create">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              onClick={() => openCreateSiteFor(activeOrgId)}
              leftIcon={<Globe className="w-4 h-4 text-[#FF4E00]" />}
            >
              Yeni sayt
            </Button>
            <Button onClick={openCreateOrg} leftIcon={<Plus className="w-4 h-4" />}>
              Yeni müəssisə
            </Button>
          </div>
        </Can>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard padding="sm" className="flex items-center justify-between gap-3">
          <div>
            <span className="text-xs text-[var(--wo-text-muted)]">Cəmi müəssisə</span>
            <p className="text-2xl font-bold tabular-nums text-[var(--wo-text-primary)] mt-1">
              {organizations.length}
              {subscription && (
                <span className="text-sm font-medium text-[var(--wo-text-muted)]">
                  {' '}
                  / {subscription.limits.maxOrganizations < 0 ? 'Limitsiz' : subscription.limits.maxOrganizations}
                </span>
              )}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-[#FF4E00]/12 text-[#FF4E00] flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
        </GlassCard>

        <GlassCard padding="sm" className="flex items-center justify-between gap-3">
          <div>
            <span className="text-xs text-[var(--wo-text-muted)]">Bağlı saytların sayı</span>
            <p className="text-2xl font-bold tabular-nums text-[var(--wo-text-primary)] mt-1">
              {totalSites}
              {subscription && (
                <span className="text-sm font-medium text-[var(--wo-text-muted)]">
                  {' '}
                  / {subscription.limits.maxWebsites < 0 ? 'Limitsiz' : subscription.limits.maxWebsites}
                </span>
              )}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-[#FF4E00]/12 text-[#FF4E00] flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5" />
          </div>
        </GlassCard>

        <GlassCard padding="sm" className="flex items-center justify-between gap-3">
          <div>
            <span className="text-xs text-[var(--wo-text-muted)]">Yayımlanmış saytlar</span>
            <p className="text-2xl font-bold tabular-nums text-emerald-500 mt-1">
              {publishedSites} / {totalSites}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </GlassCard>
      </div>

      {/* Filters */}
      <GlassCard padding="sm" className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="flex-1">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Müəssisə, domen, şəhər və ya kateqoriya axtar..."
            leftIcon={<Search className="w-4 h-4" />}
            aria-label="Müəssisə axtarışı"
          />
        </div>
        <div className="w-full sm:w-72">
          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Kateqoriyaya görə filtr"
            options={[
              { value: 'all', label: 'Bütün kateqoriyalar (25)' },
              ...SITE_CATEGORIES.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </div>
      </GlassCard>

      {/* Organization Cards with Multi-Site Lists */}
      {filteredOrgs.length === 0 ? (
        <GlassCard>
          <EmptyState
            icon={<Building2 className="w-7 h-7" />}
            title="Müəssisə tapılmadı"
            description="Axtarış filtrinə uyğun müəssisə yoxdur və ya yeni müəssisə yarada bilərsiniz."
            action={
              <Button onClick={openCreateOrg} leftIcon={<Plus className="w-4 h-4" />}>
                Yeni müəssisə yarat
              </Button>
            }
          />
        </GlassCard>
      ) : (
        <div className="flex flex-col gap-5">
          {filteredOrgs.map((org) => {
            const isOrgActive = org.id === activeOrgId;
            const categoryText = getCategoryLabel(org.categoryId, org.subCategoryId);
            return (
              <GlassCard
                key={org.id}
                className={cn(
                  'flex flex-col gap-5',
                  isOrgActive && 'border-[#FF4E00]/50'
                )}
              >
                {/* Organization Top Row */}
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-[var(--wo-glass-border)]">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#FF4E00] to-[#ff8c42] text-white flex items-center justify-center shadow-[0_6px_18px_rgba(255,78,0,0.3)] shrink-0">
                      <Building2 className="w-6 h-6" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-[var(--wo-text-primary)]">
                          {org.name}
                        </h2>
                        <Badge tone="brand">{org.plan.toUpperCase()}</Badge>
                        {isOrgActive && <Badge tone="success">Aktiv müəssisə</Badge>}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-1.5 text-xs text-[var(--wo-text-secondary)]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#FF4E00]">
                          <Tag className="w-3.5 h-3.5 shrink-0" />
                          {categoryText}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[var(--wo-text-muted)]">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          {org.city}
                        </span>
                        <span className="text-[var(--wo-text-muted)] tabular-nums">
                          {org.websites.length} sayt
                        </span>
                      </div>

                      {org.description && (
                        <p className="text-xs text-[var(--wo-text-muted)] mt-2 leading-relaxed">
                          {org.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Organization Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Can permission="site:create">
                      <Button
                        size="sm"
                        onClick={() => openCreateSiteFor(org.id)}
                        leftIcon={<Plus className="w-3.5 h-3.5" />}
                      >
                        Sayt əlavə et
                      </Button>
                    </Can>
                    <Can permission="erp:edit">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openEditOrg(org)}
                        leftIcon={<Pencil className="w-3.5 h-3.5" />}
                      >
                        Redaktə
                      </Button>
                    </Can>
                    {organizations.length > 1 && (
                      <Can permission="erp:delete">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`"${org.name}" müəssisəsini sil`}
                          onClick={() => setDeleteOrgTarget(org)}
                          className="text-red-500 hover:bg-red-500/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </Can>
                    )}
                  </div>
                </div>

                {/* Linked Websites List */}
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--wo-text-secondary)]">
                      Bu müəssisəyə bağlı saytlar ({org.websites.length})
                    </span>
                  </div>

                  {org.websites.length === 0 ? (
                    <div className="rounded-2xl glass-surface-subtle p-5 flex flex-col sm:flex-row items-center justify-between gap-3">
                      <p className="text-xs text-[var(--wo-text-muted)]">
                        Bu müəssisə üçün hələ sayt yaradılmayıb.
                      </p>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openCreateSiteFor(org.id)}
                        leftIcon={<Plus className="w-3.5 h-3.5" />}
                      >
                        İlk saytı yarat
                      </Button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                      {org.websites.map((site) => {
                        const isActiveSite =
                          isOrgActive && site.id === activeWebsiteId;
                        const siteCatText = getCategoryLabel(
                          site.categoryId ?? org.categoryId,
                          site.subCategoryId ?? org.subCategoryId
                        );
                        return (
                          <div
                            key={site.id}
                            className={cn(
                              'rounded-2xl glass-surface-subtle p-4 flex flex-col justify-between gap-3 border transition-colors',
                              isActiveSite
                                ? 'border-[#FF4E00] bg-[#FF4E00]/[0.05]'
                                : 'border-[var(--wo-glass-border)] hover:border-[var(--wo-glass-border-strong)]'
                            )}
                          >
                            <div className="flex flex-col gap-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Globe className="w-4 h-4 text-[#FF4E00] shrink-0" />
                                  <span className="text-sm font-bold text-[var(--wo-text-primary)] truncate">
                                    {site.name}
                                  </span>
                                </div>
                                <Badge
                                  tone={site.status === 'published' ? 'success' : 'warning'}
                                >
                                  {site.status === 'published' ? 'Yayımlanıb' : 'Qaralama'}
                                </Badge>
                              </div>

                              <p className="text-[11px] text-[var(--wo-text-muted)] truncate">
                                {site.domain} · Tema: {site.themeId}
                              </p>

                              <p className="text-[11px] text-[var(--wo-text-secondary)] truncate">
                                {siteCatText}
                              </p>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--wo-glass-border)]">
                              {isActiveSite ? (
                                <span className="text-[11px] font-bold text-[#FF4E00] flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Aktiv sayt
                                </span>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setActiveTenant(org.id, site.id);
                                    toast(`${org.name} · ${site.name} aktiv edildi`, 'info');
                                  }}
                                >
                                  Aktiv et
                                </Button>
                              )}

                              <div className="flex items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setActiveTenant(org.id, site.id);
                                    navigate('/site/my-website');
                                  }}
                                  rightIcon={<ExternalLink className="w-3.5 h-3.5" />}
                                >
                                  İdarə et
                                </Button>
                                <Can permission="site:delete">
                                  <button
                                    type="button"
                                    aria-label={`"${site.name}" saytını sil`}
                                    onClick={() => setDeleteSiteTarget({ org, site })}
                                    className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--wo-text-muted)] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </Can>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Modals */}
      <CreateOrganizationModal
        open={orgModalOpen}
        onClose={() => setOrgModalOpen(false)}
        editingOrganization={editingOrg}
      />

      <CreateWebsiteModal
        open={siteModalOpen}
        onClose={() => setSiteModalOpen(false)}
        defaultOrganizationId={siteModalOrgId ?? activeOrgId}
      />

      <ConfirmDialog
        open={Boolean(deleteOrgTarget)}
        onClose={() => setDeleteOrgTarget(null)}
        onConfirm={handleConfirmDeleteOrg}
        title="Müəssisəni silmək istəyirsiniz?"
        description={`"${deleteOrgTarget?.name}" müəssisəsi və ona bağlı ${
          deleteOrgTarget?.websites.length ?? 0
        } sayt silinəcək.`}
        confirmLabel="Sil"
      />

      <ConfirmDialog
        open={Boolean(deleteSiteTarget)}
        onClose={() => setDeleteSiteTarget(null)}
        onConfirm={handleConfirmDeleteSite}
        title="Saytı silmək istəyirsiniz?"
        description={`"${deleteSiteTarget?.site.name}" saytı "${deleteSiteTarget?.org.name}" müəssisəsindən silinəcək.`}
        confirmLabel="Sil"
      />
    </div>
  );
}
