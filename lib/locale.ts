// ─────────────────────────────────────────────────────────────────────────────
// Property locale: country, currency, time zone, language. Every property
// stores its own (properties.country / currency / timezone / default_language,
// migration 040), chosen at onboarding and editable in Settings. Nothing in
// the app may assume Morocco/MAD/Casablanca: read these from the session
// (server) or usePropertyLocale() (client).
// ─────────────────────────────────────────────────────────────────────────────

import { DEFAULT_TZ, isValidTimeZone } from './dates'
import type { Lang } from './i18n'

export const DEFAULT_CURRENCY = 'MAD'
export const DEFAULT_COUNTRY = 'MA'

export type PropertyLocale = {
  /** ISO 3166-1 alpha-2, e.g. 'MA', 'ES', 'PE'. */
  country: string
  /** ISO 4217, e.g. 'MAD', 'EUR', 'PEN'. */
  currency: string
  /** IANA zone, e.g. 'Africa/Casablanca'. */
  timezone: string
}

export const DEFAULT_LOCALE: PropertyLocale = {
  country: DEFAULT_COUNTRY,
  currency: DEFAULT_CURRENCY,
  timezone: DEFAULT_TZ,
}

// Country → [currency, main time zone, suggested UI language].
// Countries with several zones list the most populous; the owner can change it.
const COUNTRY_DEFAULTS: Record<string, [string, string, string]> = {
  // North Africa & Middle East
  MA: ['MAD', 'Africa/Casablanca', 'fr'],
  DZ: ['DZD', 'Africa/Algiers', 'fr'],
  TN: ['TND', 'Africa/Tunis', 'fr'],
  EG: ['EGP', 'Africa/Cairo', 'en'],
  MR: ['MRU', 'Africa/Nouakchott', 'fr'],
  JO: ['JOD', 'Asia/Amman', 'en'],
  LB: ['LBP', 'Asia/Beirut', 'fr'],
  AE: ['AED', 'Asia/Dubai', 'en'],
  SA: ['SAR', 'Asia/Riyadh', 'en'],
  OM: ['OMR', 'Asia/Muscat', 'en'],
  QA: ['QAR', 'Asia/Qatar', 'en'],
  IL: ['ILS', 'Asia/Jerusalem', 'en'],
  TR: ['TRY', 'Europe/Istanbul', 'en'],
  // Sub-Saharan Africa
  SN: ['XOF', 'Africa/Dakar', 'fr'],
  CI: ['XOF', 'Africa/Abidjan', 'fr'],
  ML: ['XOF', 'Africa/Bamako', 'fr'],
  BJ: ['XOF', 'Africa/Porto-Novo', 'fr'],
  BF: ['XOF', 'Africa/Ouagadougou', 'fr'],
  TG: ['XOF', 'Africa/Lome', 'fr'],
  CM: ['XAF', 'Africa/Douala', 'fr'],
  GA: ['XAF', 'Africa/Libreville', 'fr'],
  CD: ['CDF', 'Africa/Kinshasa', 'fr'],
  MG: ['MGA', 'Indian/Antananarivo', 'fr'],
  MU: ['MUR', 'Indian/Mauritius', 'en'],
  GH: ['GHS', 'Africa/Accra', 'en'],
  NG: ['NGN', 'Africa/Lagos', 'en'],
  KE: ['KES', 'Africa/Nairobi', 'en'],
  TZ: ['TZS', 'Africa/Dar_es_Salaam', 'en'],
  UG: ['UGX', 'Africa/Kampala', 'en'],
  RW: ['RWF', 'Africa/Kigali', 'en'],
  ET: ['ETB', 'Africa/Addis_Ababa', 'en'],
  ZA: ['ZAR', 'Africa/Johannesburg', 'en'],
  NA: ['NAD', 'Africa/Windhoek', 'en'],
  BW: ['BWP', 'Africa/Gaborone', 'en'],
  // Europe
  FR: ['EUR', 'Europe/Paris', 'fr'],
  BE: ['EUR', 'Europe/Brussels', 'fr'],
  LU: ['EUR', 'Europe/Luxembourg', 'fr'],
  CH: ['CHF', 'Europe/Zurich', 'fr'],
  MC: ['EUR', 'Europe/Monaco', 'fr'],
  ES: ['EUR', 'Europe/Madrid', 'es'],
  PT: ['EUR', 'Europe/Lisbon', 'en'],
  IT: ['EUR', 'Europe/Rome', 'en'],
  DE: ['EUR', 'Europe/Berlin', 'en'],
  AT: ['EUR', 'Europe/Vienna', 'en'],
  NL: ['EUR', 'Europe/Amsterdam', 'en'],
  IE: ['EUR', 'Europe/Dublin', 'en'],
  GR: ['EUR', 'Europe/Athens', 'en'],
  MT: ['EUR', 'Europe/Malta', 'en'],
  CY: ['EUR', 'Asia/Nicosia', 'en'],
  FI: ['EUR', 'Europe/Helsinki', 'en'],
  EE: ['EUR', 'Europe/Tallinn', 'en'],
  LV: ['EUR', 'Europe/Riga', 'en'],
  LT: ['EUR', 'Europe/Vilnius', 'en'],
  SK: ['EUR', 'Europe/Bratislava', 'en'],
  SI: ['EUR', 'Europe/Ljubljana', 'en'],
  HR: ['EUR', 'Europe/Zagreb', 'en'],
  GB: ['GBP', 'Europe/London', 'en'],
  DK: ['DKK', 'Europe/Copenhagen', 'en'],
  SE: ['SEK', 'Europe/Stockholm', 'en'],
  NO: ['NOK', 'Europe/Oslo', 'en'],
  IS: ['ISK', 'Atlantic/Reykjavik', 'en'],
  PL: ['PLN', 'Europe/Warsaw', 'en'],
  CZ: ['CZK', 'Europe/Prague', 'en'],
  HU: ['HUF', 'Europe/Budapest', 'en'],
  RO: ['RON', 'Europe/Bucharest', 'en'],
  BG: ['BGN', 'Europe/Sofia', 'en'],
  RS: ['RSD', 'Europe/Belgrade', 'en'],
  BA: ['BAM', 'Europe/Sarajevo', 'en'],
  ME: ['EUR', 'Europe/Podgorica', 'en'],
  AL: ['ALL', 'Europe/Tirane', 'en'],
  MK: ['MKD', 'Europe/Skopje', 'en'],
  UA: ['UAH', 'Europe/Kyiv', 'en'],
  GE: ['GEL', 'Asia/Tbilisi', 'en'],
  AM: ['AMD', 'Asia/Yerevan', 'en'],
  // Americas
  US: ['USD', 'America/New_York', 'en'],
  CA: ['CAD', 'America/Toronto', 'en'],
  MX: ['MXN', 'America/Mexico_City', 'es'],
  GT: ['GTQ', 'America/Guatemala', 'es'],
  BZ: ['BZD', 'America/Belize', 'en'],
  HN: ['HNL', 'America/Tegucigalpa', 'es'],
  SV: ['USD', 'America/El_Salvador', 'es'],
  NI: ['NIO', 'America/Managua', 'es'],
  CR: ['CRC', 'America/Costa_Rica', 'es'],
  PA: ['USD', 'America/Panama', 'es'],
  CU: ['CUP', 'America/Havana', 'es'],
  DO: ['DOP', 'America/Santo_Domingo', 'es'],
  PR: ['USD', 'America/Puerto_Rico', 'es'],
  JM: ['JMD', 'America/Jamaica', 'en'],
  CO: ['COP', 'America/Bogota', 'es'],
  VE: ['VES', 'America/Caracas', 'es'],
  EC: ['USD', 'America/Guayaquil', 'es'],
  PE: ['PEN', 'America/Lima', 'es'],
  BO: ['BOB', 'America/La_Paz', 'es'],
  CL: ['CLP', 'America/Santiago', 'es'],
  AR: ['ARS', 'America/Argentina/Buenos_Aires', 'es'],
  UY: ['UYU', 'America/Montevideo', 'es'],
  PY: ['PYG', 'America/Asuncion', 'es'],
  BR: ['BRL', 'America/Sao_Paulo', 'en'],
  // Asia & Pacific
  IN: ['INR', 'Asia/Kolkata', 'en'],
  NP: ['NPR', 'Asia/Kathmandu', 'en'],
  LK: ['LKR', 'Asia/Colombo', 'en'],
  MV: ['MVR', 'Indian/Maldives', 'en'],
  PK: ['PKR', 'Asia/Karachi', 'en'],
  BD: ['BDT', 'Asia/Dhaka', 'en'],
  TH: ['THB', 'Asia/Bangkok', 'en'],
  VN: ['VND', 'Asia/Ho_Chi_Minh', 'en'],
  KH: ['KHR', 'Asia/Phnom_Penh', 'en'],
  LA: ['LAK', 'Asia/Vientiane', 'en'],
  MM: ['MMK', 'Asia/Yangon', 'en'],
  MY: ['MYR', 'Asia/Kuala_Lumpur', 'en'],
  SG: ['SGD', 'Asia/Singapore', 'en'],
  ID: ['IDR', 'Asia/Jakarta', 'en'],
  PH: ['PHP', 'Asia/Manila', 'en'],
  CN: ['CNY', 'Asia/Shanghai', 'en'],
  HK: ['HKD', 'Asia/Hong_Kong', 'en'],
  TW: ['TWD', 'Asia/Taipei', 'en'],
  JP: ['JPY', 'Asia/Tokyo', 'en'],
  KR: ['KRW', 'Asia/Seoul', 'en'],
  MN: ['MNT', 'Asia/Ulaanbaatar', 'en'],
  KZ: ['KZT', 'Asia/Almaty', 'en'],
  UZ: ['UZS', 'Asia/Tashkent', 'en'],
  AU: ['AUD', 'Australia/Sydney', 'en'],
  NZ: ['NZD', 'Pacific/Auckland', 'en'],
  FJ: ['FJD', 'Pacific/Fiji', 'en'],
  PF: ['XPF', 'Pacific/Tahiti', 'fr'],
  NC: ['XPF', 'Pacific/Noumea', 'fr'],
}

