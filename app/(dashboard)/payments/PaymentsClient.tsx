'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { sanitizeSearchTerm } from '@/lib/utils'
import { usePropertyLocale } from '@/app/context/PropertyLocaleContext'
import { PAYMENT_METHODS } from '@/lib/constants'
import { buildWhatsAppLink, WHATSAPP_TEMPLATES } from '@/lib/whatsapp/templates'
import { Plus, DollarSign, MessageSquare, Loader2, Banknote, CheckCircle2, ShoppingBag, Trash2, X } from 'lucide-react'
import type { Guest, Booking, Payment } from '@/types'
import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/shared/EmptyState'
import { useSession, useCanDo } from '@/app/context/SessionContext'
import { logActivity } from '@/lib/activity'
import { useT } from '@/app/context/LanguageContext'

interface PendingBooking {
  id: string
  total_price: number
  check_out_date: string
  amount_paid: number
  balance_due: number
  guest: { first_name: string; last_name: string; phone?: string; whatsapp?: string } | null
  bed: { name: string; room: { name: string } | null } | null
}

export interface CurrentGuestBooking {
  id: string
  check_in_date: string
  check_out_date: string
  guest: { id: string; first_name: string; last_name: string } | null
  bed: { name: string; room: { name: string } | null } | null
  extras: { id: string; name: string; quantity: number; unit_price: number; created_at: string }[]
}

type CatalogItem = {
  id: string
  name: string
  emoji: string
  default_price: number
}

type ModalBooking = {
  id: string
  guest_id: string | null
  check_in_date: string
  check_out_date: string
  total_price: number
  guest: { first_name: string; last_name: string } | null
}

interface Props {
  propertyId: string
  todayPayments: (Payment & { guest?: Guest | null; booking?: Booking | null })[]
  pendingBookings: PendingBooking[]
  currentGuests: CurrentGuestBooking[]
  catalog: CatalogItem[]
}

