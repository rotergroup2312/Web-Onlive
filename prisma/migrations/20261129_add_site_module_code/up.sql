-- Reversible Up Migration: Add SiteModuleRecord and SiteModuleVersion tables (additive only, nullable code fields)
CREATE TABLE IF NOT EXISTS "SiteModuleRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tenantId" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT 'Görünüş',
    "status" TEXT NOT NULL DEFAULT 'active',
    "notes" TEXT NOT NULL DEFAULT '',
    "inputMode" TEXT NOT NULL DEFAULT 'editor',
    "htmlCode" TEXT,
    "cssCode" TEXT,
    "jsCode" TEXT,
    "tsCode" TEXT,
    "compiledJs" TEXT,
    "entryPath" TEXT,
    "zipFilesJson" TEXT,
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SiteModuleRecord_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SiteModuleRecord_websiteId_externalId_key"
    ON "SiteModuleRecord"("websiteId", "externalId");
CREATE INDEX IF NOT EXISTS "SiteModuleRecord_tenantId_websiteId_idx"
    ON "SiteModuleRecord"("tenantId", "websiteId");

CREATE TABLE IF NOT EXISTS "SiteModuleVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "moduleId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "inputMode" TEXT NOT NULL,
    "htmlCode" TEXT,
    "cssCode" TEXT,
    "jsCode" TEXT,
    "tsCode" TEXT,
    "compiledJs" TEXT,
    "entryPath" TEXT,
    "zipFilesJson" TEXT,
    "commitNote" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteModuleVersion_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "SiteModuleRecord" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SiteModuleVersion_moduleId_versionNumber_idx"
    ON "SiteModuleVersion"("moduleId", "versionNumber");
CREATE INDEX IF NOT EXISTS "SiteModuleVersion_tenantId_websiteId_idx"
    ON "SiteModuleVersion"("tenantId", "websiteId");
