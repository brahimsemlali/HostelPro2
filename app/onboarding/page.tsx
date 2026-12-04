'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { Check, ChevronRight, ChevronLeft, Loader2, Plus, Trash2, Bed } from 'lucide-react'
import { AppLogo } from '@/components/shared/AppLogo'
import { useLang, useT } from '@/app/context/LanguageContext'
import { isLang } from '@/lib/i18n'
import { DEFAULT_LOCALE, currencySymbol, formatMoney, guessLocaleFromBrowser, type PropertyLocale } from '@/lib/locale'
import { savePropertyLocale } from '@/lib/property-locale-save'
import { LanguagePicker, RegionFields } from '@/components/shared/LocalePickers'

type Step = 0 | 1 | 2 | 3

interface RoomDef {
  id: string
  name: string
  type: 'dorm' | 'private'
  beds: number
  /** Text so the field can start empty: prices depend on the currency. */
  price: string
}

function uid() {
  return Math.random().toString(36).slice(2)
}

// Built when the owner first reaches the rooms step, in the language chosen
// on step 0. Dorm names end in a single letter so beds become A1…A6.
function defaultRooms(t: (key: string) => string): RoomDef[] {
  return [
    { id: uid(), name: t('onboarding.defaultRoom.dormA'), type: 'dorm', beds: 6, price: '' },
    { id: uid(), name: t('onboarding.defaultRoom.dormB'), type: 'dorm', beds: 6, price: '' },
    { id: uid(), name: t('onboarding.defaultRoom.private1'), type: 'private', beds: 2, price: '' },
  ]
}

function priceOk(price: string): boolean {
  const n = parseFloat(price.replace(',', '.'))
  return Number.isFinite(n) && n > 0
}

