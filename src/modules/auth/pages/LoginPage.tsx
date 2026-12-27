import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Eye, EyeOff, Lock, Mail, Sparkles } from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { Button, Input, toast } from '../../../components/ui';
import { AuthCardShell } from '../components/AuthCardShell';
import {
  fetchAuthStatus,
  loginApi,
  type AuthStatusResponse,
} from '../services/authApi';

const loginSchema = z.object({
  email: z.string().trim().email('Düzgün e-poçt ünvanı daxil edin'),
  password: z.string().min(1, 'Şifrə daxil edin'),
});

type LoginForm = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const navigate = useNavigate();
  const setAuthSession = useAuthStore((s) => s.setAuthSession);

  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    let active = true;
    fetchAuthStatus()
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch(() => {
        // Keep page usable even if status request hiccups
      });
    return () => {
      active = false;
    };
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginForm) => {
    setServerError(null);
    try {
      const session = await loginApi({
        email: data.email,
        password: data.password,
      });
      setAuthSession({
        token: session.token,
        user: session.user,
        databaseDriver: session.databaseDriver,
      });
      toast('Xoş gəldiniz!', 'success', `${session.user.fullName} · ${session.user.role}`);
      navigate('/');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Giriş zamanı xəta baş verdi.';
      setServerError(msg);
    }
  };

  return (
    <AuthCardShell
      activeTab="login"
      title="Hesaba daxil ol"
      subtitle="Web Onlive idarəetmə panelinə SQL təsdiqli giriş"
    >
      {status?.needsSetup && (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-[#FF4E00]/35 bg-[#FF4E00]/10 px-3.5 py-3 text-xs text-[var(--wo-text-primary)]">
          <Sparkles className="w-4 h-4 text-[#FF4E00] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="leading-relaxed">
            <strong>İlk quraşdırma:</strong> Verilənlər bazasında hələ istifadəçi yoxdur.{' '}
            <Link to="/register" className="font-semibold text-[#FF4E00] underline">
              Qeydiyyatdan keçin
            </Link>{' '}
            — ilk hesab avtomatik <strong>SuperAdmin</strong> olacaq.
          </div>
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-2xl border border-red-500/35 bg-red-500/10 px-3.5 py-3 text-xs text-red-600 dark:text-red-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
        <Input
          label="E-poçt ünvanı"
          type="email"
          placeholder="ad@sirket.az"
          autoComplete="email"
          leftIcon={<Mail className="w-4 h-4" aria-hidden="true" />}
          error={errors.email?.message}
          {...register('email')}
        />

        <Input
          label="Şifrə"
          type={showPassword ? 'text' : 'password'}
          placeholder="••••••••"
          autoComplete="current-password"
          leftIcon={<Lock className="w-4 h-4" aria-hidden="true" />}
          rightSlot={
            <button
              type="button"
              onClick={() => setShowPassword((p) => !p)}
              className="p-1 rounded-lg text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] cursor-pointer transition-colors"
              aria-label={showPassword ? 'Şifrəni gizlət' : 'Şifrəni göstər'}
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          }
          error={errors.password?.message}
          {...register('password')}
        />

        <div className="flex items-center justify-end">
          <Link
            to="/forgot-password"
            className="text-xs font-semibold text-[#FF4E00] hover:underline"
          >
            Şifrəni unutmusunuz?
          </Link>
        </div>

        <Button type="submit" loading={isSubmitting} className="w-full mt-1">
          Daxil ol
        </Button>
      </form>

      <p className="text-center text-xs text-[var(--wo-text-muted)] mt-5">
        Hesabınız yoxdur?{' '}
        <Link to="/register" className="font-semibold text-[#FF4E00] hover:underline">
          Qeydiyyatdan keçin
        </Link>
      </p>
    </AuthCardShell>
  );
}
