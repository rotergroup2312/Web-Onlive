import { useMemo, useState } from 'react';
import { Search, Sparkles, Tag, X } from 'lucide-react';
import {
  DEFAULT_CATEGORY_ID,
  DEFAULT_SUBCATEGORY_ID,
  SITE_CATEGORIES,
  getCategoryById,
  getTotalSubCategoryCount,
  searchSiteCategories,
} from '../../config/site-categories';
import { cn } from '../../lib/utils/cn';
import { Input, Select } from '../ui';

const TOTAL_SUBCATEGORIES = getTotalSubCategoryCount();

export interface SiteCategoryPickerProps {
  categoryId: string;
  subCategoryId: string;
  onChange: (categoryId: string, subCategoryId: string) => void;
  label?: string;
}

export function SiteCategoryPicker({
  categoryId,
  subCategoryId,
  onChange,
  label = 'Kateqoriya və Alt Kateqoriya',
}: SiteCategoryPickerProps) {
  const [search, setSearch] = useState('');

  const activeCategory = useMemo(() => getCategoryById(categoryId), [categoryId]);
  const quickMatches = useMemo(() => searchSiteCategories(search).slice(0, 12), [search]);

  const handleCategoryChange = (nextCatId: string) => {
    const nextCat = getCategoryById(nextCatId);
    const defaultSub =
      nextCat.id === DEFAULT_CATEGORY_ID
        ? DEFAULT_SUBCATEGORY_ID
        : nextCat.subCategories[0]?.id ?? DEFAULT_SUBCATEGORY_ID;
    onChange(nextCat.id, defaultSub);
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl glass-surface-subtle p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[var(--wo-text-primary)] flex items-center gap-1.5">
          <Tag className="w-3.5 h-3.5 text-[#FF4E00]" />
          {label}
        </span>
        <span className="text-[11px] text-[var(--wo-text-muted)]">
          {SITE_CATEGORIES.length} kateqoriya · {TOTAL_SUBCATEGORIES} alt növ
        </span>
      </div>

      {/* Quick Search Across All Subcategories */}
      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Axtar: Restoran, Klinika, Elektronika, SaaS..."
        leftIcon={<Search className="w-4 h-4" />}
        rightSlot={
          search ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Axtarışı təmizlə"
              className="text-[var(--wo-text-muted)] hover:text-[var(--wo-text-primary)] p-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : undefined
        }
        aria-label="Kateqoriya axtarışı"
      />

      {search.trim().length > 0 && (
        <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto rounded-xl bg-black/[0.03] dark:bg-white/[0.04] p-2 border border-[var(--wo-glass-border)]">
          {quickMatches.length === 0 ? (
            <p className="text-xs text-[var(--wo-text-muted)] px-2 py-2 text-center">
              Uyğun kateqoriya tapılmadı
            </p>
          ) : (
            quickMatches.map(({ category, subCategory }) => {
              const selected =
                category.id === categoryId && subCategory.id === subCategoryId;
              return (
                <button
                  key={`${category.id}:${subCategory.id}`}
                  type="button"
                  onClick={() => {
                    onChange(category.id, subCategory.id);
                    setSearch('');
                  }}
                  className={cn(
                    'w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer',
                    selected
                      ? 'bg-[#FF4E00] text-white font-semibold'
                      : 'text-[var(--wo-text-primary)] hover:bg-black/5 dark:hover:bg-white/10'
                  )}
                >
                  <span className="truncate font-medium">{subCategory.name}</span>
                  <span
                    className={cn(
                      'text-[11px] truncate shrink-0',
                      selected ? 'text-white/85' : 'text-[var(--wo-text-muted)]'
                    )}
                  >
                    {category.name}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}

      {/* Main Category & Cascading Subcategory Dropdowns */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Select
          label="Əsas Kateqoriya"
          value={activeCategory.id}
          onChange={(e) => handleCategoryChange(e.target.value)}
          options={SITE_CATEGORIES.map((cat) => ({
            value: cat.id,
            label: cat.isDefault ? `${cat.name} (Default)` : cat.name,
          }))}
        />
        <Select
          label="Alt Kateqoriya"
          value={subCategoryId}
          onChange={(e) => onChange(activeCategory.id, e.target.value)}
          options={activeCategory.subCategories.map((sub) => ({
            value: sub.id,
            label: sub.name,
          }))}
        />
      </div>

      {/* Category description & quick-pick chips */}
      <div className="flex flex-col gap-2">
        <p className="text-[11px] text-[var(--wo-text-muted)] flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#FF4E00] shrink-0" />
          <span>{activeCategory.description}</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          {activeCategory.subCategories.map((sub) => {
            const active = sub.id === subCategoryId;
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => onChange(activeCategory.id, sub.id)}
                className={cn(
                  'px-2.5 py-1 rounded-xl text-[11px] font-medium transition-colors cursor-pointer border',
                  active
                    ? 'bg-[#FF4E00] text-white border-[#FF4E00]'
                    : 'bg-black/[0.02] dark:bg-white/[0.04] text-[var(--wo-text-secondary)] border-[var(--wo-glass-border)] hover:border-[#FF4E00]/50'
                )}
              >
                {sub.name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
