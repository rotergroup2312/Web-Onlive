import { prisma } from './prisma';

interface SeedPermissionEntry {
  moduleKey: string;
  moduleLabel: string;
  screenKey: string;
  screenLabel: string;
  actionKey: string;
  actionLabel: string;
  isCustom?: boolean;
  description?: string;
}

const STANDARD_ACTION_LABELS: Record<string, string> = {
  view: 'Baxmaq',
  create: 'Yaratmaq',
  edit: 'Redaktə etmək',
  delete: 'Silmək',
  approve: 'Təsdiqləmək',
  export: 'İxrac etmək',
  print: 'Çap etmək',
};

function buildEntries(
  moduleKey: string,
  moduleLabel: string,
  screenKey: string,
  screenLabel: string,
  actions: string[],
  customActions: Array<{ key: string; label: string; description?: string }> = []
): SeedPermissionEntry[] {
  const rows: SeedPermissionEntry[] = actions.map((actionKey) => ({
    moduleKey,
    moduleLabel,
    screenKey,
    screenLabel,
    actionKey,
    actionLabel: STANDARD_ACTION_LABELS[actionKey] || actionKey,
    isCustom: false,
  }));

  for (const custom of customActions) {
    rows.push({
      moduleKey,
      moduleLabel,
      screenKey,
      screenLabel,
      actionKey: custom.key.startsWith('custom:') ? custom.key : `custom:${custom.key}`,
      actionLabel: custom.label,
      isCustom: true,
      description: custom.description || '',
    });
  }
  return rows;
}

const SEED_CATALOG: SeedPermissionEntry[] = [
  // General / Dashboard
  ...buildEntries('general', 'Ümumi', 'dashboard', 'İdarə paneli', ['view', 'export', 'print']),
  ...buildEntries('general', 'Ümumi', 'analytics', 'Analitika və Hesabatlar', ['view', 'export', 'print']),
  ...buildEntries('general', 'Ümumi', 'notifications', 'Bildirişlər', ['view']),

  // Site Builder & Management
  ...buildEntries('site', 'Sayt İdarəetməsi', 'organizations', 'Müəssisələr', ['view', 'create', 'edit', 'delete']),
  ...buildEntries('site', 'Sayt İdarəetməsi', 'websites', 'Saytlar', ['view', 'create', 'edit', 'delete'], [
    { key: 'publish', label: 'Saytı dərc etmək', description: 'Canlı HTML nəşr əməliyyatı' },
    { key: 'backup', label: 'Ehtiyat nüsxə yaratmaq', description: 'ZIP paket ixracı və backup' },
    { key: 'restore', label: 'Ehtiyat nüsxədən bərpa', description: 'Əvvəlki vəziyyətə qaytarma' },
  ]),
  ...buildEntries('site', 'Sayt İdarəetməsi', 'page_blocks', 'Səhifə Blokları', ['view', 'create', 'edit', 'delete'], [
    { key: 'publish', label: 'Blokları yayımlamaq' },
  ]),
  ...buildEntries('site', 'Sayt İdarəetməsi', 'modules', 'Sayt Modulları', ['view', 'create', 'edit', 'delete'], [
    { key: 'publish', label: 'Modulu aktivləşdirmək' },
  ]),
  ...buildEntries('site', 'Sayt İdarəetməsi', 'media', 'Media Kitabxanası', ['view', 'create', 'edit', 'delete', 'export']),

  // ERP
  ...buildEntries('erp', 'ERP', 'inventory', 'Anbar və Məhsullar', ['view', 'create', 'edit', 'delete', 'approve', 'export', 'print']),
  ...buildEntries('erp', 'ERP', 'finance', 'Maliyyə və Fakturalar', ['view', 'create', 'edit', 'delete', 'approve', 'export', 'print']),
  ...buildEntries('erp', 'ERP', 'hr', 'İşçilər və Kadrlar', ['view', 'create', 'edit', 'delete', 'export', 'print']),

  // CRM
  ...buildEntries('crm', 'CRM', 'customers', 'Müştərilər', ['view', 'create', 'edit', 'delete', 'export', 'print']),
  ...buildEntries('crm', 'CRM', 'pipeline', 'CRM Pipeline', ['view', 'create', 'edit', 'delete', 'approve', 'export']),
  ...buildEntries('crm', 'CRM', 'tasks', 'Tapşırıqlar', ['view', 'create', 'edit', 'delete', 'approve']),

  // SMM
  ...buildEntries('smm', 'SMM və Marketinq', 'campaigns', 'Kampaniyalar', ['view', 'create', 'edit', 'delete', 'approve', 'export']),
  ...buildEntries('smm', 'SMM və Marketinq', 'content', 'Məzmun Planı', ['view', 'create', 'edit', 'delete', 'approve']),

  // Sales
  ...buildEntries('sales', 'Satış', 'orders', 'Sifarişlər', ['view', 'create', 'edit', 'delete', 'approve', 'export', 'print']),
  ...buildEntries('sales', 'Satış', 'menu', 'Kataloq və Menyu', ['view', 'create', 'edit', 'delete', 'export', 'print']),

  // Tenant Administration & Audit
  ...buildEntries('admin', 'Təşkilat İdarəetməsi', 'subscription', 'Abunəlik və Limitlər', ['view']),
  ...buildEntries('admin', 'Təşkilat İdarəetməsi', 'roles', 'Vəzifələr (Rollar)', ['view', 'create', 'edit', 'delete'], [
    { key: 'clone', label: 'Vəzifəni kopyalamaq' },
  ]),
  ...buildEntries('admin', 'Təşkilat İdarəetməsi', 'users', 'İstifadəçilər', ['view', 'create', 'edit', 'delete'], [
    { key: 'reset_password', label: 'Şifrə sıfırlamaq' },
  ]),
  ...buildEntries('admin', 'Təşkilat İdarəetməsi', 'audit_logs', 'Audit Jurnalı', ['view', 'export']),
];

