import { createContext } from 'react';
import type { DistrictCode, UserRole, Toast, SystemHealth } from '../types';

export interface AppState {
  district: DistrictCode;
  setDistrict: (d: DistrictCode) => void;
  activeRole: UserRole;
  setActiveRole: (r: UserRole) => void;
  toasts: Toast[];
  addToast: (t: Omit<Toast, 'id'>) => void;
  removeToast: (id: string) => void;
  isBackendOffline: boolean;
  health: SystemHealth | null;
  refreshHealth: () => Promise<void>;
}

export const AppContext = createContext<AppState | null>(null);
