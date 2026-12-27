import path from 'node:path';
import yauzl from 'yauzl';
import { fileTypeFromBuffer } from 'file-type';
import { MANIFEST_SCHEMA } from '../../lib/package-schema/schemas';
import type { PackageManifest } from '../../lib/package-schema/types';
import { sanitizeSvgBuffer } from './sanitizer';
import { sha256Hex } from './signing';

export const ZIP_LIMITS = {
  MAX_ARCHIVE_BYTES: 25 * 1024 * 1024, // 25 MB
  MAX_UNCOMPRESSED_BYTES: 50 * 1024 * 1024, // 50 MB
  MAX_ENTRY_BYTES: 5 * 1024 * 1024, // 5 MB
  MAX_FILES: 1000,
  MAX_BINARY_COMPRESSION_RATIO: 10,
  MAX_TEXT_COMPRESSION_RATIO: 60,
  RATIO_CHECK_THRESHOLD_BYTES: 64 * 1024, // 64 KB
} as const;

const ROOT_JSON_FILES = new Set([
  'manifest.json',
  'theme.json',
  'pages.json',
  'splash.json',
  'menu.json',
  'settings.json',
  'integrations.json',
]);

const ALLOWED_ASSET_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.svg',
  '.woff2',
]);

const EXT_TO_MIME: Record<string, string[]> = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
  '.svg': ['image/svg+xml'],
  '.woff2': ['font/woff2', 'application/font-woff2'],
};

export class ZipSecurityError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ZipSecurityError';
    this.code = code;
  }
}

export interface ExtractedAssetFile {
  zipPath: string;
  ext: string;
  mimeType: string;
  buffer: Buffer;
  sha256: string;
  sizeBytes: number;
}

export interface ExtractedZipPackage {
  manifest: PackageManifest;
  rawSections: Record<string, unknown>;
  assetsByPath: Map<string, ExtractedAssetFile>;
  totalUncompressedBytes: number;
  fileCount: number;
}

export function assertSafeRelativeZipPath(rawEntryName: string): string {
  if (!rawEntryName || rawEntryName.includes('\0') || rawEntryName.includes('\\')) {
    throw new ZipSecurityError(
      'ZIP_SLIP_DETECTED',
      `Təhlükəli fayl yolu rədd edildi: ${rawEntryName}`
    );
  }
  if (rawEntryName.startsWith('/') || /^[a-zA-Z]:/.test(rawEntryName)) {
    throw new ZipSecurityError(
      'ZIP_SLIP_DETECTED',
      `Mütləq fayl yoluna icazə verilmir: ${rawEntryName}`
    );
  }
  const segments = rawEntryName.split('/');
  if (segments.some((s) => s === '..' || s === '.')) {
    throw new ZipSecurityError(
      'ZIP_SLIP_DETECTED',
      `Path traversal ("..") aşkar edildi: ${rawEntryName}`
    );
  }
  const virtualRoot = path.resolve('/virtual-zip-root');
  const resolved = path.resolve(virtualRoot, rawEntryName);
  if (!resolved.startsWith(virtualRoot + path.sep)) {
    throw new ZipSecurityError(
      'ZIP_SLIP_DETECTED',
      `Zip Slip cəhdi bloklandı: ${rawEntryName}`
    );
  }
  return segments.join('/');
}

function isSymlinkEntry(entry: yauzl.Entry): boolean {
  const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
  return mode === 0o120000;
}

