import type { Task } from '../types';
import { addDays, normalizeRemindToken, toLocalDateStr } from './markdown';

/** Date -> 本地 YYYY-MM-DDTHH:mm（与 <input type="datetime-local"> 值直接互通） */
export function toLocalIsoMinute(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function parseRemindDate(remindAt: string): Date {
  const norm = normalizeRemindToken(remindAt) || remindAt;
  const m = norm.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return new Date(NaN);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0);
}

export function addMinutesLocal(minutes: number, base: Date = new Date()): string {
  return toLocalIsoMinute(new Date(base.getTime() + minutes * 60000));
}

export function atTimeOnDay(offsetDays: number, hh: number, mm: number, base: Date = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays, hh, mm, 0, 0);
  return toLocalIsoMinute(d);
}

/** 一键提醒预设：过了傍晚 18 点后「今晚 19:00」自动变成「明晚 19:00」；若设了未来截止日，追加「截止日 09:00」。 */
export function buildRemindPresets(due?: string, base: Date = new Date()): { key: string; label: string; value: string }[] {
  const items: { key: string; label: string; value: string }[] = [
    { key: 'm10', label: '10分钟后', value: addMinutesLocal(10, base) },
    { key: 'm30', label: '30分钟后', value: addMinutesLocal(30, base) },
    { key: 'h1', label: '1小时后', value: addMinutesLocal(60, base) },
  ];
  const eveningDay = base.getHours() < 18 ? 0 : 1;
  items.push({ key: 'eve', label: eveningDay === 0 ? '今晚 19:00' : '明晚 19:00', value: atTimeOnDay(eveningDay, 19, 0, base) });
  items.push({ key: 'tm', label: '明早 09:00', value: atTimeOnDay(1, 9, 0, base) });
  if (due) {
    const dueVal = `${due}T09:00`;
    if (dueVal > toLocalIsoMinute(base)) items.push({ key: 'due', label: '截止日 09:00', value: dueVal });
  }
  const seen = new Set<string>();
  return items.filter((it) => {
    if (seen.has(it.value)) return false;
    seen.add(it.value);
    return true;
  });
}

/** 紧凑展示：今天 14:30 / 明天 09:00 / 12-26 09:00 */
export function formatRemindLabel(remindAt: string, base: Date = new Date()): string {
  const norm = normalizeRemindToken(remindAt) || remindAt;
  const m = norm.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return norm;
  const datePart = `${m[1]}-${m[2]}-${m[3]}`;
  const hm = `${m[4]}:${m[5]}`;
  if (datePart === toLocalDateStr(base)) return `今天 ${hm}`;
  if (datePart === addDays(base, 1)) return `明天 ${hm}`;
  return `${Number(m[2])}-${m[3]} ${hm}`;
}

export function reminderKey(t: Pick<Task, 'id' | 'remindAt'>): string {
  return `${t.id}@${t.remindAt || ''}`;
}

/** 找出到点且未完成、且本提醒时间点尚未触发过的任务，按提醒时间先后排序。 */
export function dueReminders(tasks: Task[], fired: Set<string>, now: Date = new Date(), enabled = true): Task[] {
  if (!enabled) return [];
  const nowMs = now.getTime();
  return tasks
    .filter((t) => {
      if (!t.remindAt || t.status === 'done') return false;
      if (fired.has(reminderKey(t))) return false;
      const d = parseRemindDate(t.remindAt);
      return !Number.isNaN(d.getTime()) && d.getTime() <= nowMs;
    })
    .sort((a, b) => (a.remindAt || '').localeCompare(b.remindAt || ''));
}
