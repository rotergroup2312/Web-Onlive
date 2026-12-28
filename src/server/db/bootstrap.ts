import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from './prisma';
import { sha256Hex } from '../security/signing';
import { ensureSaasCatalogAndPlansSeeded } from './saasCatalogSeed';
import type { TenantRequestContext } from '../security/middleware';
import type {
  IntegrationsPayload,
  NormalizedPageBlock,
  SettingsPayload,
  SplashConfigPayload,
  ThemeDesignTokens,
} from '../../lib/package-schema/types';

export const STORAGE_ROOT = path.resolve(process.cwd(), 'storage');
export const ASSETS_STORAGE_ROOT = path.join(STORAGE_ROOT, 'assets');
export const STAGING_STORAGE_ROOT = path.join(STORAGE_ROOT, 'staging');
export const BACKUPS_STORAGE_ROOT = path.join(STORAGE_ROOT, 'backups');
export const MODULE_ASSETS_STORAGE_ROOT = path.join(STORAGE_ROOT, 'module-assets');

// Minimal valid 1x1 orange PNG binary (68 bytes) for deterministic asset tests/seed
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function makeSampleSvg(brand: string, primaryHex: string): Buffer {
  const safeBrand = brand.replace(/[<>&"']/g, '');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40"><rect width="120" height="40" rx="12" fill="${primaryHex}"/><text x="60" y="25" font-family="sans-serif" font-size="14" font-weight="bold" fill="#FFFFFF" text-anchor="middle">${safeBrand}</text></svg>`,
    'utf8'
  );
}

export function buildDefaultThemeTokens(
  presetId: string,
  name: string,
  primary = '#FF4E00',
  mode: 'light' | 'dark' | 'system' = 'dark'
): ThemeDesignTokens {
  return {
    presetId,
    name,
    mode,
    colors: {
      primary,
      primaryHover: '#E04400',
      surface: mode === 'dark' ? 'rgba(28, 25, 23, 0.84)' : 'rgba(255, 255, 255, 0.82)',
      background: mode === 'dark' ? '#161311' : '#FAF7F2',
      text: mode === 'dark' ? '#F5F2EE' : '#1C1917',
      textMuted: mode === 'dark' ? '#A8A29E' : '#57534E',
      border: mode === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(28,25,23,0.12)',
      accent: '#FF8C42',
    },
    typography: {
      fontFamily: 'Comfortaa',
      headingFont: 'Comfortaa',
      baseSizePx: 16,
      scaleRatio: 1.25,
    },
    spacing: {
      unitPx: 4,
      sectionGapPx: 64,
      cardPaddingPx: 24,
    },
    radius: {
      sm: '8px',
      md: '16px',
      lg: '24px',
      pill: '9999px',
    },
    shadow: {
      card: '0 12px 36px rgba(0,0,0,0.18)',
      elevated: '0 24px 60px rgba(0,0,0,0.28)',
      glow: '0 8px 24px rgba(255,78,0,0.34)',
    },
    customCssVars: {
      '--wo-brand-primary': primary,
      '--wo-card-radius': '24px',
    },
  };
}

async function ensureSampleAsset(
  tenantId: string,
  websiteId: string,
  externalId: string,
  ext: '.svg' | '.png',
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  const existing = await prisma.assetRecord.findUnique({
    where: {
      tenantId_websiteId_externalId: { tenantId, websiteId, externalId },
    },
  });
  const dir = path.join(ASSETS_STORAGE_ROOT, tenantId);
  await fs.mkdir(dir, { recursive: true });
  const assetId = existing?.id ?? `${externalId}-${websiteId}`;
  const relPath = path.join(tenantId, `${assetId}${ext}`);
  const fullPath = path.join(ASSETS_STORAGE_ROOT, relPath);
  await fs.writeFile(fullPath, buffer);

  if (existing) return existing.id;

  const created = await prisma.assetRecord.create({
    data: {
      id: assetId,
      tenantId,
      websiteId,
      externalId,
      originalUrl: `/api/assets/${tenantId}/${assetId}`,
      storagePath: relPath,
      mimeType,
      ext,
      sizeBytes: buffer.length,
      sha256: sha256Hex(buffer),
    },
  });
  return created.id;
}

interface SeedSiteSpec {
  id: string;
  organizationId: string;
  name: string;
  domain: string;
  status: 'published' | 'draft';
  categoryId: string;
  subCategoryId: string;
  presetId: string;
  themeName: string;
  primaryColor: string;
  mode: 'light' | 'dark';
  city: string;
  phone: string;
  email: string;
  address: string;
  whatsappPhone: string;
  menuCategories: Array<{ externalId: string; slug: string; name: string; description: string }>;
  menuItems: Array<{
    externalId: string;
    categoryExternalId: string;
    slug: string;
    name: string;
    description: string;
    price: number;
    tags: string[];
  }>;
}

async function seedWebsiteContent(spec: SeedSiteSpec, orgName: string): Promise<void> {
  const existingSite = await prisma.website.findUnique({
    where: { id: spec.id },
  });
  if (existingSite) return;

  const logoAssetId = await ensureSampleAsset(
    spec.organizationId,
    spec.id,
    'brand-logo',
    '.svg',
    makeSampleSvg(spec.name.split('.')[0], spec.primaryColor),
    'image/svg+xml'
  );
  const heroAssetId = await ensureSampleAsset(
    spec.organizationId,
    spec.id,
    'hero-banner',
    '.png',
    Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    'image/png'
  );

  await prisma.website.create({
    data: {
      id: spec.id,
      organizationId: spec.organizationId,
      name: spec.name,
      domain: spec.domain,
      status: spec.status,
      categoryId: spec.categoryId,
      subCategoryId: spec.subCategoryId,
      description: `${orgName} — ${spec.name}`,
    },
  });

  const v1Tokens = buildDefaultThemeTokens(
    'classic',
    `${spec.themeName} Classic v1`,
    '#1E3A8A',
    'light'
  );
  const v2Tokens = buildDefaultThemeTokens(
    spec.presetId,
    spec.themeName,
    spec.primaryColor,
    spec.mode
  );

  await prisma.themeVersion.create({
    data: {
      tenantId: spec.organizationId,
      websiteId: spec.id,
      versionNumber: 1,
      name: v1Tokens.name,
      data: JSON.stringify(v1Tokens),
      status: 'ARCHIVED',
      source: 'MANUAL',
      createdBy: 'System',
      publishedAt: new Date(Date.now() - 86400_000 * 7),
    },
  });

  const activeTheme = await prisma.themeVersion.create({
    data: {
      tenantId: spec.organizationId,
      websiteId: spec.id,
      versionNumber: 2,
      name: v2Tokens.name,
      data: JSON.stringify(v2Tokens),
      status: 'PUBLISHED',
      source: 'MANUAL',
      createdBy: 'System',
      publishedAt: new Date(),
    },
  });

  await prisma.website.update({
    where: { id: spec.id },
    data: { activeThemeVersionId: activeTheme.id },
  });

  const blocks: NormalizedPageBlock[] = [
    {
      externalId: 'blk-hero-1',
      type: 'hero',
      order: 0,
      visible: true,
      props: {
        heading: `${orgName} — Rəsmi Veb Platforma`,
        subheading: `${spec.name} üzərindən sürətli sifariş, kataloq və müştəri dəstəyi`,
        ctaLabel: 'Kataloqa bax',
        accentColor: spec.primaryColor,
        imageUrl: `/api/assets/${spec.organizationId}/${heroAssetId}`,
      },
    },
    {
      externalId: 'blk-services-2',
      type: 'services',
      order: 1,
      visible: true,
      props: {
        heading: 'Xidmətlərimiz və Üstünlüklər',
        subheading: 'Sürətli çatdırılma, zəmanətli keyfiyyət və 7/24 onlayn dəstək.',
        items: [
          { title: 'Ekspress Çatdırılma', detail: 'Bakı daxilində 2 saat ərzində təhvil', meta: '24/7' },
          { title: 'Onlayn Ödəniş', detail: 'Təhlükəsiz kart və Apple Pay dəstəyi', meta: 'SSL' },
        ],
      },
    },
    {
      externalId: 'blk-contact-3',
      type: 'contact',
      order: 2,
      visible: true,
      props: {
        heading: 'Bizimlə Əlaqə',
        subheading: `${spec.address} · ${spec.phone}`,
        ctaLabel: 'WhatsApp ilə yaz',
      },
    },
  ];

  for (const blk of blocks) {
    const propsJson = JSON.stringify(blk.props);
    await prisma.pageBlockRecord.create({
      data: {
        tenantId: spec.organizationId,
        websiteId: spec.id,
        externalId: blk.externalId,
        type: blk.type,
        order: blk.order,
        visible: blk.visible,
        propsJson,
        contentHash: sha256Hex(`${blk.type}:${blk.order}:${blk.visible}:${propsJson}`),
      },
    });
  }

  const splash: SplashConfigPayload = {
    enabled: true,
    durationMs: 800,
    logoUrl: `/api/assets/${spec.organizationId}/${logoAssetId}`,
    backgroundColor: spec.mode === 'dark' ? '#161311' : '#FAF7F2',
    accentColor: spec.primaryColor,
    headline: orgName,
    subheadline: `${spec.name} yüklənir...`,
    animation: 'fade',
  };

  await prisma.splashConfigRecord.create({
    data: {
      tenantId: spec.organizationId,
      websiteId: spec.id,
      enabled: splash.enabled,
      durationMs: splash.durationMs,
      logoAssetId,
      backgroundColor: splash.backgroundColor,
      accentColor: splash.accentColor,
      headline: splash.headline,
      subheadline: splash.subheadline,
      animation: splash.animation,
      contentHash: sha256Hex(JSON.stringify(splash)),
    },
  });

  const catIdByExt = new Map<string, string>();
  for (let i = 0; i < spec.menuCategories.length; i++) {
    const cat = spec.menuCategories[i];
    const hash = sha256Hex(JSON.stringify(cat));
    const createdCat = await prisma.menuCategoryRecord.create({
      data: {
        tenantId: spec.organizationId,
        websiteId: spec.id,
        externalId: cat.externalId,
        slug: cat.slug,
        name: cat.name,
        description: cat.description,
        order: i,
        visible: true,
        imageAssetId: logoAssetId,
        contentHash: hash,
      },
    });
    catIdByExt.set(cat.externalId, createdCat.id);
  }

  for (let i = 0; i < spec.menuItems.length; i++) {
    const item = spec.menuItems[i];
    const dbCatId = catIdByExt.get(item.categoryExternalId);
    if (!dbCatId) continue;
    const hash = sha256Hex(JSON.stringify(item));
    await prisma.menuItemRecord.create({
      data: {
        tenantId: spec.organizationId,
        websiteId: spec.id,
        categoryId: dbCatId,
        externalId: item.externalId,
        slug: item.slug,
        name: item.name,
        description: item.description,
        price: item.price,
        currency: 'AZN',
        available: true,
        order: i,
        imageAssetId: heroAssetId,
        tagsJson: JSON.stringify(item.tags),
        contentHash: hash,
      },
    });
  }

  const settings: SettingsPayload = {
    business: {
      name: orgName,
      description: `${orgName} rəsmi rəqəmsal vitrini`,
      city: spec.city,
      phone: spec.phone,
      email: spec.email,
      address: spec.address,
      categoryId: spec.categoryId,
      subCategoryId: spec.subCategoryId,
    },
    seo: {
      title: `${orgName} | ${spec.name}`,
      description: `${orgName} məhsul və xidmətləri`,
      keywords: [orgName, spec.city, 'Web Onlive'],
      ogImageUrl: `/api/assets/${spec.organizationId}/${heroAssetId}`,
    },
    workingHours: {
      timezone: 'Asia/Baku',
      holidays: ['01-01', '03-20'],
      schedule: [
        { day: 'Bazar ertəsi', open: '09:00', close: '21:00', closed: false },
        { day: 'Çərşənbə axşamı', open: '09:00', close: '21:00', closed: false },
        { day: 'Çərşənbə', open: '09:00', close: '21:00', closed: false },
        { day: 'Cümə axşamı', open: '09:00', close: '21:00', closed: false },
        { day: 'Cümə', open: '09:00', close: '22:00', closed: false },
        { day: 'Şənbə', open: '10:00', close: '22:00', closed: false },
        { day: 'Bazar', open: '10:00', close: '20:00', closed: false },
      ],
    },
  };

  await prisma.siteSettingsRecord.create({
    data: {
      tenantId: spec.organizationId,
      websiteId: spec.id,
      businessJson: JSON.stringify(settings.business),
      seoJson: JSON.stringify(settings.seo),
      workingHoursJson: JSON.stringify(settings.workingHours),
      contentHash: sha256Hex(JSON.stringify(settings)),
    },
  });

  const integrations: IntegrationsPayload = {
    whatsapp: {
      enabled: true,
      phone: spec.whatsappPhone,
      defaultMessage: `Salam, ${spec.name} saytından sifariş vermək istəyirəm.`,
      branchRouting: [
        { branch: 'Mərkəzi Filial', phone: spec.whatsappPhone },
      ],
    },
    social: {
      instagram: `https://instagram.com/${spec.name.split('.')[0]}`,
      facebook: `https://facebook.com/${spec.name.split('.')[0]}`,
      telegram: `https://t.me/${spec.name.split('.')[0]}`,
    },
    links: [
      {
        externalId: 'lnk-main-catalog',
        label: 'Əsas Kataloq',
        url: spec.domain,
        group: 'navigation',
      },
    ],
  };

  await prisma.siteIntegrationRecord.create({
    data: {
      tenantId: spec.organizationId,
      websiteId: spec.id,
      whatsappJson: JSON.stringify(integrations.whatsapp),
      socialLinksJson: JSON.stringify(integrations.social),
      linksJson: JSON.stringify(integrations.links),
      contentHash: sha256Hex(JSON.stringify(integrations)),
    },
  });
}

