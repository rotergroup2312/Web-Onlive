import { useEffect, useState } from 'react';
import { Building2, Globe } from 'lucide-react';
import {
  DEFAULT_CATEGORY_ID,
  DEFAULT_SUBCATEGORY_ID,
  getCategoryLabel,
} from '../../config/site-categories';
import {
  normalizeDomainSlug,
  useAuthStore,
  type OrganizationTenant,
} from '../../lib/store/useAuthStore';
import type { PlanTier } from '../../lib/rbac/types';
import { useAudit } from '../../lib/audit/useAudit';
import { Button, Checkbox, Input, Modal, Select, Textarea, toast } from '../ui';
import { SiteCategoryPicker } from './SiteCategoryPicker';

const THEME_OPTIONS = [
  { value: 'modern', label: 'Modern (Biznes & SaaS)' },
  { value: 'classic', label: 'Classic (Korporativ)' },
  { value: 'elegant', label: 'Elegant (Premium)' },
  { value: 'pizza-house', label: 'Pizza House' },
  { value: 'pizzamania', label: 'Pizzamania' },
  { value: 'randevu-cafe', label: 'Randevu Cafe' },
  { value: 'speech-academy', label: 'Speech Academy' },
  { value: 'warm-gourmet', label: 'Warm Gourmet' },
  { value: 'by-salmanov', label: 'By Salmanov' },
];

export interface CreateOrganizationModalProps {
  open: boolean;
  onClose: () => void;
  editingOrganization?: OrganizationTenant | null;
  onCreated?: (org: OrganizationTenant) => void;
}

