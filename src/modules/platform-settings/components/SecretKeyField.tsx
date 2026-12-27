import { useState } from 'react';
import { Eye, EyeOff, KeyRound, Trash2 } from 'lucide-react';
import { Badge, Button, ConfirmDialog, Input } from '../../../components/ui';

interface SecretKeyFieldProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  hasSecret: boolean;
  secretHint: string | null;
  onClearSecret: () => Promise<void>;
  clearing?: boolean;
  requiredWhenMissing?: boolean;
  hint?: string;
}

export function SecretKeyField({
  label,
  placeholder,
  value,
  onChange,
  hasSecret,
  secretHint,
  onClearSecret,
  clearing = false,
  requiredWhenMissing = false,
  hint,
}: SecretKeyFieldProps) {
  const [revealed, setRevealed] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleConfirmClear = async () => {
    setConfirmOpen(false);
    await onClearSecret();
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-[var(--wo-text-secondary)]">
            {label}
            {requiredWhenMissing && !hasSecret && (
              <span className="text-[#FF4E00] ml-1">*</span>
            )}
          </span>
          {hasSecret ? (
            <Badge tone="success">
              <KeyRound className="w-3 h-3" aria-hidden="true" />
              Saxlanılıb: {secretHint || '••••'}
            </Badge>
          ) : (
            <Badge tone="neutral">Açar saxlanılmayıb</Badge>
          )}
        </div>
        {hasSecret && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setConfirmOpen(true)}
            loading={clearing}
            leftIcon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
            className="text-red-500 hover:text-red-400 hover:bg-red-500/10 min-h-[30px] px-2.5 py-1 text-xs"
          >
            Saxlanılan açarı sil
          </Button>
        )}
      </div>

      <Input
        type={revealed ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          hasSecret
            ? 'Mövcud açarı saxlamaq üçün boş buraxın və ya yenisini yazın'
            : placeholder
        }
        autoComplete="new-password"
        spellCheck={false}
        leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
        rightSlot={
          <button
            type="button"
            onClick={() => setRevealed((prev) => !prev)}
            className="p-1 rounded-lg text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] cursor-pointer transition-colors"
            aria-label={revealed ? 'Gizlət' : 'Göstər'}
          >
            {revealed ? (
              <EyeOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Eye className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        }
        hint={
          hint ||
          (hasSecret
            ? 'Təhlükəsizlik səbəbilə saxlanılmış açar brauzerə geri qaytarılmır.'
            : 'Daxil edilən açar serverdə AES-256-GCM ilə şifrələnərək saxlanılır.')
        }
      />

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleConfirmClear}
        title="Saxlanılmış açarı sil"
        description="Bu provayder üçün şifrələnmiş açar bazadan silinəcək. Davam etmək istədiyinizə əminsiniz?"
        confirmLabel="Sil"
        cancelLabel="Ləğv et"
        danger
        loading={clearing}
      />
    </div>
  );
}
