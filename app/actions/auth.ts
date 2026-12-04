'use server'

import { createServerClient } from '@supabase/ssr'
import { cookies, headers } from 'next/headers'
import { rateLimit } from '@/lib/rate-limit'
import { isSuperAdmin } from '@/lib/superadmin'
import { createT, isLang } from '@/lib/i18n'

/** Translator for the caller's UI language (hp-lang cookie; French by default). */
async function callerT(): Promise<(key: string) => string> {
  const raw = (await cookies()).get('hp-lang')?.value
  return createT(isLang(raw) ? raw : 'fr')
}

// Same header precedence as getClientIp() in lib/rate-limit.ts: prefer the
// single, proxy-overwritten x-real-ip (a client can prepend to x-forwarded-for);
// cf-connecting-ip is unsanitized and only a last resort.
async function isRateLimited(route: string, limit: number, windowSeconds: number): Promise<boolean> {
  const h = await headers()
  const ip =
    h.get('x-real-ip')?.trim() ||
    h.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    h.get('cf-connecting-ip') ||
    'unknown'
  return !rateLimit({ key: `${route}:${ip}`, limit, windowSeconds }).allowed
}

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

export async function loginAction(formData: FormData) {
  const t = await callerT()
  if (await isRateLimited('login', 10, 900)) return { error: t('auth.err.rateLimited') }

  const email = formData.get('email') as string
  const password = formData.get('password') as string

  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return { error: t('auth.err.invalidEmail') }
  }
  if (!password || typeof password !== 'string' || password.length < 1) {
    return { error: t('auth.err.passwordRequired') }
  }

  const supabase = await getSupabase()
  const { data: signIn, error } = await supabase.auth.signInWithPassword({ email, password })

  if (error) return { error: error.message }

  // Superadmins have no property row — redirect them to /admin to avoid dashboard loop
  if (isSuperAdmin(signIn.user)) {
    return { success: true, redirect: '/admin' }
  }

  // Return success — client will navigate with window.location.href
  // so the new cookie is committed before navigation
  return { success: true }
}

export async function registerAction(formData: FormData) {
  const t = await callerT()
  if (await isRateLimited('register', 5, 3600)) return { error: t('auth.err.rateLimited') }

  const email = formData.get('email') as string
  const password = formData.get('password') as string

  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return { error: t('auth.err.invalidEmail') }
  }
  if (!password || typeof password !== 'string' || password.length < 8) {
    return { error: t('auth.err.passwordTooShort') }
  }

  const supabase = await getSupabase()
  const { data, error } = await supabase.auth.signUp({ email, password })

  if (error) {
    // Anti-enumeration: never let the response reveal that an email is already
    // registered. Return the same neutral "check your email" outcome a brand-new
    // signup gets, so an attacker can't probe which emails have accounts.
    if (/already|exist|registered/i.test(error.message)) {
      return { needsConfirmation: true }
    }
    return { error: error.message }
  }

  if (data.session) {
    return { success: true, redirect: '/onboarding' }
  }

  return { needsConfirmation: true }
}

export async function logoutAction() {
  const supabase = await getSupabase()
  await supabase.auth.signOut()
  return { success: true }
}

export async function forgotPasswordAction(formData: FormData) {
  const t = await callerT()
  if (await isRateLimited('forgot-password', 5, 3600)) return { error: t('auth.err.rateLimited') }

  const email = formData.get('email') as string
  if (!email) return { error: t('auth.err.emailRequired') }

  const supabase = await getSupabase()
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.sweetreservation.com'}/reset-password`,
  })

  // Always return success to avoid user enumeration (don't reveal if email exists)
  if (error && error.message !== 'User not found') {
    return { error: t('auth.err.generic') }
  }

  return { success: true }
}

export async function resetPasswordAction(formData: FormData) {
  const t = await callerT()
  if (await isRateLimited('reset-password', 10, 3600)) return { error: t('auth.err.rateLimited') }

  const password = formData.get('password') as string
  if (!password || password.length < 8) {
    return { error: t('auth.err.passwordTooShort') }
  }

  const supabase = await getSupabase()
  const { error } = await supabase.auth.updateUser({ password })

  if (error) return { error: t('auth.err.resetFailed') }

  return { success: true }
}
