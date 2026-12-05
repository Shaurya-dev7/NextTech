import type {
  Case, LawyerMatch, AgentRecommendation,
  CauseListSlot, ScheduleMetrics, AnalyticsImpact,
  NotificationPreview, PublicDisplaySlot, PublicTrackResult,
  ApiResponse, PaginatedData, Courtroom, LegalAidAssignment,
  DistrictCode, PriorityTier, SittingMode, LiveStatus, UserRole,
  SystemHealth, LifespanEstimate, ShapFactor, AuditLogEntry,
  PredictRequestPayload, PredictResponse, AssignedLawyerSummary,
} from '../types';
import * as mock from '../data/mockOdishaCourtData';

const IS_LOCALHOST =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
const CONFIGURED_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const USING_RELATIVE_PROXY = !CONFIGURED_BASE || CONFIGURED_BASE === '/api';
const API_ORIGIN = USING_RELATIVE_PROXY
  ? ''
  : CONFIGURED_BASE.replace(/\/api(?:\/v1)?$/, '');
const USE_MOCK = import.meta.env.VITE_USE_MOCK_API === 'true';
const POINTS_LOCALHOST = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(API_ORIGIN);
const SKIP_REMOTE_CALLS = USE_MOCK || (!IS_LOCALHOST && !USING_RELATIVE_PROXY && POINTS_LOCALHOST);

// ── Active RBAC Sandbox Context Headers ──
let activeAuthHeaders: { role: UserRole; district: DistrictCode } = {
  role: 'dlsa_officer',
  district: 'KHORDHA_BBSR',
};

export function setApiAuthHeaders(role: UserRole, district: DistrictCode): void {
  activeAuthHeaders = { role, district };
}

// ── Backend Reachability Tracking ──
let backendOffline = SKIP_REMOTE_CALLS;
const offlineListeners = new Set<(offline: boolean) => void>();

export function getIsBackendOffline(): boolean {
  return backendOffline;
}

export function onBackendStatusChange(cb: (offline: boolean) => void): () => void {
  offlineListeners.add(cb);
  return () => {
    offlineListeners.delete(cb);
  };
}

function setBackendOffline(next: boolean): void {
  if (backendOffline !== next) {
    backendOffline = next;
    offlineListeners.forEach((cb) => cb(next));
  }
}

// ── Helpers ──
function delay(ms = 350): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function wrap<T>(data: T): ApiResponse<T> {
  return {
    success: true,
    data,
    error: null,
    meta: { requestId: `req_${Date.now().toString(36)}`, timestamp: new Date().toISOString() },
  };
}

