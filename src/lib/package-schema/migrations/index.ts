import {
  CURRENT_FORMAT_VERSION,
  CURRENT_PLATFORM_VERSION,
  isPlatformVersionCompatible,
} from '../schemas';
import type { PackageWarning } from '../types';
import { migrateV1_0ToV1_1 } from './v1_0_to_v1_1';
import { migrateV1_1ToV2_0 } from './v1_1_to_v2_0';

export interface MigrationResult {
  migrated: Record<string, unknown>;
  fromVersion: string;
  toVersion: string;
  appliedSteps: string[];
  warnings: PackageWarning[];
}

export class IncompatiblePlatformVersionError extends Error {
  minPlatformVersion: string;
  currentPlatformVersion: string;

  constructor(minPlatformVersion: string, currentPlatformVersion: string) {
    super(
      `Paket ən azı platforma versiyası ${minPlatformVersion} tələb edir (cari versiya: ${currentPlatformVersion})`
    );
    this.name = 'IncompatiblePlatformVersionError';
    this.minPlatformVersion = minPlatformVersion;
    this.currentPlatformVersion = currentPlatformVersion;
  }
}

export class UnsupportedFormatVersionError extends Error {
  constructor(formatVersion: string) {
    super(`Dəstəklənməyən paket format versiyası: ${formatVersion}`);
    this.name = 'UnsupportedFormatVersionError';
  }
}

export function migratePackageToLatest(
  rawPackage: Record<string, unknown>,
  currentPlatformVersion = CURRENT_PLATFORM_VERSION
): MigrationResult {
  const manifest = (rawPackage.manifest ?? {}) as Record<string, unknown>;
  const minPlatformVersion =
    typeof manifest.minPlatformVersion === 'string'
      ? manifest.minPlatformVersion
      : '1.0.0';

  if (!isPlatformVersionCompatible(minPlatformVersion, currentPlatformVersion)) {
    throw new IncompatiblePlatformVersionError(
      minPlatformVersion,
      currentPlatformVersion
    );
  }

  let version =
    typeof manifest.formatVersion === 'string' ? manifest.formatVersion : '1.0';
  const fromVersion = version;
  const appliedSteps: string[] = [];
  const warnings: PackageWarning[] = [];
  let current = { ...rawPackage };

  if (version === '1.0') {
    current = migrateV1_0ToV1_1(current);
    version = '1.1';
    appliedSteps.push('1.0 → 1.1');
  }

  if (version === '1.1') {
    current = migrateV1_1ToV2_0(current);
    version = '2.0';
    appliedSteps.push('1.1 → 2.0');
  }

  if (version !== CURRENT_FORMAT_VERSION) {
    throw new UnsupportedFormatVersionError(version);
  }

  if (appliedSteps.length > 0) {
    warnings.push({
      code: 'MIGRATION_APPLIED',
      section: 'manifest',
      message: `Paket avtomatik olaraq yüksəldildi (${appliedSteps.join(', ')})`,
    });
  }

  return {
    migrated: current,
    fromVersion,
    toVersion: version,
    appliedSteps,
    warnings,
  };
}

export { migrateV1_0ToV1_1 } from './v1_0_to_v1_1';
export { migrateV1_1ToV2_0 } from './v1_1_to_v2_0';
export { adaptLegacyV1Json } from './legacyAdapter';
