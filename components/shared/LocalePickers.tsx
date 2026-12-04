'use client'

import { useMemo, useState } from 'react'
import { ChevronsUpDown, Check } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { useT } from '@/app/context/LanguageContext'
import { cn } from '@/lib/utils'
import {
  KNOWN_COUNTRIES, allCurrencies, allTimeZones, countryDefaults, countryName, currencyName,
  type PropertyLocale,
} from '@/lib/locale'
import { LANGUAGES, type Lang } from '@/lib/i18n'

type Option = { value: string; label: string; hint?: string }

const triggerClass =
  'flex w-full items-center justify-between gap-2 rounded-[10px] border border-[#E8ECF0] bg-white h-10 px-3 text-sm text-left transition-colors hover:border-[#0F6E56]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6E56]/30 disabled:opacity-50'

/** Searchable single-choice list (Popover + cmdk). Search matches label, hint and code. */
export function SearchPicker({
  value, options, onChange, disabled, id,
}: {
  value: string
  options: Option[]
  onChange: (value: string) => void
  disabled?: boolean
  id?: string
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const current = options.find((o) => o.value === value)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger id={id} disabled={disabled} className={triggerClass}>
        <span className={cn('truncate', !current && 'text-muted-foreground')}>
          {current ? current.label : value || t('locale.select')}
        </span>
        <ChevronsUpDown className="w-4 h-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <Command>
          <CommandInput placeholder={t('locale.search')} />
          <CommandList>
            <CommandEmpty>{t('locale.noResults')}</CommandEmpty>
            {options.map((o) => (
              <CommandItem
                key={o.value}
                value={`${o.value} ${o.label} ${o.hint ?? ''}`}
                onSelect={() => { onChange(o.value); setOpen(false) }}
              >
                <span className="truncate">{o.label}</span>
                {o.hint && <span className="ml-auto text-xs text-muted-foreground shrink-0">{o.hint}</span>}
                {o.value === value && <Check className="w-3.5 h-3.5 text-[#0F6E56] shrink-0" />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function CountryPicker({ value, onChange, lang, disabled }: { value: string; onChange: (v: string) => void; lang: Lang; disabled?: boolean }) {
  const options = useMemo(() => {
    const codes = value && !KNOWN_COUNTRIES.includes(value) ? [...KNOWN_COUNTRIES, value] : KNOWN_COUNTRIES
    return codes
      .map((c) => ({ value: c, label: countryName(c, lang), hint: c }))
      .sort((a, b) => a.label.localeCompare(b.label, lang))
  }, [value, lang])
  return <SearchPicker value={value} options={options} onChange={onChange} disabled={disabled} />
}

export function CurrencyPicker({ value, onChange, lang, disabled }: { value: string; onChange: (v: string) => void; lang: Lang; disabled?: boolean }) {
  const options = useMemo(() => {
    const codes = allCurrencies()
    if (value && !codes.includes(value)) codes.push(value)
    // "EUR — euro"
    return codes.map((c) => ({ value: c, label: `${c} — ${currencyName(c, lang)}` }))
  }, [value, lang])
  return <SearchPicker value={value} options={options} onChange={onChange} disabled={disabled} />
}

export function TimeZonePicker({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const options = useMemo(() => {
    const zones = allTimeZones()
    if (value && !zones.includes(value)) zones.push(value)
    return zones.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))
  }, [value])
  return <SearchPicker value={value} options={options} onChange={onChange} disabled={disabled} />
}

export function LanguagePicker({ value, onChange, disabled }: { value: Lang; onChange: (v: Lang) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {LANGUAGES.map(({ value: v, label, flag }) => (
        <button
          key={v}
          type="button"
          disabled={disabled}
          onClick={() => onChange(v)}
          className={cn(
            'flex items-center justify-center gap-2 h-10 rounded-[10px] border-2 text-sm font-medium transition-all duration-200 disabled:opacity-50',
            value === v
              ? 'border-[#0F6E56] bg-[#0F6E56]/5 text-[#0F6E56]'
              : 'border-[#E8ECF0] text-[#475569] hover:border-[#0F6E56]/30',
          )}
        >
          <span className="text-base">{flag}</span>
          {label}
        </button>
      ))}
    </div>
  )
}

/**
 * Country + currency + time zone. Choosing a country fills its currency and
 * main zone (both stay editable) and reports its suggested UI language.
 */
export function RegionFields({
  value, onChange, lang, onSuggestLang, disabled,
}: {
  value: PropertyLocale
  onChange: (next: PropertyLocale) => void
  lang: Lang
  onSuggestLang?: (lang: string) => void
  disabled?: boolean
}) {
  const t = useT()
  const label = 'text-[13px] font-medium text-[#475569]'
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className={label}>{t('locale.country')}</p>
        <CountryPicker
          value={value.country}
          lang={lang}
          disabled={disabled}
          onChange={(country) => {
            const d = countryDefaults(country)
            onChange({ country, currency: d.currency, timezone: d.timezone })
            onSuggestLang?.(d.lang)
          }}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <p className={label}>{t('locale.currency')}</p>
          <CurrencyPicker value={value.currency} lang={lang} disabled={disabled} onChange={(currency) => onChange({ ...value, currency })} />
        </div>
        <div className="space-y-1.5">
          <p className={label}>{t('locale.timezone')}</p>
          <TimeZonePicker value={value.timezone} disabled={disabled} onChange={(timezone) => onChange({ ...value, timezone })} />
        </div>
      </div>
    </div>
  )
}
