import { lazy } from 'react';
import { Building2 } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const OrganizationsPage = lazy(() => import('./pages/OrganizationsPage'));

const manifest: ModuleManifest = {
  id: 'organizations',
  group: 'erp',
  labelKey: 'modules.organizations.title',
  descriptionKey: 'modules.organizations.desc',
  icon: Building2,
  route: '/erp/organizations',
  component: OrganizationsPage,
  permissions: ['erp:view'],
  order: 1,
};

export default manifest;
