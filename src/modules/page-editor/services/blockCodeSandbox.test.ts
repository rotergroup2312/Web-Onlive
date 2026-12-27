import test from 'node:test';
import assert from 'node:assert/strict';
import type { PageBlock } from '../types';
import {
  BLOCK_HTML_LIMIT,
  buildBlockSandboxSrcDoc,
  canonicalBlocksJson,
  clampSandboxHeight,
  generateDefaultBlockCss,
  generateDefaultBlockHtml,
  hasBlockCustomCode,
  neutralizeScriptClose,
  neutralizeStyleClose,
  validateBlocksForPublish,
  validateJsSyntaxClient,
} from './blockCodeSandbox';

const SAMPLE_BLOCK: PageBlock = {
  id: 'blk-hero-test',
  type: 'hero',
  visible: true,
  props: {
    heading: 'Bakı <Elektronika> & "Servis"',
    subheading: 'Sürətli çatdırılma',
    ctaLabel: 'Sifariş et',
    accentColor: '#FF4E00',
  },
};

test('generateDefaultBlockHtml escapes visual fields and builds semantic block markup', () => {
  const html = generateDefaultBlockHtml(SAMPLE_BLOCK);
  assert.equal(html.includes('&lt;Elektronika&gt;'), true);
  assert.equal(html.includes('<Elektronika>'), false);
  assert.equal(html.includes('class="wo-cta"'), true);
  assert.equal(html.includes('Sifariş et'), true);
});

test('neutralizeStyleClose and neutralizeScriptClose prevent tag breakout in srcDoc', () => {
  assert.equal(
    neutralizeStyleClose('body { color: red; }</style><script>evil()</script>').includes('</style>'),
    false
  );
  assert.equal(
    neutralizeScriptClose('console.log(1);</script><img src=x>').includes('</script>'),
    false
  );
});

test('buildBlockSandboxSrcDoc enforces strict CSP, DOMContentLoaded instrumentation, zero body padding on customHtml, and safe injection', () => {
  const customBlock: PageBlock = {
    ...SAMPLE_BLOCK,
    props: {
      ...SAMPLE_BLOCK.props,
      codeEnabled: true,
      customHtml: '<section class="wo-hero" id="woHero">Salam Web Onlive</section>',
      customCss: '.wo-hero { min-height: 100vh; }</style>',
      customJs: 'document.getElementById("woHero").dataset.ready = "1";</script>',
    },
  };

  const doc = buildBlockSandboxSrcDoc(customBlock, 'dark');
  assert.equal(doc.includes('http-equiv="Content-Security-Policy"'), true);
  assert.equal(doc.includes("default-src 'none'"), true);
  assert.equal(doc.includes('padding: 0;'), true);
  assert.equal(doc.includes('wo-fallback-wrap"><section class="wo-hero"'), false);
  assert.equal(doc.includes('<section class="wo-hero" id="woHero">Salam Web Onlive</section>'), true);
  assert.equal(doc.includes('.wo-hero { min-height: 100vh; }<\\/style>'), true);
  assert.equal(doc.includes('dataset.ready = "1";<\\/script>'), true);
  assert.equal(doc.includes('wo-block-console'), true);
  assert.equal(doc.includes('DOMContentLoaded'), true);
});

test('hasBlockCustomCode and clampSandboxHeight handle edge cases deterministically', () => {
  assert.equal(hasBlockCustomCode(SAMPLE_BLOCK), false);
  assert.equal(
    hasBlockCustomCode({
      ...SAMPLE_BLOCK,
      props: { ...SAMPLE_BLOCK.props, customCss: '.wo-block { padding: 12px; }' },
    }),
    true
  );

  assert.equal(clampSandboxHeight(NaN), 460);
  assert.equal(clampSandboxHeight(50), 180);
  assert.equal(clampSandboxHeight(2500), 1200);
  assert.equal(clampSandboxHeight(540.4), 540);
});

test('generateDefaultBlockCss references block accent color cleanly', () => {
  const css = generateDefaultBlockCss(SAMPLE_BLOCK);
  assert.equal(css.includes('#FF4E00'), true);
  assert.equal(css.includes('.wo-block'), true);
});

test('validateJsSyntaxClient and validateBlocksForPublish catch errors and warnings accurately', () => {
  assert.equal(validateJsSyntaxClient('const x = 1 + 2;'), null);
  assert.notEqual(validateJsSyntaxClient('const x = (;'), null);

  const noVisible = validateBlocksForPublish([{ ...SAMPLE_BLOCK, visible: false }]);
  assert.equal(noVisible.valid, false);
  assert.equal(noVisible.errors.length, 1);

  const tooLargeAndSyntax = validateBlocksForPublish([
    {
      ...SAMPLE_BLOCK,
      props: {
        ...SAMPLE_BLOCK.props,
        codeEnabled: true,
        customHtml: 'a'.repeat(BLOCK_HTML_LIMIT + 1),
        customJs: 'function broken( {',
      },
    },
  ]);
  assert.equal(tooLargeAndSyntax.valid, false);
  assert.equal(tooLargeAndSyntax.errors.length, 2);

  const disabledWithCode = validateBlocksForPublish([
    {
      ...SAMPLE_BLOCK,
      props: {
        ...SAMPLE_BLOCK.props,
        codeEnabled: false,
        customHtml: '<div>Draft code</div>',
      },
    },
  ]);
  assert.equal(disabledWithCode.valid, true);
  assert.equal(disabledWithCode.warnings.length, 1);
});

test('canonicalBlocksJson normalizes undefined vs false codeEnabled consistently', () => {
  const a = canonicalBlocksJson([SAMPLE_BLOCK]);
  const b = canonicalBlocksJson([
    { ...SAMPLE_BLOCK, props: { ...SAMPLE_BLOCK.props, codeEnabled: false } },
  ]);
  assert.equal(a, b);
});
