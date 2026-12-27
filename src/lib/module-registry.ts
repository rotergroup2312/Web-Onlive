import {
  filterAccessibleModules,
  findModuleByPath,
  groupModulesByCategory,
  isModuleAvailableForCategory,
  searchModules,
  sortModules,
  type GroupedModules,
  type TenantCategoryContext,
} from './module-registry/helpers';
import {
  coreModuleManifests,
  getModuleById,
  moduleRegistry as discoveredRegistry,
} from './module-registry/registry';
import {
  MODULE_GROUPS,
  type LazyModuleComponent,
  type ModuleBreadcrumbItem,
  type ModuleGroupId,
  type ModuleGroupMeta,
  type ModuleManifest,
  type ModuleMetadata,
  type ModulePermissionConfig,
  type ModuleRegistry,
  type ModuleRouteConfig,
  type Permission,
  type PermissionAction,
  type PlanTier,
  type Registry,
  type RegistryAccessContext,
  type Role,
  type SubModuleManifest,
} from './module-registry/types';

export {
  MODULE_GROUPS,
  filterAccessibleModules,
  findModuleByPath,
  getModuleById,
  groupModulesByCategory,
  isModuleAvailableForCategory,
  searchModules,
  sortModules,
};

export type {
  GroupedModules,
  TenantCategoryContext,
  LazyModuleComponent,
  ModuleBreadcrumbItem,
  ModuleGroupId,
  ModuleGroupMeta,
  ModuleManifest,
  ModuleMetadata,
  ModulePermissionConfig,
  ModuleRegistry,
  ModuleRouteConfig,
  Permission,
  PermissionAction,
  PlanTier,
  Registry,
  RegistryAccessContext,
  Role,
  SubModuleManifest,
};

/**
 * Core platform modules explicitly registered:
 * Dashboard, Customers, Orders, and CRM Pipeline.
 */
export const CORE_MODULE_REGISTRY: ModuleManifest[] = [...coreModuleManifests];

/**
 * Central module registry array combining the core modules (Dashboard, Customers,
 * Orders, CRM Pipeline) with all auto-discovered and catalog modules.
 */
export const MODULE_REGISTRY: ModuleManifest[] = discoveredRegistry;

/** Alias matching existing app imports. */
export const moduleRegistry: ModuleManifest[] = MODULE_REGISTRY;

/**
 * Creates a Registry implementation backed by a sorted, deduplicated manifest map.
 */
export function createModuleRegistry(initialModules: readonly ModuleManifest[]): Registry {
  const byId = new Map<string, ModuleManifest>();
  for (const mod of initialModules) {
    byId.set(mod.id, mod);
  }

  const getAll = (): ModuleManifest[] => sortModules(Array.from(byId.values()));

  return {
    get modules(): readonly ModuleManifest[] {
      return getAll();
    },

    getAll,

    getById(id: string): ModuleManifest | undefined {
      return byId.get(id);
    },

    getByRoute(pathname: string): ModuleManifest | undefined {
      return findModuleByPath(getAll(), pathname);
    },

    getByGroup(group: ModuleGroupId): ModuleManifest[] {
      return getAll().filter((mod) => mod.group === group);
    },

    getAccessible(context: RegistryAccessContext): ModuleManifest[] {
      const tenantCategory =
        context.categoryId !== undefined || context.subCategoryId !== undefined
          ? { categoryId: context.categoryId, subCategoryId: context.subCategoryId }
          : undefined;
      return filterAccessibleModules(
        getAll(),
        context.role,
        context.customPermissions ?? [],
        context.enabledFlags ?? {},
        tenantCategory
      );
    },

    getRouteConfigs(): ModuleRouteConfig[] {
      return getAll().map((mod) => ({
        id: mod.id,
        route: mod.route,
        component: mod.component,
        permissions: mod.permissions,
        planRequired: mod.planRequired,
        featureFlag: mod.featureFlag,
        allowedCategories: mod.allowedCategories,
        allowedSubCategories: mod.allowedSubCategories,
        subRoutes: mod.subModules,
      }));
    },

    getBreadcrumbs(pathname: string): ModuleBreadcrumbItem[] {
      const mod = findModuleByPath(getAll(), pathname);
      if (!mod) return [];
      const groupMeta = MODULE_GROUPS.find((g) => g.id === mod.group);
      const crumbs: ModuleBreadcrumbItem[] = [];
      if (groupMeta) {
        crumbs.push({ labelKey: groupMeta.labelKey });
      }
      crumbs.push({ labelKey: mod.labelKey, route: mod.route });
      return crumbs;
    },

    hasModule(id: string): boolean {
      return byId.has(id);
    },

    register(manifest: ModuleManifest): void {
      byId.set(manifest.id, manifest);
    },
  };
}

/** Singleton central Registry instance for the Web Onlive platform. */
export const registry: Registry = createModuleRegistry(MODULE_REGISTRY);

export default registry;
