export const dynamic = 'force-dynamic'

import type { Metadata, Viewport } from 'next'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import './globals.css'

export const metadata: Metadata = {
  title: 'Micci OS',
  description: 'Personal operating system',
}

// viewport-fit=cover makes env(safe-area-inset-*) report the iPhone notch and
// home-bar insets; without it they are 0 and the bottom tab bar sits under the
// home indicator. themeColor tints the phone's status bar to the ink base.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#070b1a',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="antialiased" style={{ background: 'var(--bg-base)' }}>
        {children}
      </body>
    </html>
  )
}
