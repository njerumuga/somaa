import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Somaa | All-in-One School ERP & Website Platform for Kenya',
  description:
    'Multi-tenant Kenyan School ERP with M-Pesa fee reconciliation, CBC grading, No-Code websites, and WhatsApp parent engagement.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#065F46',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased selection:bg-emerald-100 selection:text-[#065F46]">
        {children}
      </body>
    </html>
  );
}
