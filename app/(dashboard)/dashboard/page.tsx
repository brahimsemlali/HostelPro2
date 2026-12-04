import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { createT, isLang, type Lang } from '@/lib/i18n'
import { intlLocale } from '@/lib/locale'
import { createClient, getUserSession, redirectWithoutSession } from '@/lib/supabase/server'
import { addDaysISO, dateOfInstant, dayRangeUTC, formatISODate, todayISO } from '@/lib/dates'
import { DashboardCommandCenter } from '@/components/dashboard/DashboardClient'
import type { DashboardInitialData } from '@/components/dashboard/DashboardClient'
import { ChannelAlertsBanner, type ChannelAlert } from '@/components/dashboard/ChannelAlertsBanner'

export default async function DashboardPage() {
  const session = await getUserSession()
  if (!session) return redirectWithoutSession()

  // Housekeeping staff should not see the dashboard — send them to the bed map
  if (session.role === 'housekeeping') redirect('/beds')

  const supabase = await createClient()

  const { data: property, error: propertyError } = await supabase
    .from('properties')
    .select('id, name, city, check_in_time, check_out_time, currency, review_url')
    .eq('id', session.propertyId)
    .single()

  // Only redirect to onboarding if the property genuinely doesn't exist (PGRST116 = no rows).
  // A network/DB error returns a different code — don't boot the user to onboarding on outages.
  if (!property) {
    if (propertyError?.code === 'PGRST116') redirect('/onboarding')
    else redirect('/login?error=service_unavailable')
  }

  // Business dates in the property's zone (the server runs in UTC) — see lib/dates
  const tz = session.timezone
  const rawLang = (await cookies()).get('hp-lang')?.value
  const lang: Lang = isLang(rawLang) ? rawLang : 'fr'
  const locale = intlLocale(lang)
  const t = createT(lang)
  const today = todayISO(tz)
  const tomorrowStr = addDaysISO(today, 1)
  const weekEndStr = addDaysISO(today, 7)
  const todayRange = dayRangeUTC(today, tz)

  // Arrivals select — includes new arrival pipeline fields
  const arrivalSelect =
    'id, bed_id, status, source, check_in_date, check_out_date, pre_checkin_completed, pre_checkin_token, arrival_notes, expected_arrival_time, guest:guest_id(first_name, last_name, nationality, phone, whatsapp), bed:bed_id(name, room:room_id(name))'

  const sevenDaysAgo = addDaysISO(today, -6)

  // All data fetched in a single parallel round-trip.
  // Arrivals: one query covering today → weekEnd, split in JS below (saves 2 round-trips).
  // Checked-in bookings: payments embedded via nested select (eliminates sequential N+1 fetch).
  const [
    bedsRes,
    todayPaymentsRes,
    allArrivalsRes,
    departuresRes,
    weekPaymentsRes,
    forecastRes,
    activityRes,
    roomsRes,
    allBedsRes,
    allCheckedInRes,
    subscriptionRes,
    inventoryRes,
  ] = await Promise.all([
    supabase.from('beds').select('id, status').eq('property_id', property.id),

    supabase
      .from('payments')
      .select('amount, method, type')
      .eq('property_id', property.id)
      .eq('status', 'completed')
      .gte('payment_date', todayRange.start)
      .lt('payment_date', todayRange.end),

    // Single arrivals query — today through end of week — split by date in JS
    supabase
      .from('bookings')
      .select(arrivalSelect)
      .eq('property_id', property.id)
      .gte('check_in_date', today)
      .lt('check_in_date', weekEndStr)
      .in('status', ['confirmed', 'checked_in'])
      .order('check_in_date')
      .order('created_at'),

    supabase
      .from('bookings')
      .select('id, bed_id, status, check_out_date, total_price, guest:guest_id(first_name, last_name, phone, whatsapp), bed:bed_id(name)')
      .eq('property_id', property.id)
      .eq('check_out_date', today)
      .eq('status', 'checked_in'),

    supabase
      .from('payments')
      .select('amount, method, type, payment_date')
      .eq('property_id', property.id)
      .eq('status', 'completed')
      .gte('payment_date', dayRangeUTC(sevenDaysAgo, tz).start),

    // Forecast: all active bookings overlapping the next 7 days
    supabase
      .from('bookings')
      .select('check_in_date, check_out_date')
      .eq('property_id', property.id)
      .in('status', ['confirmed', 'checked_in'])
      .lte('check_in_date', addDaysISO(today, 6))
      .gt('check_out_date', today),

    supabase
      .from('activity_log')
      .select('id, action_type, description, staff_name, created_at, meta')
      .eq('property_id', property.id)
      .order('created_at', { ascending: false })
      .limit(15),

    // Rooms for AddArrivalModal
    supabase
      .from('rooms')
      .select('id, name, type')
      .eq('property_id', property.id)
      .order('name'),

    // All beds with room info for AddArrivalModal
    supabase
      .from('beds')
      .select('id, name, room_id, base_price, status, room:room_id(name)')
      .eq('property_id', property.id)
      .order('name'),

    // Checked-in bookings with payments embedded — eliminates the sequential N+1 fetch
    supabase
      .from('bookings')
      .select('id, guest_id, total_price, check_out_date, guest:guest_id(first_name, last_name, phone, whatsapp), extras:booking_extras(quantity, unit_price), booking_payments:payments(booking_id, amount, type, status)')
      .eq('property_id', property.id)
      .eq('status', 'checked_in'),

    supabase
      .from('subscriptions')
      .select('status, current_period_end')
      .eq('property_id', property.id)
      .single(),

    // Inventory levels for the low-stock alert (column-to-column comparison
    // isn't supported by PostgREST filters — compared in JS below)
    supabase
      .from('inventory_items')
      .select('name, current_stock, reorder_level')
      .eq('property_id', property.id)
      .limit(500),
  ])

  // Split consolidated arrivals by date
  const allArrivals = allArrivalsRes.data ?? []
  const arrivalsRes = { data: allArrivals.filter((b) => b.check_in_date === today) }
  const arrivalsTomorrowRes = { data: allArrivals.filter((b) => b.check_in_date === tomorrowStr) }
  const arrivalsWeekRes = { data: allArrivals }

  // Compute paid totals from embedded payments (no second query needed)
  type EmbeddedPayment = { booking_id: string; amount: number; type: string; status: string }
  const totalPaidByBooking = (allCheckedInRes.data ?? []).reduce<Record<string, number>>((acc, b) => {
    const paid = (b.booking_payments as EmbeddedPayment[] | null)
      ?.filter((p) => p.status === 'completed')
      .reduce((s, p) => (p.type === 'refund' ? s - p.amount : s + p.amount), 0) ?? 0
    acc[b.id] = paid
    return acc
  }, {})

  const extrasTotalByBooking: Record<string, number> = {}
  ;(allCheckedInRes.data ?? []).forEach((b) => {
    extrasTotalByBooking[b.id] = (b.extras as { quantity: number; unit_price: number }[] | null)?.reduce((s, e) => s + e.quantity * e.unit_price, 0) ?? 0
  })

  const pendingPayments = (allCheckedInRes.data ?? [])
    .map((b) => ({
      id: b.id,
      guest_id: b.guest_id ?? null,
      total_price: b.total_price + (extrasTotalByBooking[b.id] ?? 0),
      total_paid: totalPaidByBooking[b.id] ?? 0,
      balance: (b.total_price + (extrasTotalByBooking[b.id] ?? 0)) - (totalPaidByBooking[b.id] ?? 0),
      check_out_date: b.check_out_date,
      guest: b.guest as unknown as { first_name: string; last_name: string; phone: string | null; whatsapp: string | null } | null,
    }))
    .filter((b) => b.balance > 0.01)
    .sort((a, b) => a.check_out_date.localeCompare(b.check_out_date))

  // Build chart data server-side for initial render
  const chartData = Array.from({ length: 7 }, (_, i) => {
    const dayStr = addDaysISO(sevenDaysAgo, i)
    const dayPayments = (weekPaymentsRes.data ?? []).filter((p) => dateOfInstant(p.payment_date, tz) === dayStr)
    return {
      day: formatISODate(dayStr, { weekday: 'short' }, locale),
      revenue: dayPayments.reduce((s, p) => s + (p.type === 'refund' ? -p.amount : p.amount), 0),
      cash: dayPayments
        .filter((p) => p.method === 'cash')
        .reduce((s, p) => s + (p.type === 'refund' ? -p.amount : p.amount), 0),
      virement: dayPayments
        .filter((p) => p.method === 'virement')
        .reduce((s, p) => s + (p.type === 'refund' ? -p.amount : p.amount), 0),
      cmi: dayPayments
        .filter((p) => p.method === 'cmi')
        .reduce((s, p) => s + (p.type === 'refund' ? -p.amount : p.amount), 0),
    }
  })

  // Build 7-day occupancy forecast
  const forecastBookings = forecastRes.data ?? []
  const totalBeds = bedsRes.data?.length ?? 0
  const forecastDays = Array.from({ length: 7 }, (_, i) => {
    const dayStr = addDaysISO(today, i)
    const occupied = forecastBookings.filter(
      (b) => b.check_in_date <= dayStr && b.check_out_date > dayStr,
    ).length
    return {
      date: dayStr,
      label: i === 0 ? t('dashboard.todayShort') : formatISODate(dayStr, { weekday: 'short' }, locale),
      occupied,
      total: totalBeds,
    }
  })

  // Cross-reference: which dirty beds have confirmed arrivals today?
  const dirtyBedIds = new Set(
    (bedsRes.data ?? []).filter((b) => b.status === 'dirty').map((b) => b.id),
  )
  const dirtyBedsWithArrivalsCount = (arrivalsRes.data ?? []).filter(
    (b) => b.bed_id && dirtyBedIds.has(b.bed_id),
  ).length

  // Enrich departure bookings with balance_due (includes extras)
  const departuresWithBalance = (departuresRes.data ?? []).map((b) => ({
    ...b,
    balance_due: (b.total_price + (extrasTotalByBooking[b.id] ?? 0)) - (totalPaidByBooking[b.id] ?? 0),
  }))

  const initialData: DashboardInitialData = {
    beds: bedsRes.data ?? [],
    todayPayments: todayPaymentsRes.data ?? [],
    arrivalsToday: (arrivalsRes.data ?? []) as unknown as DashboardInitialData['arrivalsToday'],
    arrivalsTomorrow: (arrivalsTomorrowRes.data ?? []) as unknown as DashboardInitialData['arrivalsTomorrow'],
    arrivalsWeek: (arrivalsWeekRes.data ?? []) as unknown as DashboardInitialData['arrivalsWeek'],
    departuresToday: departuresWithBalance as unknown as DashboardInitialData['departuresToday'],
    chartData,
    dirtyBedsWithArrivalsCount,
    forecastDays,
    recentActivity: (activityRes.data ?? []) as DashboardInitialData['recentActivity'],
    rooms: (roomsRes.data ?? []) as DashboardInitialData['rooms'],
    allBeds: (allBedsRes.data ?? []) as unknown as DashboardInitialData['allBeds'],
    pendingPayments,
  }

  const trialDaysLeft = (() => {
    const sub = subscriptionRes.data
    if (!sub || sub.status !== 'trialing' || !sub.current_period_end) return null
    // eslint-disable-next-line react-hooks/purity
    const diff = Math.ceil((new Date(sub.current_period_end).getTime() - Date.now()) / 86_400_000)
    return diff > 0 ? diff : 0
  })()

  const lowStockItems = (inventoryRes.data ?? [])
    .filter((i) => i.current_stock <= i.reorder_level)
    .map((i) => i.name)

  // Online-sales alerts (migration 038) + bookings still without a bed, for
  // the people who can fix them. channel_alerts errors before 038: no banner.
  let channelAlerts: ChannelAlert[] = []
  let unassigned: { id: string; check_in_date: string }[] = []
  if (session.isOwner || session.role === 'manager' || session.role === 'receptionist') {
    const [alertsRes, unassignedRes] = await Promise.all([
      supabase.from('channel_alerts').select('id, kind, message, booking_id')
        .eq('property_id', session.propertyId).is('resolved_at', null)
        .order('created_at', { ascending: false }).limit(5),
      supabase.from('bookings').select('id, check_in_date')
        .eq('property_id', session.propertyId).is('bed_id', null)
        .in('status', ['pending', 'confirmed', 'checked_in'])
        .gte('check_out_date', today)
        .order('check_in_date').limit(50),
    ])
    channelAlerts = alertsRes.error ? [] : ((alertsRes.data ?? []) as ChannelAlert[])
    unassigned = unassignedRes.data ?? []
  }

  return (
    <>
      <ChannelAlertsBanner alerts={channelAlerts} unassigned={unassigned} />
      <DashboardCommandCenter property={property} initialData={initialData} trialDaysLeft={trialDaysLeft} lowStockItems={lowStockItems} />
    </>
  )
}
