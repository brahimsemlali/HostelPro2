import { clsx, type ClassValue } from "clsx"
import { addDaysISO, diffDaysISO, todayISO as zonedTodayISO } from './dates'
import { formatMoney } from './locale'
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Sanitise a user search term before interpolating it into a PostgREST `.or()`
 * filter string. `.or()` parses commas, parentheses, dots, and `*` as filter
 * syntax, so raw user input can inject extra clauses. We strip those
 * metacharacters (and `%`/`\` used in LIKE patterns) and cap the length,
 * leaving a plain substring safe to embed in an `ilike.%…%` expression.
 */
export function sanitizeSearchTerm(input: string): string {
  return input.replace(/[(),.*:\\%]/g, ' ').trim().slice(0, 100)
}

/** Money for screens, in the PROPERTY's currency (session.currency / usePropertyLocale()). */
export function formatCurrency(amount: number, currency: string, lang: string = 'fr'): string {
  return formatMoney(amount, currency, lang)
}

// All display formatting is pinned to the PROPERTY's zone: otherwise the server
// (UTC on Vercel) and the browser render different text and hydration fails.
export function formatDate(date: string | Date, tz: string, locale: string = 'fr-FR'): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return d.toLocaleDateString(locale, {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: tz,
  })
}

export function formatDateShort(date: string | Date, tz: string, locale: string = 'fr-FR'): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return d.toLocaleDateString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: tz,
  })
}

export function formatTime(date: string | Date, tz: string, locale: string = 'fr-FR'): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: tz })
}

// Calendar-date helpers live in lib/dates (zone-aware, offset-change safe);
// these keep the historical names used across the app.
export function daysBetween(from: string, to: string): number {
  return diffDaysISO(from.slice(0, 10), to.slice(0, 10))
}

/** Today in the property's zone ('YYYY-MM-DD'). */
export function todayISO(tz: string): string {
  return zonedTodayISO(tz)
}

export function tomorrowISO(tz: string): string {
  return addDaysISO(zonedTodayISO(tz), 1)
}

/** True when a Postgres error is an exclusion-constraint violation (23P01) —
 *  in this schema that means the bookings_no_bed_overlap constraint rejected
 *  a booking because the bed is already taken on overlapping dates. */
export function isBedConflictError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23P01'
}

/** True when the room-type capacity guard (migration 036, SQLSTATE SR409)
 *  refused a booking: every bed or room of that type is already sold for one
 *  of the nights, possibly to an OTA booking that has no bed assigned yet. */
export function isRoomTypeFullError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'SR409'
}
