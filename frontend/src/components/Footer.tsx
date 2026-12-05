import { Link } from 'react-router-dom';
import { CourtEmblem } from './CourtEmblem';
import { useApp } from '../context/useApp';

export function Footer() {
  const { isBackendOffline, health } = useApp();

  return (
    <footer className="bg-court-brown text-parchment border-t border-brass/30 mt-auto">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Column 1: Brand */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="p-1.5 rounded bg-parchment">
                <CourtEmblem size={28} />
              </div>
              <div>
                <p className="font-heading text-lg font-semibold text-parchment">NyayaSetu Odisha</p>
                <p className="text-xs text-parchment-dark/70">TX-LAW-01 Pilot Platform</p>
              </div>
            </div>
            <p className="text-xs text-parchment-dark/80 leading-relaxed">
              Audit-ready legal aid prioritization and dynamic cause-list scheduling for Odisha&apos;s District Courts under NALSA &amp; OSLSA Section 12 guidelines.
            </p>
          </div>

          {/* Column 2: Workspaces */}
          <div>
            <h3 className="font-heading text-sm font-semibold text-brass-light uppercase tracking-wider mb-3">
              Court Workspaces
            </h3>
            <ul className="space-y-2 text-sm text-parchment-dark/80">
              <li><Link to="/triage" className="hover:text-brass-light transition-colors">DLSA Legal Aid Triage</Link></li>
              <li><Link to="/scheduler" className="hover:text-brass-light transition-colors">Cause-List Scheduler</Link></li>
              <li><Link to="/cases" className="hover:text-brass-light transition-colors">Case Dossiers &amp; Alerts</Link></li>
              <li><Link to="/analytics" className="hover:text-brass-light transition-colors">Equity &amp; Impact Analytics</Link></li>
            </ul>
          </div>

          {/* Column 3: Public Access */}
          <div>
            <h3 className="font-heading text-sm font-semibold text-brass-light uppercase tracking-wider mb-3">
              Public Services
            </h3>
            <ul className="space-y-2 text-sm text-parchment-dark/80">
              <li><Link to="/display" className="hover:text-brass-light transition-colors">Live Court Display Board</Link></li>
              <li><Link to="/display#lookup" className="hover:text-brass-light transition-colors">Track Case by CNR</Link></li>
              <li><Link to="/login" className="hover:text-brass-light transition-colors">Staff Portal &amp; Role Sandbox</Link></li>
            </ul>
          </div>

          {/* Column 4: Pilot Jurisdictions & Runtime */}
          <div>
            <h3 className="font-heading text-sm font-semibold text-brass-light uppercase tracking-wider mb-3">
              Runtime &amp; Jurisdictions
            </h3>
            <div className="space-y-2 text-xs text-parchment-dark/80">
              <p className="font-medium text-parchment">Khordha (Bhubaneswar) &amp; Cuttack</p>
              <p>District &amp; Sessions, CJM, SDJM, Family &amp; Civil Divisions</p>
              <p className="font-mono pt-1 text-brass-light">
                {isBackendOffline
                  ? 'Status: Offline Fallback (Start FastAPI on :8000)'
                  : `Status: Live (${health?.casesLoaded ?? 1000} Cases • ${health?.nemotronMode === 'nvidia_nim' ? 'Nemotron NIM' : 'Fallback'})`}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-parchment/15 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-parchment-dark/70">
          <p>NyayaSetu Odisha &mdash; Decision-Support System for OSLSA &amp; District Courts</p>
          <p className="font-mono">InLegalBERT + XGBoost/SHAP + Google OR-Tools + NVIDIA Nemotron</p>
        </div>
      </div>
    </footer>
  );
}
