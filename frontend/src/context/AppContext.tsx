import { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import type { DistrictCode, UserRole, Toast } from '../types';

interface AppState {
  district: DistrictCode;
  setDistrict: (d: DistrictCode) => void;
  activeRole: UserRole;
  setActiveRole: (r: UserRole) => void;
  toasts: Toast[];
  addToast: (t: Omit<Toast, 'id'>) => void;
  removeToast: (id: string) => void;
}

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [district, setDistrict] = useState<DistrictCode>('KHORDHA_BBSR');
  const [activeRole, setActiveRole] = useState<UserRole>('dlsa_officer');
  const [toasts, setToasts] = useState<Toast[]>([]);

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
    <AppContext.Provider value={{ district, setDistrict, activeRole, setActiveRole, toasts, addToast, removeToast }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
