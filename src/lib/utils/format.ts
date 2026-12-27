import { format, formatDistanceToNow, isValid, parseISO } from 'date-fns';
import { az, enUS } from 'date-fns/locale';

export function formatCurrencyAZN(amount: number, showDecimals = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('az-AZ', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(safe);
  return `${formatted} ₼`;
}

export function formatNumberAz(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('az-AZ').format(safe);
}

export function formatDateAz(
  input: string | Date,
  pattern = 'dd MMM yyyy, HH:mm',
  lang: 'az' | 'en' = 'az'
): string {
  const date = typeof input === 'string' ? parseISO(input) : input;
  if (!isValid(date)) return String(input);
  return format(date, pattern, { locale: lang === 'en' ? enUS : az });
}

export function formatRelativeAz(input: string | Date, lang: 'az' | 'en' = 'az'): string {
  const date = typeof input === 'string' ? parseISO(input) : input;
  if (!isValid(date)) return '';
  return formatDistanceToNow(date, {
    addSuffix: true,
    locale: lang === 'en' ? enUS : az,
  });
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'WO';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
