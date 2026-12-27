import { lazy } from 'react';
import { Palette } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const ThemeLibraryPage = lazy(() => import('./pages/ThemeLibraryPage'));

const manifest: ModuleManifest = {
  id: 'theme-library',
  group: 'site',
  labelKey: 'modules.theme-library.title',
  descriptionKey: 'modules.theme-library.desc',
  icon: Palette,
  route: '/site/themes',
  component: ThemeLibraryPage,
  permissions: ['site:view'],
  order: 2,
};

export default manifest;