function hasSuspiciousPolyglotHeader(buf: Buffer): boolean {
  const head = buf.subarray(0, 512).toString('latin1').toLowerCase();
  if (buf.subarray(0, 2).toString('latin1') === 'MZ') return true; // PE/EXE
  if (buf.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return true; // ELF
  if (head.includes('<script') || head.includes('<?php')) return true;
  return false;
}

async function verifyAssetMagicBytes(
  entryPath: string,
  ext: string,
  rawBuf: Buffer
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (ext === '.svg') {
    if (hasSuspiciousPolyglotHeader(rawBuf)) {
      throw new ZipSecurityError(
        'POLYGLOT_REJECTED',
        `SVG faylında zərərli başlıq aşkar edildi: ${entryPath}`
      );
    }
    const cleanSvg = sanitizeSvgBuffer(rawBuf);
    return { buffer: cleanSvg, mimeType: 'image/svg+xml' };
  }

  if (ext === '.woff2') {
    if (
      rawBuf.length < 4 ||
      rawBuf.subarray(0, 4).toString('ascii') !== 'wOF2'
    ) {
      throw new ZipSecurityError(
        'INVALID_MAGIC_BYTES',
        `WOFF2 magic-byte uyğunsuzluğu: ${entryPath}`
      );
    }
    return { buffer: rawBuf, mimeType: 'font/woff2' };
  }

  if (hasSuspiciousPolyglotHeader(rawBuf)) {
    throw new ZipSecurityError(
      'POLYGLOT_REJECTED',
      `Şəkil faylında gizli skript/executable imzası aşkar edildi: ${entryPath}`
    );
  }

  const detected = await fileTypeFromBuffer(rawBuf);
  const expectedMimes = EXT_TO_MIME[ext] ?? [];
  if (!detected || !expectedMimes.includes(detected.mime)) {
    throw new ZipSecurityError(
      'INVALID_MAGIC_BYTES',
      `Fayl uzantısı (${ext}) real magic-byte tipi (${detected?.mime ?? 'naməlum'}) ilə uyğun gəlmir: ${entryPath}`
    );
  }

  return { buffer: rawBuf, mimeType: detected.mime };
}

function openZipFromBuffer(buffer: Buffer): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: false },
      (err, zipfile) => {
        if (err || !zipfile) {
          reject(
            new ZipSecurityError(
              'INVALID_ZIP',
              'Etibarsız və ya zədələnmiş .weblive/.sitex ZIP arxivi'
            )
          );
          return;
        }
        resolve(zipfile);
      }
    );
  });
}

function readEntryWithDynamicByteGuard(
  zipfile: yauzl.ZipFile,
  entry: yauzl.Entry,
  runningTotalUncompressed: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (entry.uncompressedSize > ZIP_LIMITS.MAX_ENTRY_BYTES) {
      reject(
        new ZipSecurityError(
          'ENTRY_TOO_LARGE',
          `Fayl 5MB limitini aşır: ${entry.fileName}`
        )
      );
      return;
    }

    zipfile.openReadStream(entry, (err, readStream) => {
      if (err || !readStream) {
        reject(
          new ZipSecurityError(
            'ZIP_READ_ERROR',
            `Arxiv faylı oxuna bilmədi: ${entry.fileName}`
          )
        );
        return;
      }

      const chunks: Buffer[] = [];
      let entryBytes = 0;
      let aborted = false;

      const fail = (securityErr: ZipSecurityError) => {
        if (aborted) return;
        aborted = true;
        readStream.destroy();
        reject(securityErr);
      };

      readStream.on('data', (chunk: Buffer) => {
        entryBytes += chunk.length;
        if (entryBytes > ZIP_LIMITS.MAX_ENTRY_BYTES) {
          fail(
            new ZipSecurityError(
              'ENTRY_TOO_LARGE',
              `Fayl axını 5MB limitini aşdı: ${entry.fileName}`
            )
          );
          return;
        }
        if (runningTotalUncompressed + entryBytes > ZIP_LIMITS.MAX_UNCOMPRESSED_BYTES) {
          fail(
            new ZipSecurityError(
              'ZIP_BOMB_UNCOMPRESSED_LIMIT',
              'Açılmış arxiv ölçüsü 50MB təhlükəsizlik limitini aşır (Zip Bomb müdafiəsi)'
            )
          );
          return;
        }
        const isTextEntry =
          entry.fileName.endsWith('.json') || entry.fileName.endsWith('.svg');
        const maxRatio = isTextEntry
          ? ZIP_LIMITS.MAX_TEXT_COMPRESSION_RATIO
          : ZIP_LIMITS.MAX_BINARY_COMPRESSION_RATIO;

        if (
          entryBytes > ZIP_LIMITS.RATIO_CHECK_THRESHOLD_BYTES &&
          entry.compressedSize > 0 &&
          entryBytes / entry.compressedSize > maxRatio
        ) {
          fail(
            new ZipSecurityError(
              'ZIP_BOMB_RATIO',
              `Şübhəli sıxılma nisbəti (>${maxRatio}:1) aşkar edildi: ${entry.fileName}`
            )
          );
          return;
        }
        chunks.push(chunk);
      });

      readStream.on('error', () => {
        fail(
          new ZipSecurityError(
            'ZIP_STREAM_ERROR',
            `Arxiv oxuma xətası: ${entry.fileName}`
          )
        );
      });

      readStream.on('end', () => {
        if (!aborted) {
          resolve(Buffer.concat(chunks));
        }
      });
    });
  });
}

