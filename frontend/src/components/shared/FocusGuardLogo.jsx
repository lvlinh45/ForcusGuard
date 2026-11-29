import { useId } from 'react';

/**
 * FocusGuard Signature Logo Mark & Wordmark.
 * Combines protective shield + camera focus brackets + AI iris core.
 */
export function FocusGuardMark({ className = 'h-10 w-10' }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `fg-bg-${uid}`;
  const shieldId = `fg-shield-${uid}`;
  const irisId = `fg-iris-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#312E81" />
          <stop offset="55%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
        <linearGradient id={shieldId} x1="16" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#C7D2FE" />
        </linearGradient>
        <linearGradient id={irisId} x1="24" y1="24" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#34D399" />
        </linearGradient>
      </defs>

      <rect width="64" height="64" rx="16" fill={`url(#${bgId})`} />

      <path
        d="M32 10L15 17.5V30.5C15 41.4 22.3 50.8 32 54C41.7 50.8 49 41.4 49 30.5V17.5L32 10Z"
        fill="rgba(255,255,255,0.08)"
        stroke={`url(#${shieldId})`}
        strokeWidth="2.6"
        strokeLinejoin="round"
      />

      <path d="M22 26V22.5C22 21.7 22.7 21 23.5 21H27" stroke="#E0E7FF" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M42 26V22.5C42 21.7 41.3 21 40.5 21H37" stroke="#E0E7FF" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M22 36V39.5C22 40.3 22.7 41 23.5 41H27" stroke="#E0E7FF" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M42 36V39.5C42 40.3 41.3 41 40.5 41H37" stroke="#E0E7FF" strokeWidth="2.2" strokeLinecap="round" />

      <path
        d="M21.5 31C24.2 26.8 27.8 25 32 25C36.2 25 39.8 26.8 42.5 31C39.8 35.2 36.2 37 32 37C27.8 37 24.2 35.2 21.5 31Z"
        fill="rgba(15,23,42,0.45)"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinejoin="round"
      />

      <circle cx="32" cy="31" r="3.4" fill={`url(#${irisId})`} />
      <circle cx="33.2" cy="29.8" r="1.1" fill="#FFFFFF" />
    </svg>
  );
}

export function FocusGuardLogo({
  theme = 'light',
  subtitle = 'Edge AI Proctoring',
  size = 'md',
}) {
  const iconSize = size === 'lg' ? 'h-12 w-12' : size === 'sm' ? 'h-9 w-9' : 'h-10 w-10';
  const titleSize = size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-base' : 'text-lg';
  const focusText = theme === 'dark' ? 'text-white' : 'text-slate-900';
  const subText = theme === 'dark' ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="inline-flex items-center gap-3 select-none">
      <FocusGuardMark className={`${iconSize} shrink-0 drop-shadow-sm`} />
      <div className="leading-tight">
        <div className={`${titleSize} font-extrabold tracking-tight`}>
          <span className={focusText}>Focus</span>
          <span className="bg-gradient-to-r from-indigo-500 to-sky-500 bg-clip-text text-transparent">
            Guard
          </span>
        </div>
        {subtitle && (
          <p className={`text-[11px] font-semibold tracking-wide ${subText}`}>{subtitle}</p>
        )}
      </div>
    </div>
  );
}
