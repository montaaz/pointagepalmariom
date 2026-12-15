import type { Metadata } from "next"

// L'Espace employé s'installe sur le téléphone comme une application (« Mon espace ») :
// sur iPhone, c'est nécessaire pour recevoir les notifications.
export const metadata: Metadata = {
  title: "Palmarium — Espace employé",
  manifest: "/espace.webmanifest",
  appleWebApp: { capable: true, title: "Mon espace", statusBarStyle: "default" },
}

export default function EspaceLayout({ children }: { children: React.ReactNode }) {
  return children
}
