import type { MetadataRoute } from "next";

/** Web-App-Manifest: „Zum Home-Bildschirm hinzufügen“ auf iOS/Android, Installation am PC. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sectron Lohn – Lohnabrechnung",
    short_name: "Sectron Lohn",
    description: "Lohnabrechnung der Sectron Solutions GmbH",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0e1b2a",
    theme_color: "#0e1b2a",
    lang: "de",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
