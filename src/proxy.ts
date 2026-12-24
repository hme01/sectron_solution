import { NextResponse, type NextRequest } from "next/server";

/**
 * Vorgelagerte (optimistische) Prüfung: Ohne Sitzungs-Cookie wird direkt zur
 * Anmeldung umgeleitet. Die eigentliche Prüfung von Sitzung und Rechten erfolgt
 * serverseitig in jeder Seite, Server Action und API-Route.
 */
const PUBLIC_PATHS = ["/login", "/passwort-setzen", "/api/health", "/kein-zugriff", "/manifest.webmanifest", "/brand"];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (!req.cookies.get("lohn_session")?.value) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Datei-Uploads laufen am Proxy vorbei (er würde große Dateien zwischenspeichern und kürzen); die Routen prüfen die Anmeldung selbst.
  matcher: ["/((?!api/datenimport$|api/sicherung|_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|brand/|.*\\.(?:png|svg|ico|webmanifest)$).*)"],
};
