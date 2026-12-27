export type BlockType =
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

export interface PageBlock {
  id: string;
  type: BlockType;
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
    items?: { title: string; detail: string; meta?: string; imageUrl?: string }[];
  };
}

export interface BlockDefinition {
  type: BlockType;
  label: string;
  description: string;
  defaultProps: PageBlock['props'];
}
