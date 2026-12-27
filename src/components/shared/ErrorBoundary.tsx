import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button, GlassCard } from '../ui';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Web Onlive ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6">
          <GlassCard className="max-w-md w-full text-center flex flex-col items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-red-500/15 text-red-500 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[var(--wo-text-primary)]">
                Gözlənilməz xəta baş verdi
              </h1>
              <p className="text-sm text-[var(--wo-text-muted)] mt-1.5">
                {this.state.errorMessage || 'Zəhmət olmasa səhifəni yeniləyin.'}
              </p>
            </div>
            <Button
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.reload();
              }}
              leftIcon={<RotateCcw className="w-4 h-4" />}
            >
              Səhifəni yenilə
            </Button>
          </GlassCard>
        </div>
      );
    }

    return this.props.children;
  }
}
