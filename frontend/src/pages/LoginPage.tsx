import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield, CheckCircle2, UserCheck } from 'lucide-react';
import { CourtEmblem } from '../components/CourtEmblem';
import { useApp } from '../context/useApp';
import type { UserRole, DistrictCode } from '../types';

const DEMO_ROLES: {
  role: UserRole;
  label: string;
  person: string;
  desc: string;
  redirect: string;
}[] = [
  {
    role: 'dlsa_officer',
    label: 'DLSA Legal Aid Officer',
    person: 'Smt. Subhashree Pattnaik, OJS',
    desc: 'Triage Section 12 cases, review Nemotron emergency alerts, and assign matched panel advocates.',
    redirect: '/triage',
  },
  {
    role: 'courtmaster',
    label: 'Courtmaster / Bench Clerk',
    person: 'Sri Prakash Chandra Swain',
    desc: 'Generate OR-Tools cause lists, toggle Standard / Summer Morning sitting modes, and trigger live updates.',
    redirect: '/scheduler',
  },
  {
    role: 'judge',
    label: 'District & Sessions Judge',
    person: 'Hon. Justice Debabrata Mohanty',
    desc: 'Inspect balanced bench utilization, audit SHAP rationale, and review equity impact dashboards.',
    redirect: '/analytics',
  },
  {
    role: 'admin',
    label: 'OSLSA System Admin',
    person: 'State Nodal Officer (Odisha)',
    desc: 'Cross-district access across Khordha (BBSR) and Cuttack courts with full operational oversight.',
    redirect: '/triage',
  },
];

export function LoginPage() {
  const navigate = useNavigate();
  const { activeRole, setActiveRole, district, setDistrict, addToast, isBackendOffline, health } = useApp();
  const [email, setEmail] = useState('dlsa.bbsr@odishajudiciary.gov.in');
  const [password, setPassword] = useState('••••••••••••');
  const [submitting, setSubmitting] = useState(false);

  const handleRoleSwitch = (role: UserRole, redirect: string, label: string) => {
    setActiveRole(role);
    addToast({
      type: 'success',
      title: `Active Role: ${label}`,
      message: `Switched workspace permissions for ${district === 'KHORDHA_BBSR' ? 'Bhubaneswar (Khordha)' : 'Cuttack'}.`,
    });
    navigate(redirect);
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    setTimeout(() => {
      setSubmitting(false);
      addToast({
        type: 'success',
        title: 'Authenticated in Sandbox Mode',
        message: `Signed in as ${email} (${activeRole.replace('_', ' ')}).`,
      });
      navigate(activeRole === 'courtmaster' ? '/scheduler' : '/triage');
    }, 450);
  };

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Judicial Portal Sign-In */}
        <div className="lg:col-span-5 bg-surface-white border border-border-default rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center gap-3">
            <CourtEmblem size={40} />
            <div>
              <h1 className="font-heading text-2xl font-semibold text-court-brown">Staff Portal</h1>
              <p className="text-xs text-court-brown-light">Firebase Auth &bull; Odisha Judicial RBAC</p>
            </div>
          </div>

          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-court-brown mb-1">
                Official Court / DLSA Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-border-default bg-parchment/40 text-sm text-court-brown focus:outline-none focus:border-brass"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-court-brown mb-1">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-border-default bg-parchment/40 text-sm text-court-brown focus:outline-none focus:border-brass"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-court-brown mb-1">
                Assigned District Jurisdiction
              </label>
              <select
                value={district}
                onChange={(e) => setDistrict(e.target.value as DistrictCode)}
                className="w-full px-3 py-2 rounded-md border border-border-default bg-surface-white text-sm text-court-brown focus:outline-none focus:border-brass"
              >
                <option value="KHORDHA_BBSR">Khordha (Bhubaneswar)</option>
                <option value="CUTTACK">Cuttack</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-md bg-court-brown text-parchment text-sm font-semibold hover:bg-court-brown-light disabled:opacity-60 transition-colors"
            >
              {submitting ? 'Verifying Credentials...' : 'Sign In to Workspace'}
            </button>
          </form>

          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-parchment border border-border-default text-xs text-court-brown-light">
            <Shield size={16} className="text-brass-muted shrink-0 mt-0.5" />
            <p>
              Runtime store: <code className="font-mono">{isBackendOffline ? 'mock_fallback' : (health?.stateStoreMode ?? 'local_csv')}</code>. Selected role &amp; district are persisted locally and sent via <code className="font-mono">X-Demo-Role</code> headers to FastAPI audit logs.
            </p>
          </div>
        </div>

        {/* Right: 1-Click Demo Role Switcher */}
        <div className="lg:col-span-7 space-y-4">
          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
              Instant Pilot Role Switcher
            </p>
            <h2 className="font-heading text-2xl font-semibold text-court-brown">
              Test Role-Based Judicial Workspaces
            </h2>
            <p className="text-sm text-court-brown-light mt-1">
              Select a persona below to load its permissions and navigate straight into the relevant operational view.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {DEMO_ROLES.map((item) => {
              const isCurrent = activeRole === item.role;
              return (
                <button
                  key={item.role}
                  onClick={() => handleRoleSwitch(item.role, item.redirect, item.label)}
                  className={`text-left p-5 rounded-xl border transition-all duration-120 space-y-2 ${
                    isCurrent
                      ? 'bg-surface-white border-brass shadow-sm ring-1 ring-brass/30'
                      : 'bg-surface-white border-border-default hover:border-brass/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-parchment-dark text-court-brown font-medium">
                      {item.role}
                    </span>
                    {isCurrent && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-status-hearing">
                        <CheckCircle2 size={14} /> Active
                      </span>
                    )}
                  </div>
                  <h3 className="font-heading text-base font-semibold text-court-brown">{item.label}</h3>
                  <p className="text-xs font-medium text-brass-muted flex items-center gap-1">
                    <UserCheck size={12} /> {item.person}
                  </p>
                  <p className="text-xs text-court-brown-light leading-relaxed">{item.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
