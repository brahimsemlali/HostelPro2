import type { Guest, Booking, Property, Payment, BookingExtra } from '@/types'
import type { Lang } from '@/lib/i18n'
import { netReceived } from '@/lib/money'
import { formatMoneyPdf, intlLocale, DEFAULT_CURRENCY } from '@/lib/locale'
import { DEFAULT_TZ, safeTimeZone, todayISO, dateOfInstant, formatISODate } from '@/lib/dates'

// Receipt labels. Moroccan properties keep the French receipt they always had;
// elsewhere the receipt follows the user's UI language.
const LABELS = {
  fr: {
    receipt: 'REÇU', date: 'Date', tel: 'Tél', client: 'CLIENT', stay: 'DÉTAILS DU SÉJOUR', bed: 'Lit',
    arrival: 'Arrivée', departure: 'Départ', duration: 'Durée', night: 'nuit', nights: 'nuits',
    description: 'Description', qty: 'Qté', unitPrice: 'Prix unitaire', total: 'Total',
    accommodation: 'Hébergement', extras: 'Suppléments', subtotal: 'Sous-total', paid: 'Montant payé',
    settled: 'SOLDE (Réglé)', due: 'SOLDE DÛ', paymentsDetail: 'Détail des paiements:', ref: 'Réf',
    refund: 'Remboursement', thanks: 'Merci pour votre séjour !', file: 'recu',
    methods: { cash: 'Espèces', virement: 'Virement bancaire', cmi: 'CMI / TPE', wave: 'Wave', other: 'Autre' } as Record<string, string>,
  },
  en: {
    receipt: 'RECEIPT', date: 'Date', tel: 'Tel', client: 'GUEST', stay: 'STAY DETAILS', bed: 'Bed',
    arrival: 'Arrival', departure: 'Departure', duration: 'Length', night: 'night', nights: 'nights',
    description: 'Description', qty: 'Qty', unitPrice: 'Unit price', total: 'Total',
    accommodation: 'Accommodation', extras: 'Extras', subtotal: 'Subtotal', paid: 'Amount paid',
    settled: 'BALANCE (Paid)', due: 'BALANCE DUE', paymentsDetail: 'Payment details:', ref: 'Ref',
    refund: 'Refund', thanks: 'Thank you for your stay!', file: 'receipt',
    methods: { cash: 'Cash', virement: 'Bank transfer', cmi: 'Card (CMI)', wave: 'Wave', other: 'Other' } as Record<string, string>,
  },
  es: {
    receipt: 'RECIBO', date: 'Fecha', tel: 'Tel', client: 'HUÉSPED', stay: 'DETALLES DE LA ESTANCIA', bed: 'Cama',
    arrival: 'Llegada', departure: 'Salida', duration: 'Duración', night: 'noche', nights: 'noches',
    description: 'Descripción', qty: 'Cant.', unitPrice: 'Precio unitario', total: 'Total',
    accommodation: 'Alojamiento', extras: 'Extras', subtotal: 'Subtotal', paid: 'Importe pagado',
    settled: 'SALDO (Pagado)', due: 'SALDO PENDIENTE', paymentsDetail: 'Detalle de pagos:', ref: 'Ref',
    refund: 'Reembolso', thanks: '¡Gracias por su estancia!', file: 'recibo',
    methods: { cash: 'Efectivo', virement: 'Transferencia', cmi: 'Tarjeta (CMI)', wave: 'Wave', other: 'Otro' } as Record<string, string>,
  },
}

/**
 * Guest receipt. Money is printed in `property.currency` (ISO code, no symbol:
 * jsPDF's Helvetica cannot draw most symbols) and dates in `property.timezone`
 * (falls back to MAD / Africa/Casablanca for rows without them).
 * `lang` is the user's UI language; Moroccan properties always get French.
 */
