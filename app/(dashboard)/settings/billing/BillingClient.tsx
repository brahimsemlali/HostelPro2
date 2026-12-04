'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Check, ExternalLink, Landmark, Zap, MessageCircle, Loader2 } from 'lucide-react'
import { BILLING_PLANS, BANK_WIRE_DETAILS } from '@/lib/constants'
import type { Subscription } from '@/types'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { useT } from '@/app/context/LanguageContext'
import { usePropertyLocale } from '@/app/context/PropertyLocaleContext'
import { formatMoney } from '@/lib/locale'

// Card checkout (LemonSqueezy) stays off until the store is live. Until then
// owners pay by bank transfer or cash and the superadmin extends the period.
const CARD_PAYMENTS_ENABLED = process.env.NEXT_PUBLIC_CARD_PAYMENTS_ENABLED === 'true'
const SUPPORT_WA = '212679760746'
// OUR subscription price to the hostel: billed in MAD whatever the property's own currency.
const PLAN_CURRENCY = 'MAD'

function manualPaymentLink(template: string, planName: string, price: string, propertyId: string): string {
  const msg = template
    .replace('{plan}', planName)
    .replace('{price}', price)
    .replace('{ref}', propertyId.slice(0, 8))
  return `https://wa.me/${SUPPORT_WA}?text=${encodeURIComponent(msg)}`
}

interface Props {
  propertyId: string
  subscription: Subscription | null
}

