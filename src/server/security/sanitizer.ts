import { JSDOM } from 'jsdom';
import createDOMPurify from 'dompurify';
import type {
  NormalizedPackageData,
  NormalizedPageBlock,
  SettingsPayload,
} from '../../lib/package-schema/types';

const domWindow = new JSDOM('').window;
const DOMPurify = createDOMPurify(
  domWindow as unknown as Parameters<typeof createDOMPurify>[0]
);

const ALLOWED_HTML_TAGS = [
  'p',
  'b',
  'strong',
  'i',
  'em',
  'u',
  'br',
  'ul',
  'ol',
  'li',
  'a',
  'span',
  'h3',
  'h4',
  'blockquote',
];

const ALLOWED_HTML_ATTRS = ['href', 'target', 'rel', 'class'];

const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:', 'asset:']);

export function sanitizePlainText(input: unknown, maxLen = 2000): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeUrl(raw: unknown, allowAssetScheme = true): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Allow safe relative URLs (not protocol-relative //)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.slice(0, 1024);
  }

  try {
    const parsed = new URL(trimmed);
    if (!SAFE_URL_PROTOCOLS.has(parsed.protocol)) {
      return '';
    }
    if (parsed.protocol === 'asset:' && !allowAssetScheme) {
      return '';
    }
    return trimmed.slice(0, 1024);
  } catch {
    return '';
  }
}

export function sanitizeHtmlAllowlist(html: string): string {
  if (!html || typeof html !== 'string') return '';
  const cleaned = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ALLOWED_HTML_TAGS,
    ALLOWED_ATTR: ALLOWED_HTML_ATTRS,
    FORBID_TAGS: [
      'script',
      'style',
      'iframe',
      'object',
      'embed',
      'svg',
      'math',
      'form',
      'input',
      'textarea',
      'button',
    ],
    FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick', 'onmouseover'],
    ALLOW_DATA_ATTR: false,
  });

  // Post-parse href safety enforcement via JSDOM (no regex HTML checks)
  const fragmentDom = new JSDOM(`<body>${cleaned}</body>`);
  const anchors = fragmentDom.window.document.querySelectorAll('a');
  anchors.forEach((anchor) => {
    const href = anchor.getAttribute('href');
    if (href) {
      const safe = sanitizeUrl(href, false);
      if (!safe) {
        anchor.removeAttribute('href');
      } else {
        anchor.setAttribute('href', safe);
        anchor.setAttribute('rel', 'noopener noreferrer');
        if (anchor.getAttribute('target') === '_blank') {
          anchor.setAttribute('target', '_blank');
        } else {
          anchor.removeAttribute('target');
        }
      }
    }
  });

  return fragmentDom.window.document.body.innerHTML;
}

export function sanitizeHeadMeta(rawMeta: string): string {
  if (!rawMeta || typeof rawMeta !== 'string') return '';
  const dom = new JSDOM(`<head>${rawMeta}</head>`);
  const metas = Array.from(dom.window.document.head.querySelectorAll('meta'));
  const safeMetas: string[] = [];
  const allowedMetaNames = new Set([
    'description',
    'keywords',
    'author',
    'robots',
    'og:title',
    'og:description',
    'og:type',
    'twitter:card',
    'twitter:title',
    'twitter:description',
  ]);

  for (const meta of metas.slice(0, 20)) {
    const key = (
      meta.getAttribute('name') ||
      meta.getAttribute('property') ||
      ''
    )
      .trim()
      .toLowerCase();
    const content = sanitizePlainText(meta.getAttribute('content') || '', 400);
    if (key && allowedMetaNames.has(key) && content) {
      const cleanEl = dom.window.document.createElement('meta');
      if (meta.hasAttribute('property')) {
        cleanEl.setAttribute('property', key);
      } else {
        cleanEl.setAttribute('name', key);
      }
      cleanEl.setAttribute('content', content);
      safeMetas.push(cleanEl.outerHTML);
    }
  }
  return safeMetas.join('\n');
}

