// app/layout.tsx
import { Inter } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from './context/ThemeContext';
import LoaderProvider from './providers/LoaderProvider';
import PushNotificationProvider from '@/components/PushNotificationProvider';
import VersionUpdater from '@/components/VersionUpdater';
import GestorDeActualizaciones from '../components/GestorDeActualizaciones';
import Navbar from '../components/Navbar';
import StatusBar from '../components/StatusBar';
import ActiveOrderFloating from '@/components/ActiveOrderFloating';
import Footer from '../components/Footer';
import AppInitializer from '../components/AppInitializer';
import { Toaster } from 'react-hot-toast';
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import BotonesFlotantes from '@/components/BotonesFlotantes';

export { metadata, viewport } from './metadata';

const inter = Inter({
  subsets: ["latin"],
  display: 'swap',
  preload: false,
});

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className="scroll-smooth" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <link
          rel="preload"
          href="/fonts/Simpsonfont.ttf"
          as="font"
          type="font/ttf"
          crossOrigin="anonymous"
        />
      </head>
      <body className={`${inter.className} bg-[#F7F7F8] dark:bg-[#0F0F11] text-zinc-900 dark:text-zinc-100 antialiased selection:bg-[#FFBC0D]/30 selection:text-zinc-950`}>

        <ThemeProvider>
          <LoaderProvider>
            <PushNotificationProvider>

              <AppInitializer />
              <VersionUpdater />
              <GestorDeActualizaciones />
              <Navbar />
              <ActiveOrderFloating />

              <main className="min-h-[calc(100vh-64px)] bg-[#F7F7F8] dark:bg-[#0F0F11] relative z-10">
                {children}
              </main>

              <Footer />
              <StatusBar />

              <div className="fixed bottom-0 right-0 w-[40vw] h-[40vw] bg-[#FFBC0D]/5 -z-10 rounded-full blur-[90px] pointer-events-none" />
              <div className="fixed top-20 left-0 w-[30vw] h-[30vw] bg-[#DA291C]/5 -z-10 rounded-full blur-[70px] pointer-events-none" />

              <Toaster
                position="top-center"
                toastOptions={{
                  duration: 4000,
                  style: {
                    background: '#18181B',
                    color: '#FAFAFA',
                    border: '1px solid rgba(255, 188, 13, 0.45)',
                    borderRadius: '14px',
                    padding: '14px 16px',
                    fontFamily: 'inherit',
                    maxWidth: '400px',
                  },
                  success: { style: { borderColor: '#22c55e' }, icon: '✅' },
                  error: { style: { borderColor: '#ef4444' }, icon: '❌' },
                }}
              />

              <Analytics debug={false} />
              <SpeedInsights debug={false} />

            </PushNotificationProvider>

            <BotonesFlotantes />

          </LoaderProvider>
        </ThemeProvider>

      </body>
    </html>
  );
}