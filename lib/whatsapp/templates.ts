import type { Guest, Property, Booking } from '@/types'
import { formatISODate } from '@/lib/dates'
import { formatMoneyPdf, intlLocale, DEFAULT_CURRENCY } from '@/lib/locale'

export type PaymentReminderDetails = {
  propertyName?: string | null
  invoiceNumber?: string | null
  /** RIB / bank name from Paramètres → Facturation. */
  bankDetails?: string | null
  /** Property currency (ISO 4217). Defaults to MAD for older callers. */
  currency?: string | null
}

type TemplateProp = Pick<Property, 'name' | 'wifi_password' | 'check_out_time'>

// check_out_date is a calendar date ('YYYY-MM-DD'): format it as such, never
// through new Date(), which shifts it a day in zones west of UTC.
const dayMonth = (iso: string, lang: string) => formatISODate(iso.slice(0, 10), { day: '2-digit', month: '2-digit' }, intlLocale(lang))

// WhatsApp renders any Unicode, but plain spaces + ISO code keep the amount
// unambiguous for the guest ("1 250,50 MAD", "45.50 EUR").
const amountText = (amount: number, currency: string | null | undefined, lang: string) =>
  formatMoneyPdf(amount, currency || DEFAULT_CURRENCY, lang)

function paymentReminder(lang: 'fr' | 'en' | 'es') {
  const L = {
    fr: {
      hello: 'Bonjour', due: (a: string, at: string) => `Nous vous rappelons qu'un solde de *${a}* est dû pour votre séjour${at}.`,
      at: (n: string) => ` à *${n}*`, invoice: 'Facture N°', wire: 'Virement possible :',
      orDesk: 'Vous pouvez aussi régler à la réception (espèces ou carte). Merci ! 🙏',
      contact: 'Merci de nous contacter pour régler ce montant. 🙏',
    },
    en: {
      hello: 'Hello', due: (a: string, at: string) => `This is a reminder that a balance of *${a}* is due for your stay${at}.`,
      at: (n: string) => ` at *${n}*`, invoice: 'Invoice No.', wire: 'Bank transfer:',
      orDesk: 'You can also pay at reception (cash or card). Thank you! 🙏',
      contact: 'Please contact us to settle this amount. 🙏',
    },
    es: {
      hello: 'Hola', due: (a: string, at: string) => `Le recordamos que queda un saldo de *${a}* pendiente por su estancia${at}.`,
      at: (n: string) => ` en *${n}*`, invoice: 'Factura N.º', wire: 'Transferencia bancaria:',
      orDesk: 'También puede pagar en recepción (efectivo o tarjeta). ¡Gracias! 🙏',
      contact: 'Por favor, contáctenos para saldar este importe. 🙏',
    },
  }[lang]
  return (g: Pick<Guest, 'first_name'>, amount: number, details?: PaymentReminderDetails) => {
    const lines = [
      `${L.hello} ${g.first_name} 👋`,
      '',
      L.due(amountText(amount, details?.currency, lang), details?.propertyName ? L.at(details.propertyName) : ''),
    ]
    if (details?.invoiceNumber) lines.push('', `🧾 ${L.invoice} *${details.invoiceNumber}*`)
    if (details?.bankDetails) lines.push('', `🏦 ${L.wire}`, details.bankDetails)
    lines.push('', details?.bankDetails ? L.orDesk : L.contact)
    return lines.join('\n')
  }
}

