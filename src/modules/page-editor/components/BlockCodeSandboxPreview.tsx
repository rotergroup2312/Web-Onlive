import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Code2, Terminal, Trash2 } from 'lucide-react';
import type { PageBlock } from '../types';
import {
  buildBlockSandboxSrcDoc,
  clampSandboxHeight,
  type SandboxConsoleEntry,
} from '../services/blockCodeSandbox';
import { cn } from '../../../lib/utils/cn';

export interface BlockCodeSandboxPreviewProps {
  block: PageBlock;
  themeResolved?: 'dark' | 'light';
  selected?: boolean;
  onSelect?: () => void;
  onEditCode?: () => void;
  minHeight?: number;
  debounceMs?: number;
  onConsoleEntries?: (entries: SandboxConsoleEntry[]) => void;
}

export function BlockCodeSandboxPreview({
  block,
  themeResolved = 'dark',
  selected = false,
  onSelect,
  onEditCode,
  minHeight,
  debounceMs = 350,
  onConsoleEntries,
}: BlockCodeSandboxPreviewProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const resolvedMinHeight =
    minHeight ?? (block.props.customHtml?.trim() ? 520 : 220);

  const [frameHeight, setFrameHeight] = useState<number>(resolvedMinHeight);
  const [debouncedBlock, setDebouncedBlock] = useState<PageBlock>(block);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [consoleEntries, setConsoleEntries] = useState<SandboxConsoleEntry[]>([]);
  const isFirstRenderRef = useRef(true);
  const onConsoleEntriesRef = useRef(onConsoleEntries);

  useEffect(() => {
    onConsoleEntriesRef.current = onConsoleEntries;
  }, [onConsoleEntries]);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    setIsRefreshing(true);
    const timer = setTimeout(() => {
      setDebouncedBlock(block);
      setConsoleEntries([]);
      onConsoleEntriesRef.current?.([]);
      setIsRefreshing(false);
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [block, debounceMs]);

  useEffect(() => {
    setFrameHeight((prev) => Math.max(prev, resolvedMinHeight));
  }, [resolvedMinHeight]);

  const srcDoc = useMemo(
    () => buildBlockSandboxSrcDoc(debouncedBlock, themeResolved),
    [debouncedBlock, themeResolved]
  );

  const hasJs = Boolean(debouncedBlock.props.customJs?.trim());

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const payload = event.data as
        | {
            type?: string;
            blockId?: string;
            height?: unknown;
            level?: string;
            message?: unknown;
          }
        | undefined;

      if (!payload || payload.blockId !== debouncedBlock.id) return;

      if (payload.type === 'wo-block-resize') {
        setFrameHeight(
          Math.max(resolvedMinHeight, clampSandboxHeight(payload.height))
        );
      } else if (payload.type === 'wo-block-console') {
        const msg =
          typeof payload.message === 'string'
            ? payload.message.slice(0, 600)
            : String(payload.message ?? '');
        if (!msg) return;
        const entry: SandboxConsoleEntry = {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          level: payload.level === 'warn' ? 'warn' : 'error',
          message: msg,
          timestamp: new Date().toLocaleTimeString(),
        };
        setConsoleEntries((prev) => {
          const next = [...prev.slice(-19), entry];
          onConsoleEntriesRef.current?.(next);
          return next;
        });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [debouncedBlock.id, resolvedMinHeight]);

  return (
    <section
      onClick={onSelect}
      className={cn(
        'relative border-b border-[var(--wo-glass-border)] last:border-0 transition-colors cursor-pointer group',
        selected && 'ring-2 ring-inset ring-[#FF4E00]/70'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[var(--wo-surface-subtle)] border-b border-[var(--wo-glass-border)]">
        <div className="flex items-center gap-2 min-w-0">
          <Code2 className="w-3.5 h-3.5 text-[#FF4E00] shrink-0" />
          <span className="text-[11px] font-bold text-[var(--wo-text-primary)] truncate">
            {debouncedBlock.props.heading || debouncedBlock.type} · Xüsusi Kod Sandbox
          </span>
          {isRefreshing && (
            <span className="text-[10px] font-medium text-[var(--wo-text-muted)]">
              Yenilənir...
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {consoleEntries.length > 0 && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-red-500/15 text-red-400 inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              {consoleEntries.length} xəta
            </span>
          )}
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#FF4E00]/12 text-[#FF4E00]">
            {hasJs ? 'HTML + CSS + JS (Sandbox)' : 'HTML + CSS (Sandbox)'}
          </span>
          {onEditCode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEditCode();
              }}
              className="text-[11px] font-semibold text-[#FF4E00] hover:underline cursor-pointer"
            >
              Redaktə et
            </button>
          )}
        </div>
      </div>

      <iframe
        ref={iframeRef}
        title={`${debouncedBlock.type} sandbox önizləməsi`}
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        style={{ height: `${frameHeight}px` }}
        className="w-full border-0 block bg-transparent"
      />

      {consoleEntries.length > 0 && (
        <div
          onClick={(e) => e.stopPropagation()}
          data-testid="sandbox-error-log"
          className="px-4 py-2.5 bg-red-950/40 border-t border-red-500/30 flex flex-col gap-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-red-400 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" />
              Xəta jurnalı ({consoleEntries.length})
            </span>
            <button
              type="button"
              onClick={() => {
                setConsoleEntries([]);
                onConsoleEntries?.([]);
              }}
              className="text-[10px] font-semibold text-red-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Təmizlə
            </button>
          </div>
          <div className="max-h-28 overflow-y-auto flex flex-col gap-1 font-mono text-[11px]">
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
    </section>
  );
}