export function sanitizeSvgBuffer(svgBuffer: Buffer): Buffer {
  const rawSvg = svgBuffer.toString('utf8');
  if (!rawSvg.toLowerCase().includes('<svg')) {
    throw new Error('Etibarsız SVG faylı: <svg> kök elementi tapılmadı');
  }

  const sanitized = DOMPurify.sanitize(rawSvg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: [
      'script',
      'foreignObject',
      'iframe',
      'object',
      'embed',
      'audio',
      'video',
      'animate',
      'set',
      'use',
    ],
    FORBID_ATTR: [
      'onload',
      'onerror',
      'onclick',
      'onmouseover',
      'onfocus',
      'onblur',
      'xlink:href',
      'href',
    ],
    ALLOW_DATA_ATTR: false,
  });

  // Strict DOM traversal to remove external references & event handlers
  const svgDom = new JSDOM(sanitized, { contentType: 'image/svg+xml' });
  const root = svgDom.window.document.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg') {
    throw new Error('SVG sanitizasiyası uğursuz oldu');
  }

  const allNodes = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const node of allNodes) {
    const tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'foreignobject') {
      node.remove();
      continue;
    }
    for (const attr of Array.from(node.attributes)) {
      const attrName = attr.name.toLowerCase();
      const attrVal = attr.value.trim().toLowerCase();
      if (
        attrName.startsWith('on') ||
        attrName === 'href' ||
        attrName === 'xlink:href' ||
        attrVal.includes('javascript:') ||
        attrVal.includes('vbscript:') ||
        attrVal.includes('data:text/html') ||
        attrVal.includes('http://') ||
        attrVal.includes('https://')
      ) {
        node.removeAttribute(attr.name);
      }
    }
  }

  const serializer = new svgDom.window.XMLSerializer();
  return Buffer.from(serializer.serializeToString(root), 'utf8');
}

export function sanitizeCssVarValue(val: unknown): string {
  const str = sanitizePlainText(val, 120);
  if (!str) return '';
  const lower = str.toLowerCase();
  if (
    lower.includes('url(') ||
    lower.includes('expression(') ||
    lower.includes('javascript:') ||
    /[{};<>]/.test(str)
  ) {
    return '';
  }
  return str;
}

