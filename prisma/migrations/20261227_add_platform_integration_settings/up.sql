CREATE TABLE IF NOT EXISTS "PlatformIntegrationSetting" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "group" TEXT NOT NULL,
  "providerKey" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "configJson" TEXT NOT NULL DEFAULT '{}',
  "encryptedSecret" TEXT,
  "secretHint" TEXT,
  "lastTestStatus" TEXT DEFAULT 'UNTESTED',
  "lastTestMessage" TEXT,
  "lastTestedAt" DATETIME,
  "updatedBy" TEXT NOT NULL DEFAULT 'Sistem',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "PlatformIntegrationSetting_providerKey_key"
  ON "PlatformIntegrationSetting"("providerKey");

CREATE INDEX IF NOT EXISTS "PlatformIntegrationSetting_group_idx"
  ON "PlatformIntegrationSetting"("group");