export async function inspectAndExtractWeLiveZip(
  archiveBuffer: Buffer
): Promise<ExtractedZipPackage> {
  if (archiveBuffer.length === 0) {
    throw new ZipSecurityError('EMPTY_ARCHIVE', 'Yüklənmiş fayl boşdur');
  }
  if (archiveBuffer.length > ZIP_LIMITS.MAX_ARCHIVE_BYTES) {
    throw new ZipSecurityError(
      'ARCHIVE_TOO_LARGE',
      'Paket ölçüsü maksimum 25MB limitini aşır'
    );
  }
  // ZIP PK\x03\x04 or empty PK\x05\x06 magic header check
  const sig = archiveBuffer.subarray(0, 4);
  const isZipMagic =
    sig[0] === 0x50 && sig[1] === 0x4b && (sig[2] === 0x03 || sig[2] === 0x05);
  if (!isZipMagic) {
    throw new ZipSecurityError(
      'INVALID_MAGIC_BYTES',
      'Fayl həqiqi ZIP/.weblive formatında deyil (magic-byte uyğunsuzluğu)'
    );
  }

  const zipfile = await openZipFromBuffer(archiveBuffer);
  const rawFiles = new Map<string, Buffer>();
  let totalUncompressedBytes = 0;
  let fileCount = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      zipfile.on('error', (err) => {
        const msg = err instanceof Error ? err.message : 'ZIP arxivi xətası';
        const isSlip = msg.toLowerCase().includes('relative path');
        reject(
          new ZipSecurityError(
            isSlip ? 'ZIP_SLIP_DETECTED' : 'INVALID_ZIP',
            msg
          )
        );
      });

      zipfile.on('end', () => resolve());

      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (isSymlinkEntry(entry)) {
          reject(
            new ZipSecurityError(
              'SYMLINK_REJECTED',
              `Simvolik keçid (symlink) fayllarına icazə verilmir: ${entry.fileName}`
            )
          );
          return;
        }

        // Skip directory entries safely after path validation
        if (entry.fileName.endsWith('/')) {
          try {
            assertSafeRelativeZipPath(entry.fileName.slice(0, -1));
            zipfile.readEntry();
          } catch (e) {
            reject(e);
          }
          return;
        }

        fileCount += 1;
        if (fileCount > ZIP_LIMITS.MAX_FILES) {
          reject(
            new ZipSecurityError(
              'TOO_MANY_FILES',
              'Paket içindəki fayl sayı maksimum 1000 limitini aşır'
            )
          );
          return;
        }

        let safePath: string;
        try {
          safePath = assertSafeRelativeZipPath(entry.fileName);
        } catch (e) {
          reject(e);
          return;
        }

        const isRootJson = ROOT_JSON_FILES.has(safePath);
        const isAsset = safePath.startsWith('assets/');
        if (!isRootJson && !isAsset) {
          reject(
            new ZipSecurityError(
              'DISALLOWED_PATH',
              `İcazə verilməyən paket faylı/qovluğu: ${safePath}`
            )
          );
          return;
        }

        if (isAsset) {
          const ext = path.extname(safePath).toLowerCase();
          if (!ALLOWED_ASSET_EXTENSIONS.has(ext)) {
            reject(
              new ZipSecurityError(
                'DISALLOWED_ASSET_EXTENSION',
                `İcazə verilməyən fayl uzantısı (${ext || 'yoxdur'}): ${safePath}`
              )
            );
            return;
          }
        }

        readEntryWithDynamicByteGuard(zipfile, entry, totalUncompressedBytes)
          .then((buf) => {
            totalUncompressedBytes += buf.length;
            if (
              totalUncompressedBytes > ZIP_LIMITS.RATIO_CHECK_THRESHOLD_BYTES &&
              totalUncompressedBytes / archiveBuffer.length >
                ZIP_LIMITS.MAX_TEXT_COMPRESSION_RATIO
            ) {
              throw new ZipSecurityError(
                'ZIP_BOMB_RATIO',
                'Ümumi açılma nisbəti təhlükəsizlik həddini aşır'
              );
            }
            rawFiles.set(safePath, buf);
            zipfile.readEntry();
          })
          .catch(reject);
      });

      zipfile.readEntry();
    });
  } finally {
    try {
      zipfile.close();
    } catch {
      // already closed
    }
  }

  const manifestBuf = rawFiles.get('manifest.json');
  if (!manifestBuf) {
    throw new ZipSecurityError('MISSING_MANIFEST', 'Paketdə manifest.json tapılmadı');
  }

  let parsedManifestJson: unknown;
  try {
    parsedManifestJson = JSON.parse(manifestBuf.toString('utf8'));
  } catch {
    throw new ZipSecurityError('INVALID_MANIFEST_JSON', 'manifest.json düzgün JSON deyil');
  }

  const manifest = MANIFEST_SCHEMA.parse(parsedManifestJson);

  // Verify SHA-256 checksums for every section JSON
  const rawSections: Record<string, unknown> = {};
  for (const section of manifest.sections) {
    const fileName = `${section}.json`;
    const buf = rawFiles.get(fileName);
    if (!buf) {
      throw new ZipSecurityError(
        'MISSING_SECTION_FILE',
        `Manifest-də elan olunmuş bölmə tapılmadı: ${fileName}`
      );
    }
    const expectedHash = manifest.checksums[fileName];
    if (!expectedHash || sha256Hex(buf) !== expectedHash) {
      throw new ZipSecurityError(
        'CHECKSUM_MISMATCH',
        `SHA-256 checksum uyğunsuzluğu: ${fileName}`
      );
    }
    try {
      rawSections[section] = JSON.parse(buf.toString('utf8'));
    } catch {
      throw new ZipSecurityError(
        'INVALID_SECTION_JSON',
        `Bölmə faylı etibarlı JSON deyil: ${fileName}`
      );
    }
  }

  // Verify & sanitize every declared asset file
  const assetsByPath = new Map<string, ExtractedAssetFile>();
  for (const assetMeta of manifest.assets) {
    const safeAssetPath = assertSafeRelativeZipPath(assetMeta.path);
    const rawBuf = rawFiles.get(safeAssetPath);
    if (!rawBuf) {
      throw new ZipSecurityError(
        'MISSING_ASSET',
        `Manifest-də göstərilən media faylı tapılmadı: ${safeAssetPath}`
      );
    }
    const rawSha = sha256Hex(rawBuf);
    const checksumEntry = manifest.checksums[safeAssetPath];
    if (rawSha !== assetMeta.sha256 || (checksumEntry && checksumEntry !== rawSha)) {
      throw new ZipSecurityError(
        'ASSET_CHECKSUM_MISMATCH',
        `Media faylı checksum uyğunsuzluğu: ${safeAssetPath}`
      );
    }
    const ext = path.extname(safeAssetPath).toLowerCase();
    const verified = await verifyAssetMagicBytes(safeAssetPath, ext, rawBuf);
    assetsByPath.set(safeAssetPath, {
      zipPath: safeAssetPath,
      ext,
      mimeType: verified.mimeType,
      buffer: verified.buffer,
      sha256: sha256Hex(verified.buffer),
      sizeBytes: verified.buffer.length,
    });
  }

  return {
    manifest,
    rawSections,
    assetsByPath,
    totalUncompressedBytes,
    fileCount,
  };
}
