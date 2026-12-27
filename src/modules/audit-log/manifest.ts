import { lazy } from 'react';
import { ScrollText } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const AuditLogPage = lazy(() => import('./pages/AuditLogPage'));

const manifest: ModuleManifest = {
  id: 'audit-log',
  group: 'superadmin',
  labelKey: 'modules.audit-log.title',
  descriptionKey: 'modules.audit-log.desc',
  icon: ScrollText,
  route: '/superadmin/audit-log',
  component: AuditLogPage,
  permissions: ['superadmin:view'],
  order: 3,
};

export default manifest;
