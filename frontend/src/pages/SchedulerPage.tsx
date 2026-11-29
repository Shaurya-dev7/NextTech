import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  Play,
  CheckCircle2,
  FastForward,
  PauseCircle,
  Sun,
  Briefcase,
  Clock,
} from 'lucide-react';
import { LiveStatusBadge } from '../components/Badges';
import { SkeletonTable } from '../components/SkeletonLoader';
import { EmptyState } from '../components/EmptyState';
import { useApp } from '../context/AppContext';
import { fetchCourtrooms, generateSchedule, updateSlotStatus } from '../services/api';
import type { Courtroom, CauseListSlot, ScheduleMetrics, SittingMode, LiveStatus } from '../types';

export function SchedulerPage() {
  const { district, activeRole, addToast } = useApp();
  const [courtrooms, setCourtrooms] = useState<Courtroom[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [sittingMode, setSittingMode] = useState<SittingMode>('STANDARD');
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toISOString().split('T')[0]);

  const [slots, setSlots] = useState<CauseListSlot[]>([]);
  const [metrics, setMetrics] = useState<ScheduleMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [optimizing, setOptimizing] = useState(false);
  const [updatingSlotId, setUpdatingSlotId] = useState<string | null>(null);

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

  const handleGenerate = async (modeOverride?: SittingMode) => {
    if (!selectedRoomId) return;
    const mode = modeOverride ?? sittingMode;
    setOptimizing(true);
    try {
      const res = await generateSchedule({
        courtroomId: selectedRoomId,
        scheduleDate,
        sittingMode: mode,
        caseIds: ['c001-bbsr-bail-01', 'c010-bbsr-bail-02', 'c005-bbsr-civil-01', 'c003-bbsr-family-01', 'c009-bbsr-crim-01', 'c007-bbsr-exec-01'],
        bufferPct: 0.15,
      });

      // Adjust displayed start/end times smoothly when Summer Morning mode is selected
      const adjustedSlots = res.data.slots.map((s) => {
        if (mode === 'SUMMER_MORNING') {
          const shiftHours = (hhmm: string, delta: number) => {
            const [h, m] = hhmm.split(':').map(Number);
            const newH = String(h + delta).padStart(2, '0');
            return `${newH}:${String(m).padStart(2, '0')}`;
          };
          return {
            ...s,
            estimatedStartTime: shiftHours(s.estimatedStartTime, -3),
            estimatedEndTime: shiftHours(s.estimatedEndTime, -3),
          };
        }
        return s;
      });

      setSlots(adjustedSlots);
      setMetrics(res.data.metrics);
      addToast({
        type: 'success',
        title: 'Cause List Optimized',
        message: `Packed ${adjustedSlots.length} hearings in ${res.data.metrics.solverTimeMs}ms (${mode === 'SUMMER_MORNING' ? 'Summer Morning' : 'Standard'} sitting).`,
      });
    } catch {
      addToast({ type: 'error', title: 'Solver Error', message: 'Could not optimize daily cause list.' });
    } finally {
      setOptimizing(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedRoomId) {
      handleGenerate();
    }
  }, [selectedRoomId]);

  const handleSittingToggle = (mode: SittingMode) => {
    setSittingMode(mode);
    handleGenerate(mode);
  };

  const handleLiveTrigger = async (
    slot: CauseListSlot,
    newStatus: LiveStatus,
    actualMins?: number,
    shiftDeltaMins = 0,
  ) => {
    if (activeRole !== 'courtmaster' && activeRole !== 'admin') {
      addToast({
        type: 'warning',
        title: 'Bench Clerk Action',
        message: 'Live cause-list updates require Courtmaster or Admin role (switch on Sign In page).',
      });
      return;
    }
    setUpdatingSlotId(slot.id);
    try {
      await updateSlotStatus(slot.id, {
        liveStatus: newStatus,
        actualDurationMins: actualMins,
        expectedVersion: slot.version,
      });

      // Ripple downstream calling windows locally for immediate UX feedback
      const shiftTime = (hhmm: string, delta: number) => {
        const [h, m] = hhmm.split(':').map(Number);
        const total = Math.max(0, h * 60 + m + delta);
        return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
      };

      setSlots((prev) => {
        let passedTarget = false;
        let promotedNext = false;
        return prev.map((s) => {
          if (s.id === slot.id) {
            passedTarget = true;
            return {
              ...s,
              liveStatus: newStatus,
              actualDurationMins: actualMins ?? s.actualDurationMins,
              version: s.version + 1,
            };
          }
          if (passedTarget && s.session === slot.session && s.liveStatus !== 'COMPLETED') {
            let nextStatus = s.liveStatus;
            if ((newStatus === 'COMPLETED' || newStatus === 'ADJOURNED') && !promotedNext && s.liveStatus === 'UP_NEXT') {
              nextStatus = 'HEARING_NOW';
              promotedNext = true;
            }
            return {
              ...s,
              liveStatus: nextStatus,
              estimatedStartTime: shiftTime(s.estimatedStartTime, shiftDeltaMins),
              estimatedEndTime: shiftTime(s.estimatedEndTime, shiftDeltaMins),
            };
          }
          return s;
        });
      });

      addToast({
        type: 'success',
        title: `Slot #${slot.positionOrder} Updated`,
        message:
          shiftDeltaMins < 0
            ? `Finished early — downstream windows pulled forward by ${Math.abs(shiftDeltaMins)} mins.`
            : shiftDeltaMins > 0
            ? `Overrun logged — downstream windows shifted +${shiftDeltaMins} mins & synced to Display Board.`
            : `Marked ${newStatus.replace('_', ' ')} and synced to Display Board.`,
      });
    } catch {
      addToast({ type: 'error', title: 'Update Failed', message: 'Could not update slot status.' });
    } finally {
      setUpdatingSlotId(null);
    }
  };

  const morningSlots = slots.filter((s) => s.session === 'MORNING');
  const afternoonSlots = slots.filter((s) => s.session === 'AFTERNOON');

  const renderSessionBoard = (title: string, windowLabel: string, utilPct: number, items: CauseListSlot[]) => (
    <div className="bg-surface-white border border-border-default rounded-xl overflow-hidden shadow-sm flex flex-col">
      <div className="p-4 border-b border-border-default bg-parchment/50 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-lg font-semibold text-court-brown">{title}</h2>
            <p className="text-xs font-mono text-court-brown-light">{windowLabel} &bull; 15% Overrun Buffer Enforced</p>
          </div>
          <span className="font-mono text-sm font-bold text-court-brown">{utilPct.toFixed(0)}% Utilized</span>
        </div>

        {/* Utilization & 15% Buffer Meter */}
        <div className="h-2.5 rounded-full bg-parchment-dark overflow-hidden flex">
          <div
            className="bg-status-hearing transition-all duration-300"
            style={{ width: `${Math.min(85, utilPct)}%` }}
            title="Scheduled Hearings"
          />
          <div
            className="bg-brass/40 ml-auto"
            style={{ width: '15%' }}
            title="15% Overrun Safety Buffer"
          />
        </div>
      </div>

      <div className="divide-y divide-border-default flex-1">
        {items.length === 0 ? (
          <div className="p-8 text-center text-xs text-court-brown-light">
            No hearings allocated to this session yet.
          </div>
        ) : (
          items.map((slot) => (
            <div key={slot.id} className="p-4 space-y-3 hover:bg-parchment/30 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-md bg-court-brown text-parchment font-mono text-xs font-bold flex items-center justify-center">
                    #{slot.positionOrder}
                  </span>
                  <div>
                    <Link
                      to={`/cases/${slot.caseId}`}
                      className="font-mono text-sm font-bold text-court-brown hover:text-brass"
                    >
                      {slot.cnrNumber}
                    </Link>
                    <p className="text-xs text-court-brown-light">
                      {slot.caseType} &bull; {slot.actsSections}
                    </p>
                  </div>
                </div>
                <LiveStatusBadge status={slot.liveStatus} />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-court-brown-light">
                <span className="inline-flex items-center gap-1 text-court-brown font-semibold">
                  <Clock size={13} className="text-brass-muted" />
                  {slot.estimatedStartTime} &ndash; {slot.estimatedEndTime} ({slot.predictedDurationMins}m est.)
                </span>
                <span>{slot.hearingStage}</span>
              </div>

              {/* Live Re-Schedule Triggers */}
              {slot.liveStatus !== 'COMPLETED' && slot.liveStatus !== 'ADJOURNED' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    disabled={updatingSlotId !== null}
                    onClick={() =>
                      handleLiveTrigger(
                        slot,
                        'COMPLETED',
                        Math.max(5, slot.predictedDurationMins - 10),
                        -10,
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-status-hearing-bg text-status-hearing border border-status-hearing/30 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    <CheckCircle2 size={12} />
                    Completed Early (-10m)
                  </button>
                  <button
                    disabled={updatingSlotId !== null}
                    onClick={() => handleLiveTrigger(slot, 'HEARING_NOW', undefined, 15)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-tier-high-bg text-tier-high border border-tier-high/30 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    <FastForward size={12} />
                    +15m Overrun
                  </button>
                  <button
                    disabled={updatingSlotId !== null}
                    onClick={() => handleLiveTrigger(slot, 'ADJOURNED', 5, -slot.predictedDurationMins + 5)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-status-adjourned-bg text-status-adjourned border border-status-adjourned/30 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    <PauseCircle size={12} />
                    Adjourned
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-brass-muted">
            OR-Tools CP-SAT Optimizer &bull; {district === 'KHORDHA_BBSR' ? 'Bhubaneswar (Khordha)' : 'Cuttack'}
          </p>
          <h1 className="font-heading text-2xl sm:text-3xl font-semibold text-court-brown">
            Dynamic Cause-List Scheduler
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedRoomId}
            onChange={(e) => setSelectedRoomId(e.target.value)}
            aria-label="Courtroom"
            className="px-3 py-2 rounded-md border border-border-default bg-surface-white text-sm font-medium text-court-brown focus:outline-none focus:border-brass"
          >
            {courtrooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.courtName}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={scheduleDate}
            onChange={(e) => setScheduleDate(e.target.value)}
            className="px-3 py-2 rounded-md border border-border-default bg-surface-white text-sm font-mono text-court-brown focus:outline-none focus:border-brass"
          />

          <button
            onClick={() => handleGenerate()}
            disabled={optimizing || !selectedRoomId}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-court-brown text-parchment text-sm font-semibold hover:bg-court-brown-light disabled:opacity-60 transition-colors active:scale-[0.98]"
          >
            <Play size={14} />
            {optimizing ? 'Solving CP-SAT...' : 'Generate Optimized Cause List'}
          </button>
        </div>
      </div>

      {/* Sitting Mode & Metrics Strip */}
      <div className="bg-surface-white border border-border-default rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono uppercase text-court-brown-light mr-1">Odisha Sitting Mode:</span>
          <button
            onClick={() => handleSittingToggle('STANDARD')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              sittingMode === 'STANDARD'
                ? 'bg-court-brown text-parchment'
                : 'bg-parchment text-court-brown-light hover:bg-parchment-dark'
            }`}
          >
            <Briefcase size={13} />
            Standard (10:30 AM &ndash; 5:00 PM)
          </button>
          <button
            onClick={() => handleSittingToggle('SUMMER_MORNING')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              sittingMode === 'SUMMER_MORNING'
                ? 'bg-brass text-court-brown'
                : 'bg-parchment text-court-brown-light hover:bg-parchment-dark'
            }`}
          >
            <Sun size={13} />
            Summer Morning (7:00 AM &ndash; 1:00 PM)
          </button>
        </div>

        {metrics && (
          <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
            <span className="text-court-brown">
              Scheduled: <strong>{metrics.scheduledCount}</strong>
            </span>
            <span className="text-status-hearing">
              Spillover: <strong>{metrics.deferredOverflowCount}</strong>
            </span>
            <span className="text-court-brown-light">
              Solver: <strong>{metrics.solverTimeMs}ms</strong>
            </span>
          </div>
        )}
      </div>

      {/* Side-by-Side Morning & Afternoon Boards */}
      {loading ? (
        <SkeletonTable rows={5} />
      ) : slots.length === 0 ? (
        <EmptyState
          title="No Cause List Generated"
          description="Click Generate Optimized Cause List to run OR-Tools packing."
          actionLabel="Generate Schedule"
          onAction={() => handleGenerate()}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {renderSessionBoard(
            'Morning Session',
            sittingMode === 'SUMMER_MORNING' ? '07:30 AM – 10:00 AM' : '11:00 AM – 01:30 PM',
            metrics?.morningUtilizationPct ?? 84,
            morningSlots,
          )}
          {renderSessionBoard(
            'Afternoon Session',
            sittingMode === 'SUMMER_MORNING' ? '10:30 AM – 01:00 PM' : '02:00 PM – 05:00 PM',
            metrics?.afternoonUtilizationPct ?? 78.5,
            afternoonSlots,
          )}
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-court-brown-light bg-parchment-dark/60 border border-border-default rounded-lg px-4 py-3">
        <span className="inline-flex items-center gap-1.5">
          <CalendarClock size={14} className="text-brass-muted" />
          All live status changes automatically update the Public Display Board.
        </span>
        <Link to="/display" className="font-semibold text-court-brown hover:text-brass">
          Preview Public Display Board &rarr;
        </Link>
      </div>
    </div>
  );
}