export function CreateOrganizationModal({
  open,
  onClose,
  editingOrganization = null,
  onCreated,
}: CreateOrganizationModalProps) {
  const createOrganization = useAuthStore((s) => s.createOrganization);
  const updateOrganization = useAuthStore((s) => s.updateOrganization);
  const { logAction } = useAudit();

  const [name, setName] = useState('');
  const [city, setCity] = useState('Bakı');
  const [plan, setPlan] = useState<PlanTier>('pro');
  const [categoryId, setCategoryId] = useState<string>(DEFAULT_CATEGORY_ID);
  const [subCategoryId, setSubCategoryId] = useState<string>(DEFAULT_SUBCATEGORY_ID);
  const [description, setDescription] = useState('');

  const [createInitialWebsite, setCreateInitialWebsite] = useState(true);
  const [initialSiteDomain, setInitialSiteDomain] = useState('');
  const [domainManuallyEdited, setDomainManuallyEdited] = useState(false);
  const [initialSiteThemeId, setInitialSiteThemeId] = useState('modern');
  const [switchToNew, setSwitchToNew] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingOrganization) {
      setName(editingOrganization.name);
      setCity(editingOrganization.city);
      setPlan(editingOrganization.plan);
      setCategoryId(editingOrganization.categoryId || DEFAULT_CATEGORY_ID);
      setSubCategoryId(editingOrganization.subCategoryId || DEFAULT_SUBCATEGORY_ID);
      setDescription(editingOrganization.description ?? '');
      setCreateInitialWebsite(false);
    } else {
      setName('');
      setCity('Bakı');
      setPlan('pro');
      setCategoryId(DEFAULT_CATEGORY_ID);
      setSubCategoryId(DEFAULT_SUBCATEGORY_ID);
      setDescription('');
      setCreateInitialWebsite(true);
      setInitialSiteDomain('');
      setDomainManuallyEdited(false);
      setInitialSiteThemeId('modern');
      setSwitchToNew(true);
    }
  }, [open, editingOrganization]);

  const handleNameChange = (nextName: string) => {
    setName(nextName);
    if (!editingOrganization && !domainManuallyEdited) {
      setInitialSiteDomain(nextName.trim() ? normalizeDomainSlug(nextName).name : '');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Müəssisə adı ən azı 2 simvol olmalıdır');
      return;
    }

    if (editingOrganization) {
      updateOrganization(editingOrganization.id, {
        name: name.trim(),
        city: city.trim() || 'Bakı',
        plan,
        categoryId,
        subCategoryId,
        description: description.trim(),
      });
      logAction({
        module: 'organizations',
        action: 'update',
        target: name.trim(),
        details: `Kateqoriya: ${getCategoryLabel(categoryId, subCategoryId)}`,
      });
      toast(`"${name.trim()}" müəssisəsi yeniləndi`, 'success');
      onClose();
      return;
    }

    const created = createOrganization({
      name: name.trim(),
      city: city.trim() || 'Bakı',
      plan,
      categoryId,
      subCategoryId,
      description: description.trim(),
      createInitialWebsite,
      initialSiteName: initialSiteDomain.trim() || undefined,
      initialSiteDomain: initialSiteDomain.trim() || undefined,
      initialSiteThemeId,
      switchToNew,
    });

    logAction({
      module: 'organizations',
      action: 'create',
      target: created.name,
      details: `Yeni müəssisə (${getCategoryLabel(categoryId, subCategoryId)})${
        created.websites[0] ? ` · İlkin sayt: ${created.websites[0].name}` : ''
      }`,
    });
    toast(`"${created.name}" müəssisəsi yaradıldı`, 'success');
    onCreated?.(created);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editingOrganization ? 'Müəssisəni redaktə et' : 'Yeni müəssisə yarat'}
      description="Müəssisənin kateqoriyasını seçin. Bir müəssisə daxilində istədiyiniz qədər sayt yarada bilərsiniz."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Ləğv et
          </Button>
          <Button type="submit" form="create-organization-form">
            {editingOrganization ? 'Dəyişiklikləri yadda saxla' : 'Müəssisə yarat'}
          </Button>
        </>
      }
    >
      <form
        id="create-organization-form"
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Müəssisə adı"
            required
            leftIcon={<Building2 className="w-4 h-4" />}
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="Məs. Qəhvə Evi MMC"
            error={error}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Şəhər"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Bakı"
            />
            <Select
              label="Plan"
              value={plan}
              onChange={(e) => setPlan(e.target.value as PlanTier)}
              options={[
                { value: 'starter', label: 'Starter' },
                { value: 'growth', label: 'Growth' },
                { value: 'pro', label: 'Pro' },
                { value: 'enterprise', label: 'Enterprise' },
              ]}
            />
          </div>
        </div>

        <SiteCategoryPicker
          label="Müəssisə kateqoriyası"
          categoryId={categoryId}
          subCategoryId={subCategoryId}
          onChange={(cat, sub) => {
            setCategoryId(cat);
            setSubCategoryId(sub);
          }}
        />

        <Textarea
          label="Müəssisə haqqında qısa məlumat"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Fəaliyyət istiqaməti, filiallar və ya qeydlər..."
        />

        {!editingOrganization && (
          <div className="flex flex-col gap-3 rounded-2xl glass-surface-subtle p-4">
            <Checkbox
              label="Bu müəssisə üçün ilkin saytı da dərhal yarat"
              checked={createInitialWebsite}
              onChange={(e) => setCreateInitialWebsite(e.target.checked)}
            />

            {createInitialWebsite && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <Input
                  label="İlkin sayt domeni"
                  leftIcon={<Globe className="w-4 h-4" />}
                  value={initialSiteDomain}
                  onChange={(e) => {
                    setDomainManuallyEdited(true);
                    setInitialSiteDomain(e.target.value);
                  }}
                  placeholder="qehveevi.az"
                />
                <Select
                  label="Başlanğıc tema"
                  value={initialSiteThemeId}
                  onChange={(e) => setInitialSiteThemeId(e.target.value)}
                  options={THEME_OPTIONS}
                />
              </div>
            )}

            <Checkbox
              label="Yaradıldıqdan sonra bu müəssisəyə keçid et"
              checked={switchToNew}
              onChange={(e) => setSwitchToNew(e.target.checked)}
            />
          </div>
        )}
      </form>
    </Modal>
  );
}
