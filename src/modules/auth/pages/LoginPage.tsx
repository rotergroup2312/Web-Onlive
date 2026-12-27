import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Infinity as InfinityIcon, Mail, Lock } from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { Button, Checkbox, GlassCard, Input, toast } from '../../../components/ui';

const loginSchema = z.object({
  email: z.string().email('Düzgün e-poçt ünvanı daxil edin'),
  password: z.string().min(6, 'Şifrə ən azı 6 simvol olmalıdır'),
  remember: z.boolean().optional(),
});

type LoginForm = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const login = useAuthStore((s) => s.login);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: 'elvin@webonlive.az',
      password: 'password123',
      remember: true,
    },
  });

  const onSubmit = (data: LoginForm) => {
    login(data.email);
    toast('Xoş gəldiniz!', 'success');
    navigate('/');
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center p-4 bg-[var(--wo-canvas)] overflow-hidden">
      <div
        aria-hidden="true"
        className="fixed -top-24 -left-24 w-[420px] h-[420px] rounded-full blur-[120px] pointer-events-none"
        style={{ background: 'var(--wo-orb-primary)' }}
      />
      <div
        aria-hidden="true"
        className="fixed -bottom-28 -right-20 w-[460px] h-[460px] rounded-full blur-[140px] pointer-events-none"
        style={{ background: 'var(--wo-orb-secondary)' }}
      />

      <GlassCard variant="strong" padding="lg" className="relative z-10 w-full max-w-md">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#FF4E00] to-[#ff8c42] flex items-center justify-center text-white shadow-[0_8px_24px_rgba(255,78,0,0.4)] mb-4">
            <InfinityIcon className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">
            {t('auth.loginTitle')}
          </h1>
          <p className="text-xs text-[var(--wo-text-muted)] mt-1.5 leading-relaxed">
            {t('auth.loginSubtitle')}
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <Input
            label={t('auth.emailLabel')}
            type="email"
            leftIcon={<Mail className="w-4 h-4" />}
            error={errors.email?.message}
            {...register('email')}
          />
          <Input
            label={t('auth.passwordLabel')}
            type="password"
            leftIcon={<Lock className="w-4 h-4" />}
            error={errors.password?.message}
            {...register('password')}
          />

          <div className="flex items-center justify-between gap-2">
            <Checkbox label={t('auth.rememberMe')} {...register('remember')} />
            <Link
              to="/forgot-password"
              className="text-xs font-semibold text-[#FF4E00] hover:underline"
            >
              {t('auth.forgotLink')}
            </Link>
          </div>

          <Button type="submit" loading={isSubmitting} className="w-full mt-1">
            {t('auth.loginBtn')}
          </Button>
        </form>

        <p className="text-center text-xs text-[var(--wo-text-muted)] mt-6">
          {t('auth.noAccount')}{' '}
          <Link to="/register" className="font-semibold text-[#FF4E00] hover:underline">
            {t('auth.registerBtn')}
          </Link>
        </p>
      </GlassCard>
    </div>
  );
}
