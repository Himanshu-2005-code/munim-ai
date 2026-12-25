/** Vouch mark: a "V" whose right stroke runs on into a tick. */
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id="vouch-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#19b3b5" />
          <stop offset="1" stopColor="#0a6f71" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#vouch-g)" />
      <path d="M16 20 L29 45 L49 15" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="49" cy="15" r="3.6" fill="#ffd27a" />
    </svg>
  );
}
