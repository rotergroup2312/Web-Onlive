import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePageBlocksWithFallback,
  parseAndValidatePackageSections,
  THEME_TOKEN_SCHEMA,
} from './schemas';
import {
  adaptLegacyV1Json,
  IncompatiblePlatformVersionError,
  migratePackageToLatest,
  migrateV1_0ToV1_1,
  migrateV1_1ToV2_0,
} from './migrations';
import type { PackageWarning } from './types';

test('pure migration chain upgrades v1.0 -> v1.1 -> v2.0 deterministically', () => {
  const v1Raw = {
    manifest: {
      formatVersion: '1.0',
      minPlatformVersion: '1.0.0',
      createdAt: '2025-01-01T00:00:00Z',
      sourceTenantHash: 'abc123456789',
      packageScope: 'full',
      sections: ['theme', 'pages'],
      checksums: {},
      assets: [],
    },
    theme: {
      id: 'randevu-cafe',
      name: 'Randevu',
      accentColor: '#A16207',
      backgroundColor: '#FFFBEB',
      fontFamily: 'Comfortaa',
      radius: '16px',
    },
    pages: {
      blocks: [
        {
          id: 'blk-1',
          type: 'hero',
          order: 0,
          props: { title: 'Salam Dünya', subtitle: 'Xoş gəldiniz' },
        },
      ],
    },
  };

  const v11 = migrateV1_0ToV1_1(v1Raw);
  assert.equal((v11.manifest as { formatVersion: string }).formatVersion, '1.1');

  const v20 = migrateV1_1ToV2_0(v11);
  assert.equal((v20.manifest as { formatVersion: string }).formatVersion, '2.0');

  const fullResult = migratePackageToLatest(v1Raw);
  assert.deepEqual(fullResult.appliedSteps, ['1.0 → 1.1', '1.1 → 2.0']);
  assert.equal(fullResult.warnings.some((w) => w.code === 'MIGRATION_APPLIED'), true);

  const parsedTheme = THEME_TOKEN_SCHEMA.parse(fullResult.migrated.theme);
  assert.equal(parsedTheme.colors.primary, '#A16207');
  assert.equal(parsedTheme.typography.fontFamily, 'Comfortaa');
});

test('adaptLegacyV1Json converts single-file version "1.0" JSON and validates cleanly', () => {
  const legacyJson = {
    version: '1.0',
    siteName: 'testcafe.az',
    organizationName: 'Test Cafe MMC',
    theme: { id: 'modern', accentColor: '#FF4E00' },
    blocks: [{ id: 'h1', type: 'hero', props: { heading: 'Xoş Gəldiniz' } }],
    menu: [{ id: 'm1', title: 'Espresso', category: 'Qəhvə', price: 5 }],
  };

  const adapted = adaptLegacyV1Json(legacyJson);
  const migrated = migratePackageToLatest(adapted);
  const sections = (migrated.migrated.manifest as { sections: string[] }).sections;
  assert.ok(sections.includes('theme'));
  assert.ok(sections.includes('pages'));
  assert.ok(sections.includes('menu'));

  const { data } = parseAndValidatePackageSections(
    migrated.migrated,
    sections as Array<'theme' | 'pages' | 'menu' | 'settings'>
  );
  assert.equal(data.menu?.items.length, 1);
  assert.equal(data.menu?.items[0].name, 'Espresso');
});

test('rejects incompatible minPlatformVersion with descriptive error', () => {
  assert.throws(
    () =>
      migratePackageToLatest({
        manifest: {
          formatVersion: '2.0',
          minPlatformVersion: '9.9.0',
          sections: ['theme'],
        },
      }),
    IncompatiblePlatformVersionError
  );
});

test('strips unknown fields with warning and converts unknown block types to fallback', () => {
  const warnings: PackageWarning[] = [];
  const { data, warnings: parseWarnings } = parseAndValidatePackageSections(
    {
      theme: {
        presetId: 'modern',
        name: 'Test',
        unknownFutureFlag: true,
        colors: { primary: '#FF4E00', rogueColorToken: '#000' },
      },
      pages: {
        blocks: [
          {
            externalId: 'blk-future-1',
            type: 'hologram_3d_widget',
            order: 0,
            visible: true,
            props: { heading: '3D Vitrin', subheading: 'Test' },
          },
        ],
      },
    },
    ['theme', 'pages']
  );

  const normalizedPages = normalizePageBlocksWithFallback(
    {
      blocks: [
        {
          externalId: 'blk-unknown',
          type: 'vr_tour',
          props: { heading: 'VR' },
        },
      ],
    },
    warnings
  );

  assert.equal(data.pages?.blocks[0].type, 'fallback');
  assert.equal(data.pages?.blocks[0].originalType, 'hologram_3d_widget');
  assert.ok(parseWarnings.some((w) => w.code === 'UNKNOWN_FIELD_STRIPPED'));
  assert.ok(parseWarnings.some((w) => w.code === 'UNKNOWN_BLOCK_FALLBACK'));
  assert.equal(normalizedPages.blocks[0].type, 'fallback');
});