export function countryDefaults(country: string): { currency: string; timezone: string; lang: string } {
  const d = COUNTRY_DEFAULTS[country.toUpperCase()]
  return d ? { currency: d[0], timezone: d[1], lang: d[2] } : { currency: 'USD', timezone: 'UTC', lang: 'en' }
}

/** Country codes we have defaults for (the picker can still show them all by name). */
export const KNOWN_COUNTRIES: string[] = Object.keys(COUNTRY_DEFAULTS)

/** BCP-47 locale for Intl formatting in the given UI language. */
export function intlLocale(lang: Lang | string): string {
  switch (lang) {
    case 'en': return 'en-GB'
    case 'es': return 'es-ES'
    case 'ar': return 'ar-MA'
    default: return 'fr-FR'
  }
}

/** Localised country name ('PE' → 'Pérou' / 'Peru' / 'Perú'). */
export function countryName(code: string, lang: Lang | string): string {
  try {
    return new Intl.DisplayNames([intlLocale(lang)], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Localised currency name ('EUR' → 'euro'). */
export function currencyName(code: string, lang: Lang | string): string {
  try {
    return new Intl.DisplayNames([intlLocale(lang)], { type: 'currency' }).of(code) ?? code
  } catch {
    return code
  }
}

export function isValidCurrency(code: string | null | undefined): code is string {
  if (!code || !/^[A-Z]{3}$/.test(code)) return false
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: code })
    return true
  } catch {
    return false
  }
}

