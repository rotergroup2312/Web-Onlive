import { lazy } from 'react';
import { ShoppingBag } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const OrdersPage = lazy(() => import('./pages/OrdersPage'));

const manifest: ModuleManifest = {
  id: 'orders',
  group: 'sales',
  labelKey: 'modules.orders.title',
  descriptionKey: 'modules.orders.desc',
  icon: ShoppingBag,
  route: '/sales/orders',
  component: OrdersPage,
  permissions: ['sales:view'],
  order: 4,
  mobilePrimary: true,
};

export default manifest;
