import { lazy } from 'react';
import { Kanban } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const CrmPipelinePage = lazy(() => import('./pages/CrmPipelinePage'));

const manifest: ModuleManifest = {
  id: 'crm-pipeline',
  group: 'crm',
  labelKey: 'modules.crm-pipeline.title',
  descriptionKey: 'modules.crm-pipeline.desc',
  icon: Kanban,
  route: '/crm/pipeline',
  component: CrmPipelinePage,
  permissions: ['crm:view'],
  planRequired: 'growth',
  order: 1,
};

export default manifest;