async function fetchJsonOrFallback<T>(
  urlPath: string,
  init: RequestInit | undefined,
  transform: (raw: any) => T,
  fallbackFn: () => Promise<T>,
): Promise<ApiResponse<T>> {
  if (SKIP_REMOTE_CALLS) {
    setBackendOffline(true);
    return wrap(await fallbackFn());
  }
  try {
    const res = await fetch(`${API_ORIGIN}${urlPath}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeAuthHeaders.role,
        'X-Demo-District': activeAuthHeaders.district,
        ...init?.headers,
      },
    });
    if (!res.ok) {
      if (res.status >= 502 && res.status <= 504) {
        setBackendOffline(true);
        return wrap(await fallbackFn());
      }
      setBackendOffline(false);
      const errBody = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
      throw {
        success: false,
        error: {
          code: `HTTP_${res.status}`,
          message: errBody.detail || errBody?.error?.message || `Server returned ${res.status}`,
        },
      };
    }
    setBackendOffline(false);
    const json = await res.json();
    return wrap(transform(json));
  } catch (err) {
    // Only fall back to mock fixtures when the FastAPI backend is unreachable (network/TypeError)
    if (err instanceof TypeError) {
      setBackendOffline(true);
      return wrap(await fallbackFn());
    }
    throw err;
  }
}

// ── Response Normalizers (snake_case -> camelCase) ──
function normLifespan(raw: any): LifespanEstimate | null {
  if (!raw) return null;
  return {
    totalDays: Number(raw.total_days ?? raw.totalDays ?? 0),
    years: Number(raw.years ?? 0),
    months: Number(raw.months ?? 0),
    days: Number(raw.days ?? 0),
    formattedYmd: String(raw.formatted_ymd ?? raw.formattedYmd ?? ''),
    rangeFormatted: String(raw.range_formatted ?? raw.rangeFormatted ?? ''),
  };
}

function normShapList(rawList: any): ShapFactor[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((s: any) => {
    const signed = Number(s.signed_value ?? s.shap_value ?? s.value ?? 0);
    return {
      feature: String(s.feature ?? ''),
      label: String(s.label ?? s.feature ?? ''),
      value: Math.abs(Number(s.value ?? signed)),
      signedValue: signed,
      direction: s.direction === 'negative' || signed < 0 ? 'negative' : 'positive',
      rawValue: s.raw_value ?? s.rawValue,
    };
  });
}

function normAssignedLawyer(raw: any): AssignedLawyerSummary | null {
  if (!raw) return null;
  return {
    lawyerId: String(raw.lawyer_id ?? raw.lawyerId ?? ''),
    fullName: String(raw.full_name ?? raw.fullName ?? ''),
    barEnrollmentNo: String(raw.bar_enrollment_no ?? raw.barEnrollmentNo ?? ''),
    specializations: Array.isArray(raw.specializations) ? raw.specializations : [],
    yearsExperience: Number(raw.years_experience ?? raw.yearsExperience ?? 0),
  };
}

function normCase(c: any): Case {
  return {
    id: String(c.id ?? c.case_id),
    cnrNumber: String(c.cnr_number ?? c.cnrNumber ?? ''),
    districtCode: (c.district_code ?? c.districtCode ?? 'KHORDHA_BBSR') as DistrictCode,
    courtEstablishment: String(c.court_establishment ?? c.courtEstablishment ?? ''),
    caseType: String(c.case_type ?? c.caseType ?? 'CRIMINAL_SESSIONS'),
    canonicalCaseType: c.canonical_case_type ?? c.canonicalCaseType,
    caseDomain: c.case_domain ?? c.caseDomain,
    actsSections: String(c.acts_sections ?? c.actsSections ?? ''),
    hearingStage: String(c.hearing_stage ?? c.hearingStage ?? 'ARGUMENTS'),
    canonicalPurpose: c.canonical_purpose ?? c.canonicalPurpose,
    caseSummaryText: String(c.case_summary_text ?? c.caseSummaryText ?? ''),
    documentStoragePath: c.document_storage_path ?? c.documentStoragePath ?? null,
    filingDate: String(c.filing_date ?? c.filingDate ?? '2018-06-15'),
    caseAgeDays: Number(c.case_age_days ?? c.caseAgeDays ?? 0),
    isInDetention: Boolean(c.is_in_detention ?? c.isInDetention),
    daysInDetention: Number(c.days_in_detention ?? c.daysInDetention ?? 0),
    hasLawyer: Boolean(c.has_lawyer ?? c.hasLawyer),
    daysUnrepresented: Number(c.days_unrepresented ?? c.daysUnrepresented ?? 0),
    vulnerableCategories: c.vulnerable_categories ?? c.vulnerableCategories ?? ['NONE'],
    annualIncomeInr: c.annual_income_inr ?? c.annualIncomeInr ?? null,
    isEligibleLegalAid: Boolean(c.is_eligible_legal_aid ?? c.isEligibleLegalAid),
    eligibilityReasons: c.eligibility_reasons ?? c.eligibilityReasons,
    districtMlRank: c.district_ml_rank ?? c.districtMlRank ?? null,
    adjournmentCount: Number(c.adjournment_count ?? c.adjournmentCount ?? 0),
    numWitnesses: Number(c.num_witnesses ?? c.numWitnesses ?? 0),
    numParties: Number(c.num_parties ?? c.numParties ?? 2),
    complexityScore: c.complexity_score ?? c.complexityScore ?? null,
    urgencyScore: c.urgency_score ?? c.urgencyScore ?? null,
    priorityTier: (c.priority_tier ?? c.priorityTier ?? 'ROUTINE') as PriorityTier,
    predictedDurationMins: c.predicted_duration_mins ?? c.estimated_hearing_mins ?? c.predictedDurationMins ?? null,
    durationConfidenceMins: c.duration_confidence_mins ?? c.durationConfidenceMins ?? 4,
    estimatedLifespan: normLifespan(c.estimated_lifespan ?? c.estimatedLifespan),
    shapExplanation: normShapList(c.top_shap_reasons ?? c.shap_explanation ?? c.shapExplanation),
    assignedLawyer: normAssignedLawyer(c.assigned_lawyer ?? c.assignedLawyer),
    livePosition: c.live_position ?? c.livePosition ?? null,
    callingWindow: c.calling_window ?? c.callingWindow ?? null,
    bilingualAlert: c.bilingual_alert ?? c.bilingualAlert ?? null,
    status: c.status ?? 'PENDING',
    version: Number(c.version ?? 1),
    createdAt: String(c.created_at ?? c.createdAt ?? ''),
    updatedAt: String(c.updated_at ?? c.updatedAt ?? ''),
  };
}

function normScheduleMetrics(m: any): ScheduleMetrics {
  const src = m ?? {};
  return {
    morningUtilizationPct: Number(src.morning_utilization_pct ?? src.morningUtilizationPct ?? 0),
    afternoonUtilizationPct: Number(src.afternoon_utilization_pct ?? src.afternoonUtilizationPct ?? 0),
    morningBufferRemainingMins: Number(src.morning_buffer_remaining_mins ?? src.morningBufferRemainingMins ?? 0),
    afternoonBufferRemainingMins: Number(src.afternoon_buffer_remaining_mins ?? src.afternoonBufferRemainingMins ?? 0),
    scheduledCount: Number(src.scheduled_count ?? src.scheduledCount ?? 0),
    deferredOverflowCount: Number(src.deferred_overflow_count ?? src.deferredOverflowCount ?? 0),
    routineQuotaTargetPct: src.routine_quota_target_pct != null ? Number(src.routine_quota_target_pct) : 22.0,
    routineQuotaAchievedPct: src.routine_quota_achieved_pct != null ? Number(src.routine_quota_achieved_pct) : undefined,
    morningShortRoutineCount: src.morning_short_routine_count != null ? Number(src.morning_short_routine_count) : undefined,
    avgPriorityAgingBonus: src.avg_priority_aging_bonus != null ? Number(src.avg_priority_aging_bonus) : undefined,
    solverTimeMs: Number(src.solver_time_ms ?? src.solverTimeMs ?? 0),
  };
}

function normSlot(s: any): CauseListSlot {
  return {
    id: String(s.id ?? s.slot_id),
    courtroomId: String(s.courtroom_id ?? s.courtroomId ?? ''),
    caseId: String(s.case_id ?? s.caseId ?? ''),
    scheduleDate: String(s.schedule_date ?? s.scheduleDate ?? ''),
    session: (s.session ?? 'MORNING') as CauseListSlot['session'],
    positionOrder: Number(s.position_order ?? s.position ?? s.positionOrder ?? 1),
    estimatedStartTime: String(s.estimated_start_time ?? s.estimatedStartTime ?? ''),
    estimatedEndTime: String(s.estimated_end_time ?? s.estimatedEndTime ?? ''),
    callingWindow: s.calling_window ?? s.callingWindow,
    predictedDurationMins: Number(s.predicted_duration_mins ?? s.predictedDurationMins ?? 15),
    actualDurationMins: s.actual_duration_mins ?? s.actualDurationMins ?? null,
    liveStatus: (s.live_status ?? s.liveStatus ?? 'WAITING') as LiveStatus,
    version: Number(s.version ?? 1),
    updatedAt: String(s.updated_at ?? s.updatedAt ?? ''),
    cnrNumber: s.cnr_number ?? s.cnrNumber,
    caseType: s.case_type ?? s.caseType,
    actsSections: s.acts_sections ?? s.actsSections,
    hearingStage: s.hearing_stage ?? s.hearingStage,
  };
}

// ── Health ──
export async function fetchHealth(): Promise<ApiResponse<SystemHealth>> {
  return fetchJsonOrFallback(
    '/api/health',
    undefined,
    (raw) => ({
      status: String(raw.status ?? 'ok'),
      modelsReady: Boolean(raw.models_ready),
      models: raw.models ?? {},
      stateStoreMode: String(raw.state_store_mode ?? 'local_csv'),
      firebaseMode: String(raw.firebase_mode ?? 'sandbox_demo'),
      nemotronMode: String(raw.nemotron_mode ?? 'deterministic_fallback'),
      casesLoaded: Number(raw.cases_loaded ?? 0),
      lawyersLoaded: Number(raw.lawyers_loaded ?? 0),
    }),
    async () => ({
      status: 'offline',
      modelsReady: false,
      models: {},
      stateStoreMode: 'mock_fallback',
      firebaseMode: 'offline',
      nemotronMode: 'offline',
      casesLoaded: mock.mockCases.length,
      lawyersLoaded: mock.mockLawyers.length,
    }),
  );
}

// ── Cases & Triage Queue ──
export async function fetchTriageQueue(params?: {
  districtCode?: DistrictCode;
  priorityTier?: PriorityTier;
  unrepresentedOnly?: boolean;
  page?: number;
  limit?: number;
}): Promise<ApiResponse<PaginatedData<Case>>> {
  const qs = new URLSearchParams();
  if (params?.districtCode) qs.set('district_code', params.districtCode);
  if (params?.priorityTier) qs.set('priority_tier', params.priorityTier);
  if (params?.unrepresentedOnly !== undefined) qs.set('unrepresented_only', String(params.unrepresentedOnly));
  if (params?.limit) qs.set('limit', String(params.limit));

  return fetchJsonOrFallback(
    `/api/triage/queue?${qs}`,
    undefined,
    (raw) => ({
      items: (raw.items ?? []).map(normCase),
      total: Number(raw.total ?? 0),
      page: Number(raw.page ?? 1),
      limit: Number(raw.limit ?? 50),
    }),
    async () => {
      await delay();
      let items = [...mock.mockCases];
      if (params?.districtCode) items = items.filter((c) => c.districtCode === params.districtCode);
      if (params?.priorityTier) items = items.filter((c) => c.priorityTier === params.priorityTier);
      if (params?.unrepresentedOnly) items = items.filter((c) => !c.hasLawyer);
      items.sort((a, b) => (b.urgencyScore ?? 0) - (a.urgencyScore ?? 0));
      return { items, total: items.length, page: params?.page ?? 1, limit: params?.limit ?? 50 };
    },
  );
}

export async function fetchCasesDirectory(params?: {
  districtCode?: DistrictCode;
  caseType?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<ApiResponse<PaginatedData<Case>>> {
  const qs = new URLSearchParams();
  if (params?.districtCode) qs.set('district_code', params.districtCode);
  if (params?.caseType && params.caseType !== 'ALL') qs.set('case_type', params.caseType);
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));

  return fetchJsonOrFallback(
    `/api/cases?${qs}`,
    undefined,
    (raw) => ({
      items: (raw.items ?? []).map(normCase),
      total: Number(raw.total ?? 0),
      page: Number(raw.page ?? 1),
      limit: Number(raw.limit ?? 24),
    }),
    async () => {
      await delay();
      let items = [...mock.mockCases];
      if (params?.districtCode) items = items.filter((c) => c.districtCode === params.districtCode);
      if (params?.caseType && params.caseType !== 'ALL') items = items.filter((c) => c.caseType === params.caseType);
      if (params?.search?.trim()) {
        const q = params.search.trim().toLowerCase();
        items = items.filter(
          (c) =>
            c.cnrNumber.toLowerCase().includes(q) ||
            c.actsSections.toLowerCase().includes(q) ||
            c.courtEstablishment.toLowerCase().includes(q),
        );
      }
      return { items, total: items.length, page: params?.page ?? 1, limit: params?.limit ?? 24 };
    },
  );
}

export async function fetchCaseById(caseId: string): Promise<ApiResponse<Case>> {
  return fetchJsonOrFallback(
    `/api/cases/${caseId}`,
    undefined,
    (raw) => normCase(raw),
    async () => {
      await delay(250);
      const c = mock.mockCases.find((x) => x.id === caseId);
      if (!c) throw { success: false, error: { code: 'CASE_NOT_FOUND', message: 'Case not found' } };
      return c;
    },
  );
}

// ── Live Predictor ──
export async function predictNewCase(payload: PredictRequestPayload): Promise<ApiResponse<PredictResponse>> {
  return fetchJsonOrFallback<PredictResponse>(
    '/api/predict',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    (raw) => ({
      cnrNumber: String(raw.cnr_number ?? payload.cnr_number ?? 'SIMULATED'),
      estimatedLifespan: normLifespan(raw.estimated_lifespan) ?? {
        totalDays: 0,
        years: 0,
        months: 0,
        days: 0,
        formattedYmd: '0 Days',
        rangeFormatted: '0 days',
      },
      estimatedHearingMins: Number(raw.estimated_hearing_mins ?? 15),
      urgencyScore: Number(raw.urgency_score ?? 0),
      priorityTier: (raw.priority_tier ?? 'ROUTINE') as PriorityTier,
      topShapReasons: normShapList(raw.top_shap_reasons),
    }),
    async () => {
      await delay(500);
      return {
        cnrNumber: payload.cnr_number ?? 'ODKH010099992026',
        estimatedLifespan: {
          totalDays: 42,
          years: 0,
          months: 1,
          days: 12,
          formattedYmd: '1 Month, 12 Days',
          rangeFormatted: '26–66 days (26d to 2m 6d)',
        },
        estimatedHearingMins: 28,
        urgencyScore: 76.4,
        priorityTier: 'HIGH',
        topShapReasons: [
          { feature: 'days_in_detention', label: 'Days in Judicial Custody', value: 18.2, signedValue: 18.2, direction: 'positive' },
          { feature: 'days_unrepresented', label: 'Days Without Legal Aid Counsel', value: 14.5, signedValue: 14.5, direction: 'positive' },
        ],
      };
    },
  );
}

// ── Nemotron Priority Agent ──
export async function suggestNextCase(districtCode: DistrictCode, forceRefresh = true): Promise<ApiResponse<AgentRecommendation>> {
  return fetchJsonOrFallback(
    '/api/triage/nemotron-evaluate',
    {
      method: 'POST',
      body: JSON.stringify({ district_code: districtCode, top_k: 15, force_refresh: forceRefresh }),
    },
    (raw) => ({
      recommendationId: `rec_${Date.now().toString(36)}`,
      recommendedCaseId: String(raw.recommended_case_id),
      cnrNumber: String(raw.cnr_number ?? ''),
      mlRankBeforeAgent: Number(raw.ml_rank_before_agent ?? 1),
      overrideApplied: Boolean(raw.override_applied),
      emergencyFlags: Array.isArray(raw.emergency_triggers) ? raw.emergency_triggers : [],
      justification: String(raw.justification ?? ''),
      topEscalations: Array.isArray(raw.top_escalations)
        ? raw.top_escalations.map((e: any) => ({
            caseId: String(e.case_id ?? ''),
            cnrNumber: String(e.cnr_number ?? ''),
            note: String(e.note ?? ''),
          }))
        : [],
      modelUsed: String(raw.model_used ?? ''),
      wasFallback: Boolean(raw.was_fallback),
      latencyMs: Number(raw.latency_ms ?? 0),
    }),
    async () => {
      await delay(800);
      return mock.mockAgentRecommendation;
    },
  );
}

// ── Lawyers ──
export async function fetchLawyerMatches(caseId: string): Promise<ApiResponse<LawyerMatch[]>> {
  return fetchJsonOrFallback(
    `/api/lawyers/match/${caseId}`,
    undefined,
    (raw) =>
      (raw.matches ?? []).map((m: any) => ({
        lawyerId: String(m.lawyer_id),
        fullName: String(m.full_name),
        barEnrollmentNo: String(m.bar_enrollment_no),
        specializations: Array.isArray(m.specializations) ? m.specializations : [],
        yearsExperience: Number(m.years_experience ?? 0),
        currentActiveCases: Number(m.current_active_cases ?? 0),
        maxCaseload: Number(m.max_caseload ?? 15),
        activeCaseloadRatio: Number(m.active_caseload_ratio ?? 0),
        matchScore: Number(m.match_score ?? 0),
        specializationMatch: Boolean(m.specialization_match),
        experienceMargin: Number(m.experience_margin ?? 0),
      })),
    async () => {
      await delay(400);
      return mock.mockLawyerMatches;
    },
  );
}

export async function confirmAssignment(payload: {
  caseId: string;
  lawyerId: string;
  recommendationId?: string;
  overrideReason?: string;
  expectedCaseVersion: number;
}): Promise<ApiResponse<LegalAidAssignment>> {
  return fetchJsonOrFallback(
    '/api/assignments',
    {
      method: 'POST',
      body: JSON.stringify({
        case_id: payload.caseId,
        lawyer_id: payload.lawyerId,
        recommendation_id: payload.recommendationId,
        override_reason: payload.overrideReason,
        expected_case_version: payload.expectedCaseVersion,
      }),
    },
    (raw) => ({
      id: String(raw.id),
      caseId: String(raw.case_id),
      lawyerId: String(raw.lawyer_id),
      assignedBy: String(raw.assigned_by),
      matchScore: raw.match_score ?? null,
      assignmentRationale: raw.assignment_rationale ?? null,
      wasAiRecommended: Boolean(raw.was_ai_recommended),
      overrideReason: raw.override_reason ?? null,
      status: raw.status ?? 'ACTIVE',
      daysToAssign: raw.days_to_assign ?? null,
      assignedAt: String(raw.assigned_at ?? ''),
      completedAt: raw.completed_at ?? null,
    }),
    async () => {
      await delay(400);
      return mock.mockAssignment;
    },
  );
}

// ── Schedule ──
export async function fetchCourtrooms(districtCode?: DistrictCode): Promise<ApiResponse<Courtroom[]>> {
  const qs = districtCode ? `?district_code=${districtCode}` : '';
  return fetchJsonOrFallback(
    `/api/courtrooms${qs}`,
    undefined,
    (raw) =>
      (raw.courtrooms ?? []).map((r: any) => ({
        id: String(r.id),
        courtCode: String(r.court_code),
        courtName: String(r.court_name),
        districtCode: r.district_code as DistrictCode,
        sittingMode: r.sitting_mode as SittingMode,
        morningStartTime: String(r.morning_start_time),
        morningCapacityMins: Number(r.morning_capacity_mins),
        afternoonStartTime: String(r.afternoon_start_time),
        afternoonCapacityMins: Number(r.afternoon_capacity_mins),
        bufferPct: Number(r.buffer_pct),
      })),
    async () => {
      await delay(200);
      let rooms = [...mock.mockCourtrooms];
      if (districtCode) rooms = rooms.filter((r) => r.districtCode === districtCode);
      return rooms;
    },
  );
}

export async function fetchCauseList(
  courtroomId: string,
): Promise<ApiResponse<{ metrics: ScheduleMetrics; slots: CauseListSlot[]; sittingMode: SittingMode }>> {
  return fetchJsonOrFallback<{ metrics: ScheduleMetrics; slots: CauseListSlot[]; sittingMode: SittingMode }>(
    `/api/scheduler/cause-list?courtroom_id=${encodeURIComponent(courtroomId)}`,
    undefined,
    (raw) => ({
      sittingMode: (raw.sitting_mode ?? 'STANDARD') as SittingMode,
      metrics: normScheduleMetrics(raw.metrics),
      slots: (raw.slots ?? []).map(normSlot),
    }),
    async () => {
      await delay(300);
      return {
        sittingMode: 'STANDARD',
        metrics: mock.mockScheduleMetrics,
        slots: mock.mockCauseListSlots,
      };
    },
  );
}

export async function generateSchedule(payload: {
  courtroomId: string;
  scheduleDate: string;
  sittingMode: SittingMode;
  caseIds?: string[];
  bufferPct?: number;
}): Promise<ApiResponse<{ metrics: ScheduleMetrics; slots: CauseListSlot[]; deferredCaseIds: string[] }>> {
  return fetchJsonOrFallback(
    '/api/scheduler/optimize',
    {
      method: 'POST',
      body: JSON.stringify({
        courtroom_id: payload.courtroomId,
        schedule_date: payload.scheduleDate,
        sitting_mode: payload.sittingMode,
        case_ids: payload.caseIds ?? [],
        buffer_pct: payload.bufferPct ?? 0.15,
      }),
    },
    (raw) => ({
      metrics: normScheduleMetrics(raw.metrics),
      slots: (raw.slots ?? []).map(normSlot),
      deferredCaseIds: raw.deferred_case_ids ?? [],
    }),
    async () => {
      await delay(500);
      return {
        metrics: mock.mockScheduleMetrics,
        slots: mock.mockCauseListSlots,
        deferredCaseIds: [],
      };
    },
  );
}

export async function recalculateSchedule(payload: {
  courtroomId: string;
  triggerCaseId: string;
  eventType: 'SETTLED_EARLY' | 'ADJOURNED' | 'OVERRUN';
  actualDurationMins?: number;
}): Promise<ApiResponse<{ metrics: ScheduleMetrics; slots: CauseListSlot[]; pulledCaseId?: string | null }>> {
  return fetchJsonOrFallback(
    '/api/scheduler/recalculate',
    {
      method: 'POST',
      body: JSON.stringify({
        courtroom_id: payload.courtroomId,
        trigger_case_id: payload.triggerCaseId,
        event_type: payload.eventType,
        actual_duration_mins: payload.actualDurationMins,
      }),
    },
    (raw) => ({
      pulledCaseId: raw.pulled_case_id ?? null,
      metrics: normScheduleMetrics(raw.metrics),
      slots: (raw.slots ?? []).map(normSlot),
    }),
    async () => {
      await delay(300);
      return {
        pulledCaseId: null,
        metrics: mock.mockScheduleMetrics,
        slots: mock.mockCauseListSlots,
      };
    },
  );
}

export async function updateSlotStatus(
  slotId: string,
  payload: { liveStatus: LiveStatus; actualDurationMins?: number; expectedVersion: number },
): Promise<ApiResponse<CauseListSlot>> {
  return fetchJsonOrFallback(
    `/api/v1/schedule/slots/${slotId}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        live_status: payload.liveStatus,
        actual_duration_mins: payload.actualDurationMins,
        auto_reoptimize_session: true,
        expected_version: payload.expectedVersion,
      }),
    },
    (raw) => raw.data,
    async () => {
      await delay(300);
      const slot = mock.mockCauseListSlots.find((s) => s.id === slotId);
      if (!slot) throw { success: false, error: { code: 'NOT_FOUND', message: 'Slot not found' } };
      return { ...slot, liveStatus: payload.liveStatus, actualDurationMins: payload.actualDurationMins ?? null };
    },
  );
}

