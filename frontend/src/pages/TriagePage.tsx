import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  UserPlus,
  HelpCircle,
  X,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Clock,
  BrainCircuit,
  Search,
} from 'lucide-react';
import { PriorityBadge } from '../components/Badges';
import { SkeletonTable } from '../components/SkeletonLoader';
import { EmptyState } from '../components/EmptyState';
import { PredictCaseModal } from '../components/PredictCaseModal';
import { useApp } from '../context/useApp';
import {
  fetchTriageQueue,
  fetchCaseById,
  suggestNextCase,
  fetchLawyerMatches,
  confirmAssignment,
} from '../services/api';
import type { Case, PriorityTier, AgentRecommendation, LawyerMatch } from '../types';

export function TriagePage() {
  const { district, activeRole, addToast } = useApp();
  const [cases, setCases] = useState<Case[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [settledKey, setSettledKey] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [tierFilter, setTierFilter] = useState<PriorityTier | 'ALL'>('ALL');
  const [unrepOnly, setUnrepOnly] = useState(true);
  const [detentionOnly, setDetentionOnly] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Nemotron AI Agent
  const [agentRec, setAgentRec] = useState<AgentRecommendation | null>(null);
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentDismissed, setAgentDismissed] = useState(false);

  // Explainability Side Drawer
  const [drawerCase, setDrawerCase] = useState<Case | null>(null);

  // Simulate / Predict Modal
  const [predictOpen, setPredictOpen] = useState(false);

  // Lawyer Matcher Modal
  const [matchTargetCase, setMatchTargetCase] = useState<Case | null>(null);
  const [lawyerMatches, setLawyerMatches] = useState<LawyerMatch[]>([]);
  const [matchLoading, setMatchLoading] = useState(false);
  const [assigningLawyerId, setAssigningLawyerId] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  const requestKey = `${district}|${tierFilter}|${unrepOnly}|${refreshTick}`;
  const loading = settledKey !== requestKey;

  const refreshQueue = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let active = true;
    fetchTriageQueue({
      districtCode: district,
      priorityTier: tierFilter === 'ALL' ? undefined : tierFilter,
      unrepresentedOnly: unrepOnly,
      limit: 100,
    })
      .then((res) => {
        if (!active) return;
        setCases(res.data.items);
        setTotalCount(res.data.total);
      })
      .catch(() => {
        if (active) addToast({ type: 'error', title: 'Queue Load Error', message: 'Failed to load priority queue.' });
      })
      .finally(() => {
        if (active) setSettledKey(requestKey);
      });
    return () => {
      active = false;
    };
  }, [district, tierFilter, unrepOnly, addToast, requestKey]);

  useEffect(() => {
    let active = true;
    // Auto-load cached Nemotron triage result on district switch (fast, zero LLM re-bill)
    suggestNextCase(district, false)
      .then((res) => {
        if (!active) return;
        setAgentRec(res.data);
        setAgentDismissed(false);
      })
      .catch(() => {
        if (active) setAgentRec(null);
      });
    return () => {
      active = false;
    };
  }, [district]);

  useEffect(() => {
    if (!drawerCase && !matchTargetCase) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (matchTargetCase) setMatchTargetCase(null);
        else if (drawerCase) setDrawerCase(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerCase, matchTargetCase]);

  const handleAskAgent = async () => {
    setAgentLoading(true);
    setAgentDismissed(false);
    try {
      const res = await suggestNextCase(district, true);
      setAgentRec(res.data);
      addToast({
        type: 'success',
        title: 'Nemotron Triage Complete',
        message: `Recommended ${res.data.cnrNumber} via ${res.data.modelUsed} (${res.data.latencyMs}ms)`,
      });
    } catch {
      addToast({
        type: 'warning',
        title: 'AI Agent Fallback Active',
        message: 'Showing deterministic XGBoost Rank #1 priority.',
      });
    } finally {
      setAgentLoading(false);
    }
  };

  const handleOpenMatcher = async (c: Case) => {
    if (activeRole !== 'dlsa_officer' && activeRole !== 'admin') {
      addToast({
        type: 'warning',
        title: 'Permission Check',
        message: 'Only DLSA Officers or Admins can assign panel advocates. Switch role on Sign In page.',
      });
      return;
    }
    setMatchTargetCase(c);
    setMatchLoading(true);
    setOverrideReason('');
    try {
      const res = await fetchLawyerMatches(c.id);
      setLawyerMatches(res.data);
    } catch {
      addToast({ type: 'error', title: 'Matcher Error', message: 'Could not compute lawyer matches.' });
      setLawyerMatches([]);
    } finally {
      setMatchLoading(false);
    }
  };

  const handleConfirmAssign = async (lawyer: LawyerMatch, isTopMatch: boolean) => {
    if (!matchTargetCase) return;
    if (!isTopMatch && !overrideReason.trim()) {
      addToast({
        type: 'warning',
        title: 'Override Reason Required',
        message: 'Please enter an audit justification when selecting a non-top lawyer match.',
      });
      return;
    }
    setAssigningLawyerId(lawyer.lawyerId);
    try {
      await confirmAssignment({
        caseId: matchTargetCase.id,
        lawyerId: lawyer.lawyerId,
        recommendationId: agentRec?.recommendedCaseId === matchTargetCase.id ? agentRec.recommendationId : undefined,
        overrideReason: overrideReason.trim() || undefined,
        expectedCaseVersion: matchTargetCase.version,
      });
      addToast({
        type: 'success',
        title: 'Legal Aid Counsel Assigned',
        message: `${lawyer.fullName} assigned to ${matchTargetCase.cnrNumber}. Audit log recorded.`,
      });
      setMatchTargetCase(null);
      refreshQueue();
    } catch (err: unknown) {
      const msg = (err as { error?: { message?: string } })?.error?.message || 'Could not confirm assignment.';
      addToast({ type: 'error', title: 'Assignment Failed', message: msg });
    } finally {
      setAssigningLawyerId(null);
    }
  };

  const handleAcceptAgentPick = async () => {
    if (!agentRec) return;
    if (recommendedCaseObj) {
      handleOpenMatcher(recommendedCaseObj);
      return;
    }
    try {
      const res = await fetchCaseById(agentRec.recommendedCaseId);
      handleOpenMatcher(res.data);
    } catch {
      addToast({ type: 'error', title: 'Case Unavailable', message: 'Could not load recommended case details.' });
    }
  };

  const qLower = searchTerm.trim().toLowerCase();
  const filteredCases = cases.filter((c) => {
    if (detentionOnly && !c.isInDetention) return false;
    if (!qLower) return true;
    return (
      c.cnrNumber.toLowerCase().includes(qLower) ||
      c.courtEstablishment.toLowerCase().includes(qLower) ||
      c.actsSections.toLowerCase().includes(qLower)
    );
  });
  const recommendedCaseObj = agentRec ? cases.find((c) => c.id === agentRec.recommendedCaseId) : null;
  const criticalCount = cases.filter((c) => c.priorityTier === 'CRITICAL').length;
  const detentionCount = cases.filter((c) => c.isInDetention).length;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
            Section 12 NALSA / OSLSA Queue &bull; {district === 'KHORDHA_BBSR' ? 'Bhubaneswar (Khordha)' : 'Cuttack'} ({totalCount} total)
          </p>
          <h1 className="font-heading text-2xl sm:text-3xl font-semibold text-court-brown">
            DLSA Legal Aid Priority Triage
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setPredictOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-brass/50 bg-parchment text-sm font-semibold text-court-brown hover:bg-parchment-dark transition-colors"
          >
            <BrainCircuit size={15} className="text-brass" />
            Simulate / Predict New Case
          </button>

          <button
            onClick={refreshQueue}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-border-default bg-surface-white text-sm font-medium text-court-brown hover:bg-parchment-dark disabled:opacity-60 transition-colors"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Refresh Queue
          </button>

          <button
            onClick={handleAskAgent}
            disabled={agentLoading || filteredCases.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-court-brown text-parchment text-sm font-semibold hover:bg-court-brown-light disabled:opacity-60 transition-colors active:scale-[0.98]"
          >
            <Sparkles size={15} className="text-brass-light" />
            {agentLoading ? 'Nemotron Reviewing Top 15...' : 'Ask Nemotron to Re-Evaluate Top 15'}
          </button>
        </div>
      </div>

      {/* Nemotron Recommendation Card */}
      {agentRec && !agentDismissed && (
        <div className="bg-surface-white border-2 border-brass rounded-xl p-5 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-brass/15 text-brass-muted text-xs font-mono font-semibold">
                <Sparkles size={13} /> Nemotron Take-Next Recommendation
              </span>
              <span className="text-xs font-mono text-court-brown-light">
                ML Rank #{agentRec.mlRankBeforeAgent} &rarr; #1 &bull; {agentRec.modelUsed} &bull; {agentRec.latencyMs}ms
              </span>
            </div>
            <button
              onClick={() => setAgentDismissed(true)}
              className="text-xs text-court-brown-light hover:text-court-brown self-end sm:self-auto"
            >
              Dismiss
            </button>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to={`/cases/${agentRec.recommendedCaseId}`}
                  className="font-mono text-base font-bold text-court-brown hover:text-brass underline decoration-brass/40"
                >
                  {agentRec.cnrNumber}
                </Link>
                {agentRec.emergencyFlags.map((flag) => (
                  <span
                    key={flag}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-tier-critical-bg text-tier-critical border border-tier-critical/25 text-xs font-mono font-medium"
                  >
                    <ShieldAlert size={11} />
                    {flag.replace(/_/g, ' ')}
                  </span>
                ))}
              </div>
              <p className="text-sm text-court-brown-light leading-relaxed">{agentRec.justification}</p>

              {agentRec.topEscalations && agentRec.topEscalations.length > 0 && (
                <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {agentRec.topEscalations.map((esc) => (
                    <Link
                      key={esc.caseId}
                      to={`/cases/${esc.caseId}`}
                      className="block rounded-lg border border-border-default bg-parchment/60 px-3 py-2 hover:border-brass transition-colors"
                    >
                      <p className="font-mono text-[11px] font-bold text-court-brown">{esc.cnrNumber || esc.caseId}</p>
                      <p className="text-[11px] text-court-brown-light line-clamp-2 mt-0.5">{esc.note}</p>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {(!recommendedCaseObj || !recommendedCaseObj.hasLawyer) && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={handleAcceptAgentPick}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-brass text-court-brown text-sm font-semibold hover:bg-brass-light transition-colors"
                >
                  <UserPlus size={15} />
                  Accept &amp; Match Lawyer
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-surface-white border border-border-default rounded-lg p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'ROUTINE'] as const).map((tier) => (
              <button
                key={tier}
                onClick={() => setTierFilter(tier)}
                className={`px-3 py-1.5 rounded-md text-xs font-mono font-semibold transition-colors ${
                  tierFilter === tier
                    ? 'bg-court-brown text-parchment'
                    : 'bg-parchment text-court-brown-light hover:bg-parchment-dark'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-court-brown-light">
            <span>Critical: <strong className="text-tier-critical">{criticalCount}</strong></span>
            <span>In Custody: <strong className="text-court-brown">{detentionCount}</strong></span>
            <span>Shown: <strong className="text-court-brown">{filteredCases.length}</strong></span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border-default">
          <div className="relative flex-1 max-w-md">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-court-brown-light" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter queue by CNR, Court, or Act/Section..."
              className="w-full pl-8 pr-3 py-1.5 rounded border border-border-default bg-parchment/30 text-xs text-court-brown focus:outline-none focus:border-brass"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-court-brown">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={unrepOnly}
                onChange={(e) => setUnrepOnly(e.target.checked)}
                className="accent-court-brown rounded"
              />
              Unrepresented Only
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={detentionOnly}
                onChange={(e) => setDetentionOnly(e.target.checked)}
                className="accent-court-brown rounded"
              />
              In Custody Only
            </label>
          </div>
        </div>
      </div>

      {/* Queue Table / Mobile Cards */}
      {loading ? (
        <SkeletonTable rows={6} />
      ) : filteredCases.length === 0 ? (
        <EmptyState
          title="No Matching Legal Aid Cases"
          description="Try clearing the priority tier or custody filter to see all cases in this district."
          actionLabel="Reset Filters"
          onAction={() => {
            setTierFilter('ALL');
            setUnrepOnly(false);
            setDetentionOnly(false);
          }}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:hidden">
            {filteredCases.map((c) => (
              <div key={c.id} className="bg-surface-white border border-border-default rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Link to={`/cases/${c.id}`} className="font-mono text-sm font-bold text-court-brown underline decoration-brass/40">
                    {c.cnrNumber}
                  </Link>
                  <PriorityBadge tier={c.priorityTier} />
                </div>
                <p className="text-xs text-court-brown-light">{c.courtEstablishment} &bull; {c.actsSections}</p>
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-semibold text-court-brown">Score: {c.urgencyScore?.toFixed(1)}</span>
                  <span>{c.estimatedLifespan?.formattedYmd || `${c.caseAgeDays}d`} &bull; {c.predictedDurationMins}m</span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => setDrawerCase(c)}
                    className="flex-1 py-2 rounded border border-border-default text-xs font-semibold text-court-brown hover:bg-parchment-dark"
                  >
                    Why? (SHAP)
                  </button>
                  {!c.hasLawyer ? (
                    <button
                      onClick={() => handleOpenMatcher(c)}
                      className="flex-1 py-2 rounded bg-court-brown text-parchment text-xs font-semibold"
                    >
                      Match Lawyer
                    </button>
                  ) : (
                    <span className="flex-1 py-2 text-center text-xs font-semibold text-status-hearing">Assigned</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="hidden sm:block bg-surface-white border border-border-default rounded-xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-surface-muted border-b border-border-default text-xs font-mono uppercase tracking-wider text-court-brown-light">
                    <th className="py-3 px-4">CNR / Court</th>
                    <th className="py-3 px-4">Urgency</th>
                    <th className="py-3 px-4">Section 12 Factors</th>
                    <th className="py-3 px-4">Top SHAP Drivers</th>
                    <th className="py-3 px-4">Lifespan / Slot</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default text-sm">
                  {filteredCases.map((c) => {
                    const isAgentPick = agentRec?.recommendedCaseId === c.id && !agentDismissed;
                    return (
                      <tr
                        key={c.id}
                        className={`transition-colors duration-120 hover:bg-parchment/50 ${
                          isAgentPick ? 'bg-brass/5' : ''
                        }`}
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            {c.districtMlRank && (
                              <span className="text-xs font-mono text-court-brown-light">#{c.districtMlRank}</span>
                            )}
                            <Link
                              to={`/cases/${c.id}`}
                              className="font-mono font-semibold text-court-brown hover:text-brass"
                            >
                              {c.cnrNumber}
                            </Link>
                            {isAgentPick && (
                              <span className="px-1.5 py-0.5 rounded bg-brass text-court-brown text-[10px] font-mono font-bold">
                                AI #1
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-court-brown-light mt-0.5">{c.courtEstablishment}</p>
                          <p className="text-xs font-mono text-brass-muted">{c.actsSections}</p>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="space-y-1">
                            <PriorityBadge tier={c.priorityTier} />
                            <p className="font-mono text-sm font-bold text-court-brown">
                              {c.urgencyScore?.toFixed(1)} <span className="text-xs font-normal text-court-brown-light">/100</span>
                            </p>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap gap-1">
                            {c.vulnerableCategories.map((tag) => (
                              <span
                                key={tag}
                                className="px-2 py-0.5 rounded bg-parchment-dark text-court-brown text-xs font-mono"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                          <p className="text-xs text-court-brown-light mt-1">
                            {c.isInDetention ? `${c.daysInDetention}d custody` : `${c.daysUnrepresented}d unrepresented`}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 max-w-xs">
                          <div className="space-y-1">
                            {(c.shapExplanation ?? []).slice(0, 3).map((s) => {
                              const signed = s.signedValue ?? (s.direction === 'negative' ? -s.value : s.value);
                              return (
                                <div key={s.feature} className="flex items-center justify-between gap-2 text-xs">
                                  <span className="truncate text-court-brown-light">{s.label}</span>
                                  <span className={`font-mono font-semibold shrink-0 ${signed >= 0 ? 'text-tier-critical' : 'text-status-hearing'}`}>
                                    {signed >= 0 ? `+${signed.toFixed(1)}` : signed.toFixed(1)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-xs text-court-brown whitespace-nowrap">
                          <div className="space-y-0.5">
                            <p className="font-semibold">{c.estimatedLifespan?.formattedYmd || `${c.caseAgeDays}d`}</p>
                            <p className="inline-flex items-center gap-1 text-court-brown-light">
                              <Clock size={12} className="text-brass-muted" />
                              Slot ~{c.predictedDurationMins}m
                            </p>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            onClick={() => setDrawerCase(c)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border-default text-xs font-medium text-court-brown hover:bg-parchment-dark transition-colors"
                          >
                            <HelpCircle size={13} />
                            Why?
                          </button>

                          {!c.hasLawyer ? (
                            <button
                              onClick={() => handleOpenMatcher(c)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-court-brown text-parchment text-xs font-semibold hover:bg-court-brown-light transition-colors"
                            >
                              <UserPlus size={13} />
                              Assign Lawyer
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-status-hearing-bg text-status-hearing text-xs font-semibold">
                              <CheckCircle2 size={13} />
                              Assigned
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ── Explainability Side Drawer ── */}
      {drawerCase && (
        <>
          <div className="fixed inset-0 z-50 bg-court-brown/30 backdrop-blur-sm" onClick={() => setDrawerCase(null)} />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="SHAP and Statutory Audit Drawer"
            className="fixed top-0 right-0 z-50 h-full w-full max-w-md bg-surface-white shadow-2xl border-l border-border-default flex flex-col"
          >
            <div className="p-5 border-b border-border-default flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-brass-muted uppercase">SHAP &amp; Statutory Audit</p>
                <h2 className="font-heading text-lg font-semibold text-court-brown">{drawerCase.cnrNumber}</h2>
              </div>
              <button
                onClick={() => setDrawerCase(null)}
                className="p-1.5 rounded-md hover:bg-parchment-dark"
                aria-label="Close drawer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              <div className="bg-parchment border border-border-default rounded-lg p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-court-brown-light">Composite Urgency Score</p>
                  <p className="font-heading text-3xl font-bold text-court-brown">
                    {drawerCase.urgencyScore?.toFixed(1)} <span className="text-sm font-normal">/ 100</span>
                  </p>
                  {drawerCase.estimatedLifespan && (
                    <p className="text-xs font-mono text-brass-muted mt-1">
                      Est. Lifespan: {drawerCase.estimatedLifespan.formattedYmd}
                    </p>
                  )}
                </div>
                <PriorityBadge tier={drawerCase.priorityTier} />
              </div>

              {drawerCase.eligibilityReasons && (
                <div className="text-xs bg-status-hearing-bg/60 border border-status-hearing/25 rounded-lg p-3 text-court-brown">
                  <strong className="font-mono uppercase text-[11px] text-status-hearing block mb-1">
                    Section 12 Eligibility
                  </strong>
                  {drawerCase.eligibilityReasons}
                </div>
              )}

              <div className="space-y-3">
                <h3 className="text-xs font-mono uppercase tracking-wider text-court-brown-light font-semibold">
                  Factor-by-Factor SHAP Breakdown
                </h3>
                {(drawerCase.shapExplanation ?? []).map((factor) => {
                  const signed = factor.signedValue ?? (factor.direction === 'negative' ? -factor.value : factor.value);
                  const pct = Math.min(100, Math.abs(signed) * 3.5);
                  return (
                    <div key={factor.feature} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-court-brown">{factor.label}</span>
                        <span className={`font-mono font-semibold ${signed >= 0 ? 'text-tier-critical' : 'text-status-hearing'}`}>
                          {signed >= 0 ? `+${signed.toFixed(2)}` : signed.toFixed(2)} pts
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-parchment-dark overflow-hidden">
                        <div
                          className={`h-full rounded-full ${signed >= 0 ? 'bg-tier-critical' : 'bg-status-hearing'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-mono uppercase tracking-wider text-court-brown-light font-semibold">
                  Case Petition Narrative
                </h3>
                <p className="text-xs text-court-brown-light leading-relaxed bg-surface-muted p-3.5 rounded-lg border border-border-default">
                  {drawerCase.caseSummaryText}
                </p>
              </div>
            </div>

            <div className="p-4 border-t border-border-default flex items-center justify-between gap-3">
              <Link
                to={`/cases/${drawerCase.id}`}
                className="flex-1 py-2 text-center rounded-md border border-border-strong text-sm font-semibold text-court-brown hover:bg-parchment-dark transition-colors"
              >
                Open Full Dossier
              </Link>
              {!drawerCase.hasLawyer && (
                <button
                  onClick={() => {
                    const target = drawerCase;
                    setDrawerCase(null);
                    handleOpenMatcher(target);
                  }}
                  className="flex-1 py-2 rounded-md bg-court-brown text-parchment text-sm font-semibold hover:bg-court-brown-light transition-colors"
                >
                  Assign Lawyer
                </button>
              )}
            </div>
          </aside>
        </>
      )}

      {/* ── Smart Lawyer Matcher Modal ── */}
      {matchTargetCase && (
        <>
          <div className="fixed inset-0 z-50 bg-court-brown/40 backdrop-blur-sm" onClick={() => setMatchTargetCase(null)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Assign Panel Advocate"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
          >
            <div className="pointer-events-auto w-full max-w-xl bg-surface-white border border-border-strong rounded-xl shadow-2xl overflow-hidden">
              <div className="p-5 border-b border-border-default flex items-center justify-between">
                <div>
                  <p className="text-xs font-mono text-brass-muted uppercase">Constrained OR-Tools Matcher</p>
                  <h2 className="font-heading text-lg font-semibold text-court-brown">
                    Assign Panel Advocate &mdash; {matchTargetCase.cnrNumber}
                  </h2>
                </div>
                <button
                  onClick={() => setMatchTargetCase(null)}
                  className="p-1.5 rounded-md hover:bg-parchment-dark"
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
                {matchLoading ? (
                  <div className="space-y-3">
                    <div className="skeleton h-20 w-full" />
                    <div className="skeleton h-20 w-full" />
                  </div>
                ) : lawyerMatches.length === 0 ? (
                  <div className="p-4 rounded-lg bg-tier-high-bg border border-tier-high/30 flex items-start gap-2.5 text-sm text-tier-high">
                    <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                    <p>No panel advocates under caseload cap found for this district.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {lawyerMatches.map((lawyer, idx) => {
                      const isTop = idx === 0;
                      const loadPct = Math.round((lawyer.currentActiveCases / lawyer.maxCaseload) * 100);
                      return (
                        <div
                          key={lawyer.lawyerId}
                          className={`p-4 rounded-lg border space-y-2.5 ${
                            isTop ? 'border-brass bg-parchment/50' : 'border-border-default bg-surface-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-heading font-semibold text-court-brown">{lawyer.fullName}</span>
                                {isTop && (
                                  <span className="px-2 py-0.5 rounded bg-brass text-court-brown text-[10px] font-mono font-bold">
                                    BEST MATCH
                                  </span>
                                )}
                              </div>
                              <p className="text-xs font-mono text-court-brown-light">
                                {lawyer.barEnrollmentNo} &bull; {lawyer.yearsExperience} yrs exp
                              </p>
                            </div>
                            <span className="font-mono text-sm font-bold text-status-hearing">
                              {lawyer.matchScore.toFixed(1)}% fit
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap gap-1">
                              {lawyer.specializations.map((sp) => (
                                <span key={sp} className="px-2 py-0.5 rounded bg-parchment-dark font-mono text-court-brown">
                                  {sp}
                                </span>
                              ))}
                            </div>
                            <span className="font-mono text-court-brown-light">
                              Caseload: {lawyer.currentActiveCases}/{lawyer.maxCaseload} ({loadPct}%)
                            </span>
                          </div>

                          <div className="pt-1 flex justify-end">
                            <button
                              disabled={assigningLawyerId !== null}
                              onClick={() => handleConfirmAssign(lawyer, isTop)}
                              className="px-4 py-1.5 rounded-md bg-court-brown text-parchment text-xs font-semibold hover:bg-court-brown-light disabled:opacity-60 transition-colors"
                            >
                              {assigningLawyerId === lawyer.lawyerId ? 'Assigning...' : 'Confirm Assignment'}
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    <div className="pt-2">
                      <label className="block text-xs font-semibold text-court-brown mb-1">
                        Override Justification (required only if choosing non-top match)
                      </label>
                      <input
                        type="text"
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="e.g. Advocate speaks local Odia dialect / prior familiarity with accused"
                        className="w-full px-3 py-2 rounded-md border border-border-default text-xs text-court-brown focus:outline-none focus:border-brass"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <PredictCaseModal
        key={district}
        open={predictOpen}
        onClose={() => setPredictOpen(false)}
        onCaseCreated={() => refreshQueue()}
      />
    </div>
  );
}
