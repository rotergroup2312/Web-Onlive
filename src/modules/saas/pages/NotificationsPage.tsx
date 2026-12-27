import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Mail } from 'lucide-react';
import { Button, GlassCard, Skeleton, Tabs, toast } from '../../../components/ui';
import {
  fetchNotifications,
  markAllNotificationsReadApi,
  markNotificationReadApi,
} from '../services/saasApi';
import type { NotificationItemDto } from '../types';

export default function NotificationsPage() {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<NotificationItemDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadData = useCallback(async (unreadOnly: boolean) => {
    setLoading(true);
    try {
      const res = await fetchNotifications(unreadOnly);
      setItems(res.items);
      setUnreadCount(res.unreadCount);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Bildirişləri yükləmək alınmadı.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(filter === 'unread');
  }, [filter, loadData]);

  const handleMarkRead = async (id: string) => {
    try {
      await markNotificationReadApi(id);
      setItems((prev) =>
        prev
          .map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n))
          .filter((n) => (filter === 'unread' ? !n.readAt : true))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Oxundu kimi işarələmək alınmadı.',
        'error'
      );
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsReadApi();
      toast('Bütün bildirişlər oxundu kimi işarələndi', 'success');
      await loadData(filter === 'unread');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Əməliyyat zamanı xəta baş verdi.',
        'error'
      );
    }
  };

  return (
    <div className="flex flex-col gap-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
            Bildirişlər
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1 tabular-nums">
            Plan müddəti (7 / 3 / 1 gün), güzəşt müddəti və sistem xəbərdarlıqları · Oxunmamış: {unreadCount}
          </p>
        </div>
        {unreadCount > 0 && (
          <Button variant="secondary" onClick={() => void handleMarkAllRead()}>
            <CheckCheck className="w-4 h-4" aria-hidden="true" />
            <span>Hamısını oxundu et</span>
          </Button>
        )}
      </div>

      <Tabs
        activeId={filter}
        onChange={(id) => setFilter(id as 'all' | 'unread')}
        items={[
          { id: 'all', label: 'Hamısı' },
          { id: 'unread', label: 'Oxunmamış', count: unreadCount },
        ]}
      />

      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-4 flex flex-col gap-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <Bell className="w-10 h-10 text-[#FF4E00] mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm text-[var(--wo-text-muted)]">
              {filter === 'unread' ? 'Oxunmamış bildiriş yoxdur.' : 'Hələ bildiriş yoxdur.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--wo-glass-border)]">
            {items.map((n) => {
              const unread = !n.readAt;
              return (
                <div
                  key={n.id}
                  className={`px-5 py-4 flex flex-wrap items-start justify-between gap-4 transition-colors ${
                    unread ? 'bg-[#FF4E00]/[0.05]' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm ${
                          unread
                            ? 'font-bold text-[var(--wo-text-primary)]'
                            : 'font-medium text-[var(--wo-text-secondary)]'
                        }`}
                      >
                        {n.title}
                      </span>
                      {unread && (
                        <span className="text-xs font-semibold text-[#FF4E00]">· Yeni</span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--wo-text-secondary)] mt-1 leading-relaxed">
                      {n.message}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--wo-text-muted)] mt-2 tabular-nums">
                      <span>{new Date(n.createdAt).toLocaleString('az-AZ')}</span>
                      {(n.channel === 'EMAIL' || n.channel === 'BOTH') && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="w-3 h-3" aria-hidden="true" />
                          E-poçt: {n.emailStatus}
                        </span>
                      )}
                    </div>
                  </div>
                  {unread && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleMarkRead(n.id)}
                    >
                      Oxundu
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
