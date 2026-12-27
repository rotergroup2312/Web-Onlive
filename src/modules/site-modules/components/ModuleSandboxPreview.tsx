import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Eye, Terminal, Trash2 } from 'lucide-react';
import { cn } from '../../../lib/utils/cn';
import type { ModuleConsoleEntry } from '../types';
import {
  buildModuleSandboxSrcDoc,
  type ModuleCodeDraftInput,
} from '../services/moduleSandbox';

export interface ModuleSandboxPreviewProps {
  draft: ModuleCodeDraftInput;
  themeResolved?: 'dark' | 'light';
  minHeight?: number;
  debounceMs?: number;
}

export function ModuleSandboxPreview({
  draft,
  themeResolved = 'dark',
  minHeight = 260,
  debounceMs = 350,
}: ModuleSandboxPreviewProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [debouncedDraft, setDebouncedDraft] = useState<ModuleCodeDraftInput>(draft);
  const [frameHeight, setFrameHeight] = useState<number>(minHeight);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [consoleEntries, setConsoleEntries] = useState<ModuleConsoleEntry[]>([]);
  const isFirstRenderRef = useRef(true);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    setIsRefreshing(true);
    const timer = setTimeout(() => {
      setDebouncedDraft(draft);
      setConsoleEntries([]);
      setIsRefreshing(false);
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [draft, debounceMs]);

  const srcDoc = useMemo(
    () => buildModuleSandboxSrcDoc(debouncedDraft, themeResolved),
    [debouncedDraft, themeResolved]
  );

  const previewTargetId = debouncedDraft.moduleId || 'module-preview';

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const payload = event.data as
        | {
            type?: string;
            moduleId?: string;
            height?: unknown;
            level?: string;
            message?: unknown;
          }
        | undefined;
      if (!payload || payload.moduleId !== previewTargetId) return;

      if (payload.type === 'wo-module-resize' && typeof payload.height === 'number') {
        const clamped = Math.max(minHeight, Math.min(640, Math.round(payload.height)));
        setFrameHeight(clamped);
      } else if (payload.type === 'wo-module-console') {
        const msg =
          typeof payload.message === 'string'
            ? payload.message.slice(0, 500)
            : String(payload.message ?? '');
        if (!msg) return;
        setConsoleEntries((prev) => [
          ...prev.slice(-14),
          {
            id: `mod-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            level: payload.level === 'warn' ? 'warn' : 'error',
            message: msg,
            timestamp: new Date().toLocaleTimeString(),
          },
        ]);
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [previewTargetId, minHeight]);

  return (
    <div className="rounded-2xl border border-[var(--wo-glass-border)] overflow-hidden bg-[var(--wo-surface-subtle)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--wo-glass-border)]">
        <div className="flex items-center gap-2">
          <Eye className="w-3.5 h-3.5 text-[#FF4E00]" />
          <span className="text-xs font-bold text-[var(--wo-text-primary)]">
            Önbaxış
          </span>
          {isRefreshing && (
            <span className="text-[11px] text-[var(--wo-text-muted)]">
              Yenilənir...
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {consoleEntries.length > 0 && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-red-500/15 text-red-400 inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              {consoleEntries.length} xəta
            </span>
          )}
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#FF4E00]/12 text-[#FF4E00]">
            Sandbox (Təcrid olunmuş)
          </span>
        </div>
      </div>

      <iframe
        ref={iframeRef}
        title="Modul önbaxışı"
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        style={{ height: `${frameHeight}px` }}
        className="w-full border-0 block bg-transparent"
      />

      {consoleEntries.length > 0 && (
        <div
          data-testid="module-sandbox-error-log"
          className="px-3.5 py-2 bg-red-950/35 border-t border-red-500/30 flex flex-col gap-1"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-red-400 inline-flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" />
              İcra xətaları ({consoleEntries.length})
            </span>
            <button
              type="button"
              onClick={() => setConsoleEntries([])}
              className="text-[10px] font-semibold text-red-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Təmizlə
            </button>
          </div>
          <div className="max-h-24 overflow-y-auto flex flex-col gap-1 font-mono text-[11px]">
            {consoleEntries.map((entry) => (
              <div
                key={entry.id}
                className={cn(
                  'px-2 py-1 rounded bg-black/30 break-words',
                  entry.level === 'warn' ? 'text-amber-300' : 'text-red-300'
                )}
              >
                <span className="opacity-60 mr-2">[{entry.timestamp}]</span>
                <span>{entry.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
