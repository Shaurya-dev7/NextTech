// ─── NyayaSetu Odisha — Core TypeScript Types ───
// Matches PRD Section 5 DB Schema + Section 6 API Contracts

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
export type OfficerDecision = 'PENDING' | 'ACCEPTED' | 'OVERRIDDEN';

// ── Interfaces ──

export interface User {
  id: string;
  firebaseUid: string;
  email: string;
  fullName: string;
  role: UserRole;
  districtCode: DistrictCode | 'ALL';
  preferredLang: Language;
  isActive: boolean;
  createdAt: string;
}

export interface ShapFactor {
  feature: string;
  label: string;
  value: number;
  direction: 'positive' | 'negative';
}

export interface Case {
  id: string;
  cnrNumber: string;
  districtCode: DistrictCode;
  courtEstablishment: string;
  caseType: CaseType;
  actsSections: string;
  hearingStage: HearingStage;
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
  adjournmentCount: number;
  numWitnesses: number;
  numParties: number;
  complexityScore: number | null;
  urgencyScore: number | null;
  priorityTier: PriorityTier | null;
  predictedDurationMins: number | null;
  durationConfidenceMins: number | null;
  shapExplanation: ShapFactor[] | null;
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
  specializations: CaseType[];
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
  predictedDurationMins: number;
  actualDurationMins: number | null;
  liveStatus: LiveStatus;
  version: number;
  updatedAt: string;
  // Joined fields for display
  cnrNumber?: string;
  caseType?: string;
  actsSections?: string;
  hearingStage?: string;
  lawyerName?: string;
}

export interface AgentRecommendation {
  recommendationId: string;
  recommendedCaseId: string;
  cnrNumber: string;
  mlRankBeforeAgent: number;
  emergencyFlags: string[];
  justification: string;
  modelUsed: string;
  wasFallback: boolean;
  latencyMs: number;
}

export interface LawyerMatch {
  lawyerId: string;
  fullName: string;
  barEnrollmentNo: string;
  specializations: CaseType[];
  yearsExperience: number;
  currentActiveCases: number;
  maxCaseload: number;
  matchScore: number;
  specializationMatch: boolean;
  experienceMargin: number;
}

export interface ScheduleMetrics {
  morningUtilizationPct: number;
  afternoonUtilizationPct: number;
  scheduledCount: number;
  deferredOverflowCount: number;
  solverTimeMs: number;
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
  casesAhead: number;
  scheduleDate: string;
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
