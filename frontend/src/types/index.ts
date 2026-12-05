// ─── NyayaSetu Odisha — Core TypeScript Types ───
// Aligned with live FastAPI backend (src/app/main.py) & PRD schemas

// ── Enums ──
export type DistrictCode = 'KHORDHA_BBSR' | 'CUTTACK';
export type UserRole = 'dlsa_officer' | 'courtmaster' | 'judge' | 'admin';
export type Language = 'EN' | 'OR' | 'BOTH';

export type CaseType =
  | 'CRIMINAL_SESSIONS'
  | 'CRIMINAL_MAGISTRATE'
  | 'BAIL'
  | 'CIVIL'
  | 'FAMILY'
  | 'EXECUTION';

export type HearingStage =
  | 'ADMISSION'
  | 'SUMMONS'
  | 'BAIL_HEARING'
  | 'CHARGE_FRAMING'
  | 'EVIDENCE'
  | 'ARGUMENTS'
  | 'JUDGMENT';

export type PriorityTier = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'ROUTINE';

export type VulnerableCategory =
  | 'SC'
  | 'ST'
  | 'BPL'
  | 'WOMAN'
  | 'CHILD'
  | 'DISABLED'
  | 'CUSTODY'
  | 'NONE';

export type CaseStatus = 'PENDING' | 'ASSIGNED' | 'SCHEDULED' | 'DISPOSED';
export type SittingMode = 'STANDARD' | 'SUMMER_MORNING';
export type SlotSession = 'MORNING' | 'AFTERNOON';

export type LiveStatus =
  | 'WAITING'
  | 'UP_NEXT'
  | 'HEARING_NOW'
  | 'COMPLETED'
  | 'ADJOURNED'
  | 'SPILLED_OVER';

export type LawyerAvailability = 'AVAILABLE' | 'ON_LEAVE' | 'AT_CAPACITY';
export type AssignmentStatus = 'ACTIVE' | 'COMPLETED' | 'REASSIGNED';

// ── Health & Live Inference ──
export interface SystemHealth {
  status: string;
  modelsReady: boolean;
  models: Record<string, boolean>;
  stateStoreMode: string;
  firebaseMode: string;
  nemotronMode: string;
  casesLoaded: number;
  lawyersLoaded: number;
}

export interface LifespanEstimate {
  totalDays: number;
  years: number;
  months: number;
  days: number;
  formattedYmd: string;
  rangeFormatted: string;
}

export interface AssignedLawyerSummary {
  lawyerId: string;
  fullName: string;
  barEnrollmentNo: string;
  specializations: string[];
  yearsExperience: number;
}

export interface ShapFactor {
  feature: string;
  label: string;
  value: number;
  signedValue?: number;
  direction: 'positive' | 'negative';
  rawValue?: unknown;
}

