'use client'

import { useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useSession } from '@/app/context/SessionContext'
import { useT } from '@/app/context/LanguageContext'
import { usePropertyLocale } from '@/app/context/PropertyLocaleContext'
import { toast } from 'sonner'
import { sourceLabel } from '@/components/bookings/source-label'

/**
 * Layout-level Realtime listener — shows a toast to reception whenever a new
 * booking is inserted, wherever they are in the app.
 * Renders nothing. Housekeeping is excluded (they don't handle bookings).
 */
export function BookingNotifications() {
  const session = useSession()
  const propertyId = session?.propertyId
  const role = session?.role
  const t = useT()
  const pl = usePropertyLocale()

  // Latest language/locale for the toast text, read at event time so a
  // language switch never re-creates the Realtime channel.
  const fmtRef = useRef({ t, pl })
  useEffect(() => {
    fmtRef.current = { t, pl }
  }, [t, pl])

  useEffect(() => {
    if (!propertyId || role === 'housekeeping') return

    const supabase = createClient()
    // Channel name must stay stable — no page state in it (see CLAUDE.md)
    const channel = supabase
      .channel(`booking-notify-${propertyId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'bookings', filter: `property_id=eq.${propertyId}` },
        async (payload) => {
          const b = payload.new as { guest_id: string | null; source: string; check_in_date: string }

          let guestName = ''
          try {
            if (b.guest_id) {
              const { data: g } = await supabase
                .from('guests')
                .select('first_name, last_name')
                .eq('id', b.guest_id)
                .single()
              if (g) guestName = `${g.first_name} ${g.last_name}`
            }
          } catch {
            // name is cosmetic — never block the notification
          }

          const { t: tr, pl: loc } = fmtRef.current
          const source = sourceLabel(b.source, tr)
          // check_in_date is a calendar date: format it as such (no zone shift).
          const arrival = loc.formatISO(b.check_in_date.slice(0, 10), { day: 'numeric', month: 'short' })
          toast.info(`${tr('notify.newBooking')}${guestName ? ` — ${guestName}` : ''}`, {
            description: `${source} · ${tr('notify.arrival')} ${arrival}`,
            duration: 8000,
          })
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [propertyId, role])

  return null
}
