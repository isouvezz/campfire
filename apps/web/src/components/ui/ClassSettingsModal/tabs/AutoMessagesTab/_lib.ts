export interface ScheduleValue {
  freq: 'daily' | 'weekly';
  days: number[];
  hour: number;
  minute: number;
}

const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

export function toCron(v: ScheduleValue): string {
  const m = v.minute;
  const h = v.hour;
  if (v.freq === 'daily') return `${m} ${h} * * *`;
  const days = [...v.days].sort((a, b) => a - b).join(',');
  return `${m} ${h} * * ${days}`;
}

const WEEKDAYS_SET = '1,2,3,4,5';
const WEEKEND_SET = '0,6';

export function fromCron(cron: string): ScheduleValue | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const mStr = parts[0]!;
  const hStr = parts[1]!;
  const dom = parts[2]!;
  const mon = parts[3]!;
  const dow = parts[4]!;
  if (dom !== '*' || mon !== '*') return null;
  const minute = Number(mStr);
  const hour = Number(hStr);
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;

  if (dow === '*') return { freq: 'daily', days: [], hour, minute };

  const expanded = expandDow(dow);
  if (!expanded) return null;
  return { freq: 'weekly', days: expanded, hour, minute };
}

function expandDow(dow: string): number[] | null {
  if (/^\d(-\d)?(,\d(-\d)?)*$/.test(dow) === false) return null;
  const set = new Set<number>();
  for (const part of dow.split(',')) {
    if (part.includes('-')) {
      const [aStr, bStr] = part.split('-');
      if (aStr === undefined || bStr === undefined) return null;
      const a = Number(aStr);
      const b = Number(bStr);
      if (a < 0 || a > 6 || b < 0 || b > 6 || a > b) return null;
      for (let i = a; i <= b; i++) set.add(i);
    } else {
      const n = Number(part);
      if (n < 0 || n > 6) return null;
      set.add(n);
    }
  }
  return [...set].sort((a, b) => a - b);
}

export function formatSchedule(v: ScheduleValue): string {
  const hh = String(v.hour).padStart(2, '0');
  const mm = String(v.minute).padStart(2, '0');
  const time = `${hh}:${mm}`;
  if (v.freq === 'daily') return `매일 ${time}`;
  const sorted = [...v.days].sort((a, b) => a - b);
  const key = sorted.join(',');
  if (key === WEEKDAYS_SET) return `평일 ${time}`;
  if (key === WEEKEND_SET) return `주말 ${time}`;
  if (sorted.length === 1) return `매주 ${DAY_KO[sorted[0]!]} ${time}`;
  return `${sorted.map((d) => DAY_KO[d]).join('·')} ${time}`;
}
