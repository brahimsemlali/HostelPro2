import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Essai gratuit 14 jours — Sweet Reservation | Logiciel de gestion pour hostel',
  description: 'Créez votre compte Sweet Reservation gratuitement. Gérez votre hostel : check-in 60s, fiches de police PDF, WhatsApp, paiements dans votre devise. Sans carte bancaire.',
  keywords: [
    'essai gratuit logiciel hostel maroc',
    'inscription sweet reservation',
    'logiciel hostel gratuit maroc',
    'démo pms hostel maroc',
    'créer compte gestion auberge',
    'tester logiciel hostel maroc',
    'logiciel gestion hostel',
    'hostel management software',
  ],
  alternates: { canonical: 'https://www.sweetreservation.com/register' },
  openGraph: {
    title: 'Essai gratuit 14 jours — Sweet Reservation',
    description: 'Gérez votre hostel. Check-in 60s · Fiches de police · WhatsApp · Votre devise. Sans carte bancaire.',
    url: 'https://www.sweetreservation.com/register',
    siteName: 'Sweet Reservation',
    locale: 'fr_FR',
    type: 'website',
  },
  robots: { index: true, follow: true },
}

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
