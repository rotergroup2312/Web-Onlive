-- Reversible Down Migration: Roll back SiteModuleVersion and SiteModuleRecord cleanly without affecting other tables
DROP INDEX IF EXISTS "SiteModuleVersion_tenantId_websiteId_idx";
DROP INDEX IF EXISTS "SiteModuleVersion_moduleId_versionNumber_idx";
DROP TABLE IF EXISTS "SiteModuleVersion";

DROP INDEX IF EXISTS "SiteModuleRecord_tenantId_websiteId_idx";
DROP INDEX IF EXISTS "SiteModuleRecord_websiteId_externalId_key";
DROP TABLE IF EXISTS "SiteModuleRecord";
