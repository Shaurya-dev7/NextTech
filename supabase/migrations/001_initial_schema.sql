-- NyayaSetu Odisha — Initial PostgreSQL / Supabase Migration
-- Matches PRD Section 5 & Firebase JWT RLS compatibility

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Users (linked to Firebase Authentication UID)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('dlsa_officer', 'courtmaster', 'judge', 'admin')),
  district_code TEXT NOT NULL CHECK (district_code IN ('KHORDHA_BBSR', 'CUTTACK', 'ALL')),
  preferred_lang TEXT NOT NULL DEFAULT 'EN' CHECK (preferred_lang IN ('EN', 'OR')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- 2. Cases (Source of Truth for ML, Legal Aid & Scheduling)
CREATE TABLE IF NOT EXISTS cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ddl_case_id TEXT UNIQUE,
  cnr_number TEXT UNIQUE NOT NULL,
  district_code TEXT NOT NULL CHECK (district_code IN ('KHORDHA_BBSR', 'CUTTACK')),
  court_establishment TEXT NOT NULL,
  court_no INTEGER,
  judge_position TEXT,
  case_type TEXT NOT NULL,
  canonical_case_type TEXT,
  case_domain TEXT,
  acts_sections TEXT,
  hearing_stage TEXT NOT NULL,
  canonical_purpose TEXT,
  case_summary_text TEXT NOT NULL,
  document_storage_path TEXT,
  filing_date DATE NOT NULL,
  case_age_days INTEGER NOT NULL DEFAULT 0 CHECK (case_age_days >= 0),
  sc_st TEXT NOT NULL DEFAULT 'NONE' CHECK (sc_st IN ('NONE', 'SC', 'ST')),
  bpl BOOLEAN NOT NULL DEFAULT FALSE,
  is_woman BOOLEAN NOT NULL DEFAULT FALSE,
  is_child BOOLEAN NOT NULL DEFAULT FALSE,
  is_disabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_in_detention BOOLEAN NOT NULL DEFAULT FALSE,
  days_in_detention INTEGER NOT NULL DEFAULT 0 CHECK (days_in_detention >= 0),
  has_lawyer BOOLEAN NOT NULL DEFAULT FALSE,
  days_unrepresented INTEGER NOT NULL DEFAULT 0 CHECK (days_unrepresented >= 0),
  vulnerable_categories TEXT[] NOT NULL DEFAULT ARRAY['NONE']::TEXT[],
  annual_income_inr INTEGER CHECK (annual_income_inr >= 0),
  is_eligible_legal_aid BOOLEAN NOT NULL DEFAULT FALSE,
  adjournment_count INTEGER NOT NULL DEFAULT 0 CHECK (adjournment_count >= 0),
  num_witnesses INTEGER NOT NULL DEFAULT 0 CHECK (num_witnesses >= 0),
  num_parties INTEGER NOT NULL DEFAULT 2 CHECK (num_parties >= 1),
  text_complexity_score NUMERIC(5,4) CHECK (text_complexity_score BETWEEN 0 AND 1),
  complexity_score NUMERIC(5,2) CHECK (complexity_score BETWEEN 0 AND 100),
  urgency_score NUMERIC(5,2) CHECK (urgency_score BETWEEN 0 AND 100),
  priority_tier TEXT CHECK (priority_tier IN ('CRITICAL', 'HIGH', 'MEDIUM', 'ROUTINE')),
  predicted_duration_mins INTEGER CHECK (predicted_duration_mins BETWEEN 5 AND 180),
  duration_confidence_mins INTEGER DEFAULT 5,
  predicted_lifespan_days INTEGER CHECK (predicted_lifespan_days >= 0),
  shap_explanation JSONB,
  embedding VECTOR(768),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ASSIGNED', 'SCHEDULED', 'DISPOSED')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- 3. DLSA Panel Lawyers
CREATE TABLE IF NOT EXISTS lawyers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bar_enrollment_no TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  district_code TEXT NOT NULL CHECK (district_code IN ('KHORDHA_BBSR', 'CUTTACK')),
  specializations TEXT[] NOT NULL,
  years_experience INTEGER NOT NULL CHECK (years_experience >= 0),
  current_active_cases INTEGER NOT NULL DEFAULT 0 CHECK (current_active_cases >= 0),
  max_caseload INTEGER NOT NULL DEFAULT 15 CHECK (max_caseload >= 1),
  availability_status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (availability_status IN ('AVAILABLE', 'ON_LEAVE', 'AT_CAPACITY')),
  fcm_device_token TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CHECK (current_active_cases <= max_caseload + 2)
);

