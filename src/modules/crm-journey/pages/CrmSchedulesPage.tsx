import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Save } from 'lucide-react';
import {
  Badge,
  Button,
  GlassCard,
  Input,
  Skeleton,
  toast,
} from '../../../components/ui';
import { fetchSchedules, saveScheduleApi } from '../services/crmApi';
import type { CrmScheduleItemDto } from '../types';

export default function CrmSchedulesPage() {
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<Array<{ id: string; fullName: string; title: string }>>([]);
  const [items, setItems] = useState<CrmScheduleItemDto[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>(''); // '' = tenant default
  const [isOnLeave, setIsOnLeave] = useState(false);
  const [leaveFrom, setLeaveFrom] = useState('');
  const [leaveTo, setLeaveTo] = useState('');
  const [substituteUserId, setSubstituteUserId] = useState('');
  const [maxActiveLeads, setMaxActiveLeads] = useState('50');
  const [timezone, setTimezone] = useState('Asia/Baku');
  const [weeklyHours, setWeeklyHours] = useState<
    Record<string, { start: string; end: string; enabled?: boolean }>
  >({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchSchedules();
      setUsers(res.users);
      setItems(res.items);
      const def = res.items.find((s) => !s.userId);
      setWeeklyHours(def?.weeklyHours ?? res.defaultHours);
      setMaxActiveLeads(String(def?.maxActiveLeads ?? 50));
      setTimezone(def?.timezone ?? 'Asia/Baku');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Qrafiklər yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectTarget = (userId: string) => {
    setSelectedUserId(userId);
    const match = items.find((s) => (s.userId || '') === userId);
    setIsOnLeave(Boolean(match?.isOnLeave));
    setLeaveFrom(match?.leaveFrom ? match.leaveFrom.slice(0, 10) : '');
    setLeaveTo(match?.leaveTo ? match.leaveTo.slice(0, 10) : '');
    setSubstituteUserId(match?.substituteUserId || '');
    setMaxActiveLeads(String(match?.maxActiveLeads ?? 50));
    setTimezone(match?.timezone || 'Asia/Baku');
    if (match?.weeklyHours) setWeeklyHours(match.weeklyHours);
  };

  const handleSave = async () => {
    try {
      await saveScheduleApi({
        userId: selectedUserId || null,
        timezone,
        weeklyHours,
        isOnLeave,
        leaveFrom: leaveFrom || null,
        leaveTo: leaveTo || null,
        substituteUserId: substituteUserId || null,
        maxActiveLeads: Number(maxActiveLeads) || 50,
      });
      toast('İş qrafiki saxlanıldı.', 'success');
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Xəta baş verdi.', 'error');
    }
  };

  const dayLabels: Array<[string, string]> = [
    ['mon', 'B.e'],
    ['tue', 'Ç.a'],
    ['wed', 'Çər'],
    ['thu', 'C.a'],
    ['fri', 'Cüm'],
    ['sat', 'Şən'],
    ['sun', 'Baz'],
  ];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">İş Saatları və Məzuniyyət</h1>
        <p className="text-sm text-[var(--wo-text-muted)]">
          Əməkdaş qrafiki, məzuniyyət tarixləri, əvəzedici və maksimum aktiv müraciət limiti.
        </p>
      </div>

      {loading ? (
        <Skeleton className="h-72 rounded-3xl" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <GlassCard className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => selectTarget('')}
              className={`text-left px-3.5 py-2.5 rounded-xl text-sm cursor-pointer ${
                selectedUserId === '' ? 'bg-[#FF4E00] text-white font-semibold' : 'glass-surface-subtle'
              }`}
            >
              Ümumi şirkət qrafiki (default)
            </button>
            {users.map((u) => {
              const s = items.find((x) => x.userId === u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => selectTarget(u.id)}
                  className={`flex items-center justify-between text-left px-3.5 py-2.5 rounded-xl text-sm cursor-pointer ${
                    selectedUserId === u.id ? 'bg-[#FF4E00] text-white font-semibold' : 'glass-surface-subtle'
                  }`}
                >
                  <span>{u.fullName}</span>
                  {s?.isOnLeave && <Badge tone="warning">Məzuniyyət</Badge>}
                </button>
              );
            })}
          </GlassCard>

          <GlassCard className="lg:col-span-2 flex flex-col gap-4">
            <div className="flex items-center gap-2 font-bold text-[var(--wo-text-primary)]">
              <CalendarClock className="w-5 h-5 text-[#FF4E00]" />
              {selectedUserId === ''
                ? 'Ümumi şirkət qrafiki'
                : users.find((u) => u.id === selectedUserId)?.fullName}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Saat qurşağı" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
              <Input
                label="Maksimum aktiv müraciət limiti"
                type="number"
                value={maxActiveLeads}
                onChange={(e) => setMaxActiveLeads(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-2">
              {dayLabels.map(([key, label]) => {
                const slot = weeklyHours[key] ?? { start: '09:00', end: '18:00', enabled: true };
                return (
                  <div key={key} className="grid grid-cols-4 items-center gap-2 text-xs glass-surface-subtle px-3 py-2 rounded-xl">
                    <label className="flex items-center gap-2 font-semibold">
                      <input
                        type="checkbox"
                        checked={slot.enabled !== false}
                        onChange={(e) =>
                          setWeeklyHours((p) => ({
                            ...p,
                            [key]: { ...slot, enabled: e.target.checked },
                          }))
                        }
                      />
                      {label}
                    </label>
                    <Input
                      type="time"
                      value={slot.start}
                      onChange={(e) =>
                        setWeeklyHours((p) => ({
                          ...p,
                          [key]: { ...slot, start: e.target.value },
                        }))
                      }
                    />
                    <Input
                      type="time"
                      value={slot.end}
                      onChange={(e) =>
                        setWeeklyHours((p) => ({
                          ...p,
                          [key]: { ...slot, end: e.target.value },
                        }))
                      }
                    />
                    <span className="text-[var(--wo-text-muted)] text-right">
                      {slot.enabled === false ? 'İstirahət' : 'İş günü'}
                    </span>
                  </div>
                );
              })}
            </div>

            {selectedUserId !== '' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--wo-glass-border)]">
                <label className="sm:col-span-2 flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={isOnLeave} onChange={(e) => setIsOnLeave(e.target.checked)} />
                  Hazırda məzuniyyətdədir
                </label>
                <Input type="date" label="Məzuniyyət başlanğıcı" value={leaveFrom} onChange={(e) => setLeaveFrom(e.target.value)} />
                <Input type="date" label="Məzuniyyət sonu" value={leaveTo} onChange={(e) => setLeaveTo(e.target.value)} />
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Əvəzedici əməkdaş</label>
                  <select
                    value={substituteUserId}
                    onChange={(e) => setSubstituteUserId(e.target.value)}
                    className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
                  >
                    <option value="">Seçilməyib (nəzarətçiyə yönəlir)</option>
                    {users
                      .filter((u) => u.id !== selectedUserId)
                      .map((u) => (
                        <option key={u.id} value={u.id}>{u.fullName}</option>
                      ))}
                  </select>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button onClick={() => void handleSave()}>
                <Save className="w-4 h-4" /> Saxla
              </Button>
            </div>
          </GlassCard>
        </div>
      )}
    </div>
  );
}
