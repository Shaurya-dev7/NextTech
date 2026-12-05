import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { Monitor, Search, Maximize2, Minimize2, ShieldCheck, Clock } from 'lucide-react';
import { LiveStatusBadge } from '../components/Badges';
import { SkeletonTable } from '../components/SkeletonLoader';
import { EmptyState } from '../components/EmptyState';
import { useApp } from '../context/useApp';
import { fetchCourtrooms, fetchPublicDisplay, trackCase } from '../services/api';
import type { Courtroom, PublicDisplaySlot, PublicTrackResult } from '../types';

export function DisplayBoardPage() {
  const { district, addToast } = useApp();
  const [courtrooms, setCourtrooms] = useState<Courtroom[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [slots, setSlots] = useState<PublicDisplaySlot[]>([]);
  const [settledRoomId, setSettledRoomId] = useState<string>('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [kioskMode, setKioskMode] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const loading = Boolean(selectedRoomId) && settledRoomId !== selectedRoomId;

  // Public CNR Track
  const [cnrInput, setCnrInput] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackResult, setTrackResult] = useState<PublicTrackResult | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchCourtrooms(district).then((res) => {
      if (!active) return;
      setCourtrooms(res.data);
      if (res.data.length > 0) {
        setSelectedRoomId(res.data[0].id);
      }
    });
    return () => {
      active = false;
    };
  }, [district]);

  const loadBoard = useCallback((roomId: string) => {
    if (!roomId) return;
    fetchPublicDisplay(roomId)
      .then((res) => {
        setSlots(res.data);
        setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        if (res.data.length > 0) {
          setCnrInput((prev) => prev || res.data[0].cnrNumber);
        }
      })
      .finally(() => {
        setSettledRoomId(roomId);
      });
  }, []);

  useEffect(() => {
    if (!selectedRoomId) return;
    let active = true;
    fetchPublicDisplay(selectedRoomId)
      .then((res) => {
        if (!active) return;
        setSlots(res.data);
        setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        if (res.data.length > 0) {
          setCnrInput((prev) => prev || res.data[0].cnrNumber);
        }
      })
      .finally(() => {
        if (active) setSettledRoomId(selectedRoomId);
      });
    return () => {
      active = false;
    };
  }, [selectedRoomId]);

  useEffect(() => {
    if (!autoRefresh || !selectedRoomId) return;
    const id = setInterval(() => loadBoard(selectedRoomId), 15000);
    return () => clearInterval(id);
  }, [autoRefresh, selectedRoomId, loadBoard]);

  const handleTrack = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = cnrInput.trim().toUpperCase();
    if (!/^[A-Z0-9/-]{4,30}$/.test(cleaned)) {
      setTrackError('Enter a valid CNR or Case Number (4–30 alphanumeric characters).');
      setTrackResult(null);
      return;
    }
    setTracking(true);
    setTrackError(null);
    try {
      const res = await trackCase(cleaned);
      setTrackResult(res.data);
      addToast({
        type: 'info',
        title: `Located ${cleaned}`,
        message: `Item #${res.data.positionOrder} (${res.data.estimatedStartTime} – ${res.data.estimatedEndTime})`,
      });
    } catch (err: unknown) {
      const msg = (err as { error?: { message?: string } })?.error?.message || "Case not listed on today's board.";
      setTrackResult(null);
      setTrackError(msg);
    } finally {
      setTracking(false);
    }
  };

  const hearingNow = slots.find((s) => s.liveStatus === 'HEARING_NOW');
  const upNext = slots.find((s) => s.liveStatus === 'UP_NEXT');
  const activeRoom = courtrooms.find((r) => r.id === selectedRoomId);

  return (
    <div className={kioskMode ? 'min-h-screen bg-court-brown text-parchment p-6 sm:p-10 space-y-8' : 'mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-8'}>
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-brass">
            <Monitor size={14} />
            <span>Public Courtroom Display &bull; No Login Required</span>
          </div>
          <h1 className={`font-heading font-semibold ${kioskMode ? 'text-3xl sm:text-5xl text-parchment' : 'text-2xl sm:text-3xl text-court-brown'}`}>
            Live Cause-List &amp; Calling Windows
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedRoomId}
            onChange={(e) => setSelectedRoomId(e.target.value)}
            aria-label="Select courtroom"
            className={`px-3 py-2 rounded-md border text-sm font-medium focus:outline-none ${
              kioskMode
                ? 'bg-court-brown-light border-brass/40 text-parchment'
                : 'bg-surface-white border-border-default text-court-brown'
            }`}
          >
            {courtrooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.courtName}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setAutoRefresh(!autoRefresh)}
            className={`inline-flex items-center gap-2 px-3 py-2 rounded-md text-xs font-mono font-semibold border transition-colors ${
              autoRefresh
                ? 'bg-status-hearing-bg text-status-hearing border-status-hearing/30'
                : 'bg-surface-white text-court-brown-light border-border-default'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${autoRefresh ? 'bg-status-hearing animate-pulse' : 'bg-court-brown-light/40'}`}
            />
            {autoRefresh ? `Live 15s${lastSyncedAt ? ` • ${lastSyncedAt}` : ''}` : 'Auto-Refresh Off'}
          </button>

          <button
            onClick={() => setKioskMode(!kioskMode)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-sm font-semibold border transition-colors ${
              kioskMode
                ? 'bg-brass text-court-brown border-brass'
                : 'bg-surface-white text-court-brown border-border-default hover:bg-parchment-dark'
            }`}
          >
            {kioskMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            {kioskMode ? 'Exit Court TV Mode' : 'Court TV Kiosk Mode'}
          </button>
        </div>
      </div>

      {/* Spotlight: HEARING NOW & UP NEXT */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className={`rounded-xl border-2 p-6 space-y-3 ${kioskMode ? 'bg-court-brown-light border-status-hearing' : 'bg-surface-white border-status-hearing/60 shadow-sm'}`}>
          <div className="flex items-center justify-between">
            <LiveStatusBadge status="HEARING_NOW" large />
            <span className={`font-mono text-xs ${kioskMode ? 'text-parchment-dark/80' : 'text-court-brown-light'}`}>
              {activeRoom?.courtCode || 'COURT 01'}
            </span>
          </div>
          {hearingNow ? (
            <div className="space-y-1">
              <p className={`font-mono font-bold tracking-tight ${kioskMode ? 'text-4xl text-parchment' : 'text-2xl sm:text-3xl text-court-brown'}`}>
                Item #{hearingNow.positionOrder} &mdash; {hearingNow.cnrNumber}
              </p>
              <p className={`text-sm font-mono ${kioskMode ? 'text-brass-light' : 'text-court-brown-light'}`}>
                Window: {hearingNow.callingWindow || `${hearingNow.estimatedStartTime} – ${hearingNow.estimatedEndTime}`} ({hearingNow.session} SESSION)
              </p>
            </div>
          ) : (
            <p className="text-sm opacity-75">No hearing active in this courtroom right now.</p>
          )}
        </div>

        <div className={`rounded-xl border-2 p-6 space-y-3 ${kioskMode ? 'bg-court-brown-light border-status-next' : 'bg-surface-white border-status-next/50 shadow-sm'}`}>
          <div className="flex items-center justify-between">
            <LiveStatusBadge status="UP_NEXT" large />
            <span className={`font-mono text-xs ${kioskMode ? 'text-parchment-dark/80' : 'text-court-brown-light'}`}>
              Prepare to assemble
            </span>
          </div>
          {upNext ? (
            <div className="space-y-1">
              <p className={`font-mono font-bold tracking-tight ${kioskMode ? 'text-4xl text-parchment' : 'text-2xl sm:text-3xl text-court-brown'}`}>
                Item #{upNext.positionOrder} &mdash; {upNext.cnrNumber}
              </p>
              <p className={`text-sm font-mono ${kioskMode ? 'text-brass-light' : 'text-court-brown-light'}`}>
                Est. Calling: {upNext.callingWindow || `${upNext.estimatedStartTime} – ${upNext.estimatedEndTime}`} ({upNext.session} SESSION)
              </p>
            </div>
          ) : (
            <p className="text-sm opacity-75">No upcoming slot queued.</p>
          )}
        </div>
      </div>

      {/* Public CNR Lookup */}
      {!kioskMode && (
        <section id="lookup" className="bg-surface-white border border-border-default rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-heading text-lg font-semibold text-court-brown">
                Track Your Case Position (CNR Lookup)
              </h2>
              <p className="text-xs text-court-brown-light">
                Check exact Item # and estimated calling window in English or Odia without needing an account.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-status-hearing font-medium">
              <ShieldCheck size={14} /> Privacy-safe (Zero PII exposed)
            </span>
          </div>

          <form onSubmit={handleTrack} className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-court-brown-light" />
              <input
                type="text"
                value={cnrInput}
                onChange={(e) => setCnrInput(e.target.value)}
                placeholder="Enter CNR Number (e.g. ODKH020068562018)"
                className="w-full pl-9 pr-4 py-2.5 rounded-md border border-border-default bg-parchment/30 font-mono text-sm text-court-brown focus:outline-none focus:border-brass"
              />
            </div>
            <button
              type="submit"
              disabled={tracking}
              className="px-5 py-2.5 rounded-md bg-court-brown text-parchment text-sm font-semibold hover:bg-court-brown-light disabled:opacity-60 transition-colors"
            >
              {tracking ? 'Searching...' : 'Find Calling Window'}
            </button>
          </form>

          {trackError && (
            <p className="text-sm text-tier-critical bg-tier-critical-bg border border-tier-critical/20 px-4 py-2.5 rounded-md">
              {trackError}
            </p>
          )}

          {trackResult && (
            <div className="bg-parchment border border-brass/40 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono font-bold text-court-brown">{trackResult.cnrNumber}</span>
                  <LiveStatusBadge status={trackResult.liveStatus} />
                </div>
                <p className="text-xs text-court-brown-light">
                  {trackResult.courtName} &bull; Item #{trackResult.positionOrder} ({trackResult.session} Session)
                </p>
                <p className="font-odia text-xs text-court-brown mt-1">
                  ଆନୁମାନିକ ଡାକରା ସମୟ: <span className="font-mono font-semibold">{trackResult.callingWindow || `${trackResult.estimatedStartTime} – ${trackResult.estimatedEndTime}`}</span> | ଆଗରେ ମାମଲା: {trackResult.casesAhead}
                </p>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <p className="text-xs text-court-brown-light flex items-center sm:justify-end gap-1">
                  <Clock size={12} /> Estimated Window
                </p>
                <p className="font-mono text-lg font-bold text-court-brown">
                  {trackResult.callingWindow || `${trackResult.estimatedStartTime} – ${trackResult.estimatedEndTime}`}
                </p>
                <p className="text-xs font-mono text-brass-muted">
                  {trackResult.casesAhead} {trackResult.casesAhead === 1 ? 'case' : 'cases'} ahead
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Full Live Queue Table */}
      {loading ? (
        <SkeletonTable rows={6} />
      ) : slots.length === 0 ? (
        <EmptyState
          title="No Cause List Published Today"
          description="This courtroom has not published a live schedule for today yet."
        />
      ) : (
        <div className={`rounded-xl border overflow-hidden ${kioskMode ? 'bg-court-brown-light border-parchment/20' : 'bg-surface-white border-border-default shadow-sm'}`}>
          <div className={`px-5 py-3.5 border-b flex items-center justify-between ${kioskMode ? 'border-parchment/15' : 'border-border-default bg-parchment/50'}`}>
            <span className={`text-sm font-semibold ${kioskMode ? 'text-parchment' : 'text-court-brown'}`}>
              Today&apos;s Daily Board ({slots.length} Matters)
            </span>
            <span className={`text-xs font-mono ${kioskMode ? 'text-brass-light' : 'text-court-brown-light'}`}>
              Privacy-Stripped Live Feed
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={`text-xs font-mono uppercase tracking-wider border-b ${kioskMode ? 'border-parchment/15 text-parchment-dark/70' : 'border-border-default text-court-brown-light bg-surface-muted'}`}>
                  <th className="py-3 px-4">Item #</th>
                  <th className="py-3 px-4">CNR Number</th>
                  <th className="py-3 px-4">Session</th>
                  <th className="py-3 px-4">Calling Window</th>
                  <th className="py-3 px-4">Cases Ahead</th>
                  <th className="py-3 px-4">Live Status</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${kioskMode ? 'divide-parchment/15' : 'divide-border-default'}`}>
                {slots.map((slot) => (
                  <tr
                    key={`${slot.positionOrder}-${slot.cnrNumber}`}
                    className={`transition-colors ${kioskMode ? 'hover:bg-court-brown/40' : 'hover:bg-parchment/40'}`}
                  >
                    <td className={`py-3.5 px-4 font-mono font-bold ${kioskMode ? 'text-xl text-brass-light' : 'text-sm text-court-brown'}`}>
                      #{slot.positionOrder}
                    </td>
                    <td className={`py-3.5 px-4 font-mono font-semibold ${kioskMode ? 'text-xl text-parchment' : 'text-sm text-court-brown'}`}>
                      {slot.cnrNumber}
                    </td>
                    <td className={`py-3.5 px-4 text-xs font-mono ${kioskMode ? 'text-parchment-dark/80' : 'text-court-brown-light'}`}>
                      {slot.session}
                    </td>
                    <td className={`py-3.5 px-4 font-mono font-medium ${kioskMode ? 'text-lg text-parchment' : 'text-sm text-court-brown'}`}>
                      {slot.callingWindow || `${slot.estimatedStartTime} – ${slot.estimatedEndTime}`}
                    </td>
                    <td className={`py-3.5 px-4 font-mono text-sm ${kioskMode ? 'text-parchment-dark/80' : 'text-court-brown-light'}`}>
                      {slot.casesAhead}
                    </td>
                    <td className="py-3.5 px-4">
                      <LiveStatusBadge status={slot.liveStatus} large={kioskMode} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