-- 4. Courtrooms
CREATE TABLE IF NOT EXISTS courtrooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  court_code TEXT UNIQUE NOT NULL,
  court_name TEXT NOT NULL,
  district_code TEXT NOT NULL CHECK (district_code IN ('KHORDHA_BBSR', 'CUTTACK')),
  sitting_mode TEXT NOT NULL DEFAULT 'STANDARD' CHECK (sitting_mode IN ('STANDARD', 'SUMMER_MORNING')),
  morning_start_time TIME NOT NULL DEFAULT '11:00:00',
  morning_capacity_mins INTEGER NOT NULL DEFAULT 150 CHECK (morning_capacity_mins > 0),
  afternoon_start_time TIME NOT NULL DEFAULT '14:00:00',
  afternoon_capacity_mins INTEGER NOT NULL DEFAULT 180 CHECK (afternoon_capacity_mins > 0),
  buffer_pct NUMERIC(4,2) NOT NULL DEFAULT 0.15 CHECK (buffer_pct BETWEEN 0.05 AND 0.30)
);

-- 5. Daily Cause Lists Header
CREATE TABLE IF NOT EXISTS cause_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  court_id UUID NOT NULL REFERENCES courtrooms(id) ON DELETE RESTRICT,
  hearing_date DATE NOT NULL,
  sitting_mode TEXT NOT NULL DEFAULT 'STANDARD' CHECK (sitting_mode IN ('STANDARD', 'SUMMER_MORNING')),
  buffer_pct NUMERIC(4,2) NOT NULL DEFAULT 0.15,
  morning_utilization_pct NUMERIC(5,2),
  afternoon_utilization_pct NUMERIC(5,2),
  scheduled_count INTEGER NOT NULL DEFAULT 0,
  deferred_overflow_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (court_id, hearing_date)
);

-- 6. Cause List Slots
CREATE TABLE IF NOT EXISTS cause_list_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cause_list_id UUID REFERENCES cause_lists(id) ON DELETE CASCADE,
  court_id UUID NOT NULL REFERENCES courtrooms(id) ON DELETE RESTRICT,
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
  hearing_date DATE NOT NULL,
  session TEXT NOT NULL CHECK (session IN ('MORNING', 'AFTERNOON')),
  position INTEGER NOT NULL CHECK (position >= 1),
  estimated_start_time TIME NOT NULL,
  estimated_end_time TIME NOT NULL,
  predicted_duration_mins INTEGER NOT NULL CHECK (predicted_duration_mins BETWEEN 5 AND 180),
  actual_duration_mins INTEGER CHECK (actual_duration_mins >= 0),
  live_status TEXT NOT NULL DEFAULT 'WAITING' CHECK (live_status IN ('WAITING', 'UP_NEXT', 'HEARING_NOW', 'COMPLETED', 'ADJOURNED', 'SPILLED_OVER')),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (case_id, hearing_date),
  UNIQUE (court_id, hearing_date, position)
);

-- 7. Legal Aid Assignments
CREATE TABLE IF NOT EXISTS assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
  lawyer_id UUID NOT NULL REFERENCES lawyers(id) ON DELETE RESTRICT,
  assigned_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  match_score NUMERIC(5,2) CHECK (match_score BETWEEN 0 AND 100),
  assignment_rationale JSONB,
  was_ai_recommended BOOLEAN NOT NULL DEFAULT FALSE,
  override_reason TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'COMPLETED', 'REASSIGNED')),
  days_to_assign INTEGER,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_assignment_per_case
  ON assignments (case_id)
  WHERE status = 'ACTIVE';

-- 8. AI Agent Recommendations (Append-Only)
CREATE TABLE IF NOT EXISTS ai_agent_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  district_code TEXT NOT NULL,
  candidate_case_ids UUID[] NOT NULL,
  recommended_case_id UUID NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
  emergency_flags JSONB,
  justification_text TEXT NOT NULL,
  model_used TEXT NOT NULL,
  was_fallback BOOLEAN NOT NULL DEFAULT FALSE,
  latency_ms INTEGER NOT NULL,
  officer_decision TEXT NOT NULL DEFAULT 'PENDING' CHECK (officer_decision IN ('PENDING', 'ACCEPTED', 'OVERRIDDEN')),
  decided_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Audit Logs (Immutable Append-Only)
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id),
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before_state JSONB,
  after_state JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Notification Logs
