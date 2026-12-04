function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function calendarDayDiff(now: Date, target: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((startOfLocalDay(now) - startOfLocalDay(target)) / msPerDay);
}

/**
 * Formats a compact email timestamp for list rows directly from `timestampMs`
 * so relative labels ("HH:mm", "昨天", "MM月DD日") never go stale across days.
 */
export function formatEmailShortTime(
  timestampMs?: number,
  fallback?: string,
  now: Date = new Date()
): string {
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return fallback || '';
  }
  const dt = new Date(timestampMs);
  if (Number.isNaN(dt.getTime())) {
    return fallback || '';
  }

  const diffDays = calendarDayDiff(now, dt);
  if (diffDays === 0) {
    return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  }
  if (diffDays === 1) {
    return '昨天';
  }
  if (dt.getFullYear() === now.getFullYear()) {
    return `${pad2(dt.getMonth() + 1)}月${pad2(dt.getDate())}日`;
  }
  return `${dt.getFullYear()}/${pad2(dt.getMonth() + 1)}/${pad2(dt.getDate())}`;
}

/**
 * Formats a full email timestamp for detail headers, contact timelines, and
 * forward quotes directly from `timestampMs` so it always matches the list date.
 */
export function formatEmailFullTime(
  timestampMs?: number,
  fallback?: string,
  now: Date = new Date()
): string {
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return fallback || '';
  }
  const dt = new Date(timestampMs);
  if (Number.isNaN(dt.getTime())) {
    return fallback || '';
  }

  const hhmm = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  const diffDays = calendarDayDiff(now, dt);
  if (diffDays === 0) {
    return `今天 ${hhmm}`;
  }
  if (diffDays === 1) {
    return `昨天 ${hhmm}`;
  }
  if (dt.getFullYear() === now.getFullYear()) {
    return `${pad2(dt.getMonth() + 1)}月${pad2(dt.getDate())}日 ${hhmm}`;
  }
  return `${dt.getFullYear()}年${pad2(dt.getMonth() + 1)}月${pad2(dt.getDate())}日 ${hhmm}`;
}
