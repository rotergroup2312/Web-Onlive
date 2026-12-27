import { lazy } from 'react';
import { Users } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const CustomersPage = lazy(() => import('./pages/CustomersPage'));

const manifest: ModuleManifest = {
  id: 'customers',
  group: 'erp',
  labelKey: 'modules.customers.title',
  descriptionKey: 'modules.customers.desc',
  icon: Users,
  route: '/erp/customers',
  component: CustomersPage,
  permissions: ['erp:view'],
  order: 2,
  mobilePrimary: true,
};

export default manifest;