export interface Case {
  id: string;
  cnrNumber: string;
  districtCode: DistrictCode;
  courtEstablishment: string;
  caseType: CaseType | string;
  canonicalCaseType?: string;
  caseDomain?: string;
  actsSections: string;
  hearingStage: HearingStage | string;
  canonicalPurpose?: string;
  caseSummaryText: string;
  documentStoragePath: string | null;
  filingDate: string;
  caseAgeDays: number;
  isInDetention: boolean;
  daysInDetention: number;
  hasLawyer: boolean;
  daysUnrepresented: number;
  vulnerableCategories: VulnerableCategory[];
  annualIncomeInr: number | null;
  isEligibleLegalAid: boolean;
  eligibilityReasons?: string;
  districtMlRank?: number | null;
  adjournmentCount: number;
  numWitnesses: number;
  numParties: number;
  complexityScore: number | null;
  urgencyScore: number | null;
  priorityTier: PriorityTier | null;
  predictedDurationMins: number | null;
  durationConfidenceMins: number | null;
  estimatedLifespan?: LifespanEstimate | null;
  shapExplanation: ShapFactor[] | null;
  assignedLawyer?: AssignedLawyerSummary | null;
  livePosition?: number | null;
  callingWindow?: string | null;
  bilingualAlert?: { english: string; odia: string } | null;
  status: CaseStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Lawyer {
  id: string;
  barEnrollmentNo: string;
  fullName: string;
  districtCode: DistrictCode;
  specializations: string[];
  yearsExperience: number;
  currentActiveCases: number;
  maxCaseload: number;
  availabilityStatus: LawyerAvailability;
  version: number;
  createdAt: string;
}

export interface LegalAidAssignment {
  id: string;
  caseId: string;
  lawyerId: string;
  assignedBy: string;
  matchScore: number | null;
  assignmentRationale: Record<string, unknown> | null;
  wasAiRecommended: boolean;
  overrideReason: string | null;
  status: AssignmentStatus;
  daysToAssign: number | null;
  assignedAt: string;
  completedAt: string | null;
}

export interface Courtroom {
  id: string;
  courtCode: string;
  courtName: string;
  districtCode: DistrictCode;
  sittingMode: SittingMode;
  morningStartTime: string;
  morningCapacityMins: number;
  afternoonStartTime: string;
  afternoonCapacityMins: number;
  bufferPct: number;
}

export interface CauseListSlot {
  id: string;
  courtroomId: string;
  caseId: string;
  scheduleDate: string;
  session: SlotSession;
  positionOrder: number;
  estimatedStartTime: string;
  estimatedEndTime: string;
  callingWindow?: string;
  predictedDurationMins: number;
  actualDurationMins: number | null;
  liveStatus: LiveStatus;
  version: number;
  updatedAt: string;
  cnrNumber?: string;
  caseType?: string;
  actsSections?: string;
  hearingStage?: string;
  lawyerName?: string;
}

export interface AgentEscalation {
  caseId: string;
  cnrNumber: string;
  note: string;
}

export interface AgentRecommendation {
  recommendationId: string;
  recommendedCaseId: string;
  cnrNumber: string;
  mlRankBeforeAgent: number;
  overrideApplied?: boolean;
  emergencyFlags: string[];
  justification: string;
  topEscalations?: AgentEscalation[];
  modelUsed: string;
  wasFallback: boolean;
  latencyMs: number;
}

export interface LawyerMatch {
  lawyerId: string;
  fullName: string;
  barEnrollmentNo: string;
  specializations: string[];
  yearsExperience: number;
  currentActiveCases: number;
  maxCaseload: number;
  activeCaseloadRatio?: number;
  matchScore: number;
  specializationMatch: boolean;
  experienceMargin: number;
}

export interface ScheduleMetrics {
  morningUtilizationPct: number;
  afternoonUtilizationPct: number;
  morningBufferRemainingMins?: number;
  afternoonBufferRemainingMins?: number;
  scheduledCount: number;
  deferredOverflowCount: number;
  routineQuotaTargetPct?: number;
  routineQuotaAchievedPct?: number;
  morningShortRoutineCount?: number;
  avgPriorityAgingBonus?: number;
  solverTimeMs: number;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  afterState: Record<string, unknown>;
  createdAt: string;
}

export interface AnalyticsImpact {
  manualFifoBaseline: {
    avgDaysToLegalAidScSt: number;
    avgDaysToLegalAidBpl: number;
    avgDaysToLegalAidGeneral: number;
    morningUtilizationPct: number;
    afternoonSpilloverPct: number;
    durationMaeMinutes: number;
  };
  nyayasetuOptimized: {
    avgDaysToLegalAidScSt: number;
    avgDaysToLegalAidBpl: number;
    avgDaysToLegalAidGeneral: number;
    morningUtilizationPct: number;
    afternoonSpilloverPct: number;
    durationMaeMinutes: number;
  };
}

export interface NotificationPreview {
  caseId: string;
  english: string;
  odia: string;
  dispatchStatus: 'PREVIEWED' | 'DISPATCHED' | 'DELIVERY_DEFERRED';
}

export interface PublicDisplaySlot {
  cnrNumber: string;
  courtName: string;
  positionOrder: number;
  session: SlotSession;
  liveStatus: LiveStatus;
  estimatedStartTime: string;
  estimatedEndTime: string;
  callingWindow?: string;
  casesAhead: number;
}

export interface PublicTrackResult {
  cnrNumber: string;
  courtName: string;
  positionOrder: number;
  session: SlotSession;
  liveStatus: LiveStatus;
  estimatedStartTime: string;
  estimatedEndTime: string;
  callingWindow?: string;
  casesAhead: number;
  scheduleDate: string;
}

export interface PredictRequestPayload {
  cnr_number?: string;
  district_code: DistrictCode;
  canonical_case_type: string;
  case_domain: string;
  canonical_purpose: string;
  case_summary_text: string;
  days_in_detention: number;
  is_in_detention: number;
  has_lawyer: number;
  days_unrepresented: number;
  adjournment_count: number;
  sc_st: 'NONE' | 'SC' | 'ST';
  bpl: number;
  is_woman: number;
  annual_income_inr: number;
  is_eligible_legal_aid: number;
  num_witnesses?: number;
  num_parties?: number;
  case_age_days?: number;
}

export interface PredictResponse {
  cnrNumber: string;
  estimatedLifespan: LifespanEstimate;
  estimatedHearingMins: number;
  urgencyScore: number;
  priorityTier: PriorityTier;
  topShapReasons: ShapFactor[];
}

// ── API Envelope ──
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error: ApiError | null;
  meta: {
    requestId: string;
    timestamp: string;
  };
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface PaginatedData<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

// ── Toast ──
export interface Toast {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  message?: string;
  duration?: number;
}
