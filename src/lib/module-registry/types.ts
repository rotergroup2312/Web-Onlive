import type { ComponentType, LazyExoticComponent } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Permission, PermissionAction, PlanTier, Role } from '../rbac/types';

export type { Permission, PermissionAction, PlanTier, Role };

/** Top-level sidebar navigation groups in the Web Onlive platform. */
export type ModuleGroupId =
  | 'general'
  | 'site'
  | 'erp'
  | 'crm'
  | 'smm'
  | 'sales'
  | 'superadmin';

/** Lazy-loaded React page component registered by a module. */
export type LazyModuleComponent = LazyExoticComponent<
  ComponentType<Record<string, never>>
>;

/** Shared permission policy metadata for a module or sub-module. */
export interface ModulePermissionConfig {
  /** Required permissions (any match grants access unless requireAll is true). */
  permissions: Permission[];
  /** Optional minimum subscription plan required to activate this module. */
  planRequired?: PlanTier;
  /** Optional feature flag key that can toggle module availability. */
  featureFlag?: string;
  /** Optional business category IDs where this module is visible. */
  allowedCategories?: string[];
  /** Optional business subcategory IDs where this module is visible. */
  allowedSubCategories?: string[];
}

/** Shared routing metadata for a module or sub-module. */
export interface ModuleRouteConfig {
  id: string;
  route: string;
  component: LazyModuleComponent;
  permissions: Permission[];
  planRequired?: PlanTier;
  featureFlag?: string;
  allowedCategories?: string[];
  allowedSubCategories?: string[];
  subRoutes?: SubModuleManifest[];
}

/** Breadcrumb segment generated automatically from the module registry. */
export interface ModuleBreadcrumbItem {
  labelKey: string;
  route?: string;
}

/** Child route / sub-section belonging to a registered module. */
export interface SubModuleManifest {
  id: string;
  labelKey: string;
  route: string;
  permissions?: Permission[];
}

/** Descriptive metadata common to every platform module. */
export interface ModuleMetadata {
  id: string;
  group: ModuleGroupId;
  labelKey: string;
  descriptionKey?: string;
  icon: LucideIcon;
  order: number;
  /** Optional mobile bottom navigation bar priority. */
  mobilePrimary?: boolean;
}

/** Complete module manifest combining metadata, routing, and permission rules. */
export interface ModuleManifest extends ModuleMetadata, ModulePermissionConfig {
  route: string;
  component: LazyModuleComponent;
  subModules?: SubModuleManifest[];
}

export interface ModuleGroupMeta {
  id: ModuleGroupId;
  labelKey: string;
  order: number;
}

/** Context used when querying accessible modules from the Registry. */
export interface RegistryAccessContext {
  role: Role;
  customPermissions?: Permission[];
  enabledFlags?: Record<string, boolean>;
  categoryId?: string;
  subCategoryId?: string;
}

/** Central Registry interface governing module lookup, routing, and access control. */
export interface Registry {
  readonly modules: readonly ModuleManifest[];
  getAll(): ModuleManifest[];
  getById(id: string): ModuleManifest | undefined;
  getByRoute(pathname: string): ModuleManifest | undefined;
  getByGroup(group: ModuleGroupId): ModuleManifest[];
  getAccessible(context: RegistryAccessContext): ModuleManifest[];
  getRouteConfigs(): ModuleRouteConfig[];
  getBreadcrumbs(pathname: string): ModuleBreadcrumbItem[];
  hasModule(id: string): boolean;
  register(manifest: ModuleManifest): void;
}

export type ModuleRegistry = Registry;

export const MODULE_GROUPS: ModuleGroupMeta[] = [
  { id: 'general', labelKey: 'groups.general', order: 1 },
  { id: 'site', labelKey: 'groups.site', order: 2 },
  { id: 'erp', labelKey: 'groups.erp', order: 3 },
  { id: 'crm', labelKey: 'groups.crm', order: 4 },
  { id: 'smm', labelKey: 'groups.smm', order: 5 },
  { id: 'sales', labelKey: 'groups.sales', order: 6 },
  { id: 'superadmin', labelKey: 'groups.superadmin', order: 7 },
];

