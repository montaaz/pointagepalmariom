import type React from "react"
import type { Metadata, Viewport } from "next"
// Use system fonts locally to avoid external font requests during dev
import "./globals.css"
import { GeistSans } from "geist/font/sans"

// Intentionally not using `next/font/google` in dev to prevent external
// font requests (fonts.gstatic.com) which can fail in restricted networks.
// The app uses CSS variables and Tailwind's `font-sans` as a safe fallback.

export const metadata: Metadata = {
  title: "Palmarium Holding — Gestion des Employés",
  description: "Palmarium Holding — Plateforme de Gestion des Employés",
  icons: {
    icon: "/images/favicon.svg",
    apple: "/push/apple-180.png?v=3",
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Palmarium", statusBarStyle: "default" },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#1f6f54",
}

import { Providers } from "@/components/providers"

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="fr" className={GeistSans.variable} suppressHydrationWarning>
      <body className={`font-sans antialiased`}>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  )
}
