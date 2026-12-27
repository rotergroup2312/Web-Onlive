import { lazy } from 'react';
import { Globe } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const MyWebsitePage = lazy(() => import('./pages/MyWebsitePage'));

const manifest: ModuleManifest = {
  id: 'my-website',
  group: 'site',
  labelKey: 'modules.my-website.title',
  descriptionKey: 'modules.my-website.desc',
  icon: Globe,
  route: '/site/my-website',
  component: MyWebsitePage,
  permissions: ['site:view'],
  order: 1,
};

export default manifest;
