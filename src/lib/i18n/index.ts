import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import azCore from './locales/az.json';
import enCore from './locales/en.json';

type JsonRecord = Record<string, unknown>;

function deepMerge(target: JsonRecord, source: JsonRecord): JsonRecord {
  const output: JsonRecord = { ...target };
  for (const key of Object.keys(source)) {
    const val = source[key];
    if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      output[key] &&
      typeof output[key] === 'object' &&
      !Array.isArray(output[key])
    ) {
      output[key] = deepMerge(output[key] as JsonRecord, val as JsonRecord);
    } else {
      output[key] = val;
    }
  }
  return output;
}

// Auto-discover per-module Azerbaijani, Turkish & English locale files
const moduleAzFiles = import.meta.glob<{ default: JsonRecord }>(
  '../../modules/*/locales/az.json',
  { eager: true }
);
const moduleTrFiles = import.meta.glob<{ default: JsonRecord }>(
  '../../modules/*/locales/tr.json',
  { eager: true }
);
const moduleEnFiles = import.meta.glob<{ default: JsonRecord }>(
  '../../modules/*/locales/en.json',
  { eager: true }
);

let mergedAz: JsonRecord = { ...azCore };
for (const mod of Object.values(moduleAzFiles)) {
  if (mod.default) mergedAz = deepMerge(mergedAz, mod.default);
}

let mergedTr: JsonRecord = { ...azCore };
for (const mod of Object.values(moduleTrFiles)) {
  if (mod.default) mergedTr = deepMerge(mergedTr, mod.default);
}

let mergedEn: JsonRecord = { ...enCore };
for (const mod of Object.values(moduleEnFiles)) {
  if (mod.default) mergedEn = deepMerge(mergedEn, mod.default);
}

const savedLang = (() => {
  try {
    const stored = localStorage.getItem('webonlive_lang');
    if (stored === 'en' || stored === 'tr' || stored === 'az') return stored;
    return 'az';
  } catch {
    return 'az';
  }
})();

i18n.use(initReactI18next).init({
  resources: {
    az: { translation: mergedAz },
    tr: { translation: mergedTr },
    en: { translation: mergedEn },
  },
  lng: savedLang,
  fallbackLng: 'az',
  interpolation: {
    escapeValue: false,
  },
});

export function setAppLanguage(lang: 'az' | 'tr' | 'en') {
  i18n.changeLanguage(lang);
  try {
    localStorage.setItem('webonlive_lang', lang);
  } catch {
    // ignore storage errors
  }
}

export default i18n;
