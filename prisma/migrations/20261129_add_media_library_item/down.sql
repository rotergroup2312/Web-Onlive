-- Rollback migration: drop MediaLibraryItem table cleanly without affecting existing tables
DROP INDEX IF EXISTS "MediaLibraryItem_tenantId_websiteId_idx";
DROP INDEX IF EXISTS "MediaLibraryItem_websiteId_externalId_key";
DROP TABLE IF EXISTS "MediaLibraryItem";
