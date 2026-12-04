import { BOOKING_SOURCES } from '@/lib/constants'

/**
 * Booking source label in the user's language. Channel names (Booking.com,
 * Hostelworld…) are brands and stay as-is; only the generic ones translate.
 */
export function sourceLabel(source: string, t: (key: string) => string): string {
  if (source === 'phone') return t('common.phone')
  if (source === 'walkin') return t('bookings.source.walkin')
  if (source === 'direct') return t('reports.source.direct')
  return BOOKING_SOURCES[source] ?? source
}
