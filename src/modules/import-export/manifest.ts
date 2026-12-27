import { lazy } from 'react';
import { Download } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const ImportExportPage = lazy(() => import('./pages/ImportExportPage'));

const importExportManifest: ModuleManifest = {
  id: 'import-export',
  group: 'site',
  labelKey: 'modules.import-export.title',
  descriptionKey: 'modules.import-export.desc',
  icon: Download,
  route: '/site/import-export',
  permissions: ['site:view'],
  order: 7,
  component: ImportExportPage,
};

export default importExportManifest;