export function PaymentsClient({ propertyId, todayPayments, pendingBookings, currentGuests: initialCurrentGuests, catalog }: Props) {
  const router = useRouter()
  const t = useT()
  const loc = usePropertyLocale()
  const session = useSession()
  const canViewRevenue = useCanDo('view_revenue')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [loading, setLoading] = useState(false)

  // Land on the tab requested via ?tab= (e.g. the dashboard's "voir tout" link
  // deep-links to ?tab=pending). Read from the URL client-side to avoid the
  // useSearchParams Suspense requirement (same pattern as BillingClient).
  const [initialTab] = useState(() => {
    if (typeof window === 'undefined') return 'today'
    const requested = new URLSearchParams(window.location.search).get('tab')
    return ['today', 'pending', 'extras', 'reconciliation'].includes(requested ?? '')
      ? (requested as string)
      : 'today'
  })

  // Extras (Suppléments tab)
  const [currentGuests, setCurrentGuests] = useState<CurrentGuestBooking[]>(initialCurrentGuests)
  const [extraCustomOpen, setExtraCustomOpen] = useState<string | null>(null) // booking id
  const [customForm, setCustomForm] = useState({ name: '', quantity: '1', unit_price: '' })
  const [extraAdding, setExtraAdding] = useState<string | null>(null) // booking id being saved

  async function handleAddPreset(bookingId: string, name: string, price: number) {
    setExtraAdding(bookingId)
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('booking_extras')
        .insert({ booking_id: bookingId, property_id: propertyId, name, quantity: 1, unit_price: price })
        .select()
        .single()
      if (error) throw error
      setCurrentGuests((prev) => prev.map((g) =>
        g.id === bookingId ? { ...g, extras: [...g.extras, data] } : g
      ))
      toast.success(t('extras.added'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setExtraAdding(null)
    }
  }

  async function handleAddCustomExtra(bookingId: string) {
    if (!customForm.name || !customForm.unit_price) return
    const qty = customForm.quantity.trim() === '' ? 1 : parseFloat(customForm.quantity)
    const unitPrice = parseFloat(customForm.unit_price)
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
      toast.error(t('payments.invalidAmount'))
      return
    }
    setExtraAdding(bookingId)
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('booking_extras')
        .insert({
          booking_id: bookingId,
          property_id: propertyId,
          name: customForm.name,
          quantity: qty,
          unit_price: unitPrice,
        })
        .select()
        .single()
      if (error) throw error
      setCurrentGuests((prev) => prev.map((g) =>
        g.id === bookingId ? { ...g, extras: [...g.extras, data] } : g
      ))
      setCustomForm({ name: '', quantity: '1', unit_price: '' })
      setExtraCustomOpen(null)
      toast.success(t('extras.customAdded'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setExtraAdding(null)
    }
  }

  async function handleDeleteExtra(bookingId: string, extraId: string) {
    try {
      const supabase = createClient()
      const { error } = await supabase.from('booking_extras').delete().eq('id', extraId)
      if (error) throw error
      setCurrentGuests((prev) => prev.map((g) =>
        g.id === bookingId ? { ...g, extras: g.extras.filter((e) => e.id !== extraId) } : g
      ))
      toast.success(t('bookings.extraDeleted'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  // Cash reconciliation
  const [actualCash, setActualCash] = useState('')

  const [form, setForm] = useState({
    booking_id: '',
    amount: '',
    method: 'cash',
    reference: '',
    notes: '',
  })

  // Booking picker: server-side search — a preloaded list caps out and
  // silently hides bookings once a property has >100 active reservations.
  const [bookingQuery, setBookingQuery] = useState('')
  const [bookingResults, setBookingResults] = useState<ModalBooking[]>([])
  const [selectedBooking, setSelectedBooking] = useState<ModalBooking | null>(null)

  useEffect(() => {
    if (!dialogOpen || selectedBooking) return
    const q = bookingQuery.trim().replace(/[,%()]/g, '')

    const timer = setTimeout(async () => {
      const supabase = createClient()
      try {
        let query = supabase
          .from('bookings')
          .select('id, guest_id, check_in_date, check_out_date, total_price, guest:guest_id!inner(first_name, last_name)')
          .eq('property_id', propertyId)
          .in('status', ['confirmed', 'checked_in'])
          .order('check_in_date', { ascending: false })
          .limit(20)
        if (q.length >= 2) {
          const s = sanitizeSearchTerm(q)
          query = query.or(`first_name.ilike.%${s}%,last_name.ilike.%${s}%`, { referencedTable: 'guest' })
        }
        const { data } = await query
        setBookingResults((data as unknown as ModalBooking[]) ?? [])
      } catch {
        setBookingResults([])
      }
    }, q.length >= 2 ? 250 : 0)

    return () => clearTimeout(timer)
  }, [bookingQuery, dialogOpen, selectedBooking, propertyId])

  function resetPaymentDialog() {
    setForm({ booking_id: '', amount: '', method: 'cash', reference: '', notes: '' })
    setBookingQuery('')
    setSelectedBooking(null)
  }

  // Totals and the cash reconciliation count completed payments only (the
  // list still shows pending/failed ones). Refunds subtract.
  const signed = (p: { type: string; amount: number }) => (p.type === 'refund' ? -p.amount : p.amount)
  const completedToday = todayPayments.filter((p) => p.status === 'completed')
  const sumBy = (method?: string) =>
    completedToday.filter((p) => !method || p.method === method).reduce((s, p) => s + signed(p), 0)
  const totalToday = sumBy()
  const cashToday = sumBy('cash')
  const virementToday = sumBy('virement')
  const cmiToday = sumBy('cmi')

  // Compare in centimes so float sums can't show a phantom "0,00" gap.
  const cashDiff =
    actualCash && Number.isFinite(parseFloat(actualCash))
      ? Math.round((parseFloat(actualCash) - cashToday) * 100) / 100
      : null

  async function handleAddPayment() {
    const amountValue = parseFloat(form.amount)
    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      toast.error(t('payments.invalidAmount'))
      return
    }
    setLoading(true)
    try {
      const supabase = createClient()
      const { error } = await supabase.from('payments').insert({
        property_id: propertyId,
        booking_id: form.booking_id || null,
        // Link the payment to the booking's guest so it counts toward
        // guests.total_spent (migration 025 keys the recompute on guest_id).
        guest_id: selectedBooking?.guest_id ?? null,
        amount: amountValue,
        method: form.method,
        type: 'payment',
        status: 'completed',
        reference: form.reference || null,
        notes: form.notes || null,
        payment_date: new Date().toISOString(),
      })
      if (error) throw error
      const guestName = selectedBooking?.guest ? `${selectedBooking.guest.first_name} ${selectedBooking.guest.last_name}` : null
      logActivity({
        propertyId,
        userId: session?.userId ?? null,
        staffName: session?.staffName ?? null,
        actionType: 'payment',
        entityType: 'payment',
        description: `Paiement ${loc.money(amountValue)} (${form.method})${guestName ? ` — ${guestName}` : ''}`,
        meta: { amount: amountValue, method: form.method, guest_name: guestName },
      })
      toast.success(t('payments.saved'))
      setDialogOpen(false)
      resetPaymentDialog()
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="p-6 space-y-5 max-w-4xl mx-auto hp-page-in bg-[#F4F6F8] min-h-full">
      {/* Summary row — hidden when revenue is restricted */}
      {canViewRevenue && (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: t('payments.totalToday'), value: loc.money(totalToday), highlight: true },
          { label: t('payments.cash'), value: loc.money(cashToday) },
          { label: t('payments.virement'), value: loc.money(virementToday) },
          { label: t('payments.cmi'), value: loc.money(cmiToday) },
        ].map(({ label, value, highlight }) => (
          <div key={label} className="bg-white border border-[#E8ECF0] rounded-[16px] p-4 shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
            <p className="text-xs text-[#94A3B8] mb-1">{label}</p>
            <p className={cn('text-xl font-semibold', highlight ? 'text-[#0F6E56]' : 'text-[#0A1F1C]')}>{value}</p>
          </div>
        ))}
      </div>
      )}

      <div className="flex justify-end">
        <Button className="bg-[#0F6E56] hover:bg-[#0c5a46]" onClick={() => setDialogOpen(true)}>
          <Plus className="w-4 h-4 mr-2" />
          {t('payments.addPayment')}
        </Button>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('payments.record')}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label>{t('payments.bookingOptional')}</Label>
                {selectedBooking ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#0F6E56]/30 bg-[#0F6E56]/5 px-3 py-2">
                    <span className="text-sm truncate">
                      {selectedBooking.guest?.first_name} {selectedBooking.guest?.last_name} — {selectedBooking.check_in_date} → {selectedBooking.check_out_date}
                    </span>
                    <button
                      type="button"
                      className="shrink-0 text-[#94A3B8] hover:text-[#0A1F1C] transition-colors"
                      onClick={() => {
                        setSelectedBooking(null)
                        setForm((p) => ({ ...p, booking_id: '' }))
                      }}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <>
                    <Input
                      value={bookingQuery}
                      onChange={(e) => setBookingQuery(e.target.value)}
                      placeholder={t('payments.searchBookingPlaceholder')}
                    />
                    {bookingResults.length > 0 && (
                      <div className="max-h-44 overflow-y-auto rounded-lg border border-[#E8ECF0] divide-y divide-[#E8ECF0]">
                        {bookingResults.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            className="w-full text-left px-3 py-2 text-sm hover:bg-[#0F6E56]/5 transition-colors"
                            onClick={() => {
                              setSelectedBooking(b)
                              setForm((p) => ({ ...p, booking_id: b.id }))
                            }}
                          >
                            {b.guest?.first_name} {b.guest?.last_name} — {b.check_in_date} → {b.check_out_date}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>{t('payments.amountMad')} ({loc.currencySymbol}) *</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.amount}
                  onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t('payments.method')}</Label>
                <div className="grid grid-cols-3 gap-2">
                  {Object.keys(PAYMENT_METHODS).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, method: k }))}
                      className={cn(
                        'rounded-lg border p-2 text-sm text-center transition-colors',
                        form.method === k
                          ? 'border-[#0F6E56] bg-[#0F6E56]/10 text-[#0F6E56] font-medium'
                          : 'hover:border-[#0F6E56]/30'
                      )}
                    >
                      {t(`payments.${k}`)}
                    </button>
                  ))}
                </div>
              </div>
              {form.method !== 'cash' && (
                <div className="space-y-1.5">
                  <Label>{t('payments.reference')}</Label>
                  <Input
                    value={form.reference}
                    onChange={(e) => setForm((p) => ({ ...p, reference: e.target.value }))}
                    placeholder={t('payments.referencePlaceholder')}
                  />
                </div>
              )}
              <Button
                className="w-full bg-[#0F6E56] hover:bg-[#0c5a46]"
                onClick={handleAddPayment}
                disabled={loading || !form.amount}
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <DollarSign className="w-4 h-4 mr-2" />}
                {t('common.save')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <Tabs defaultValue={initialTab}>
        <TabsList className="bg-white border border-[#E8ECF0] rounded-[14px] p-1 flex gap-1 h-auto flex-wrap">
          <TabsTrigger value="today" className="rounded-[10px] px-4 py-2 text-sm data-[state=active]:bg-[#0F6E56] data-[state=active]:text-white data-[state=inactive]:text-[#94A3B8] transition-colors">{t('payments.tabToday')} ({todayPayments.length})</TabsTrigger>
          <TabsTrigger value="pending" className="rounded-[10px] px-4 py-2 text-sm data-[state=active]:bg-[#0F6E56] data-[state=active]:text-white data-[state=inactive]:text-[#94A3B8] transition-colors">{t('payments.tabPending')} ({pendingBookings.length})</TabsTrigger>
          <TabsTrigger value="extras" className="rounded-[10px] px-4 py-2 text-sm data-[state=active]:bg-[#0F6E56] data-[state=active]:text-white data-[state=inactive]:text-[#94A3B8] transition-colors">{t('payments.tabExtras')} ({currentGuests.length})</TabsTrigger>
          <TabsTrigger value="reconciliation" className="rounded-[10px] px-4 py-2 text-sm data-[state=active]:bg-[#0F6E56] data-[state=active]:text-white data-[state=inactive]:text-[#94A3B8] transition-colors">{t('payments.tabReconciliation')}</TabsTrigger>
        </TabsList>

        <TabsContent value="today" className="mt-4">
          {todayPayments.length === 0 ? (
            <div className="rounded-[16px] border-2 border-dashed border-[#E8ECF0] bg-white">
              <EmptyState
                icon={Banknote}
                iconBg="bg-[#0F6E56]/10"
                iconColor="text-[#0F6E56]"
                title={t('payments.noPaymentsToday')}
                description={t('payments.noPaymentsTodayDesc')}
                action={{
                  label: t('payments.record'),
                  onClick: () => setDialogOpen(true),
                }}
              />
            </div>
          ) : (
            <div className="bg-white border border-[#E8ECF0] rounded-[16px] overflow-hidden shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
              {todayPayments.map((p, i) => {
                const guest = p.guest as { first_name: string; last_name: string } | null
                return (
                  <div key={p.id} className={cn('px-4 py-3.5 flex items-center justify-between', i < todayPayments.length - 1 && 'border-b border-[#F0F4F7]')}>
                    <div>
                      <p className="font-medium text-sm text-[#0A1F1C]">
                        {guest ? `${guest.first_name} ${guest.last_name}` : t('payments.payment')}
                      </p>
                      <p className="text-xs text-[#94A3B8] mt-0.5">
                        {PAYMENT_METHODS[p.method] ? t(`payments.${p.method}`) : p.method} · {loc.formatTime(p.payment_date)}
                      </p>
                    </div>
                    <p className="font-semibold text-[#0F6E56]">{loc.money(p.amount)}</p>
                  </div>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="pending" className="mt-4">
          {pendingBookings.length === 0 ? (
            <div className="rounded-[16px] border-2 border-dashed border-[#E8ECF0] bg-white">
              <EmptyState
                icon={CheckCircle2}
                iconBg="bg-[#0F6E56]/10"
                iconColor="text-[#0F6E56]"
                title={t('payments.allPaid')}
                description={t('payments.allPaidDesc')}
              />
            </div>
          ) : (
            <div className="bg-white border border-[#E8ECF0] rounded-[16px] overflow-hidden shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
              {pendingBookings.map((b, i) => (
                <div key={b.id} className={cn('px-4 py-3.5 flex items-center justify-between', i < pendingBookings.length - 1 && 'border-b border-[#F0F4F7]')}>
                  <div>
                    <p className="font-medium text-sm text-[#0A1F1C]">
                      {b.guest?.first_name} {b.guest?.last_name}
                    </p>
                    <p className="text-xs text-[#94A3B8] mt-0.5">
                      {t('bookings.checkout')}: {loc.formatISO(b.check_out_date, { day: '2-digit', month: 'short' })} · {t('payments.paid')}: {loc.money(b.amount_paid)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-destructive">{loc.money(b.balance_due)}</p>
                    {b.guest?.whatsapp && (
                      <a
                        href={buildWhatsAppLink(
                          b.guest.whatsapp,
                          WHATSAPP_TEMPLATES.payment_reminder[loc.lang](
                            { first_name: b.guest.first_name } as Guest,
                            b.balance_due,
                            { currency: loc.currency },
                          )
                        )}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button variant="outline" size="sm" className="text-[#25D366] border-[#25D366]/30">
                          <MessageSquare className="w-3 h-3" />
                        </Button>
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="extras" className="mt-4">
          {currentGuests.length === 0 ? (
            <div className="rounded-[16px] border-2 border-dashed border-[#E8ECF0] bg-white">
              <EmptyState
                icon={ShoppingBag}
                iconBg="bg-[#0F6E56]/10"
                iconColor="text-[#0F6E56]"
                title={t('extras.noGuests')}
                description={t('extras.noGuestsDesc')}
              />
            </div>
          ) : (
            <div className="space-y-3">
              {currentGuests.map((booking) => {
                const extrasTotal = booking.extras.reduce((s, e) => s + e.quantity * e.unit_price, 0)
                const isAddingThis = extraAdding === booking.id
                const isCustomOpen = extraCustomOpen === booking.id
                return (
                  <div key={booking.id} className="bg-white border border-[#E8ECF0] rounded-[16px] p-4 shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
                    {/* Guest header */}
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <p className="font-semibold text-[#0A1F1C]">
                          {booking.guest?.first_name} {booking.guest?.last_name}
                        </p>
                        <p className="text-xs text-[#94A3B8] mt-0.5">
                          {booking.bed?.room?.name} · {t('extras.bed')} {booking.bed?.name} · {t('extras.departure')} {booking.check_out_date}
                        </p>
                      </div>
                      {extrasTotal > 0 && (
                        <span className="text-sm font-semibold text-[#0F6E56]">{loc.money(extrasTotal)}</span>
                      )}
                    </div>

                    {/* Existing extras */}
                    {booking.extras.length > 0 && (
                      <div className="mb-3 space-y-1.5">
                        {booking.extras.map((extra) => (
                          <div key={extra.id} className="flex items-center justify-between bg-[#F8FAFC] rounded-[10px] px-3 py-2">
                            <span className="text-sm text-[#0A1F1C]">
                              {extra.quantity > 1 ? `${extra.quantity}× ` : ''}{extra.name}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-[#0F6E56]">{loc.money(extra.quantity * extra.unit_price)}</span>
                              <button
                                onClick={() => handleDeleteExtra(booking.id, extra.id)}
                                className="text-[#94A3B8] hover:text-destructive transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Catalog quick-add buttons */}
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {catalog.length === 0 ? (
                        <a
                          href="/settings/extras"
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-full border border-dashed border-[#0F6E56]/40 text-[#0F6E56] hover:bg-[#0F6E56]/5 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                          {t('extras.configureCatalog')}
                        </a>
                      ) : catalog.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => handleAddPreset(booking.id, item.name, item.default_price)}
                          disabled={isAddingThis}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-full border border-[#E8ECF0] bg-white hover:border-[#0F6E56] hover:text-[#0F6E56] hover:bg-[#0F6E56]/5 transition-colors disabled:opacity-50"
                        >
                          <span>{item.emoji}</span>
                          {item.name} · {loc.money(item.default_price)}
                        </button>
                      ))}
                      <button
                        onClick={() => {
                          setExtraCustomOpen(isCustomOpen ? null : booking.id)
                          setCustomForm({ name: '', quantity: '1', unit_price: '' })
                        }}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-full border border-dashed border-[#0F6E56]/40 text-[#0F6E56] hover:bg-[#0F6E56]/5 transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        {t('extras.other')}
                      </button>
                    </div>

                    {/* Custom extra form */}
                    {isCustomOpen && (
                      <div className="mt-2 pt-3 border-t border-[#E8ECF0]">
                        <div className="grid grid-cols-3 gap-2">
                          <div className="col-span-3 sm:col-span-1">
                            <Input
                              placeholder={t('common.name')}
                              value={customForm.name}
                              onChange={(e) => setCustomForm((p) => ({ ...p, name: e.target.value }))}
                              className="text-sm h-9 bg-white border-[#E8ECF0] rounded-[10px]"
                            />
                          </div>
                          <Input
                            type="number"
                            placeholder={t('extras.qty')}
                            value={customForm.quantity}
                            onChange={(e) => setCustomForm((p) => ({ ...p, quantity: e.target.value }))}
                            className="text-sm h-9 bg-white border-[#E8ECF0] rounded-[10px]"
                          />
                          <Input
                            type="number"
                            placeholder={`${t('extras.priceMad')} (${loc.currencySymbol})`}
                            value={customForm.unit_price}
                            onChange={(e) => setCustomForm((p) => ({ ...p, unit_price: e.target.value }))}
                            className="text-sm h-9 bg-white border-[#E8ECF0] rounded-[10px]"
                          />
                        </div>
                        <div className="flex gap-2 mt-2">
                          <Button
                            size="sm"
                            className="bg-[#0F6E56] hover:bg-[#0c5a46] h-8 text-xs"
                            onClick={() => handleAddCustomExtra(booking.id)}
                            disabled={isAddingThis || !customForm.name || !customForm.unit_price}
                          >
                            {isAddingThis ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                            {t('common.add')}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs border-[#E8ECF0]"
                            onClick={() => setExtraCustomOpen(null)}
                          >
                            {t('common.cancel')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="reconciliation" className="mt-4">
          <div className="bg-white border border-[#E8ECF0] rounded-[16px] p-6 shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
            <p className="text-[15px] font-semibold text-[#0A1F1C] mb-4">{t('payments.cashReconciliation')}</p>
            <div className="space-y-4">
              <div className="flex items-center justify-between py-3 border-b border-[#E8ECF0]">
                <span className="text-sm text-[#475569]">{t('payments.expectedCash')}</span>
                <span className="font-semibold text-[#0A1F1C]">{loc.money(cashToday)}</span>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[13px] font-medium text-[#475569]">{t('payments.actualCash')}</Label>
                <Input
                  type="number"
                  value={actualCash}
                  onChange={(e) => setActualCash(e.target.value)}
                  placeholder="0"
                  className="text-lg bg-white border-[#E8ECF0] rounded-[10px] h-10"
                />
              </div>
              {cashDiff !== null && (
                <div className={cn(
                  'rounded-[12px] p-4 text-center',
                  cashDiff === 0 ? 'bg-[#0F6E56]/10 text-[#0F6E56]' : 'bg-destructive/10 text-destructive'
                )}>
                  <p className="text-sm font-medium">
                    {cashDiff === 0
                      ? t('payments.balanced')
                      : cashDiff > 0
                      ? `${t('payments.surplus')}: ${loc.money(cashDiff)}`
                      : `${t('payments.shortage')}: ${loc.money(Math.abs(cashDiff))}`}
                  </p>
                </div>
              )}
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
