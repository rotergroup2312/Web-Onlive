import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, History, Upload } from 'lucide-react';
import { Badge, Tabs } from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { ExportPanel } from '../components/ExportPanel';
import { ImportWizard } from '../components/ImportWizard';
import { BackupsAndVersionsPanel } from '../components/BackupsAndVersionsPanel';

export default function ImportExportPage() {
  const { t } = useTranslation();
  const activeOrg = useAuthStore((s) => s.getActiveOrganization());
  const activeWebsite = useAuthStore((s) => s.getActiveWebsite());

  const [activeTab, setActiveTab] = useState<'export' | 'import' | 'versions'>('export');
  const [refreshSignal, setRefreshSignal] = useState(0);

  const bumpRefresh = () => setRefreshSignal((prev) => prev + 1);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--wo-text-primary)] tracking-tight">
            {t('pkg.pageTitle')}
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            {t('pkg.pageSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">{activeOrg.name}</Badge>
          <Badge tone="brand">{activeWebsite.name}</Badge>
        </div>
      </div>

      <Tabs
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as 'export' | 'import' | 'versions')}
        items={[
          {
            id: 'export',
            label: t('pkg.tabs.export'),
            icon: <Download className="w-4 h-4" />,
          },
          {
            id: 'import',
            label: t('pkg.tabs.import'),
            icon: <Upload className="w-4 h-4" />,
          },
          {
            id: 'versions',
            label: t('pkg.tabs.versions'),
            icon: <History className="w-4 h-4" />,
          },
        ]}
      />

      {activeTab === 'export' && <ExportPanel onCompleted={bumpRefresh} />}
      {activeTab === 'import' && <ImportWizard onApplied={bumpRefresh} />}
      {activeTab === 'versions' && (
        <BackupsAndVersionsPanel refreshSignal={refreshSignal} />
      )}
    </div>
  );
}
