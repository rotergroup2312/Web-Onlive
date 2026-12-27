import { useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { useAudit } from '../../../lib/audit/useAudit';
import { Badge, Button, GlassCard, Select, toast } from '../../../components/ui';

interface ThemePreset {
  id: string;
  name: string;
  category: string;
  accent: string;
  bg: string;
  description: string;
}

const THEMES: ThemePreset[] = [
  { id: 'classic', name: 'Classic', category: 'Korporativ', accent: '#1e3a8a', bg: '#f8fafc', description: 'Klassik biznes və rəsmi şirkət vitrini' },
  { id: 'modern', name: 'Modern', category: 'Texnologiya', accent: '#FF4E00', bg: '#161311', description: 'Şüşə effektli müasir SaaS və mağaza dizaynı' },
  { id: 'elegant', name: 'Elegant', category: 'Lüks', accent: '#c59b5f', bg: '#1c1917', description: 'Premium xidmətlər və butik brendlər üçün' },
  { id: 'pizza-house', name: 'Pizza House', category: 'Restoran', accent: '#dc2626', bg: '#fff7ed', description: 'Sürətli onlayn menyu və isti qida sifarişi' },
  { id: 'pizzamania', name: 'Pizzamania', category: 'Fast Food', accent: '#ea580c', bg: '#18181b', description: 'Tünd fonda parlaq menyu kartları və kampaniyalar' },
  { id: 'randevu-cafe', name: 'Randevu Cafe', category: 'Kafe', accent: '#a16207', bg: '#fefce8', description: 'Masa rezervasiyası və zərif kafe atmosferi' },
  { id: 'speech-academy', name: 'Speech Academy', category: 'Təhsil', accent: '#2563eb', bg: '#eff6ff', description: 'Kurs proqramları, müəllimlər və onlayn qeydiyyat' },
  { id: 'warm-gourmet', name: 'Warm Gourmet', category: 'Qastronomiya', accent: '#b45309', bg: '#fffbeb', description: 'İsti tonlu restoran menyusu və qalereya' },
  { id: 'by-salmanov', name: 'By Salmanov', category: 'İmza Brend', accent: '#FF4E00', bg: '#14110f', description: 'Fərdi brend, portfel və konsultasiya şablonu' },
];

export default function ThemeLibraryPage() {
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());
  const { logAction } = useAudit();

  const [selectedTheme, setSelectedTheme] = useState(activeWebsite.themeId || 'modern');
  const [accentColor, setAccentColor] = useState('#FF4E00');
  const [fontFamily, setFontFamily] = useState('Comfortaa');
  const [radius, setRadius] = useState('24px');

  const handleApply = (theme: ThemePreset) => {
    setSelectedTheme(theme.id);
    setAccentColor(theme.accent);
    logAction({
      module: 'theme-library',
      action: 'apply_theme',
      target: `${activeWebsite.name} → ${theme.name}`,
      details: `Tema "${theme.name}" (${fontFamily}, ${radius}) tətbiq edildi.`,
    });
    toast(`"${theme.name}" teması ${activeWebsite.name} üçün aktiv edildi`, 'success');
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            Tema Kitabxanası
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            9 hazır şablon · Rəng, tipoqrafiya və künc radiusu fərdiləşdirməsi
          </p>
        </div>
        <Badge tone="brand">Aktiv sayt: {activeWebsite.name}</Badge>
      </div>

      {/* Customization Controls */}
      <GlassCard padding="sm">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-[var(--wo-text-secondary)]">
              Əsas brend rəngi
            </label>
            <div className="flex items-center gap-2.5 glass-input rounded-2xl px-3 min-h-[44px]">
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0"
              />
              <span className="text-xs font-semibold tabular-nums">{accentColor.toUpperCase()}</span>
            </div>
          </div>
          <Select
            label="Şrift ailəsi"
            value={fontFamily}
            onChange={(e) => setFontFamily(e.target.value)}
            options={[
              { value: 'Comfortaa', label: 'Comfortaa (Azərbaycan dəstəkli)' },
              { value: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans' },
              { value: 'Manrope', label: 'Manrope' },
            ]}
          />
          <Select
            label="Künc radiusu"
            value={radius}
            onChange={(e) => setRadius(e.target.value)}
            options={[
              { value: '8px', label: 'Sərt (8px)' },
              { value: '16px', label: 'Balanslı (16px)' },
              { value: '24px', label: 'Yumşaq Glass (24px)' },
            ]}
          />
        </div>
      </GlassCard>

      {/* 9 Theme Presets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {THEMES.map((theme) => {
          const isActive = selectedTheme === theme.id;
          return (
            <GlassCard
              key={theme.id}
              hoverable
              className="flex flex-col justify-between gap-4 overflow-hidden"
            >
              <div>
                <div
                  className="h-32 rounded-2xl p-4 flex flex-col justify-between mb-4 border border-[var(--wo-glass-border)]"
                  style={{ backgroundColor: theme.bg }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: theme.accent }}
                    />
                    <span
                      className="text-[10px] font-bold px-2 py-0.5 rounded-md"
                      style={{
                        backgroundColor: `${theme.accent}22`,
                        color: theme.accent,
                      }}
                    >
                      {theme.category}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <div
                      className="h-2.5 w-2/3 rounded-full"
                      style={{ backgroundColor: theme.accent }}
                    />
                    <div className="h-2 w-1/2 rounded-full bg-current opacity-20" />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-[var(--wo-text-primary)]">
                    {theme.name}
                  </h2>
                  {isActive && <Badge tone="success">Aktiv</Badge>}
                </div>
                <p className="text-xs text-[var(--wo-text-muted)] mt-1 leading-relaxed">
                  {theme.description}
                </p>
              </div>

              <Button
                variant={isActive ? 'secondary' : 'primary'}
                size="sm"
                onClick={() => handleApply(theme)}
                leftIcon={
                  isActive ? <Check className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />
                }
              >
                {isActive ? 'Aktiv şablon' : 'Tətbiq et'}
              </Button>
            </GlassCard>
          );
        })}
      </div>
    </div>
  );
}
