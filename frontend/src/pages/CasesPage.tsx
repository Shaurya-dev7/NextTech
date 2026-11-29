import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ArrowRight, Clock, ShieldCheck } from 'lucide-react';
import { PriorityBadge } from '../components/Badges';
import { SkeletonTable } from '../components/SkeletonLoader';
import { EmptyState } from '../components/EmptyState';
import { useApp } from '../context/AppContext';
import { fetchTriageQueue } from '../services/api';
import type { Case, CaseType } from '../types';

export function CasesPage() {
  const { district } = useApp();
  const [cases, setCases] = useState<Case[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [caseTypeFilter, setCaseTypeFilter] = useState<CaseType | 'ALL'>('ALL');

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchTriageQueue({ districtCode: district, unrepresentedOnly: false, limit: 100 })
      .then((res) => {
        if (active) setCases(res.data.items);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [district]);

  const filtered = cases.filter((c) => {
    const matchesType = caseTypeFilter === 'ALL' || c.caseType === caseTypeFilter;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      c.cnrNumber.toLowerCase().includes(q) ||
      c.actsSections.toLowerCase().includes(q) ||
      c.courtEstablishment.toLowerCase().includes(q);
    return matchesType && matchesQuery;
  });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
            Case Registry &bull; {district === 'KHORDHA_BBSR' ? 'Bhubaneswar (Khordha)' : 'Cuttack'}
          </p>
          <h1 className="font-heading text-2xl sm:text-3xl font-semibold text-court-brown">
            District Court Case Dossiers
          </h1>
        </div>
      </div>

      {/* Search & Type Filter */}
      <div className="bg-surface-white border border-border-default rounded-lg p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-court-brown-light" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by CNR number, Act/Section (e.g. BNS 303, NDPS), or Court..."
            className="w-full pl-9 pr-4 py-2 rounded-md border border-border-default bg-parchment/30 text-sm text-court-brown focus:outline-none focus:border-brass"
          />
        </div>
        <select
          value={caseTypeFilter}
          onChange={(e) => setCaseTypeFilter(e.target.value as CaseType | 'ALL')}
          aria-label="Filter by case type"
          className="px-3 py-2 rounded-md border border-border-default bg-surface-white text-sm text-court-brown focus:outline-none focus:border-brass"
        >
          <option value="ALL">All Case Types</option>
          <option value="BAIL">Bail</option>
          <option value="CRIMINAL_SESSIONS">Criminal Sessions</option>
          <option value="CRIMINAL_MAGISTRATE">Criminal Magistrate</option>
          <option value="CIVIL">Civil</option>
          <option value="FAMILY">Family</option>
          <option value="EXECUTION">Execution</option>
        </select>
      </div>

      {loading ? (
        <SkeletonTable rows={6} />
      ) : filtered.length === 0 ? (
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((c) => (
            <Link
              key={c.id}
              to={`/cases/${c.id}`}
              className="bg-surface-white border border-border-default rounded-xl p-5 hover:border-brass transition-colors space-y-3 flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-court-brown">{c.cnrNumber}</span>
                  <PriorityBadge tier={c.priorityTier} />
                </div>
                <p className="text-xs font-medium text-court-brown-light">
                  {c.courtEstablishment} &bull; <span className="font-mono text-brass-muted">{c.actsSections}</span>
                </p>
                <p className="text-xs text-court-brown-light line-clamp-2 leading-relaxed">
                  {c.caseSummaryText}
                </p>
              </div>

              <div className="pt-3 border-t border-border-default flex items-center justify-between text-xs font-mono">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1 text-court-brown">
                    <Clock size={12} className="text-brass-muted" />
                    ~{c.predictedDurationMins}m
                  </span>
                  {c.isEligibleLegalAid && (
                    <span className="inline-flex items-center gap-1 text-status-hearing">
                      <ShieldCheck size={12} /> Sec.12 Eligible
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
      )}
    </div>
  );
}
