import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Infinity as InfinityIcon, User, Building2, Mail, Lock } from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { Button, GlassCard, Input, toast } from '../../../components/ui';

const registerSchema = z
  .object({
    fullName: z.string().min(3, 'Ad və soyad ən azı 3 simvol olmalıdır'),
    companyName: z.string().min(2, 'Şirkət adı ən azı 2 simvol olmalıdır'),
    email: z.string().email('Düzgün e-poçt ünvanı daxil edin'),
    password: z.string().min(6, 'Şifrə ən azı 6 simvol olmalıdır'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Şifrələr uyğun gəlmir',
    path: ['confirmPassword'],
  });

type RegisterForm = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const registerTenant = useAuthStore((s) => s.register);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = (data: RegisterForm) => {
    registerTenant({
      fullName: data.fullName,
      email: data.email,
      companyName: data.companyName,
    });
    toast('Biznes hesabınız uğurla yaradıldı', 'success');
    navigate('/');
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center p-4 bg-[var(--wo-canvas)] overflow-hidden">
      <div
        aria-hidden="true"
        className="fixed -top-24 -left-24 w-[420px] h-[420px] rounded-full blur-[120px] pointer-events-none"
        style={{ background: 'var(--wo-orb-primary)' }}
      />
      <GlassCard variant="strong" padding="lg" className="relative z-10 w-full max-w-md">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#FF4E00] to-[#ff8c42] flex items-center justify-center text-white shadow-[0_8px_24px_rgba(255,78,0,0.4)] mb-3">
            <InfinityIcon className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[var(--wo-text-primary)]">
            {t('auth.registerTitle')}
          </h1>
          <p className="text-xs text-[var(--wo-text-muted)] mt-1">
            {t('auth.registerSubtitle')}
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5" noValidate>
          <Input
            label={t('auth.fullNameLabel')}
            leftIcon={<User className="w-4 h-4" />}
            error={errors.fullName?.message}
            placeholder="Məs. Aysel Kərimova"
            {...register('fullName')}
          />
          <Input
            label={t('auth.companyLabel')}
            leftIcon={<Building2 className="w-4 h-4" />}
            error={errors.companyName?.message}
            placeholder="Məs. Xəzər Ticarət MMC"
            {...register('companyName')}
          />
          <Input
            label={t('auth.emailLabel')}
            type="email"
            leftIcon={<Mail className="w-4 h-4" />}
            error={errors.email?.message}
            placeholder="info@sirket.az"
            {...register('email')}
          />
          <Input
            label={t('auth.passwordLabel')}
            type="password"
            leftIcon={<Lock className="w-4 h-4" />}
            error={errors.password?.message}
            {...register('password')}
          />
          <Input
            label={t('auth.confirmPasswordLabel')}
            type="password"
            leftIcon={<Lock className="w-4 h-4" />}
            error={errors.confirmPassword?.message}
            {...register('confirmPassword')}
          />
          <Button type="submit" loading={isSubmitting} className="w-full mt-2">
            {t('auth.registerBtn')}
          </Button>
        </form>

        <p className="text-center text-xs text-[var(--wo-text-muted)] mt-5">
          {t('auth.hasAccount')}{' '}
          <Link to="/login" className="font-semibold text-[#FF4E00] hover:underline">
            {t('auth.loginBtn')}
          </Link>
        </p>
      </GlassCard>
    </div>
  );
}
