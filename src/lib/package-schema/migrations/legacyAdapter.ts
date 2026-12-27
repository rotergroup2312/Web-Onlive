import type { PackageSection } from '../types';

export interface LegacyV1JsonPayload {
  version: '1.0' | string;
  exportedAt?: string;
  siteName?: string;
  domain?: string;
  organizationName?: string;
  city?: string;
  categoryId?: string;
  subCategoryId?: string;
  theme?: {
    id?: string;
    presetId?: string;
    name?: string;
    accentColor?: string;
    primaryColor?: string;
    backgroundColor?: string;
    fontFamily?: string;
    radius?: string;
    mode?: 'light' | 'dark' | 'system';
  };
  blocks?: Array<Record<string, unknown>>;
  splash?: {
    enabled?: boolean;
    durationMs?: number;
    headline?: string;
    subheadline?: string;
    logoUrl?: string;
    backgroundColor?: string;
    accentColor?: string;
  };
  menu?:
    | Array<{
        id?: string;
        title?: string;
        name?: string;
        category?: string;
        description?: string;
        subtitle?: string;
        price?: number;
        amount?: number;
        imageUrl?: string;
      }>
    | {
        categories?: Array<Record<string, unknown>>;
        items?: Array<Record<string, unknown>>;
      };
  seo?: {
    title?: string;
    description?: string;
    keywords?: string[];
    ogImageUrl?: string;
    headCode?: string;
  };
  workingHours?: Array<{ day?: string; title?: string; open?: string; close?: string; closed?: boolean }>;
  whatsapp?: {
    enabled?: boolean;
    phone?: string;
    defaultMessage?: string;
  };
  social?: Record<string, string>;
  links?: Array<{ id?: string; label?: string; url?: string; group?: string }>;
}

/**
 * Converts legacy single-file `version: "1.0"` JSON exports into a normalized
 * raw package structure at formatVersion "1.0" ready for the v1.0 -> v1.1 -> v2.0 chain.
 */
export function adaptLegacyV1Json(rawJson: unknown): Record<string, unknown> {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new Error('Legacy JSON obyekti düzgün formatda deyil');
  }
  const legacy = rawJson as LegacyV1JsonPayload;
  if (legacy.version !== '1.0') {
    throw new Error(`Dəstəklənməyən legacy JSON versiyası: ${String(legacy.version)}`);
  }

  const sections: PackageSection[] = [];
  const result: Record<string, unknown> = {
    manifest: {
      formatVersion: '1.0',
      minPlatformVersion: '1.0.0',
      createdAt: legacy.exportedAt || new Date().toISOString(),
      sourceTenantHash: 'legacy-v1-json-import00000000',
      packageScope: 'full',
      sourceKind: 'backup',
      sections,
      checksums: {},
      assets: [],
    },
  };

  if (legacy.theme) {
    sections.push('theme');
    result.theme = legacy.theme;
  }

  if (Array.isArray(legacy.blocks)) {
    sections.push('pages');
    result.pages = {
      blocks: legacy.blocks,
    };
  }

  if (legacy.splash) {
    sections.push('splash');
    result.splash = {
      enabled: legacy.splash.enabled ?? true,
      durationMs: legacy.splash.durationMs ?? 800,
      logoUrl: legacy.splash.logoUrl,
      backgroundColor: legacy.splash.backgroundColor ?? '#161311',
      accentColor: legacy.splash.accentColor ?? legacy.theme?.accentColor ?? '#FF4E00',
      headline: legacy.splash.headline ?? legacy.siteName ?? '',
      subheadline: legacy.splash.subheadline ?? '',
      animation: 'fade',
    };
  }

  if (legacy.menu) {
    sections.push('menu');
    if (Array.isArray(legacy.menu)) {
      const catMap = new Map<string, { externalId: string; name: string; order: number }>();
      const items: Array<Record<string, unknown>> = [];
      legacy.menu.forEach((entry, idx) => {
        const catName = entry.category?.trim() || 'Ümumi';
        let cat = catMap.get(catName);
        if (!cat) {
          cat = {
            externalId: `legacy-cat-${catMap.size + 1}`,
            name: catName,
            order: catMap.size,
          };
          catMap.set(catName, cat);
        }
        items.push({
          externalId: entry.id || `legacy-item-${idx + 1}`,
          categoryExternalId: cat.externalId,
          name: entry.name || entry.title || `Mövqe ${idx + 1}`,
          description: entry.description || entry.subtitle || '',
          price: typeof entry.price === 'number' ? entry.price : entry.amount ?? 0,
          currency: 'AZN',
          available: true,
          order: idx,
          imageUrl: entry.imageUrl,
          tags: [],
        });
      });
      result.menu = {
        categories: Array.from(catMap.values()),
        items,
      };
    } else {
      result.menu = legacy.menu;
    }
  }

  if (legacy.seo || legacy.siteName || legacy.organizationName || legacy.workingHours) {
    sections.push('settings');
    result.settings = {
      business: {
        name: legacy.organizationName || legacy.siteName || '',
        description: '',
        city: legacy.city || 'Bakı',
        phone: '',
        email: '',
        address: '',
        categoryId: legacy.categoryId || 'diger-sayt-novleri',
        subCategoryId: legacy.subCategoryId || 'diger',
      },
      seo: {
        title: legacy.seo?.title || legacy.siteName || '',
        description: legacy.seo?.description || '',
        keywords: legacy.seo?.keywords ?? [],
        ogImageUrl: legacy.seo?.ogImageUrl,
        headMeta: legacy.seo?.headCode,
      },
      workingHours: {
        timezone: 'Asia/Baku',
        holidays: [],
        schedule: Array.isArray(legacy.workingHours)
          ? legacy.workingHours.map((w) => ({
              day: w.day || w.title || 'Bazar ertəsi',
              open: w.open || '09:00',
              close: w.close || '18:00',
              closed: Boolean(w.closed),
            }))
          : [],
      },
    };
  }

  if (legacy.whatsapp || legacy.social || legacy.links) {
    sections.push('integrations');
    result.integrations = {
      whatsapp: {
        enabled: legacy.whatsapp?.enabled ?? false,
        phone: legacy.whatsapp?.phone ?? '',
        defaultMessage: legacy.whatsapp?.defaultMessage ?? '',
        branchRouting: [],
      },
      social: legacy.social ?? {},
      links: Array.isArray(legacy.links)
        ? legacy.links.map((l, idx) => ({
            externalId: l.id || `lnk-${idx + 1}`,
            label: l.label || 'Keçid',
            url: l.url || 'https://webonlive.az',
            group: l.group || 'general',
          }))
        : [],
    };
  }

  return result;
}
