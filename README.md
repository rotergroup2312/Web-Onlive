# Web Onlive — Modular Multi-Tenant Business OS

**Web Onlive** — bizneslərə öz veb saytlarını qurmağa və ERP, CRM, SMM, satış proseslərini tək paneldən idarə etməyə imkan verən modulyar SaaS platformasıdır.

## Yeni Modul Necə Əlavə Edilir? (1 Qovluq + 1 Manifest)

Single Module Registry (`src/lib/module-registry/registry.ts`) Vite `import.meta.glob` vasitəsilə `src/modules/*/manifest.ts` fayllarını avtomatik aşkar edir. Yeni modul əlavə etmək üçün heç bir router, sidebar və ya Command Palette faylına toxunmaq lazım deyil:

1. `src/modules/<modul-adi>/` qovluğunu yaradın:
   ```
   src/modules/invoices/
     manifest.ts
     pages/InvoicesPage.tsx
     locales/az.json
     services/invoicesService.ts
     types.ts
   ```
2. `manifest.ts` faylında `ModuleManifest` obyektini default export edin:
   ```ts
   import { lazy } from 'react';
   import { FileText } from 'lucide-react';
   import type { ModuleManifest } from '../../../lib/module-registry/types';

   const InvoicesPage = lazy(() => import('./pages/InvoicesPage'));

   const manifest: ModuleManifest = {
     id: 'invoices',
     group: 'erp',
     labelKey: 'modules.invoices.title',
     icon: FileText,
     route: '/erp/invoices',
     component: InvoicesPage,
     permissions: ['erp:view'],
     planRequired: 'growth',
     order: 15,
   };

   export default manifest;
   ```
3. Modulun tərcümələrini `src/modules/invoices/locales/az.json` faylına əlavə edin (`src/lib/i18n/index.ts` avtomatik birləşdirir).

Hazırdır — yan menyu (Sidebar), marşrutlar (React Router), breadcrumb-lar, `Ctrl+K` Command Palette, RBAC icazə yoxlamaları və tarif kilidləri avtomatik yaranacaq.

## Mock ↔ Real API Keçidi

`src/lib/api/config.ts` faylında `VITE_API_MODE=rest` və `VITE_API_BASE_URL` dəyişənlərini təyin etməklə bütün modul servisləri avtomatik real REST backend-ə qoşulur.
