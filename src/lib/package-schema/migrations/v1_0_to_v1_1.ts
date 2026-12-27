/**
 * Pure migration: formatVersion 1.0 -> 1.1
 * - Upgrades flat theme properties (accentColor, fontFamily, radius) into structured design tokens
 * - Normalizes legacy page block properties (title -> heading, subtitle -> subheading, id -> externalId)
 */
export function migrateV1_0ToV1_1(raw: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...raw };
  const manifest = (raw.manifest && typeof raw.manifest === 'object'
    ? { ...(raw.manifest as Record<string, unknown>) }
    : {}) as Record<string, unknown>;

  manifest.formatVersion = '1.1';
  next.manifest = manifest;

  if (raw.theme && typeof raw.theme === 'object') {
    const t = raw.theme as Record<string, unknown>;
    if (!t.colors) {
      const primary =
        typeof t.accentColor === 'string'
          ? t.accentColor
          : typeof t.primaryColor === 'string'
            ? t.primaryColor
            : '#FF4E00';
      next.theme = {
        presetId: typeof t.presetId === 'string' ? t.presetId : typeof t.id === 'string' ? t.id : 'modern',
        name: typeof t.name === 'string' ? t.name : 'Imported Theme',
        mode: t.mode === 'light' || t.mode === 'dark' ? t.mode : 'system',
        colors: {
          primary,
          primaryHover: primary,
          surface: typeof t.surfaceColor === 'string' ? t.surfaceColor : 'rgba(255,255,255,0.72)',
          background: typeof t.backgroundColor === 'string' ? t.backgroundColor : '#161311',
          text: typeof t.textColor === 'string' ? t.textColor : '#F5F2EE',
          textMuted: '#A8A29E',
          border: 'rgba(255,255,255,0.14)',
          accent: primary,
        },
        typography: {
          fontFamily: typeof t.fontFamily === 'string' ? t.fontFamily : 'Comfortaa',
          headingFont: typeof t.fontFamily === 'string' ? t.fontFamily : 'Comfortaa',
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
          lg: typeof t.radius === 'string' ? t.radius : '24px',
          pill: '9999px',
        },
        shadow: {
          card: '0 12px 36px rgba(0,0,0,0.18)',
          elevated: '0 24px 60px rgba(0,0,0,0.28)',
          glow: '0 8px 24px rgba(255,78,0,0.34)',
        },
        customCssVars: {},
      };
    }
  }

  if (raw.pages && typeof raw.pages === 'object') {
    const pagesObj = raw.pages as Record<string, unknown>;
    const rawBlocks = Array.isArray(pagesObj.blocks) ? pagesObj.blocks : [];
    next.pages = {
      blocks: rawBlocks.map((b, idx) => {
        if (!b || typeof b !== 'object') return b;
        const blk = b as Record<string, unknown>;
        const rawProps = (blk.props && typeof blk.props === 'object'
          ? { ...(blk.props as Record<string, unknown>) }
          : {}) as Record<string, unknown>;
        if (!rawProps.heading && typeof rawProps.title === 'string') {
          rawProps.heading = rawProps.title;
        }
        if (!rawProps.subheading && typeof rawProps.subtitle === 'string') {
          rawProps.subheading = rawProps.subtitle;
        }
        return {
          externalId:
            typeof blk.externalId === 'string'
              ? blk.externalId
              : typeof blk.id === 'string'
                ? blk.id
                : `blk-${idx + 1}`,
          type: blk.type ?? 'fallback',
          order: typeof blk.order === 'number' ? blk.order : idx,
          visible: typeof blk.visible === 'boolean' ? blk.visible : true,
          props: rawProps,
        };
      }),
    };
  }

  return next;
}
