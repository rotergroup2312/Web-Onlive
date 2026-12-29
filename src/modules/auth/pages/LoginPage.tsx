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
  bootstrapAdminApi,
  fetchAuthMeApi,
  fetchAuthStatus,
  loginApi,
  verifyTwoFactorLoginApi,
  type AuthSessionResponse,
  type AuthStatusResponse,
} from '../services/authApi';

const loginSchema = z.object({
  email: z.string().trim().email('Düzgün e-poçt ünvanı daxil edin'),
  password: z.string().min(1, 'Şifrə daxil edin'),
});

const bootstrapSchema = z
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

type LoginForm = z.infer<typeof loginSchema>;
type BootstrapForm = z.infer<typeof bootstrapSchema>;

export default function LoginPage() {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const sessionToken = useAuthStore((s) => s.sessionToken);
  const setAuthSession = useAuthStore((s) => s.setAuthSession);
  const setSaasContext = useAuthStore((s) => s.setSaasContext);

  const syncAuthUser = useAuthStore((s) => s.syncAuthUser);

  useEffect(() => {
    if (isAuthenticated && sessionToken) {
      navigate('/', { replace: true });
      return;
    }
    let active = true;
    fetchAuthMeApi(null)
      .then((me) => {
        if (!active || !me.user?.id) return;
        syncAuthUser({
          token: me.token ?? null,
          user: me.user,
          databaseDriver: me.databaseDriver,
        });
        setSaasContext({
          tenantId: me.tenantId ?? null,
          tenantName: me.tenantName ?? null,
          tenantRoleName: me.tenantRoleName ?? null,
          permissionsVersion: me.permissionsVersion,
          twoFactorEnabled: me.twoFactorEnabled,
          effectivePermissions: me.effectivePermissions ?? [],
          deniedOverrideCodes: me.deniedOverrideCodes ?? [],
          subscription: me.subscription ?? null,
        });
        navigate('/', { replace: true });
      })
      .catch(() => {
        // Not logged in
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, sessionToken, navigate, syncAuthUser, setSaasContext]);

  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [twoFaChallenge, setTwoFaChallenge] = useState<{
    challengeToken: string;
    userEmail: string;
  } | null>(null);
  const [twoFaCode, setTwoFaCode] = useState('');
  const [verifyingTwoFa, setVerifyingTwoFa] = useState(false);

  useEffect(() => {
    let active = true;
    fetchAuthStatus()
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch(() => {
        // Keep login form available
      });
    return () => {
      active = false;
    };
  }, []);

  const loginForm = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const bootstrapForm = useForm<BootstrapForm>({
    resolver: zodResolver(bootstrapSchema),
    defaultValues: {
      fullName: '',
      companyName: 'Web Onlive',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });

  const finalizeSession = async (
    session: AuthSessionResponse,
    toastTitle: string,
    toastDesc: string
  ) => {
    setAuthSession({
      token: session.token,
      user: session.user,
      databaseDriver: session.databaseDriver,
    });
    try {
      const me = await fetchAuthMeApi(session.token);
      setSaasContext({
        tenantId: me.tenantId ?? null,
        tenantName: me.tenantName ?? null,
        tenantRoleName: me.tenantRoleName ?? null,
        permissionsVersion: me.permissionsVersion,
        twoFactorEnabled: me.twoFactorEnabled,
        effectivePermissions: me.effectivePermissions ?? [],
        deniedOverrideCodes: me.deniedOverrideCodes ?? [],
        subscription: me.subscription ?? null,
      });
    } catch {
      // AppLayout will retry /api/auth/me on mount
    }
    toast(toastTitle, 'success', toastDesc);
    navigate('/');
  };

  const onLoginSubmit = async (data: LoginForm) => {
    setServerError(null);
    try {
      const res = await loginApi({
        email: data.email,
        password: data.password,
      });
      if ('requiresTwoFactor' in res && res.requiresTwoFactor) {
        setTwoFaChallenge({
          challengeToken: res.challengeToken,
          userEmail: res.userEmail,
        });
        setTwoFaCode('');
        return;
      }
      const session = res as AuthSessionResponse;
      await finalizeSession(
        session,
        'Xoş gəldiniz!',
        `${session.user.fullName} · ${session.user.role}`
      );
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Giriş zamanı xəta baş verdi.'
      );
    }
  };

  const onTwoFaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFaChallenge) return;
    if (!twoFaCode.trim()) {
      setServerError('6 rəqəmli təsdiq kodunu və ya bərpa kodunu daxil edin.');
      return;
    }
    setServerError(null);
    setVerifyingTwoFa(true);
    try {
      const session = await verifyTwoFactorLoginApi({
        challengeToken: twoFaChallenge.challengeToken,
        code: twoFaCode.trim(),
      });
      await finalizeSession(
        session,
        'Xoş gəldiniz!',
        `${session.user.fullName} · ${session.user.role}`
      );
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Doğrulama kodu yanlışdır.'
      );
    } finally {
      setVerifyingTwoFa(false);
    }
  };

  const onBootstrapSubmit = async (data: BootstrapForm) => {
    setServerError(null);
    try {
      const session = await bootstrapAdminApi({
        fullName: data.fullName,
        companyName: data.companyName,
        email: data.email,
        password: data.password,
      });
      await finalizeSession(
        session,
        'SuperAdmin hesabı yaradıldı',
        `${session.user.fullName} · Quraşdırma tamamlandı`
      );
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Quraşdırma zamanı xəta baş verdi.'
      );
    }
  };

  const isFirstRunSetup = Boolean(status?.needsSetup);

  return (
    <AuthCardShell
      title={
        twoFaChallenge
          ? 'İkimərhələli doğrulama'
          : isFirstRunSetup
            ? 'İlk SuperAdmin Quraşdırması'
            : 'Hesaba daxil ol'
      }
      subtitle={
        twoFaChallenge
          ? `${twoFaChallenge.userEmail} hesabı üçün 6 rəqəmli TOTP və ya birdəfəlik bərpa kodunu daxil edin.`
          : isFirstRunSetup
            ? 'Bu birdəfəlik quraşdırmadır. İlk hesab yaradıldıqdan sonra bu forma bağlanacaq.'
            : 'Web Onlive idarəetmə panelinə daxil olun'
      }
    >
      {isFirstRunSetup && (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="leading-relaxed">
            Açıq qeydiyyat deaktivdir. Yaradılan ilk hesab yeganə baş inzibatçı (<strong>SuperAdmin</strong>) olacaq.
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

      {twoFaChallenge ? (
        <form onSubmit={onTwoFaSubmit} className="flex flex-col gap-4" noValidate>
          <Input
            label="Təsdiq kodu və ya bərpa kodu"
            placeholder="123456"
            autoComplete="one-time-code"
            leftIcon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
            value={twoFaCode}
            onChange={(e) => setTwoFaCode(e.target.value)}
            autoFocus
          />
          <Button type="submit" loading={verifyingTwoFa} className="w-full">
            Təsdiqlə və daxil ol
          </Button>
          <button
            type="button"
            onClick={() => {
              setTwoFaChallenge(null);
              setTwoFaCode('');
              setServerError(null);
            }}
            className="text-xs font-semibold text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] cursor-pointer text-center"
          >
            Giriş ekranına qayıt
          </button>
        </form>
      ) : isFirstRunSetup ? (
        <form
          onSubmit={bootstrapForm.handleSubmit(onBootstrapSubmit)}
          className="flex flex-col gap-3"
          noValidate
        >
          <Input
            label="Ad və Soyad"
            placeholder="Məs. Elvin Məmmədov"
            autoComplete="name"
            leftIcon={<User className="w-4 h-4" aria-hidden="true" />}
            error={bootstrapForm.formState.errors.fullName?.message}
            {...bootstrapForm.register('fullName')}
          />
          <Input
            label="Şirkət və ya platforma adı"
            placeholder="Web Onlive"
            autoComplete="organization"
            leftIcon={<Building2 className="w-4 h-4" aria-hidden="true" />}
            error={bootstrapForm.formState.errors.companyName?.message}
            {...bootstrapForm.register('companyName')}
          />
          <Input
            label="Admin E-poçt ünvanı"
            type="email"
            placeholder="admin@sirket.az"
            autoComplete="email"
            leftIcon={<Mail className="w-4 h-4" aria-hidden="true" />}
            error={bootstrapForm.formState.errors.email?.message}
            {...bootstrapForm.register('email')}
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
            error={bootstrapForm.formState.errors.password?.message}
            {...bootstrapForm.register('password')}
          />
          <Input
            label="Şifrənin təkrarı"
            type={showPassword ? 'text' : 'password'}
            placeholder="Şifrəni təkrar daxil edin"
            autoComplete="new-password"
            leftIcon={<Lock className="w-4 h-4" aria-hidden="true" />}
            error={bootstrapForm.formState.errors.confirmPassword?.message}
            {...bootstrapForm.register('confirmPassword')}
          />
          <Button
            type="submit"
            loading={bootstrapForm.formState.isSubmitting}
            className="w-full mt-1"
          >
            SuperAdmin hesabını yarat
          </Button>
        </form>
      ) : (
        <form
          onSubmit={loginForm.handleSubmit(onLoginSubmit)}
          className="flex flex-col gap-4"
          noValidate
        >
          <Input
            label="E-poçt ünvanı"
            type="email"
            placeholder="ad@sirket.az"
            autoComplete="email"
            leftIcon={<Mail className="w-4 h-4" aria-hidden="true" />}
            error={loginForm.formState.errors.email?.message}
            {...loginForm.register('email')}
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
            error={loginForm.formState.errors.password?.message}
            {...loginForm.register('password')}
          />

          <div className="flex items-center justify-end">
            <Link
              to="/forgot-password"
              className="text-xs font-semibold text-[#FF4E00] hover:underline"
            >
              Şifrəni unutmusunuz?
            </Link>
          </div>

          <Button
            type="submit"
            loading={loginForm.formState.isSubmitting}
            className="w-full mt-1"
          >
            Daxil ol
          </Button>
        </form>
      )}
    </AuthCardShell>
  );
}
