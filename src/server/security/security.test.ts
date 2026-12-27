import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { ZipArchive } from 'archiver';
import {
  sanitizeHtmlAllowlist,
  sanitizeSvgBuffer,
} from './sanitizer';
import {
  isPrivateOrLoopbackIp,
  validateExternalAssetUrl,
} from './ssrf';
import {
  sha256Hex,
  signManifest,
  verifyManifestSignature,
} from './signing';
import {
  inspectAndExtractWeLiveZip,
  ZipSecurityError,
} from './zipGuard';
import type { PackageManifest } from '../../lib/package-schema/types';

async function buildRawZip(
  entries: Array<{ name: string; content: Buffer | string; mode?: number }>
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const archive = new ZipArchive({ zlib: { level: 9 } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
    archive.on('error', reject);
    archive.pipe(stream);
    for (const entry of entries) {
      archive.append(
        typeof entry.content === 'string'
          ? Buffer.from(entry.content, 'utf8')
          : entry.content,
        {
          name: entry.name,
          mode: entry.mode,
        }
      );
    }
    archive.finalize();
  });
}

test('DOMPurify + JSDOM strips XSS scripts/handlers from HTML and SVG safely', () => {
  const dirtyHtml =
    '<p>Salam <strong onclick="alert(1)">Dünya</strong><script>fetch("http://evil")</script><a href="javascript:alert(1)">Link</a><a href="https://webonlive.az">OK</a></p>';
  const cleanHtml = sanitizeHtmlAllowlist(dirtyHtml);
  assert.equal(cleanHtml.includes('<script'), false);
  assert.equal(cleanHtml.includes('onclick'), false);
  assert.equal(cleanHtml.includes('javascript:'), false);
  assert.equal(cleanHtml.includes('https://webonlive.az'), true);

  const dirtySvg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><foreignObject><div>xss</div></foreignObject><circle cx="10" cy="10" r="8" fill="#FF4E00"/></svg>',
    'utf8'
  );
  const cleanSvg = sanitizeSvgBuffer(dirtySvg).toString('utf8');
  assert.equal(cleanSvg.includes('<script'), false);
  assert.equal(cleanSvg.includes('foreignObject'), false);
  assert.equal(cleanSvg.includes('onload'), false);
  assert.equal(cleanSvg.includes('<circle'), true);
});

