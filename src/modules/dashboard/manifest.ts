import { lazy } from 'react';
import { LayoutDashboard } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));

const manifest: ModuleManifest = {
  id: 'dashboard',
  group: 'general',
  labelKey: 'modules.dashboard.title',
  descriptionKey: 'modules.dashboard.desc',
  icon: LayoutDashboard,
  route: '/',
  component: DashboardPage,
  permissions: ['dashboard:view'],
  order: 1,
  mobilePrimary: true,
};

export default manifest;