let bootPromise: Promise<void> | null = null;

async function ensureSqliteSchemaReady(): Promise<void> {
  const requiredTables = [
    'Organization',
    'BackupLog',
    'PageBlockRecord',
    'SitePublishRecord',
    'SiteModuleRecord',
    'SiteModuleVersion',
    'MediaLibraryItem',
    'PlatformIntegrationSetting',
    'UserAccount',
    'AuthSession',
    'Tenant',
    'SubscriptionPlan',
    'PermissionCatalog',
    'PlanPermission',
    'AdminSubscription',
    'AdminPermissionOverride',
    'TenantRole',
    'RolePermission',
    'UserTwoFactor',
    'TwoFactorRecoveryCode',
    'NotificationEvent',
    'AuditLog',
    'CrmChannelCategory',
    'CrmChannel',
    'CrmChannelAssignmentRule',
    'CrmChannelRouteCursor',
    'CrmLeadIngestJob',
    'CrmCustomerFieldDef',
    'CrmCustomer',
    'CrmCustomerAttachment',
    'CrmCustomerMergeProposal',
    'CrmJourney',
    'CrmJourneyVersion',
    'CrmJourneyStage',
    'CrmJourneyTransition',
    'CrmAutomationRule',
    'CrmLead',
    'CrmLeadStageHistory',
    'CrmEmployeeSchedule',
    'CrmWorkTask',
    'CrmTaskTimelineEvent',
    'CrmNotificationTemplate',
    'CrmNotificationDelivery',
  ];
  const inClause = requiredTables.map((t) => `'${t}'`).join(', ');
  const existingTables = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
    `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${inClause})`
  );
  if (existingTables.length >= requiredTables.length) {
    return;
  }

  const prismaCli = path.resolve(process.cwd(), 'node_modules/prisma/build/index.js');
  execFileSync(
    process.execPath,
    [prismaCli, 'db', 'push', '--skip-generate', '--accept-data-loss'],
    {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'pipe',
    }
  );
}