export function sanitizeBlockCustomCode(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

export function sanitizeBlock(block: NormalizedPageBlock): NormalizedPageBlock {
  return {
    ...block,
    externalId: sanitizePlainText(block.externalId, 120),
    originalType: block.originalType
      ? sanitizePlainText(block.originalType, 120)
      : undefined,
    props: {
      heading: sanitizePlainText(block.props.heading, 300),
      subheading: sanitizePlainText(block.props.subheading, 2000),
      ctaLabel: block.props.ctaLabel
        ? sanitizePlainText(block.props.ctaLabel, 120)
        : undefined,
      accentColor: block.props.accentColor
        ? sanitizeCssVarValue(block.props.accentColor)
        : undefined,
      imageUrl: block.props.imageUrl
        ? sanitizeUrl(block.props.imageUrl, true) || undefined
        : undefined,
      htmlSnippet: block.props.htmlSnippet
        ? sanitizeHtmlAllowlist(block.props.htmlSnippet)
        : undefined,
      customHtml: sanitizeBlockCustomCode(block.props.customHtml, 50000),
      customCss: sanitizeBlockCustomCode(block.props.customCss, 30000),
      customJs: sanitizeBlockCustomCode(block.props.customJs, 30000),
      codeEnabled:
        typeof block.props.codeEnabled === 'boolean'
          ? block.props.codeEnabled
          : undefined,
      items: block.props.items?.map((item) => ({
        title: sanitizePlainText(item.title, 240),
        detail: sanitizePlainText(item.detail, 1200),
        meta: item.meta ? sanitizePlainText(item.meta, 120) : undefined,
        imageUrl: item.imageUrl
          ? sanitizeUrl(item.imageUrl, true) || undefined
          : undefined,
      })),
    },
  };
}

function sanitizeSettings(settings: SettingsPayload): SettingsPayload {
  return {
    business: {
      name: sanitizePlainText(settings.business.name, 200),
      description: sanitizePlainText(settings.business.description, 1500),
      city: sanitizePlainText(settings.business.city, 100),
      phone: sanitizePlainText(settings.business.phone, 60),
      email: sanitizePlainText(settings.business.email, 160),
      address: sanitizePlainText(settings.business.address, 300),
      categoryId: sanitizePlainText(settings.business.categoryId, 120),
      subCategoryId: sanitizePlainText(settings.business.subCategoryId, 120),
    },
    seo: {
      title: sanitizePlainText(settings.seo.title, 200),
      description: sanitizePlainText(settings.seo.description, 500),
      keywords: settings.seo.keywords.map((k) => sanitizePlainText(k, 80)).filter(Boolean),
      ogImageUrl: settings.seo.ogImageUrl
        ? sanitizeUrl(settings.seo.ogImageUrl, true) || undefined
        : undefined,
      headMeta: settings.seo.headMeta
        ? sanitizeHeadMeta(settings.seo.headMeta)
        : undefined,
    },
    workingHours: {
      timezone: sanitizePlainText(settings.workingHours.timezone, 60) || 'Asia/Baku',
      holidays: settings.workingHours.holidays
        .map((h) => sanitizePlainText(h, 100))
        .filter(Boolean),
      schedule: settings.workingHours.schedule.map((slot) => ({
        day: sanitizePlainText(slot.day, 40),
        open: sanitizePlainText(slot.open, 16),
        close: sanitizePlainText(slot.close, 16),
        closed: Boolean(slot.closed),
      })),
    },
  };
}

export function sanitizePackageDeep(
  data: NormalizedPackageData
): NormalizedPackageData {
  const out: NormalizedPackageData = {};

  if (data.theme) {
    const cleanVars: Record<string, string> = {};
    for (const [key, val] of Object.entries(data.theme.customCssVars || {})) {
      if (/^--[a-z0-9-]+$/.test(key)) {
        const cleanVal = sanitizeCssVarValue(val);
        if (cleanVal) cleanVars[key] = cleanVal;
      }
    }
    out.theme = {
      ...data.theme,
      presetId: sanitizePlainText(data.theme.presetId, 80) || 'modern',
      name: sanitizePlainText(data.theme.name, 120) || 'Theme',
      typography: {
        ...data.theme.typography,
        fontFamily: sanitizePlainText(data.theme.typography.fontFamily, 120),
        headingFont: sanitizePlainText(data.theme.typography.headingFont, 120),
      },
      customCssVars: cleanVars,
    };
  }

  if (data.pages) {
    out.pages = {
      blocks: data.pages.blocks.map(sanitizeBlock),
    };
  }

  if (data.splash) {
    out.splash = {
      ...data.splash,
      headline: sanitizePlainText(data.splash.headline, 240),
      subheadline: sanitizePlainText(data.splash.subheadline, 500),
      logoUrl: data.splash.logoUrl
        ? sanitizeUrl(data.splash.logoUrl, true) || undefined
        : undefined,
    };
  }

  if (data.menu) {
    out.menu = {
      categories: data.menu.categories.map((cat) => ({
        ...cat,
        externalId: sanitizePlainText(cat.externalId, 120),
        slug: sanitizePlainText(cat.slug, 140),
        name: sanitizePlainText(cat.name, 160),
        description: sanitizePlainText(cat.description, 800),
        imageUrl: cat.imageUrl
          ? sanitizeUrl(cat.imageUrl, true) || undefined
          : undefined,
      })),
      items: data.menu.items.map((item) => ({
        ...item,
        externalId: sanitizePlainText(item.externalId, 120),
        categoryExternalId: sanitizePlainText(item.categoryExternalId, 120),
        slug: sanitizePlainText(item.slug, 140),
        name: sanitizePlainText(item.name, 200),
        description: sanitizePlainText(item.description, 1500),
        currency: sanitizePlainText(item.currency, 12) || 'AZN',
        imageUrl: item.imageUrl
          ? sanitizeUrl(item.imageUrl, true) || undefined
          : undefined,
        tags: item.tags.map((t) => sanitizePlainText(t, 60)).filter(Boolean),
      })),
    };
  }

  if (data.settings) {
    out.settings = sanitizeSettings(data.settings);
  }

  if (data.integrations) {
    out.integrations = {
      whatsapp: {
        enabled: Boolean(data.integrations.whatsapp.enabled),
        phone: sanitizePlainText(data.integrations.whatsapp.phone, 60),
        defaultMessage: sanitizePlainText(
          data.integrations.whatsapp.defaultMessage,
          600
        ),
        branchRouting: data.integrations.whatsapp.branchRouting.map((r) => ({
          branch: sanitizePlainText(r.branch, 120),
          phone: sanitizePlainText(r.phone, 60),
        })),
      },
      social: {
        instagram: sanitizeUrl(data.integrations.social.instagram, false) || undefined,
        facebook: sanitizeUrl(data.integrations.social.facebook, false) || undefined,
        tiktok: sanitizeUrl(data.integrations.social.tiktok, false) || undefined,
        linkedin: sanitizeUrl(data.integrations.social.linkedin, false) || undefined,
        youtube: sanitizeUrl(data.integrations.social.youtube, false) || undefined,
        telegram: sanitizeUrl(data.integrations.social.telegram, false) || undefined,
      },
      links: data.integrations.links
        .map((lnk) => ({
          externalId: sanitizePlainText(lnk.externalId, 120),
          label: sanitizePlainText(lnk.label, 160),
          url: sanitizeUrl(lnk.url, false),
          group: sanitizePlainText(lnk.group, 80) || 'general',
        }))
        .filter((lnk) => Boolean(lnk.url)),
    };
  }

  return out;
}
