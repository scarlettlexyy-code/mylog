/**
 * Global Selected Month Store (persisted in localStorage + event-synced across all pages)
 */

export const SELECTED_MONTH_KEY = 'mylog_selected_month_v1';
export const MONTH_CHANGE_EVENT = 'mylog:month-change';

export const MONTHS_LIST = [
  { value: '2026-09', label: 'September 2026' },
  { value: '2026-10', label: 'Oktober 2026' },
  { value: '2026-11', label: 'November 2026' },
  { value: '2026-12', label: 'Desember 2026' },
  { value: '2027-01', label: 'Januari 2027' },
  { value: '2027-02', label: 'Februari 2027' },
  { value: '2027-03', label: 'Maret 2027' },
  { value: '2027-04', label: 'April 2027' },
  { value: '2027-05', label: 'Mei 2027' },
  { value: '2027-06', label: 'Juni 2027' },
  { value: '2027-07', label: 'Juli 2027' },
  { value: '2027-08', label: 'Agustus 2027' },
  { value: '2027-09', label: 'September 2027' },
  { value: '2027-10', label: 'Oktober 2027' },
  { value: '2027-11', label: 'November 2027' },
  { value: '2027-12', label: 'Desember 2027' },
];

export function getTodayWita(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

export function getCurrentMonthWita(): string {
  return getTodayWita().substring(0, 7);
}

export function getMonthLabel(monthStr: string): string {
  const found = MONTHS_LIST.find((m) => m.value === monthStr);
  if (found) return found.label;
  try {
    const [y, m] = monthStr.split('-').map(Number);
    const d = new Date(y, m - 1, 1);
    return d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  } catch {
    return monthStr;
  }
}

/**
 * Returns the target date (YYYY-MM-DD) to query /api/dashboard for a given month.
 * If it's the current month, returns today's WITA date; otherwise returns the last day of that month.
 */
export function getTargetDateForMonth(monthStr: string): string {
  const currentMonth = getCurrentMonthWita();
  if (monthStr === currentMonth) {
    return getTodayWita();
  }
  const [y, m] = monthStr.split('-').map(Number);
  if (!y || !m) return getTodayWita();
  const lastDay = new Date(y, m, 0).getDate();
  return `${monthStr}-${String(lastDay).padStart(2, '0')}`;
}

/**
 * Returns the default input date (YYYY-MM-DD) for a selected month.
 */
export function getDefaultDateForMonth(monthStr: string): string {
  const currentMonth = getCurrentMonthWita();
  if (monthStr === currentMonth) {
    return getTodayWita();
  }
  return `${monthStr}-01`;
}

export function getGlobalSelectedMonth(): string {
  const fallback = getCurrentMonthWita();
  if (typeof window === 'undefined') return fallback;
  try {
    const saved = window.localStorage.getItem(SELECTED_MONTH_KEY);
    if (saved && /^\d{4}-\d{2}$/.test(saved)) {
      return saved;
    }
  } catch {}
  return fallback;
}

export function setGlobalSelectedMonth(monthStr: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SELECTED_MONTH_KEY, monthStr);
    window.dispatchEvent(new CustomEvent(MONTH_CHANGE_EVENT, { detail: monthStr }));
  } catch {}
}
