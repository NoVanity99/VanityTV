/** "9:42 PM": the clock time this many minutes from now. */
export function clockAfter(minutes: number): string {
  const date = new Date(Date.now() + Math.max(0, minutes) * 60000);
  try {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  } catch {
    const m = date.getMinutes();
    return `${date.getHours()}:${m < 10 ? '0' : ''}${m}`;
  }
}

/** "Feb 18, 2022". */
export function formatDate(iso: string): string | null {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return null;
  try {
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
}
