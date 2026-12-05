import { useState, useCallback, useEffect, type ReactNode } from 'react';
import {
  fetchHealth,
  getIsBackendOffline,
  onBackendStatusChange,
  setApiAuthHeaders,
} from '../services/api';
import { AppContext } from './appContextStore';
import type { DistrictCode, UserRole, Toast, SystemHealth } from '../types';

const STORAGE_DISTRICT_KEY = 'nyayasetu_district';
const STORAGE_ROLE_KEY = 'nyayasetu_role';
const VALID_DISTRICTS: DistrictCode[] = ['KHORDHA_BBSR', 'CUTTACK'];
const VALID_ROLES: UserRole[] = ['dlsa_officer', 'courtmaster', 'judge', 'admin'];

function readInitialDistrict(): DistrictCode {
  try {
    const saved = localStorage.getItem(STORAGE_DISTRICT_KEY) as DistrictCode | null;
    if (saved && VALID_DISTRICTS.includes(saved)) return saved;
  } catch {
    // Ignore storage read errors in restricted browsers
  }
  return 'KHORDHA_BBSR';
}

function readInitialRole(): UserRole {
  try {
    const saved = localStorage.getItem(STORAGE_ROLE_KEY) as UserRole | null;
    if (saved && VALID_ROLES.includes(saved)) return saved;
  } catch {
    // Ignore storage read errors in restricted browsers
  }
  return 'dlsa_officer';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [district, setDistrictState] = useState<DistrictCode>(readInitialDistrict);
  const [activeRole, setActiveRoleState] = useState<UserRole>(readInitialRole);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [isBackendOffline, setIsBackendOffline] = useState<boolean>(getIsBackendOffline);
  const [health, setHealth] = useState<SystemHealth | null>(null);

  // Synchronize auth headers synchronously on state change & initial load
  setApiAuthHeaders(activeRole, district);

  const setDistrict = useCallback((next: DistrictCode) => {
    setDistrictState(next);
    try {
      localStorage.setItem(STORAGE_DISTRICT_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setActiveRole = useCallback((next: UserRole) => {
    setActiveRoleState(next);
    try {
      localStorage.setItem(STORAGE_ROLE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const res = await fetchHealth();
      setHealth(res.data);
      setIsBackendOffline(res.data.status === 'offline' || getIsBackendOffline());
    } catch {
      setIsBackendOffline(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const unsub = onBackendStatusChange((offline) => {
      if (active) setIsBackendOffline(offline);
    });
    fetchHealth()
      .then((res) => {
        if (!active) return;
        setHealth(res.data);
        setIsBackendOffline(res.data.status === 'offline' || getIsBackendOffline());
      })
      .catch(() => {
        if (active) setIsBackendOffline(true);
      });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const addToast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const toast: Toast = { ...t, id };
    setToasts((prev) => [...prev, toast]);
    const dur = t.duration ?? (t.type === 'error' ? 6000 : 4000);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), dur);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  return (
    <AppContext.Provider
      value={{
        district,
        setDistrict,
        activeRole,
        setActiveRole,
        toasts,
        addToast,
        removeToast,
        isBackendOffline,
        health,
        refreshHealth,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
