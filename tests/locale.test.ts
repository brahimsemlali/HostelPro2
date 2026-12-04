import { describe, it, expect } from 'vitest'
import {
  countryDefaults, currencySymbol, DEFAULT_LOCALE, formatMoney, formatMoneyPdf, intlLocale, isValidCurrency, normalizeLocale,
} from '@/lib/locale'

// Strip every kind of space Intl may emit (U+0020, U+00A0, U+202F).
const squash = (s: string) => s.replace(/[\s  ]/g, '')

describe('formatMoney — screens', () => {
  it('MAD in French keeps the "MAD" code (historical fr-MA rendering)', () => {
    const s = formatMoney(1200, 'MAD', 'fr')
    expect(s).toContain('MAD')
    expect(squash(s).replace(/[.,]/g, '')).toBe('1200MAD')
  })

  it('EUR uses the euro sign', () => {
    expect(formatMoney(45, 'EUR', 'en')).toBe('€45')
    expect(formatMoney(45, 'EUR', 'fr')).toContain('€')
    expect(squash(formatMoney(1234, 'EUR', 'es'))).toContain('1234')
  })

  it('JPY has no decimals', () => {
    const s = formatMoney(1234.5, 'JPY', 'en')
    expect(s).toContain('1,235')
    expect(s).not.toMatch(/\.\d/)
  })

  it('shows every decimal of a non-whole amount, and none for whole ones', () => {
    expect(formatMoney(45.5, 'EUR', 'en')).toBe('€45.50')
    expect(formatMoney(1250.5, 'MAD', 'fr')).toMatch(/250,50\sMAD$/)
    expect(formatMoney(1200, 'MAD', 'fr')).toMatch(/200\sMAD$/)
  })

  it('never prints NaN', () => {
    expect(formatMoney(Number.NaN, 'EUR', 'en')).toBe('€0')
  })
})

describe('formatMoneyPdf — jsPDF-safe', () => {
  const cases: [number, string, string][] = [
    [1250.5, 'MAD', 'fr'], [1250.5, 'EUR', 'fr'], [45.5, 'EUR', 'en'], [1234567, 'INR', 'en'],
    [98765, 'VND', 'en'], [12000, 'KRW', 'es'], [80, 'PEN', 'es'], [1234.5, 'JPY', 'fr'],
  ]

  it.each(cases)('%s %s (%s) has no NBSP / narrow NBSP and ends with the ISO code', (amount, currency, lang) => {
    const s = formatMoneyPdf(amount, currency, lang)
    expect(s).not.toContain(' ')
    expect(s).not.toContain(' ')
    expect(s.endsWith(` ${currency}`)).toBe(true)
    // Only printable ASCII: no currency symbols (₹ ₫ ₩ €) that Helvetica cannot draw.
    expect(/^[\x20-\x7E]+$/.test(s)).toBe(true)
  })

  it('keeps the Moroccan format and two decimals', () => {
    expect(formatMoneyPdf(1250.5, 'MAD', 'fr')).toBe('1 250,50 MAD')
    expect(formatMoneyPdf(45.5, 'EUR', 'en')).toBe('45.50 EUR')
  })

  it('zero-decimal currencies print no decimals', () => {
    expect(formatMoneyPdf(1234.5, 'JPY', 'en')).toBe('1,235 JPY')
  })
})

describe('countryDefaults', () => {
  it('Peru → PEN, America/Lima, Spanish', () => {
    expect(countryDefaults('PE')).toEqual({ currency: 'PEN', timezone: 'America/Lima', lang: 'es' })
    expect(countryDefaults('pe')).toEqual({ currency: 'PEN', timezone: 'America/Lima', lang: 'es' })
  })

  it('Morocco keeps MAD / Casablanca / French', () => {
    expect(countryDefaults('MA')).toEqual({ currency: 'MAD', timezone: 'Africa/Casablanca', lang: 'fr' })
  })

  it('unknown countries get a neutral default', () => {
    expect(countryDefaults('ZZ')).toEqual({ currency: 'USD', timezone: 'UTC', lang: 'en' })
  })
})

describe('normalizeLocale', () => {
  it('falls back to Morocco defaults for missing rows (before migration 040)', () => {
    expect(normalizeLocale(null)).toEqual(DEFAULT_LOCALE)
    expect(normalizeLocale(undefined)).toEqual(DEFAULT_LOCALE)
    expect(normalizeLocale({})).toEqual({ country: 'MA', currency: 'MAD', timezone: 'Africa/Casablanca' })
  })

  it('replaces each invalid field on its own', () => {
    expect(normalizeLocale({ country: 'pe', currency: 'pen', timezone: 'America/Lima' }))
      .toEqual({ country: 'PE', currency: 'MAD', timezone: 'America/Lima' })
    expect(normalizeLocale({ country: 'Peru', currency: 'PEN', timezone: 'Mars/Olympus' }))
      .toEqual({ country: 'MA', currency: 'PEN', timezone: 'Africa/Casablanca' })
  })

  it('keeps valid values', () => {
    expect(normalizeLocale({ country: 'NZ', currency: 'NZD', timezone: 'Pacific/Auckland' }))
      .toEqual({ country: 'NZ', currency: 'NZD', timezone: 'Pacific/Auckland' })
  })
})

describe('isValidCurrency / intlLocale / currencySymbol', () => {
  it('isValidCurrency accepts ISO 4217 codes only', () => {
    expect(isValidCurrency('EUR')).toBe(true)
    expect(isValidCurrency('MAD')).toBe(true)
    expect(isValidCurrency('eur')).toBe(false)
    expect(isValidCurrency('EURO')).toBe(false)
    expect(isValidCurrency('')).toBe(false)
    expect(isValidCurrency(null)).toBe(false)
    expect(isValidCurrency(undefined)).toBe(false)
  })

  it('intlLocale maps UI languages', () => {
    expect(intlLocale('fr')).toBe('fr-FR')
    expect(intlLocale('en')).toBe('en-GB')
    expect(intlLocale('es')).toBe('es-ES')
  })

  it('currencySymbol', () => {
    expect(currencySymbol('EUR', 'en')).toBe('€')
    expect(currencySymbol('MAD', 'fr')).toBe('MAD')
    expect(currencySymbol('NOPE1', 'en')).toBe('NOPE1')
  })
})
