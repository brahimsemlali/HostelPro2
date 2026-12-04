import type { SupabaseClient } from '@supabase/supabase-js'
import type { PropertyLocale } from '@/lib/locale'

export type SaveLocaleResult =
  /** currency, timezone and country saved */
  | 'ok'
  /** migration 040 is missing: only the currency was saved */
  | 'currency_only'
  | 'error'

/** Unknown column: 42703 from Postgres, PGRST204 from PostgREST's schema cache. */
function isMissingColumn(code: string | undefined): boolean {
  return code === '42703' || code === 'PGRST204'
}

/**
 * Write a property's country / currency / time zone (owner RLS). An UPDATE
 * that matches no row returns no error, so the result rows are checked: a
 * silent no-op would leave the property on the MAD / Casablanca defaults.
 */
export async function savePropertyLocale(
  supabase: Pick<SupabaseClient, 'from'>,
  match: { column: 'id' | 'owner_id'; value: string },
  locale: PropertyLocale,
): Promise<SaveLocaleResult> {
  try {
    const full = await supabase
      .from('properties')
      .update({ currency: locale.currency, timezone: locale.timezone, country: locale.country })
      .eq(match.column, match.value)
      .select('id')
    if (!full.error) return (full.data?.length ?? 0) > 0 ? 'ok' : 'error'
    if (!isMissingColumn(full.error.code)) return 'error'

    const partial = await supabase
      .from('properties')
      .update({ currency: locale.currency })
      .eq(match.column, match.value)
      .select('id')
    if (partial.error) return 'error'
    return (partial.data?.length ?? 0) > 0 ? 'currency_only' : 'error'
  } catch {
    return 'error'
  }
}
