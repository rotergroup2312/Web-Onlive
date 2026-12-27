import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFileNameFromUrl,
  formatMediaBytes,
  isAllowedMediaExtension,
  isPreviewableImageUrl,
  validateMediaLinkUrl,
} from './mediaValidation';

test('isAllowedMediaExtension enforces safe media extensions only', () => {
  assert.equal(isAllowedMediaExtension('hero.webp'), true);
  assert.equal(isAllowedMediaExtension('LOGO.SVG'), true);
  assert.equal(isAllowedMediaExtension('catalog.pdf'), true);
  assert.equal(isAllowedMediaExtension('payload.exe'), false);
  assert.equal(isAllowedMediaExtension('shell.php'), false);
  assert.equal(isAllowedMediaExtension('noextension'), false);
});

test('validateMediaLinkUrl accepts public http/https URLs and blocks unsafe schemes and private/internal hosts', () => {
  const valid = validateMediaLinkUrl('https://cdn.example.com/images/banner.webp');
  assert.equal(valid.ok, true);

  assert.equal(validateMediaLinkUrl('javascript:alert(1)').ok, false);
  assert.equal(validateMediaLinkUrl('data:text/html,<script>alert(1)</script>').ok, false);
  assert.equal(validateMediaLinkUrl('http://localhost:3000/secret.png').ok, false);
  assert.equal(validateMediaLinkUrl('http://127.0.0.1/admin.png').ok, false);
  assert.equal(validateMediaLinkUrl('http://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(validateMediaLinkUrl('http://192.168.1.10/cam.jpg').ok, false);
  assert.equal(validateMediaLinkUrl('http://10.0.0.5/internal.png').ok, false);

  // Internal /api/assets only allowed when explicitly permitted
  assert.equal(validateMediaLinkUrl('/api/assets/org-1/asset-1', false).ok, false);
  assert.equal(validateMediaLinkUrl('/api/assets/org-1/asset-1', true).ok, true);
});

test('formatting and preview helpers return expected values', () => {
  assert.equal(formatMediaBytes(512), '512 B');
  assert.equal(formatMediaBytes(214 * 1024), '214 KB');
  assert.equal(extractFileNameFromUrl('https://cdn.example.com/a/b/hero-banner.webp?v=2'), 'hero-banner.webp');
  assert.equal(isPreviewableImageUrl('https://cdn.example.com/pic.webp'), true);
  assert.equal(isPreviewableImageUrl('/api/assets/org-1/doc-1', 'application/pdf'), false);
});
