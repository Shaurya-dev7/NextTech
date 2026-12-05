import { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { TrendingDown, TrendingUp, Scale, Clock, ShieldCheck } from 'lucide-react';
import { SkeletonCard } from '../components/SkeletonLoader';
import { useApp } from '../context/useApp';
import { fetchAnalyticsImpact, fetchAuditLogs } from '../services/api';
import type { AnalyticsImpact, AuditLogEntry } from '../types';

export function AnalyticsPage() {
  const { district } = useApp();
  const [data, setData] = useState<AnalyticsImpact | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [settledDistrict, setSettledDistrict] = useState<string>('');
  const loading = settledDistrict !== district;

  useEffect(() => {
    let active = true;
    Promise.all([fetchAnalyticsImpact({ districtCode: district }), fetchAuditLogs(12)])
      .then(([impactRes, auditRes]) => {
        if (!active) return;
        setData(impactRes.data);
        setAuditLogs(auditRes.data);
      })
      .finally(() => {
        if (active) setSettledDistrict(district);
      });
    return () => {
      active = false;
    };
  }, [district]);

  const districtLabel = district === 'KHORDHA_BBSR' ? 'Bhubaneswar (Khordha)' : 'Cuttack';

  if (loading || !data) {
    return (
      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
        <div className="skeleton h-8 w-72" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    );
  }

  const equityChartData = [
    {
      category: 'SC / ST',
      'Manual FIFO Baseline': data.manualFifoBaseline.avgDaysToLegalAidScSt,
      'NyayaSetu Optimized': data.nyayasetuOptimized.avgDaysToLegalAidScSt,
    },
    {
      category: 'BPL',
      'Manual FIFO Baseline': data.manualFifoBaseline.avgDaysToLegalAidBpl,
      'NyayaSetu Optimized': data.nyayasetuOptimized.avgDaysToLegalAidBpl,
    },
    {
      category: 'General Eligible',
      'Manual FIFO Baseline': data.manualFifoBaseline.avgDaysToLegalAidGeneral,
      'NyayaSetu Optimized': data.nyayasetuOptimized.avgDaysToLegalAidGeneral,
    },
  ];

  const courtroomChartData = [
    {
      metric: 'Morning Utilization (%)',
      'Manual FIFO Baseline': data.manualFifoBaseline.morningUtilizationPct,
      'NyayaSetu Optimized': data.nyayasetuOptimized.morningUtilizationPct,
    },
    {
      metric: 'Afternoon Spillover (%)',
      'Manual FIFO Baseline': data.manualFifoBaseline.afternoonSpilloverPct,
      'NyayaSetu Optimized': data.nyayasetuOptimized.afternoonSpilloverPct,
    },
  ];

  const maeChartData = [
    {
      metric: 'Duration MAE (mins)',
      'Manual FIFO Baseline': data.manualFifoBaseline.durationMaeMinutes,
      'NyayaSetu Optimized': data.nyayasetuOptimized.durationMaeMinutes,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-8">
      <div>
        <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
          Before vs. After Simulation &bull; {districtLabel}
        </p>
        <h1 className="font-heading text-2xl sm:text-3xl font-semibold text-court-brown">
          Judicial Efficiency &amp; Legal Aid Equity Analytics
        </h1>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-white border border-border-default rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-court-brown-light">
            <span>SC/ST Counsel Wait</span>
            <TrendingDown size={15} className="text-status-hearing" />
          </div>
          <p className="font-heading text-3xl font-semibold text-court-brown">
            {data.nyayasetuOptimized.avgDaysToLegalAidScSt}d
          </p>
          <p className="text-xs font-mono text-status-hearing">
            -{(data.manualFifoBaseline.avgDaysToLegalAidScSt - data.nyayasetuOptimized.avgDaysToLegalAidScSt).toFixed(1)}d vs FIFO
          </p>
        </div>

        <div className="bg-surface-white border border-border-default rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-court-brown-light">
            <span>Morning Utilization</span>
            <TrendingUp size={15} className="text-status-hearing" />
          </div>
          <p className="font-heading text-3xl font-semibold text-court-brown">
            {data.nyayasetuOptimized.morningUtilizationPct}%
          </p>
          <p className="text-xs font-mono text-status-hearing">
            +{(data.nyayasetuOptimized.morningUtilizationPct - data.manualFifoBaseline.morningUtilizationPct).toFixed(1)}% uplift
          </p>
        </div>

        <div className="bg-surface-white border border-border-default rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-court-brown-light">
            <span>Afternoon Spillover</span>
            <Scale size={15} className="text-brass" />
          </div>
          <p className="font-heading text-3xl font-semibold text-court-brown">
            {data.nyayasetuOptimized.afternoonSpilloverPct}%
          </p>
          <p className="text-xs font-mono text-status-hearing">
            down from {data.manualFifoBaseline.afternoonSpilloverPct}%
          </p>
        </div>

        <div className="bg-surface-white border border-border-default rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-court-brown-light">
            <span>Duration Prediction MAE</span>
            <Clock size={15} className="text-brass" />
          </div>
          <p className="font-heading text-3xl font-semibold text-court-brown">
            {data.nyayasetuOptimized.durationMaeMinutes} min
          </p>
          <p className="text-xs font-mono text-status-hearing">
            vs {data.manualFifoBaseline.durationMaeMinutes} min baseline
          </p>
        </div>
      </div>

      {/* Recharts Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface-white border border-border-default rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-heading text-lg font-semibold text-court-brown">
              Legal Aid Equity: Mean Days to Counsel Assignment
            </h2>
            <p className="text-xs text-court-brown-light">Lower days indicate faster representation for Section 12 categories.</p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={equityChartData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5DFD6" />
                <XAxis dataKey="category" tick={{ fill: '#2E1A12', fontSize: 12 }} />
                <YAxis tick={{ fill: '#4A2E1F', fontSize: 12 }} unit="d" />
                <Tooltip />
                <Legend />
                <Bar dataKey="Manual FIFO Baseline" fill="#C9BFA8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="NyayaSetu Optimized" fill="#2E1A12" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-surface-white border border-border-default rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-heading text-lg font-semibold text-court-brown">
              Courtroom Utilization vs. Spillover Rate
            </h2>
            <p className="text-xs text-court-brown-light">Higher morning utilization &amp; sharply lower afternoon spillover.</p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={courtroomChartData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5DFD6" />
                <XAxis dataKey="metric" tick={{ fill: '#2E1A12', fontSize: 12 }} />
                <YAxis tick={{ fill: '#4A2E1F', fontSize: 12 }} unit="%" />
                <Tooltip />
                <Legend />
                <Bar dataKey="Manual FIFO Baseline" fill="#C9BFA8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="NyayaSetu Optimized" fill="#B58124" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Chart 3: Duration Prediction Error */}
      <div className="bg-surface-white border border-border-default rounded-xl p-6 space-y-4">
        <div>
          <h2 className="font-heading text-lg font-semibold text-court-brown">
            Hearing Duration Estimation Error (MAE in Minutes)
          </h2>
          <p className="text-xs text-court-brown-light">
            Comparing flat manual time blocks against InLegalBERT + XGBoost duration regression.
          </p>
        </div>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart layout="vertical" data={maeChartData} margin={{ top: 10, right: 24, left: 24, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5DFD6" />
              <XAxis type="number" tick={{ fill: '#4A2E1F', fontSize: 12 }} unit="m" />
              <YAxis type="category" dataKey="metric" tick={{ fill: '#2E1A12', fontSize: 12 }} width={140} />
              <Tooltip />
              <Legend />
              <Bar dataKey="Manual FIFO Baseline" fill="#C9BFA8" radius={[0, 4, 4, 0]} />
              <Bar dataKey="NyayaSetu Optimized" fill="#059669" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Immutable Audit Trail */}
      <div className="bg-surface-white border border-border-default rounded-xl overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-border-default bg-parchment/40 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-lg font-semibold text-court-brown flex items-center gap-2">
              <ShieldCheck size={17} className="text-status-hearing" />
              Immutable Judicial Audit Trail
            </h2>
            <p className="text-xs text-court-brown-light">
              Live append-only ledger of lawyer assignments, cause-list solves, and petition intakes.
            </p>
          </div>
          <span className="text-xs font-mono text-brass-muted">{auditLogs.length} recent events</span>
        </div>

        {auditLogs.length === 0 ? (
          <div className="p-6 text-xs text-court-brown-light">
            No mutations recorded in this session yet — assign an advocate on Triage or optimize a cause list on Scheduler to see live entries here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-surface-muted border-b border-border-default font-mono uppercase text-court-brown-light">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Actor Role</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default font-mono">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-parchment/30">
                    <td className="py-2.5 px-4 text-court-brown-light whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="px-2 py-0.5 rounded bg-parchment-dark text-court-brown">{log.actorRole}</span>
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-court-brown">{log.action}</td>
                    <td className="py-2.5 px-4 text-court-brown-light">
                      {log.entityType}:{log.entityId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
