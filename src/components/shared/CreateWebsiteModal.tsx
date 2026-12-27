import { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import {
  DEFAULT_CATEGORY_ID,
  DEFAULT_SUBCATEGORY_ID,
  getCategoryLabel,
} from '../../config/site-categories';
import {
  normalizeDomainSlug,
  useAuthStore,
  type WebsiteTenant,
} from '../../lib/store/useAuthStore';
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

export interface CreateWebsiteModalProps {
  open: boolean;
  onClose: () => void;
  defaultOrganizationId?: string;
  onCreated?: (site: WebsiteTenant) => void;
}

export function CreateWebsiteModal({
  open,
  onClose,
  defaultOrganizationId,
  onCreated,
}: CreateWebsiteModalProps) {
  const organizations = useAuthStore((s) => s.organizations);
  const activeOrganizationId = useAuthStore((s) => s.activeOrganizationId);
  const createWebsite = useAuthStore((s) => s.createWebsite);
  const { logAction } = useAudit();

  const [organizationId, setOrganizationId] = useState(
    defaultOrganizationId || activeOrganizationId
  );
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [domainManuallyEdited, setDomainManuallyEdited] = useState(false);
  const [themeId, setThemeId] = useState('modern');
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [categoryId, setCategoryId] = useState<string>(DEFAULT_CATEGORY_ID);
  const [subCategoryId, setSubCategoryId] = useState<string>(DEFAULT_SUBCATEGORY_ID);
  const [description, setDescription] = useState('');
  const [switchToNew, setSwitchToNew] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const targetOrgId = defaultOrganizationId || activeOrganizationId;
    const targetOrg =
      organizations.find((o) => o.id === targetOrgId) ?? organizations[0];
    setOrganizationId(targetOrg?.id ?? '');
    setCategoryId(targetOrg?.categoryId || DEFAULT_CATEGORY_ID);
    setSubCategoryId(targetOrg?.subCategoryId || DEFAULT_SUBCATEGORY_ID);
    setName('');
    setDomain('');
    setDomainManuallyEdited(false);
    setThemeId('modern');
    setStatus('draft');
    setDescription('');
    setSwitchToNew(true);
    setError('');
  }, [open, defaultOrganizationId, activeOrganizationId, organizations]);

  const handleOrgChange = (nextOrgId: string) => {
    setOrganizationId(nextOrgId);
    const org = organizations.find((o) => o.id === nextOrgId);
    if (org) {
      setCategoryId(org.categoryId || DEFAULT_CATEGORY_ID);
      setSubCategoryId(org.subCategoryId || DEFAULT_SUBCATEGORY_ID);
    }
  };

  const handleNameChange = (val: string) => {
    setName(val);
    if (!domainManuallyEdited) {
      setDomain(val.trim() ? normalizeDomainSlug(val).name : '');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId) {
      setError('Saytın bağlı olacağı müəssisə seçilməlidir');
      return;
    }
    if (name.trim().length < 2 && domain.trim().length < 2) {
      setError('Sayt adı və ya domen daxil edilməlidir');
      return;
    }

    const parentOrg = organizations.find((o) => o.id === organizationId);
    const created = createWebsite({
      organizationId,
      name: name.trim() || normalizeDomainSlug(domain).name,
      domain: domain.trim() || name.trim(),
      themeId,
      status,
      categoryId,
      subCategoryId,
      description: description.trim(),
      switchToNew,
    });

    if (!created) return;

    logAction({
      module: 'my-website',
      action: 'create',
      target: created.name,
      details: `Müəssisə: ${parentOrg?.name ?? organizationId} · Kateqoriya: ${getCategoryLabel(
        categoryId,
        subCategoryId
      )}`,
    });
    toast(`"${created.name}" saytı "${parentOrg?.name}" müəssisəsinə əlavə edildi`, 'success');
    onCreated?.(created);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Yeni sayt yarat"
      description="Sayt seçilmiş müəssisəyə bağlanır. Bir müəssisə daxilində bir neçə fərqli sayt yarada bilərsiniz."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Ləğv et
          </Button>
          <Button type="submit" form="create-website-form">
            Sayt yarat
          </Button>
        </>
      }
    >
      <form
        id="create-website-form"
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
        noValidate
      >
        <Select
          label="Bağlı olduğu müəssisə"
          required
          value={organizationId}
          onChange={(e) => handleOrgChange(e.target.value)}
          options={organizations.map((org) => ({
            value: org.id,
            label: `${org.name} (${org.websites.length} sayt)`,
          }))}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Sayt adı"
            required
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="Məs. delivery.qehveevi.az"
            error={error}
          />
          <Input
            label="Domen ünvanı"
            leftIcon={<Globe className="w-4 h-4" />}
            value={domain}
            onChange={(e) => {
              setDomainManuallyEdited(true);
              setDomain(e.target.value);
            }}
            placeholder="delivery.qehveevi.az"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label="Tema"
            value={themeId}
            onChange={(e) => setThemeId(e.target.value)}
            options={THEME_OPTIONS}
          />
          <Select
            label="Başlanğıc status"
            value={status}
            onChange={(e) => setStatus(e.target.value as 'draft' | 'published')}
            options={[
              { value: 'draft', label: 'Qaralama' },
              { value: 'published', label: 'Yayımlanıb' },
            ]}
          />
        </div>

        <SiteCategoryPicker
          label="Sayt kateqoriyası (müəssisədən miras alınır, dəyişdirilə bilər)"
          categoryId={categoryId}
          subCategoryId={subCategoryId}
          onChange={(cat, sub) => {
            setCategoryId(cat);
            setSubCategoryId(sub);
          }}
        />

        <Textarea
          label="Qısa təsvir"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Bu saytın məqsədi (məs. onlayn menyu, B2B portal, kampaniya landing səhifəsi)..."
        />

        <Checkbox
          label="Yaradıldıqdan sonra bu saytı aktiv et"
          checked={switchToNew}
          onChange={(e) => setSwitchToNew(e.target.checked)}
        />
      </form>
    </Modal>
  );
}
