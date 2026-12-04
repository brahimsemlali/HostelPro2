'use server'

import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { createAdminClient, getUserSession } from '@/lib/supabase/server'
import { createT, isLang } from '@/lib/i18n'

// Guardrails: this action sends through the property's Meta WhatsApp token —
// abuse (arbitrary numbers, huge lists) risks a permanent token ban.
const MAX_RECIPIENTS = 100
const MAX_MESSAGE_LENGTH = 4096 // WhatsApp text message limit
const SEND_CHUNK_SIZE = 5
const ALLOWED_ROLES = ['owner', 'manager', 'receptionist'] // send_whatsapp permission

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

export async function sendWhatsAppBroadcast(phones: string[], messageText: string, propertyId: string) {
  const rawLang = (await cookies()).get('hp-lang')?.value
  const t = createT(isLang(rawLang) ? rawLang : 'fr')
  const session = await getUserSession()
  if (!session) return { success: false, error: t('activities.err.forbidden') }
  if (session.propertyId !== propertyId) return { success: false, error: t('activities.err.forbidden') }
  if (!ALLOWED_ROLES.includes(session.role)) return { success: false, error: t('activities.err.forbidden') }

  if (!Array.isArray(phones) || phones.length === 0) {
    return { success: false, error: t('whatsapp.err.noRecipients') }
  }
  if (phones.length > MAX_RECIPIENTS) {
    return { success: false, error: t('whatsapp.err.tooManyRecipients').replace('{n}', String(MAX_RECIPIENTS)) }
  }
  if (typeof messageText !== 'string' || !messageText.trim() || messageText.length > MAX_MESSAGE_LENGTH) {
    return { success: false, error: t('whatsapp.err.invalidMessage') }
  }

  const supabase = await getSupabase()

  // Meta credentials. The access token is a server-only secret: it lives in
  // property_secrets (migration 031, owner-only RLS) and is read here with the
  // service role after the session/role checks above. Until 031 is applied it
  // falls back to the legacy properties column.
  const admin = createAdminClient()
  // select('*'): the whatsapp_* columns (migration 011) may not exist yet.
  const { data: propertyRow } = await admin.from('properties').select('*').eq('id', propertyId).single()
  const propertyResponse = propertyRow as { whatsapp_phone_number_id?: string | null; whatsapp_access_token?: string | null } | null
  const { data: secretRow, error: secretErr } = await admin
    .from('property_secrets')
    .select('whatsapp_access_token')
    .eq('property_id', propertyId)
    .maybeSingle()
  const storedToken = (!secretErr && secretRow?.whatsapp_access_token) || propertyResponse?.whatsapp_access_token

  const token = storedToken || process.env.WHATSAPP_API_TOKEN
  const phoneId = propertyResponse?.whatsapp_phone_number_id || process.env.WHATSAPP_PHONE_NUMBER_ID

  if (!token || !phoneId || token === 'your_token') {
    return { success: false, error: t('whatsapp.err.notConfigured') }
  }

  // Only allow numbers that belong to the property's guests — never
  // arbitrary caller-supplied numbers (open-relay abuse gets the Meta
  // token banned).
  const { data: guestRows } = await supabase
    .from('guests')
    .select('phone, whatsapp')
    .eq('property_id', propertyId)
    .limit(5000)

  const knownNumbers = new Set<string>()
  for (const g of guestRows ?? []) {
    if (g.phone) knownNumbers.add(g.phone.replace(/\D/g, ''))
    if (g.whatsapp) knownNumbers.add(g.whatsapp.replace(/\D/g, ''))
  }

  const cleanedPhones = Array.from(new Set(phones.map((p) => p.replace(/\D/g, ''))))
  const allowedPhones = cleanedPhones.filter((p) => p.length > 0 && knownNumbers.has(p))

  if (allowedPhones.length === 0) {
    return { success: false, error: t('whatsapp.err.noValidRecipients') }
  }

  const waApiVersion = process.env.WHATSAPP_API_VERSION ?? 'v20.0'

  async function sendOne(cleaned: string) {
    try {
      const response = await fetch(`https://graph.facebook.com/${waApiVersion}/${phoneId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleaned,
          type: 'text',
          text: {
            preview_url: false,
            body: messageText
          }
        }),
      })

      const data = await response.json()
      return { phone: cleaned, success: response.ok, data }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return { phone: cleaned, success: false, error: msg }
    }
  }

  // Chunked parallel sends: sequential awaits over a long list exceed the
  // serverless duration limit and lose all results mid-loop.
  const results = []
  for (let i = 0; i < allowedPhones.length; i += SEND_CHUNK_SIZE) {
    const chunk = allowedPhones.slice(i, i + SEND_CHUNK_SIZE)
    results.push(...(await Promise.all(chunk.map(sendOne))))
  }

  const skipped = cleanedPhones.length - allowedPhones.length
  return { success: true, results, skipped }
}
