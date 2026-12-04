'use server'

import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { Activity } from '@/types'
import { getUserSession } from '@/lib/supabase/server'
import { isSessionBlocked } from '@/lib/billing'
import { createT, isLang, type Lang } from '@/lib/i18n'
import { ACTIVITY_TEMPLATES } from '@/lib/whatsapp/templates'

async function getSupabase() {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        },
      },
    }
  )
}

type GuestPhone = { first_name: string; whatsapp: string | null; phone: string | null }
type GuestPhoneRow = { guest_id: string | null; guests: GuestPhone | GuestPhone[] | null }

/** UI language of the caller (hp-lang cookie), for messages and errors. */
async function callerLang(): Promise<Lang> {
  const raw = (await cookies()).get('hp-lang')?.value
  return isLang(raw) ? raw : 'fr'
}

const canManageActivities = (role: string) => role === 'owner' || role === 'manager' || role === 'receptionist'

export async function createActivityAction(formData: FormData) {
  const title = formData.get('title') as string
  const description = formData.get('description') as string
  const activity_date = formData.get('activity_date') as string
  const start_time = formData.get('start_time') as string
  const type = formData.get('type') as 'free' | 'paid'
  const price = formData.get('price') ? parseFloat(formData.get('price') as string) : null
  const sendWhatsapp = formData.get('sendWhatsapp') === 'true'
  const lang = await callerLang()
  const t = createT(lang)
  if (!title || !activity_date || !start_time) {
    return { error: t('activities.err.missingFields') }
  }

  const gate = await getUserSession()
  if (!gate || isSessionBlocked(gate)) return { error: t('activities.err.subscriptionInactive') }
  // Activities + guest broadcasts are front-desk work (receptionist and up).
  if (!canManageActivities(gate.role)) return { error: t('activities.err.forbidden') }
  // Tenant comes from the session, never from the form.
  const property_id = gate.propertyId
  if (price !== null && (!Number.isFinite(price) || price < 0)) return { error: t('activities.err.invalidPrice') }

  const supabase = await getSupabase()
  
  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: t('activities.err.forbidden') }

  // Insert Activity
  const { data: newActivity, error } = await supabase
    .from('activities')
    .insert({
      property_id,
      title,
      description,
      activity_date,
      start_time,
      type,
      price,
      created_by: user.id,
      whatsapp_message_sent: sendWhatsapp
    })
    .select()
    .single()

  if (error) {
    return { error: error.message }
  }

  // Handle WhatsApp Integration (wa.me queue payload)
  let phonesToNotify: string[] = []
  let message = ''

  if (sendWhatsapp) {
    // Find active guests during this activity
    const { data: bookings, error: bookingsError } = await supabase
      .from('bookings')
      .select('guest_id, guests(first_name, whatsapp, phone)')
      .eq('property_id', property_id)
      .lte('check_in_date', activity_date)
      .gt('check_out_date', activity_date)
      .in('status', ['confirmed', 'checked_in'])

    if (!bookingsError && bookings && bookings.length > 0) {
      const phones: string[] = []
      
      ;(bookings as unknown as GuestPhoneRow[]).forEach((b) => {
        const guest = Array.isArray(b.guests) ? b.guests[0] : b.guests
        if (guest && (guest.whatsapp || guest.phone)) {
           phones.push((guest.whatsapp || guest.phone)!)
        }
      })

      // Ensure unique phone numbers
      const uniquePhones = Array.from(new Set(phones))

      if (uniquePhones.length > 0) {
        phonesToNotify = uniquePhones
        message = ACTIVITY_TEMPLATES[lang]({
          kind: 'new', title, date: activity_date, time: start_time,
          price: type === 'paid' ? price : null, currency: gate.currency, description,
        })
      }
    }
  }

  return { success: true, data: newActivity, phonesToNotify, message }
}

export async function deleteActivityAction(id: string) {
  const t = createT(await callerLang())
  const gate = await getUserSession()
  if (!gate || isSessionBlocked(gate)) return { error: t('activities.err.subscriptionInactive') }
  if (!canManageActivities(gate.role)) return { error: t('activities.err.forbidden') }
  const supabase = await getSupabase()
  const { error } = await supabase.from('activities').delete().eq('id', id).eq('property_id', gate.propertyId)
  if (error) return { error: error.message }
  return { success: true }
}

export async function notifyGuestsAction(activityId: string) {
  const lang = await callerLang()
  const t = createT(lang)
  const gate = await getUserSession()
  if (!gate || isSessionBlocked(gate)) return { error: t('activities.err.subscriptionInactive') }
  if (!canManageActivities(gate.role)) return { error: t('activities.err.forbidden') }

  const supabase = await getSupabase()

  // 1. Get activity details
  const { data: activity, error: activityError } = await supabase
    .from('activities')
    // activities has no currency column (migration 010): money is in the property's currency.
    .select('id, property_id, title, description, activity_date, start_time, type, price')
    .eq('id', activityId)
    .eq('property_id', gate.propertyId)
    .single()

  if (activityError || !activity) return { error: t('activities.err.notFound') }

  // 2. Find active guests during this activity
  const { data: bookings, error: bookingsError } = await supabase
    .from('bookings')
    .select('guest_id, guests(first_name, whatsapp, phone)')
    .eq('property_id', activity.property_id)
    .lte('check_in_date', activity.activity_date)
    .gt('check_out_date', activity.activity_date)
    .in('status', ['confirmed', 'checked_in'])

  if (bookingsError) return { error: bookingsError.message }
  if (!bookings || bookings.length === 0) return { error: t('activities.err.noGuests') }

  const phones: string[] = []
  ;(bookings as unknown as GuestPhoneRow[]).forEach((b) => {
    const guest = Array.isArray(b.guests) ? b.guests[0] : b.guests
    if (guest && (guest.whatsapp || guest.phone)) {
       phones.push((guest.whatsapp || guest.phone)!)
    }
  })

  const uniquePhones = Array.from(new Set(phones))
  if (uniquePhones.length === 0) return { error: t('activities.err.noPhones') }

  const message = ACTIVITY_TEMPLATES[lang]({
    kind: 'reminder', title: activity.title, date: activity.activity_date, time: activity.start_time,
    price: activity.type === 'paid' ? activity.price : null, currency: gate.currency, description: activity.description,
  })

  // Update activity status
  await supabase.from('activities').update({ whatsapp_message_sent: true }).eq('id', activityId)

  return { success: true, phonesToNotify: uniquePhones, message, data: activity }
}
