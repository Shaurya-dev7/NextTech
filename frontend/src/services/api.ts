import type {
  Case, LawyerMatch, AgentRecommendation,
  CauseListSlot, ScheduleMetrics, AnalyticsImpact,
  NotificationPreview, PublicDisplaySlot, PublicTrackResult,
  ApiResponse, PaginatedData, Courtroom, LegalAidAssignment,
  DistrictCode, PriorityTier, SittingMode, LiveStatus,
} from '../types';
import * as mock from '../data/mockOdishaCourtData';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';
const USE_MOCK = import.meta.env.VITE_USE_MOCK_API === 'true';

// ── Helpers ──
function delay(ms = 400): Promise<void> {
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

async function request<T>(path: string, init?: RequestInit): Promise<ApiResponse<T>> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw body;
  }
  return res.json();
}

// ── Cases ──
export async function fetchTriageQueue(params?: {
  districtCode?: DistrictCode;
  priorityTier?: PriorityTier;
  unrepresentedOnly?: boolean;
  page?: number;
  limit?: number;
}): Promise<ApiResponse<PaginatedData<Case>>> {
  if (USE_MOCK) {
    await delay();
    let items = [...mock.mockCases];
    if (params?.districtCode) items = items.filter((c) => c.districtCode === params.districtCode);
    if (params?.priorityTier) items = items.filter((c) => c.priorityTier === params.priorityTier);
    if (params?.unrepresentedOnly) items = items.filter((c) => !c.hasLawyer);
    items.sort((a, b) => (b.urgencyScore ?? 0) - (a.urgencyScore ?? 0));
    return wrap({ items, total: items.length, page: params?.page ?? 1, limit: params?.limit ?? 25 });
  }
  const qs = new URLSearchParams();
  if (params?.districtCode) qs.set('district_code', params.districtCode);
  if (params?.priorityTier) qs.set('priority_tier', params.priorityTier);
  if (params?.unrepresentedOnly) qs.set('unrepresented_only', 'true');
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  return request(`/cases/triage-queue?${qs}`);
}

export async function fetchCaseById(caseId: string): Promise<ApiResponse<Case>> {
  if (USE_MOCK) {
    await delay(300);
    const c = mock.mockCases.find((x) => x.id === caseId);
    if (!c) throw { success: false, error: { code: 'CASE_NOT_FOUND', message: 'Case not found' } };
    return wrap(c);
  }
  return request(`/cases/${caseId}`);
}

// ── Agent ──
export async function suggestNextCase(districtCode: DistrictCode): Promise<ApiResponse<AgentRecommendation>> {
  if (USE_MOCK) {
    await delay(1200);
    return wrap(mock.mockAgentRecommendation);
  }
  return request('/agent/suggest-next', {
    method: 'POST',
    body: JSON.stringify({ district_code: districtCode, top_k: 15, force_refresh: false }),
  });
}

// ── Lawyers ──
export async function fetchLawyerMatches(caseId: string): Promise<ApiResponse<LawyerMatch[]>> {
  if (USE_MOCK) {
    await delay(500);
    return wrap(mock.mockLawyerMatches);
  }
  return request('/lawyers/match', {
    method: 'POST',
    body: JSON.stringify({ case_id: caseId, top_n: 3 }),
  });
}

export async function confirmAssignment(payload: {
  caseId: string;
  lawyerId: string;
  recommendationId?: string;
  overrideReason?: string;
  expectedCaseVersion: number;
}): Promise<ApiResponse<LegalAidAssignment>> {
  if (USE_MOCK) {
    await delay(600);
    return wrap(mock.mockAssignment);
  }
  return request('/assignments', {
    method: 'POST',
    body: JSON.stringify({
      case_id: payload.caseId,
      lawyer_id: payload.lawyerId,
      recommendation_id: payload.recommendationId,
      override_reason: payload.overrideReason,
      expected_case_version: payload.expectedCaseVersion,
    }),
  });
}

