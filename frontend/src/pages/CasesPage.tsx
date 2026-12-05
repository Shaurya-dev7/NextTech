import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Search, ArrowRight, Clock, ShieldCheck, BrainCircuit, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { PriorityBadge } from '../components/Badges';
import { SkeletonTable } from '../components/SkeletonLoader';
import { EmptyState } from '../components/EmptyState';
import { PredictCaseModal } from '../components/PredictCaseModal';
import { useApp } from '../context/useApp';
import { fetchCasesDirectory } from '../services/api';
import type { Case } from '../types';

const PAGE_LIMIT = 24;

export function CasesPage() {
  const { district } = useApp();
  const [cases, setCases] = useState<Case[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState('');
  const [caseTypeFilter, setCaseTypeFilter] = useState<string>('ALL');
  const [pageState, setPageState] = useState<{ key: string; page: number }>({
    key: `${district}|ALL|`,
    page: 1,
  });
  const [settledKey, setSettledKey] = useState('');
  const [predictOpen, setPredictOpen] = useState(false);

  const filterKey = `${district}|${caseTypeFilter}|${query}`;
  const page = pageState.key === filterKey ? pageState.page : 1;
  const requestKey = `${filterKey}|${page}`;
  const loading = settledKey !== requestKey;

  const setPageForFilter = (nextPage: number | ((prev: number) => number)) => {
    setPageState((prev) => {
      const current = prev.key === filterKey ? prev.page : 1;
      const resolved = typeof nextPage === 'function' ? nextPage(current) : nextPage;
      return { key: filterKey, page: resolved };
    });
  };

  const refreshDirectory = useCallback(() => {
    fetchCasesDirectory({
      districtCode: district,
      caseType: caseTypeFilter,
      search: query,
      page,
      limit: PAGE_LIMIT,
    })
      .then((res) => {
        setCases(res.data.items);
        setTotal(res.data.total);
      })
      .finally(() => setSettledKey(requestKey));
  }, [district, caseTypeFilter, query, page, requestKey]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      fetchCasesDirectory({
        districtCode: district,
        caseType: caseTypeFilter,
        search: query,
        page,
        limit: PAGE_LIMIT,
      })
        .then((res) => {
          if (!active) return;
          setCases(res.data.items);
          setTotal(res.data.total);
        })
        .finally(() => {
          if (active) setSettledKey(requestKey);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [district, caseTypeFilter, query, page, requestKey]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
            Case Registry &bull; {district === 'KHORDHA_BBSR' ? 'Bhubaneswar (Khordha)' : 'Cuttack'} ({total.toLocaleString()} matches)
          </p>
          <h1 className="font-heading text-2xl sm:text-3xl font-semibold text-court-brown">
            District Court Case Dossiers
          </h1>
        </div>

        <button
          onClick={() => setPredictOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-court-brown text-parchment text-sm font-semibold hover:bg-court-brown-light transition-colors self-start md:self-auto"
        >
          <BrainCircuit size={15} className="text-brass-light" />
          Simulate / Predict New Case
        </button>
      </div>

      {/* Search & Type Filter */}
      <div className="bg-surface-white border border-border-default rounded-lg p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-court-brown-light" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search across all loaded cases by CNR, Court, Case Type, or Narrative..."
            className="w-full pl-9 pr-4 py-2 rounded-md border border-border-default bg-parchment/30 text-sm text-court-brown focus:outline-none focus:border-brass"
          />
        </div>
        <select
          value={caseTypeFilter}
          onChange={(e) => setCaseTypeFilter(e.target.value)}
          aria-label="Filter by case type"
          className="px-3 py-2 rounded-md border border-border-default bg-surface-white text-sm text-court-brown focus:outline-none focus:border-brass"
        >
          <option value="ALL">All Case Types</option>
          <option value="BAIL">Bail</option>
          <option value="CRIMINAL_SESSIONS">Criminal Sessions</option>
          <option value="CRIMINAL_MAGISTRATE">Criminal Magistrate</option>
          <option value="CIVIL">Civil</option>
          <option value="FAMILY">Family</option>
        </select>
      </div>

      {loading ? (
        <SkeletonTable rows={6} />
      ) : cases.length === 0 ? (
        <EmptyState
          title="No Matching Cases"
          description="No case dossiers match your current search or case-type filter."
          actionLabel="Clear Search"
          onAction={() => {
            setQuery('');
            setCaseTypeFilter('ALL');
          }}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {cases.map((c) => (
              <Link
                key={c.id}
                to={`/cases/${c.id}`}
                className="bg-surface-white border border-border-default rounded-xl p-5 hover:border-brass transition-colors space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-court-brown">{c.cnrNumber}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-court-brown">
                        {c.urgencyScore?.toFixed(1)}/100
                      </span>
                      <PriorityBadge tier={c.priorityTier} />
                    </div>
                  </div>
                  <p className="text-xs font-medium text-court-brown-light">
                    {c.courtEstablishment} &bull; <span className="font-mono text-brass-muted">{c.actsSections}</span>
                  </p>
                  <p className="text-xs text-court-brown-light line-clamp-2 leading-relaxed">
                    {c.caseSummaryText}
                  </p>
                </div>

                <div className="pt-3 border-t border-border-default flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1 text-court-brown">
                      <CalendarDays size={12} className="text-brass-muted" />
                      {c.estimatedLifespan?.formattedYmd || `${c.caseAgeDays}d`}
                    </span>
                    <span className="inline-flex items-center gap-1 text-court-brown">
                      <Clock size={12} className="text-brass-muted" />
                      ~{c.predictedDurationMins}m
                    </span>
                    {c.isEligibleLegalAid && (
                      <span className="inline-flex items-center gap-1 text-status-hearing">
                        <ShieldCheck size={12} /> Sec.12
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 font-semibold text-court-brown">
                    Inspect Dossier <ArrowRight size={13} />
                  </span>
                </div>
              </Link>
            ))}
          </div>

          {/* Pagination Controls */}
          <div className="flex items-center justify-between bg-surface-white border border-border-default rounded-lg px-4 py-3 text-xs font-mono">
            <span className="text-court-brown-light">
              Page <strong className="text-court-brown">{page}</strong> of <strong className="text-court-brown">{totalPages}</strong> ({total.toLocaleString()} total cases)
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPageForFilter((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-border-default bg-parchment/40 text-court-brown hover:bg-parchment-dark disabled:opacity-40"
              >
                <ChevronLeft size={14} /> Prev
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPageForFilter((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-border-default bg-parchment/40 text-court-brown hover:bg-parchment-dark disabled:opacity-40"
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </>
      )}

      <PredictCaseModal
        key={district}
        open={predictOpen}
        onClose={() => setPredictOpen(false)}
        onCaseCreated={() => refreshDirectory()}
      />
    </div>
  );
}