export default function OnboardingPage() {
  const t = useT()
  const { lang, setLang } = useLang()
  const [step, setStep] = useState<Step>(0)
  const [loading, setLoading] = useState(false)

  const [property, setProperty] = useState({
    name: '',
    city: '',
    phone: '',
    wifi_password: '',
  })

  const [rooms, setRooms] = useState<RoomDef[]>([])
  const [locale, setLocale] = useState<PropertyLocale>(DEFAULT_LOCALE)
  // Once the owner picks a language, choosing a country no longer changes it.
  const [langTouched, setLangTouched] = useState(false)

  // Browser guess after mount (the server has no navigator / browser zone).
  useEffect(() => {
    const g = guessLocaleFromBrowser()
    setLocale({ country: g.country, currency: g.currency, timezone: g.timezone })
  }, [])

  const symbol = currencySymbol(locale.currency, lang)

  function goToRooms() {
    setRooms(prev => (prev.length ? prev : defaultRooms(t)))
    setStep(2)
  }

  function addRoom() {
    setRooms(prev => [
      ...prev,
      { id: uid(), name: t('onboarding.defaultRoom.newRoom').replace('{n}', String(prev.length + 1)), type: 'dorm', beds: 4, price: '' },
    ])
  }

  function removeRoom(id: string) {
    setRooms(prev => prev.filter(r => r.id !== id))
  }

  function updateRoom(id: string, field: keyof RoomDef, value: string | number) {
    setRooms(prev => prev.map(r => r.id === id ? { ...r, [field]: value } : r))
  }

  const totalBeds = rooms.reduce((sum, r) => sum + r.beds, 0)
  const pricesOk = rooms.every(r => priceOk(r.price))

  async function handleFinish() {
    setLoading(true)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error(t('onboarding.notLoggedIn'))

      // Build the full rooms+beds payload (bed-naming logic stays here); the DB
      // function inserts property/rooms/beds/staff/trial in one transaction.
      const roomsPayload = rooms.map((roomDef) => {
        const words = roomDef.name.trim().split(/\s+/)
        const lastWord = words[words.length - 1]
        const prefix = (lastWord.length === 1 && /[A-Za-z]/.test(lastWord))
          ? lastWord.toUpperCase()
          : words.map((w) => w[0]).join('').slice(0, 2).toUpperCase()
        const bunkable = roomDef.type === 'dorm' && roomDef.beds > 4
        return {
          name: roomDef.name,
          type: roomDef.type,
          gender_policy: 'mixed',
          beds: Array.from({ length: roomDef.beds }, (_, i) => ({
            name: `${prefix}${i + 1}`,
            bunk_position: bunkable ? (i % 2 === 0 ? 'bottom' : 'top') : null,
            base_price: parseFloat(roomDef.price.replace(',', '.')),
            status: 'available',
          })),
        }
      })

      const trialEnd = new Date()
      trialEnd.setDate(trialEnd.getDate() + 14)

      const { error } = await supabase.rpc('create_property_with_setup', {
        p_name: property.name,
        p_city: property.city.trim(),
        p_phone: property.phone || null,
        p_wifi: property.wifi_password || null,
        p_lang: lang,
        p_owner_name: user.email?.split('@')[0] || 'Admin',
        p_trial_end: trialEnd.toISOString(),
        p_rooms: roomsPayload,
      })

      // 'property_exists': already created (double-submit, or a retry after the
      // locale update below failed) — only the locale update is left to do.
      if (error && !error.message.includes('property_exists')) throw new Error(error.message)

      // The RPC (027) knows nothing about currency / zone / country: set them
      // now. On failure stay here so the owner can retry; never fall back to
      // MAD silently. 'currency_only' = migration 040 not applied yet.
      const saved = await savePropertyLocale(supabase, { column: 'owner_id', value: user.id }, locale)
      if (saved === 'error') {
        toast.error(t('onboarding.localeError'))
        return
      }

      toast.success(t('onboarding.success'))
      window.location.href = '/dashboard'
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-muted/30 flex items-center justify-center p-4">
      <div className="w-full max-w-xl">
        {/* Logo */}
        <div className="flex justify-center mb-8">
          <AppLogo size={48} className="rounded-xl" />
        </div>

        {/* Step 0 — Language selection */}
        {step === 0 && (
          <Card>
            <CardContent className="p-6 space-y-6">
              <div className="space-y-1 text-center">
                <h2 className="text-xl font-medium">{t('onboarding.region.title')}</h2>
                <p className="text-sm text-muted-foreground">{t('onboarding.region.subtitle')}</p>
              </div>

              <div className="space-y-1.5">
                <p className="text-[13px] font-medium text-[#475569]">{t('locale.language')}</p>
                <LanguagePicker value={lang} onChange={(v) => { setLang(v); setLangTouched(true) }} />
              </div>

              <RegionFields
                value={locale}
                onChange={setLocale}
                lang={lang}
                onSuggestLang={(l) => { if (!langTouched && isLang(l)) setLang(l) }}
              />

              <Button
                className="w-full bg-[#0F6E56] hover:bg-[#0c5a46]"
                onClick={() => setStep(1)}
              >
                {t('common.next')} <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Step indicator (only for steps 1–3) */}
        {step > 0 && (
          <div className="flex items-center justify-center gap-3 mb-8">
            {[1, 2, 3].map((s) => (
              <div key={s} className="flex items-center gap-3">
                <div className={cn(
                  'w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors',
                  s < step ? 'bg-[#0F6E56] text-white'
                  : s === step ? 'bg-[#0F6E56]/20 text-[#0F6E56] ring-2 ring-[#0F6E56]'
                  : 'bg-muted text-muted-foreground'
                )}>
                  {s < step ? <Check className="w-4 h-4" /> : s}
                </div>
                {s < 3 && <div className={cn('h-0.5 w-12 transition-colors', s < step ? 'bg-[#0F6E56]' : 'bg-muted')} />}
              </div>
            ))}
          </div>
        )}

        {/* Step 1 — Property info */}
        {step === 1 && (
          <Card>
            <CardContent className="p-6 space-y-5">
              <div className="space-y-1">
                <h2 className="text-xl font-medium">{t('onboarding.step1.title')}</h2>
                <p className="text-sm text-muted-foreground">{t('onboarding.step1.subtitle')}</p>
              </div>
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{t('onboarding.step1.propertyName')}</Label>
                  <Input
                    placeholder={t('onboarding.step1.propertyPlaceholder')}
                    value={property.name}
                    onChange={(e) => setProperty(p => ({ ...p, name: e.target.value }))}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t('onboarding.step1.city')} *</Label>
                    <Input
                      value={property.city}
                      onChange={(e) => setProperty(p => ({ ...p, city: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t('onboarding.step1.phone')}</Label>
                    <Input
                      type="tel"
                      placeholder={t('common.phonePlaceholder')}
                      value={property.phone}
                      onChange={(e) => setProperty(p => ({ ...p, phone: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>{t('onboarding.step1.wifi')}</Label>
                  <Input
                    value={property.wifi_password}
                    onChange={(e) => setProperty(p => ({ ...p, wifi_password: e.target.value }))}
                  />
                </div>
              </div>
              <div className="flex gap-3">
                <Button variant="outline" onClick={() => setStep(0)}>
                  <ChevronLeft className="w-4 h-4 mr-1" /> {t('common.back')}
                </Button>
                <Button
                  className="flex-1 bg-[#0F6E56] hover:bg-[#0c5a46]"
                  disabled={!property.name.trim() || !property.city.trim()}
                  onClick={goToRooms}
                >
                  {t('common.next')} <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 2 — Room setup */}
        {step === 2 && (
          <Card>
            <CardContent className="p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div className="space-y-0.5">
                  <h2 className="text-xl font-medium">{t('onboarding.step2.title')}</h2>
                  <p className="text-sm text-muted-foreground">
                    {(rooms.length > 1 ? t('onboarding.step2.roomMany') : t('onboarding.step2.roomOne')).replace('{n}', String(rooms.length))}
                    {' · '}
                    {t('onboarding.step2.bedsTotal').replace('{n}', String(totalBeds))}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={addRoom}>
                  <Plus className="w-3.5 h-3.5 mr-1" /> {t('onboarding.step2.add')}
                </Button>
              </div>

              <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                {rooms.map((room) => (
                  <div key={room.id} className="border rounded-xl p-4 space-y-3 bg-background">
                    <div className="flex items-center gap-2">
                      <Input
                        className="flex-1 h-8 text-sm font-medium"
                        value={room.name}
                        onChange={(e) => updateRoom(room.id, 'name', e.target.value)}
                        placeholder={t('onboarding.step2.roomName')}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive shrink-0"
                        onClick={() => removeRoom(room.id)}
                        disabled={rooms.length === 1}
                        aria-label={t('common.delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-3 flex rounded-lg overflow-hidden border text-sm">
                        <button
                          onClick={() => updateRoom(room.id, 'type', 'dorm')}
                          className={cn(
                            'flex-1 py-1.5 text-center transition-colors',
                            room.type === 'dorm'
                              ? 'bg-[#0F6E56] text-white font-medium'
                              : 'hover:bg-muted text-muted-foreground'
                          )}
                        >
                          {t('onboarding.step2.dorm')}
                        </button>
                        <button
                          onClick={() => updateRoom(room.id, 'type', 'private')}
                          className={cn(
                            'flex-1 py-1.5 text-center transition-colors',
                            room.type === 'private'
                              ? 'bg-[#0F6E56] text-white font-medium'
                              : 'hover:bg-muted text-muted-foreground'
                          )}
                        >
                          {t('onboarding.step2.private')}
                        </button>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">{t('onboarding.step2.beds')}</Label>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => updateRoom(room.id, 'beds', Math.max(1, room.beds - 1))}
                            className="w-7 h-7 rounded border flex items-center justify-center text-sm hover:bg-muted"
                          >−</button>
                          <span className="w-8 text-center text-sm font-medium">{room.beds}</span>
                          <button
                            onClick={() => updateRoom(room.id, 'beds', Math.min(30, room.beds + 1))}
                            className="w-7 h-7 rounded border flex items-center justify-center text-sm hover:bg-muted"
                          >+</button>
                        </div>
                      </div>

                      <div className="col-span-2 space-y-1">
                        <Label className="text-xs text-muted-foreground">{t('onboarding.step2.priceLabel')} ({symbol}) *</Label>
                        <Input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          className={cn('h-8 text-sm', room.price !== '' && !priceOk(room.price) && 'border-red-400')}
                          value={room.price}
                          placeholder={symbol}
                          onChange={(e) => updateRoom(room.id, 'price', e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {Array.from({ length: Math.min(room.beds, 20) }).map((_, i) => (
                        <div key={i} className="w-5 h-5 rounded bg-[#0F6E56]/15 flex items-center justify-center">
                          <Bed className="w-3 h-3 text-[#0F6E56]" />
                        </div>
                      ))}
                      {room.beds > 20 && (
                        <div className="w-5 h-5 rounded bg-muted flex items-center justify-center text-[9px] text-muted-foreground font-medium">
                          +{room.beds - 20}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {!pricesOk && (
                <p className="text-xs text-muted-foreground">{t('onboarding.step2.priceRequired')}</p>
              )}

              <div className="flex gap-3 pt-1">
                <Button variant="outline" onClick={() => setStep(1)}>
                  <ChevronLeft className="w-4 h-4 mr-1" /> {t('common.back')}
                </Button>
                <Button
                  className="flex-1 bg-[#0F6E56] hover:bg-[#0c5a46]"
                  disabled={rooms.length === 0 || !pricesOk}
                  onClick={() => setStep(3)}
                >
                  {t('common.next')} <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 3 — Summary */}
        {step === 3 && (
          <Card>
            <CardContent className="p-6 space-y-5">
              <div className="space-y-1">
                <h2 className="text-xl font-medium">{t('onboarding.step3.title')}</h2>
                <p className="text-sm text-muted-foreground">{t('onboarding.step3.subtitle')}</p>
              </div>

              <div className="rounded-xl bg-muted/50 p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('onboarding.step3.property')}</span>
                  <span className="font-medium">{property.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('onboarding.step3.city')}</span>
                  <span className="font-medium">{property.city}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('locale.currency')}</span>
                  <span className="font-medium">{locale.currency}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">{t('locale.timezone')}</span>
                  <span className="font-medium truncate">{locale.timezone.replace(/_/g, ' ')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('onboarding.step3.rooms')}</span>
                  <span className="font-medium">{rooms.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('onboarding.step3.totalBeds')}</span>
                  <span className="font-medium">{totalBeds} {t('onboarding.step3.beds')}</span>
                </div>
              </div>

              <div className="space-y-2">
                {rooms.map(r => (
                  <div key={r.id} className="flex items-center justify-between text-sm px-1">
                    <div className="flex items-center gap-2">
                      <div className={cn(
                        'text-xs px-2 py-0.5 rounded-full font-medium',
                        r.type === 'dorm' ? 'bg-[#0F6E56]/10 text-[#0F6E56]' : 'bg-blue-100 text-blue-700'
                      )}>
                        {r.type === 'dorm' ? t('onboarding.step3.dorm') : t('onboarding.step3.private')}
                      </div>
                      <span className="font-medium">{r.name}</span>
                    </div>
                    <span className="text-muted-foreground">{r.beds} {t('onboarding.step3.beds')} · {formatMoney(parseFloat(r.price.replace(',', '.')), locale.currency, lang)}</span>
                  </div>
                ))}
              </div>

              <div className="flex gap-3">
                <Button variant="outline" onClick={() => setStep(2)}>
                  <ChevronLeft className="w-4 h-4 mr-1" /> {t('common.back')}
                </Button>
                <Button
                  className="flex-1 bg-[#0F6E56] hover:bg-[#0c5a46]"
                  onClick={handleFinish}
                  disabled={loading}
                >
                  {loading ? (
                    <><Loader2 className="w-4 h-4 animate-spin mr-2" />{t('onboarding.step3.launching')}</>
                  ) : (
                    <><Check className="w-4 h-4 mr-2" />{t('onboarding.step3.launch')}</>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
