import { useEffect, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../lib/i18n';
import { useTheme } from '../lib/theme/useTheme';
import { FirebaseProvider } from '../lib/firebase/FirebaseProvider';
import { ErrorBoundary } from '../components/shared/ErrorBoundary';
import { ToastContainer } from '../components/ui';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppProviders({ children }: { children: ReactNode }) {
  const initTheme = useTheme((s) => s.initTheme);

  useEffect(() => {
    initTheme();
  }, [initTheme]);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <FirebaseProvider>
          {children}
          <ToastContainer />
        </FirebaseProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
