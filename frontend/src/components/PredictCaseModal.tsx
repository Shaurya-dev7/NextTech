import { useEffect, useState, type FormEvent } from 'react';
import { X, BrainCircuit, Clock, CalendarDays, PlusCircle } from 'lucide-react';
import { PriorityBadge } from './Badges';
import { useApp } from '../context/useApp';
import { intakeNewCase, predictNewCase } from '../services/api';
import type { Case, DistrictCode, PredictRequestPayload, PredictResponse } from '../types';

const CASE_TYPES = [
  { value: 'BAIL_APPLICATION', domain: 'BAIL', label: 'Bail Application (BLAPL / Regular Bail)' },
  { value: 'GR_CRIMINAL', domain: 'CRIMINAL', label: 'G.R. Criminal Case' },
  { value: 'SESSIONS_TRIAL', domain: 'CRIMINAL', label: 'Sessions Trial (S.T.)' },
  { value: 'EXCISE_COMPLAINT', domain: 'CRIMINAL', label: 'Excise Complaint (2(a)CC)' },
  { value: 'COMPLAINT_CASE', domain: 'COMPLAINT_NI', label: 'Complaint / NI Act (1C.C.)' },
  { value: 'CIVIL_SUIT', domain: 'CIVIL', label: 'Civil Suit (C.S.)' },
  { value: 'FAMILY_MATRIMONIAL', domain: 'FAMILY_MISC', label: 'Family / Matrimonial' },
];

const STAGES = ['BAIL', 'APPEARANCE', 'SUMMONS_DEFECTS', 'CHARGE', 'HEARING', 'EVIDENCE', 'JUDGEMENT'];

