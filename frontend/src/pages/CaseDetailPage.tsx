import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Clock, Languages, Send, ShieldCheck, Scale, CalendarDays, UserCheck } from 'lucide-react';
import { PriorityBadge } from '../components/Badges';
import { SkeletonCard } from '../components/SkeletonLoader';
import { EmptyState } from '../components/EmptyState';
import { useApp } from '../context/useApp';
import { fetchCaseById, previewNotification } from '../services/api';
import type { Case, NotificationPreview } from '../types';

export function CaseDetailPage() {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();
  const { addToast } = useApp();
  const [item, setItem] = useState<Case | null>(null);
  const [settledId, setSettledId] = useState<string>('');
  const [notFoundId, setNotFoundId] = useState<string>('');
  const loading = Boolean(caseId) && settledId !== caseId;
  const notFound = Boolean(caseId) && notFoundId === caseId;

  // Bilingual Notification Preview
  const [alertLang, setAlertLang] = useState<'EN' | 'OR'>('OR');
  const [preview, setPreview] = useState<NotificationPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    if (!caseId) return;
    let active = true;
    fetchCaseById(caseId)
      .then((res) => {
        if (!active) return;
        setItem(res.data);
        setNotFoundId('');
        if (res.data.bilingualAlert) {
          setPreview({
            caseId: res.data.id,
            english: res.data.bilingualAlert.english,
            odia: res.data.bilingualAlert.odia,
            dispatchStatus: 'PREVIEWED',
          });
        } else {
          setPreview(null);
        }
      })
      .catch(() => {
        if (active) setNotFoundId(caseId);
      })
      .finally(() => {
        if (active) setSettledId(caseId);
      });
    return () => {
      active = false;
    };
  }, [caseId]);

  const handleLoadPreview = async () => {
    if (!item) return;
    setPreviewLoading(true);
    try {
      const res = await previewNotification(item.id, 'BOTH');
      setPreview(res.data);
      addToast({ type: 'info', title: 'Alert Template Rendered', message: 'English & Odia Unicode preview ready.' });
    } catch {
      addToast({ type: 'error', title: 'Preview Error', message: 'Failed to generate alert preview.' });
    } finally {
      setPreviewLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8 space-y-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (notFound || !item) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <EmptyState
          title="Case Record Not Found"
          description="The requested CNR or Case UUID could not be located in this jurisdiction."
          actionLabel="Back to Case Registry"
          onAction={() => navigate('/cases')}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8 space-y-6">
      <Link to="/cases" className="inline-flex items-center gap-1.5 text-sm font-medium text-court-brown-light hover:text-court-brown">
        <ArrowLeft size={15} /> Back to Case Registry
      </Link>

      {/* Dossier Header */}
      <div className="bg-surface-white border border-border-strong rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <h1 className="font-mono text-2xl font-bold text-court-brown">{item.cnrNumber}</h1>
              <PriorityBadge tier={item.priorityTier} />
            </div>
            <p className="text-sm text-court-brown-light">
              {item.courtEstablishment} &bull; <span className="font-mono text-brass-muted">{item.actsSections}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-left sm:text-right">
            <div>
              <p className="text-xs text-court-brown-light flex items-center sm:justify-end gap-1">
                <CalendarDays size={12} className="text-brass" /> Est. Case Lifespan
              </p>
              <p className="font-heading text-xl font-bold text-court-brown">
                {item.estimatedLifespan?.formattedYmd || `${item.caseAgeDays} Days`}
              </p>
              {item.estimatedLifespan?.rangeFormatted && (
                <p className="text-[11px] font-mono text-court-brown-light">
                  {item.estimatedLifespan.rangeFormatted}
                </p>
              )}
            </div>
            <div>
              <p className="text-xs text-court-brown-light">Urgency Score</p>
              <p className="font-heading text-2xl font-bold text-court-brown">{item.urgencyScore?.toFixed(1)}/100</p>
            </div>
            <div>
              <p className="text-xs text-court-brown-light">Next Hearing Slot</p>
              <p className="font-mono text-xl font-bold text-court-brown">
                ~{item.predictedDurationMins}m <span className="text-xs font-normal">&plusmn;{item.durationConfidenceMins}m</span>
              </p>
            </div>
          </div>
        </div>

        {/* Statutory Metadata Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-border-default text-xs">
          <div>
            <p className="text-court-brown-light">Stage</p>
            <p className="font-mono font-semibold text-court-brown">{item.hearingStage}</p>
          </div>
          <div>
            <p className="text-court-brown-light">Custody Status</p>
            <p className="font-mono font-semibold text-court-brown">
              {item.isInDetention ? `Detained (${item.daysInDetention}d)` : 'Out of Custody'}
            </p>
          </div>
          <div>
            <p className="text-court-brown-light">Live Queue Position</p>
            <p className="font-mono font-semibold text-court-brown">
              {item.livePosition ? `Item #${item.livePosition} (${item.callingWindow})` : 'Not on active board'}
            </p>
          </div>
          <div>
            <p className="text-court-brown-light">Section 12 Tags</p>
            <p className="font-mono font-semibold text-court-brown">{item.vulnerableCategories.join(', ')}</p>
          </div>
        </div>
      </div>

      {/* Assigned Advocate Card (if present) */}
      {item.assignedLawyer && (
        <div className="bg-status-hearing-bg/50 border border-status-hearing/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-status-hearing/15 text-status-hearing flex items-center justify-center">
              <UserCheck size={18} />
            </div>
            <div>
              <p className="text-xs font-mono uppercase text-status-hearing font-semibold">Assigned DLSA Panel Advocate</p>
              <p className="font-heading text-base font-semibold text-court-brown">{item.assignedLawyer.fullName}</p>
              <p className="text-xs font-mono text-court-brown-light">
                {item.assignedLawyer.barEnrollmentNo} &bull; {item.assignedLawyer.yearsExperience} yrs experience
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {item.assignedLawyer.specializations.map((sp) => (
              <span key={sp} className="px-2.5 py-0.5 rounded bg-surface-white border border-border-default text-xs font-mono text-court-brown">
                {sp}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Petition Summary + SHAP Waterfall */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-surface-white border border-border-default rounded-xl p-6 space-y-3">
            <h2 className="font-heading text-lg font-semibold text-court-brown flex items-center gap-2">
              <Scale size={18} className="text-brass" /> Petition &amp; FIR Summary
            </h2>
            <p className="text-sm text-court-brown-light leading-relaxed">{item.caseSummaryText}</p>
            <div className="flex flex-wrap gap-4 pt-2 text-xs font-mono text-court-brown-light">
              <span>Filing Date: {item.filingDate}</span>
              <span>Adjournments: {item.adjournmentCount}</span>
              <span>Witnesses: {item.numWitnesses}</span>
            </div>
          </div>

          {/* Bilingual EN / Odia Alert Card */}
          <div className="bg-surface-white border border-border-default rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-heading text-lg font-semibold text-court-brown flex items-center gap-2">
                <Languages size={18} className="text-brass" /> Litigant Calling Alert (EN / ଓଡ଼ିଆ)
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setAlertLang('EN')}
                  className={`px-2.5 py-1 rounded text-xs font-mono font-semibold ${
                    alertLang === 'EN' ? 'bg-court-brown text-parchment' : 'bg-parchment text-court-brown-light'
                  }`}
                >
                  English
                </button>
                <button
                  onClick={() => setAlertLang('OR')}
                  className={`px-2.5 py-1 rounded text-xs font-mono font-semibold ${
                    alertLang === 'OR' ? 'bg-court-brown text-parchment' : 'bg-parchment text-court-brown-light'
                  }`}
                >
                  ଓଡ଼ିଆ (Odia)
                </button>
              </div>
            </div>

            {preview ? (
              <pre className={`whitespace-pre-wrap rounded-lg bg-parchment border border-border-default p-4 text-xs leading-relaxed text-court-brown ${alertLang === 'OR' ? 'font-odia' : 'font-mono'}`}>
                {alertLang === 'OR' ? preview.odia : preview.english}
              </pre>
            ) : (
              <p className="text-xs text-court-brown-light">
                Generate a deterministic English and Odia Unicode calling notification template for this case.
              </p>
            )}

            <button
              onClick={handleLoadPreview}
              disabled={previewLoading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-court-brown text-parchment text-xs font-semibold hover:bg-court-brown-light disabled:opacity-60 transition-colors"
            >
              <Send size={13} />
              {previewLoading ? 'Generating Template...' : preview ? 'Refresh Alert Preview' : 'Preview Bilingual Alert'}
            </button>
          </div>
        </div>

        {/* Right: SHAP Breakdown */}
        <div className="lg:col-span-5 bg-surface-white border border-border-default rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-lg font-semibold text-court-brown">SHAP Explainability</h2>
            <span className="inline-flex items-center gap-1 text-xs font-mono text-status-hearing">
              <ShieldCheck size={14} /> Auditable
            </span>
          </div>

          <div className="space-y-3.5">
            {(item.shapExplanation ?? []).map((s) => {
              const signed = s.signedValue ?? (s.direction === 'negative' ? -s.value : s.value);
              const widthPct = Math.min(100, Math.abs(signed) * 3.5);
              return (
                <div key={s.feature} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-court-brown">{s.label}</span>
                    <span className={`font-mono font-semibold ${signed >= 0 ? 'text-tier-critical' : 'text-status-hearing'}`}>
                      {signed >= 0 ? `+${signed.toFixed(2)}` : signed.toFixed(2)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-parchment-dark overflow-hidden">
                    <div
                      className={`h-full rounded-full ${signed >= 0 ? 'bg-tier-critical' : 'bg-status-hearing'}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-border-default text-xs text-court-brown-light flex items-center gap-1.5">
            <Clock size={13} className="text-brass-muted" />
            <span>
              InLegalBERT Complexity: <strong className="font-mono text-court-brown">{item.complexityScore?.toFixed(1)}/100</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
