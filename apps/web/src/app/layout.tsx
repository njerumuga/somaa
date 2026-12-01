import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Somaa | All-in-One School ERP & Website Platform for Kenya',
  description:
    'Multi-tenant Kenyan School ERP with M-Pesa fee reconciliation, CBC grading, No-Code websites, and WhatsApp parent engagement.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-somaa-surface text-somaa-secondary antialiased">
        {children}
      </body>
    </html>
  );
}
