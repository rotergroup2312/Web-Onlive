import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, GlassCard } from '../ui';

export function ForbiddenPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="min-h-[65vh] flex items-center justify-center p-4">
      <GlassCard className="max-w-lg w-full text-center flex flex-col items-center gap-4 py-10">
        <div className="w-16 h-16 rounded-3xl bg-red-500/15 text-red-500 flex items-center justify-center">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <span className="text-xs font-bold tracking-widest uppercase text-red-500">403</span>
        <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">
          {t('errors.403Title')}
        </h1>
        <p className="text-sm text-[var(--wo-text-muted)] max-w-md leading-relaxed">
          {t('errors.403Desc')}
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
