import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, ChevronDown } from 'lucide-react';
import { CourtEmblem } from './CourtEmblem';
import { useApp } from '../context/AppContext';
import type { DistrictCode } from '../types';

const NAV_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/triage', label: 'Triage' },
  { to: '/scheduler', label: 'Scheduler' },
  { to: '/display', label: 'Display Board' },
  { to: '/cases', label: 'Cases' },
  { to: '/analytics', label: 'Analytics' },
];

const DISTRICT_LABELS: Record<DistrictCode, string> = {
  KHORDHA_BBSR: 'Bhubaneswar (Khordha)',
  CUTTACK: 'Cuttack',
};

export function Navbar() {
  const { pathname } = useLocation();
  const { district, setDistrict, activeRole } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [districtOpen, setDistrictOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-40 bg-surface-white border-b border-border-default shadow-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex h-16 items-center justify-between">
            {/* Left: Emblem + Title */}
            <Link to="/" className="flex items-center gap-3 shrink-0">
              <CourtEmblem size={36} />
              <div className="hidden sm:block">
                <p className="font-heading text-lg font-semibold leading-tight text-court-brown">NyayaSetu</p>
                <p className="text-xs text-court-brown-light leading-none">Odisha District Courts</p>
              </div>
            </Link>

            {/* Center: Nav links (desktop) */}
            <nav className="hidden lg:flex items-center gap-1">
              {NAV_LINKS.map((link) => {
                const active = pathname === link.to || (link.to !== '/' && pathname.startsWith(link.to));
                return (
                  <Link
                    key={link.to}
                    to={link.to}
                    className={`px-3 py-2 rounded-md text-sm font-medium transition-colors duration-120 ${
                      active
                        ? 'bg-court-brown text-parchment'
                        : 'text-court-brown-light hover:bg-parchment-dark hover:text-court-brown'
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>

            {/* Right: District + Role + Hamburger */}
            <div className="flex items-center gap-2">
              {/* District Switcher */}
              <div className="relative">
                <button
                  onClick={() => setDistrictOpen(!districtOpen)}
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-parchment-dark text-court-brown border border-border-default hover:border-brass transition-colors"
                >
                  <span className="w-2 h-2 rounded-full bg-status-hearing" />
                  {DISTRICT_LABELS[district]}
                  <ChevronDown size={12} />
                </button>
                {districtOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setDistrictOpen(false)} />
                    <div className="absolute right-0 top-full mt-1 z-20 w-52 bg-surface-white border border-border-default rounded-lg shadow-lg py-1">
                      {(Object.keys(DISTRICT_LABELS) as DistrictCode[]).map((d) => (
                        <button
                          key={d}
                          onClick={() => { setDistrict(d); setDistrictOpen(false); }}
                          className={`w-full text-left px-4 py-2 text-sm transition-colors ${
                            district === d ? 'bg-parchment font-semibold text-court-brown' : 'text-court-brown-light hover:bg-parchment-dark'
                          }`}
                        >
                          {DISTRICT_LABELS[d]}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* Role Pill */}
              <span className="hidden md:inline-flex px-2.5 py-1 rounded-full text-xs font-mono font-medium bg-brass/10 text-brass-muted border border-brass/20">
                {activeRole.replace('_', ' ')}
              </span>

              {/* Login */}
              <Link
                to="/login"
                className="hidden sm:inline-flex px-3 py-1.5 rounded-md text-sm font-medium text-court-brown border border-border-default hover:bg-parchment-dark transition-colors"
              >
                Sign In
              </Link>

              {/* Hamburger */}
              <button
                className="lg:hidden p-2 rounded-md text-court-brown hover:bg-parchment-dark transition-colors"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
              >
                <Menu size={22} />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <>
          <div
            className="fixed inset-0 z-50 bg-court-brown/30 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            onKeyDown={(e) => e.key === 'Escape' && setMobileOpen(false)}
          />
          <aside className="fixed top-0 right-0 z-50 h-full w-72 bg-surface-white shadow-2xl transform transition-transform duration-220 ease-out">
            <div className="flex items-center justify-between p-4 border-b border-border-default">
              <div className="flex items-center gap-2">
                <CourtEmblem size={28} />
                <span className="font-heading font-semibold text-court-brown">NyayaSetu</span>
              </div>
              <button
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-md hover:bg-parchment-dark"
                aria-label="Close menu"
              >
                <X size={20} />
              </button>
            </div>
            <nav className="p-4 space-y-1">
              {NAV_LINKS.map((link) => {
                const active = pathname === link.to || (link.to !== '/' && pathname.startsWith(link.to));
                return (
                  <Link
                    key={link.to}
                    to={link.to}
                    onClick={() => setMobileOpen(false)}
                    className={`block px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                      active ? 'bg-court-brown text-parchment' : 'text-court-brown-light hover:bg-parchment-dark'
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
              <hr className="my-3 border-border-default" />
              <div className="px-3 py-2">
                <p className="text-xs text-court-brown-light mb-2 font-medium">District</p>
                {(Object.keys(DISTRICT_LABELS) as DistrictCode[]).map((d) => (
                  <button
                    key={d}
                    onClick={() => { setDistrict(d); setMobileOpen(false); }}
                    className={`w-full text-left px-3 py-2 rounded text-sm mb-1 ${
                      district === d ? 'bg-parchment font-semibold' : 'text-court-brown-light hover:bg-parchment-dark'
                    }`}
                  >
                    {DISTRICT_LABELS[d]}
                  </button>
                ))}
              </div>
              <Link
                to="/login"
                onClick={() => setMobileOpen(false)}
                className="block mx-3 mt-4 px-4 py-2.5 text-center rounded-md text-sm font-medium bg-court-brown text-parchment hover:bg-court-brown-light transition-colors"
              >
                Sign In
              </Link>
            </nav>
          </aside>
        </>
      )}
    </>
  );
}
