export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-lg font-semibold ${className}`}>
      <svg viewBox="0 0 64 64" className="size-7" aria-hidden="true">
        <defs>
          <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#8b5cf6" />
            <stop offset="1" stopColor="#38bdf8" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="14" fill="#0d0b14" />
        <path d="M20 18h10l-6 14h8L22 48l4-12h-8z" fill="url(#lg)" />
        <rect x="36" y="20" width="10" height="24" rx="3" fill="url(#lg)" opacity=".85" />
      </svg>
      ClipMind <span className="text-brand">AI</span>
    </span>
  );
}
