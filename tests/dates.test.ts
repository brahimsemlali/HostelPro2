import { describe, it, expect } from 'vitest'
import {
  addDaysISO, businessDateISO, dateOfInstant, dateSeries, dayRangeUTC, dayStartUTC, diffDaysISO,
  formatISODate, hourInZone, isValidTimeZone, minutesUntilWallTime, rangeUTC, safeTimeZone, todayISO, DEFAULT_TZ,
} from '@/lib/dates'

// These helpers must give the same answers whatever the process TZ is (Vercel
// runs in UTC, browsers anywhere). Run the suite under several:
//   npx vitest run   and   TZ=Asia/Tokyo npx vitest run tests/dates.test.ts

const CASA = 'Africa/Casablanca'
const BANGKOK = 'Asia/Bangkok'
const LIMA = 'America/Lima'
const AUCKLAND = 'Pacific/Auckland'
const MADRID = 'Europe/Madrid'

const HOUR = 3_600_000
const dayLengthHours = (iso: string, tz: string) => {
  const { start, end } = dayRangeUTC(iso, tz)
  return (new Date(end).getTime() - new Date(start).getTime()) / HOUR
}

describe('addDaysISO — calendar arithmetic', () => {
  it('steps over the post-Ramadan offset change (the old calendar freeze)', () => {
    expect(addDaysISO('2026-03-21', 1)).toBe('2026-03-22')
    expect(addDaysISO('2026-03-22', 1)).toBe('2026-03-23')
    expect(addDaysISO('2027-03-14', 1)).toBe('2027-03-15')
  })

  it('handles month/year boundaries and negatives', () => {
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysISO('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDaysISO('2028-02-28', 1)).toBe('2028-02-29')
  })

  it('a 60-day series through March is strictly increasing with no repeats', () => {
    const s = dateSeries('2026-02-01', 60)
    expect(new Set(s).size).toBe(60)
    expect(s[59]).toBe('2026-04-01')
  })

  it('diffDaysISO counts nights', () => {
    expect(diffDaysISO('2026-03-20', '2026-03-24')).toBe(4)
    expect(diffDaysISO('2026-03-24', '2026-03-20')).toBe(-4)
  })
})

describe('todayISO / dayRangeUTC — Morocco days as UTC instants', () => {
  it('00:30 Morocco (UTC+1) is still the previous day in UTC', () => {
    // 2026-07-08 23:30 UTC = 2026-07-09 00:30 in Casablanca (UTC+1 in summer)
    expect(todayISO(CASA, new Date('2026-07-08T23:30:00Z'))).toBe('2026-07-09')
  })

  it('a summer day starts at 23:00 UTC the evening before', () => {
    expect(dayRangeUTC('2026-07-09', CASA)).toEqual({
      start: '2026-07-08T23:00:00.000Z',
      end: '2026-07-09T23:00:00.000Z',
    })
  })

  it('a Ramadan day (UTC+0) starts at midnight UTC', () => {
    expect(dayStartUTC('2026-03-01', CASA).toISOString()).toBe('2026-03-01T00:00:00.000Z')
  })

  it('the transition day has the right length and no gap', () => {
    const { start, end } = dayRangeUTC('2026-03-22', CASA)
    const next = dayRangeUTC('2026-03-23', CASA)
    expect(end).toBe(next.start)
    expect(new Date(end).getTime()).toBeGreaterThan(new Date(start).getTime())
  })
})

describe('businessDateISO — night audit day', () => {
  it('an audit at 01:30 Morocco closes the previous day', () => {
    // 2026-07-22 00:30 UTC = 01:30 in Casablanca
    expect(businessDateISO(CASA, new Date('2026-07-22T00:30:00Z'))).toBe('2026-07-21')
  })

  it('an audit at 22:00 Morocco closes the same day', () => {
    expect(businessDateISO(CASA, new Date('2026-07-21T21:00:00Z'))).toBe('2026-07-21')
  })

  it('an audit at 01:30 in Lima (UTC-5) closes the previous Lima day', () => {
    // 2026-07-22 06:30 UTC = 01:30 in Lima
    expect(businessDateISO(LIMA, new Date('2026-07-22T06:30:00Z'))).toBe('2026-07-21')
    // 2026-07-22 03:00 UTC = 22:00 on the 21st in Lima
    expect(businessDateISO(LIMA, new Date('2026-07-22T03:00:00Z'))).toBe('2026-07-21')
  })

  it('respects a custom cutoff hour', () => {
    // 04:00 in Bangkok (UTC+7) = 21:00 UTC the day before
    const fourAm = new Date('2026-07-21T21:00:00Z')
    expect(businessDateISO(BANGKOK, fourAm)).toBe('2026-07-21')
    expect(businessDateISO(BANGKOK, fourAm, 3)).toBe('2026-07-22')
  })
})

describe('minutesUntilWallTime', () => {
  it('measures against Morocco wall-clock time, not the runtime timezone', () => {
    const tenAmMorocco = dayStartUTC('2026-11-27', CASA).getTime() + 10 * HOUR
    expect(minutesUntilWallTime('11:00', tenAmMorocco, CASA)).toBe(60)
    expect(minutesUntilWallTime('09:30', tenAmMorocco, CASA)).toBe(-30)
    expect(minutesUntilWallTime('11:00', tenAmMorocco + 68 * 60_000, CASA)).toBe(-8)
  })

  it('uses the property zone: 10:00 in Bangkok is 03:00 UTC', () => {
    const now = new Date('2026-11-27T03:00:00Z').getTime()
    expect(minutesUntilWallTime('11:00', now, BANGKOK)).toBe(60)
    // Tokyo is UTC+9 all year: 03:00 UTC = 12:00, so 11:00 passed an hour ago.
    // (Not Casablanca: its late-2026 offset depends on the runtime's tzdata.)
    expect(minutesUntilWallTime('11:00', now, 'Asia/Tokyo')).toBe(-60)
  })
})

describe('display formatters are pinned to the property zone', () => {
  it('formatTime / formatDateShort ignore the runtime timezone (Casablanca)', async () => {
    const { formatTime, formatDateShort } = await import('@/lib/utils')
    const tenFifteen = new Date(dayStartUTC('2026-11-27', CASA).getTime() + (10 * 60 + 15) * 60_000)
    expect(formatTime(tenFifteen, CASA)).toBe('10:15')
    expect(formatDateShort('2026-11-27', CASA)).toBe('27/11/2026')
    const lateEvening = new Date(dayStartUTC('2026-11-27', CASA).getTime() + (23 * 60 + 30) * 60_000)
    expect(formatDateShort(lateEvening, CASA)).toBe('27/11/2026')
  })

  it('the same instant prints differently in Bangkok and Lima', async () => {
    const { formatTime, formatDateShort } = await import('@/lib/utils')
    const instant = new Date('2026-11-27T20:15:00Z')
    expect(formatTime(instant, BANGKOK, 'en-GB')).toBe('03:15')
    expect(formatDateShort(instant, BANGKOK, 'en-GB')).toBe('28/11/2026')
    expect(formatTime(instant, LIMA, 'en-GB')).toBe('15:15')
    expect(formatDateShort(instant, LIMA, 'en-GB')).toBe('27/11/2026')
  })

  it('formatISODate never shifts a calendar date, whatever the locale', () => {
    expect(formatISODate('2026-11-27', { day: '2-digit', month: '2-digit', year: 'numeric' }, 'fr-FR')).toBe('27/11/2026')
    expect(formatISODate('2026-11-27', { day: 'numeric', month: 'long' }, 'en-GB')).toBe('27 November')
    expect(formatISODate('2026-01-01', { day: 'numeric', month: 'long', year: 'numeric' }, 'es-ES')).toBe('1 de enero de 2026')
  })
})

describe('Asia/Bangkok (UTC+7, no DST)', () => {
  it('00:30 local is still the previous day in UTC', () => {
    expect(todayISO(BANGKOK, new Date('2026-07-08T17:30:00Z'))).toBe('2026-07-09')
    expect(todayISO(BANGKOK, new Date('2026-07-08T16:59:00Z'))).toBe('2026-07-08')
  })

  it('a day starts at 17:00 UTC the evening before and lasts 24h', () => {
    expect(dayRangeUTC('2026-07-09', BANGKOK)).toEqual({
      start: '2026-07-08T17:00:00.000Z',
      end: '2026-07-09T17:00:00.000Z',
    })
    expect(dayLengthHours('2026-03-29', BANGKOK)).toBe(24)
  })

  it('hourInZone and dateOfInstant', () => {
    expect(hourInZone(BANGKOK, new Date('2026-07-08T17:30:00Z'))).toBe(0)
    expect(dateOfInstant('2026-07-08T17:30:00Z', BANGKOK)).toBe('2026-07-09')
  })
})

describe('America/Lima (UTC-5, no DST)', () => {
  it('23:30 local is already the next day in UTC', () => {
    expect(todayISO(LIMA, new Date('2026-07-09T04:30:00Z'))).toBe('2026-07-08')
    expect(todayISO(LIMA, new Date('2026-07-09T05:00:00Z'))).toBe('2026-07-09')
  })

  it('a day starts at 05:00 UTC', () => {
    expect(dayRangeUTC('2026-07-09', LIMA)).toEqual({
      start: '2026-07-09T05:00:00.000Z',
      end: '2026-07-10T05:00:00.000Z',
    })
  })

  it('a payment at 22:00 Lima belongs to that Lima day, not the UTC one', () => {
    const payment = '2026-07-10T03:00:00Z' // 22:00 on the 9th in Lima
    const { start, end } = dayRangeUTC('2026-07-09', LIMA)
    expect(new Date(payment) >= new Date(start)).toBe(true)
    expect(new Date(payment) < new Date(end)).toBe(true)
    expect(dateOfInstant(payment, LIMA)).toBe('2026-07-09')
  })
})

describe('Pacific/Auckland (DST, across the date line)', () => {
  it('when it is noon UTC, Auckland is already tomorrow', () => {
    // 2026-12-04 12:00 UTC = 2026-12-05 01:00 NZDT (UTC+13)
    expect(todayISO(AUCKLAND, new Date('2026-12-04T12:00:00Z'))).toBe('2026-12-05')
    expect(hourInZone(AUCKLAND, new Date('2026-12-04T12:00:00Z'))).toBe(1)
  })

  it('a summer (NZDT) day starts at 11:00 UTC the day before; a winter (NZST) day at 12:00', () => {
    expect(dayStartUTC('2026-12-05', AUCKLAND).toISOString()).toBe('2026-12-04T11:00:00.000Z')
    expect(dayStartUTC('2026-07-09', AUCKLAND).toISOString()).toBe('2026-07-08T12:00:00.000Z')
  })

  it('DST start (last Sunday of September) is a 23h day, DST end (first Sunday of April) a 25h day', () => {
    expect(dayLengthHours('2026-09-27', AUCKLAND)).toBe(23)
    expect(dayLengthHours('2026-04-05', AUCKLAND)).toBe(25)
    expect(dayLengthHours('2026-09-26', AUCKLAND)).toBe(24)
  })

  it('a night audit at 01:30 NZDT closes the previous Auckland day', () => {
    // 2026-12-04 12:30 UTC = 2026-12-05 01:30 in Auckland
    expect(businessDateISO(AUCKLAND, new Date('2026-12-04T12:30:00Z'))).toBe('2026-12-04')
  })
})

describe('Europe/Madrid (DST)', () => {
  it('spring forward (2026-03-29) is a 23h day, fall back (2026-10-25) a 25h day', () => {
    expect(dayRangeUTC('2026-03-29', MADRID)).toEqual({
      start: '2026-03-28T23:00:00.000Z',
      end: '2026-03-29T22:00:00.000Z',
    })
    expect(dayLengthHours('2026-03-29', MADRID)).toBe(23)
    expect(dayRangeUTC('2026-10-25', MADRID)).toEqual({
      start: '2026-10-24T22:00:00.000Z',
      end: '2026-10-25T23:00:00.000Z',
    })
    expect(dayLengthHours('2026-10-25', MADRID)).toBe(25)
  })

  it('consecutive days are contiguous through both changes (no gap, no overlap)', () => {
    for (const start of ['2026-03-20', '2026-10-18']) {
      const days = dateSeries(start, 14)
      for (let i = 0; i < days.length - 1; i++) {
        expect(dayRangeUTC(days[i], MADRID).end).toBe(dayRangeUTC(days[i + 1], MADRID).start)
      }
    }
  })

  it('rangeUTC spans whole property days', () => {
    expect(rangeUTC('2026-03-28', '2026-03-29', MADRID)).toEqual({
      start: '2026-03-27T23:00:00.000Z',
      end: '2026-03-29T22:00:00.000Z',
    })
  })

  it('02:30 on the fall-back night is still the 25th', () => {
    // 00:30 UTC on the 25th = 02:30 CEST; 01:30 UTC = 02:30 CET (the repeated hour)
    expect(todayISO(MADRID, new Date('2026-10-25T00:30:00Z'))).toBe('2026-10-25')
    expect(todayISO(MADRID, new Date('2026-10-25T01:30:00Z'))).toBe('2026-10-25')
    expect(hourInZone(MADRID, new Date('2026-10-25T01:30:00Z'))).toBe(2)
  })
})

describe('time-zone validation', () => {
  it('isValidTimeZone / safeTimeZone', () => {
    expect(isValidTimeZone('America/Lima')).toBe(true)
    expect(isValidTimeZone('Mars/Olympus')).toBe(false)
    expect(isValidTimeZone(null)).toBe(false)
    expect(safeTimeZone('Mars/Olympus')).toBe(DEFAULT_TZ)
    expect(safeTimeZone('Pacific/Auckland')).toBe('Pacific/Auckland')
  })
})
