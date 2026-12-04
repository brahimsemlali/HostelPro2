import { redirect } from 'next/navigation'
import { createClient, getUserSession, redirectWithoutSession } from '@/lib/supabase/server'
import { todayISO } from '@/lib/dates'
import { ActivitiesClient } from './ActivitiesClient'

export default async function ActivitiesPage() {
  const session = await getUserSession()
  if (!session) return redirectWithoutSession()
  if (session.role === 'housekeeping') redirect('/beds')

  const supabase = await createClient()

  const { data: property, error: propertyError } = await supabase
    .from('properties').select('id, name, currency').eq('id', session.propertyId).single()
  if (!property) {
    if (propertyError?.code === 'PGRST116') redirect('/onboarding')
    else redirect('/login?error=service_unavailable')
  }

  // Fetch upcoming activities
  const today = todayISO(session.timezone)
  
  const { data: activities } = await supabase
    .from('activities')
    .select('*')
    .eq('property_id', property.id)
    .gte('activity_date', today)
    .order('activity_date', { ascending: true })
    .order('start_time', { ascending: true })

  return (
    <ActivitiesClient 
      propertyId={property.id} 
      initialActivities={activities ?? []} 
    />
  )
}
