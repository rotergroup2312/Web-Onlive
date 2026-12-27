import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModuleSandboxSrcDoc,
  escapeHtml,
  hasModuleCode,
  MODULE_SANDBOX_CSP,
  neutralizeScriptClose,
  neutralizeStyleClose,
  validateJsSyntaxBasic,
} from './moduleSandbox';

test('escapeHtml and tag close neutralizers prevent breakout XSS', () => {
  assert.equal(
    escapeHtml('<img src=x onerror="alert(1)">'),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'
  );
  assert.equal(
    neutralizeStyleClose('body { color: red; }</style><script>alert(1)</script>'),
    'body { color: red; }<\\/style><script>alert(1)</script>'
  );
  assert.equal(
    neutralizeScriptClose('console.log(1);</SCRIPT><img src=x>'),
    'console.log(1);<\\/script><img src=x>'
  );
});

test('buildModuleSandboxSrcDoc enforces CSP, escapes fallback metadata, and executes JS + compiled TS', () => {
  const emptyDoc = buildModuleSandboxSrcDoc(
    {
      moduleId: 'sm-1',
      title: 'Açılış <script>alert(1)</script>',
      subtitle: 'Təsvir "xss"',
      inputMode: 'editor',
      htmlCode: null,
      cssCode: null,
      jsCode: null,
      tsCode: null,
      compiledJs: null,
    },
    'dark'
  );

  assert.equal(emptyDoc.includes(MODULE_SANDBOX_CSP), true);
  assert.equal(emptyDoc.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(emptyDoc.includes('Təsvir &quot;xss&quot;'), true);

  const defaultSubtitleDoc = buildModuleSandboxSrcDoc(
    {
      moduleId: 'sm-default',
      title: 'Boş Modul',
      inputMode: 'editor',
    },
    'dark'
  );
  assert.equal(defaultSubtitleDoc.includes('standart konfiqurasiya rejimi'), true);

  const codeDoc = buildModuleSandboxSrcDoc(
    {
      moduleId: 'mod-42',
      title: 'Canlı Kart',
      inputMode: 'editor',
      htmlCode:
        '<meta http-equiv="Content-Security-Policy" content="default-src *"><div id="box">Salam</div>',
      cssCode: '#box { color: #FF4E00; }</style><script>hack()',
      jsCode: 'window.__jsRan = true;</script>',
      tsCode: 'const x: number = 1;',
      compiledJs: 'window.__tsRan = true;',
    },
    'light'
  );

  assert.equal(codeDoc.includes('default-src *'), false);
  assert.equal(codeDoc.includes('<\\/style><script>hack()'), true);
  assert.equal(codeDoc.includes('window.__jsRan = true;<\\/script>'), true);
  assert.equal(codeDoc.includes('window.__tsRan = true;'), true);
  assert.equal(codeDoc.includes('<div id="box">Salam</div>'), true);
});

test('hasModuleCode and validateJsSyntaxBasic detect custom code and syntax errors', () => {
  assert.equal(hasModuleCode({ htmlCode: null, cssCode: '', jsCode: null, tsCode: null }), false);
  assert.equal(hasModuleCode({ htmlCode: '<div>ok</div>' }), true);
  assert.equal(hasModuleCode({ zipFiles: [{ path: 'index.html' }] }), true);

  assert.equal(validateJsSyntaxBasic('const a = 1 + 2;'), null);
  assert.notEqual(validateJsSyntaxBasic('const a = ;'), null);
});
