import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { Button, GlassCard, Input, toast } from '../../../components/ui';

function buildMatrix(seedText: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = border || inner;
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inFinder =
        (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);
      if (inFinder) continue;
      hash = Math.imul(hash ^ (r * 31 + c * 17), 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}

export default function QrCodesPage() {
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const [label, setLabel] = useState('Masa #12 · Onlayn Menyu');
  const [url, setUrl] = useState(`${activeWebsite.domain}/menu`);

  const matrix = useMemo(() => buildMatrix(url || activeWebsite.domain), [url, activeWebsite.domain]);

  const downloadSvg = () => {
    const cells = matrix
      .flatMap((row, r) =>
        row.map((on, c) =>
          on ? `<rect x="${(c + 2) * 10}" y="${(r + 2) * 10}" width="10" height="10" rx="2" fill="#161311"/>` : ''
        )
      )
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 250"><rect width="250" height="250" rx="24" fill="#ffffff"/>${cells}</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `web-onlive-qr.svg`;
    link.click();
    URL.revokeObjectURL(link.href);
    toast('QR kod SVG formatında yükləndi', 'success');
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
          QR Kodlar
        </h1>
        <p className="text-sm text-[var(--wo-text-muted)] mt-1">
          Menyu, ödəniş və filiallar üçün SVG QR kod generatoru
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <GlassCard className="flex flex-col gap-4">
          <Input label="QR kod adı" value={label} onChange={(e) => setLabel(e.target.value)} />
          <Input label="Hədəf URL" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Button onClick={downloadSvg} leftIcon={<Download className="w-4 h-4" />}>
            SVG olaraq yüklə
          </Button>
        </GlassCard>

        <GlassCard className="flex flex-col items-center gap-4 text-center">
          <div className="bg-white p-5 rounded-3xl shadow-lg">
            <svg width="210" height="210" viewBox="0 0 250 250" aria-label="QR kod önizləməsi">
              <rect width="250" height="250" rx="20" fill="#ffffff" />
              {matrix.map((row, r) =>
                row.map((on, c) =>
                  on ? (
                    <rect
                      key={`${r}-${c}`}
                      x={(c + 2) * 10}
                      y={(r + 2) * 10}
                      width="10"
                      height="10"
                      rx="2"
                      fill="#161311"
                    />
                  ) : null
                )
              )}
            </svg>
          </div>
          <div>
            <p className="font-bold text-[var(--wo-text-primary)]">{label}</p>
            <p className="text-xs text-[var(--wo-text-muted)] mt-0.5">{url}</p>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
