'use client'

import { useState, useCallback, useMemo, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  PieChart, Pie, Cell, Legend,
} from 'recharts'
import { FlaskConical, Download, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { addDaysISO, dateOfInstant, dateSeries, diffDaysISO, formatISODate, rangeUTC, todayISO } from '@/lib/dates'
import { csvNumber, downloadCsv, toCsv } from '@/lib/csv'
import { toast } from 'sonner'
import { netReceived } from '@/lib/money'
import { useT } from '@/app/context/LanguageContext'
import { usePropertyLocale } from '@/app/context/PropertyLocaleContext'

// ─── Types ────────────────────────────────────────────────────────────────────

interface Payment {
  amount: number
  method: string
  payment_date: string
  type: string
}

interface Booking {
  id: string
  source: string
  commission_rate: number
  total_price: number
  net_revenue: number
  nights: number
  check_in_date: string
}

// ─── Date range config ────────────────────────────────────────────────────────

const DATE_RANGE_VALUES = ['7d', '30d', 'month', 'last_month', '90d'] as const
type RangeKey = (typeof DATE_RANGE_VALUES)[number]


function getDateBounds(range: RangeKey, tz: string): { from: string; to: string; days: number } {
  // Property calendar dates (lib/dates) — no local Date arithmetic.
  const today = todayISO(tz)
  const [y, m] = today.split('-').map(Number)
  const firstOfMonth = `${y}-${String(m).padStart(2, '0')}-01`
  let from: string
  let to = today
  switch (range) {
    case '7d':
      from = addDaysISO(today, -6)
      break
    case '30d':
      from = addDaysISO(today, -29)
      break
    case 'month':
      from = firstOfMonth
      break
    case 'last_month':
      to = addDaysISO(firstOfMonth, -1)
      from = `${to.slice(0, 7)}-01`
      break
    case '90d':
      from = addDaysISO(today, -89)
      break
  }
  return { from, to, days: diffDaysISO(from, to) + 1 }
}

// ─── Constants ────────────────────────────────────────────────────────────────

const COLORS = ['#0F6E56', '#5DCAA5', '#f59e0b', '#3b82f6', '#8b5cf6']

// sourceLabels built inside component with t()

// ─── Sample data ──────────────────────────────────────────────────────────────

function buildSampleDailyData(tz: string, locale: string) {
  const seed = [420, 560, 380, 700, 840, 980, 760, 450, 620, 530,
                390, 470, 810, 730, 650, 900, 1050, 880, 590, 460,
                350, 620, 780, 1120, 990, 840, 710, 480, 540, 660]
  return dateSeries(addDaysISO(todayISO(tz), -29), 30).map((iso, i) => ({
    day: formatISODate(iso, { day: '2-digit', month: '2-digit' }, locale),
    revenue: seed[i],
    cash: Math.round(seed[i] * 0.6),
  }))
}

const SAMPLE_PIE_DATA = [
  { name: 'Direct', value: 14400 },
  { name: 'Booking.com', value: 18600 },
  { name: 'Walk-in', value: 6800 },
  { name: 'Hostelworld', value: 7200 },
]
const SAMPLE_METHOD_DATA = [
  { key: 'cash', value: 28500 },
  { key: 'virement', value: 12400 },
  { key: 'cmi', value: 6600 },
]
// Sunday-first, like Date#getUTCDay().
const SAMPLE_DOW_COUNTS = [12, 8, 7, 9, 11, 18, 22]
// 2026-11-29 is a Sunday: the next 7 days give localised weekday names.
const weekdayLabels = (locale: string) =>
  dateSeries('2026-11-29', 7).map((iso) => formatISODate(iso, { weekday: 'short' }, locale))
const SAMPLE_SOURCES = [
  { key: 'direct', count: 24, gross: 14400, net: 14400, commission_rate: 0 },
  { key: 'booking_com', count: 31, gross: 18600, net: 15810, commission_rate: 15 },
  { key: 'hostelworld', count: 12, gross: 7200, net: 6336, commission_rate: 12 },
  { key: 'walkin', count: 14, gross: 6800, net: 6800, commission_rate: 0 },
]

// ─── CSV export ───────────────────────────────────────────────────────────────

function exportPaymentsCSV(
  payments: Payment[], from: string, to: string,
  opts: { t: (key: string) => string; currency: string; tz: string },
) {
  const { t, currency, tz } = opts
  const typeLabels: Record<string, string> = {
    payment: t('payments.payment'), deposit: t('payments.type.deposit'), refund: t('payments.type.refund'),
  }
  const methods = ['cash', 'virement', 'cmi', 'wave', 'other']
  const csv = toCsv([
    [t('common.date'), `${t('payments.amount')} (${currency})`, t('payments.method'), t('common.type')],
    ...payments.map((p) => [
      // Calendar day in the property's zone, not the UTC date of the instant.
      dateOfInstant(p.payment_date, tz),
      csvNumber(p.amount),
      methods.includes(p.method) ? t(`payments.${p.method}`) : p.method,
      typeLabels[p.type] ?? p.type,
    ]),
  ])
  downloadCsv(csv, `paiements_${from}_${to}.csv`)
}

// ─── Main component ───────────────────────────────────────────────────────────

export function ReportsClient({
  totalBeds,
  payments: initialPayments,
  bookings: initialBookings,
  propertyId,
}: {
  totalBeds: number
  payments: Payment[]
  bookings: Booking[]
  propertyId: string
}) {
  const t = useT()
  const loc = usePropertyLocale()
  const tz = loc.timezone
  const money = loc.money
  const oneDecimal = new Intl.NumberFormat(loc.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

  const sourceLabels: Record<string, string> = {
    direct: t('reports.source.direct'),
    booking_com: 'Booking.com',
    hostelworld: 'Hostelworld',
    airbnb: 'Airbnb',
    phone: t('reports.source.phone'),
    walkin: t('reports.source.walkin'),
  }

  const DATE_RANGES = [
    { label: t('reports.range.7d'), value: '7d' as RangeKey },
    { label: t('reports.range.30d'), value: '30d' as RangeKey },
    { label: t('reports.range.month'), value: 'month' as RangeKey },
    { label: t('reports.range.lastMonth'), value: 'last_month' as RangeKey },
    { label: t('reports.range.90d'), value: '90d' as RangeKey },
  ]

  const supabase = createClient()
  const [selectedRange, setSelectedRange] = useState<RangeKey>('30d')
  const [payments, setPayments] = useState<Payment[]>(initialPayments)
  const [bookings, setBookings] = useState<Booking[]>(initialBookings)
  const [loading, setLoading] = useState(false)

  const isEmpty = payments.length === 0 && bookings.length === 0

  // ── Fetch when range changes ──────────────────────────────────────────────

  // Only the latest range request may write state (a slow 90-day response must
  // not land after a newer 7-day one and show under the wrong label).
  const requestSeq = useRef(0)
  const fetchRange = useCallback(
    async (range: RangeKey) => {
      const { from, to } = getDateBounds(range, tz)
      const seq = ++requestSeq.current
      setLoading(true)
      try {
        const [pmRes, bkRes] = await Promise.all([
          supabase
            .from('payments')
            .select('amount, method, payment_date, type')
            .eq('property_id', propertyId)
            .eq('status', 'completed')
            .gte('payment_date', rangeUTC(from, to, tz).start)
            .lt('payment_date', rangeUTC(from, to, tz).end),
          supabase
            .from('bookings')
            .select('id, source, commission_rate, total_price, net_revenue, nights, check_in_date')
            .eq('property_id', propertyId)
            .not('status', 'in', '("cancelled","no_show")')
            .gte('check_in_date', from)
            .lte('check_in_date', to),
        ])
        if (seq !== requestSeq.current) return
        if (pmRes.error || bkRes.error) {
          toast.error(t('common.error'))
          return
        }
        setPayments((pmRes.data ?? []) as Payment[])
        setBookings((bkRes.data ?? []) as Booking[])
      } catch {
        if (seq === requestSeq.current) toast.error(t('common.error'))
      } finally {
        if (seq === requestSeq.current) setLoading(false)
      }
    },
    [propertyId, supabase, t, tz],
  )

  const handleRangeChange = useCallback(
    (range: RangeKey) => {
      setSelectedRange(range)
      fetchRange(range)
    },
    [fetchRange],
  )

  // ── Metrics ───────────────────────────────────────────────────────────────

  const { from, to, days } = getDateBounds(selectedRange, tz)

  // Net of refunds, like the dashboard (lib/money)
  const totalRevenue = netReceived(payments)
  const avgLOS = bookings.length
    ? bookings.reduce((s, b) => s + (b.nights ?? 0), 0) / bookings.length
    : 0
  const occupancyRate =
    totalBeds && bookings.length
      ? Math.min(100, Math.round((bookings.length / (totalBeds * days)) * 100))
      : 0
  const revPAR = totalBeds ? totalRevenue / (totalBeds * days) : 0

  // ── Chart data ────────────────────────────────────────────────────────────

  const dailyData = useMemo(() => {
    if (isEmpty) return buildSampleDailyData(tz, loc.locale)
    const { from: start, days: numDays } = getDateBounds(selectedRange, tz)
    const count = Math.min(numDays, 90)
    return Array.from({ length: count }, (_, i) => {
      const dayStr = addDaysISO(start, i)
      const dayPayments = payments.filter((p) => dateOfInstant(p.payment_date, tz) === dayStr)
      return {
        day: formatISODate(dayStr, { day: '2-digit', month: '2-digit' }, loc.locale),
        revenue: dayPayments.filter((p) => p.type !== 'refund').reduce((s, p) => s + p.amount, 0),
        cash: dayPayments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0),
      }
    })
  }, [isEmpty, payments, selectedRange, tz, loc.locale])

  const sources: Record<string, { count: number; gross: number; net: number; commission_rate: number }> = {}
  bookings.forEach((b) => {
    if (!sources[b.source]) sources[b.source] = { count: 0, gross: 0, net: 0, commission_rate: b.commission_rate }
    sources[b.source].count++
    sources[b.source].gross += b.total_price
    sources[b.source].net += b.net_revenue
  })

  const pieData = isEmpty
    ? SAMPLE_PIE_DATA
    : Object.entries(sources).map(([k, v]) => ({ name: sourceLabels[k] ?? k, value: v.gross }))

  const methodData = isEmpty
    ? SAMPLE_METHOD_DATA.map((d) => ({ name: t(`payments.${d.key}`), value: d.value }))
    : ['cash', 'virement', 'cmi', 'wave', 'other']
        .map((m) => ({
          name: t(`payments.${m}`),
          value: payments.filter((p) => p.method === m).reduce((s, p) => s + p.amount, 0),
        }))
        .filter((d) => d.value > 0)

  const dowLabels = weekdayLabels(loc.locale)
  const dowCounts = [0, 0, 0, 0, 0, 0, 0]
  const dowTotals = [0, 0, 0, 0, 0, 0, 0]
  bookings.forEach((b) => {
    // Weekday of the calendar date itself (no host-timezone shift).
    const dow = new Date(`${b.check_in_date.slice(0, 10)}T12:00:00Z`).getUTCDay()
    dowCounts[dow]++
    dowTotals[dow] += b.total_price
  })
  const dowData = dowLabels.map((name, i) => ({
    name,
    count: isEmpty ? SAMPLE_DOW_COUNTS[i] : dowCounts[i],
    revenue: isEmpty ? 0 : dowTotals[i],
  }))

  const displayedSources = isEmpty
    ? SAMPLE_SOURCES
    : Object.entries(sources).map(([k, v]) => ({ key: k, ...v }))

  const kpis = isEmpty
    ? [
        { label: t('reports.kpi.occupancy'), value: '72%' },
        { label: t('reports.kpi.revpar'), value: money(95) },
        { label: t('reports.kpi.avgLos'), value: `${oneDecimal.format(2.8)} ${t('common.nights')}` },
        { label: t('reports.kpi.totalRevenue'), value: money(47000) },
      ]
    : [
        { label: t('reports.kpi.occupancy'), value: `${occupancyRate}%` },
        { label: t('reports.kpi.revpar'), value: money(revPAR) },
        { label: t('reports.kpi.avgLos'), value: `${oneDecimal.format(avgLOS)} ${t('common.nights')}` },
        { label: t('reports.kpi.totalRevenue'), value: money(totalRevenue) },
      ]

  const rangeLabel = DATE_RANGES.find((r) => r.value === selectedRange)?.label ?? ''

  return (
    <div className="p-6 space-y-5 max-w-7xl mx-auto hp-page-in bg-[#F4F6F8] min-h-full">
      {/* Demo banner */}
      {isEmpty && (
        <div className="flex items-start gap-3 rounded-[12px] border border-amber-200 bg-amber-50 px-4 py-3">
          <FlaskConical className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-amber-800">
            <span className="font-medium">{t('reports.sampleBanner')}</span> {t('reports.sampleBannerDesc')}
          </p>
        </div>
      )}

      {/* Controls row */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex gap-1.5 flex-wrap">
          {DATE_RANGES.map(({ label, value }) => (
            <button
              key={value}
              onClick={() => handleRangeChange(value)}
              disabled={loading}
              className={cn(
                'px-3 py-1.5 rounded-[10px] text-xs font-medium border transition-colors',
                selectedRange === value
                  ? 'bg-[#0F6E56] text-white border-[#0F6E56]'
                  : 'bg-white text-[#475569] border-[#E8ECF0] hover:bg-[#F8FAFC]',
              )}
            >
              {label}
            </button>
          ))}
          {loading && <Loader2 className="w-4 h-4 animate-spin text-[#94A3B8] self-center" />}
        </div>
        {!isEmpty && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => exportPaymentsCSV(payments, from, to, { t, currency: loc.currency, tz })}
            className="gap-2 h-8 text-xs bg-white border-[#E8ECF0] rounded-[10px]"
          >
            <Download className="w-3.5 h-3.5" />
            {t('common.export')} CSV
          </Button>
        )}
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpis.map(({ label, value }) => (
          <div key={label} className={cn('bg-white border border-[#E8ECF0] rounded-[16px] p-5 shadow-[0_1px_4px_rgba(0,0,0,0.04)]', isEmpty && 'opacity-75')}>
            <p className="text-xs text-[#94A3B8]">{label}</p>
            <p className="text-2xl font-semibold mt-1 tabular-nums text-[#0A1F1C]">{value}</p>
            <p className="text-xs text-[#94A3B8] mt-1">{rangeLabel}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Daily revenue */}
        <div className={cn('bg-white border border-[#E8ECF0] rounded-[16px] p-5 shadow-[0_1px_4px_rgba(0,0,0,0.04)] lg:col-span-2', isEmpty && 'opacity-75')}>
          <p className="text-[15px] font-semibold text-[#0A1F1C] mb-4">
            {t('reports.revenueChart')} — {rangeLabel}
          </p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={dailyData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8ECF0" />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#94A3B8' }} tickLine={false} axisLine={false} interval={Math.floor(dailyData.length / 8)} />
              <YAxis tick={{ fontSize: 10, fill: '#94A3B8' }} tickLine={false} axisLine={false} width={50} tickFormatter={(v: number) => v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(v)} />
              <Tooltip
                formatter={(v) => [money(Number(v)), t('reports.revenue')]}
                contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #E8ECF0' }}
              />
              <Bar dataKey="revenue" fill="#0F6E56" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Source donut */}
        <div className={cn('bg-white border border-[#E8ECF0] rounded-[16px] p-5 shadow-[0_1px_4px_rgba(0,0,0,0.04)]', isEmpty && 'opacity-75')}>
          <p className="text-[15px] font-semibold text-[#0A1F1C] mb-4">{t('reports.bookingSources')}</p>
          <ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={80}>
                {pieData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip
                formatter={(v) => [money(Number(v)), t('reports.revenue')]}
                contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #E8ECF0' }}
              />
              <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* DoW + payment method */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className={cn('bg-white border border-[#E8ECF0] rounded-[16px] p-5 shadow-[0_1px_4px_rgba(0,0,0,0.04)]', isEmpty && 'opacity-75')}>
          <p className="text-[15px] font-semibold text-[#0A1F1C] mb-4">{t('reports.bookingsByDay')}</p>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={dowData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8ECF0" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fontSize: 10, fill: '#94A3B8' }} tickLine={false} axisLine={false} width={28} />
              <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #E8ECF0' }} />
              <Bar dataKey="count" name={t('reports.bookings')} fill="#5DCAA5" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className={cn('bg-white border border-[#E8ECF0] rounded-[16px] p-5 shadow-[0_1px_4px_rgba(0,0,0,0.04)]', isEmpty && 'opacity-75')}>
          <p className="text-[15px] font-semibold text-[#0A1F1C] mb-4">{t('reports.paymentMethods')}</p>
          <ResponsiveContainer width="100%" height={180}>
            <PieChart>
              <Pie data={methodData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={75}>
                {methodData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip
                formatter={(v) => [money(Number(v)), t('payments.amount')]}
                contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #E8ECF0' }}
              />
              <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Channel profitability */}
      <div className={cn('bg-white border border-[#E8ECF0] rounded-[16px] overflow-hidden shadow-[0_1px_4px_rgba(0,0,0,0.04)]', isEmpty && 'opacity-75')}>
        <div className="px-5 py-4 flex items-center justify-between border-b border-[#E8ECF0]">
          <p className="text-[15px] font-semibold text-[#0A1F1C]">{t('reports.channelProfitability')}</p>
          {!isEmpty && (
            <p className="text-xs text-[#94A3B8]">{rangeLabel}</p>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E8ECF0]">
                <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">{t('reports.col.source')}</th>
                <th className="text-right px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">{t('reports.col.bookings')}</th>
                <th className="text-right px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">{t('reports.col.gross')}</th>
                <th className="text-right px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">{t('reports.col.commission')}</th>
                <th className="text-right px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">{t('reports.col.net')}</th>
              </tr>
            </thead>
            <tbody>
              {displayedSources.map((s, i) => (
                <tr key={s.key} className={cn(i < displayedSources.length - 1 && 'border-b border-[#F0F4F7]')}>
                  <td className="px-5 py-3 font-medium text-[#0A1F1C]">{sourceLabels[s.key] ?? s.key}</td>
                  <td className="px-5 py-3 text-right tabular-nums text-[#475569]">{s.count}</td>
                  <td className="px-5 py-3 text-right tabular-nums text-[#475569]">{money(s.gross)}</td>
                  <td className="px-5 py-3 text-right text-[#94A3B8]">{s.gross > 0 ? Math.round((1 - s.net / s.gross) * 1000) / 10 : s.commission_rate}%</td>
                  <td className="px-5 py-3 text-right text-[#0F6E56] font-semibold tabular-nums">{money(s.net)}</td>
                </tr>
              ))}
              {displayedSources.length > 1 && (
                <tr className="border-t-2 border-[#E8ECF0] bg-[#F8FAFC] font-semibold">
                  <td className="px-5 py-3 text-[#0A1F1C]">{t('common.total')}</td>
                  <td className="px-5 py-3 text-right tabular-nums text-[#475569]">
                    {displayedSources.reduce((s, r) => s + r.count, 0)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-[#475569]">
                    {money(displayedSources.reduce((s, r) => s + r.gross, 0))}
                  </td>
                  <td className="px-5 py-3" />
                  <td className="px-5 py-3 text-right text-[#0F6E56] tabular-nums">
                    {money(displayedSources.reduce((s, r) => s + r.net, 0))}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
