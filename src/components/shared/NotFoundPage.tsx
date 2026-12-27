import { Compass, ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, GlassCard } from '../ui';

export function NotFoundPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="min-h-[65vh] flex items-center justify-center p-4">
      <GlassCard className="max-w-lg w-full text-center flex flex-col items-center gap-4 py-10">
        <div className="w-16 h-16 rounded-3xl bg-[#FF4E00]/15 text-[#FF4E00] flex items-center justify-center">
          <Compass className="w-8 h-8" />
        </div>
        <span className="text-xs font-bold tracking-widest uppercase text-[#FF4E00]">404</span>
        <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">
          {t('errors.404Title')}
        </h1>
        <p className="text-sm text-[var(--wo-text-muted)] max-w-md leading-relaxed">
          {t('errors.404Desc')}
        </p>
        <Button
          onClick={() => navigate('/')}
          leftIcon={<ArrowLeft className="w-4 h-4" />}
          className="mt-2"
        >
          {t('errors.goDashboard')}
        </Button>
      </GlassCard>
    </div>
  );
}
