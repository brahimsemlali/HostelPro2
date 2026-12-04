import { redirect } from 'next/navigation'
import type { Property } from '@/types'
import { createClient, getUserSession, redirectWithoutSession } from '@/lib/supabase/server'
import { CheckInWizard } from '@/components/guests/CheckInWizard'
import { withoutSecrets } from '@/lib/constants'

export default async function NewGuestPage({
  searchParams,
}: {
  searchParams: Promise<{ bed?: string; booking?: string }>
}) {
  const params = await searchParams
  const session = await getUserSession()
  if (!session) return redirectWithoutSession()
  if (session.role === 'housekeeping') redirect('/beds')

  const supabase = await createClient()

  const { data: property, error: propertyError } = await supabase
    .from('properties')
    .select('*')
    .eq('id', session.propertyId)
    .single()
  if (!property) {
    if (propertyError?.code === 'PGRST116') redirect('/onboarding')
    else redirect('/login?error=service_unavailable')
  }

  const { data: rooms } = await supabase
    .from('rooms')
    .select('*')
    .eq('property_id', property.id)
    .order('name')

  const { data: beds } = await supabase
    .from('beds')
    .select('*, room:room_id(*)')
    .eq('property_id', property.id)
    .order('name')

  return (
    <CheckInWizard
      property={withoutSecrets(property) as Property}
      rooms={rooms ?? []}
      beds={beds ?? []}
      preselectedBedId={params.bed}
    />
  )
}