// ── Schedule ──
export async function fetchCourtrooms(districtCode?: DistrictCode): Promise<ApiResponse<Courtroom[]>> {
  if (USE_MOCK) {
    await delay(200);
    let rooms = [...mock.mockCourtrooms];
    if (districtCode) rooms = rooms.filter((r) => r.districtCode === districtCode);
    return wrap(rooms);
  }
  const qs = districtCode ? `?district_code=${districtCode}` : '';
  return request(`/courtrooms${qs}`);
}

export async function generateSchedule(payload: {
  courtroomId: string;
  scheduleDate: string;
  sittingMode: SittingMode;
  caseIds: string[];
  bufferPct?: number;
}): Promise<ApiResponse<{ metrics: ScheduleMetrics; slots: CauseListSlot[]; deferredCaseIds: string[] }>> {
  if (USE_MOCK) {
    await delay(800);
    return wrap({
      metrics: mock.mockScheduleMetrics,
      slots: mock.mockCauseListSlots,
      deferredCaseIds: [],
    });
  }
  return request('/schedule/generate', {
    method: 'POST',
    body: JSON.stringify({
      courtroom_id: payload.courtroomId,
      schedule_date: payload.scheduleDate,
      sitting_mode: payload.sittingMode,
      case_ids: payload.caseIds,
      buffer_pct: payload.bufferPct ?? 0.15,
    }),
  });
}

export async function updateSlotStatus(
  slotId: string,
  payload: { liveStatus: LiveStatus; actualDurationMins?: number; expectedVersion: number },
): Promise<ApiResponse<CauseListSlot>> {
  if (USE_MOCK) {
    await delay(300);
    const slot = mock.mockCauseListSlots.find((s) => s.id === slotId);
    if (!slot) throw { success: false, error: { code: 'NOT_FOUND', message: 'Slot not found' } };
    return wrap({ ...slot, liveStatus: payload.liveStatus, actualDurationMins: payload.actualDurationMins ?? null });
  }
  return request(`/schedule/slots/${slotId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({
      live_status: payload.liveStatus,
      actual_duration_mins: payload.actualDurationMins,
      auto_reoptimize_session: true,
      expected_version: payload.expectedVersion,
    }),
  });
}

// ── Public ──
export async function fetchPublicDisplay(courtroomId: string): Promise<ApiResponse<PublicDisplaySlot[]>> {
  if (USE_MOCK) {
    await delay(300);
    return wrap(mock.mockPublicDisplaySlots);
  }
  return request(`/public/display/${courtroomId}`);
}

export async function trackCase(cnrNumber: string): Promise<ApiResponse<PublicTrackResult>> {
  if (USE_MOCK) {
    await delay(400);
    const slot = mock.mockPublicDisplaySlots.find((s) => s.cnrNumber === cnrNumber);
    if (!slot) throw { success: false, error: { code: 'CASE_NOT_LISTED_TODAY', message: 'Case not listed on today\'s board.' } };
    return wrap({ ...slot, scheduleDate: new Date().toISOString().split('T')[0] });
  }
  return request(`/public/track/${cnrNumber}`);
}

// ── Analytics ──
export async function fetchAnalyticsImpact(params?: {
  districtCode?: DistrictCode;
  fromDate?: string;
  toDate?: string;
}): Promise<ApiResponse<AnalyticsImpact>> {
  if (USE_MOCK) {
    await delay(500);
    return wrap(mock.mockAnalyticsImpact);
  }
  const qs = new URLSearchParams();
  if (params?.districtCode) qs.set('district_code', params.districtCode);
  if (params?.fromDate) qs.set('from_date', params.fromDate);
  if (params?.toDate) qs.set('to_date', params.toDate);
  return request(`/analytics/impact?${qs}`);
}

// ── Notifications ──
export async function previewNotification(
  caseId: string,
  language: 'EN' | 'OR' | 'BOTH' = 'BOTH',
): Promise<ApiResponse<NotificationPreview>> {
  if (USE_MOCK) {
    await delay(400);
    return wrap(mock.mockNotificationPreview);
  }
  return request('/notifications/preview', {
    method: 'POST',
    body: JSON.stringify({ case_id: caseId, language, dispatch_fcm: false }),
  });
}