CREATE TABLE IF NOT EXISTS notification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID REFERENCES cases(id) ON DELETE RESTRICT,
  channel TEXT NOT NULL CHECK (channel IN ('FCM', 'PREVIEW', 'SMS')),
  language TEXT NOT NULL CHECK (language IN ('EN', 'OR', 'BOTH')),
  message_text TEXT NOT NULL,
  delivery_status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── Required Performance Indexes ───
CREATE INDEX IF NOT EXISTS idx_cases_district_urgency
  ON cases (district_code, urgency_score DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_cases_cnr_trgm
  ON cases USING gin (cnr_number gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_cases_embedding_hnsw
  ON cases USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_slots_court_date_pos
  ON cause_list_slots (court_id, hearing_date, position);

CREATE INDEX IF NOT EXISTS idx_lawyers_match
  ON lawyers (district_code, availability_status, current_active_cases);

CREATE INDEX IF NOT EXISTS idx_audit_entity
  ON audit_logs (entity_type, entity_id, created_at DESC);

-- ─── Row-Level Security (Firebase JWT Claims Compatible) ───
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE lawyers ENABLE ROW LEVEL SECURITY;
ALTER TABLE courtrooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE cause_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE cause_list_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_agent_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_logs ENABLE ROW LEVEL SECURITY;

-- Helper functions reading Firebase custom claims bridged into Supabase JWT
CREATE OR REPLACE FUNCTION public.jwt_role() RETURNS TEXT AS $$
  SELECT COALESCE(current_setting('request.jwt.claims', true)::jsonb ->> 'role', 'public');
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION public.jwt_district() RETURNS TEXT AS $$
  SELECT COALESCE(current_setting('request.jwt.claims', true)::jsonb ->> 'district_code', 'NONE');
$$ LANGUAGE SQL STABLE;

-- Cases RLS: admin & judge read all; dlsa_officer & courtmaster scoped to district_code
CREATE POLICY cases_select_staff ON cases
  FOR SELECT USING (
    deleted_at IS NULL AND (
      public.jwt_role() IN ('admin', 'judge')
      OR (public.jwt_role() IN ('dlsa_officer', 'courtmaster') AND (public.jwt_district() = 'ALL' OR public.jwt_district() = district_code))
    )
  );

CREATE POLICY cases_write_staff ON cases
  FOR ALL USING (
    public.jwt_role() = 'admin'
    OR (public.jwt_role() IN ('dlsa_officer', 'courtmaster') AND (public.jwt_district() = 'ALL' OR public.jwt_district() = district_code))
  );

-- Lawyers & Assignments RLS: DLSA Officer (same district) + Admin write; authenticated staff read
CREATE POLICY lawyers_read_staff ON lawyers
  FOR SELECT USING (public.jwt_role() IN ('dlsa_officer', 'courtmaster', 'judge', 'admin'));

CREATE POLICY lawyers_write_dlsa ON lawyers
  FOR ALL USING (
    public.jwt_role() = 'admin'
    OR (public.jwt_role() = 'dlsa_officer' AND (public.jwt_district() = 'ALL' OR public.jwt_district() = district_code))
  );

CREATE POLICY assignments_read_staff ON assignments
  FOR SELECT USING (public.jwt_role() IN ('dlsa_officer', 'courtmaster', 'judge', 'admin'));

CREATE POLICY assignments_write_dlsa ON assignments
  FOR ALL USING (public.jwt_role() IN ('dlsa_officer', 'admin'));

-- Cause list slots RLS: Courtmaster + Admin write; all authenticated roles read
CREATE POLICY slots_read_staff ON cause_list_slots
  FOR SELECT USING (public.jwt_role() IN ('dlsa_officer', 'courtmaster', 'judge', 'admin'));

CREATE POLICY slots_write_courtmaster ON cause_list_slots
  FOR ALL USING (public.jwt_role() IN ('courtmaster', 'admin'));

-- Audit Logs RLS: Select restricted to admin and judge; append-only inserts
CREATE POLICY audit_select_oversight ON audit_logs
  FOR SELECT USING (public.jwt_role() IN ('admin', 'judge'));

CREATE POLICY audit_insert_staff ON audit_logs
  FOR INSERT WITH CHECK (public.jwt_role() IN ('dlsa_officer', 'courtmaster', 'judge', 'admin'));
