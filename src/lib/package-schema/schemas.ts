import { z } from 'zod';
import type {
  NormalizedPackageData,
  NormalizedPageBlock,
  PackageManifest,
  PackageSection,
  PackageWarning,
  ThemeDesignTokens,
} from './types';

export const CURRENT_FORMAT_VERSION = '2.0';
export const CURRENT_PLATFORM_VERSION = '2.0.0';

export const KNOWN_BLOCK_TYPES = [
  'hero',
  'about',
  'menu',
  'services',
  'gallery',
  'stats',
  'testimonials',
  'faq',
  'reservation',
  'contact',
  'social',
  'footer',
  'fallback',
] as const;

export const PACKAGE_SECTION_SCHEMA = z.enum([
  'theme',
  'pages',
  'splash',
  'menu',
  'settings',
  'integrations',
]);

export const HEX_OR_CSS_COLOR = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[#a-zA-Z0-9(),.\s%-]+$/, 'Invalid color value');

export const THEME_TOKEN_SCHEMA: z.ZodType<ThemeDesignTokens> = z.object({
  presetId: z.string().min(1).max(80).default('modern'),
  name: z.string().min(1).max(120).default('Modern'),
  mode: z.enum(['light', 'dark', 'system']).default('system'),
  colors: z
    .object({
      primary: HEX_OR_CSS_COLOR.default('#FF4E00'),
      primaryHover: HEX_OR_CSS_COLOR.default('#E04400'),
      surface: HEX_OR_CSS_COLOR.default('rgba(255,255,255,0.72)'),
      background: HEX_OR_CSS_COLOR.default('#161311'),
      text: HEX_OR_CSS_COLOR.default('#F5F2EE'),
      textMuted: HEX_OR_CSS_COLOR.default('#A8A29E'),
      border: HEX_OR_CSS_COLOR.default('rgba(255,255,255,0.14)'),
      accent: HEX_OR_CSS_COLOR.default('#FF8C42'),
    })
    .prefault({}),
  typography: z
    .object({
      fontFamily: z.string().min(1).max(120).default('Comfortaa'),
      headingFont: z.string().min(1).max(120).default('Comfortaa'),
      baseSizePx: z.number().min(12).max(24).default(16),
      scaleRatio: z.number().min(1.05).max(1.6).default(1.25),
    })
    .prefault({}),
  spacing: z
    .object({
      unitPx: z.number().min(2).max(16).default(4),
      sectionGapPx: z.number().min(16).max(160).default(64),
      cardPaddingPx: z.number().min(8).max(64).default(24),
    })
    .prefault({}),
  radius: z
    .object({
      sm: z.string().max(24).default('8px'),
      md: z.string().max(24).default('16px'),
      lg: z.string().max(24).default('24px'),
      pill: z.string().max(24).default('9999px'),
    })
    .prefault({}),
  shadow: z
    .object({
      card: z.string().max(200).default('0 12px 36px rgba(0,0,0,0.18)'),
      elevated: z.string().max(200).default('0 24px 60px rgba(0,0,0,0.28)'),
      glow: z.string().max(200).default('0 8px 24px rgba(255,78,0,0.34)'),
    })
    .prefault({}),
  customCssVars: z.record(z.string().regex(/^--[a-z0-9-]+$/), z.string().max(120)).default({}),
});

export const PAGE_BLOCK_ITEM_SCHEMA = z.object({
  title: z.string().max(240).default(''),
  detail: z.string().max(1200).default(''),
  meta: z.string().max(120).optional(),
  imageUrl: z.string().max(1024).optional(),
});

export const PAGE_BLOCK_SCHEMA = z.object({
  externalId: z.string().min(1).max(120),
  type: z.enum(KNOWN_BLOCK_TYPES),
  originalType: z.string().max(120).optional(),
  order: z.number().int().min(0).max(10000).default(0),
  visible: z.boolean().default(true),
  props: z.object({
    heading: z.string().max(300).default(''),
    subheading: z.string().max(2000).default(''),
    ctaLabel: z.string().max(120).optional(),
    accentColor: z.string().max(64).optional(),
    imageUrl: z.string().max(1024).optional(),
    htmlSnippet: z.string().max(20000).optional(),
    customHtml: z.string().max(50000).optional(),
    customCss: z.string().max(30000).optional(),
    customJs: z.string().max(30000).optional(),
    codeEnabled: z.boolean().optional(),
    items: z.array(PAGE_BLOCK_ITEM_SCHEMA).max(200).optional(),
  }),
});

export const PAGES_SECTION_SCHEMA = z.object({
  blocks: z.array(PAGE_BLOCK_SCHEMA).max(500),
});

export const SPLASH_SECTION_SCHEMA = z.object({
  enabled: z.boolean().default(true),
  durationMs: z.number().int().min(0).max(5000).default(800),
  logoUrl: z.string().max(1024).optional(),
  backgroundColor: HEX_OR_CSS_COLOR.default('#161311'),
  accentColor: HEX_OR_CSS_COLOR.default('#FF4E00'),
  headline: z.string().max(240).default(''),
  subheadline: z.string().max(500).default(''),
  animation: z.enum(['fade', 'scale', 'slide', 'none']).default('fade'),
});

export const MENU_CATEGORY_SCHEMA = z.object({
  externalId: z.string().min(1).max(120),
  slug: z.string().min(1).max(140),
  name: z.string().min(1).max(160),
  description: z.string().max(800).default(''),
  order: z.number().int().min(0).max(10000).default(0),
  visible: z.boolean().default(true),
  imageUrl: z.string().max(1024).optional(),
});

export const MENU_ITEM_SCHEMA = z.object({
  externalId: z.string().min(1).max(120),
  categoryExternalId: z.string().min(1).max(120),
  slug: z.string().min(1).max(140),
  name: z.string().min(1).max(200),
  description: z.string().max(1500).default(''),
  price: z.number().min(0).max(1_000_000).default(0),
  currency: z.string().min(1).max(12).default('AZN'),
  available: z.boolean().default(true),
  order: z.number().int().min(0).max(100000).default(0),
  imageUrl: z.string().max(1024).optional(),
  tags: z.array(z.string().max(60)).max(30).default([]),
});

export const MENU_SECTION_SCHEMA = z.object({
  categories: z.array(MENU_CATEGORY_SCHEMA).max(1000).default([]),
  items: z.array(MENU_ITEM_SCHEMA).max(10000).default([]),
});

export const SETTINGS_SECTION_SCHEMA = z.object({
  business: z.object({
    name: z.string().min(1).max(200).default(''),
    description: z.string().max(1500).default(''),
    city: z.string().max(100).default('Bakı'),
    phone: z.string().max(60).default(''),
    email: z.string().max(160).default(''),
    address: z.string().max(300).default(''),
    categoryId: z.string().max(120).default('diger-sayt-novleri'),
    subCategoryId: z.string().max(120).default('diger'),
  }),
  seo: z.object({
    title: z.string().max(200).default(''),
    description: z.string().max(500).default(''),
    keywords: z.array(z.string().max(80)).max(40).default([]),
    ogImageUrl: z.string().max(1024).optional(),
    headMeta: z.string().max(4000).optional(),
  }),
  workingHours: z.object({
    timezone: z.string().max(60).default('Asia/Baku'),
    holidays: z.array(z.string().max(100)).max(60).default([]),
    schedule: z
      .array(
        z.object({
          day: z.string().max(40),
          open: z.string().max(16),
          close: z.string().max(16),
          closed: z.boolean().default(false),
        })
      )
      .max(14)
      .default([]),
  }),
});

export const INTEGRATIONS_SECTION_SCHEMA = z.object({
  whatsapp: z.object({
    enabled: z.boolean().default(false),
    phone: z.string().max(60).default(''),
    defaultMessage: z.string().max(600).default(''),
    branchRouting: z
      .array(z.object({ branch: z.string().max(120), phone: z.string().max(60) }))
      .max(50)
      .default([]),
  }),
  social: z.object({
    instagram: z.string().max(300).optional(),
    facebook: z.string().max(300).optional(),
    tiktok: z.string().max(300).optional(),
    linkedin: z.string().max(300).optional(),
    youtube: z.string().max(300).optional(),
    telegram: z.string().max(300).optional(),
  }),
  links: z
    .array(
      z.object({
        externalId: z.string().min(1).max(120),
        label: z.string().min(1).max(160),
        url: z.string().min(1).max(1024),
        group: z.string().max(80).default('general'),
      })
    )
    .max(200)
    .default([]),
});

export const MANIFEST_SCHEMA: z.ZodType<PackageManifest> = z.object({
  formatVersion: z.string().min(1).max(20),
  minPlatformVersion: z.string().min(1).max(20).default('1.0.0'),
  createdAt: z.string().min(1).max(60),
  sourceTenantHash: z.string().min(8).max(128),
  packageScope: z.enum(['theme-only', 'full']).default('full'),
  sourceKind: z.enum(['backup', 'marketplace']).optional(),
  sections: z.array(PACKAGE_SECTION_SCHEMA).min(1),
  checksums: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)),
  assets: z
    .array(
      z.object({
        assetId: z.string().min(1).max(120),
        path: z.string().min(1).max(300),
        mimeType: z.string().min(3).max(120),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        sizeBytes: z.number().int().min(1),
        originalUrl: z.string().max(1024).optional(),
      })
    )
    .default([]),
  signature: z
    .object({
      algorithm: z.literal('ed25519'),
      keyId: z.string().min(1).max(80),
      value: z.string().min(16).max(512),
    })
    .optional(),
});

