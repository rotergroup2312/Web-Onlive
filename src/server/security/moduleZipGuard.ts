import path from 'node:path';
import yauzl from 'yauzl';
import { fileTypeFromBuffer } from 'file-type';
import { sanitizeSvgBuffer } from './sanitizer';
import { sha256Hex } from './signing';
import { assertSafeRelativeZipPath, ZipSecurityError } from './zipGuard';

export const MODULE_ZIP_LIMITS = {
  MAX_ARCHIVE_BYTES: 10 * 1024 * 1024, // 10 MB
  MAX_UNCOMPRESSED_BYTES: 20 * 1024 * 1024, // 20 MB
  MAX_ENTRY_BYTES: 2 * 1024 * 1024, // 2 MB
  MAX_FILES: 200,
  MAX_BINARY_COMPRESSION_RATIO: 12,
  MAX_TEXT_COMPRESSION_RATIO: 60,
  RATIO_CHECK_THRESHOLD_BYTES: 32 * 1024,
} as const;

export const ALLOWED_MODULE_ZIP_EXTENSIONS = new Set([
  '.html',
  '.css',
  '.js',
  '.ts',
  '.json',
  '.svg',
  '.png',
  '.jpg',
  '.webp',
  '.woff2',
]);

const TEXT_EXTENSIONS = new Set(['.html', '.css', '.js', '.ts', '.json', '.svg']);

const EXT_TO_MIME: Record<string, string[]> = {
  '.html': ['text/html'],
  '.css': ['text/css'],
  '.js': ['application/javascript'],
  '.ts': ['application/typescript'],
  '.json': ['application/json'],
  '.svg': ['image/svg+xml'],
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.webp': ['image/webp'],
  '.woff2': ['font/woff2', 'application/font-woff2'],
};

export interface ExtractedModuleZipFile {
  zipPath: string;
  ext: string;
  mimeType: string;
  buffer: Buffer;
  sha256: string;
  sizeBytes: number;
}

export interface ExtractedModuleArchive {
  files: Map<string, ExtractedModuleZipFile>;
  entryPath: string;
  totalUncompressedBytes: number;
  fileCount: number;
}

function isSymlinkEntry(entry: yauzl.Entry): boolean {
  const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
  return mode === 0o120000;
}

function hasSuspiciousPolyglotHeader(buf: Buffer): boolean {
  const head = buf.subarray(0, 512).toString('latin1').toLowerCase();
  if (buf.subarray(0, 2).toString('latin1') === 'MZ') return true;
  if (buf.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return true;
  if (head.includes('<?php')) return true;
  return false;
}

async function verifyModuleFileContent(
  entryPath: string,
  ext: string,
  rawBuf: Buffer
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (ext === '.svg') {
    if (
      hasSuspiciousPolyglotHeader(rawBuf) ||
      rawBuf.subarray(0, 512).toString('latin1').toLowerCase().includes('<script')
    ) {
      throw new ZipSecurityError(
        'POLYGLOT_REJECTED',
        `SVG faylında zərərli başlıq aşkar edildi: ${entryPath}`
      );
    }
    const cleanSvg = sanitizeSvgBuffer(rawBuf);
    return { buffer: cleanSvg, mimeType: 'image/svg+xml' };
  }

  if (ext === '.woff2') {
    if (rawBuf.length < 4 || rawBuf.subarray(0, 4).toString('ascii') !== 'wOF2') {
      throw new ZipSecurityError(
        'INVALID_MAGIC_BYTES',
        `WOFF2 magic-byte uyğunsuzluğu: ${entryPath}`
      );
    }
    return { buffer: rawBuf, mimeType: 'font/woff2' };
  }

  if (TEXT_EXTENSIONS.has(ext)) {
    if (rawBuf.includes(0)) {
      throw new ZipSecurityError(
        'BINARY_IN_TEXT_REJECTED',
        `Mətn faylında null-byte (ikili məzmun) aşkar edildi: ${entryPath}`
      );
    }
    if (ext === '.json') {
      try {
        JSON.parse(rawBuf.toString('utf8'));
      } catch {
        throw new ZipSecurityError(
          'INVALID_JSON_FILE',
          `Etibarsız JSON faylı: ${entryPath}`
        );
      }
    }
    return { buffer: rawBuf, mimeType: EXT_TO_MIME[ext]?.[0] ?? 'text/plain' };
  }

  // Binary images (.png, .jpg, .webp)
  const binaryHead = rawBuf.subarray(0, 512).toString('latin1').toLowerCase();
  if (hasSuspiciousPolyglotHeader(rawBuf) || binaryHead.includes('<script')) {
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
            new ZipSecurityError('INVALID_ZIP', 'Etibarsız və ya zədələnmiş ZIP arxivi')
          );
          return;
        }
        resolve(zipfile);
      }
    );
  });
}

