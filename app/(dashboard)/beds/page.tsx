import { redirect } from 'next/navigation'
import { createClient, getUserSession, redirectWithoutSession } from '@/lib/supabase/server'
import { todayISO } from '@/lib/dates'
import { BedMapClient } from './BedMapClient'
import { BED_MAP_BOOKING_SELECT } from '@/lib/bed-status'

export default async function BedsPage() {
  const session = await getUserSession()
  if (!session) return redirectWithoutSession()

  const supabase = await createClient()
  const today = todayISO(session.timezone)

  const [propertyRes, roomsRes, bedsRes, activeBookingsRes] = await Promise.all([
    supabase.from('properties').select('id, name').eq('id', session.propertyId).single(),
    supabase.from('rooms').select('id, name, type, gender_policy, floor, property_id, created_at').eq('property_id', session.propertyId).order('name'),
    supabase.from('beds').select('id, name, room_id, bunk_position, base_price, status, notes, property_id, created_at').eq('property_id', session.propertyId).order('name'),
    supabase
      .from('bookings')
      .select(BED_MAP_BOOKING_SELECT)
      .eq('property_id', session.propertyId)
      .eq('status', 'checked_in')
      .gte('check_out_date', today),
  ])

  if (!propertyRes.data) {
    if (propertyRes.error?.code === 'PGRST116') redirect('/onboarding')
    else redirect('/login?error=service_unavailable')
  }

  return (
    <BedMapClient
      rooms={roomsRes.data ?? []}
      beds={bedsRes.data ?? []}
      activeBookings={(activeBookingsRes.data ?? []) as unknown as Parameters<typeof BedMapClient>[0]['activeBookings']}
      propertyId={session.propertyId}
    />
  )
}