export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function isPlatformVersionCompatible(
  minPlatformVersion: string,
  currentPlatformVersion = CURRENT_PLATFORM_VERSION
): boolean {
  return compareSemver(currentPlatformVersion, minPlatformVersion) >= 0;
}

function collectStrippedKeys(
  raw: unknown,
  parsed: unknown,
  prefix: string,
  out: string[],
  depth = 0
): void {
  if (depth > 6 || !raw || !parsed) return;
  if (Array.isArray(raw) && Array.isArray(parsed)) {
    const max = Math.min(raw.length, parsed.length, 50);
    for (let i = 0; i < max; i++) {
      collectStrippedKeys(raw[i], parsed[i], `${prefix}[${i}]`, out, depth + 1);
    }
    return;
  }
  if (
    typeof raw === 'object' &&
    typeof parsed === 'object' &&
    !Array.isArray(raw) &&
    !Array.isArray(parsed)
  ) {
    const rawObj = raw as Record<string, unknown>;
    const parsedObj = parsed as Record<string, unknown>;
    for (const key of Object.keys(rawObj)) {
      const nextPath = prefix ? `${prefix}.${key}` : key;
      if (!(key in parsedObj)) {
        out.push(nextPath);
      } else {
        collectStrippedKeys(rawObj[key], parsedObj[key], nextPath, out, depth + 1);
      }
    }
  }
}

