import { describe, it, expect } from 'vitest'
import { buildWhatsAppLink } from '@/lib/whatsapp/templates'

describe('buildWhatsAppLink — wa.me deep links', () => {
  it('keeps a full international number intact', () => {
    expect(buildWhatsAppLink('+212612345678', 'Salut')).toBe(
      'https://wa.me/212612345678?text=Salut',
    )
  })

  it('strips spaces, dashes and parentheses', () => {
    expect(buildWhatsAppLink('+212 6-12 (34) 56 78', 'ok')).toBe(
      'https://wa.me/212612345678?text=ok',
    )
  })

  it('strips the international "00" dial prefix (wa.me rejects leading zeros)', () => {
    expect(buildWhatsAppLink('00212612345678', 'ok')).toBe(
      'https://wa.me/212612345678?text=ok',
    )
  })

  it('URL-encodes the message', () => {
    const link = buildWhatsAppLink('+212612345678', 'Bienvenue à *Auberge Atlas* & bon séjour!')
    expect(link).toBe(
      `https://wa.me/212612345678?text=${encodeURIComponent('Bienvenue à *Auberge Atlas* & bon séjour!')}`,
    )
    expect(link).not.toContain(' ')
    expect(link).not.toContain('&text')
  })
})

describe('payment_reminder', () => {
  it('formats the amount and adds invoice number + RIB when known', async () => {
    const { WHATSAPP_TEMPLATES } = await import('@/lib/whatsapp/templates')
    const plain = WHATSAPP_TEMPLATES.payment_reminder.fr({ first_name: 'Hans' }, 1250.5)
    expect(plain).toContain('*1 250,50 MAD*')
    expect(plain).not.toContain('Facture')
    const full = WHATSAPP_TEMPLATES.payment_reminder.fr({ first_name: 'Hans' }, 300, {
      propertyName: 'Auberge Atlas', invoiceNumber: 'F-2026-0007', bankDetails: 'CIH · RIB 230 010 1234',
    })
    expect(full).toContain('à *Auberge Atlas*')
    expect(full).toContain('Facture N° *F-2026-0007*')
    expect(full).toContain('CIH · RIB 230 010 1234')
  })
})

describe('templates follow the property currency and language', () => {
  it('payment_reminder prints the property currency (ISO code, plain spaces)', async () => {
    const { WHATSAPP_TEMPLATES } = await import('@/lib/whatsapp/templates')
    expect(WHATSAPP_TEMPLATES.payment_reminder.en({ first_name: 'Ana' }, 45.5, { currency: 'EUR' })).toContain('*45.50 EUR*')
    const es = WHATSAPP_TEMPLATES.payment_reminder.es({ first_name: 'Ana' }, 80, { currency: 'PEN', propertyName: 'Casa Lima' })
    expect(es).toContain('Hola Ana')
    expect(es).toContain('*80,00 PEN*')
    expect(es).toContain('en *Casa Lima*')
    expect(es).not.toMatch(/[  ]/)
  })

  it('every template has fr, en and es', async () => {
    const { WHATSAPP_TEMPLATES } = await import('@/lib/whatsapp/templates')
    for (const tpl of Object.values(WHATSAPP_TEMPLATES)) {
      expect(Object.keys(tpl)).toEqual(expect.arrayContaining(['fr', 'en', 'es']))
    }
  })

  it('welcome prints the check-out calendar date without a timezone shift', async () => {
    const { WHATSAPP_TEMPLATES } = await import('@/lib/whatsapp/templates')
    const g = { first_name: 'Ana' } as Parameters<typeof WHATSAPP_TEMPLATES.welcome.es>[0]
    const b = { check_out_date: '2026-03-01' } as Parameters<typeof WHATSAPP_TEMPLATES.welcome.es>[2]
    const p = { name: 'Casa', wifi_password: 'x', check_out_time: '11:00' }
    expect(WHATSAPP_TEMPLATES.welcome.es(g, p, b)).toContain('*1/3*')
    expect(WHATSAPP_TEMPLATES.welcome.en(g, p, b)).toContain('*01/03*')
    expect(WHATSAPP_TEMPLATES.welcome.fr(g, p, b)).toContain('*01/03*')
  })

  it('activity announcement uses the property currency and language', async () => {
    const { ACTIVITY_TEMPLATES } = await import('@/lib/whatsapp/templates')
    const msg = ACTIVITY_TEMPLATES.en({ kind: 'new', title: 'Surf', date: '2026-12-05', time: '09:30:00', price: 25, currency: 'NZD' })
    expect(msg).toContain('*Surf*')
    expect(msg).toContain('Saturday 5 December')
    expect(msg).toContain('09:30')
    expect(msg).toContain('25.00 NZD')
    expect(ACTIVITY_TEMPLATES.fr({ kind: 'reminder', title: 'Tajine', date: '2026-12-05', time: '20:00', price: null, currency: 'MAD' })).toContain('Gratuit')
  })
})
