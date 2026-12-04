'use client'

import { useMemo } from 'react'
import { useSession } from '@/app/context/SessionContext'
import { useLang } from '@/app/context/LanguageContext'
import { DEFAULT_LOCALE, formatMoney, formatMoneyPdf, intlLocale, currencySymbol } from '@/lib/locale'
import { todayISO, addDaysISO, dayRangeUTC, dateOfInstant, formatISODate } from '@/lib/dates'
import { formatDate, formatDateShort, formatTime } from '@/lib/utils'

/**
 * The active property's currency, time zone and country, plus formatters bound
 * to them and to the user's UI language. Every client component that shows
 * money or works out "today" uses this — never 'MAD', 'fr-FR' or the browser's
 * own zone. The values come from the server session, so server and browser
 * render identical text (no hydration mismatch).
 *
 * Outside the dashboard (no session) it falls back to DEFAULT_LOCALE; public
 * pages that know their property should pass `override`.
 */
export function usePropertyLocale(override?: { currency?: string; timezone?: string; country?: string }) {
  const session = useSession()
  const { lang } = useLang()
  const currency = override?.currency ?? session?.currency ?? DEFAULT_LOCALE.currency
  const timezone = override?.timezone ?? session?.timezone ?? DEFAULT_LOCALE.timezone
  const country = override?.country ?? session?.country ?? DEFAULT_LOCALE.country

  return useMemo(() => {
    const locale = intlLocale(lang)
    return {
      currency,
      timezone,
      country,
      lang,
      /** BCP-47 locale for Intl / toLocale*String calls ('fr-FR', 'en-GB', …). */
      locale,
      /** "1 200 MAD", "€45.50" */
      money: (amount: number) => formatMoney(amount, currency, lang),
      /** For jsPDF: "1 200,00 MAD", "45.50 EUR" */
      moneyPdf: (amount: number) => formatMoneyPdf(amount, currency, lang),
      currencySymbol: currencySymbol(currency, lang),
      /** Today in the property's zone, 'YYYY-MM-DD'. */
      today: () => todayISO(timezone),
      tomorrow: () => addDaysISO(todayISO(timezone), 1),
      dayRange: (iso: string) => dayRangeUTC(iso, timezone),
      dateOf: (instant: string | Date) => dateOfInstant(instant, timezone),
      /** Instant → "27 novembre 2026" in the property's zone. */
      formatDate: (d: string | Date) => formatDate(d, timezone, locale),
      formatDateShort: (d: string | Date) => formatDateShort(d, timezone, locale),
      formatTime: (d: string | Date) => formatTime(d, timezone, locale),
      /** 'YYYY-MM-DD' calendar date → localised text, never shifted a day. */
      formatISO: (iso: string, options: Intl.DateTimeFormatOptions) => formatISODate(iso, options, locale),
    }
  }, [currency, timezone, country, lang])
}

export type PropertyLocaleApi = ReturnType<typeof usePropertyLocale>
