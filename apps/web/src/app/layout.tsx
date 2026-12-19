import type { Metadata } from 'next';
import './globals.css';
import 'leaflet/dist/leaflet.css';
import { Providers } from '@/components/providers';

export const metadata: Metadata = { title: 'PropertySphere — Listings, Rentals & Facility Management', description: 'Property listings, rental lifecycle and facility management platform' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:p-2">Skip to content</a><Providers>{children}</Providers></body></html>;
}
