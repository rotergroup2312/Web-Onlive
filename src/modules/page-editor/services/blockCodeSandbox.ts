import type { PageBlock } from '../types';

export const BLOCK_HTML_LIMIT = 50_000;
export const BLOCK_CSS_LIMIT = 30_000;
export const BLOCK_JS_LIMIT = 30_000;

export interface SandboxConsoleEntry {
  id: string;
  level: 'error' | 'warn';
  message: string;
  timestamp: string;
}

export interface PublishValidationIssue {
  blockId?: string;
  blockLabel: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface PublishValidationResult {
  valid: boolean;
  visibleCount: number;
  customCodeCount: number;
  errors: PublishValidationIssue[];
  warnings: PublishValidationIssue[];
}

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

export function hasBlockCustomCode(block: PageBlock): boolean {
  return Boolean(
    block.props.customHtml?.trim() ||
      block.props.customCss?.trim() ||
      block.props.customJs?.trim()
  );
}

export function clampSandboxHeight(rawHeight: unknown): number {
  if (typeof rawHeight !== 'number' || !Number.isFinite(rawHeight)) {
    return 460;
  }
  return Math.max(180, Math.min(1200, Math.round(rawHeight)));
}

export function canonicalBlocksJson(blocks: PageBlock[]): string {
  return JSON.stringify(
    blocks.map((b) => ({
      id: b.id,
      type: b.type,
      visible: b.visible,
      props: {
        heading: b.props.heading ?? '',
        subheading: b.props.subheading ?? '',
        ctaLabel: b.props.ctaLabel ?? undefined,
        accentColor: b.props.accentColor ?? undefined,
        imageUrl: b.props.imageUrl ?? undefined,
        htmlSnippet: b.props.htmlSnippet ?? undefined,
        customHtml: b.props.customHtml ?? undefined,
        customCss: b.props.customCss ?? undefined,
        customJs: b.props.customJs ?? undefined,
        codeEnabled: Boolean(b.props.codeEnabled),
        items: b.props.items ?? undefined,
      },
    }))
  );
}

export function validateJsSyntaxClient(js: string): string | null {
  if (!js.trim()) return null;
  try {
    // Parse-only check (returned function is never invoked)
    new Function(js);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export function validateBlocksForPublish(
  blocks: PageBlock[]
): PublishValidationResult {
  const errors: PublishValidationIssue[] = [];
  const warnings: PublishValidationIssue[] = [];
  const visibleBlocks = blocks.filter((b) => b.visible);
  const customCodeCount = visibleBlocks.filter((b) => Boolean(b.props.codeEnabled)).length;

  if (blocks.length === 0 || visibleBlocks.length === 0) {
    errors.push({
      blockLabel: 'Səhifə',
      severity: 'error',
      message: 'Yayımlamaq üçün ən azı 1 görünən blok olmalıdır.',
    });
  }

  for (const blk of blocks) {
    const label = blk.props.heading?.trim() || blk.type;
    const htmlLen = blk.props.customHtml?.length ?? 0;
    const cssLen = blk.props.customCss?.length ?? 0;
    const jsLen = blk.props.customJs?.length ?? 0;

    if (htmlLen > BLOCK_HTML_LIMIT) {
      errors.push({
        blockId: blk.id,
        blockLabel: label,
        severity: 'error',
        message: `HTML kodu maksimum ${BLOCK_HTML_LIMIT.toLocaleString()} simvol limitini keçir (${htmlLen.toLocaleString()}).`,
      });
    }
    if (cssLen > BLOCK_CSS_LIMIT) {
      errors.push({
        blockId: blk.id,
        blockLabel: label,
        severity: 'error',
        message: `CSS kodu maksimum ${BLOCK_CSS_LIMIT.toLocaleString()} simvol limitini keçir (${cssLen.toLocaleString()}).`,
      });
    }
    if (jsLen > BLOCK_JS_LIMIT) {
      errors.push({
        blockId: blk.id,
        blockLabel: label,
        severity: 'error',
        message: `JS kodu maksimum ${BLOCK_JS_LIMIT.toLocaleString()} simvol limitini keçir (${jsLen.toLocaleString()}).`,
      });
    }

    if (blk.props.codeEnabled && blk.props.customJs?.trim()) {
      const syntaxErr = validateJsSyntaxClient(blk.props.customJs);
      if (syntaxErr) {
        errors.push({
          blockId: blk.id,
          blockLabel: label,
          severity: 'error',
          message: `JS sintaksis xətası: ${syntaxErr}`,
        });
      }
    }

    if (hasBlockCustomCode(blk) && !blk.props.codeEnabled) {
      warnings.push({
        blockId: blk.id,
        blockLabel: label,
        severity: 'warning',
        message:
          'Bu blokda xüsusi kod yazılıb, lakin "Xüsusi kod rejimi" söndürülüb (standart blok kimi yayımlanacaq).',
      });
    }

    if (blk.visible && !blk.props.codeEnabled && !blk.props.heading?.trim()) {
      warnings.push({
        blockId: blk.id,
        blockLabel: label,
        severity: 'warning',
        message: 'Blok başlığı boşdur.',
      });
    }
  }

  return {
    valid: errors.length === 0,
    visibleCount: visibleBlocks.length,
    customCodeCount,
    errors,
    warnings,
  };
}

export function generateDefaultBlockHtml(block: PageBlock): string {
  const heading = escapeHtml(block.props.heading || '');
  const subheading = escapeHtml(block.props.subheading || '');
  const ctaLabel = block.props.ctaLabel ? escapeHtml(block.props.ctaLabel) : '';
  const items = block.props.items ?? [];

  const itemsHtml =
    items.length > 0
      ? `\n  <div class="wo-grid">\n${items
          .map(
            (item) =>
              `    <article class="wo-card">\n      <div class="wo-card-head">\n        <h4>${escapeHtml(
                item.title
              )}</h4>${
                item.meta
                  ? `\n        <span class="wo-meta">${escapeHtml(item.meta)}</span>`
                  : ''
              }\n      </div>\n      <p>${escapeHtml(item.detail)}</p>\n    </article>`
          )
          .join('\n')}\n  </div>`
      : '';

  const ctaHtml = ctaLabel
    ? `\n  <button type="button" class="wo-cta">${ctaLabel}</button>`
    : '';

  return `<section class="wo-block wo-block-${escapeHtml(block.type)}">
  <span class="wo-badge">${escapeHtml(block.type.toUpperCase())}</span>
  <h2 class="wo-heading">${heading}</h2>
  <p class="wo-subheading">${subheading}</p>${ctaHtml}${itemsHtml}
</section>`;
}

export function generateDefaultBlockCss(block: PageBlock): string {
  const accent = block.props.accentColor || '#FF4E00';
  return `.wo-block {
  padding: 28px;
  border-radius: 20px;
  background: var(--wo-surface);
  border: 1px solid var(--wo-border);
  color: var(--wo-text);
  font-family: system-ui, -apple-system, sans-serif;
}

.wo-badge {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  padding: 4px 10px;
  border-radius: 10px;
  background: ${accent}22;
  color: ${accent};
  margin-bottom: 12px;
}

.wo-heading {
  margin: 0 0 8px;
  font-size: 24px;
  line-height: 1.25;
  font-weight: 700;
}

.wo-subheading {
  margin: 0 0 18px;
  font-size: 14px;
  line-height: 1.6;
  color: var(--wo-muted);
}

.wo-cta {
  border: 0;
  padding: 10px 18px;
  border-radius: 12px;
  background: ${accent};
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.15s ease, opacity 0.15s ease;
}

.wo-cta:hover {
  transform: translateY(-1px);
  opacity: 0.94;
}

.wo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  margin-top: 18px;
}

.wo-card {
  padding: 14px;
  border-radius: 14px;
  background: var(--wo-card-bg);
  border: 1px solid var(--wo-border);
}

.wo-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.wo-card h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
}

.wo-meta {
  font-size: 12px;
  font-weight: 700;
  color: ${accent};
}

.wo-card p {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--wo-muted);
}`;
}

export function generateDefaultBlockJs(_block: PageBlock): string {
  return `// Blok daxilində interaktiv JS (təcrid olunmuş sandbox)
const ctaBtn = document.querySelector('.wo-cta');
if (ctaBtn) {
  let clicks = 0;
  ctaBtn.addEventListener('click', () => {
    clicks += 1;
    ctaBtn.textContent = \`Klikləndi (\${clicks})\`;
  });
}`;
}

export function buildBlockSandboxSrcDoc(
  block: PageBlock,
  themeResolved: 'dark' | 'light' = 'dark'
): string {
  const accent = block.props.accentColor || '#FF4E00';
  const hasCustomHtml = Boolean(block.props.customHtml?.trim());
  const htmlContent = hasCustomHtml
    ? block.props.customHtml!
    : `<div class="wo-fallback-wrap">${generateDefaultBlockHtml(block)}</div>`;
  const cssContent = neutralizeStyleClose(
    block.props.customCss?.trim() ? block.props.customCss : generateDefaultBlockCss(block)
  );
  const jsContent = block.props.customJs?.trim()
    ? neutralizeScriptClose(block.props.customJs)
    : '';

  const isDark = themeResolved === 'dark';
  const themeVars = isDark
    ? `--wo-bg: #161311; --wo-surface: rgba(255,255,255,0.04); --wo-card-bg: rgba(255,255,255,0.03); --wo-text: #F5F2EE; --wo-muted: #A8A29E; --wo-border: rgba(255,255,255,0.12); --wo-accent: ${escapeHtml(accent)};`
    : `--wo-bg: #FAF7F2; --wo-surface: #FFFFFF; --wo-card-bg: #F6F2EB; --wo-text: #1B1816; --wo-muted: #5C5550; --wo-border: rgba(27,24,22,0.12); --wo-accent: ${escapeHtml(accent)};`;

  const safeBlockId = JSON.stringify(block.id);

  return `<!DOCTYPE html>
<html lang="az">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data: https: http:; font-src data: https: http:;" />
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
    .wo-fallback-wrap {
      padding: 12px;
    }
    .wo-sandbox-error {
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
  <style>${cssContent}</style>
</head>
<body>
  ${htmlContent}
  <script>
    (function () {
      var blockId = ${safeBlockId};
      var sendLog = function (level, msg) {
        try {
          window.parent.postMessage(
            { type: 'wo-block-console', blockId: blockId, level: level, message: String(msg) },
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

      // Keep hash/javascript anchors from navigating srcDoc to parent URL while preserving click listeners
      document.addEventListener('click', function (ev) {
        var target = ev.target;
        var anchor = target && target.closest ? target.closest('a[href^="#"], a[href^="javascript:"]') : null;
        if (anchor) {
          ev.preventDefault();
          var href = anchor.getAttribute('href') || '';
          if (href.length > 1 && href.charAt(0) === '#') {
            try {
              var section = document.getElementById(href.slice(1));
              if (section && section.scrollIntoView) {
                section.scrollIntoView({ behavior: 'smooth' });
              }
            } catch (_) {}
          }
        }
      }, true);

      var lastSentHeight = 0;
      var reportHeight = function () {
        try {
          var bodyH = document.body ? document.body.scrollHeight : 0;
          var docH = document.documentElement ? document.documentElement.scrollHeight : 0;
          var h = Math.max(bodyH, docH);
          if (h > 0 && Math.abs(h - lastSentHeight) > 2) {
            lastSentHeight = h;
            window.parent.postMessage({ type: 'wo-block-resize', blockId: blockId, height: h }, '*');
          }
        } catch (_) {}
      };

      var runUserCode = function () {
        ${
          jsContent
            ? `try {
          ${jsContent}
        } catch (err) {
          var msg = err && err.message ? err.message : String(err);
          sendLog('error', msg);
          var box = document.createElement('div');
          box.className = 'wo-sandbox-error';
          box.textContent = 'JS Xətası: ' + msg;
          document.body.appendChild(box);
        }`
            : ''
        }
        setTimeout(reportHeight, 60);
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', runUserCode);
      } else {
        runUserCode();
      }

      window.addEventListener('load', reportHeight);
      if (typeof ResizeObserver !== 'undefined' && document.body) {
        new ResizeObserver(reportHeight).observe(document.body);
      }
      setTimeout(reportHeight, 50);
    })();
  </script>
</body>
</html>`;
}