export function PredictCaseModal({
  open,
  onClose,
  onCaseCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCaseCreated?: (created: Case) => void;
}) {
  const { district, addToast } = useApp();
  const [selectedDistrict, setSelectedDistrict] = useState<DistrictCode>(district);
  const [caseType, setCaseType] = useState('BAIL_APPLICATION');
  const [purposeStage, setPurposeStage] = useState('BAIL');
  const [daysInDetention, setDaysInDetention] = useState(74);
  const [adjournments, setAdjournments] = useState(4);
  const [scSt, setScSt] = useState<'NONE' | 'SC' | 'ST'>('SC');
  const [bpl, setBpl] = useState(true);
  const [isWoman, setIsWoman] = useState(false);
  const [hasLawyer, setHasLawyer] = useState(false);
  const [summaryText, setSummaryText] = useState(
    'Undertrial petitioner in Jharpada Jail for 74 days under BNS 303(2). Sole caregiver of minor child; suffers chronic asthma without counsel.',
  );

  const [submitting, setSubmitting] = useState(false);
  const [intaking, setIntaking] = useState(false);
  const [result, setResult] = useState<PredictResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const domain = CASE_TYPES.find((c) => c.value === caseType)?.domain ?? 'CRIMINAL';

  const buildPayload = (uniqueSuffix = false): PredictRequestPayload => {
    const prefix = selectedDistrict === 'KHORDHA_BBSR' ? 'ODKH' : 'ODCU';
    const tail = uniqueSuffix ? Math.floor(100000 + Math.random() * 899999).toString() : '01009988';
    return {
      cnr_number: `${prefix}${tail.slice(0, 8)}2026`,
      district_code: selectedDistrict,
      canonical_case_type: caseType,
      case_domain: domain,
      canonical_purpose: purposeStage,
      case_summary_text: summaryText.trim(),
      days_in_detention: daysInDetention,
      is_in_detention: daysInDetention > 0 ? 1 : 0,
      has_lawyer: hasLawyer ? 1 : 0,
      days_unrepresented: hasLawyer ? 0 : Math.max(15, daysInDetention),
      adjournment_count: adjournments,
      sc_st: scSt,
      bpl: bpl ? 1 : 0,
      is_woman: isWoman ? 1 : 0,
      annual_income_inr: bpl ? 85000 : 380000,
      is_eligible_legal_aid: scSt !== 'NONE' || bpl || isWoman || daysInDetention > 0 ? 1 : 0,
      case_age_days: Math.max(30, daysInDetention + adjournments * 18),
    };
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (summaryText.trim().length < 10) {
      addToast({ type: 'warning', title: 'Summary Too Short', message: 'Enter at least 10 characters of case narrative.' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await predictNewCase(buildPayload(false));
      setResult(res.data);
      addToast({
        type: 'success',
        title: 'Live InLegalBERT + XGBoost Prediction Ready',
        message: `Urgency ${res.data.urgencyScore}/100 [${res.data.priorityTier}] • ${res.data.estimatedLifespan.formattedYmd}`,
      });
    } catch (err: unknown) {
      const msg = (err as { error?: { message?: string } })?.error?.message || 'Prediction failed.';
      addToast({ type: 'error', title: 'Inference Error', message: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterPetition = async () => {
    if (summaryText.trim().length < 10) return;
    setIntaking(true);
    try {
      const res = await intakeNewCase(buildPayload(true));
      addToast({
        type: 'success',
        title: 'Petition Added to Live Queue',
        message: `Registered ${res.data.cnrNumber} (${res.data.priorityTier}) in ${selectedDistrict === 'KHORDHA_BBSR' ? 'Bhubaneswar' : 'Cuttack'}.`,
      });
      onCaseCreated?.(res.data);
      onClose();
    } catch (err: unknown) {
      const msg = (err as { error?: { message?: string } })?.error?.message || 'Failed to register case.';
      addToast({ type: 'error', title: 'Intake Error', message: msg });
    } finally {
      setIntaking(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 bg-court-brown/40 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="predict-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
      >
        <div className="pointer-events-auto w-full max-w-2xl bg-surface-white border border-border-strong rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
          <div className="p-5 border-b border-border-default flex items-center justify-between bg-parchment/50">
            <div className="flex items-center gap-2.5">
              <BrainCircuit size={20} className="text-brass" />
              <div>
                <h2 id="predict-modal-title" className="font-heading text-lg font-semibold text-court-brown">
                  Simulate &amp; Predict Case (InLegalBERT + XGBoost + SHAP)
                </h2>
                <p className="text-xs text-court-brown-light">Live inference via POST /api/predict &amp; queue intake</p>
              </div>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-md hover:bg-parchment-dark" aria-label="Close modal">
              <X size={18} />
            </button>
          </div>

          <div className="p-5 overflow-y-auto space-y-5">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-court-brown mb-1">District</label>
                  <select
                    value={selectedDistrict}
                    onChange={(e) => setSelectedDistrict(e.target.value as DistrictCode)}
                    className="w-full px-2.5 py-2 rounded border border-border-default text-xs bg-surface-white text-court-brown"
                  >
                    <option value="KHORDHA_BBSR">Bhubaneswar (Khordha)</option>
                    <option value="CUTTACK">Cuttack</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-court-brown mb-1">Case Type</label>
                  <select
                    value={caseType}
                    onChange={(e) => setCaseType(e.target.value)}
                    className="w-full px-2.5 py-2 rounded border border-border-default text-xs bg-surface-white text-court-brown"
                  >
                    {CASE_TYPES.map((ct) => (
                      <option key={ct.value} value={ct.value}>
                        {ct.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-court-brown mb-1">Stage / Purpose</label>
                  <select
                    value={purposeStage}
                    onChange={(e) => setPurposeStage(e.target.value)}
                    className="w-full px-2.5 py-2 rounded border border-border-default text-xs bg-surface-white text-court-brown"
                  >
                    {STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-court-brown mb-1">Days in Detention</label>
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    value={daysInDetention}
                    onChange={(e) => setDaysInDetention(Math.max(0, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded border border-border-default text-xs font-mono text-court-brown"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-court-brown mb-1">Adjournments</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={adjournments}
                    onChange={(e) => setAdjournments(Math.max(0, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded border border-border-default text-xs font-mono text-court-brown"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-court-brown mb-1">SC/ST Category</label>
                  <select
                    value={scSt}
                    onChange={(e) => setScSt(e.target.value as 'NONE' | 'SC' | 'ST')}
                    className="w-full px-2.5 py-2 rounded border border-border-default text-xs bg-surface-white text-court-brown"
                  >
                    <option value="NONE">General / None</option>
                    <option value="SC">SC (Section 12(a))</option>
                    <option value="ST">ST (Section 12(a))</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-5 text-xs font-medium text-court-brown">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={bpl} onChange={(e) => setBpl(e.target.checked)} className="accent-court-brown" />
                  BPL / Income &le; &#8377;3,00,000
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={isWoman} onChange={(e) => setIsWoman(e.target.checked)} className="accent-court-brown" />
                  Woman Petitioner
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={hasLawyer} onChange={(e) => setHasLawyer(e.target.checked)} className="accent-court-brown" />
                  Already Has Lawyer
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-court-brown mb-1">Petition / FIR Narrative (Read by InLegalBERT)</label>
                <textarea
                  rows={3}
                  value={summaryText}
                  onChange={(e) => setSummaryText(e.target.value)}
                  className="w-full px-3 py-2 rounded border border-border-default text-xs text-court-brown focus:outline-none focus:border-brass"
                />
              </div>

              <div className="flex justify-end gap-2.5">
                <button
                  type="submit"
                  disabled={submitting || intaking}
                  className="px-5 py-2 rounded-md bg-court-brown text-parchment text-xs font-semibold hover:bg-court-brown-light disabled:opacity-60 transition-colors"
                >
                  {submitting ? 'Running InLegalBERT + XGBoost...' : 'Run Live Prediction'}
                </button>
              </div>
            </form>

            {result && (
              <div className="bg-parchment border border-brass/40 rounded-xl p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="bg-surface-white rounded-lg p-3 border border-border-default">
                    <p className="text-[11px] font-mono text-court-brown-light flex items-center gap-1">
                      <CalendarDays size={12} className="text-brass" /> Predicted Lifespan
                    </p>
                    <p className="font-heading text-base font-bold text-court-brown mt-0.5">
                      {result.estimatedLifespan.formattedYmd}
                    </p>
                    <p className="text-[11px] font-mono text-court-brown-light">
                      {result.estimatedLifespan.rangeFormatted}
                    </p>
                  </div>
                  <div className="bg-surface-white rounded-lg p-3 border border-border-default">
                    <p className="text-[11px] font-mono text-court-brown-light flex items-center gap-1">
                      <Clock size={12} className="text-brass" /> Next Hearing Slot
                    </p>
                    <p className="font-mono text-xl font-bold text-court-brown mt-0.5">
                      {result.estimatedHearingMins} mins
                    </p>
                  </div>
                  <div className="bg-surface-white rounded-lg p-3 border border-border-default">
                    <p className="text-[11px] font-mono text-court-brown-light">Urgency Score</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-heading text-xl font-bold text-court-brown">
                        {result.urgencyScore.toFixed(1)}/100
                      </span>
                      <PriorityBadge tier={result.priorityTier} />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-mono uppercase tracking-wider text-brass-muted font-semibold">
                    SHAP Feature Contributions
                  </p>
                  {result.topShapReasons.map((r) => {
                    const signed = r.signedValue ?? (r.direction === 'negative' ? -r.value : r.value);
                    return (
                      <div key={r.feature} className="flex items-center justify-between text-xs">
                        <span className="text-court-brown">{r.label}</span>
                        <span className={`font-mono font-semibold ${signed >= 0 ? 'text-tier-critical' : 'text-status-hearing'}`}>
                          {signed >= 0 ? `+${signed.toFixed(2)}` : signed.toFixed(2)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-border-default flex items-center justify-between gap-3">
                  <p className="text-[11px] text-court-brown-light">
                    Ready for filing? Add directly to the active DLSA triage queue.
                  </p>
                  <button
                    type="button"
                    disabled={intaking}
                    onClick={handleRegisterPetition}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brass text-court-brown text-xs font-semibold hover:bg-brass-light disabled:opacity-60 transition-colors shrink-0"
                  >
                    <PlusCircle size={13} />
                    {intaking ? 'Registering...' : 'Add Petition to Live Queue'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
