import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Infinity as InfinityIcon } from 'lucide-react';
import { GlassCard } from '../../../components/ui';
import { cn } from '../../../lib/utils/cn';

interface AuthCardShellProps {
  activeTab: 'login' | 'register';
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function AuthCardShell({
  activeTab,
  title,
  subtitle,
  children,
}: AuthCardShellProps) {
  return (
    <div className="min-h-screen relative flex items-center justify-center p-4 sm:p-6 bg-[var(--wo-canvas)] overflow-hidden">
      <div
        aria-hidden="true"
        className="fixed -top-28 -left-24 w-[460px] h-[460px] rounded-full blur-[130px] pointer-events-none"
        style={{ background: 'var(--wo-orb-primary)' }}
      />
      <div
        aria-hidden="true"
        className="fixed -bottom-28 -right-24 w-[480px] h-[480px] rounded-full blur-[140px] pointer-events-none"
        style={{ background: 'var(--wo-orb-secondary)' }}
      />

      <GlassCard
        variant="strong"
        padding="md"
        className="relative z-10 w-full max-w-[460px] p-6 sm:p-7 border border-[var(--wo-glass-border-strong)] shadow-[0_24px_80px_rgba(0,0,0,0.45)]"
      >
        <div className="flex flex-col items-center text-center mb-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#FF4E00] to-[#ff8c42] flex items-center justify-center text-white shadow-[0_10px_28px_rgba(255,78,0,0.42)] mb-3">
            <InfinityIcon className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
            {title}
          </h1>
          <p className="text-xs text-[var(--wo-text-muted)] mt-1 leading-relaxed max-w-sm">
            {subtitle}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Giriş və qeydiyyat"
          className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl glass-surface-subtle mb-4"
        >
          <Link
            to="/login"
            role="tab"
            aria-selected={activeTab === 'login'}
            className={cn(
              'min-h-[40px] rounded-xl text-xs font-semibold flex items-center justify-center transition-all',
              activeTab === 'login'
                ? 'bg-[#FF4E00] text-white shadow-[0_4px_14px_rgba(255,78,0,0.35)]'
                : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-white/5'
            )}
          >
            Daxil ol
          </Link>
          <Link
            to="/register"
            role="tab"
            aria-selected={activeTab === 'register'}
            className={cn(
              'min-h-[40px] rounded-xl text-xs font-semibold flex items-center justify-center transition-all',
              activeTab === 'register'
                ? 'bg-[#FF4E00] text-white shadow-[0_4px_14px_rgba(255,78,0,0.35)]'
                : 'text-[var(--wo-text-secondary)] hover:text-[var(--wo-text-primary)] hover:bg-white/5'
            )}
          >
            Qeydiyyat
          </Link>
        </div>

        {children}
      </GlassCard>
    </div>
  );
}