let catalogSeeded = false;

export async function ensureSaasCatalogAndPlansSeeded(): Promise<void> {
  if (catalogSeeded) return;

  for (let i = 0; i < SEED_CATALOG.length; i++) {
    const entry = SEED_CATALOG[i];
    const code = `${entry.moduleKey}:${entry.screenKey}:${entry.actionKey}`;
    await prisma.permissionCatalog.upsert({
      where: { code },
      update: {},
      create: {
        moduleKey: entry.moduleKey,
        moduleLabel: entry.moduleLabel,
        screenKey: entry.screenKey,
        screenLabel: entry.screenLabel,
        actionKey: entry.actionKey,
        actionLabel: entry.actionLabel,
        code,
        isCustom: Boolean(entry.isCustom),
        isActive: true,
        sortOrder: (i + 1) * 10,
        description: entry.description || '',
      },
    });
  }

  const existingPlansCount = await prisma.subscriptionPlan.count();
  if (existingPlansCount === 0) {
    const allPerms = await prisma.permissionCatalog.findMany({
      where: { isActive: true },
    });

    const starterModules = new Set(['general', 'site', 'sales', 'admin']);
    const growthModules = new Set(['general', 'site', 'sales', 'crm', 'smm', 'admin']);

    const starterPlan = await prisma.subscriptionPlan.create({
      data: {
        code: 'starter',
        name: 'Başlanğıc (Starter)',
        description: 'Kiçik bizneslər üçün əsas sayt, sifariş və istifadəçi idarəetməsi.',
        price: 29,
        currency: 'AZN',
        durationUnit: 'MONTH',
        durationValue: 1,
        trialDays: 14,
        maxOrganizations: 1,
        maxWebsites: 1,
        maxUsers: 5,
        maxStorageMb: 500,
        isActive: true,
        isSystem: true,
      },
    });

    const growthPlan = await prisma.subscriptionPlan.create({
      data: {
        code: 'growth',
        name: 'İnkişaf (Growth)',
        description: 'Böyüyən komandalar üçün CRM, SMM, multi-sayt və genişləndirilmiş limitlər.',
        price: 79,
        currency: 'AZN',
        durationUnit: 'MONTH',
        durationValue: 1,
        trialDays: 14,
        maxOrganizations: 3,
        maxWebsites: 5,
        maxUsers: 20,
        maxStorageMb: 2048,
        isActive: true,
        isSystem: true,
      },
    });

    const proPlan = await prisma.subscriptionPlan.create({
      data: {
        code: 'pro',
        name: 'Professional (Pro)',
        description: 'Bütün ERP, CRM, SMM, satış, audit və xüsusi funksiyalar daxil olan tam paket.',
        price: 149,
        currency: 'AZN',
        durationUnit: 'MONTH',
        durationValue: 1,
        trialDays: 14,
        maxOrganizations: 10,
        maxWebsites: 25,
        maxUsers: 100,
        maxStorageMb: 10240,
        isActive: true,
        isSystem: true,
      },
    });

    const makeLinks = (planId: string, predicate: (p: (typeof allPerms)[number]) => boolean) =>
      allPerms.filter(predicate).map((p) => ({ planId, permissionId: p.id }));

    const starterLinks = makeLinks(
      starterPlan.id,
      (p) =>
        starterModules.has(p.moduleKey) &&
        p.screenKey !== 'audit_logs' &&
        p.screenKey !== 'modules' &&
        !p.isCustom
    );
    const growthLinks = makeLinks(
      growthPlan.id,
      (p) => growthModules.has(p.moduleKey) && p.screenKey !== 'audit_logs'
    );
    const proLinks = makeLinks(proPlan.id, () => true);

    await prisma.planPermission.createMany({
      data: [...starterLinks, ...growthLinks, ...proLinks],
    });
  }

  catalogSeeded = true;
}