/** Every ISO 4217 code the runtime knows (for the currency picker). */
export function allCurrencies(): string[] {
  const fromIntl = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : []
  const set = new Set<string>([...fromIntl, ...Object.values(COUNTRY_DEFAULTS).map((d) => d[0])])
  return [...set].sort()
}

/** Every IANA zone the runtime knows (for the time-zone picker). */
export function allTimeZones(): string[] {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  return zones.length ? zones : [DEFAULT_TZ, 'UTC']
}

/** Normalise values read from the DB; anything missing/invalid falls back to the defaults. */
export function normalizeLocale(raw: { country?: string | null; currency?: string | null; timezone?: string | null } | null | undefined): PropertyLocale {
  return {
    country: raw?.country && /^[A-Za-z]{2}$/.test(raw.country) ? raw.country.toUpperCase() : DEFAULT_COUNTRY,
    currency: isValidCurrency(raw?.currency) ? raw!.currency! : DEFAULT_CURRENCY,
    timezone: isValidTimeZone(raw?.timezone) ? raw!.timezone! : DEFAULT_TZ,
  }
}

/**
 * Best guess for a new owner, from the browser: its time zone and language
 * region. Onboarding preselects this; the owner confirms or changes it.
 */
export function guessLocaleFromBrowser(): PropertyLocale & { lang: string } {
  let timezone = DEFAULT_TZ
  let country = ''
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (isValidTimeZone(tz)) timezone = tz
  } catch { /* keep default */ }
  if (typeof navigator !== 'undefined') {
    for (const l of navigator.languages ?? [navigator.language]) {
      const region = l.split('-')[1]
      if (region && /^[A-Za-z]{2}$/.test(region)) { country = region.toUpperCase(); break }
    }
  }
  // A zone that maps to exactly one known country beats the language region
  // (a French speaker in Lima has fr-FR but America/Lima).
  const byZone = Object.entries(COUNTRY_DEFAULTS).filter(([, d]) => d[1] === timezone).map(([c]) => c)
  if (byZone.length === 1) country = byZone[0]
  if (!country) country = DEFAULT_COUNTRY
  const d = countryDefaults(country)
  return { country, currency: d.currency, timezone, lang: d.lang }
}