function readEntryGuarded(
  zipfile: yauzl.ZipFile,
  entry: yauzl.Entry,
  ext: string,
  runningTotalBytes: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (entry.uncompressedSize > MODULE_ZIP_LIMITS.MAX_ENTRY_BYTES) {
      reject(
        new ZipSecurityError(
          'ENTRY_TOO_LARGE',
          `Fayl 2MB limitini aşır: ${entry.fileName}`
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

      const fail = (secErr: ZipSecurityError) => {
        if (aborted) return;
        aborted = true;
        readStream.destroy();
        reject(secErr);
      };

      readStream.on('data', (chunk: Buffer) => {
        entryBytes += chunk.length;
        if (entryBytes > MODULE_ZIP_LIMITS.MAX_ENTRY_BYTES) {
          fail(
            new ZipSecurityError(
              'ENTRY_TOO_LARGE',
              `Fayl axını 2MB limitini aşdı: ${entry.fileName}`
            )
          );
          return;
        }
        if (runningTotalBytes + entryBytes > MODULE_ZIP_LIMITS.MAX_UNCOMPRESSED_BYTES) {
          fail(
            new ZipSecurityError(
              'ZIP_BOMB_UNCOMPRESSED_LIMIT',
              'Açılmış modul arxivi maksimum 20MB təhlükəsizlik limitini aşır'
            )
          );
          return;
        }
        const maxRatio = TEXT_EXTENSIONS.has(ext)
          ? MODULE_ZIP_LIMITS.MAX_TEXT_COMPRESSION_RATIO
          : MODULE_ZIP_LIMITS.MAX_BINARY_COMPRESSION_RATIO;

        if (
          entryBytes > MODULE_ZIP_LIMITS.RATIO_CHECK_THRESHOLD_BYTES &&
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

export async function inspectAndExtractModuleZip(
  archiveBuffer: Buffer
): Promise<ExtractedModuleArchive> {
  if (archiveBuffer.length === 0) {
    throw new ZipSecurityError('EMPTY_ARCHIVE', 'Yüklənmiş ZIP faylı boşdur');
  }
  if (archiveBuffer.length > MODULE_ZIP_LIMITS.MAX_ARCHIVE_BYTES) {
    throw new ZipSecurityError(
      'ARCHIVE_TOO_LARGE',
      'ZIP arxivi maksimum 10MB limitini aşır'
    );
  }

  const sig = archiveBuffer.subarray(0, 4);
  const isZipMagic =
    sig[0] === 0x50 && sig[1] === 0x4b && (sig[2] === 0x03 || sig[2] === 0x05);
  if (!isZipMagic) {
    throw new ZipSecurityError(
      'INVALID_MAGIC_BYTES',
      'Yüklənmiş fayl həqiqi ZIP arxivi deyil (magic-byte uyğunsuzluğu)'
    );
  }

  const zipfile = await openZipFromBuffer(archiveBuffer);
  const rawEntries: Array<{ path: string; ext: string; buffer: Buffer }> = [];
  let totalUncompressedBytes = 0;
  let fileCount = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      zipfile.on('error', (err) => {
        const msg = err instanceof Error ? err.message : 'ZIP arxivi xətası';
        const isSlip = msg.toLowerCase().includes('relative path');
        reject(
          new ZipSecurityError(isSlip ? 'ZIP_SLIP_DETECTED' : 'INVALID_ZIP', msg)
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
        if (fileCount > MODULE_ZIP_LIMITS.MAX_FILES) {
          reject(
            new ZipSecurityError(
              'TOO_MANY_FILES',
              `ZIP arxivində maksimum ${MODULE_ZIP_LIMITS.MAX_FILES} fayla icazə verilir`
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

        // Ignore macOS metadata resource fork files safely if inside __MACOSX
        if (safePath.startsWith('__MACOSX/') || safePath === '.DS_Store') {
          zipfile.readEntry();
          return;
        }

        const ext = path.extname(safePath).toLowerCase();
        if (!ALLOWED_MODULE_ZIP_EXTENSIONS.has(ext)) {
          reject(
            new ZipSecurityError(
              'DISALLOWED_MODULE_EXTENSION',
              `İcazə verilməyən fayl uzantısı (${ext || 'yoxdur'}): ${safePath}. İcazəli uzantılar: html, css, js, ts, json, svg, png, jpg, webp, woff2`
            )
          );
          return;
        }

        readEntryGuarded(zipfile, entry, ext, totalUncompressedBytes)
          .then((buf) => {
            totalUncompressedBytes += buf.length;
            rawEntries.push({ path: safePath, ext, buffer: buf });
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
      // ignore close error
    }
  }

  const files = new Map<string, ExtractedModuleZipFile>();
  for (const item of rawEntries) {
    const verified = await verifyModuleFileContent(item.path, item.ext, item.buffer);
    files.set(item.path, {
      zipPath: item.path,
      ext: item.ext,
      mimeType: verified.mimeType,
      buffer: verified.buffer,
      sha256: sha256Hex(verified.buffer),
      sizeBytes: verified.buffer.length,
    });
  }

  if (!files.has('index.html')) {
    throw new ZipSecurityError(
      'MISSING_INDEX_HTML',
      'ZIP arxivinin kökündə giriş faylı (index.html) məcburidir'
    );
  }

  return {
    files,
    entryPath: 'index.html',
    totalUncompressedBytes,
    fileCount: files.size,
  };
}
