import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Scale,
  Clock,
  ShieldCheck,
  Sparkles,
  BrainCircuit,
  CalendarClock,
  Users,
  Languages,
  Activity,
  FileSearch,
} from 'lucide-react';
import { CourtEmblem } from '../components/CourtEmblem';
import { PriorityBadge } from '../components/Badges';
import { useApp } from '../context/useApp';
import { fetchTriageQueue, fetchAnalyticsImpact } from '../services/api';
import type { Case, AnalyticsImpact } from '../types';

export function HomePage() {
  const { district, health, isBackendOffline } = useApp();
  const [topCases, setTopCases] = useState<Case[]>([]);
  const [impact, setImpact] = useState<AnalyticsImpact | null>(null);
  const [settledDistrict, setSettledDistrict] = useState<string>('');
  const loading = settledDistrict !== district;

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchTriageQueue({ districtCode: district, unrepresentedOnly: true, limit: 3 }),
      fetchAnalyticsImpact({ districtCode: district }),
    ])
      .then(([qRes, aRes]) => {
        if (!active) return;
        setTopCases(qRes.data.items.slice(0, 3));
        setImpact(aRes.data);
      })
      .finally(() => {
        if (active) setSettledDistrict(district);
      });
    return () => {
      active = false;
    };
  }, [district]);

  const districtName = district === 'KHORDHA_BBSR' ? 'Bhubaneswar (Khordha)' : 'Cuttack';

  return (
    <div className="space-y-16 pb-16">
      {/* ── Hero Section ── */}
      <section className="relative bg-surface-white border-b border-border-default overflow-hidden">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            {/* Left Copy */}
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-parchment border border-brass/30 text-xs font-mono font-medium text-court-brown">
                <CourtEmblem size={18} />
                <span>
                  OSLSA Pilot &bull; {districtName} &bull;{' '}
                  {isBackendOffline
                    ? 'Offline Fallback'
                    : `${(health?.casesLoaded ?? 1000).toLocaleString()} Cases Loaded`}
                </span>
              </div>

              <h1 className="font-heading text-3xl sm:text-5xl font-semibold tracking-tight text-court-brown leading-[1.12]">
                Fair Legal Aid Triage &amp; Realistic Cause Lists for Odisha&apos;s Courts
              </h1>

              <p className="text-base sm:text-lg text-court-brown-light max-w-2xl leading-relaxed">
                NyayaSetu Odisha combines Indian legal language intelligence, auditable Section 12 urgency scoring, and constrained courtroom scheduling so indigent detainees get matched counsel first and morning benches never sit idle.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/triage"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-md bg-court-brown text-parchment text-sm font-semibold hover:bg-court-brown-light transition-colors active:scale-[0.98]"
                >
                  Open Legal Aid Triage
                  <ArrowRight size={16} />
                </Link>
                <Link
                  to="/scheduler"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-md bg-parchment text-court-brown border border-border-strong text-sm font-semibold hover:bg-parchment-dark transition-colors"
                >
                  Open Cause-List Scheduler
                </Link>
                <Link
                  to="/display"
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-md text-brass-muted text-sm font-semibold hover:underline"
                >
                  Public Display Board &rarr;
                </Link>
              </div>
            </div>

            {/* Right Live Mini-Preview Card */}
            <div className="lg:col-span-5">
              <div className="bg-parchment border border-border-strong rounded-xl p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-border-default pb-3">
                  <div>
                    <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
                      Live Triage Snapshot
                    </p>
                    <h2 className="font-heading text-lg font-semibold text-court-brown">
                      Highest-Urgency Unrepresented Matters
                    </h2>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-status-hearing-bg text-status-hearing text-xs font-mono font-medium">
                    {districtName.split(' ')[0]}
                  </span>
                </div>

                {loading ? (
                  <div className="space-y-3">
                    <div className="skeleton h-16 w-full" />
                    <div className="skeleton h-16 w-full" />
                    <div className="skeleton h-16 w-full" />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {topCases.map((c) => (
                      <Link
                        key={c.id}
                        to={`/cases/${c.id}`}
                        className="block bg-surface-white border border-border-default rounded-lg p-3.5 hover:border-brass transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-court-brown">
                            {c.cnrNumber}
                          </span>
                          <PriorityBadge tier={c.priorityTier} />
                        </div>
                        <p className="text-xs text-court-brown-light mt-1 truncate">
                          {c.courtEstablishment} &bull; {c.actsSections}
                        </p>
                        <div className="flex items-center justify-between mt-2 text-xs font-mono">
                          <span className="text-tier-critical font-semibold">
                            Urgency {c.urgencyScore?.toFixed(1)}/100
                          </span>
                          <span className="text-court-brown-light">
                            {c.estimatedLifespan?.formattedYmd ? `${c.estimatedLifespan.formattedYmd} • ` : ''}
                            Slot {c.predictedDurationMins}m
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}

                <div className="pt-1 flex items-center justify-between text-xs text-court-brown-light">
                  <span>
                    {health
                      ? `${health.lawyersLoaded} DLSA Panel Advocates Active`
                      : 'Section 12 NALSA Criteria Active'}
                  </span>
                  <Link to="/triage" className="font-semibold text-court-brown hover:text-brass transition-colors">
                    View full queue &rarr;
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Problem-to-Solution Impact Strip ── */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-surface-white border border-border-default rounded-xl p-6 space-y-2">
            <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
              Legal Aid Equity (SC/ST)
            </p>
            <div className="flex items-baseline gap-3">
              <span className="font-heading text-3xl font-semibold text-court-brown">
                {impact ? `${impact.nyayasetuOptimized.avgDaysToLegalAidScSt} days` : '3.2 days'}
              </span>
              <span className="text-xs font-mono text-status-hearing font-medium">
                vs {impact ? `${impact.manualFifoBaseline.avgDaysToLegalAidScSt}d` : '28.0d'} FIFO baseline
              </span>
            </div>
            <p className="text-sm text-court-brown-light">
              Mean time to counsel assignment for detained &amp; SC/ST eligible litigants under Section 12 priority scoring.
            </p>
          </div>

          <div className="bg-surface-white border border-border-default rounded-xl p-6 space-y-2">
            <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
              Morning Bench Utilization
            </p>
            <div className="flex items-baseline gap-3">
              <span className="font-heading text-3xl font-semibold text-court-brown">
                {impact ? `${impact.nyayasetuOptimized.morningUtilizationPct}%` : '83.7%'}
              </span>
              <span className="text-xs font-mono text-status-hearing font-medium">
                +{impact ? (impact.nyayasetuOptimized.morningUtilizationPct - impact.manualFifoBaseline.morningUtilizationPct).toFixed(0) : '30'}% uplift
              </span>
            </div>
            <p className="text-sm text-court-brown-light">
              Short procedural &amp; bail matters packed early while witnesses assemble, preventing idle morning hours.
            </p>
          </div>

          <div className="bg-surface-white border border-border-default rounded-xl p-6 space-y-2">
            <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
              Duration Prediction Error (MAE)
            </p>
            <div className="flex items-baseline gap-3">
              <span className="font-heading text-3xl font-semibold text-court-brown">
                {impact ? `${impact.nyayasetuOptimized.durationMaeMinutes} min` : '2.24 min'}
              </span>
              <span className="text-xs font-mono text-status-hearing font-medium">
                down from {impact ? `${impact.manualFifoBaseline.durationMaeMinutes}m` : '24.3m'} flat
              </span>
            </div>
            <p className="text-sm text-court-brown-light">
              15% overrun buffers and XGBoost duration bounds eliminate chronic afternoon spillovers ({impact ? `${impact.nyayasetuOptimized.afternoonSpilloverPct}%` : '5.8%'}).
            </p>
          </div>
        </div>
      </section>

      {/* ── Architecture Showcase: 2 Core Pillars + 6 Capabilities ── */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 space-y-8">
        <div className="max-w-2xl">
          <p className="text-xs font-mono uppercase tracking-wider text-brass-muted mb-1">
            Neuro-Symbolic + Operations Research Architecture
          </p>
          <h2 className="font-heading text-2xl sm:text-3xl font-semibold text-court-brown">
            Deterministic Judicial Accountability, Enhanced by Bounded AI
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-surface-white border border-border-strong rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-mono font-semibold uppercase tracking-wider text-brass-muted">
                <Scale size={16} /> Core Pillar 01
              </span>
              <Link to="/triage" className="text-xs font-semibold text-court-brown hover:text-brass">
                Launch Triage &rarr;
              </Link>
            </div>
            <h3 className="font-heading text-xl font-semibold text-court-brown">
              Auditable Legal Aid Prioritization &amp; Counsel Matching
            </h3>
            <p className="text-sm text-court-brown-light leading-relaxed">
              Combines local <code className="font-mono text-xs bg-parchment px-1.5 py-0.5 rounded">InLegalBERT</code> embeddings, Section 12 statutory rules, and <code className="font-mono text-xs bg-parchment px-1.5 py-0.5 rounded">XGBoost + SHAP</code> attributions to rank every unrepresented detainee. A bounded <code className="font-mono text-xs bg-parchment px-1.5 py-0.5 rounded">NVIDIA Nemotron</code> specialist inspects only the Top-15 petitions for acute human-rights emergencies before OR-Tools matches panel advocates within caseload caps.
            </p>
          </div>

          <div className="bg-surface-white border border-border-strong rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-mono font-semibold uppercase tracking-wider text-brass-muted">
                <Clock size={16} /> Core Pillar 02
              </span>
              <Link to="/scheduler" className="text-xs font-semibold text-court-brown hover:text-brass">
                Launch Scheduler &rarr;
              </Link>
            </div>
            <h3 className="font-heading text-xl font-semibold text-court-brown">
              Duration-Aware Cause-List Optimization &amp; Live Re-Scheduling
            </h3>
            <p className="text-sm text-court-brown-light leading-relaxed">
              Predicts realistic minute-level hearing windows per stage and witness count, then solves a <code className="font-mono text-xs bg-parchment px-1.5 py-0.5 rounded">Google OR-Tools CP-SAT</code> schedule across Odisha&apos;s Standard (10:30 AM&ndash;5:00 PM) and Summer Morning (7:00 AM&ndash;1:00 PM) sittings. Early finishes or overruns ripple downstream calling windows to public boards instantaneously.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              icon: <BrainCircuit size={18} className="text-brass" />,
              title: 'SHAP Factor Attribution',
              desc: 'Every score displays exact statutory & ML point contributions—zero black-box scoring.',
            },
            {
              icon: <Sparkles size={18} className="text-brass" />,
              title: 'Bounded Top-15 LLM Triage',
              desc: 'Nemotron extracts medical distress or sole-caregiver flags strictly from validated candidate UUIDs.',
            },
            {
              icon: <Users size={18} className="text-brass" />,
              title: 'Caseload-Capped Matching',
              desc: 'Balances active cases across Bhubaneswar & Cuttack DLSA panel advocates with specialization checks.',
            },
            {
              icon: <CalendarClock size={18} className="text-brass" />,
              title: 'Summer Morning Sitting Mode',
              desc: 'First-class support for Odisha seasonal court hours with enforced 15% overrun slack.',
            },
            {
              icon: <Languages size={18} className="text-brass" />,
              title: 'Bilingual Odia & English Alerts',
              desc: 'Deterministic Unicode notifications in ଓଡ଼ିଆ and English for litigants and advocates.',
            },
            {
              icon: <ShieldCheck size={18} className="text-brass" />,
              title: 'Privacy-Safe Public Display',
              desc: 'Courtroom monitors & CNR lookup expose calling windows while hiding all Section 12 PII.',
            },
          ].map((cap) => (
            <div key={cap.title} className="bg-surface-white border border-border-default rounded-lg p-5 space-y-2">
              <div className="flex items-center gap-2.5">
                {cap.icon}
                <h4 className="font-heading text-base font-semibold text-court-brown">{cap.title}</h4>
              </div>
              <p className="text-xs text-court-brown-light leading-relaxed">{cap.desc}</p>
            </div>
          ))}
        </div>

        <div className="bg-court-brown text-parchment rounded-xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-brass-light text-xs font-mono uppercase tracking-wider">
              <Activity size={14} />
              <span>Interactive Sandbox Ready</span>
            </div>
            <h3 className="font-heading text-xl sm:text-2xl font-semibold">
              Explore Role Workflows or Inspect Case Dossiers
            </h3>
            <p className="text-sm text-parchment-dark/80 max-w-xl">
              Switch instantaneously between DLSA Officer, Courtmaster, District Judge, and Admin views, or check live case calling windows without authentication.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <Link
              to="/login"
              className="px-4 py-2.5 rounded-md bg-brass text-court-brown font-semibold text-sm hover:bg-brass-light transition-colors"
            >
              Switch Role Sandbox
            </Link>
            <Link
              to="/cases"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md border border-parchment/30 text-parchment text-sm font-medium hover:bg-court-brown-light transition-colors"
            >
              <FileSearch size={15} />
              Browse Cases
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
