import type { SiteModuleItem } from '../types';

export const MODULE_CODE_LIMITS = {
  HTML_BYTES: 100 * 1024,
  CSS_BYTES: 100 * 1024,
  JS_BYTES: 100 * 1024,
  TS_BYTES: 100 * 1024,
  ZIP_BUNDLE_BYTES: 1500 * 1024,
} as const;

export const MODULE_SANDBOX_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:;";

export function escapeHtml(raw: string): string {
  return String(raw)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function neutralizeStyleClose(css: string): string {
  return css.replace(/<\/style/gi, '<\\/style');
}

export function neutralizeScriptClose(js: string): string {
  return js.replace(/<\/script/gi, '<\\/script');
}

export function stripDangerousHtmlNodes(html: string): string {
  // Neutralize inline event attributes or javascript: hrefs in plain templates if needed?
  // Note: Inside sandbox="allow-scripts" (no allow-same-origin), author scripts run in an opaque origin.
  // Keep user HTML intact while preventing CSP meta overrides or </script> breakout.
  return html.replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, '');
}

export function hasModuleCode(mod: {
  htmlCode?: string | null;
  cssCode?: string | null;
  jsCode?: string | null;
  tsCode?: string | null;
  compiledJs?: string | null;
  zipFiles?: unknown[];
}): boolean {
  return Boolean(
    mod.htmlCode?.trim() ||
      mod.cssCode?.trim() ||
      mod.jsCode?.trim() ||
      mod.tsCode?.trim() ||
      mod.compiledJs?.trim() ||
      (Array.isArray(mod.zipFiles) && mod.zipFiles.length > 0)
  );
}

