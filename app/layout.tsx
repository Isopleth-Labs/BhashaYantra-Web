import type { Metadata } from 'next';
import { Archivo_Black, Cormorant_Garamond, Noto_Serif_Devanagari, Source_Sans_3, Source_Serif_4 } from 'next/font/google';
import 'locomotive-scroll/locomotive-scroll.css';
import './scrollcraft-engine.css';
import './globals.css';
import './enhancements.css';

const display = Cormorant_Garamond({ variable: '--font-display', subsets: ['latin'], weight: ['400', '500', '600', '700'] });
const echo = Archivo_Black({ variable: '--font-echo', subsets: ['latin'], weight: '400' });
const body = Source_Serif_4({ variable: '--font-body', subsets: ['latin'] });
const ui = Source_Sans_3({ variable: '--font-ui', subsets: ['latin'] });
const devanagari = Noto_Serif_Devanagari({ variable: '--font-devanagari', subsets: ['devanagari'], weight: ['400', '600', '700'] });

export const metadata: Metadata = {
  title: 'BhashaYantra - Type. Learn. Compete.',
  description: 'A Windows-first Indian language typing, exam practice, stenography and multilingual skill platform by Isopleth Labs.',
  applicationName: 'BhashaYantra',
  keywords: ['Hindi typing', 'English typing', 'KrutiDev', 'typing test', 'stenography', 'multilingual typing'],
  icons: { icon: '/bhashayantra-medallion-64.png', apple: '/bhashayantra-medallion.lossless.webp' },
  openGraph: {
    title: 'BhashaYantra - Type. Learn. Compete.',
    description: 'Professional typing, multilingual speed practice and keyboard-powered learning from Isopleth Labs.',
    type: 'website',
    images: ['/bhashayantra-medallion.png'],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body className={`${display.variable} ${echo.variable} ${body.variable} ${ui.variable} ${devanagari.variable}`}><a className="skip-link" href="#main-content">Skip to main content</a>{children}</body></html>;
}