export function BillingClient({ propertyId, subscription }: Props) {
  const t = useT()
  const { lang, formatDate } = usePropertyLocale()
  const planPrice = (n: number) => formatMoney(n, PLAN_CURRENCY, lang)
  const [loadingVariant, setLoadingVariant] = useState<string | null>(null)
  const [requestedPlan, setRequestedPlan] = useState<string | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)

    // Show success toast when returning from LemonSqueezy checkout
    if (params.get('success') === '1') {
      toast.success(t('billing.paymentConfirmed'))
      window.history.replaceState({}, '', window.location.pathname)
      return
    }

    // Auto-trigger checkout when arriving from register → onboarding flow
    const planKey = params.get('checkout')
    if (!planKey) return
    const match = BILLING_PLANS.find((p) => p.id.startsWith(planKey))
    if (match) {
      if (CARD_PAYMENTS_ENABLED) handleCheckout(match.ls_variant_id)
      else setRequestedPlan(match.id)
    }
    window.history.replaceState({}, '', window.location.pathname)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleCheckout(variantId: string) {
    setLoadingVariant(variantId)
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ variantId }),
      })
      const data = await res.json() as { url?: string; error?: string }
      if (!res.ok || !data.url) {
        toast.error(data.error ?? t('billing.checkoutError'))
        return
      }
      window.location.href = data.url
    } catch {
      toast.error(t('billing.serviceUnreachable'))
    } finally {
      setLoadingVariant(null)
    }
  }

  const now = new Date()
  const periodEnd = subscription ? new Date(subscription.current_period_end) : null
  const isExpired = periodEnd ? periodEnd < now : false
  const isActive = subscription && (subscription.status === 'active' || subscription.status === 'trialing') && !isExpired
  const isTrial = subscription?.status === 'trialing' && !isExpired
  const trialDaysLeft = isTrial && periodEnd
    ? Math.max(0, Math.ceil((periodEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
    : null

  return (
    <div className="p-6 space-y-8 max-w-5xl mx-auto hp-page-in">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-[#0A1F1C]">{t('billing.title')}</h1>
        <p className="text-[#94A3B8] text-sm">{t('billing.subtitle')}</p>
      </div>

      {/* Current Status Banner */}
      <Card className={cn(
        "border-0 shadow-sm",
        isActive ? "bg-[#0F6E56]/5 border border-[#0F6E56]/10" : "bg-amber-50 border border-amber-100"
      )}>
        <CardContent className="p-5 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className={cn(
              "w-12 h-12 rounded-2xl flex items-center justify-center",
              isActive ? "bg-[#0F6E56] text-white" : "bg-amber-500 text-white"
            )}>
              <Zap className="w-6 h-6" />
            </div>
            <div>
              <p className="font-semibold text-[#0A1F1C]">
                {t('billing.status')}{' '}
                {isActive
                  ? (isTrial
                    ? `${t('billing.trial')}${trialDaysLeft !== null ? ` — ${t('billing.daysLeft').replace('{n}', String(trialDaysLeft))}` : ''}`
                    : t('billing.active'))
                  : t('billing.inactive')}
              </p>
              <p className="text-sm text-[#475569]">
                {subscription
                  ? isTrial
                    ? t('billing.trialEnds').replace('{date}', formatDate(periodEnd!))
                    : (subscription.provider === 'manual_wire' ? t('billing.renewsManual') : t('billing.renewsAuto')).replace('{date}', formatDate(periodEnd!))
                  : t('billing.noSubscription')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isActive && (
              <Badge className={cn("hover:opacity-90", isTrial ? "bg-amber-500" : "bg-[#0F6E56]")}>
                {isTrial ? t('billing.badgeTrial') : subscription?.provider === 'manual_wire' ? t('billing.badgeWire') : 'LemonSqueezy'}
              </Badge>
            )}
            {subscription?.customer_portal_url && (
              <a
                href={subscription.customer_portal_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8ECF0] px-3 py-2 text-sm font-medium text-[#475569] hover:border-[#0F6E56]/40 hover:text-[#0F6E56] transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {t('billing.manage')}
              </a>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Pricing Plans */}
        <div className="lg:col-span-2 space-y-6">
          <h2 className="text-lg font-semibold text-[#0A1F1C]">{t('billing.choosePlan')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {BILLING_PLANS.map((plan) => {
              // Once an LS subscription is active, starting a fresh checkout
              // would create a SECOND subscription and double-bill. So route
              // plan changes to the LS customer portal instead of a new checkout.
              const hasActiveLsSub = !!isActive && subscription?.provider === 'lemonsqueezy'
              const isCurrentPlan = hasActiveLsSub &&
                String(subscription?.ls_variant_id ?? '') === String(plan.ls_variant_id)
              const portalUrl = subscription?.customer_portal_url
              return (
              <Card key={plan.id} className={cn(
                "relative overflow-hidden border-[#E8ECF0] hover:border-[#0F6E56]/30 transition-all",
                requestedPlan === plan.id && "border-[#0F6E56] ring-2 ring-[#0F6E56]/20"
              )}>
                <CardHeader>
                  <CardTitle className="text-xl">{plan.name}</CardTitle>
                  <div className="flex items-baseline gap-1 mt-2">
                    <span className="text-3xl font-bold text-[#0A1F1C]">{planPrice(plan.price)}</span>
                    <span className="text-[#94A3B8] text-sm">{t('billing.perMonth')}</span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ul className="space-y-2">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-center gap-2 text-sm text-[#475569]">
                        <Check className="w-4 h-4 text-[#0F6E56]" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  {isCurrentPlan ? (
                    <Button className="w-full rounded-xl py-6" variant="outline" disabled>
                      {t('billing.currentPlan')}
                    </Button>
                  ) : hasActiveLsSub ? (
                    portalUrl ? (
                      <a
                        href={portalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#0F6E56]/30 py-4 text-sm font-medium text-[#0F6E56] hover:bg-[#0F6E56]/5 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                        {t('billing.changeViaPortal')}
                      </a>
                    ) : (
                      <Button className="w-full rounded-xl py-6" variant="outline" disabled>
                        {t('billing.manageViaPortal')}
                      </Button>
                    )
                  ) : !CARD_PAYMENTS_ENABLED ? (
                    <a
                      href={manualPaymentLink(t('billing.waMessage'), plan.name.replace(/ \(.*\)$/, ''), planPrice(plan.price), propertyId)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F6E56] py-4 text-sm font-medium text-white hover:bg-[#0c5a46] transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      {t('billing.choosePlanCta')}
                    </a>
                  ) : (
                    <Button
                      className="w-full bg-[#0F6E56] hover:bg-[#0c5a46] rounded-xl py-6"
                      disabled={loadingVariant === plan.ls_variant_id}
                      onClick={() => handleCheckout(plan.ls_variant_id)}
                    >
                      {loadingVariant === plan.ls_variant_id
                        ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />{t('billing.loading')}</>
                        : t('billing.select')
                      }
                    </Button>
                  )}
                </CardContent>
              </Card>
              )
            })}
          </div>
        </div>

        {/* Local Payment (Virement) */}
        <div className="space-y-6">
          <h2 className="text-lg font-semibold text-[#0A1F1C]">{t('billing.localPaymentTitle')}</h2>
          <Card className="border-[#E8ECF0] bg-[#F8FAFC]">
            <CardHeader className="pb-2">
              <div className="flex items-center gap-2 text-[#0F6E56] mb-1">
                <Landmark className="w-5 h-5" />
                <span className="font-semibold">{t('billing.wireOrCash')}</span>
              </div>
              <CardDescription>
                {t('billing.wireDesc')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3 bg-white p-4 rounded-xl border border-[#E8ECF0] text-sm">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[#94A3B8] font-bold">{t('billing.bank')}</p>
                  <p className="font-medium text-[#0A1F1C]">{BANK_WIRE_DETAILS.bank_name}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[#94A3B8] font-bold">{t('billing.holder')}</p>
                  <p className="font-medium text-[#0A1F1C]">{BANK_WIRE_DETAILS.account_holder}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[#94A3B8] font-bold">RIB</p>
                  <p className="font-mono text-[13px] bg-[#F4F6F8] p-2 rounded mt-1 select-all">{BANK_WIRE_DETAILS.rib}</p>
                </div>
              </div>
              
              <div className="space-y-2">
                <p className="text-xs text-[#64748B] italic">
                  * {t('billing.wireNote')}
                </p>
                <Button variant="outline" className="w-full border-[#25D366]/30 text-[#25D366] hover:bg-[#25D366]/5 gap-2"
                  onClick={() => window.open(`https://wa.me/${SUPPORT_WA}`, '_blank')}>
                  <MessageCircle className="w-4 h-4" />
                  {t('billing.sendReceipt')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
