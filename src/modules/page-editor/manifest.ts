import { lazy } from 'react';
import { Layers } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const PageEditorPage = lazy(() => import('./pages/PageEditorPage'));

const manifest: ModuleManifest = {
  id: 'page-editor',
  group: 'site',
  labelKey: 'modules.page-editor.title',
  descriptionKey: 'modules.page-editor.desc',
  icon: Layers,
  route: '/site/page-editor',
  component: PageEditorPage,
  permissions: ['site:view'],
  order: 3,
  mobilePrimary: true,
};

export default manifest;
