export type DepartmentGroup = 'tasmowe' | 'mechaniczne' | 'gornicze' | 'podsadzka' | 'wiertniczy' | 'firma';

export type DepartmentId =
  | 'T1'
  | 'T2'
  | 'T3'
  | 'C7'
  | 'C8'
  | 'C9'
  | 'G1'
  | 'G2'
  | 'G6'
  | 'GA'
  | 'GW'
  | 'SKKT'
  | 'KPAP';

export interface DepartmentDef {
  id: DepartmentId;
  name: string;
  group: DepartmentGroup;
  color: string;
}

export const DEPARTMENTS: Record<DepartmentId, DepartmentDef> = {
  T1: { id: 'T1', name: 'Oddział taśmowy T1', group: 'tasmowe', color: '#0ea5e9' },
  T2: { id: 'T2', name: 'Oddział taśmowy T2', group: 'tasmowe', color: '#0284c7' },
  T3: { id: 'T3', name: 'Oddział taśmowy T3', group: 'tasmowe', color: '#38bdf8' },
  C7: { id: 'C7', name: 'Oddział mechaniczny C7', group: 'mechaniczne', color: '#f59e0b' },
  C8: { id: 'C8', name: 'Oddział mechaniczny C8', group: 'mechaniczne', color: '#d97706' },
  C9: { id: 'C9', name: 'Oddział mechaniczny C9', group: 'mechaniczne', color: '#fbbf24' },
  G1: { id: 'G1', name: 'Oddział górniczy G1', group: 'gornicze', color: '#10b981' },
  G2: { id: 'G2', name: 'Oddział górniczy G2', group: 'gornicze', color: '#059669' },
  G6: { id: 'G6', name: 'Oddział górniczy G6', group: 'gornicze', color: '#34d399' },
  GA: { id: 'GA', name: 'Oddział podsadzki GA', group: 'podsadzka', color: '#a855f7' },
  GW: { id: 'GW', name: 'Oddział wiertniczy GW', group: 'wiertniczy', color: '#f97316' },
  SKKT: { id: 'SKKT', name: 'Firma SKKT (żwir, piach)', group: 'firma', color: '#94a3b8' },
  KPAP: { id: 'KPAP', name: 'Firma KPAP (żwir, piach)', group: 'firma', color: '#cbd5e1' },
};

export const DEPARTMENT_LIST: DepartmentDef[] = Object.values(DEPARTMENTS);