// ── Money ────────────────────────────────────────────────────────────────────

const moneyFormatters = new Map<string, Intl.NumberFormat>()

function moneyFormatter(currency: string, lang: string): Intl.NumberFormat {
  const key = `${currency}|${lang}`
  let f = moneyFormatters.get(key)
  if (!f) {
    // MAD keeps its historical fr-MA rendering ("1 200 MAD").
    const locale = currency === 'MAD' && lang === 'fr' ? 'fr-MA' : intlLocale(lang)
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: Math.min(digits, 2),
    })
    moneyFormatters.set(key, f)
  }
  return f
}

/** Amount with currency for screens: "1 200 MAD", "€45.50", "S/ 80". */
export function formatMoney(amount: number, currency: string, lang: Lang | string = 'fr'): string {
  const n = Number.isFinite(amount) ? amount : 0
  // Whole amounts stay short ("1 200 MAD"); others show every decimal ("45,50 €", not "45,5 €").
  const f = moneyFormatter(currency, lang)
  if (Number.isInteger(Math.round(n * 100) / 100)) return f.format(n)
  const o = f.resolvedOptions()
  return new Intl.NumberFormat(o.locale, { style: 'currency', currency, minimumFractionDigits: o.maximumFractionDigits, maximumFractionDigits: o.maximumFractionDigits }).format(n)
}

/**
 * Amount for PDFs (jsPDF's built-in fonts): digits + ISO code, no symbol
 * (₹ ₫ ₩ … don't render) and no narrow/non-breaking spaces (they print as
 * garbage). "1 200,00 MAD", "45.50 EUR".
 */
export function formatMoneyPdf(amount: number, currency: string, lang: Lang | string = 'fr'): string {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  const n = new Intl.NumberFormat(intlLocale(lang), {
    minimumFractionDigits: Math.min(digits, 2),
    maximumFractionDigits: Math.min(digits, 2),
  }).format(Number.isFinite(amount) ? amount : 0)
  return `${n.replace(/[  ]/g, ' ')} ${currency}`
}

/** The currency's symbol alone ("€", "MAD", "S/"), e.g. for input adornments. */
export function currencySymbol(currency: string, lang: Lang | string = 'fr'): string {
  try {
    const part = new Intl.NumberFormat(intlLocale(lang), { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0)
      .find((p) => p.type === 'currency')
    return part?.value ?? currency
  } catch {
    return currency
  }
}