// ── Public Display Board ──
export async function fetchPublicDisplay(courtroomId: string): Promise<ApiResponse<PublicDisplaySlot[]>> {
  return fetchJsonOrFallback(
    `/api/display-board?courtroom_id=${encodeURIComponent(courtroomId)}`,
    undefined,
    (raw) =>
      (raw.slots ?? []).map((s: any) => ({
        cnrNumber: String(s.cnr_number),
        courtName: String(s.court_name),
        positionOrder: Number(s.position_order),
        session: s.session,
        liveStatus: s.live_status,
        estimatedStartTime: String(s.estimated_start_time),
        estimatedEndTime: String(s.estimated_end_time),
        callingWindow: s.calling_window,
        casesAhead: Number(s.cases_ahead ?? 0),
      })),
    async () => {
      await delay(300);
      return mock.mockPublicDisplaySlots;
    },
  );
}

export async function trackCase(cnrNumber: string): Promise<ApiResponse<PublicTrackResult>> {
  return fetchJsonOrFallback(
    `/api/v1/public/track/${encodeURIComponent(cnrNumber)}`,
    undefined,
    (raw) => raw.data,
    async () => {
      await delay(300);
      const slot = mock.mockPublicDisplaySlots.find((s) => s.cnrNumber === cnrNumber);
      if (!slot) throw { success: false, error: { code: 'CASE_NOT_LISTED_TODAY', message: "Case not listed on today's board." } };
      return { ...slot, scheduleDate: new Date().toISOString().split('T')[0] };
    },
  );
}

