import { lazy } from 'react';
import { CreditCard } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const BillingPage = lazy(() => import('./pages/BillingPage'));

const manifest: ModuleManifest = {
  id: 'billing',
  group: 'general',
  labelKey: 'modules.billing.title',
  descriptionKey: 'modules.billing.desc',
  icon: CreditCard,
  route: '/billing',
  component: BillingPage,
  permissions: ['billing:view'],
  order: 3,
};

export default manifest;
