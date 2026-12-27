-- SQLite reference DDL (applied automatically via `prisma db push`)
ALTER TABLE "Organization" ADD COLUMN "tenantId" TEXT;
ALTER TABLE "UserAccount" ADD COLUMN "tenantId" TEXT;
ALTER TABLE "UserAccount" ADD COLUMN "tenantRoleId" TEXT;
ALTER TABLE "UserAccount" ADD COLUMN "createdByUserId" TEXT;
ALTER TABLE "AuthSession" ADD COLUMN "tenantId" TEXT;
ALTER TABLE "AuthSession" ADD COLUMN "twoFactorVerified" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AuthSession" ADD COLUMN "ipAddress" TEXT;
ALTER TABLE "AuthSession" ADD COLUMN "userAgent" TEXT;

CREATE INDEX IF NOT EXISTS "Organization_tenantId_idx" ON "Organization"("tenantId");
CREATE INDEX IF NOT EXISTS "UserAccount_tenantId_idx" ON "UserAccount"("tenantId");
CREATE INDEX IF NOT EXISTS "UserAccount_tenantRoleId_idx" ON "UserAccount"("tenantRoleId");
CREATE INDEX IF NOT EXISTS "AuthSession_tenantId_idx" ON "AuthSession"("tenantId");