export async function bootstrapDatabase(): Promise<void> {
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    await fs.mkdir(ASSETS_STORAGE_ROOT, { recursive: true });
    await fs.mkdir(STAGING_STORAGE_ROOT, { recursive: true });
    await fs.mkdir(BACKUPS_STORAGE_ROOT, { recursive: true });
    await fs.mkdir(MODULE_ASSETS_STORAGE_ROOT, { recursive: true });

    await ensureSqliteSchemaReady();
    await ensureSaasCatalogAndPlansSeeded();
  })();

  return bootPromise;
}

/**
 * Ensures any client-created Organization / Website (from Zustand localStorage)
 * exists in SQLite with initial baseline records so Export/Import works immediately.
 */
export async function ensureWebsiteInDb(ctx: TenantRequestContext): Promise<void> {
  await bootstrapDatabase();

  const org = await prisma.organization.findUnique({
    where: { id: ctx.tenantId },
  });
  if (!org) {
    await prisma.organization.create({
      data: {
        id: ctx.tenantId,
        name: ctx.tenantName || ctx.tenantId,
        industry: 'Veb Platforma',
        categoryId: ctx.categoryId || 'diger-sayt-novleri',
        subCategoryId: ctx.subCategoryId || 'diger',
        plan: 'pro',
        city: 'Bakı',
      },
    });
  }

  const site = await prisma.website.findUnique({
    where: { id: ctx.websiteId },
  });
  if (site) {
    if (site.organizationId !== ctx.tenantId) {
      throw new Error('TENANT_ISOLATION_VIOLATION: Sayt bu təşkilata aid deyil.');
    }
    return;
  }

  const orgName = ctx.tenantName || org?.name || ctx.tenantId;
  const siteName = ctx.websiteName || `${ctx.websiteId}.az`;
  await seedWebsiteContent(
    {
      id: ctx.websiteId,
      organizationId: ctx.tenantId,
      name: siteName,
      domain: `https://${siteName.replace(/^https?:\/\//, '')}`,
      status: 'draft',
      categoryId: ctx.categoryId || org?.categoryId || 'diger-sayt-novleri',
      subCategoryId: ctx.subCategoryId || org?.subCategoryId || 'diger',
      presetId: 'modern',
      themeName: `${siteName} Modern`,
      primaryColor: '#FF4E00',
      mode: 'dark',
      city: 'Bakı',
      phone: '+994 50 000 00 00',
      email: `info@${siteName.replace(/[^a-z0-9.-]/gi, '')}`,
      address: 'Bakı, Azərbaycan',
      whatsappPhone: '+994500000000',
      menuCategories: [],
      menuItems: [],
    },
    orgName
  );
}
