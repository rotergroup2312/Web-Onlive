function slugify(value: string, fallback: string): string {
  const s = value
    .trim()
    .toLowerCase()
    .replace(/[ə]/g, 'e')
    .replace(/[ğ]/g, 'g')
    .replace(/[ı]/g, 'i')
    .replace(/[ö]/g, 'o')
    .replace(/[ü]/g, 'u')
    .replace(/[ç]/g, 'c')
    .replace(/[ş]/g, 's')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return s || fallback;
}

/**
 * Pure migration: formatVersion 1.1 -> 2.0
 * - Splits legacy embedded whatsapp/social fields from settings into integrations.json
 * - Extracts embedded splash from theme/settings into top-level splash.json
 * - Ensures menu categories & items carry stable externalId and slug values
 */
export function migrateV1_1ToV2_0(raw: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...raw };
  const manifest = (raw.manifest && typeof raw.manifest === 'object'
    ? { ...(raw.manifest as Record<string, unknown>) }
    : {}) as Record<string, unknown>;

  manifest.formatVersion = '2.0';
  const sections = new Set<string>(
    Array.isArray(manifest.sections) ? (manifest.sections as string[]) : []
  );

  // Extract splash if embedded inside theme or settings
  if (!next.splash) {
    const rawSettings = (raw.settings && typeof raw.settings === 'object'
      ? (raw.settings as Record<string, unknown>)
      : {}) as Record<string, unknown>;
    if (rawSettings.splash && typeof rawSettings.splash === 'object') {
      next.splash = rawSettings.splash;
      sections.add('splash');
    }
  }

  // Extract integrations if whatsapp or social were inside settings
  if (!next.integrations && raw.settings && typeof raw.settings === 'object') {
    const rawSettings = raw.settings as Record<string, unknown>;
    if (rawSettings.whatsapp || rawSettings.social || rawSettings.links) {
      next.integrations = {
        whatsapp: rawSettings.whatsapp ?? {
          enabled: false,
          phone: '',
          defaultMessage: '',
          branchRouting: [],
        },
        social: rawSettings.social ?? {},
        links: Array.isArray(rawSettings.links) ? rawSettings.links : [],
      };
      sections.add('integrations');
    }
  }

  // Ensure settings has business, seo, workingHours normalized
  if (raw.settings && typeof raw.settings === 'object') {
    const rs = raw.settings as Record<string, unknown>;
    const { splash: _s, whatsapp: _w, social: _so, links: _l, ...cleanSettings } = rs;
    const rawBusiness = (cleanSettings.business && typeof cleanSettings.business === 'object'
      ? cleanSettings.business
      : {}) as Record<string, unknown>;
    const rawSeo = (cleanSettings.seo && typeof cleanSettings.seo === 'object'
      ? cleanSettings.seo
      : {}) as Record<string, unknown>;
    const rawHours = (cleanSettings.workingHours && typeof cleanSettings.workingHours === 'object'
      ? cleanSettings.workingHours
      : {}) as Record<string, unknown>;

    next.settings = {
      business: {
        name: typeof rawBusiness.name === 'string' ? rawBusiness.name : '',
        description:
          typeof rawBusiness.description === 'string' ? rawBusiness.description : '',
        city: typeof rawBusiness.city === 'string' ? rawBusiness.city : 'Bakı',
        phone: typeof rawBusiness.phone === 'string' ? rawBusiness.phone : '',
        email: typeof rawBusiness.email === 'string' ? rawBusiness.email : '',
        address: typeof rawBusiness.address === 'string' ? rawBusiness.address : '',
        categoryId:
          typeof rawBusiness.categoryId === 'string'
            ? rawBusiness.categoryId
            : 'diger-sayt-novleri',
        subCategoryId:
          typeof rawBusiness.subCategoryId === 'string'
            ? rawBusiness.subCategoryId
            : 'diger',
      },
      seo: {
        title: typeof rawSeo.title === 'string' ? rawSeo.title : '',
        description: typeof rawSeo.description === 'string' ? rawSeo.description : '',
        keywords: Array.isArray(rawSeo.keywords) ? rawSeo.keywords : [],
        ogImageUrl: typeof rawSeo.ogImageUrl === 'string' ? rawSeo.ogImageUrl : undefined,
        headMeta: typeof rawSeo.headMeta === 'string' ? rawSeo.headMeta : undefined,
      },
      workingHours: {
        timezone:
          typeof rawHours.timezone === 'string' ? rawHours.timezone : 'Asia/Baku',
        holidays: Array.isArray(rawHours.holidays) ? rawHours.holidays : [],
        schedule: Array.isArray(rawHours.schedule) ? rawHours.schedule : [],
      },
    };
  }

  // Normalize menu categories & items with externalId and slug
  if (raw.menu && typeof raw.menu === 'object') {
    const rm = raw.menu as Record<string, unknown>;
    const rawCats = Array.isArray(rm.categories) ? rm.categories : [];
    const rawItems = Array.isArray(rm.items) ? rm.items : [];

    next.menu = {
      categories: rawCats.map((cat, idx) => {
        const c = (cat ?? {}) as Record<string, unknown>;
        const name = typeof c.name === 'string' ? c.name : `Kateqoriya ${idx + 1}`;
        const externalId =
          typeof c.externalId === 'string'
            ? c.externalId
            : typeof c.id === 'string'
              ? c.id
              : `cat-${idx + 1}`;
        return {
          externalId,
          slug: typeof c.slug === 'string' ? c.slug : slugify(name, `cat-${idx + 1}`),
          name,
          description: typeof c.description === 'string' ? c.description : '',
          order: typeof c.order === 'number' ? c.order : idx,
          visible: typeof c.visible === 'boolean' ? c.visible : true,
          imageUrl: typeof c.imageUrl === 'string' ? c.imageUrl : undefined,
        };
      }),
      items: rawItems.map((item, idx) => {
        const it = (item ?? {}) as Record<string, unknown>;
        const name = typeof it.name === 'string' ? it.name : `Məhsul ${idx + 1}`;
        const externalId =
          typeof it.externalId === 'string'
            ? it.externalId
            : typeof it.id === 'string'
              ? it.id
              : `item-${idx + 1}`;
        return {
          externalId,
          categoryExternalId:
            typeof it.categoryExternalId === 'string'
              ? it.categoryExternalId
              : typeof it.categoryId === 'string'
                ? it.categoryId
                : 'cat-1',
          slug: typeof it.slug === 'string' ? it.slug : slugify(name, `item-${idx + 1}`),
          name,
          description: typeof it.description === 'string' ? it.description : '',
          price: typeof it.price === 'number' ? it.price : 0,
          currency: typeof it.currency === 'string' ? it.currency : 'AZN',
          available: typeof it.available === 'boolean' ? it.available : true,
          order: typeof it.order === 'number' ? it.order : idx,
          imageUrl: typeof it.imageUrl === 'string' ? it.imageUrl : undefined,
          tags: Array.isArray(it.tags) ? it.tags : [],
        };
      }),
    };
  }

  manifest.sections = Array.from(sections);
  next.manifest = manifest;
  return next;
}
