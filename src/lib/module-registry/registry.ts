import dashboardManifest from '../../modules/dashboard/manifest';
import customersManifest from '../../modules/customers/manifest';
import ordersManifest from '../../modules/orders/manifest';
import crmPipelineManifest from '../../modules/crm-pipeline/manifest';
import { sortModules } from './helpers';
import { phase2Manifests } from './phase2Manifests';
import type { ModuleManifest } from './types';

/**
 * Core modules always explicitly registered in the central registry.
 */
export const coreModuleManifests: ModuleManifest[] = sortModules([
  dashboardManifest,
  customersManifest,
  ordersManifest,
  crmPipelineManifest,
]);

/**
 * Single Module Registry — auto-discovers every `src/modules/<module-name>/manifest.ts`
 * in Vite builds and merges with explicitly imported core modules and Phase 2 catalog manifests.
 *
 * Adding a new module requires ONLY creating one folder + one `manifest.ts` file:
 *   src/modules/<new-module>/manifest.ts
 * Sidebar, routes, breadcrumbs, Command Palette (Ctrl+K), and RBAC checks update automatically.
 */
let manifestModules: Record<string, { default: ModuleManifest }> = {};
try {
  manifestModules = import.meta.glob<{ default: ModuleManifest }>(
    '../../modules/*/manifest.ts',
    { eager: true }
  );
} catch {
  manifestModules = {};
}

const discoveredManifests: ModuleManifest[] = Object.values(manifestModules)
  .map((mod) => mod.default)
  .filter((manifest): manifest is ModuleManifest => Boolean(manifest && manifest.id));

// Dedicated folder manifests override any Phase 2 template with the same id
const manifestById = new Map<string, ModuleManifest>();
for (const mod of phase2Manifests) {
  manifestById.set(mod.id, mod);
}
for (const mod of coreModuleManifests) {
  manifestById.set(mod.id, mod);
}
for (const mod of discoveredManifests) {
  manifestById.set(mod.id, mod);
}

export const moduleRegistry: ModuleManifest[] = sortModules(Array.from(manifestById.values()));

export function getModuleById(id: string): ModuleManifest | undefined {
  return moduleRegistry.find((m) => m.id === id);
}