export const WHATSAPP_TEMPLATES = {
  welcome: {
    fr: (g: Guest, p: TemplateProp, b: Booking) =>
      `Bienvenue ${g.first_name}! 🏠 Vous êtes bien enregistré(e) à *${p.name}*.\n\n📶 WiFi: *${p.wifi_password ?? 'Voir réception'}*\n🕐 Checkout: *${dayMonth(b.check_out_date, 'fr')}* avant *${p.check_out_time}*\n\nBon séjour! 😊`,
    ar: (g: Guest, p: TemplateProp, b: Booking) =>
      `مرحبا ${g.first_name}! 🏠 تم تسجيلك في *${p.name}*.\n\n📶 الواي فاي: *${p.wifi_password ?? 'انظر الاستقبال'}*\n🕐 المغادرة: *${dayMonth(b.check_out_date, 'fr')}* قبل *${p.check_out_time}*\n\nأتمنى لك إقامة طيبة! 😊`,
    en: (g: Guest, p: TemplateProp, b: Booking) =>
      `Welcome ${g.first_name}! 🏠 You're checked in at *${p.name}*.\n\n📶 WiFi: *${p.wifi_password ?? 'Ask at reception'}*\n🕑 Checkout: *${dayMonth(b.check_out_date, 'en')}* before *${p.check_out_time}*\n\nEnjoy your stay! 😊`,
    es: (g: Guest, p: TemplateProp, b: Booking) =>
      `¡Bienvenido/a ${g.first_name}! 🏠 Ya está registrado/a en *${p.name}*.\n\n📶 WiFi: *${p.wifi_password ?? 'Pregunte en recepción'}*\n🕑 Salida: *${dayMonth(b.check_out_date, 'es')}* antes de las *${p.check_out_time}*\n\n¡Disfrute de su estancia! 😊`,
  },
  payment_reminder: {
    fr: paymentReminder('fr'),
    en: paymentReminder('en'),
    es: paymentReminder('es'),
  },
  checkout_reminder: {
    fr: (g: Pick<Guest, 'first_name'>, p: Pick<Property, 'check_out_time'>) =>
      `Bonjour ${g.first_name}! ☀️\n\nRappel: votre checkout est aujourd'hui avant *${p.check_out_time}*.\n\nNous espérons que votre séjour était agréable!`,
    en: (g: Pick<Guest, 'first_name'>, p: Pick<Property, 'check_out_time'>) =>
      `Hello ${g.first_name}! ☀️\n\nReminder: your checkout is today before *${p.check_out_time}*.\n\nWe hope you enjoyed your stay!`,
    es: (g: Pick<Guest, 'first_name'>, p: Pick<Property, 'check_out_time'>) =>
      `¡Hola ${g.first_name}! ☀️\n\nRecordatorio: su salida es hoy antes de las *${p.check_out_time}*.\n\n¡Esperamos que haya disfrutado de su estancia!`,
  },
  review_request: {
    fr: (g: Pick<Guest, 'first_name'>, p: Pick<Property, 'name'>) =>
      `Merci ${g.first_name} d'avoir séjourné chez *${p.name}*! 🙏\n\nVotre avis nous aide énormément. Auriez-vous 2 minutes pour laisser un commentaire sur Booking.com ou Google?\n\nÀ bientôt! 🌟`,
    en: (g: Pick<Guest, 'first_name'>, p: Pick<Property, 'name'>) =>
      `Thank you ${g.first_name} for staying at *${p.name}*! 🙏\n\nYour review helps us a lot. Could you spare 2 minutes to leave one on Booking.com or Google?\n\nSee you soon! 🌟`,
    es: (g: Pick<Guest, 'first_name'>, p: Pick<Property, 'name'>) =>
      `¡Gracias ${g.first_name} por alojarse en *${p.name}*! 🙏\n\nSu opinión nos ayuda muchísimo. ¿Tendría 2 minutos para dejar un comentario en Booking.com o Google?\n\n¡Hasta pronto! 🌟`,
  },
  pre_checkin: {
    fr: (g: Pick<Guest, 'first_name'>, p: Pick<Property, 'name'>, checkInDate: string, formUrl: string) =>
      `Bonjour ${g.first_name} ! 👋\n\nVotre réservation à *${p.name}* est confirmée pour le *${checkInDate}*.\n\nPour accélérer votre arrivée, remplissez ce formulaire :\n${formUrl}\n\nÀ bientôt ! 🏠`,
    en: (g: Pick<Guest, 'first_name'>, p: Pick<Property, 'name'>, checkInDate: string, formUrl: string) =>
      `Hi ${g.first_name}! 👋\n\nYour reservation at *${p.name}* is confirmed for *${checkInDate}*.\n\nTo speed up your check-in, fill out this form:\n${formUrl}\n\nSee you soon! 🏠`,
    es: (g: Pick<Guest, 'first_name'>, p: Pick<Property, 'name'>, checkInDate: string, formUrl: string) =>
      `¡Hola ${g.first_name}! 👋\n\nSu reserva en *${p.name}* está confirmada para el *${checkInDate}*.\n\nPara agilizar su llegada, complete este formulario:\n${formUrl}\n\n¡Hasta pronto! 🏠`,
  },
}

export type ActivityAnnouncement = {
  kind: 'new' | 'reminder'
  title: string
  /** Calendar date 'YYYY-MM-DD'. */
  date: string
  /** 'HH:MM[:SS]' wall-clock time at the property. */
  time: string
  /** null = free activity. */
  price: number | null
  currency: string
  description?: string | null
}

function activityMessage(lang: 'fr' | 'en' | 'es') {
  const L = {
    fr: { new: 'Nouvelle activité', reminder: 'Rappel activité', date: 'Date', time: 'Heure', price: 'Prix', free: 'Gratuit !', outro: 'Nous espérons vous y voir ! 👋' },
    en: { new: 'New activity', reminder: 'Activity reminder', date: 'Date', time: 'Time', price: 'Price', free: 'Free!', outro: 'We hope to see you there! 👋' },
    es: { new: 'Nueva actividad', reminder: 'Recordatorio de actividad', date: 'Fecha', time: 'Hora', price: 'Precio', free: '¡Gratis!', outro: '¡Esperamos verle allí! 👋' },
  }[lang]
  return (a: ActivityAnnouncement) => {
    const date = formatISODate(a.date.slice(0, 10), { weekday: 'long', day: 'numeric', month: 'long' }, intlLocale(lang))
    const price = a.price != null && a.price > 0 ? `💰 ${L.price}: ${amountText(a.price, a.currency, lang)}` : `🆓 ${L.free}`
    return `🎉 ${a.kind === 'new' ? L.new : L.reminder}: *${a.title}* !\n\n📅 ${L.date}: ${date}\n🕒 ${L.time}: ${a.time.slice(0, 5)}\n${price}\n\n${a.description ? `${a.description}\n\n` : ''}${L.outro}`
  }
}

export const ACTIVITY_TEMPLATES = {
  fr: activityMessage('fr'),
  en: activityMessage('en'),
  es: activityMessage('es'),
}

export function buildWhatsAppLink(phone: string, message: string): string {
  // wa.me requires the full international number WITHOUT leading zeros or
  // the "00" dial prefix — "00212612345678" must become "212612345678".
  const cleaned = phone.replace(/\D/g, '').replace(/^0+/, '')
  const encoded = encodeURIComponent(message)
  return `https://wa.me/${cleaned}?text=${encoded}`
}
