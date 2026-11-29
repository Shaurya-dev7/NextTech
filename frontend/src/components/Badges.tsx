import type { PriorityTier, LiveStatus } from '../types';

const TIER_STYLES: Record<PriorityTier, string> = {
  CRITICAL: 'bg-tier-critical-bg text-tier-critical border-tier-critical/30',
  HIGH: 'bg-tier-high-bg text-tier-high border-tier-high/30',
  MEDIUM: 'bg-tier-medium-bg text-tier-medium border-tier-medium/30',
  ROUTINE: 'bg-tier-routine-bg text-tier-routine border-border-default',
};

export function PriorityBadge({ tier }: { tier: PriorityTier | null }) {
  const t = tier ?? 'ROUTINE';
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold border ${TIER_STYLES[t]}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {t}
    </span>
  );
}

const LIVE_STYLES: Record<LiveStatus, { cls: string; label: string; pulse?: boolean }> = {
  HEARING_NOW: { cls: 'bg-status-hearing-bg text-status-hearing border-status-hearing/30', label: 'HEARING NOW', pulse: true },
  UP_NEXT: { cls: 'bg-status-next-bg text-status-next border-status-next/30', label: 'UP NEXT', pulse: true },
  WAITING: { cls: 'bg-status-waiting-bg text-status-waiting border-border-default', label: 'WAITING' },
  COMPLETED: { cls: 'bg-parchment-dark text-court-brown-light border-border-default', label: 'COMPLETED' },
  ADJOURNED: { cls: 'bg-status-adjourned-bg text-status-adjourned border-status-adjourned/30', label: 'ADJOURNED' },
  SPILLED_OVER: { cls: 'bg-tier-critical-bg text-status-spilled border-tier-critical/30', label: 'SPILLED OVER' },
};

export function LiveStatusBadge({ status, large = false }: { status: LiveStatus; large?: boolean }) {
  const cfg = LIVE_STYLES[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-mono font-semibold border ${cfg.cls} ${
        large ? 'px-3.5 py-1 text-sm' : 'px-2.5 py-0.5 text-xs'
      }`}
    >
      <span className={`w-2 h-2 rounded-full bg-current ${cfg.pulse ? 'animate-pulse' : ''}`} />
      {cfg.label}
    </span>
  );
}