// ── Analytics ──
export async function fetchAnalyticsImpact(params?: {
  districtCode?: DistrictCode;
  fromDate?: string;
  toDate?: string;
}): Promise<ApiResponse<AnalyticsImpact>> {
  const qs = new URLSearchParams();
  if (params?.districtCode) qs.set('district_code', params.districtCode);
  return fetchJsonOrFallback(
    `/api/analytics/impact?${qs}`,
    undefined,
    (raw) => {
      const b = raw.manual_fifo_baseline ?? {};
      const n = raw.nyayasetu_optimized ?? {};
      return {
        manualFifoBaseline: {
          avgDaysToLegalAidScSt: Number(b.avg_days_to_legal_aid_sc_st ?? 18.4),
          avgDaysToLegalAidBpl: Number(b.avg_days_to_legal_aid_bpl ?? 22.1),
          avgDaysToLegalAidGeneral: Number(b.avg_days_to_legal_aid_general ?? 14.2),
          morningUtilizationPct: Number(b.morning_utilization_pct ?? 54.0),
          afternoonSpilloverPct: Number(b.afternoon_spillover_pct ?? 38.5),
          durationMaeMinutes: Number(b.duration_mae_minutes ?? 24.3),
        },
        nyayasetuOptimized: {
          avgDaysToLegalAidScSt: Number(n.avg_days_to_legal_aid_sc_st ?? 3.2),
          avgDaysToLegalAidBpl: Number(n.avg_days_to_legal_aid_bpl ?? 4.6),
          avgDaysToLegalAidGeneral: Number(n.avg_days_to_legal_aid_general ?? 6.1),
          morningUtilizationPct: Number(n.morning_utilization_pct ?? 84.0),
          afternoonSpilloverPct: Number(n.afternoon_spillover_pct ?? 5.8),
          durationMaeMinutes: Number(n.duration_mae_minutes ?? 2.24),
        },
      };
    },
    async () => {
      await delay(300);
      return mock.mockAnalyticsImpact;
    },
  );
}

