'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowLeft, Loader2, AlertTriangle, FileText, CheckCircle2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useT } from '@/app/context/LanguageContext'
import { usePropertyLocale } from '@/app/context/PropertyLocaleContext'
import { isValidIce, missingLegalFields, type PropertyLegal, type TouristTaxMode } from '@/lib/invoicing'

type Props = {
  property: { id: string; name: string; address: string | null; city: string }
  legal: PropertyLegal | null
  unavailable: boolean
}

const card = 'bg-white border border-[#E8ECF0] rounded-[16px] p-6 shadow-[0_1px_4px_rgba(0,0,0,0.04)]'

export function InvoicingSettingsClient({ property, legal, unavailable }: Props) {
  const router = useRouter()
  const t = useT()
  const { currencySymbol } = usePropertyLocale()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    legal_name: legal?.legal_name ?? '',
    legal_form: legal?.legal_form ?? '',
    ice: legal?.ice ?? '',
    if_number: legal?.if_number ?? '',
    rc: legal?.rc ?? '',
    patente: legal?.patente ?? '',
    cnss: legal?.cnss ?? '',
    legal_address: legal?.legal_address ?? [property.address, property.city].filter(Boolean).join(', '),
    bank_details: legal?.bank_details ?? '',
    invoice_footer: legal?.invoice_footer ?? '',
  })
  const [vatRegistered, setVatRegistered] = useState(legal?.vat_registered ?? false)
  const [vatRate, setVatRate] = useState(String(legal?.vat_rate ?? 10))
  const [taxMode, setTaxMode] = useState<TouristTaxMode>(legal?.tourist_tax_mode ?? 'none')
  const [taxPerNight, setTaxPerNight] = useState(String(legal?.tourist_tax_per_night ?? 0))

  const iceError = form.ice.trim() !== '' && !isValidIce(form.ice)
  const missing = missingLegalFields({ ...form, ice: form.ice.trim() } as PropertyLegal)

  async function handleSave() {
    if (iceError) return toast.error(t('invoicing.iceInvalid'))
    const rate = Number(vatRate.replace(',', '.'))
    const tax = Number(taxPerNight.replace(',', '.'))
    if (vatRegistered && (!Number.isFinite(rate) || rate < 0 || rate > 30)) return toast.error(t('invoicing.vatInvalid'))
    if (!Number.isFinite(tax) || tax < 0) return toast.error(t('invoicing.taxInvalid'))

    setSaving(true)
    try {
      const clean = (v: string) => (v.trim() === '' ? null : v.trim())
      const supabase = createClient()
      const { error } = await supabase.from('property_legal').upsert({
        property_id: property.id,
        legal_name: clean(form.legal_name),
        legal_form: clean(form.legal_form),
        ice: clean(form.ice),
        if_number: clean(form.if_number),
        rc: clean(form.rc),
        patente: clean(form.patente),
        cnss: clean(form.cnss),
        legal_address: clean(form.legal_address),
        bank_details: clean(form.bank_details),
        invoice_footer: clean(form.invoice_footer),
        vat_registered: vatRegistered,
        vat_rate: vatRegistered ? rate : 10,
        tourist_tax_mode: taxMode,
        // Always kept: the monthly taxe de séjour declaration uses it even when
        // the tax is not printed on invoices.
        tourist_tax_per_night: tax,
        updated_at: new Date().toISOString(),
      })
      if (error) throw error
      toast.success(t('invoicing.saved'))
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setSaving(false)
    }
  }

  const field = (key: keyof typeof form, label: string, opts: { placeholder?: string; hint?: string; error?: boolean; inputMode?: 'numeric' } = {}) => (
    <div className="space-y-1.5">
      <Label className="text-[13px] font-medium text-[#475569]">{label}</Label>
      <Input
        value={form[key]}
        placeholder={opts.placeholder}
        inputMode={opts.inputMode}
        onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.value }))}
        className={cn('bg-white border-[#E8ECF0] rounded-[10px] h-10 px-3', opts.error && 'border-red-400')}
      />
      {opts.hint && <p className={cn('text-[11px]', opts.error ? 'text-red-500' : 'text-[#94A3B8]')}>{opts.hint}</p>}
    </div>
  )

  const choice = (active: boolean, onClick: () => void, title: string, desc: string) => (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex-1 text-left px-4 py-3 rounded-[12px] border-2 transition-all',
        active ? 'border-[#0F6E56] bg-[#0F6E56]/5' : 'border-[#E8ECF0] hover:border-[#0F6E56]/30',
      )}
    >
      <p className={cn('text-sm font-medium', active ? 'text-[#0F6E56]' : 'text-[#0A1F1C]')}>{title}</p>
      <p className="text-[11px] text-[#94A3B8] mt-0.5">{desc}</p>
    </button>
  )

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-2xl mx-auto bg-[#F4F6F8] min-h-full hp-page-in">
      <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-[#475569] hover:text-[#0F6E56]">
        <ArrowLeft className="w-4 h-4" /> {t('common.settings')}
      </Link>

      {unavailable && (
        <div className="flex gap-3 p-4 rounded-[14px] bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          {t('invoicing.unavailable')}
        </div>
      )}

      <div className={cn(card, 'flex items-start gap-3')}>
        {missing.length === 0
          ? <CheckCircle2 className="w-5 h-5 text-[#0F6E56] flex-shrink-0 mt-0.5" />
          : <FileText className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />}
        <div className="text-sm">
          <p className="font-medium text-[#0A1F1C]">
            {missing.length === 0 ? t('invoicing.ready') : t('invoicing.requiredBefore')}
          </p>
          <p className="text-[#94A3B8] mt-0.5">
            {missing.length === 0
              ? t('invoicing.readyDesc')
              : missing.join(' · ')}
          </p>
        </div>
      </div>

      <div className={card}>
        <p className="text-[15px] font-semibold text-[#0A1F1C] mb-4">{t('invoicing.legalIdentity')}</p>
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">{field('legal_name', t('invoicing.legalName'), { placeholder: t('invoicing.legalNamePlaceholder') })}</div>
            {field('legal_form', t('invoicing.legalForm'), { placeholder: t('invoicing.legalFormPlaceholder') })}
          </div>
          {field('legal_address', t('invoicing.legalAddress'))}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {field('ice', t('invoicing.ice'), { placeholder: t('invoicing.icePlaceholder'), inputMode: 'numeric', error: iceError, hint: iceError ? t('invoicing.iceHintError') : t('invoicing.iceHint') })}
            {field('if_number', t('invoicing.ifNumber'))}
            {field('rc', t('invoicing.rc'), { placeholder: t('invoicing.rcPlaceholder') })}
            {field('patente', t('invoicing.patente'))}
            {field('cnss', t('invoicing.cnss'))}
          </div>
        </div>
      </div>

      <div className={card}>
        <p className="text-[15px] font-semibold text-[#0A1F1C] mb-1">{t('invoicing.vat')}</p>
        <p className="text-sm text-[#94A3B8] mb-4">{t('invoicing.vatDesc')}</p>
        <div className="flex flex-col sm:flex-row gap-3">
          {choice(!vatRegistered, () => setVatRegistered(false), t('invoicing.vatNo'), t('invoicing.vatNoDesc'))}
          {choice(vatRegistered, () => setVatRegistered(true), t('invoicing.vatYes'), t('invoicing.vatYesDesc'))}
        </div>
        {vatRegistered && (
          <div className="mt-4 max-w-[200px] space-y-1.5">
            <Label className="text-[13px] font-medium text-[#475569]">{t('invoicing.vatRate')}</Label>
            <Input value={vatRate} inputMode="decimal" onChange={(e) => setVatRate(e.target.value)} className="bg-white border-[#E8ECF0] rounded-[10px] h-10 px-3" />
            <p className="text-[11px] text-[#94A3B8]">{t('invoicing.vatRateHint')}</p>
          </div>
        )}
      </div>

      <div className={card}>
        <p className="text-[15px] font-semibold text-[#0A1F1C] mb-1">{t('invoicing.touristTax')}</p>
        <p className="text-sm text-[#94A3B8] mb-4">{t('invoicing.touristTaxDesc')}</p>
        <div className="max-w-[220px] space-y-1.5 mb-4">
          <Label className="text-[13px] font-medium text-[#475569]">{t('invoicing.perPersonNight').replace('{currency}', currencySymbol)}</Label>
          <Input value={taxPerNight} inputMode="decimal" onChange={(e) => setTaxPerNight(e.target.value)} className="bg-white border-[#E8ECF0] rounded-[10px] h-10 px-3" />
          <p className="text-[11px] text-[#94A3B8]">{t('invoicing.touristTaxHint')}</p>
        </div>
        <p className="text-[13px] font-medium text-[#475569] mb-2">{t('invoicing.onInvoice')}</p>
        <div className="flex flex-col sm:flex-row gap-3">
          {choice(taxMode === 'none', () => setTaxMode('none'), t('invoicing.taxNone'), t('invoicing.taxNoneDesc'))}
          {choice(taxMode === 'included', () => setTaxMode('included'), t('invoicing.taxIncluded'), t('invoicing.taxIncludedDesc'))}
        </div>
      </div>

      <div className={card}>
        <p className="text-[15px] font-semibold text-[#0A1F1C] mb-4">{t('invoicing.mentions')}</p>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-[13px] font-medium text-[#475569]">{t('invoicing.bankDetails')}</Label>
            <Textarea value={form.bank_details} rows={2} onChange={(e) => setForm((p) => ({ ...p, bank_details: e.target.value }))} placeholder={t('invoicing.bankDetailsPlaceholder')} className="bg-white border-[#E8ECF0] rounded-[10px]" />
          </div>
          {field('invoice_footer', t('invoicing.footer'), { placeholder: t('invoicing.footerPlaceholder') })}
        </div>
      </div>

      <Button
        className="bg-[#0F6E56] hover:bg-[#0c5a46] text-white rounded-[10px] px-5 h-10 w-full sm:w-auto"
        onClick={handleSave}
        disabled={saving || unavailable}
      >
        {saving && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
        {t('common.save')}
      </Button>
    </div>
  )
}
