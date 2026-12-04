// ─────────────────────────────────────────────────────────────────────────────
// Business-date helpers. Every property has its own IANA time zone
// (properties.timezone, e.g. 'Africa/Casablanca', 'Europe/Madrid',
// 'America/Lima'), and the server (Vercel) runs in UTC. Offsets are never
// fixed (DST, Ramadan in Morocco), so never hard-code one: everything goes
// through the IANA zone via Intl, which means the RUNTIME's tz database must
// be current (stale ICU data = 1h error).
//
// The zone is ALWAYS passed explicitly. Server code takes it from
// getUserSession() (session.timezone); client code from usePropertyLocale().
// Never use the browser's or the server's own zone: they differ from the
// property's, and server/browser rendering would disagree (hydration errors).
//
// Never derive a calendar date from local Date arithmetic (setDate/getDate +
// toISOString), which skips or repeats a day around offset changes.
// Calendar dates are plain 'YYYY-MM-DD' strings; arithmetic on them is done in
// UTC, where every day is exactly 24h. Instants (payment_date etc.) are bounded
// with dayRangeUTC(), which resolves the property's real offset for that day.
// ─────────────────────────────────────────────────────────────────────────────

/** Zone used when a property has none recorded (rows created before migration 040). */
export const DEFAULT_TZ = 'Africa/Casablanca'

/** Zone of Sweet Reservation's own books (superadmin console, platform billing). */
export const PLATFORM_TZ = 'Africa/Casablanca'

const ymdFormatters = new Map<string, Intl.DateTimeFormat>()
const partsFormatters = new Map<string, Intl.DateTimeFormat>()

function ymdFormatter(tz: string): Intl.DateTimeFormat {
  let f = ymdFormatters.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    ymdFormatters.set(tz, f)
  }
  return f
}

function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = partsFormatters.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    partsFormatters.set(tz, f)
  }
  return f
}

/** True when `tz` is an IANA zone this runtime knows. */
export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** `tz` if valid, otherwise DEFAULT_TZ. Use on values read from the DB. */
export function safeTimeZone(tz: string | null | undefined): string {
  return isValidTimeZone(tz) ? tz : DEFAULT_TZ
}

/** Today's date in the property's zone, as 'YYYY-MM-DD'. */
export function todayISO(tz: string, now: Date = new Date()): string {
  return ymdFormatter(tz).format(now)
}

/** Add (or subtract) whole days to a 'YYYY-MM-DD' date. DST-proof. */
export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** Whole days from `from` to `to` (both 'YYYY-MM-DD'). */
export function diffDaysISO(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

/** Property wall-clock minus UTC, in minutes, at the given instant. */
function offsetMinutes(at: number, tz: string): number {
  const p: Record<string, number> = {}
  for (const part of partsFormatter(tz).formatToParts(new Date(at))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value)
  }
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((wall - Math.floor(at / 1000) * 1000) / 60_000)
}

/** The UTC instant at which the given calendar day starts in the property's zone. */
export function dayStartUTC(iso: string, tz: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d)
  let t = guess - offsetMinutes(guess, tz) * 60_000
  // Re-resolve once in case the offset changed between the guess and the answer.
  t = guess - offsetMinutes(t, tz) * 60_000
  return new Date(t)
}

/** [start, end) instants (ISO strings) covering a property calendar day, for timestamptz filters. */
export function dayRangeUTC(iso: string, tz: string): { start: string; end: string } {
  return { start: dayStartUTC(iso, tz).toISOString(), end: dayStartUTC(addDaysISO(iso, 1), tz).toISOString() }
}

/** [start, end) instants covering the property days `from`..`to` inclusive. */
export function rangeUTC(from: string, to: string, tz: string): { start: string; end: string } {
  return { start: dayStartUTC(from, tz).toISOString(), end: dayStartUTC(addDaysISO(to, 1), tz).toISOString() }
}

/** Current hour (0-23) in the property's zone. */
export function hourInZone(tz: string, now: Date = new Date()): number {
  const h = partsFormatter(tz).formatToParts(now).find((p) => p.type === 'hour')
  return Number(h?.value ?? 0)
}

/**
 * The business day a night audit belongs to: work done after midnight but
 * before `cutoffHour` (default 05:00) still closes the previous day.
 */
export function businessDateISO(tz: string, now: Date = new Date(), cutoffHour = 5): string {
  const today = todayISO(tz, now)
  return hourInZone(tz, now) < cutoffHour ? addDaysISO(today, -1) : today
}

/** Consecutive 'YYYY-MM-DD' dates starting at `start`. */
export function dateSeries(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDaysISO(start, i))
}

/** The property calendar date of an instant (e.g. a payment_date timestamptz). */
export function dateOfInstant(instant: string | Date, tz: string): string {
  return todayISO(tz, typeof instant === 'string' ? new Date(instant) : instant)
}

/** Format a 'YYYY-MM-DD' date without the host timezone shifting it a day. */
export function formatISODate(iso: string, options: Intl.DateTimeFormatOptions, locale: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { ...options, timeZone: 'UTC' })
}

/**
 * Minutes from `nowMs` until today's `hh:mm` wall-clock time in the property's
 * zone (negative once it has passed). Independent of the runtime timezone, so
 * the server (UTC on Vercel) and the browser agree.
 */
export function minutesUntilWallTime(hhmm: string, nowMs: number, tz: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  const target = dayStartUTC(todayISO(tz, new Date(nowMs)), tz).getTime() + ((h || 0) * 60 + (m || 0)) * 60_000
  return Math.round((target - nowMs) / 60_000)
}
