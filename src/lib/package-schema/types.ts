export type PackageSection =
  | 'theme'
  | 'pages'
  | 'splash'
  | 'menu'
  | 'settings'
  | 'integrations';

export const ALL_PACKAGE_SECTIONS: readonly PackageSection[] = [
  'theme',
  'pages',
  'splash',
  'menu',
  'settings',
  'integrations',
] as const;

export const THEME_ONLY_SECTIONS: readonly PackageSection[] = ['theme', 'splash'] as const;

export type PackageScope = 'theme-only' | 'full';
export type ConflictStrategy = 'skip' | 'overwrite' | 'merge' | 'rename';
export type ThemeStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type ThemeSource = 'MANUAL' | 'IMPORT' | 'MARKETPLACE';
export type SignatureStatus =
  | 'VALID'
  | 'UNSIGNED'
  | 'INVALID'
  | 'UNTRUSTED_KEY';

export interface ThemeDesignTokens {
  presetId: string;
  name: string;
  mode: 'light' | 'dark' | 'system';
  colors: {
    primary: string;
    primaryHover: string;
    surface: string;
    background: string;
    text: string;
    textMuted: string;
    border: string;
    accent: string;
  };
  typography: {
    fontFamily: string;
    headingFont: string;
    baseSizePx: number;
    scaleRatio: number;
  };
  spacing: {
    unitPx: number;
    sectionGapPx: number;
    cardPaddingPx: number;
  };
  radius: {
    sm: string;
    md: string;
    lg: string;
    pill: string;
  };
  shadow: {
    card: string;
    elevated: string;
    glow: string;
  };
  customCssVars: Record<string, string>;
}

export interface PackageWarning {
  code:
    | 'UNKNOWN_FIELD_STRIPPED'
    | 'UNKNOWN_BLOCK_FALLBACK'
    | 'UNSIGNED_PACKAGE'
    | 'MIGRATION_APPLIED'
    | 'ASSET_FALLBACK'
    | 'SIGNATURE_SKIPPED';
  section: string;
  path?: string;
  message: string;
}

export interface PackageAssetEntry {
  assetId: string;
  path: string;
  mimeType: string;
  sha256: string;
  sizeBytes: number;
  originalUrl?: string;
}

export interface PackageSignature {
  algorithm: 'ed25519';
  keyId: string;
  value: string;
}

export interface PackageManifest {
  formatVersion: string;
  minPlatformVersion: string;
  createdAt: string;
  sourceTenantHash: string;
  packageScope: PackageScope;
  sourceKind?: 'backup' | 'marketplace';
  sections: PackageSection[];
  checksums: Record<string, string>;
  assets: PackageAssetEntry[];
  signature?: PackageSignature;
}

export interface NormalizedPageBlock {
  externalId: string;
  type:
    | 'hero'
    | 'about'
    | 'menu'
    | 'services'
    | 'gallery'
    | 'stats'
    | 'testimonials'
    | 'faq'
    | 'reservation'
    | 'contact'
    | 'social'
    | 'footer'
    | 'fallback';
  originalType?: string;
  order: number;
  visible: boolean;
  props: {
    heading: string;
    subheading: string;
    ctaLabel?: string;
    accentColor?: string;
    imageUrl?: string;
    htmlSnippet?: string;
    customHtml?: string;
    customCss?: string;
    customJs?: string;
    codeEnabled?: boolean;
    items?: Array<{
      title: string;
      detail: string;
      meta?: string;
      imageUrl?: string;
    }>;
  };
}

export interface SplashConfigPayload {
  enabled: boolean;
  durationMs: number;
  logoUrl?: string;
  backgroundColor: string;
  accentColor: string;
  headline: string;
  subheadline: string;
  animation: 'fade' | 'scale' | 'slide' | 'none';
}

export interface MenuCategoryPayload {
  externalId: string;
  slug: string;
  name: string;
  description: string;
  order: number;
  visible: boolean;
  imageUrl?: string;
}

export interface MenuItemPayload {
  externalId: string;
  categoryExternalId: string;
  slug: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  available: boolean;
  order: number;
  imageUrl?: string;
  tags: string[];
}

export interface SettingsPayload {
  business: {
    name: string;
    description: string;
    city: string;
    phone: string;
    email: string;
    address: string;
    categoryId: string;
    subCategoryId: string;
  };
  seo: {
    title: string;
    description: string;
    keywords: string[];
    ogImageUrl?: string;
    headMeta?: string;
  };
  workingHours: {
    timezone: string;
    holidays: string[];
    schedule: Array<{
      day: string;
      open: string;
      close: string;
      closed: boolean;
    }>;
  };
}

export interface IntegrationsPayload {
  whatsapp: {
    enabled: boolean;
    phone: string;
    defaultMessage: string;
    branchRouting: Array<{ branch: string; phone: string }>;
  };
  social: {
    instagram?: string;
    facebook?: string;
    tiktok?: string;
    linkedin?: string;
    youtube?: string;
    telegram?: string;
  };
  links: Array<{
    externalId: string;
    label: string;
    url: string;
    group: string;
  }>;
}

export interface NormalizedPackageData {
  theme?: ThemeDesignTokens;
  pages?: {
    blocks: NormalizedPageBlock[];
  };
  splash?: SplashConfigPayload;
  menu?: {
    categories: MenuCategoryPayload[];
    items: MenuItemPayload[];
  };
  settings?: SettingsPayload;
  integrations?: IntegrationsPayload;
}

export interface SectionDiffCount {
  section: PackageSection;
  added: number;
  updated: number;
  deleted: number;
  unchanged: number;
  conflicts: Array<{
    externalId: string;
    slug?: string;
    existingName: string;
    incomingName: string;
  }>;
}

export interface ImportSectionResult {
  section: PackageSection;
  status: 'success' | 'skipped' | 'warning' | 'error';
  created: number;
  updated: number;
  skipped: number;
  deleted: number;
  warnings: string[];
}
