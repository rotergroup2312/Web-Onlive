-- Hostinger MySQL (MariaDB / MySQL 8+) schema for Multi-Tenant SaaS RBAC, Plans, 2FA, Notifications & Audit Log
-- Safe to run on an existing database containing UserAccount & AuthSession.

CREATE TABLE IF NOT EXISTS `Tenant` (
  `id` VARCHAR(64) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `slug` VARCHAR(120) NOT NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  `permissionsVersion` INT NOT NULL DEFAULT 1,
  `createdByUserId` VARCHAR(64) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `Tenant_slug_key` (`slug`),
  KEY `Tenant_status_idx` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `SubscriptionPlan` (
  `id` VARCHAR(64) NOT NULL,
  `code` VARCHAR(80) NOT NULL,
  `name` VARCHAR(140) NOT NULL,
  `description` TEXT NOT NULL,
  `price` DOUBLE NOT NULL DEFAULT 0,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'AZN',
  `durationUnit` VARCHAR(16) NOT NULL DEFAULT 'MONTH',
  `durationValue` INT NOT NULL DEFAULT 1,
  `trialDays` INT NOT NULL DEFAULT 0,
  `maxOrganizations` INT NOT NULL DEFAULT 1,
  `maxWebsites` INT NOT NULL DEFAULT 1,
  `maxUsers` INT NOT NULL DEFAULT 5,
  `maxStorageMb` INT NOT NULL DEFAULT 500,
  `isActive` TINYINT(1) NOT NULL DEFAULT 1,
  `isSystem` TINYINT(1) NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `SubscriptionPlan_code_key` (`code`),
  KEY `SubscriptionPlan_isActive_idx` (`isActive`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PermissionCatalog` (
  `id` VARCHAR(64) NOT NULL,
  `moduleKey` VARCHAR(64) NOT NULL,
  `moduleLabel` VARCHAR(120) NOT NULL,
  `screenKey` VARCHAR(80) NOT NULL,
  `screenLabel` VARCHAR(120) NOT NULL,
  `actionKey` VARCHAR(80) NOT NULL,
  `actionLabel` VARCHAR(120) NOT NULL,
  `code` VARCHAR(191) NOT NULL,
  `isCustom` TINYINT(1) NOT NULL DEFAULT 0,
  `isActive` TINYINT(1) NOT NULL DEFAULT 1,
  `sortOrder` INT NOT NULL DEFAULT 0,
  `description` TEXT NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `PermissionCatalog_code_key` (`code`),
  KEY `PermissionCatalog_module_screen_idx` (`moduleKey`, `screenKey`),
  KEY `PermissionCatalog_isActive_idx` (`isActive`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PlanPermission` (
  `id` VARCHAR(64) NOT NULL,
  `planId` VARCHAR(64) NOT NULL,
  `permissionId` VARCHAR(64) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `PlanPermission_plan_perm_key` (`planId`, `permissionId`),
  KEY `PlanPermission_planId_idx` (`planId`),
  KEY `PlanPermission_permissionId_idx` (`permissionId`),
  CONSTRAINT `PlanPermission_plan_fk` FOREIGN KEY (`planId`) REFERENCES `SubscriptionPlan` (`id`) ON DELETE CASCADE,
  CONSTRAINT `PlanPermission_perm_fk` FOREIGN KEY (`permissionId`) REFERENCES `PermissionCatalog` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `TenantRole` (
  `id` VARCHAR(64) NOT NULL,
  `tenantId` VARCHAR(64) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `description` TEXT NOT NULL,
  `isActive` TINYINT(1) NOT NULL DEFAULT 1,
  `isSystem` TINYINT(1) NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `TenantRole_tenant_name_key` (`tenantId`, `name`),
  KEY `TenantRole_tenantId_idx` (`tenantId`),
  CONSTRAINT `TenantRole_tenant_fk` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `RolePermission` (
  `id` VARCHAR(64) NOT NULL,
  `roleId` VARCHAR(64) NOT NULL,
  `permissionId` VARCHAR(64) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `RolePermission_role_perm_key` (`roleId`, `permissionId`),
  KEY `RolePermission_roleId_idx` (`roleId`),
  KEY `RolePermission_permissionId_idx` (`permissionId`),
  CONSTRAINT `RolePermission_role_fk` FOREIGN KEY (`roleId`) REFERENCES `TenantRole` (`id`) ON DELETE CASCADE,
  CONSTRAINT `RolePermission_perm_fk` FOREIGN KEY (`permissionId`) REFERENCES `PermissionCatalog` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AdminSubscription` (
  `id` VARCHAR(64) NOT NULL,
  `tenantId` VARCHAR(64) NOT NULL,
  `adminUserId` VARCHAR(64) NOT NULL,
  `planId` VARCHAR(64) NOT NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  `startsAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `trialEndsAt` DATETIME(3) NULL,
  `endsAt` DATETIME(3) NULL,
  `graceEndsAt` DATETIME(3) NULL,
  `suspendedAt` DATETIME(3) NULL,
  `suspendReason` VARCHAR(255) NULL,
  `isCurrent` TINYINT(1) NOT NULL DEFAULT 1,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `AdminSubscription_tenant_current_idx` (`tenantId`, `isCurrent`),
  KEY `AdminSubscription_status_ends_idx` (`status`, `endsAt`),
  KEY `AdminSubscription_planId_idx` (`planId`),
  CONSTRAINT `AdminSubscription_tenant_fk` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE CASCADE,
  CONSTRAINT `AdminSubscription_admin_fk` FOREIGN KEY (`adminUserId`) REFERENCES `UserAccount` (`id`) ON DELETE CASCADE,
  CONSTRAINT `AdminSubscription_plan_fk` FOREIGN KEY (`planId`) REFERENCES `SubscriptionPlan` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AdminPermissionOverride` (
  `id` VARCHAR(64) NOT NULL,
  `tenantId` VARCHAR(64) NOT NULL,
  `adminUserId` VARCHAR(64) NOT NULL,
  `permissionId` VARCHAR(64) NOT NULL,
  `effect` VARCHAR(16) NOT NULL DEFAULT 'DENY',
  `reason` VARCHAR(255) NOT NULL DEFAULT '',
  `createdByUserId` VARCHAR(64) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `AdminPermissionOverride_tenant_perm_key` (`tenantId`, `permissionId`),
  KEY `AdminPermissionOverride_tenantId_idx` (`tenantId`),
  KEY `AdminPermissionOverride_adminUserId_idx` (`adminUserId`),
  CONSTRAINT `AdminPermissionOverride_tenant_fk` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE CASCADE,
  CONSTRAINT `AdminPermissionOverride_perm_fk` FOREIGN KEY (`permissionId`) REFERENCES `PermissionCatalog` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `UserTwoFactor` (
  `id` VARCHAR(64) NOT NULL,
  `userId` VARCHAR(64) NOT NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `encryptedSecret` TEXT NOT NULL,
  `verifiedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `UserTwoFactor_userId_key` (`userId`),
  CONSTRAINT `UserTwoFactor_user_fk` FOREIGN KEY (`userId`) REFERENCES `UserAccount` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `TwoFactorRecoveryCode` (
  `id` VARCHAR(64) NOT NULL,
  `userId` VARCHAR(64) NOT NULL,
  `codeHash` VARCHAR(128) NOT NULL,
  `usedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `TwoFactorRecoveryCode_user_used_idx` (`userId`, `usedAt`),
  CONSTRAINT `TwoFactorRecoveryCode_user_fk` FOREIGN KEY (`userId`) REFERENCES `UserAccount` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `NotificationEvent` (
  `id` VARCHAR(64) NOT NULL,
  `tenantId` VARCHAR(64) NULL,
  `userId` VARCHAR(64) NULL,
  `type` VARCHAR(48) NOT NULL,
  `title` VARCHAR(191) NOT NULL,
  `message` TEXT NOT NULL,
  `channel` VARCHAR(16) NOT NULL DEFAULT 'BOTH',
  `emailStatus` VARCHAR(16) NOT NULL DEFAULT 'SKIPPED',
  `dedupeKey` VARCHAR(191) NOT NULL,
  `readAt` DATETIME(3) NULL,
  `metadataJson` TEXT NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `NotificationEvent_dedupeKey_key` (`dedupeKey`),
  KEY `NotificationEvent_tenant_created_idx` (`tenantId`, `createdAt`),
  KEY `NotificationEvent_user_read_idx` (`userId`, `readAt`),
  CONSTRAINT `NotificationEvent_tenant_fk` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE CASCADE,
  CONSTRAINT `NotificationEvent_user_fk` FOREIGN KEY (`userId`) REFERENCES `UserAccount` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AuditLog` (
  `id` VARCHAR(64) NOT NULL,
  `tenantId` VARCHAR(64) NULL,
  `actorUserId` VARCHAR(64) NULL,
  `actorName` VARCHAR(120) NOT NULL,
  `actorRole` VARCHAR(40) NOT NULL,
  `action` VARCHAR(80) NOT NULL,
  `entityType` VARCHAR(80) NOT NULL,
  `entityId` VARCHAR(120) NOT NULL,
  `beforeJson` LONGTEXT NULL,
  `afterJson` LONGTEXT NULL,
  `ipAddress` VARCHAR(64) NULL,
  `userAgent` VARCHAR(255) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `AuditLog_tenant_created_idx` (`tenantId`, `createdAt`),
  KEY `AuditLog_actor_created_idx` (`actorUserId`, `createdAt`),
  KEY `AuditLog_entity_idx` (`entityType`, `entityId`),
  CONSTRAINT `AuditLog_tenant_fk` FOREIGN KEY (`tenantId`) REFERENCES `Tenant` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
