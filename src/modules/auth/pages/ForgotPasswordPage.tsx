import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { Button, GlassCard, Input } from '../../../components/ui';
import { BrandLogo } from '../../../components/shared/BrandLogo';

const schema = z.object({
  email: z.string().email('Düzgün e-poçt ünvanı daxil edin'),
});

type ForgotForm = z.infer<typeof schema>;

export default function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [sent, setSent] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotForm>({ resolver: zodResolver(schema) });

  return (
    <div className="min-h-screen relative flex items-center justify-center p-4 bg-[var(--wo-canvas)] overflow-hidden">
      <div
        aria-hidden="true"
        className="fixed -top-24 -left-24 w-[420px] h-[420px] rounded-full blur-[120px] pointer-events-none"
        style={{ background: 'var(--wo-orb-primary)' }}
      />
      <GlassCard variant="strong" padding="lg" className="relative z-10 w-full max-w-md">
        <div className="flex justify-center mb-5">
          <BrandLogo size="lg" />
        </div>
        {sent ? (
          <div className="flex flex-col items-center text-center gap-4 py-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-bold text-[var(--wo-text-primary)]">
              Link göndərildi
            </h1>
            <p className="text-sm text-[var(--wo-text-muted)] leading-relaxed">
              {t('auth.resetSent')}
            </p>
            <Link to="/login" className="w-full">
              <Button variant="secondary" className="w-full" leftIcon={<ArrowLeft className="w-4 h-4" />}>
                {t('auth.backToLogin')}
              </Button>
            </Link>
          </div>
        ) : (
          <>
            <h1 className="text-xl font-bold text-[var(--wo-text-primary)]">
              {t('auth.forgotTitle')}
            </h1>
            <p className="text-xs text-[var(--wo-text-muted)] mt-1.5 mb-6 leading-relaxed">
              {t('auth.forgotSubtitle')}
            </p>
            <form onSubmit={handleSubmit(() => setSent(true))} className="flex flex-col gap-4" noValidate>
              <Input
                label={t('auth.emailLabel')}
                type="email"
                leftIcon={<Mail className="w-4 h-4" />}
                error={errors.email?.message}
                placeholder="elvin@webonlive.az"
                {...register('email')}
              />
              <Button type="submit" className="w-full">
                {t('auth.sendResetBtn')}
              </Button>
            </form>
            <div className="mt-5 text-center">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--wo-text-secondary)] hover:text-[#FF4E00]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t('auth.backToLogin')}
              </Link>
            </div>
          </>
        )}
      </GlassCard>
    </div>
  );
}