export async function generateInvoice(
  guest: Guest,
  booking: Booking & { bed?: { name: string; room?: { name: string } | null } | null },
  property: Property,
  payments: Payment[],
  invoiceNumber?: string,
  extras?: BookingExtra[],
  lang?: Lang,
): Promise<void> {
  const { default: jsPDF } = await import('jspdf')

  const currency = property.currency || DEFAULT_CURRENCY
  const tz = safeTimeZone(property.timezone ?? DEFAULT_TZ)
  const labelLang: Lang = (property.country ?? 'MA') === 'MA' ? 'fr' : (lang ?? 'fr')
  const L = LABELS[labelLang]
  const locale = intlLocale(labelLang)
  const money = (n: number) => formatMoneyPdf(n, currency, labelLang)
  const fmtDate = (iso: string) => formatISODate(iso.slice(0, 10), { day: '2-digit', month: '2-digit', year: 'numeric' }, locale)
  const today = todayISO(tz)

  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = 210
  const margin = 14
  const rightCol = W - margin

  const extrasTotal = extras?.reduce((s, e) => s + e.quantity * e.unit_price, 0) ?? 0
  const grandTotal = booking.total_price + extrasTotal
  // Only completed payments are money received; pending/failed rows are not
  // shown to the guest or counted toward the balance.
  const settled = payments.filter((p) => !p.status || p.status === 'completed')
  const totalPaid = netReceived(settled)
  const balance = grandTotal - totalPaid
  const invoiceNum = invoiceNumber ?? `INV-${today.slice(0, 4)}-${booking.id.slice(0, 6).toUpperCase()}`

  // ── Header band ──────────────────────────────────────────────
  doc.setFillColor(15, 110, 86) // teal
  doc.rect(0, 0, W, 38, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFontSize(20)
  doc.setFont('helvetica', 'bold')
  doc.text(property.name, margin, 16)

  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  const propLines = [
    property.address ?? '',
    property.city ?? '',
    property.phone ? `${L.tel}: ${property.phone}` : '',
    property.email ?? '',
  ].filter(Boolean)
  doc.text(propLines.join('  ·  '), margin, 24)

  doc.setFontSize(18)
  doc.setFont('helvetica', 'bold')
  doc.text(L.receipt, rightCol, 16, { align: 'right' })
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text(`N° ${invoiceNum}`, rightCol, 24, { align: 'right' })
  doc.text(`${L.date}: ${fmtDate(today)}`, rightCol, 30, { align: 'right' })

  // ── Billing info ─────────────────────────────────────────────
  doc.setTextColor(0, 0, 0)
  let y = 50

  doc.setFillColor(245, 247, 246)
  doc.roundedRect(margin, y, 85, 36, 3, 3, 'F')
  doc.setFontSize(8)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(100, 100, 100)
  doc.text(L.client, margin + 4, y + 7)
  doc.setTextColor(0, 0, 0)
  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.text(`${guest.first_name} ${guest.last_name.toUpperCase()}`, margin + 4, y + 16)
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(80, 80, 80)
  if (guest.document_number) doc.text(`${guest.document_type?.toUpperCase()} ${guest.document_number}`, margin + 4, y + 23)
  if (guest.nationality) doc.text(guest.nationality, margin + 4, y + 30)

  // Stay summary box
  doc.setFillColor(245, 247, 246)
  doc.roundedRect(W - margin - 85, y, 85, 36, 3, 3, 'F')
  doc.setFontSize(8)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(100, 100, 100)
  doc.text(L.stay, W - margin - 81, y + 7)
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(0, 0, 0)

  const bed = booking.bed
  const bedLabel = bed ? `${bed.room?.name ?? ''} - ${bed.name}` : '-'
  doc.text(`${L.bed}: ${bedLabel}`, W - margin - 81, y + 16)
  doc.text(`${L.arrival}: ${fmtDate(booking.check_in_date)}`, W - margin - 81, y + 22)
  doc.text(`${L.departure}: ${fmtDate(booking.check_out_date)}`, W - margin - 81, y + 28)
  doc.text(`${L.duration}: ${booking.nights} ${(booking.nights ?? 0) > 1 ? L.nights : L.night}`, W - margin - 81, y + 34)

  // ── Line items ────────────────────────────────────────────────
  y += 46

  // Header row
  doc.setFillColor(15, 110, 86)
  doc.rect(margin, y, W - 2 * margin, 8, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(9)
  doc.setFont('helvetica', 'bold')
  doc.text(L.description, margin + 3, y + 5.5)
  doc.text(L.qty, 130, y + 5.5, { align: 'center' })
  doc.text(L.unitPrice, 158, y + 5.5, { align: 'center' })
  doc.text(L.total, rightCol - 2, y + 5.5, { align: 'right' })

  y += 8
  doc.setTextColor(0, 0, 0)
  doc.setFont('helvetica', 'normal')

  // Accommodation line
  doc.setFillColor(250, 250, 250)
  doc.rect(margin, y, W - 2 * margin, 9, 'F')
  doc.setFontSize(9)
  const pricePerNight = (booking.nights ?? 1) > 0 ? booking.total_price / (booking.nights ?? 1) : booking.total_price
  doc.text(`${L.accommodation} - ${bedLabel}`, margin + 3, y + 6)
  doc.text(`${booking.nights}`, 130, y + 6, { align: 'center' })
  doc.text(money(pricePerNight), 158, y + 6, { align: 'center' })
  doc.text(money(booking.total_price), rightCol - 2, y + 6, { align: 'right' })

  y += 9

  // Extras line items
  if (extras && extras.length > 0) {
    extras.forEach((extra, i) => {
      doc.setFillColor(i % 2 === 0 ? 245 : 255, i % 2 === 0 ? 247 : 255, i % 2 === 0 ? 246 : 255)
      doc.rect(margin, y, W - 2 * margin, 9, 'F')
      doc.setFontSize(9)
      doc.setTextColor(0, 0, 0)
      doc.text(extra.name, margin + 3, y + 6)
      doc.text(`${extra.quantity}`, 130, y + 6, { align: 'center' })
      doc.text(money(extra.unit_price), 158, y + 6, { align: 'center' })
      doc.text(money(extra.quantity * extra.unit_price), rightCol - 2, y + 6, { align: 'right' })
      y += 9
    })
  }

  // ── Totals ────────────────────────────────────────────────────
  y += 4
  doc.setDrawColor(220, 220, 220)
  doc.line(margin, y, rightCol, y)
  y += 5

  const totalsX = 140
  const totalsW = rightCol - totalsX

  const addTotalRow = (label: string, value: string, bold = false, color?: [number, number, number]) => {
    if (bold) doc.setFont('helvetica', 'bold')
    else doc.setFont('helvetica', 'normal')
    if (color) doc.setTextColor(...color)
    else doc.setTextColor(0, 0, 0)
    doc.setFontSize(bold ? 10 : 9)
    doc.text(label, totalsX, y)
    doc.text(value, rightCol - 2, y, { align: 'right' })
    y += 6
  }

  addTotalRow(L.accommodation, money(booking.total_price))
  if (extrasTotal > 0) addTotalRow(L.extras, money(extrasTotal))
  if (extrasTotal > 0) addTotalRow(L.subtotal, money(grandTotal), false, [0, 0, 0])
  addTotalRow(L.paid, money(totalPaid), false, [15, 110, 86])
  y += 1
  doc.setDrawColor(200, 200, 200)
  doc.line(totalsX, y, rightCol, y)
  y += 4
  addTotalRow(
    balance <= 0 ? L.settled : L.due,
    balance <= 0 ? money(0) : money(balance),
    true,
    balance <= 0 ? [15, 110, 86] : [200, 50, 50]
  )

  // ── Payments detail ───────────────────────────────────────────
  if (settled.length > 0) {
    y += 8
    doc.setTextColor(0, 0, 0)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text(L.paymentsDetail, margin, y)
    y += 5

    const methodLabels = L.methods

    settled.forEach((p) => {
      doc.setFont('helvetica', 'normal')
      doc.setTextColor(80, 80, 80)
      doc.setFontSize(8.5)
      const dateStr = fmtDate(dateOfInstant(p.payment_date, tz))
      const ref = p.reference ? ` (${L.ref}: ${p.reference})` : ''
      const label = p.type === 'refund' ? `${L.refund} - ` : ''
      doc.text(`${label}${methodLabels[p.method] ?? p.method}${ref} - ${dateStr}`, margin + 3, y)
      doc.text(`${p.type === 'refund' ? '-' : ''}${money(p.amount)}`, rightCol - 2, y, { align: 'right' })
      y += 5
    })
  }

  // ── Footer ────────────────────────────────────────────────────
  const footerY = 270
  doc.setFillColor(15, 110, 86)
  doc.rect(0, footerY, W, 27, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.text(L.thanks, W / 2, footerY + 9, { align: 'center' })
  doc.setFontSize(8)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(200, 240, 230)
  const contactLine = [property.phone, property.email].filter(Boolean).join('  ·  ')
  if (contactLine) doc.text(contactLine, W / 2, footerY + 17, { align: 'center' })

  doc.save(`${L.file}-${guest.last_name.toLowerCase()}-${booking.id.slice(0, 6)}.pdf`)
}
