import { redirect } from 'next/navigation'
import { createClient, getUserSession, redirectWithoutSession } from '@/lib/supabase/server'
import { addDaysISO, todayISO } from '@/lib/dates'
import { ExpensesClient } from './ExpensesClient'

export default async function ExpensesPage() {
  const session = await getUserSession()
  if (!session) return redirectWithoutSession()
  if (session.role === 'housekeeping') redirect('/beds')

  const supabase = await createClient()

  const { data: property, error: propertyError } = await supabase
    .from('properties')
    .select('id, name')
    .eq('id', session.propertyId)
    .single()

  if (!property) {
    if (propertyError?.code === 'PGRST116') redirect('/onboarding')
    else redirect('/login?error=service_unavailable')
  }

  // Fetch last 90 days of expenses + all inventory items in parallel
  const since = addDaysISO(todayISO(session.timezone), -90)

  const [expensesRes, inventoryRes] = await Promise.all([
    supabase
      .from('expenses')
      .select('*')
      .eq('property_id', property.id)
      .gte('expense_date', since)
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false }),

    supabase
      .from('inventory_items')
      .select('*')
      .eq('property_id', property.id)
      .order('category')
      .order('name'),
  ])

  return (
    <ExpensesClient
      propertyId={property.id}
      initialExpenses={expensesRes.data ?? []}
      initialInventory={inventoryRes.data ?? []}
    />
  )
}
