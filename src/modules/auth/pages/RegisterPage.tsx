import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  Building2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { Button, Input, toast } from '../../../components/ui';
import { AuthCardShell } from '../components/AuthCardShell';
import {
  fetchAuthStatus,
  registerApi,
  type AuthStatusResponse,
} from '../services/authApi';

const registerSchema = z
  .object({
    fullName: z.string().trim().min(3, 'Ad və soyad ən azı 3 simvol olmalıdır'),
    companyName: z.string().trim().min(2, 'Şirkət adı ən azı 2 simvol olmalıdır'),
    email: z.string().trim().email('Düzgün e-poçt ünvanı daxil edin'),
    password: z.string().min(8, 'Şifrə ən azı 8 simvol olmalıdır'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Şifrələr uyğun gəlmir',
    path: ['confirmPassword'],
  });

type RegisterForm = z.infer<typeof registerSchema>;

export default function RegisterPage() {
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
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (data: RegisterForm) => {
    setServerError(null);
    try {
      const session = await registerApi({
        fullName: data.fullName,
        companyName: data.companyName,
        email: data.email,
        password: data.password,
      });
      setAuthSession({
        token: session.token,
        user: session.user,
        databaseDriver: session.databaseDriver,
      });
      toast(
        'Biznes hesabınız yaradıldı',
        'success',
        `${session.user.fullName} · Rol: ${session.user.role}`
      );
      navigate('/');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Qeydiyyat zamanı xəta baş verdi.';
      setServerError(msg);
    }
  };

  return (
    <AuthCardShell
      activeTab="register"
      title="Yeni hesab yarat"
      subtitle="Hesabınız birbaşa SQL verilənlər bazasında şifrələnərək saxlanılır"
    >
      {status?.needsSetup && (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="leading-relaxed">
            Bu ilk hesab olduğu üçün qeydiyyatdan sonra avtomatik{' '}
            <strong>SuperAdmin</strong> hüquqları veriləcək.
          </span>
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

      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3" noValidate>
        <Input
          label="Ad və Soyad"
          placeholder="Məs. Aysel Kərimova"
          autoComplete="name"
          leftIcon={<User className="w-4 h-4" aria-hidden="true" />}
          error={errors.fullName?.message}
          {...register('fullName')}
        />
        <Input
          label="Şirkət və ya layihə adı"
          placeholder="Məs. Xəzər Ticarət MMC"
          autoComplete="organization"
          leftIcon={<Building2 className="w-4 h-4" aria-hidden="true" />}
          error={errors.companyName?.message}
          {...register('companyName')}
        />
        <Input
          label="E-poçt ünvanı"
          type="email"
          placeholder="info@sirket.az"
          autoComplete="email"
          leftIcon={<Mail className="w-4 h-4" aria-hidden="true" />}
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Şifrə (ən azı 8 simvol)"
          type={showPassword ? 'text' : 'password'}
          placeholder="Güclü şifrə təyin edin"
          autoComplete="new-password"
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
        <Input
          label="Şifrənin təkrarı"
          type={showPassword ? 'text' : 'password'}
          placeholder="Şifrəni təkrar daxil edin"
          autoComplete="new-password"
          leftIcon={<Lock className="w-4 h-4" aria-hidden="true" />}
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
        <Button type="submit" loading={isSubmitting} className="w-full mt-1">
          Hesab yarat
        </Button>
      </form>

      <p className="text-center text-xs text-[var(--wo-text-muted)] mt-4">
        Artıq hesabınız var?{' '}
        <Link to="/login" className="font-semibold text-[#FF4E00] hover:underline">
          Daxil ol
        </Link>
      </p>
    </AuthCardShell>
  );
}
