export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[oklch(0.24_0.04_258)] to-[oklch(0.36_0.08_258)] p-4">
      <div className="w-full max-w-md">{children}</div>
    </div>
  );
}
