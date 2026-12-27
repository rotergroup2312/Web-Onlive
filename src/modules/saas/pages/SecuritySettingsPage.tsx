import { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  KeyRound,
  Lock,
  Monitor,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import { Button, GlassCard, Input, Modal, Skeleton, toast } from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import {
  changePasswordApi,
  disableTwoFactorApi,
  enableTwoFactorApi,
  fetchActiveSessions,
  fetchTwoFactorStatus,
  regenerateRecoveryCodesApi,
  revokeSessionApi,
  setupTwoFactorApi,
} from '../services/saasApi';
import type { ActiveSessionDto, TwoFactorStatusDto } from '../types';

export default function SecuritySettingsPage() {
  const userRole = useAuthStore((s) => s.user.role);
  const setSaasContext = useAuthStore((s) => s.setSaasContext);
  const canUseTwoFactor = userRole === 'SuperAdmin' || userRole === 'Admin';

  const [loading, setLoading] = useState(true);
  const [twoFaStatus, setTwoFaStatus] = useState<TwoFactorStatusDto | null>(null);
  const [sessions, setSessions] = useState<ActiveSessionDto[]>([]);

  // Password change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  // 2FA setup flow
  const [setupData, setSetupData] = useState<{ secret: string; otpAuthUri: string } | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [enabling, setEnabling] = useState(false);

  // One-time recovery codes modal
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  // Disable 2FA / Regenerate recovery codes
  const [disableModalOpen, setDisableModalOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disabling, setDisabling] = useState(false);

  const [regenModalOpen, setRegenModalOpen] = useState(false);
  const [regenPassword, setRegenPassword] = useState('');
  const [regenerating, setRegenerating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, sessRes] = await Promise.all([
        canUseTwoFactor ? fetchTwoFactorStatus() : Promise.resolve(null),
        fetchActiveSessions(),
      ]);
      setTwoFaStatus(statusRes);
      setSessions(sessRes.items);
      if (statusRes) {
        setSaasContext({ twoFactorEnabled: statusRes.enabled });
      }
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Təhlükəsizlik məlumatlarını yükləmək alınmadı.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [canUseTwoFactor, setSaasContext]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(message, 'success');
    } catch {
      toast('Buferə kopyalamaq alınmadı.', 'warning');
    }
  };

  const handlePasswordChange = async () => {
    if (newPassword.length < 8) {
      toast('Yeni şifrə ən azı 8 simvol olmalıdır.', 'warning');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast('Yeni şifrələr uyğun gəlmir.', 'warning');
      return;
    }
    setChangingPwd(true);
    try {
      await changePasswordApi({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast('Şifrə uğurla yeniləndi', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Şifrə dəyişdirilə bilmədi.',
        'error'
      );
    } finally {
      setChangingPwd(false);
    }
  };

  const handleStartSetup = async () => {
    try {
      const data = await setupTwoFactorApi();
      setSetupData(data);
      setVerifyCode('');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : '2FA quraşdırmasını başlatmaq alınmadı.',
        'error'
      );
    }
  };

  const handleEnableTwoFa = async () => {
    if (!verifyCode.trim()) {
      toast('Autentifikator tətbiqindən 6 rəqəmli kodu daxil edin.', 'warning');
      return;
    }
    setEnabling(true);
    try {
      const res = await enableTwoFactorApi(verifyCode.trim());
      setSetupData(null);
      setVerifyCode('');
      setRecoveryCodes(res.recoveryCodes);
      toast('2FA aktivləşdirildi', 'success', 'Bərpa kodlarını təhlükəsiz yerdə saxlayın.');
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : '2FA kodu yanlışdır.',
        'error'
      );
    } finally {
      setEnabling(false);
    }
  };

  const handleDisableTwoFa = async () => {
    setDisabling(true);
    try {
      await disableTwoFactorApi({ password: disablePassword, code: disableCode.trim() });
      setDisableModalOpen(false);
      setDisablePassword('');
      setDisableCode('');
      toast('2FA deaktiv edildi', 'info');
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : '2FA deaktiv edilə bilmədi.',
        'error'
      );
    } finally {
      setDisabling(false);
    }
  };

  const handleRegenerateCodes = async () => {
    setRegenerating(true);
    try {
      const res = await regenerateRecoveryCodesApi(regenPassword);
      setRegenModalOpen(false);
      setRegenPassword('');
      setRecoveryCodes(res.recoveryCodes);
      toast('Yeni bərpa kodları yaradıldı', 'success');
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Bərpa kodları yenilənə bilmədi.',
        'error'
      );
    } finally {
      setRegenerating(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await revokeSessionApi(sessionId);
      toast('Sessiya sonlandırıldı', 'success');
      await loadData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Sessiyanı dayandırmaq alınmadı.',
        'error'
      );
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-56 rounded-3xl" />
        <Skeleton className="h-56 rounded-3xl" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
          Təhlükəsizlik və 2FA
        </h1>
        <p className="text-sm text-[var(--wo-text-muted)] mt-1">
          Şifrənizi yeniləyin, istəyə bağlı ikimərhələli doğrulamanı (2FA) və aktiv sessiyaları idarə edin.
        </p>
      </div>

      {/* Password Change */}
      <GlassCard className="flex flex-col gap-4">
        <div className="flex items-center gap-2.5">
          <KeyRound className="w-5 h-5 text-[#FF4E00]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
            Şifrəni dəyişdir
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Input
            label="Cari şifrə"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <Input
            label="Yeni şifrə (min. 8 simvol)"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <Input
            label="Yeni şifrənin təkrarı"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>
        <div className="flex justify-end">
          <Button onClick={() => void handlePasswordChange()} loading={changingPwd}>
            Şifrəni yenilə
          </Button>
        </div>
      </GlassCard>

      {/* Optional 2FA for Admin & SuperAdmin */}
      {canUseTwoFactor && twoFaStatus && (
        <GlassCard className="flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {twoFaStatus.enabled ? (
                <ShieldCheck className="w-5 h-5 text-emerald-500 mt-0.5" aria-hidden="true" />
              ) : (
                <ShieldOff className="w-5 h-5 text-[var(--wo-text-muted)] mt-0.5" aria-hidden="true" />
              )}
              <div>
                <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
                  İkimərhələli doğrulama (2FA · istəyə bağlı)
                </h2>
                <p className="text-xs text-[var(--wo-text-muted)] mt-0.5">
                  {twoFaStatus.enabled
                    ? `Aktivdir · Qalan birdəfəlik bərpa kodu: ${twoFaStatus.remainingRecoveryCodes}`
                    : 'Deaktivdir · Google Authenticator, Authy və ya 1Password ilə əlavə qoruma aktiv edə bilərsiniz.'}
                </p>
              </div>
            </div>

            {twoFaStatus.enabled ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => setRegenModalOpen(true)}>
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Kodları yenilə</span>
                </Button>
                <Button variant="danger" size="sm" onClick={() => setDisableModalOpen(true)}>
                  Deaktiv et
                </Button>
              </div>
            ) : (
              !setupData && (
                <Button onClick={() => void handleStartSetup()}>
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>2FA aktivləşdir</span>
                </Button>
              )
            )}
          </div>

          {setupData && !twoFaStatus.enabled && (
            <div className="rounded-2xl border border-[var(--wo-glass-border)] p-4 flex flex-col gap-4 bg-black/[0.02] dark:bg-white/[0.02]">
              <p className="text-xs text-[var(--wo-text-secondary)] leading-relaxed">
                Autentifikator tətbiqinizə aşağıdakı gizli açarı əlavə edin, sonra yaranan 6 rəqəmli kodu daxil edib təsdiqləyin:
              </p>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-[var(--wo-text-muted)]">
                  Gizli açar (Secret)
                </span>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2 rounded-xl border border-[var(--wo-glass-border)] font-mono text-xs break-all select-all">
                    {setupData.secret}
                  </code>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void copyText(setupData.secret, 'Gizli açar kopyalandı')}
                  >
                    <Copy className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--wo-text-muted)]">
                  Quraşdırma linki (otpauth)
                </span>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2 rounded-xl border border-[var(--wo-glass-border)] font-mono text-[11px] break-all select-all">
                    {setupData.otpAuthUri}
                  </code>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void copyText(setupData.otpAuthUri, 'Link kopyalandı')}
                  >
                    <Copy className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-[var(--wo-glass-border)]">
                <div className="w-48">
                  <Input
                    label="6 rəqəmli təsdiq kodu"
                    placeholder="123456"
                    inputMode="numeric"
                    maxLength={8}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                  />
                </div>
                <Button onClick={() => void handleEnableTwoFa()} loading={enabling}>
                  Təsdiqlə və aktiv et
                </Button>
                <Button variant="ghost" onClick={() => setSetupData(null)}>
                  Ləğv et
                </Button>
              </div>
            </div>
          )}
        </GlassCard>
      )}

      {/* Active Sessions */}
      <GlassCard className="p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--wo-glass-border)] flex items-center gap-2.5">
          <Monitor className="w-5 h-5 text-[#FF4E00]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
            Aktiv sessiyalar
          </h2>
        </div>
        {sessions.length === 0 ? (
          <div className="p-6 text-sm text-[var(--wo-text-muted)] text-center">
            Aktiv sessiya tapılmadı.
          </div>
        ) : (
          <div className="divide-y divide-[var(--wo-glass-border)]">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--wo-text-primary)] flex items-center gap-2">
                    <span className="truncate max-w-md">
                      {s.userAgent || 'Naməlum cihaz'}
                    </span>
                    {s.isCurrent && (
                      <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        · Cari sessiya
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--wo-text-muted)] mt-0.5 tabular-nums">
                    {s.ipAddress || 'IP naməlum'} · {new Date(s.createdAt).toLocaleString('az-AZ')}
                    {s.twoFactorVerified ? ' · 2FA təsdiqli' : ''}
                  </div>
                </div>
                {!s.isCurrent && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleRevokeSession(s.id)}
                  >
                    <Trash2 className="w-4 h-4 text-red-500" />
                    <span>Dayandır</span>
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* One-time recovery codes modal */}
      <Modal
        open={Boolean(recoveryCodes)}
        onClose={() => setRecoveryCodes(null)}
        title="Birdəfəlik bərpa kodları"
        description="Bu kodlar yalnız bir dəfə göstərilir. Autentifikator cihazınıza çıxışınızı itirsəniz hər koddan bir dəfə istifadə edə bilərsiniz."
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() =>
                recoveryCodes &&
                void copyText(recoveryCodes.join('\n'), 'Bərpa kodları kopyalandı')
              }
            >
              <Copy className="w-4 h-4" />
              <span>Hamısını kopyala</span>
            </Button>
            <Button onClick={() => setRecoveryCodes(null)}>Saxladım</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-2.5">
          {recoveryCodes?.map((code) => (
            <div
              key={code}
              className="px-3 py-2.5 rounded-xl border border-[var(--wo-glass-border)] font-mono text-sm text-center font-semibold tracking-wider tabular-nums"
            >
              {code}
            </div>
          ))}
        </div>
      </Modal>

      {/* Disable 2FA Modal */}
      <Modal
        open={disableModalOpen}
        onClose={() => setDisableModalOpen(false)}
        title="2FA-nı deaktiv et"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDisableModalOpen(false)}>
              Ləğv et
            </Button>
            <Button variant="danger" onClick={() => void handleDisableTwoFa()} loading={disabling}>
              Deaktiv et
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Input
            label="Cari şifrəniz"
            type="password"
            value={disablePassword}
            onChange={(e) => setDisablePassword(e.target.value)}
          />
          <Input
            label="TOTP və ya bərpa kodu"
            value={disableCode}
            onChange={(e) => setDisableCode(e.target.value)}
          />
        </div>
      </Modal>

      {/* Regenerate Recovery Codes Modal */}
      <Modal
        open={regenModalOpen}
        onClose={() => setRegenModalOpen(false)}
        title="Bərpa kodlarını yenilə"
        description="Köhnə bərpa kodları dərhal etibarsız olacaq."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRegenModalOpen(false)}>
              Ləğv et
            </Button>
            <Button onClick={() => void handleRegenerateCodes()} loading={regenerating}>
              Yenilə
            </Button>
          </>
        }
      >
        <Input
          label="Təsdiq üçün şifrəniz"
          type="password"
          value={regenPassword}
          onChange={(e) => setRegenPassword(e.target.value)}
        />
      </Modal>
    </div>
  );
}