test('SSRF guard blocks private, loopback, and metadata IP/host URLs', async () => {
  assert.equal(isPrivateOrLoopbackIp('127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackIp('10.20.0.5'), true);
  assert.equal(isPrivateOrLoopbackIp('169.254.169.254'), true);
  assert.equal(isPrivateOrLoopbackIp('::1'), true);
  assert.equal(isPrivateOrLoopbackIp('8.8.8.8'), false);

  await assert.rejects(
    () => validateExternalAssetUrl('http://127.0.0.1:3000/secret'),
    /IP|loopback|şəxsi/i
  );
  await assert.rejects(
    () => validateExternalAssetUrl('http://localhost/admin'),
    /Daxili/i
  );
  await assert.rejects(
    () => validateExternalAssetUrl('http://169.254.169.254/latest/meta-data/'),
    /IP/i
  );
});

test('Ed25519 manifest signing detects tampering and enforces marketplace signature', () => {
  const baseManifest: Omit<PackageManifest, 'signature'> = {
    formatVersion: '2.0',
    minPlatformVersion: '2.0.0',
    createdAt: new Date().toISOString(),
    sourceTenantHash: 'a'.repeat(64),
    packageScope: 'theme-only',
    sourceKind: 'marketplace',
    sections: ['theme'],
    checksums: { 'theme.json': 'b'.repeat(64) },
    assets: [],
  };

  const signature = signManifest(baseManifest);
  const signed: PackageManifest = { ...baseManifest, signature };
  assert.equal(verifyManifestSignature(signed).status, 'VALID');

  const tampered: PackageManifest = {
    ...signed,
    packageScope: 'full',
  };
  assert.equal(verifyManifestSignature(tampered).status, 'INVALID');

  const unsignedMarketplace: PackageManifest = { ...baseManifest };
  assert.equal(verifyManifestSignature(unsignedMarketplace).status, 'INVALID');

  const unsignedPersonal: PackageManifest = {
    ...baseManifest,
    sourceKind: 'backup',
  };
  assert.equal(verifyManifestSignature(unsignedPersonal).status, 'UNSIGNED');
});

test('ZipGuard blocks Zip Slip, Symlinks, Zip Bomb, Polyglot files, and Tampered Checksums', async () => {
  // 1. Zip Slip (patch placeholder path in raw ZIP central & local headers to "../../etc/passwd")
  const rawSlipBase = await buildRawZip([
    { name: 'aa/bb/etc/passwd', content: 'root:x:0:0' },
  ]);
  const slipHex = rawSlipBase.toString('latin1').replaceAll('aa/bb/etc/passwd', '../../etc/passwd');
  const zipSlipBuf = Buffer.from(slipHex, 'latin1');
  await assert.rejects(
    () => inspectAndExtractWeLiveZip(zipSlipBuf),
    (err: unknown) => err instanceof ZipSecurityError && err.code === 'ZIP_SLIP_DETECTED'
  );

  // 2. Symlink rejection
  const symlinkZip = await new Promise<Buffer>((resolve, reject) => {
    const archive = new ZipArchive({ zlib: { level: 6 } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
    archive.on('error', reject);
    archive.pipe(stream);
    archive.symlink('assets/link.png', '/etc/shadow', 0o777);
    archive.finalize();
  });
  await assert.rejects(
    () => inspectAndExtractWeLiveZip(symlinkZip),
    (err: unknown) => err instanceof ZipSecurityError && err.code === 'SYMLINK_REJECTED'
  );

  // 3. Zip Bomb (>60:1 JSON bomb AND >10:1 binary asset bomb)
  const bombData = Buffer.alloc(400 * 1024, 0x41);
  const bombZip = await buildRawZip([{ name: 'theme.json', content: bombData }]);
  await assert.rejects(
    () => inspectAndExtractWeLiveZip(bombZip),
    (err: unknown) => err instanceof ZipSecurityError && err.code === 'ZIP_BOMB_RATIO'
  );

  const binaryBombData = Buffer.alloc(120 * 1024, 0x00);
  const binaryBombZip = await buildRawZip([
    { name: 'assets/bomb.png', content: binaryBombData },
  ]);
  await assert.rejects(
    () => inspectAndExtractWeLiveZip(binaryBombZip),
    (err: unknown) => err instanceof ZipSecurityError && err.code === 'ZIP_BOMB_RATIO'
  );

  // 4. Polyglot / invalid magic bytes (.png containing PE/EXE MZ header)
  const fakePng = Buffer.from('MZ\x90\x00<script>alert(1)</script>');
  const themeBuf = Buffer.from(JSON.stringify({ presetId: 'modern', name: 'T' }));
  const manifestObj: PackageManifest = {
    formatVersion: '2.0',
    minPlatformVersion: '2.0.0',
    createdAt: new Date().toISOString(),
    sourceTenantHash: 'a'.repeat(64),
    packageScope: 'theme-only',
    sections: ['theme'],
    checksums: {
      'theme.json': sha256Hex(themeBuf),
      'assets/bad.png': sha256Hex(fakePng),
    },
    assets: [
      {
        assetId: 'bad',
        path: 'assets/bad.png',
        mimeType: 'image/png',
        sha256: sha256Hex(fakePng),
        sizeBytes: fakePng.length,
      },
    ],
  };
  const polyglotZip = await buildRawZip([
    { name: 'manifest.json', content: JSON.stringify(manifestObj) },
    { name: 'theme.json', content: themeBuf },
    { name: 'assets/bad.png', content: fakePng },
  ]);
  await assert.rejects(
    () => inspectAndExtractWeLiveZip(polyglotZip),
    (err: unknown) =>
      err instanceof ZipSecurityError &&
      (err.code === 'POLYGLOT_REJECTED' || err.code === 'INVALID_MAGIC_BYTES')
  );

  // 5. Checksum mismatch
  const tamperedTheme = Buffer.from(JSON.stringify({ presetId: 'hacked', name: 'X' }));
  const badChecksumManifest: PackageManifest = {
    formatVersion: '2.0',
    minPlatformVersion: '2.0.0',
    createdAt: new Date().toISOString(),
    sourceTenantHash: 'a'.repeat(64),
    packageScope: 'theme-only',
    sections: ['theme'],
    checksums: {
      'theme.json': sha256Hex(themeBuf), // mismatch with tamperedTheme!
    },
    assets: [],
  };
  const checksumZip = await buildRawZip([
    { name: 'manifest.json', content: JSON.stringify(badChecksumManifest) },
    { name: 'theme.json', content: tamperedTheme },
  ]);
  await assert.rejects(
    () => inspectAndExtractWeLiveZip(checksumZip),
    (err: unknown) => err instanceof ZipSecurityError && err.code === 'CHECKSUM_MISMATCH'
  );
});
