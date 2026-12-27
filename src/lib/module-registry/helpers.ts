import { hasPermission } from '../rbac/permissions';
import type { Permission, Role } from '../rbac/types';
import { MODULE_GROUPS, type ModuleGroupId, type ModuleManifest } from './types';

export interface GroupedModules {
  groupId: ModuleGroupId;
  labelKey: string;
  modules: ModuleManifest[];
}

export function sortModules(modules: ModuleManifest[]): ModuleManifest[] {
  return [...modules].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export interface TenantCategoryContext {
  categoryId?: string;
  subCategoryId?: string;
}

export function isModuleAvailableForCategory(
  mod: Pick<ModuleManifest, 'allowedCategories' | 'allowedSubCategories'>,
  categoryId?: string,
  subCategoryId?: string
): boolean {
  const hasCatRules = Boolean(mod.allowedCategories && mod.allowedCategories.length > 0);
  const hasSubRules = Boolean(
    mod.allowedSubCategories && mod.allowedSubCategories.length > 0
  );
  if (!hasCatRules && !hasSubRules) return true;

  if (subCategoryId && mod.allowedSubCategories?.includes(subCategoryId)) {
    return true;
  }
  if (categoryId && mod.allowedCategories?.includes(categoryId)) {
    return true;
  }
  return false;
}

export function filterAccessibleModules(
  modules: ModuleManifest[],
  role: Role,
  customPermissions: Permission[] = [],
  enabledFlags: Record<string, boolean> = {},
  tenantCategory?: TenantCategoryContext
): ModuleManifest[] {
  return sortModules(modules).filter((mod) => {
    if (mod.featureFlag && enabledFlags[mod.featureFlag] === false) {
      return false;
    }
    if (
      tenantCategory &&
      !isModuleAvailableForCategory(
        mod,
        tenantCategory.categoryId,
        tenantCategory.subCategoryId
      )
    ) {
      return false;
    }
    return hasPermission(role, mod.permissions, customPermissions);
  });
}

export function groupModulesByCategory(modules: ModuleManifest[]): GroupedModules[] {
  const byGroup = new Map<ModuleGroupId, ModuleManifest[]>();
  for (const mod of sortModules(modules)) {
    const existing = byGroup.get(mod.group) ?? [];
    existing.push(mod);
    byGroup.set(mod.group, existing);
  }

  return MODULE_GROUPS.slice()
    .sort((a, b) => a.order - b.order)
    .map((group) => ({
      groupId: group.id,
      labelKey: group.labelKey,
      modules: byGroup.get(group.id) ?? [],
    }))
    .filter((g) => g.modules.length > 0);
}

export function findModuleByPath(
  modules: ModuleManifest[],
  pathname: string
): ModuleManifest | undefined {
  const normalized = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  const exact = modules.find((m) => m.route === normalized);
  if (exact) return exact;
  return modules
    .filter((m) => m.route !== '/')
    .sort((a, b) => b.route.length - a.route.length)
    .find((m) => normalized.startsWith(`${m.route}/`));
}

export function searchModules(
  modules: ModuleManifest[],
  query: string,
  translate: (key: string) => string
): ModuleManifest[] {
  const q = query.trim().toLocaleLowerCase('az');
  if (!q) return sortModules(modules);
  return sortModules(modules).filter((mod) => {
    const label = translate(mod.labelKey).toLocaleLowerCase('az');
    const groupLabel = translate(`groups.${mod.group}`).toLocaleLowerCase('az');
    return (
      label.includes(q) ||
      groupLabel.includes(q) ||
      mod.id.toLowerCase().includes(q) ||
      mod.route.toLowerCase().includes(q)
    );
  });
}
