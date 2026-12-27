import { lazy } from 'react';
import { QrCode } from 'lucide-react';
import type { ModuleManifest } from '../../lib/module-registry/types';

const QrCodesPage = lazy(() => import('./pages/QrCodesPage'));

const manifest: ModuleManifest = {
  id: 'qr-codes',
  group: 'erp',
  labelKey: 'modules.qr-codes.title',
  descriptionKey: 'modules.qr-codes.desc',
  icon: QrCode,
  route: '/erp/qr-codes',
  component: QrCodesPage,
  permissions: ['erp:view'],
  order: 13,
};

export default manifest;