// ── Notifications & Intake & Audit ──
export async function intakeNewCase(payload: PredictRequestPayload): Promise<ApiResponse<Case>> {
  return fetchJsonOrFallback(
    '/api/cases',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    (raw) => normCase(raw),
    async () => {
      await delay(350);
      return { ...mock.mockCases[0], cnrNumber: payload.cnr_number || 'ODKH010099882026' };
    },
  );
}

export async function fetchAuditLogs(limit = 20): Promise<ApiResponse<AuditLogEntry[]>> {
  return fetchJsonOrFallback(
    `/api/audit-logs?limit=${limit}`,
    undefined,
    (raw) =>
      (raw.items ?? []).map((item: any) => ({
        id: String(item.id),
        actorUserId: String(item.actor_user_id ?? ''),
        actorRole: String(item.actor_role ?? ''),
        action: String(item.action ?? ''),
        entityType: String(item.entity_type ?? ''),
        entityId: String(item.entity_id ?? ''),
        afterState: (item.after_state ?? {}) as Record<string, unknown>,
        createdAt: String(item.created_at ?? ''),
      })),
    async () => [],
  );
}

export async function previewNotification(
  caseId: string,
  language: 'EN' | 'OR' | 'BOTH' = 'BOTH',
): Promise<ApiResponse<NotificationPreview>> {
  return fetchJsonOrFallback(
    '/api/v1/notifications/preview',
    {
      method: 'POST',
      body: JSON.stringify({ case_id: caseId, language, dispatch_fcm: false }),
    },
    (raw) => raw.data,
    async () => {
      await delay(300);
      return mock.mockNotificationPreview;
    },
  );
}