export function validateJsSyntaxBasic(js: string): string | null {
  if (!js.trim()) return null;
  try {
    new Function(js);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export interface ModuleCodeDraftInput {
  moduleId?: string;
  title?: string;
  subtitle?: string;
  inputMode: 'editor' | 'zip';
  htmlCode?: string | null;
  cssCode?: string | null;
  jsCode?: string | null;
  tsCode?: string | null;
  compiledJs?: string | null;
}

export function buildModuleSandboxSrcDoc(
  input: ModuleCodeDraftInput,
  themeResolved: 'dark' | 'light' = 'dark'
): string {
  const safeModuleId = JSON.stringify(input.moduleId || 'module-preview');
  const rawHtml = stripDangerousHtmlNodes(input.htmlCode ?? '');
  const rawCss = neutralizeStyleClose(input.cssCode ?? '');
  const rawJs = neutralizeScriptClose(input.jsCode ?? '');
  const rawCompiledTs = neutralizeScriptClose(input.compiledJs ?? '');

  const hasCustom = Boolean(
    rawHtml.trim() || rawCss.trim() || rawJs.trim() || rawCompiledTs.trim()
  );

  const fallbackHtml = `<div class="wo-empty-mod">
    <div class="wo-empty-badge">${escapeHtml(input.title || 'Sayt Modulu')}</div>
    <p>${escapeHtml(
      input.subtitle ||
        'Bu modul üçün hələ xüsusi HTML/CSS/JS kodu yazılmayıb (standart konfiqurasiya rejimi).'
    )}</p>
  </div>`;

  const bodyContent = rawHtml.trim() ? rawHtml : hasCustom ? '' : fallbackHtml;

  const isDark = themeResolved === 'dark';
  const themeVars = isDark
    ? '--wo-bg:#161311;--wo-surface:rgba(255,255,255,0.04);--wo-text:#F5F2EE;--wo-muted:#A8A29E;--wo-border:rgba(255,255,255,0.12);--wo-accent:#FF4E00;'
    : '--wo-bg:#FAF7F2;--wo-surface:#FFFFFF;--wo-text:#1B1816;--wo-muted:#5C5550;--wo-border:rgba(27,24,22,0.12);--wo-accent:#FF4E00;';

  const combinedScripts = [rawJs, rawCompiledTs].filter((s) => s.trim()).join('\n;\n');

  return `<!DOCTYPE html>
<html lang="az">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="${MODULE_SANDBOX_CSP}" />
  <style>
    :root { ${themeVars} }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--wo-bg);
      color: var(--wo-text);
      font-family: system-ui, -apple-system, sans-serif;
    }
    .wo-empty-mod {
      margin: 16px;
      padding: 20px;
      border-radius: 16px;
      border: 1px dashed var(--wo-border);
      background: var(--wo-surface);
      text-align: center;
    }
    .wo-empty-badge {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      color: var(--wo-accent);
      margin-bottom: 6px;
    }
    .wo-empty-mod p {
      margin: 0;
      font-size: 13px;
      color: var(--wo-muted);
      line-height: 1.5;
    }
    .wo-mod-error {
      margin: 10px 12px;
      padding: 8px 12px;
      border-radius: 10px;
      background: rgba(239,68,68,0.15);
      border: 1px solid rgba(239,68,68,0.4);
      color: #ef4444;
      font-size: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
  </style>
  <style>${rawCss}</style>
</head>
<body>
  ${bodyContent}
  <script>
    (function () {
      var moduleId = ${safeModuleId};
      var sendLog = function (level, msg) {
        try {
          window.parent.postMessage(
            { type: 'wo-module-console', moduleId: moduleId, level: level, message: String(msg) },
            '*'
          );
        } catch (_) {}
      };
      var origErr = console.error;
      var origWarn = console.warn;
      console.error = function () {
        var text = Array.prototype.slice.call(arguments).map(function (a) {
          return typeof a === 'object' ? (a && a.message ? a.message : JSON.stringify(a)) : String(a);
        }).join(' ');
        sendLog('error', text);
        if (origErr) origErr.apply(console, arguments);
      };
      console.warn = function () {
        var text = Array.prototype.slice.call(arguments).map(function (a) {
          return typeof a === 'object' ? (a && a.message ? a.message : JSON.stringify(a)) : String(a);
        }).join(' ');
        sendLog('warn', text);
        if (origWarn) origWarn.apply(console, arguments);
      };
      window.addEventListener('error', function (ev) {
        var detail = ev && ev.message ? ev.message : 'Naməlum JS xətası';
        if (ev && ev.lineno) detail += ' (sətir ' + ev.lineno + ')';
        sendLog('error', detail);
      });
      window.addEventListener('unhandledrejection', function (ev) {
        var reason = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : 'Promise xətası';
        sendLog('error', reason);
      });
      document.addEventListener('click', function (ev) {
        var target = ev.target;
        var anchor = target && target.closest ? target.closest('a[href^="#"], a[href^="javascript:"]') : null;
        if (anchor) ev.preventDefault();
      }, true);

      var lastH = 0;
      var reportHeight = function () {
        try {
          var h = Math.max(
            document.body ? document.body.scrollHeight : 0,
            document.documentElement ? document.documentElement.scrollHeight : 0
          );
          if (h > 0 && Math.abs(h - lastH) > 2) {
            lastH = h;
            window.parent.postMessage({ type: 'wo-module-resize', moduleId: moduleId, height: h }, '*');
          }
        } catch (_) {}
      };

      var runCode = function () {
        ${
          combinedScripts
            ? `try {
          ${combinedScripts}
        } catch (err) {
          var msg = err && err.message ? err.message : String(err);
          sendLog('error', msg);
          var box = document.createElement('div');
          box.className = 'wo-mod-error';
          box.textContent = 'İcra Xətası: ' + msg;
          document.body.appendChild(box);
        }`
            : ''
        }
        setTimeout(reportHeight, 50);
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', runCode);
      } else {
        runCode();
      }
      window.addEventListener('load', reportHeight);
      if (typeof ResizeObserver !== 'undefined' && document.body) {
        new ResizeObserver(reportHeight).observe(document.body);
      }
    })();
  </script>
</body>
</html>`;
}

export function moduleToDraftInput(mod: SiteModuleItem): ModuleCodeDraftInput {
  return {
    moduleId: mod.id,
    title: mod.title,
    subtitle: mod.subtitle,
    inputMode: mod.inputMode,
    htmlCode: mod.htmlCode,
    cssCode: mod.cssCode,
    jsCode: mod.jsCode,
    tsCode: mod.tsCode,
    compiledJs: mod.compiledJs,
  };
}
