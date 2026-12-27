import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { cn } from '../../lib/utils/cn';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { MobileNav } from './MobileNav';
import { CommandPalette } from './CommandPalette';

export function AppLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 768 && window.innerWidth < 1200;
    }
    return false;
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      }
    };
    const handleResize = () => {
      const w = window.innerWidth;
      if (w >= 768 && w < 1200) {
        setSidebarCollapsed(true);
      } else if (w >= 1200) {
        setSidebarCollapsed(false);
      }
      if (w >= 768) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <div className="min-h-screen relative bg-[var(--wo-canvas)] text-[var(--wo-text-primary)] overflow-x-clip">
      {/* Ambient #FF4E00 Gradient Mesh Orbs for Glassmorphism Depth */}
      <div
        aria-hidden="true"
        className="fixed -top-28 -left-24 w-[480px] h-[480px] rounded-full blur-[120px] pointer-events-none z-0"
        style={{ background: 'var(--wo-orb-primary)' }}
      />
      <div
        aria-hidden="true"
        className="fixed bottom-[-140px] right-[4%] w-[560px] h-[560px] rounded-full blur-[140px] pointer-events-none z-0"
        style={{ background: 'var(--wo-orb-secondary)' }}
      />
      <div
        aria-hidden="true"
        className="fixed top-[38%] left-[44%] w-[360px] h-[360px] rounded-full blur-[140px] pointer-events-none z-0"
        style={{ background: 'var(--wo-orb-tertiary)' }}
      />

      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />

      <Topbar
        sidebarCollapsed={sidebarCollapsed}
        onOpenCommandPalette={() => setCommandOpen(true)}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
      />

      <main
        className={cn(
          'relative z-10 pt-14 md:pt-[72px] pb-24 md:pb-10 min-h-screen transition-all duration-200',
          sidebarCollapsed ? 'md:pl-[80px]' : 'md:pl-[272px]'
        )}
      >
        <div className="w-full max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7">
          <Outlet />
        </div>
      </main>

      <MobileNav
        drawerOpen={mobileMenuOpen}
        onOpenDrawer={() => setMobileMenuOpen(true)}
        onCloseDrawer={() => setMobileMenuOpen(false)}
      />

      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
    </div>
  );
}
