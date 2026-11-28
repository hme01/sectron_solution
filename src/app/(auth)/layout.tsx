export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-brand-navy px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]">
      {/* Gestaltungselement aus dem Logo: drei Balken */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 grid gap-1.5 opacity-90" aria-hidden>
        <div className="h-2 bg-brand-steel" />
        <div className="h-2 bg-white/10" />
        <div className="h-2 bg-brand-orange" />
      </div>
      <div className="relative w-full max-w-md">
        <div className="mb-6 flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/sectron-logo-white.svg" alt="Sectron Solutions GmbH" className="h-12 w-auto sm:h-14" />
        </div>
        {children}
        <p className="mt-6 text-center text-xs text-brand-steel">Lohnabrechnung · intern · vertraulich</p>
      </div>
    </div>
  );
}
