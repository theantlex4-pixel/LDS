import { PersistentProgress } from './types';

const STORAGE_KEY = 'kolej_dolowa_lds_save_v1';

export function createDefaultProgress(): PersistentProgress {
  return {
    budget: 260,
    repairedEdges: [],
    upgradedSwitches: [],
    unlockedLamps: [],
    konwojentLevel: 1,
    locoTankLevel: 1,
    winchLevel: 0,
    pusherInLevel: 0,
    cageLevel: 0,
    pusherOutLevel: 0,
    shiftNumber: 1,
    bestScore: 0,
    operatorSignature: '',
    history: [],
  };
}

export function loadProgress(): PersistentProgress {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultProgress();
    const parsed = JSON.parse(raw) as Partial<PersistentProgress>;
    return {
      ...createDefaultProgress(),
      ...parsed,
      repairedEdges: Array.isArray(parsed.repairedEdges) ? parsed.repairedEdges : [],
      upgradedSwitches: Array.isArray(parsed.upgradedSwitches) ? parsed.upgradedSwitches : [],
      unlockedLamps: Array.isArray(parsed.unlockedLamps) ? parsed.unlockedLamps : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 12) : [],
    };
  } catch {
    return createDefaultProgress();
  }
}

export function saveProgress(progress: PersistentProgress): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Brak miejsca lub prywatny tryb przeglądarki
  }
}

export function resetProgress(): PersistentProgress {
  const fresh = createDefaultProgress();
  saveProgress(fresh);
  return fresh;
}
