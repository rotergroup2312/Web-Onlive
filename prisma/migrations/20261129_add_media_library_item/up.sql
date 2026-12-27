-- Reversible migration: add MediaLibraryItem table for Media Kitabxanası file uploads & external links
CREATE TABLE IF NOT EXISTS "MediaLibraryItem" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "websiteId" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "subtitle" TEXT NOT NULL DEFAULT '',
  "category" TEXT NOT NULL DEFAULT 'Banner',
  "status" TEXT NOT NULL DEFAULT 'active',
  "sourceType" TEXT NOT NULL DEFAULT 'upload',
  "url" TEXT NOT NULL DEFAULT '',
  "assetId" TEXT,
  "fileName" TEXT,
  "mimeType" TEXT,
  "sizeBytes" INTEGER,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT NOT NULL DEFAULT 'Sistem',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "MediaLibraryItem_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "MediaLibraryItem_websiteId_externalId_key"
  ON "MediaLibraryItem"("websiteId", "externalId");

CREATE INDEX IF NOT EXISTS "MediaLibraryItem_tenantId_websiteId_idx"
  ON "MediaLibraryItem"("tenantId", "websiteId");