export function parseSectionWithWarnings<T>(
  schema: z.ZodType<T>,
  rawData: unknown,
  section: PackageSection,
  warnings: PackageWarning[]
): T {
  const parsed = schema.parse(rawData);
  const stripped: string[] = [];
  collectStrippedKeys(rawData, parsed, '', stripped);
  for (const fieldPath of stripped.slice(0, 25)) {
    warnings.push({
      code: 'UNKNOWN_FIELD_STRIPPED',
      section,
      path: fieldPath,
      message: `Bilinməyən sahə təmizləndi: ${section}.${fieldPath}`,
    });
  }
  return parsed;
}

export function normalizePageBlocksWithFallback(
  rawBlocks: unknown,
  warnings: PackageWarning[]
): { blocks: NormalizedPageBlock[] } {
  if (!rawBlocks || typeof rawBlocks !== 'object') {
    throw new Error('Invalid pages section payload');
  }
  const blockArray = Array.isArray((rawBlocks as { blocks?: unknown[] }).blocks)
    ? (rawBlocks as { blocks: unknown[] }).blocks
    : [];

  const normalizedRawBlocks = blockArray.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      return {
        externalId: `blk-fallback-${index + 1}`,
        type: 'fallback',
        originalType: 'invalid',
        order: index,
        visible: true,
        props: {
          heading: 'Dəstəklənməyən blok',
          subheading: 'Bu blok növü cari platforma versiyasında fallback rejimində açıldı.',
        },
      };
    }
    const obj = entry as Record<string, unknown>;
    const rawType = typeof obj.type === 'string' ? obj.type : 'unknown';
    const isKnown = (KNOWN_BLOCK_TYPES as readonly string[]).includes(rawType);
    const externalId =
      typeof obj.externalId === 'string' && obj.externalId.trim()
        ? obj.externalId
        : typeof obj.id === 'string' && obj.id.trim()
          ? obj.id
          : `blk-${index + 1}`;

    if (!isKnown) {
      warnings.push({
        code: 'UNKNOWN_BLOCK_FALLBACK',
        section: 'pages',
        path: `blocks[${index}].type`,
        message: `Tanınmayan blok növü ("${rawType}") təhlükəsiz fallback blokuna çevrildi`,
      });
      const rawProps =
        obj.props && typeof obj.props === 'object'
          ? (obj.props as Record<string, unknown>)
          : {};
      return {
        ...obj,
        externalId,
        type: 'fallback',
        originalType: rawType,
        order: typeof obj.order === 'number' ? obj.order : index,
        props: {
          heading:
            typeof rawProps.heading === 'string'
              ? rawProps.heading
              : `Fallback: ${rawType}`,
          subheading:
            typeof rawProps.subheading === 'string'
              ? rawProps.subheading
              : 'Bu blok növü yeni platforma versiyasında məhdud uyğunluqla göstərilir.',
          ...rawProps,
        },
      };
    }

    return {
      ...obj,
      externalId,
      order: typeof obj.order === 'number' ? obj.order : index,
    };
  });

  return parseSectionWithWarnings(
    PAGES_SECTION_SCHEMA,
    { blocks: normalizedRawBlocks },
    'pages',
    warnings
  );
}

