-- Ready-to-import MySQL schema for external Hostinger / MySQL databases
CREATE TABLE IF NOT EXISTS `UserAccount` (
  `id` VARCHAR(64) NOT NULL,
  `fullName` VARCHAR(160) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `passwordHash` VARCHAR(255) NOT NULL,
  `role` VARCHAR(32) NOT NULL DEFAULT 'Admin',
  `title` VARCHAR(120) NOT NULL DEFAULT 'Administrator',
  `organizationId` VARCHAR(120) NOT NULL DEFAULT 'org-default',
  `organizationName` VARCHAR(160) NOT NULL DEFAULT 'Web Onlive',
  `websiteId` VARCHAR(120) NOT NULL DEFAULT 'site-default',
  `isActive` TINYINT(1) NOT NULL DEFAULT 1,
  `lastLoginAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `UserAccount_email_key` (`email`),
  KEY `UserAccount_role_idx` (`role`),
  KEY `UserAccount_organizationId_idx` (`organizationId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AuthSession` (
  `id` VARCHAR(64) NOT NULL,
  `tokenHash` VARCHAR(128) NOT NULL,
  `userId` VARCHAR(64) NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `revokedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `AuthSession_tokenHash_key` (`tokenHash`),
  KEY `AuthSession_userId_idx` (`userId`),
  KEY `AuthSession_expiresAt_idx` (`expiresAt`),
  CONSTRAINT `AuthSession_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `UserAccount` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
