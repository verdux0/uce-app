const TZ = 'Europe/Madrid';

const dayFmt = new Intl.DateTimeFormat('es-ES', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const timeFmt = new Intl.DateTimeFormat('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const shortFmt = new Intl.DateTimeFormat('es-ES', {
  timeZone: TZ,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «Jueves, 26 de noviembre» */
export const formatDay = (iso: string) => capitalize(dayFmt.format(new Date(iso)));
/** «18:30» */
export const formatTime = (iso: string) => timeFmt.format(new Date(iso));
/** «26 nov 2026, 18:30» */
export const formatDateTime = (iso: string) => shortFmt.format(new Date(iso));

/** «Jueves, 26 de noviembre · 18:00 – 21:00» (o con las dos fechas si cambia de día). */
export function formatRange(startIso: string, endIso: string) {
  const sameDay = formatDay(startIso) === formatDay(endIso);
  return sameDay
    ? `${formatDay(startIso)} · ${formatTime(startIso)} – ${formatTime(endIso)}`
    : `${formatDay(startIso)} ${formatTime(startIso)} – ${formatDay(endIso)} ${formatTime(endIso)}`;
}

/** «2 h 30 min» */
export function formatDuration(startIso: string, endIso: string) {
  const mins = Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min';
}

/** Para <input type="datetime-local">: fecha ISO → «2026-11-26T18:00» en hora local del dispositivo. */
export function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Valor de <input type="datetime-local"> → ISO (interpretado en la hora local del dispositivo). */
export const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : '');