export function parseAndValidatePackageSections(
  rawSections: Record<string, unknown>,
  selectedSections: PackageSection[]
): { data: NormalizedPackageData; warnings: PackageWarning[] } {
  const warnings: PackageWarning[] = [];
  const data: NormalizedPackageData = {};

  if (selectedSections.includes('theme') && rawSections.theme !== undefined) {
    data.theme = parseSectionWithWarnings(
      THEME_TOKEN_SCHEMA,
      rawSections.theme,
      'theme',
      warnings
    );
  }
  if (selectedSections.includes('pages') && rawSections.pages !== undefined) {
    data.pages = normalizePageBlocksWithFallback(rawSections.pages, warnings);
  }
  if (selectedSections.includes('splash') && rawSections.splash !== undefined) {
    data.splash = parseSectionWithWarnings(
      SPLASH_SECTION_SCHEMA,
      rawSections.splash,
      'splash',
      warnings
    );
  }
  if (selectedSections.includes('menu') && rawSections.menu !== undefined) {
    data.menu = parseSectionWithWarnings(
      MENU_SECTION_SCHEMA,
      rawSections.menu,
      'menu',
      warnings
    );
  }
  if (selectedSections.includes('settings') && rawSections.settings !== undefined) {
    data.settings = parseSectionWithWarnings(
      SETTINGS_SECTION_SCHEMA,
      rawSections.settings,
      'settings',
      warnings
    );
  }
  if (
    selectedSections.includes('integrations') &&
    rawSections.integrations !== undefined
  ) {
    data.integrations = parseSectionWithWarnings(
      INTEGRATIONS_SECTION_SCHEMA,
      rawSections.integrations,
      'integrations',
      warnings
    );
  }

  return { data, warnings };
}
