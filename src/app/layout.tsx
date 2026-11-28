import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Sectron Lohn", template: "%s · Sectron Lohn" },
  description: "Lohnabrechnung der Sectron Solutions GmbH",
  applicationName: "Sectron Lohn",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Sectron Lohn", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false, email: false, address: false },
};

/** Gerätegerechte Darstellung: volle Breite, Safe Areas (Notch), Zoom bleibt für Barrierefreiheit erlaubt. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0e1b2a",
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>
        {children}
        <Toaster position="top-right" richColors closeButton />
      </body>
    </html>
  );
}
