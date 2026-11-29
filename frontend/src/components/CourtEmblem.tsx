export function CourtEmblem({ size = 48, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="NyayaSetu Odisha Court Emblem"
    >
      {/* Temple arch */}
      <path
        d="M32 6 C20 6 12 18 12 28 L12 52 L52 52 L52 28 C52 18 44 6 32 6Z"
        fill="none"
        stroke="#2E1A12"
        strokeWidth="2"
      />
      {/* Pillar left */}
      <rect x="16" y="30" width="4" height="22" fill="#2E1A12" rx="1" />
      {/* Pillar right */}
      <rect x="44" y="30" width="4" height="22" fill="#2E1A12" rx="1" />
      {/* Scale beam */}
      <line x1="24" y1="24" x2="40" y2="24" stroke="#B58124" strokeWidth="2.5" strokeLinecap="round" />
      {/* Scale post */}
      <line x1="32" y1="16" x2="32" y2="38" stroke="#B58124" strokeWidth="2" strokeLinecap="round" />
      {/* Left pan chain */}
      <line x1="24" y1="24" x2="24" y2="32" stroke="#B58124" strokeWidth="1.5" />
      {/* Right pan chain */}
      <line x1="40" y1="24" x2="40" y2="32" stroke="#B58124" strokeWidth="1.5" />
      {/* Left pan */}
      <path d="M20 32 Q24 36 28 32" stroke="#B58124" strokeWidth="1.5" fill="none" />
      {/* Right pan */}
      <path d="M36 32 Q40 36 44 32" stroke="#B58124" strokeWidth="1.5" fill="none" />
      {/* Kalinga dome */}
      <path
        d="M32 6 C28 6 26 10 26 12 Q32 4 38 12 C38 10 36 6 32 6Z"
        fill="#B58124"
      />
      {/* Base */}
      <rect x="10" y="52" width="44" height="4" rx="1" fill="#2E1A12" />
      <rect x="14" y="56" width="36" height="2" rx="0.5" fill="#B58124" />
    </svg>
  );
}
