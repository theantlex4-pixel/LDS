import { mineAudio } from './audio';
import { CARGO_CATALOG } from './data/cargoCatalog';
import {
  AIR_POINTS,
  BAKED_EDGES,
  CROSSING_BARRIERS,
  DUSTY_SWITCH_IDS,
  KP_GATES,
  LAMP_DEFS,
  MAP_BUILD_MODE,
  SHAFT_GATE,
  SWITCH_DEFS,
  ZONE_MAP,
  getEdge,
  getNode,
  getSwitchDef,
  resolveTransition,
  sampleEdge,
} from './data/mineMap';
import { findCorridorPath, findNearestWalkable, isWalkable } from './navigation';
import { loadProgress, resetProgress, saveProgress } from './storage';
import {
  CargoType,
  GamePhase,
  HudSnapshot,
  KCraneState,
  Konwojent,
  Locomotive,
  MachineAtWywrot,
  MaterialLogEntry,
  Operator,
  Particle,
  PersistentProgress,
  PreviousShiftSummary,
  RadioMessage,
  RailCar,
  ShiftOrder,
  ShiftStats,
  SpilledItem,
  SwitchState,
  TrackCondition,
  ZoneId,
} from './types';

const CAR_SPACING = 22;
const LOCO_CAR_SPACING = 24;
const COUPLE_RADIUS = 46;
const MAX_COUPLE_GRAPH_DIST = 62;
const DIAMOND_HIT_DIST = 14;
const SWITCH_REACH = 26;

interface SpineSeg {
  edgeId: string;
  /** Direction pointing from REAR toward FRONT of the coupled train along edgeId */
  dir: 1 | -1;
  length: number;
}

type BlockerKind = 'none' | 'car' | 'loco' | 'buffer' | 'gate' | 'crossing' | 'switch_fault' | 'crossing_car';

export type ShaftPhase =
  | 'IDLE'
  | 'WINCH_PULL'
  | 'PUSHER_IN'
  | 'PUSHER_RETRACT'
  | 'GATES_CLOSING'
  | 'HOIST_UP'
  | 'SURFACE_WAIT'
  | 'HOIST_DOWN'
  | 'GATES_OPENING'
  | 'PUSHER_OUT'
  | 'PUSHER_OUT_RETRACT';

interface ShaftQueuedItem {
  cargo: CargoType;
  code: string;
  orderId?: string;
  department?: string;
}

const SHAFT_STAGE_DIST = 34; // e_s_shaft_in dist right in front of the cage (y=360) where the zapychak grabs the car
const SHAFT_OUT_PUSH_DIST = 66; // e_s_shaft_out dist where wypychak leaves newly arrived loaded car (y=460)
const SHAFT_CAGE_NORTH_Y = 374;
const SHAFT_CAGE_SOUTH_Y = 412;

interface TrackBlocker {
  kind: BlockerKind;
  arcDist: number;
  car?: RailCar;
  moveDirOnTarget?: 1 | -1;
  gateLabel?: string;
  x?: number;
  y?: number;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = Math.floor(s / 60)
    .toString()
    .padStart(2, '0');
  const ss = (s % 60).toString().padStart(2, '0');
  return `${mm}:${ss}`;
}

/** Klucz zapisu przełącznika Książki Pracy Maszyny (OC) */
const LOGBOOK_ENABLED_KEY = 'lds_logbook_enabled';

function loadLogbookEnabled(): boolean {
  try {
    const val = localStorage.getItem(LOGBOOK_ENABLED_KEY);
    if (val === '0' || val === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return true; // domyślnie włączona od początku zmiany (z przyciskiem wyłączenia!)
}

export class MineGameEngine {
  public phase: GamePhase = 'TITLE_MENU';
  public progress: PersistentProgress;
  public logbookEnabled: boolean = loadLogbookEnabled();
  public selectedDurationMin = 12;

  public elapsedSec = 0;
  public durationSec = 12 * 60;
  public time = 0;

  public loco!: Locomotive;
  public konwojent!: Konwojent;
  public operator!: Operator;
  public cars: RailCar[] = [];
  public switches: Record<string, SwitchState> = {};
  public trackConditions: Record<string, TrackCondition> = {};
  public spills: SpilledItem[] = [];
  public particles: Particle[] = [];

  public orders: ShiftOrder[] = [];
  public radioLog: RadioMessage[] = [];
  public wywrotMachine: MachineAtWywrot = {
    active: false,
    label: 'Brak maszyny',
    machineKind: 'loader',
    cargoNeeded: 'ROZLADUNEK',
    stage: 'IDLE',
    progress: 0,
    tiresTotal: 1,
    tiresRemaining: 0,
    partsTotal: 1,
    partsRemaining: 0,
    waitingSec: 0,
    maxWaitSec: 180,
  };
  public refueling = false;
  public shakeAmount = 0;

  /** Dobudówka Komory Paliw (KP) — podjeżdżający paliwiak po łuku z prawej krawędzi mapy (1 cysterna = 3 paliwiaki) */
  public kpStation: {
    active: boolean;
    phase: 'IDLE' | 'APPROACHING' | 'FUELING' | 'LEAVING';
    pathT: number; // 0..1 po łuku wjazdu / wyjazdu
    truckX: number;
    truckY: number;
    truckAngle: number;
    label: string;
    progress: number;
    activeSide: 1 | 2;
    tankerUsesOnSide: number;
    nextArrivalSec: number;
  } = {
    active: false,
    phase: 'IDLE',
    pathT: 0,
    truckX: 1110,
    truckY: 638,
    truckAngle: Math.PI / 2,
    label: 'Oczekiwanie na paliwiak',
    progress: 0,
    activeSide: 1,
    tankerUsesOnSide: 0,
    nextArrivalSec: 10,
  };

  /** Oddział Rząpie (R) — cykl 4 dedykowanych wozów (R → WR → opcjonalnie powrót do R) */
  private nextRzapEventSec = 38;
  private rzapActive = false;
  private rzapReturnRequired = true;
  private wrTipTimer = 0;

  /** Podsumowanie losowych zmian II, III i IV przed naszym przyjściem na I zmianę (06:00) */
  public previousShifts: PreviousShiftSummary[] = [];

  /** Książka Materiałów: ewidencja zjazdów z szybu + licznik „Wydał” */
  public materialLog: MaterialLogEntry[] = [];
  public disbursedCount = 0;

  /** Tryb nielegalnego wekslowania na łańcuch (ciągnięcie na odległość przez rozjazd na równoległy tor!) */
  public chainMode = false;
  public chainCarId: string | null = null;
  public chainFineRisk = 0; // 0..100
  private chainFineCooldown = 0;
  private derailCheckCooldown = 0;

  /** Suwnica na Kołysce (K) wychodząca aż nad drogę — załadunek ŁK (łyżka) i wozów (paka) przez konwojenta */
  public kCrane: KCraneState = {
    active: false,
    phase: 'IDLE',
    vehicleType: 'loader',
    department: 'G1',
    label: 'Ładowarka ŁK-1 (G1)',
    cargoWanted: 'OBUDOWY_BLACHY',
    vehicleX: 288,
    trolleyY: 188,
    progress: 0,
    nextArrivalSec: 22,
    notified: false,
  };

  /** Landy podjeżdżające drogą do rampy Firma (F) po kontenery */
  public fRampLand: {
    active: boolean;
    phase: 'IDLE' | 'APPROACHING' | 'LOADING' | 'LEAVING';
    x: number;
    y: number;
    progress: number;
    nextArrivalSec: number;
  } = {
    active: false,
    phase: 'IDLE',
    x: -40,
    y: 620,
    progress: 0,
    nextArrivalSec: 16,
  };

  /** Brama przed szybem S (przerywana linia między rozjazdami 1 i 2) */
  public gateOpen = false;
  public gateReady = false;
  public gateAnim = 0; // 0 = zamknięta, 1 = otwarta
  /** Dwie niezależne bramy/drzwi na Komorze Paliw (Tor 1 i Tor 2) */
  public kpGateOpen: Record<'kp_gate_1' | 'kp_gate_2', boolean> = {
    kp_gate_1: false,
    kp_gate_2: false,
  };
  public kpGateAnim: Record<'kp_gate_1' | 'kp_gate_2', number> = {
    kp_gate_1: 0,
    kp_gate_2: 0,
  };
  /** Dwa szlabany na przejeździe drogowym (poniżej T2 i powyżej F1) + sygnalizator */
  public crossingOpen = false;
  public crossingAnim = 0; // 0 = zamknięte (czerwone), 1 = otwarte (zielone)
  /** Kołowrót / automatyczny cykl klatki 1-wozowej szybu S (kołowrót → zapychak → góra/dół → wypychak) */
  public winchActive = false;
  public winchTargetCarId: string | null = null;
  public winchPulledCount = 0;
  public shaftHoistCooldown = 0;
  public shaftPhase: ShaftPhase = 'IDLE';
  public shaftPhaseTimer = 0;
  public shaftPhaseDuration = 1;
  /** 0 = klatka na podszybiu (-600), 1 = klatka u góry (powierzchnia) */
  public shaftCageAnim = 0;
  /** 0 = wrota klatki otwarte, 1 = wrota klatki zamknięte */
  public shaftCageClosedAnim = 0;
  /** 0 = schowany, 1 = wysunięty do środka klatki */
  public shaftPusherInAnim = 0;
  /** 0 = schowany, 1 = wysunięty na stronę NOWE */
  public shaftPusherOutAnim = 0;
  /** Ładunek zjeżdżający aktualnie w klatce z powierzchni */
  public shaftCageCargo: ShaftQueuedItem | null = null;
  public shaftQueue: ShaftQueuedItem[] = [];
  private shaftPushOutCarId: string | null = null;
  private shaftWrongSideCooldown = 0;

  public stats: ShiftStats = this.emptyStats();
  private carSeq = 1;
  private msgSeq = 1;
  private spillCooldown = 0;
  private nextKpEventSec = 75;
  private nextWywrotEventSec = 95;
  private nextSzybSpawnCheck = 5;
  private smokeTimer = 0;
  private bumpCooldown = 0;
  private konwojentPathGoal: { x: number; y: number } | null = null;
  private pendingZoneTimers: Record<string, number> = {};
  private spine: SpineSeg[] = [];
  private spineLeadS = 0;

  private onHudUpdate: (snap: HudSnapshot) => void;
  private hudThrottle = 0;

  constructor(onHudUpdate: (snap: HudSnapshot) => void) {
    this.onHudUpdate = onHudUpdate;
    this.progress = loadProgress();
    this.setupWorldForShift();
    if (MAP_BUILD_MODE || !this.logbookEnabled) {
      this.phase = 'PLAYING';
    } else {
      // Domyślnie od razu otwieramy Książkę Pracy Maszyny (OC o 06:00) z możliwością wyłączenia!
      this.phase = 'LOGBOOK_START';
    }
  }

  private emptyStats(): ShiftStats {
    return {
      ordersDone: 0,
      ordersTotal: 0,
      carsDelivered: 0,
      fuelExchanged: 0,
      machinesUnloaded: 0,
      spills: 0,
      spillsRecovered: 0,
      switchFaults: 0,
      bufferBumps: 0,
      repairsMade: 0,
      earnedBudget: 0,
    };
  }

  private simulatePreviousShifts(): void {
    const operators = [
      'Marek Kowalski',
      'Tomasz Nowak',
      'Piotr Zieliński',
      'Łukasz Wójcik',
      'Grzegorz Kamiński',
      'Krzysztof Mazur',
      'Andrzej Dąbrowski',
      'Rafał Krawczyk',
    ];
    const konwojenci = [
      'Paweł Wiśniewski',
      'Bartek Lewandowski',
      'Dawid Szymański',
      'Kamil Woźniak',
      'Michał Kozłowski',
      'Marcin Jankowski',
      'Damian Wojciechowski',
      'Jakub Kwiatkowski',
    ];
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const op2 = pick(operators);
    const kon2 = pick(konwojenci);
    const op3 = pick(operators.filter((n) => n !== op2));
    const kon3 = pick(konwojenci.filter((n) => n !== kon2));
    const op4 = pick(operators.filter((n) => n !== op2 && n !== op3));
    const kon4 = pick(konwojenci.filter((n) => n !== kon2 && n !== kon3));

    // --- ZMIANA II (14:00–22:00): zjazdy i odstawienie materiałów na tory składu M ---
    const matPool: { cargo: CargoType; code: string; dept: string }[] = [
      { cargo: 'KASZTY', code: 'DR', dept: 'G1' },
      { cargo: 'OBUDOWY_BLACHY', code: 'OB', dept: 'G2' },
      { cargo: 'KLEJ', code: 'KL', dept: 'G6' },
      { cargo: 'ROLKI', code: 'RL', dept: 'T1' },
      { cargo: 'GUMY', code: 'GM', dept: 'T2' },
      { cargo: 'STOJAKI', code: 'ST', dept: 'GA' }, // Podsadzka bez żwiru/piachu!
      { cargo: 'KOSTKA_BETON', code: 'KB', dept: 'GA' },
      { cargo: 'RURY_GW', code: 'RR', dept: 'GW' },
      { cargo: 'ZWIR', code: 'ZW', dept: 'SKKT' },
      { cargo: 'PIACH', code: 'PI', dept: 'KPAP' },
    ];
    const slotChoices: { edgeId: string; frac: number }[] = [
      { edgeId: 'e_6_to_10', frac: 0.28 },
      { edgeId: 'e_6_to_10', frac: 0.72 },
      { edgeId: 'e_m_top_1', frac: 0.28 },
      { edgeId: 'e_m_top_1', frac: 0.72 },
      { edgeId: 'e_15_to_buf', frac: 0.35 },
      { edgeId: 'e_15_to_buf', frac: 0.72 },
    ];
    const matCount = 2 + Math.floor(Math.random() * 2); // 2–3 jednostki na składzie M po zmianie II
    const shiftedMats: string[] = [];
    for (let i = 0; i < matCount; i++) {
      const m = matPool.splice(Math.floor(Math.random() * matPool.length), 1)[0];
      const sl = slotChoices.splice(Math.floor(Math.random() * slotChoices.length), 1)[0];
      if (!m || !sl) break;
      this.spawnCar(sl.edgeId, getEdge(sl.edgeId).length * sl.frac, m.cargo, m.code, m.dept);
      shiftedMats.push(`${CARGO_CATALOG[m.cargo].shortLabel} (${m.dept})`);
      this.materialLog.unshift({
        id: `prev_log_${i}_${Date.now()}`,
        timeStr: i === 0 ? '16:20' : i === 1 ? '18:45' : '20:10',
        cargo: m.cargo,
        department: m.dept,
        count: 1,
      });
    }
    const prevDisbursed = 1 + Math.floor(Math.random() * 3);
    this.disbursedCount = prevDisbursed;

    // --- ZMIANA III (22:00–06:00): obsługa Wydawki (W) ---
    const wRoll = Math.random();
    const wEdge = getEdge('e_w_main');
    let wDesc = '';
    if (wRoll < 0.4) {
      this.spawnCar('e_w_main', wEdge.length * 0.52, 'OPONY_MASZYNY', 'OM', 'S');
      wDesc = 'Pod Wydawką W podstawiona platforma — załadowana już oponami z maszyny (do wywozu na Szyb S).';
    } else if (wRoll < 0.75) {
      this.spawnCar('e_w_main', wEdge.length * 0.52, 'CZESCI_MASZYNY', 'CZ', 'S');
      wDesc = 'Pod Wydawką W podstawiona platforma — załadowana już złomem/częściami z rozbiórki (do wywozu na Szyb S).';
    } else {
      this.spawnCar('e_w_main', wEdge.length * 0.52, 'PUSTY', 'WW');
      wDesc = 'Pod Wydawką W podstawiona pusta platforma pod załadunek z kanału.';
    }

    // --- ZMIANA IV (rezerwa / noc): 4 dedykowane wozy Rząpia (R ↔ WR, NIGDY nie wyjeżdżają do góry!) ---
    const rRoll = Math.random();
    const rEdge = getEdge('e_7_to_r');
    const wrEdge = getEdge('e_13_to_wr');
    let rDesc = '';
    this.rzapActive = true;
    this.rzapReturnRequired = true; // stały obieg podziemny R ↔ WR
    this.nextRzapEventSec = 320;
    if (rRoll < 0.45) {
      for (let idx = 0; idx < 4; idx++) {
        this.spawnCar('e_7_to_r', Math.max(24, rEdge.length - 12 - idx * 22), 'WOZ_RZAPIE_PELNY', 'R', 'R');
      }
      this.orders.push({
        id: 'ord_rzap_init_out',
        source: 'WYWROT',
        title: 'Rząpie (R): wyciągnij 4 pełne wozy na wywrot WR i oddaj puste',
        cargo: 'WOZ_RZAPIE_PELNY',
        department: 'R',
        count: 4,
        completed: 0,
        fromZone: 'R',
        toZone: 'M',
        triggerAtSec: 0,
        status: 'ACTIVE',
        reward: 150,
      });
      rDesc = 'Rząpie (R) NIE wyciągnięte — 4 pełne wozy stoją w zatoce R (do wyciągnięcia na WR).';
    } else if (rRoll < 0.75) {
      for (let idx = 0; idx < 4; idx++) {
        this.spawnCar('e_13_to_wr', Math.max(26, wrEdge.length - 20 - idx * 22), 'WOZ_RZAPIE_PELNY', 'R', 'R');
      }
      this.orders.push({
        id: 'ord_rzap_init_tip',
        source: 'WYWROT',
        title: 'Rząpie (WR): wykipruj 4 wozy na wywrocie WR i odwieź do R',
        cargo: 'WOZ_RZAPIE_PELNY',
        department: 'R',
        count: 4,
        completed: 0,
        fromZone: 'R',
        toZone: 'M',
        triggerAtSec: 0,
        status: 'ACTIVE',
        reward: 150,
      });
      rDesc = 'Wozy Rząpia (4 pełne) już wyciągnięte pod wywrot WR — czekają na wykiprowanie i powrót do R.';
    } else {
      for (let idx = 0; idx < 4; idx++) {
        this.spawnCar('e_13_to_wr', Math.max(26, wrEdge.length - 20 - idx * 22), 'WOZ_RZAPIE_PUSTY', 'RP', 'R');
      }
      this.orders.push({
        id: 'ord_rzap_init_back',
        source: 'WYWROT',
        title: 'Rząpie (R): wepchnij 4 puste wozy z WR z powrotem do R',
        cargo: 'WOZ_RZAPIE_PUSTY',
        department: 'R',
        count: 4,
        completed: 0,
        fromZone: 'M',
        toZone: 'R',
        triggerAtSec: 0,
        status: 'ACTIVE',
        reward: 150,
      });
      rDesc = '4 wozy Rząpia już wykiprowane na WR — puste czekają na odwiezienie z powrotem do R.';
    }

    // Drobne realistyczne zapylenie z poprzednich zmian
    for (const sid of DUSTY_SWITCH_IDS) {
      const sw = this.switches[sid];
      if (sw) {
        sw.dust = Math.min(34, sw.dust + Math.floor(Math.random() * 14));
      }
    }

    this.previousShifts = [
      {
        shiftLabel: 'Zmiana II (14:00–22:00)',
        operator: op2,
        konwojent: kon2,
        summary: `Zeszły na skład M: ${shiftedMats.join(', ')}. Wydano oddziałom: ${prevDisbursed} szt.`,
      },
      {
        shiftLabel: 'Zmiana III (22:00–06:00)',
        operator: op3,
        konwojent: kon3,
        summary: wDesc,
      },
      {
        shiftLabel: 'Zmiana IV (rezerwa)',
        operator: op4,
        konwojent: kon4,
        summary: rDesc,
      },
    ];
  }

  private pushRadio(
    sender: RadioMessage['sender'],
    text: string,
    tone: RadioMessage['tone'] = 'normal',
    playBeep = true
  ): void {
    this.radioLog.unshift({
      id: `m_${this.msgSeq++}`,
      timeStr: formatClock(this.elapsedSec),
      sender,
      text,
      tone,
    });
    if (this.radioLog.length > 24) this.radioLog.pop();
    if (playBeep && this.phase === 'PLAYING') {
      mineAudio.playRadioBeep(tone === 'urgent');
    }
  }

  private buildTrackConditions(): Record<string, TrackCondition> {
    const cond: Record<string, TrackCondition> = {};
    for (const e of BAKED_EDGES) {
      cond[e.id] = this.progress.repairedEdges.includes(e.id) ? 'good' : e.defaultCondition;
    }
    return cond;
  }

  private buildSwitches(): Record<string, SwitchState> {
    const out: Record<string, SwitchState> = {};
    for (const s of SWITCH_DEFS) {
      const upgraded = this.progress.upgradedSwitches.includes(s.id);
      out[s.id] = {
        id: s.id,
        state: s.initialState,
        resistance: upgraded ? 1 : s.defaultResistance,
        pullsDone: 0,
        locked: false,
        lastYankTime: 0,
        dust: DUSTY_SWITCH_IDS.includes(s.id) ? 12 : 0,
      };
    }
    return out;
  }

  private spawnCar(
    edgeId: string,
    dist: number,
    cargo: CargoType,
    codePrefix = 'W',
    department?: string
  ): RailCar {
    const e = getEdge(edgeId);
    const d = Math.max(8, Math.min(e.length - 8, dist));
    const s = sampleEdge(edgeId, d);
    const car: RailCar = {
      id: `car_${this.carSeq}`,
      code: department
        ? `${department}-${String(this.carSeq).padStart(2, '0')}`
        : `${codePrefix}-${String(this.carSeq).padStart(2, '0')}`,
      cargo,
      edgeId,
      dist: d,
      dir: 1,
      coupledToLoco: false,
      slotIndex: 0,
      damagedLoad: false,
      rollSpeed: 0,
      worldX: s.x,
      worldY: s.y,
      angle: s.angle,
      department,
    };
    this.carSeq++;
    this.cars.push(car);
    return car;
  }

  public setupWorldForShift(): void {
    this.elapsedSec = 0;
    this.durationSec = this.selectedDurationMin * 60;
    this.carSeq = 1;
    this.cars = [];
    this.spills = [];
    this.particles = [];
    this.radioLog = [];
    this.stats = this.emptyStats();
    this.pendingZoneTimers = {};
    this.spillCooldown = 0;
    this.refueling = false;
    this.shakeAmount = 0;
    this.gateOpen = false;
    this.gateReady = false;
    this.gateAnim = 0;
    this.kpGateOpen = { kp_gate_1: false, kp_gate_2: false };
    this.kpGateAnim = { kp_gate_1: 0, kp_gate_2: 0 };
    this.crossingOpen = false;
    this.crossingAnim = 0;
    this.winchActive = false;
    this.winchTargetCarId = null;
    this.winchPulledCount = 0;
    this.shaftHoistCooldown = 0;
    this.shaftPhase = 'IDLE';
    this.shaftPhaseTimer = 0;
    this.shaftPhaseDuration = 1;
    this.shaftCageAnim = 0;
    this.shaftCageClosedAnim = 0;
    this.shaftPusherInAnim = 0;
    this.shaftPusherOutAnim = 0;
    this.shaftCageCargo = null;
    this.shaftQueue = [];
    this.shaftPushOutCarId = null;
    this.shaftWrongSideCooldown = 0;
    this.nextKpEventSec = 85;
    this.nextWywrotEventSec = 6;
    this.nextSzybSpawnCheck = 10;
    this.nextRzapEventSec = 36;
    this.rzapActive = false;
    this.rzapReturnRequired = true;
    this.wrTipTimer = 0;
    this.materialLog = [];
    this.disbursedCount = 0;
    this.chainMode = false;
    this.chainCarId = null;
    this.chainFineRisk = 0;
    this.chainFineCooldown = 0;
    this.derailCheckCooldown = 0;
    this.kCrane = {
      active: false,
      phase: 'IDLE',
      vehicleType: 'loader',
      department: 'G1',
      label: 'Ładowarka ŁK-1 (G1)',
      cargoWanted: 'OBUDOWY_BLACHY',
      vehicleX: 288,
      trolleyY: 188,
      progress: 0,
      nextArrivalSec: 18,
      notified: false,
    };
    this.fRampLand = {
      active: false,
      phase: 'IDLE',
      x: -40,
      y: 620,
      progress: 0,
      nextArrivalSec: 14,
    };
    this.kpStation = {
      active: false,
      phase: 'IDLE',
      pathT: 0,
      truckX: 1110,
      truckY: 638,
      truckAngle: Math.PI / 2,
      label: 'Oczekiwanie na paliwiak',
      progress: 0,
      activeSide: 1,
      tankerUsesOnSide: 0,
      nextArrivalSec: 8,
    };

    this.trackConditions = this.buildTrackConditions();
    this.switches = this.buildSwitches();

    // Lokomotywa LDS startuje przy Zajezdni (Z)
    const startEdge = getEdge('e_z_lead');
    const startDist = startEdge.length * 0.65;
    const s0 = sampleEdge('e_z_lead', startDist);
    const maxFuel = 100 + (this.progress.locoTankLevel - 1) * 35;

    this.loco = {
      edgeId: 'e_z_lead',
      dist: startDist,
      dir: -1, // przodem w lewo, wyjazd z Z w stronę KP/S
      notch: 0,
      speed: 0,
      fuel: maxFuel,
      maxFuel,
      headlightOn: true,
      worldX: s0.x,
      worldY: s0.y,
      angle: s0.angle + Math.PI,
      history: [{ edgeId: 'e_z_lead', dist: startDist, x: s0.x, y: s0.y, angle: s0.angle + Math.PI }],
      faultTimer: 0,
      faultMessage: null,
    };
    this.bumpCooldown = 0;
    this.spine = [{ edgeId: 'e_z_lead', dir: -1, length: startEdge.length }];
    this.spineLeadS = startEdge.length - startDist;

    // Konwojent i operator zaczynają razem na placyku przed Zajezdnią (Z)
    const kSpeed = 48 + (this.progress.konwojentLevel - 1) * 14;
    const kStart = findNearestWalkable(s0.x - 12, s0.y + 18);
    this.konwojent = {
      x: kStart.x,
      y: kStart.y,
      angle: -Math.PI / 2,
      walkPhase: 0,
      task: { type: 'IDLE' },
      baseSpeed: kSpeed,
      statusText: 'Gotowy przy LDS',
      workTimer: 0,
      path: [],
    };
    this.konwojentPathGoal = null;

    const opStart = findNearestWalkable(s0.x + 12, s0.y + 18);
    this.operator = {
      x: opStart.x,
      y: opStart.y,
      angle: -Math.PI / 2,
      walkPhase: 0,
      baseSpeed: 54,
      inLoco: false,
      cabSide: 'front',
      statusText: 'Poza lokomotywą (kliknij LDS)',
      path: [],
      targetAction: 'NONE',
      switchingCabTimer: 0,
    };

    // Stan początkowy na torowisku (dla odprawy u szybowego!)
    // 1. Komora Paliw (KP) — układ od odbojnicy (dist=130 w dół): 1× olej silnikowy, 1× olej HV, 3× paliwo (Tor 1 i Tor 2!)
    this.spawnCar('e_kp_1_bay', 130, 'OLEJ_SILNIKOWY', 'OS').alreadyStored = true;
    this.spawnCar('e_kp_1_bay', 108, 'OLEJ_HV', 'HV').alreadyStored = true;
    this.spawnCar('e_kp_1_bay', 86, 'PALIWO_PELNE', 'CF').alreadyStored = true;
    this.spawnCar('e_kp_1_bay', 64, 'PALIWO_PELNE', 'CF').alreadyStored = true;
    this.spawnCar('e_kp_1_bay', 42, 'PALIWO_PELNE', 'CF').alreadyStored = true;

    this.spawnCar('e_kp_2_bay', 130, 'OLEJ_SILNIKOWY', 'OS').alreadyStored = true;
    this.spawnCar('e_kp_2_bay', 108, 'OLEJ_HV', 'HV').alreadyStored = true;
    this.spawnCar('e_kp_2_bay', 86, 'PALIWO_PELNE', 'CF').alreadyStored = true;
    this.spawnCar('e_kp_2_bay', 64, 'PALIWO_PELNE', 'CF').alreadyStored = true;
    this.spawnCar('e_kp_2_bay', 42, 'PALIWO_PUSTE', 'CP');

    // 2. Nowe materiały zjeżdżają WYŁĄCZNIE od dołu szybu S (tor wyjazdowy e_s_shaft_out)
    this.spawnCar('e_s_shaft_out', 92, 'PALIWO_PELNE', 'CF');
    this.spawnCar('e_s_shaft_out', 118, 'OBUDOWY_BLACHY', 'OB', 'G1');
    // 3. Pusty wóz na bocznicy F do wywiezienia
    this.spawnCar('e_f_mid', getEdge('e_f_mid').length * 0.45, 'PUSTY', 'WF');
    // 4. Puste jednostki oczekują po lewej/górnej stronie przed bramą do szybu S
    this.spawnCar('e_s_left_1', getEdge('e_s_left_1').length * 0.80, 'PUSTY', 'WP');
    this.spawnCar('e_s_left_1', getEdge('e_s_left_1').length * 0.52, 'PUSTY', 'WP');
    // 5. Symulacja losowych zmian II, III i IV (inni operatorzy i konwojenci) — zostawiają realny stan na torach!
    this.simulatePreviousShifts();

    // Maszyna na kanale Wydawki W na start nieobecna (pierwsza wjedzie po kilku sekundach)
    this.wywrotMachine = {
      active: false,
      label: 'Cisza na kanale Wydawki',
      machineKind: 'loader',
      cargoNeeded: 'ROZLADUNEK',
      stage: 'IDLE',
      progress: 0,
      tiresTotal: 1,
      tiresRemaining: 0,
      partsTotal: 1,
      partsRemaining: 0,
      waitingSec: 0,
      maxWaitSec: 210,
    };

    // Harmonogram zleceń zmiany (ustalenia z szybowym + losowe KP + wywrot)
    this.orders = [
      {
        id: 'ord_kp_pull_1',
        source: 'KP',
        title: 'Wyciągnij pustą cysternę z KP → Szyb S',
        cargo: 'PALIWO_PUSTE',
        count: 1,
        completed: 0,
        fromZone: 'KP',
        toZone: 'S',
        triggerAtSec: 0,
        status: 'ACTIVE',
        reward: 110,
        isPullOut: true,
      },
      {
        id: 'ord_kp_push_1',
        source: 'KP',
        title: 'Wsadź pełną cysternę paliwa z S → KP',
        cargo: 'PALIWO_PELNE',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'KP',
        triggerAtSec: 0,
        status: 'ACTIVE',
        reward: 120,
      },
      {
        id: 'ord_m_obudowy',
        source: 'SZYB',
        title: 'G1: Obudowy z blachami (platforma) z S → M',
        cargo: 'OBUDOWY_BLACHY',
        department: 'G1',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'M',
        triggerAtSec: 0,
        status: 'ACTIVE',
        reward: 105,
      },
      {
        id: 'ord_f_kont',
        source: 'SZYB',
        title: 'C8: Kontener na rampę rozładunkową (F)',
        cargo: 'KONTENER_F',
        department: 'C8',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'F',
        triggerAtSec: 40,
        status: 'SCHEDULED',
        reward: 125,
      },
      {
        id: 'ord_t1_rolki',
        source: 'SZYB',
        title: 'T1: Rolki na drzewiarce z S → M (skład 6–14)',
        cargo: 'ROLKI',
        department: 'T1',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'M',
        triggerAtSec: 75,
        status: 'SCHEDULED',
        reward: 115,
      },
      {
        id: 'ord_mw',
        source: 'SZYB',
        title: 'KMW: Kontener MW → wepchnij do komory KMW',
        cargo: 'MW',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'KMW',
        triggerAtSec: 110,
        status: 'SCHEDULED',
        reward: 170,
      },
      {
        id: 'ord_ga_stojaki',
        source: 'SZYB',
        title: 'GA: Stojaki (długie drewno na drzewiarce) → M',
        cargo: 'STOJAKI',
        department: 'GA',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'M',
        triggerAtSec: 155,
        status: 'SCHEDULED',
        reward: 130,
      },
      {
        id: 'ord_gw_rury',
        source: 'SZYB',
        title: 'GW: Rury wiertnicze na drzewiarce → M',
        cargo: 'RURY_GW',
        department: 'GW',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'M',
        triggerAtSec: 205,
        status: 'SCHEDULED',
        reward: 135,
      },
      {
        id: 'ord_p_pbk',
        source: 'SZYB',
        title: 'Zjazd z S: ładunek PBK → P',
        cargo: 'LADUNEK_P',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'P',
        triggerAtSec: 175,
        status: 'SCHEDULED',
        reward: 135,
      },
      {
        id: 'ord_m_klej',
        source: 'SZYB',
        title: 'Zjazd z S: kleje górnicze → M',
        cargo: 'KLEJ',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'M',
        triggerAtSec: 235,
        status: 'SCHEDULED',
        reward: 120,
      },
      {
        id: 'ord_m_posadzka',
        source: 'SZYB',
        title: 'Zjazd z S: materiał na posadzkę → M',
        cargo: 'POSADZKA',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'M',
        triggerAtSec: 300,
        status: 'SCHEDULED',
        reward: 120,
      },
    ];

    this.stats.ordersTotal = this.orders.length;

    this.pushRadio(
      'Szybowy',
      'Odprawa gotowa. Na szybie S czeka pełna cysterna, w KP pusta do wyciągnięcia.',
      'normal',
      false
    );
    this.pushRadio(
      'System',
      'Uważaj na wyrwy na przejeździe pod M i łuku P→W oraz ciężkie rozjazdy.',
      'normal',
      false
    );
    this.emitHud();
  }

  public setDurationMin(min: number): void {
    this.selectedDurationMin = min;
    this.durationSec = min * 60;
    this.emitHud();
  }

  public openBriefing(): void {
    mineAudio.unlock();
    this.setupWorldForShift();
    this.phase = 'SHIFT_BRIEFING';
    this.emitHud();
  }

  public getShiftClockMinutes(): number {
    const frac = Math.max(0, Math.min(1, this.elapsedSec / Math.max(1, this.durationSec)));
    return 6 * 60 + Math.floor(frac * 8 * 60); // I zmiana: 06:00 -> 14:00
  }

  public getShiftClockStr(): string {
    const totalMin = this.getShiftClockMinutes();
    const hh = Math.floor(totalMin / 60);
    const mm = totalMin % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  public isPeopleTransportActive(): boolean {
    return this.getShiftClockMinutes() < 8 * 60;
  }

  public startShift(): void {
    mineAudio.unlock();
    if (this.phase === 'TITLE_MENU') {
      this.setupWorldForShift();
    }
    if (!this.logbookEnabled) {
      this.phase = 'PLAYING';
      mineAudio.playShaftBell();
      this.emitHud();
      return;
    }
    // Najpierw o 06:00 operator wypełnia Książkę Pracy Maszyny (OC + podpis)
    this.phase = 'LOGBOOK_START';
    this.emitHud();
  }

  public toggleLogbookEnabled(): void {
    this.logbookEnabled = !this.logbookEnabled;
    try {
      localStorage.setItem(LOGBOOK_ENABLED_KEY, this.logbookEnabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (!this.logbookEnabled && (this.phase === 'LOGBOOK_START' || this.phase === 'LOGBOOK_END')) {
      this.skipLogbook();
      return;
    }
    this.emitHud();
  }

  public rerollNewShift(): void {
    mineAudio.unlock();
    this.setupWorldForShift();
    this.phase = this.logbookEnabled ? 'LOGBOOK_START' : 'PLAYING';
    this.emitHud();
  }

  public advanceTwoDays(): void {
    mineAudio.unlock();
    this.progress.shiftNumber += 6; // 2 dni × 3 zmiany
    saveProgress(this.progress);
    this.setupWorldForShift();
    this.phase = this.logbookEnabled ? 'LOGBOOK_START' : 'PLAYING';
    mineAudio.playShaftBell();
    this.pushRadio(
      'System',
      `Przeskoczono +2 dni (teraz zmiana nr ${this.progress.shiftNumber}). Przejęto nowy losowy stan torów od zmian II, III i IV!`,
      'ok'
    );
    this.emitHud();
  }

  public skipLogbook(disablePermanently = false): void {
    mineAudio.unlock();
    if (disablePermanently) {
      this.logbookEnabled = false;
      try {
        localStorage.setItem(LOGBOOK_ENABLED_KEY, '0');
      } catch {
        // ignore storage errors
      }
    }
    if (this.phase === 'LOGBOOK_START') {
      this.phase = 'PLAYING';
      mineAudio.playShaftBell();
      this.emitHud();
    } else if (this.phase === 'LOGBOOK_END') {
      mineAudio.playShaftBell();
      this.finalizeShiftSummary();
    }
  }

  public submitStartLogbook(signature: string): void {
    mineAudio.unlock();
    this.progress.operatorSignature = signature;
    saveProgress(this.progress);
    this.phase = 'PLAYING';
    mineAudio.playShaftBell();
    this.pushRadio(
      'Operator',
      `06:00 — Książka pracy LDS podpisana (${signature}), OC wykonane. Zaczynamy I zmianę na Zajezdni!`,
      'ok'
    );
    this.pushRadio(
      'Szybowy',
      'Do 08:00 na szybie S trwają jazdy ludzi — brama S zamknięta. Materiały i puste ruszają punktualnie o 08:00.',
      'normal'
    );
    this.pushRadio(
      'System',
      'Telefon z KMW: na zmianie będziemy zamawiać kontenery MW — po wepchnięciu pod KMW odbierzemy je od razu w komorze.',
      'normal'
    );
    this.emitHud();
  }

  public submitEndLogbook(signature: string): void {
    this.progress.operatorSignature = signature;
    saveProgress(this.progress);
    this.pushRadio(
      'Operator',
      `Książka pracy LDS zamknięta (${signature}) — maszyna oddana sprawna.`,
      'ok'
    );
    this.finalizeShiftSummary();
  }

  public togglePause(): void {
    if (this.phase === 'PLAYING') {
      this.phase = 'PAUSED';
      mineAudio.updateEngine(0, false);
    } else if (this.phase === 'PAUSED') {
      this.phase = 'PLAYING';
    }
    this.emitHud();
  }

  public endShiftEarly(): void {
    this.finishShift();
  }

  public setNotch(n: -3 | -2 | -1 | 0 | 1 | 2 | 3): void {
    mineAudio.unlock();
    if (this.loco.derailed) {
      this.loco.notch = 0;
      this.loco.faultTimer = 2.0;
      this.loco.faultMessage = 'Lokomotywa WYKOLEJONA — kliknij „Nastaw LDS”, aby konwojent postawił ją na tory!';
      this.emitHud();
      return;
    }
    if (n !== 0 && !this.operator.inLoco) {
      this.loco.notch = 0;
      this.loco.faultTimer = 2.0;
      this.loco.faultMessage = 'Operator jest poza lokomotywą — kliknij LDS, aby wsiadł.';
      this.pushRadio('Operator', 'Muszę wsiąść do lokomotywy, żeby ruszyć! Kliknij LDS.', 'normal', false);
      this.emitHud();
      return;
    }
    this.loco.notch = n;
    this.emitHud();
  }

  public commandWalkOperator(wx: number, wy: number): void {
    mineAudio.unlock();
    if (this.operator.inLoco) return;
    if (!isWalkable(wx, wy)) {
      this.operator.statusText = 'Nie można przejść przez ocios';
      this.emitHud();
      return;
    }
    const path = findCorridorPath(this.operator.x, this.operator.y, wx, wy);
    if (path.length === 0) {
      this.operator.statusText = 'Brak przejścia chodnikiem';
      this.emitHud();
      return;
    }
    this.operator.path = path;
    this.operator.targetAction = 'WALK';
    this.operator.statusText = 'Idzie chodnikiem przy torze';
    this.emitHud();
  }

  public commandBoardOperator(cabSide: 'front' | 'rear'): void {
    mineAudio.unlock();
    if (this.operator.inLoco) {
      if (this.operator.cabSide !== cabSide) {
        this.commandSwitchOperatorCab();
      } else {
        this.commandExitOperator();
      }
      return;
    }
    const target = this.getLocoCabWorldPos(cabSide);
    const boardSpot = findNearestWalkable(target.x, target.y, 40);
    if (Math.hypot(this.operator.x - boardSpot.x, this.operator.y - boardSpot.y) <= 22) {
      this.completeOperatorBoard(cabSide);
      return;
    }
    const path = findCorridorPath(this.operator.x, this.operator.y, boardSpot.x, boardSpot.y);
    this.operator.path = path;
    this.operator.targetAction = cabSide === 'front' ? 'BOARD_FRONT' : 'BOARD_REAR';
    this.operator.statusText = `Idzie wsiąść do LDS (${cabSide === 'front' ? 'przód' : 'tył'})`;
    this.emitHud();
  }

  public commandSwitchOperatorCab(): void {
    mineAudio.unlock();
    if (!this.operator.inLoco) {
      this.commandBoardOperator(this.operator.cabSide);
      return;
    }
    this.operator.cabSide = this.operator.cabSide === 'front' ? 'rear' : 'front';
    this.operator.switchingCabTimer = 0.5;
    this.operator.statusText =
      this.operator.cabSide === 'front'
        ? 'Kabina: przód (szybciej w przód)'
        : 'Kabina: tył (szybciej w tył)';
    mineAudio.playCouple();
    const pos = this.getLocoCabWorldPos(this.operator.cabSide);
    this.spawnSparks(pos.x, pos.y, 4, '#38bdf8');
    this.emitHud();
  }

  public commandExitOperator(): void {
    mineAudio.unlock();
    if (!this.operator.inLoco) {
      this.commandBoardOperator(this.operator.cabSide);
      return;
    }
    const spot = this.findWalkableSideOfLoco(this.operator.cabSide);
    this.loco.notch = 0;
    this.operator.inLoco = false;
    this.operator.x = spot.x;
    this.operator.y = spot.y;
    this.operator.angle = this.loco.angle + Math.PI * 0.5;
    this.operator.path = [];
    this.operator.targetAction = 'NONE';
    this.operator.statusText = 'Wysiadł z lokomotywy';
    mineAudio.playCouple();
    this.emitHud();
  }

  public commandToggleOperatorBoard(): void {
    if (this.operator.inLoco) this.commandExitOperator();
    else this.commandBoardOperator(this.operator.cabSide);
  }

  private completeOperatorBoard(cabSide: 'front' | 'rear'): void {
    this.operator.inLoco = true;
    this.operator.cabSide = cabSide;
    this.operator.path = [];
    this.operator.targetAction = 'NONE';
    this.operator.switchingCabTimer = 0.4;
    this.operator.statusText =
      cabSide === 'front'
        ? 'Kabina: przód (szybciej w przód)'
        : 'Kabina: tył (szybciej w tył)';
    mineAudio.playCouple();
    const pos = this.getLocoCabWorldPos(cabSide);
    this.spawnSparks(pos.x, pos.y, 5, '#38bdf8');
    this.pushRadio(
      'Operator',
      `Wsiadłem do kabiny (${cabSide === 'front' ? 'przód' : 'tył'}). Można ruszać!`,
      'ok',
      false
    );
    this.emitHud();
  }

  public getLocoCabWorldPos(cabSide: 'front' | 'rear'): { x: number; y: number } {
    const off = cabSide === 'front' ? 6 : -7;
    return {
      x: this.loco.worldX + Math.cos(this.loco.angle) * off,
      y: this.loco.worldY + Math.sin(this.loco.angle) * off,
    };
  }

  private findWalkableSideOfLoco(preferSide?: 'front' | 'rear'): { x: number; y: number } {
    const base = preferSide ? this.getLocoCabWorldPos(preferSide) : { x: this.loco.worldX, y: this.loco.worldY };
    const perp = this.loco.angle + Math.PI * 0.5;
    for (const side of [1, -1]) {
      const cx = base.x + Math.cos(perp) * 14 * side;
      const cy = base.y + Math.sin(perp) * 14 * side;
      if (isWalkable(cx, cy)) return { x: cx, y: cy };
    }
    return findNearestWalkable(base.x, base.y, 48);
  }

  public stepNotch(delta: number): void {
    const next = Math.max(-3, Math.min(3, this.loco.notch + delta)) as -3 | -2 | -1 | 0 | 1 | 2 | 3;
    this.setNotch(next);
  }

  public commandRerailLoco(): void {
    mineAudio.unlock();
    if (!this.loco.derailed) return;
    this.konwojent.task = { type: 'RERAIL_LOCO', progress: 0 };
    this.konwojent.statusText = 'Idzie nastawić wykolejoną LDS';
    this.pushRadio('Konwojent', 'Biegnę z lewarkiem nastawić lokomotywę LDS na szyny!', 'normal');
    this.emitHud();
  }

  public emergencyBrake(): void {
    this.loco.notch = 0;
    this.loco.speed *= 0.25;
    this.emitHud();
  }

  public honkHorn(): void {
    mineAudio.unlock();
    mineAudio.playHorn();
    this.konwojent.workTimer = 0.3;
    // Krótki sygnał przywołuje bezczynnego konwojenta do LDS
    if (this.konwojent.task.type === 'IDLE') {
      this.konwojent.statusText = 'Wraca do LDS';
    }
  }

  public toggleHeadlight(): void {
    this.loco.headlightOn = !this.loco.headlightOn;
    this.emitHud();
  }

  public toggleMute(): void {
    mineAudio.unlock();
    mineAudio.toggleMute();
    this.emitHud();
  }

  // ============ INTERAKCJE KONWOJENTA ============

  public commandSwitch(switchId: string): void {
    mineAudio.unlock();
    const sw = this.switches[switchId];
    if (!sw) return;
    if (sw.locked) {
      this.pushRadio('Konwojent', `Rozjazd ${getSwitchDef(switchId).label} zajęty kołami!`, 'urgent');
      mineAudio.playFault();
      this.emitHud();
      return;
    }

    const node = getNode(getSwitchDef(switchId).nodeId);
    const dist = Math.hypot(this.konwojent.x - node.x, this.konwojent.y - node.y);

    // Jeśli konwojent już stoi przy zwrotnicy, natychmiast szarpie dźwignię (klikanie oporu!)
    if (dist <= SWITCH_REACH) {
      this.pullSwitchLever(switchId);
      return;
    }

    this.konwojent.task = { type: 'SWITCH', switchId };
    this.konwojent.statusText = `Idzie do ${getSwitchDef(switchId).label}`;
    this.emitHud();
  }

  private pullSwitchLever(switchId: string): void {
    const sw = this.switches[switchId];
    if (!sw || sw.locked) return;
    const def = getSwitchDef(switchId);
    sw.lastYankTime = this.time;
    this.konwojent.workTimer = 0.35;

    const node = getNode(def.nodeId);
    const dustPenalty = Math.floor(sw.dust / 35);
    const effectiveResistance = sw.resistance + dustPenalty;
    const isStiff = effectiveResistance > 1;
    sw.pullsDone += 1;

    if (sw.pullsDone < effectiveResistance) {
      mineAudio.playSwitchClick(true, false);
      this.spawnSparks(node.x, node.y, 4, dustPenalty > 0 ? '#a8a29e' : '#f59e0b');
      this.shakeAmount = Math.max(this.shakeAmount, 1.5);
      this.konwojent.statusText =
        dustPenalty > 0
          ? `Zapylony ${def.label} (${sw.pullsDone}/${effectiveResistance}) — przedmuchaj powietrzem!`
          : `Szarpie ${def.label} (${sw.pullsDone}/${effectiveResistance}) — klikaj dalej!`;
      this.konwojent.task = { type: 'IDLE' };
    } else {
      sw.state = sw.state === 0 ? 1 : 0;
      sw.pullsDone = 0;
      mineAudio.playSwitchClick(isStiff, true);
      this.spawnSparks(node.x, node.y, 6, '#10b981');
      this.konwojent.statusText = `Przełożony ${def.label}`;
      this.konwojent.task = { type: 'IDLE' };
    }
    this.emitHud();
  }

  public commandBlowAir(airPointId: string): void {
    mineAudio.unlock();
    const ap = AIR_POINTS.find((a) => a.id === airPointId);
    if (!ap) return;
    this.konwojent.task = {
      type: 'BLOW_AIR',
      airPointId: ap.id,
      x: ap.x,
      y: ap.y,
      progress: 0,
    };
    this.konwojent.statusText = `Idzie po powietrze (${ap.label})`;
    this.emitHud();
  }

  public requestShaftMaterials(cargo: CargoType, department: string, count: number): void {
    mineAudio.unlock();
    const qty = Math.max(1, Math.min(4, Math.round(count)));
    const def = CARGO_CATALOG[cargo];
    const toZone: ZoneId =
      cargo === 'MW'
        ? 'KMW'
        : cargo === 'KONTENER_F'
        ? 'F'
        : cargo === 'PALIWO_PELNE' || cargo === 'OLEJ_SILNIKOWY' || cargo === 'OLEJ_HV'
        ? 'KP'
        : cargo === 'PUSTY' || cargo === 'OPONY_C'
        ? 'W'
        : 'M';

    const ordId = `ord_phone_${Math.floor(this.elapsedSec)}_${Math.floor(Math.random() * 999)}`;
    if (cargo !== 'PUSTY') {
      this.orders.push({
        id: ordId,
        source: toZone === 'KP' ? 'KP' : 'SZYB',
        title: `Tel. ${department}: ${qty}× ${def.shortLabel} → ${toZone}`,
        cargo,
        department,
        count: qty,
        completed: 0,
        fromZone: 'S',
        toZone,
        triggerAtSec: this.elapsedSec,
        status: 'ACTIVE',
        reward: 95 + qty * 25,
      });
      this.stats.ordersTotal = this.orders.length;
    }

    for (let i = 0; i < qty; i++) {
      this.shaftQueue.push({
        cargo,
        code: department.slice(0, 2).toUpperCase(),
        orderId: cargo !== 'PUSTY' ? ordId : undefined,
        department: department === 'KP' || department === 'KMW' || department === 'W' ? undefined : department,
      });
    }

    mineAudio.playShaftBell();
    this.pushRadio(
      'Szybowy',
      `Przyjęto telefonicznie: ${qty}× ${def.shortLabel} dla ${department}. ${
        this.gateReady ? 'Opuszczam klatką na stronę NOWE!' : 'Zjadą punktualnie po 08:00.'
      }`,
      'ok'
    );
    this.emitHud();
  }

  public addManualMaterialLog(cargo: CargoType, department: string, count: number): void {
    this.materialLog.unshift({
      id: `mlog_${Date.now()}_${Math.random()}`,
      timeStr: this.getShiftClockStr(),
      cargo,
      department,
      count: Math.max(1, Math.round(count)),
      manual: true,
    });
    this.emitHud();
  }

  public incrementDisbursed(delta = 1): void {
    this.disbursedCount = Math.max(0, this.disbursedCount + delta);
    this.emitHud();
  }

  public commandCarAction(carId: string): void {
    mineAudio.unlock();
    const car = this.cars.find((c) => c.id === carId);
    if (!car) return;

    // Jeśli aktywny jest tryb nielegalnego łańcucha (wekslowanie między torami!)
    if (this.chainMode) {
      this.toggleChainToCar(carId);
      return;
    }

    if (car.coupledToLoco) {
      this.konwojent.task = { type: 'UNCOUPLE', carId };
      this.konwojent.statusText = `Odczepia ${car.code}`;
      this.emitHud();
      return;
    }

    const attachment = this.findCouplingAttachment(carId);
    if (!attachment) {
      this.pushRadio(
        'Konwojent',
        `Podjedź bliżej do wagonu ${car.code} (na tym samym torze, bez innych wozów pomiędzy).`,
        'normal'
      );
      this.emitHud();
      return;
    }

    this.konwojent.task = { type: 'COUPLE', carId };
    this.konwojent.statusText = `Podpina ${car.code}`;
    this.emitHud();
  }

  public toggleChainMode(): void {
    mineAudio.unlock();
    if (this.chainCarId) {
      this.chainCarId = null;
      this.chainMode = false;
      mineAudio.playCouple();
      this.pushRadio('Konwojent', 'Łańcuch odpięty i schowany na lokomotywę.', 'normal');
      this.emitHud();
      return;
    }
    this.chainMode = !this.chainMode;
    this.pushRadio(
      'Konwojent',
      this.chainMode
        ? 'Tryb ŁAŃCUCHA (nielegalne wekslowanie!) — kliknij wagon w zasięgu (do 88 px), aby przypiąć hak. Uwaga na wykolejenie i mandat BHP!'
        : 'Wyłączono tryb łańcucha.',
      this.chainMode ? 'urgent' : 'normal'
    );
    this.emitHud();
  }

  public toggleChainToCar(carId: string): void {
    const car = this.cars.find((c) => c.id === carId);
    if (!car) return;
    if (this.chainCarId === carId) {
      this.chainCarId = null;
      this.chainMode = false;
      mineAudio.playCouple();
      this.pushRadio('Konwojent', `Odpięto łańcuch z ${car.code}.`, 'normal');
      this.emitHud();
      return;
    }
    if (car.coupledToLoco) {
      this.pushRadio('Konwojent', `${car.code} jest już podpięty normalnym sprzęgiem!`, 'normal');
      this.emitHud();
      return;
    }
    const dist = Math.hypot(car.worldX - this.loco.worldX, car.worldY - this.loco.worldY);
    if (dist > 88) {
      this.pushRadio(
        'Konwojent',
        `Za daleko na łańcuch (${Math.round(dist)} px, maks. 88 px) — podjedź bliżej lokomotywą LDS!`,
        'urgent'
      );
      this.emitHud();
      return;
    }
    this.chainCarId = car.id;
    this.chainMode = false;
    mineAudio.playCouple();
    this.spawnSparks(car.worldX, car.worldY, 6, '#f97316');
    this.pushRadio(
      'Konwojent',
      `Przypięto ŁAŃCUCH do ${car.code}! Przejedź przez rozjazd, przełóż go i ciągnij wagon po równoległym torze (nie przekraczaj zasięgu!).`,
      'urgent'
    );
    this.emitHud();
  }

  public commandUncoupleById(carId: string): void {
    const car = this.cars.find((c) => c.id === carId);
    if (!car || !car.coupledToLoco) return;
    this.commandCarAction(carId);
  }

  public commandToggleGate(): void {
    mineAudio.unlock();
    if (!this.gateReady && this.isPeopleTransportActive()) {
      this.pushRadio(
        'Szybowy',
        `Trwają jazdy ludzi (jest ${this.getShiftClockStr()}). Brama przed szybem S otworzy się punktualnie o 08:00.`,
        'urgent'
      );
      this.emitHud();
      return;
    }
    const gx = (SHAFT_GATE.x1 + SHAFT_GATE.x2) / 2;
    const gy = SHAFT_GATE.y;
    const dist = Math.hypot(this.konwojent.x - gx, this.konwojent.y - gy);
    if (dist <= SWITCH_REACH + 8) {
      this.flipGateNow();
      return;
    }
    this.konwojent.task = { type: 'GATE' };
    this.konwojent.statusText = this.gateOpen
      ? 'Idzie zamknąć bramę S'
      : 'Idzie otworzyć bramę S';
    this.emitHud();
  }

  private flipGateNow(): void {
    this.gateOpen = !this.gateOpen;
    this.konwojent.workTimer = 0.4;
    this.konwojent.task = { type: 'IDLE' };
    mineAudio.playSwitchClick(true, true);
    this.spawnSparks((SHAFT_GATE.x1 + SHAFT_GATE.x2) / 2, SHAFT_GATE.y, 5, this.gateOpen ? '#10b981' : '#f59e0b');
    this.konwojent.statusText = this.gateOpen ? 'Brama S otwarta' : 'Brama S zamknięta';
    this.pushRadio(
      'Konwojent',
      this.gateOpen
        ? 'Brama przed szybem S otwarta — można wpychać puste jednostki.'
        : 'Brama przed szybem S zamknięta.',
      this.gateOpen ? 'ok' : 'normal'
    );
    this.emitHud();
  }

  public commandToggleKpGate(gateId: 'kp_gate_1' | 'kp_gate_2'): void {
    mineAudio.unlock();
    const gate = gateId === 'kp_gate_1' ? KP_GATES.kp1 : KP_GATES.kp2;
    const gx = (gate.x1 + gate.x2) / 2;
    const gy = gate.y;
    const dist = Math.hypot(this.konwojent.x - gx, this.konwojent.y - gy);
    if (dist <= SWITCH_REACH + 8) {
      this.flipKpGateNow(gateId);
      return;
    }
    this.konwojent.task = { type: 'KP_GATE', gateId };
    this.konwojent.statusText = this.kpGateOpen[gateId]
      ? `Idzie zamknąć: ${gate.label}`
      : `Idzie otworzyć: ${gate.label}`;
    this.emitHud();
  }

  private flipKpGateNow(gateId: 'kp_gate_1' | 'kp_gate_2'): void {
    const gate = gateId === 'kp_gate_1' ? KP_GATES.kp1 : KP_GATES.kp2;
    const nextOpen = !this.kpGateOpen[gateId];
    this.kpGateOpen[gateId] = nextOpen;
    this.konwojent.workTimer = 0.4;
    this.konwojent.task = { type: 'IDLE' };
    mineAudio.playSwitchClick(true, true);
    this.spawnSparks((gate.x1 + gate.x2) / 2, gate.y, 5, nextOpen ? '#10b981' : '#f59e0b');
    this.konwojent.statusText = nextOpen ? `${gate.label} otwarta` : `${gate.label} zamknięta`;
    this.pushRadio(
      'Konwojent',
      nextOpen ? `${gate.label} otwarta — wolny wjazd.` : `${gate.label} zamknięta.`,
      nextOpen ? 'ok' : 'normal'
    );
    this.emitHud();
  }

  public commandToggleCrossing(): void {
    mineAudio.unlock();
    const cx = (CROSSING_BARRIERS.x1 + CROSSING_BARRIERS.x2) / 2;
    const dTop = Math.hypot(this.konwojent.x - cx, this.konwojent.y - CROSSING_BARRIERS.topY);
    const dBot = Math.hypot(this.konwojent.x - cx, this.konwojent.y - CROSSING_BARRIERS.bottomY);
    const nearDist = Math.min(dTop, dBot);
    if (nearDist <= SWITCH_REACH + 10) {
      this.flipCrossingNow();
      return;
    }
    this.konwojent.task = { type: 'CROSSING' };
    this.konwojent.statusText = this.crossingOpen
      ? 'Idzie zamknąć szlabany'
      : 'Idzie otworzyć szlabany';
    this.emitHud();
  }

  private flipCrossingNow(): void {
    this.crossingOpen = !this.crossingOpen;
    this.konwojent.workTimer = 0.4;
    this.konwojent.task = { type: 'IDLE' };
    mineAudio.playSwitchClick(true, true);
    const cx = (CROSSING_BARRIERS.x1 + CROSSING_BARRIERS.x2) / 2;
    const color = this.crossingOpen ? '#ef4444' : '#22c55e';
    this.spawnSparks(cx, CROSSING_BARRIERS.topY, 4, color);
    this.spawnSparks(cx, CROSSING_BARRIERS.bottomY, 4, color);
    this.spawnSparks(CROSSING_BARRIERS.signalX, CROSSING_BARRIERS.signalY, 4, color);
    this.konwojent.statusText = this.crossingOpen
      ? 'Szlabany otwarte — czerwone dla aut'
      : 'Szlabany zamknięte — zielone dla aut';
    this.pushRadio(
      'Konwojent',
      this.crossingOpen
        ? 'Szlabany otwarte na przejazd LDS — światło czerwone dla aut.'
        : 'Szlabany zamknięte na torze — światło zielone dla aut.',
      this.crossingOpen ? 'ok' : 'normal'
    );
    this.emitHud();
  }

  public commandRepairEdge(edgeId: string): void {
    mineAudio.unlock();
    const cond = this.trackConditions[edgeId];
    if (!cond || cond === 'good') return;
    const e = getEdge(edgeId);
    const cost = Math.max(60, Math.round(e.repairCost * (cond === 'worn' ? 0.55 : 0.7)));
    if (this.progress.budget < cost) {
      this.pushRadio('System', `Za mało środków na naprawę doraźną (${cost} zł).`, 'urgent');
      this.emitHud();
      return;
    }
    const mid = sampleEdge(edgeId, e.length * 0.5);
    this.konwojent.task = {
      type: 'REPAIR_TRACK',
      edgeId,
      x: mid.x,
      y: mid.y,
      progress: 0,
    };
    this.konwojent.statusText = `Idzie naprawić tor (${cost} zł)`;
    this.emitHud();
  }

  public commandPickupSpill(spillId: string): void {
    mineAudio.unlock();
    const sp = this.spills.find((s) => s.id === spillId);
    if (!sp) return;
    this.konwojent.task = {
      type: 'PICKUP_SPILL',
      spillId,
      x: sp.x,
      y: sp.y,
      progress: 0,
    };
    this.konwojent.statusText = 'Idzie zebrać rozsypany ładunek';
    this.emitHud();
  }

  /** Klawisz E — najbliższa logiczna akcja dla konwojenta */
  public triggerContextAction(): void {
    if (this.phase !== 'PLAYING') return;
    // 1. Rozsypany ładunek w pobliżu
    const nearSpill = this.spills.find(
      (s) => Math.hypot(s.x - this.konwojent.x, s.y - this.konwojent.y) < 60
    );
    if (nearSpill) {
      this.commandPickupSpill(nearSpill.id);
      return;
    }
    // 2. Zablokowany / bliski rozjazd
    let bestSw: { id: string; d: number } | null = null;
    for (const def of SWITCH_DEFS) {
      const n = getNode(def.nodeId);
      const d = Math.hypot(n.x - this.loco.worldX, n.y - this.loco.worldY);
      if (d < 64 && (!bestSw || d < bestSw.d)) bestSw = { id: def.id, d };
    }
    if (bestSw) {
      this.commandSwitch(bestSw.id);
      return;
    }
    // 3. Wagon do podpięcia w zasięgu toru (z przodu lub z tyłu składu)
    const nearCar = this.cars.find(
      (c) => !c.coupledToLoco && this.findCouplingAttachment(c.id) !== null
    );
    if (nearCar) {
      this.commandCarAction(nearCar.id);
    }
  }

  // ============ ULEPSZENIA (WARTSZTAT) ============

  public buyTrackRepair(edgeId: string): boolean {
    const e = getEdge(edgeId);
    if (this.progress.repairedEdges.includes(edgeId)) return false;
    const cost = e.repairCost;
    if (cost <= 0 || this.progress.budget < cost) return false;
    this.progress.budget -= cost;
    this.progress.repairedEdges.push(edgeId);
    this.trackConditions[edgeId] = 'good';
    saveProgress(this.progress);
    mineAudio.playRepair();
    this.emitHud();
    return true;
  }

  public buySwitchUpgrade(switchId: string): boolean {
    const def = getSwitchDef(switchId);
    if (this.progress.upgradedSwitches.includes(switchId)) return false;
    if (this.progress.budget < def.upgradeCost) return false;
    this.progress.budget -= def.upgradeCost;
    this.progress.upgradedSwitches.push(switchId);
    if (this.switches[switchId]) {
      this.switches[switchId].resistance = 1;
      this.switches[switchId].pullsDone = 0;
    }
    saveProgress(this.progress);
    mineAudio.playRepair();
    this.emitHud();
    return true;
  }

  public buyLamp(lampId: string): boolean {
    const def = LAMP_DEFS.find((l) => l.id === lampId && l.upgradeable);
    if (!def || !def.cost) return false;
    if (this.progress.unlockedLamps.includes(lampId)) return false;
    if (this.progress.budget < def.cost) return false;
    this.progress.budget -= def.cost;
    this.progress.unlockedLamps.push(lampId);
    saveProgress(this.progress);
    mineAudio.playSuccess();
    this.emitHud();
    return true;
  }

  public buyKonwojentUpgrade(): boolean {
    const cost = 150 * this.progress.konwojentLevel;
    if (this.progress.konwojentLevel >= 4 || this.progress.budget < cost) return false;
    this.progress.budget -= cost;
    this.progress.konwojentLevel += 1;
    this.konwojent.baseSpeed = 48 + (this.progress.konwojentLevel - 1) * 14;
    saveProgress(this.progress);
    mineAudio.playSuccess();
    this.emitHud();
    return true;
  }

  public buyLocoTankUpgrade(): boolean {
    const cost = 160 * this.progress.locoTankLevel;
    if (this.progress.locoTankLevel >= 4 || this.progress.budget < cost) return false;
    this.progress.budget -= cost;
    this.progress.locoTankLevel += 1;
    saveProgress(this.progress);
    mineAudio.playSuccess();
    this.emitHud();
    return true;
  }

  public buyWinchUpgrade(): boolean {
    const cost = 150 * (this.progress.winchLevel + 1);
    if (this.progress.winchLevel >= 3 || this.progress.budget < cost) return false;
    this.progress.budget -= cost;
    this.progress.winchLevel += 1;
    saveProgress(this.progress);
    mineAudio.playSuccess();
    this.emitHud();
    return true;
  }

  public buyPusherInUpgrade(): boolean {
    const cost = 130 * (this.progress.pusherInLevel + 1);
    if (this.progress.pusherInLevel >= 3 || this.progress.budget < cost) return false;
    this.progress.budget -= cost;
    this.progress.pusherInLevel += 1;
    saveProgress(this.progress);
    mineAudio.playSuccess();
    this.emitHud();
    return true;
  }

  public buyCageUpgrade(): boolean {
    const cost = 190 * (this.progress.cageLevel + 1);
    if (this.progress.cageLevel >= 3 || this.progress.budget < cost) return false;
    this.progress.budget -= cost;
    this.progress.cageLevel += 1;
    saveProgress(this.progress);
    mineAudio.playSuccess();
    this.emitHud();
    return true;
  }

  public buyPusherOutUpgrade(): boolean {
    const cost = 140 * (this.progress.pusherOutLevel + 1);
    if (this.progress.pusherOutLevel >= 3 || this.progress.budget < cost) return false;
    this.progress.budget -= cost;
    this.progress.pusherOutLevel += 1;
    saveProgress(this.progress);
    mineAudio.playSuccess();
    this.emitHud();
    return true;
  }

  public wipeSave(): void {
    this.progress = resetProgress();
    this.setupWorldForShift();
    this.phase = 'TITLE_MENU';
    this.emitHud();
  }

  // ============ GŁÓWNA PĘTLA SYMULACJI ============

  public tick(dtRaw: number): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    this.time += dt;
    this.shakeAmount = Math.max(0, this.shakeAmount - dt * 12);

    this.updateParticles(dt);

    if (this.phase !== 'PLAYING') {
      mineAudio.updateEngine(0, false);
      return;
    }

    this.elapsedSec += dt;
    if (this.loco.faultTimer > 0) {
      this.loco.faultTimer = Math.max(0, this.loco.faultTimer - dt);
      if (this.loco.faultTimer === 0) this.loco.faultMessage = null;
    }
    this.spillCooldown = Math.max(0, this.spillCooldown - dt);
    this.bumpCooldown = Math.max(0, this.bumpCooldown - dt);

    this.updateLocomotive(dt);
    this.updateRollingCars(dt);
    this.updateSwitchLocks();
    this.updateGateAndWinch(dt);
    this.updateChainTowing(dt);
    this.updateKonwojent(dt);
    this.updateOperator(dt);
    if (!MAP_BUILD_MODE) {
      this.updateOrdersAndEvents(dt);
      this.updateZonesAndDeliveries(dt);
    }

    mineAudio.updateEngine(Math.abs(this.loco.notch), this.loco.fuel > 0);

    // Koniec zmiany!
    if (!MAP_BUILD_MODE && this.elapsedSec >= this.durationSec) {
      this.finishShift();
      return;
    }

    this.hudThrottle += dt;
    if (this.hudThrottle >= 0.14) {
      this.hudThrottle = 0;
      this.emitHud();
    }
  }

  private getCoupledCars(): RailCar[] {
    return this.cars
      .filter((c) => c.coupledToLoco)
      .sort((a, b) => a.slotIndex - b.slotIndex);
  }

  private getFrontCoupledCars(): RailCar[] {
    // Ordered closest to loco first: -1, -2, -3...
    return this.cars
      .filter((c) => c.coupledToLoco && c.slotIndex < 0)
      .sort((a, b) => b.slotIndex - a.slotIndex);
  }

  private getRearCoupledCars(): RailCar[] {
    // Ordered closest to loco first: +1, +2, +3...
    return this.cars
      .filter((c) => c.coupledToLoco && c.slotIndex > 0)
      .sort((a, b) => a.slotIndex - b.slotIndex);
  }

  /** Ordered from REAR-most vehicle to FRONT-most vehicle, including loco */
  private getConsistOrdered(): Array<{ kind: 'loco' } | { kind: 'car'; car: RailCar }> {
    const rear = this.getRearCoupledCars().slice().reverse();
    const front = this.getFrontCoupledCars();
    return [
      ...rear.map((car) => ({ kind: 'car' as const, car })),
      { kind: 'loco' as const },
      ...front.map((car) => ({ kind: 'car' as const, car })),
    ];
  }

  /** Distance between adjacent vehicles in consist */
  private gapBetweenVehicles(
    a: { kind: 'loco' } | { kind: 'car'; car: RailCar },
    b: { kind: 'loco' } | { kind: 'car'; car: RailCar }
  ): number {
    return a.kind === 'loco' || b.kind === 'loco' ? LOCO_CAR_SPACING : CAR_SPACING;
  }

  /** Total arc length from rear-most vehicle center to front-most vehicle center */
  private getConsistSpan(): number {
    const chain = this.getConsistOrdered();
    let span = 0;
    for (let i = 0; i < chain.length - 1; i++) {
      span += this.gapBetweenVehicles(chain[i], chain[i + 1]);
    }
    return span;
  }

  private getSpineTotalLength(): number {
    let total = 0;
    for (const seg of this.spine) total += seg.length;
    return total;
  }

  private sampleSpine(s: number): { edgeId: string; dist: number; dir: 1 | -1; x: number; y: number; angle: number } | null {
    if (this.spine.length === 0) return null;
    let acc = 0;
    for (let i = 0; i < this.spine.length; i++) {
      const seg = this.spine[i];
      if (s <= acc + seg.length + 0.0001 || i === this.spine.length - 1) {
        const localS = Math.max(0, Math.min(seg.length, s - acc));
        const dist = seg.dir === 1 ? localS : seg.length - localS;
        const p = sampleEdge(seg.edgeId, dist);
        return {
          edgeId: seg.edgeId,
          dist,
          dir: seg.dir,
          x: p.x,
          y: p.y,
          angle: seg.dir === 1 ? p.angle : p.angle + Math.PI,
        };
      }
      acc += seg.length;
    }
    return null;
  }

  /** Ensures spine spans comfortably from rearS to leadS by following current switch states */
  private extendSpineForward(extraNeeded: number): BlockerKind {
    while (this.spineLeadS + extraNeeded > this.getSpineTotalLength()) {
      const last = this.spine[this.spine.length - 1];
      const edge = getEdge(last.edgeId);
      const exitNode = last.dir === 1 ? edge.to : edge.from;
      const res = resolveTransition(exitNode, last.edgeId, this.switches);
      if (!res.nextEdgeId) {
        return res.fault ? 'switch_fault' : 'buffer';
      }
      const nextEdge = getEdge(res.nextEdgeId);
      const nextDir: 1 | -1 = nextEdge.from === exitNode ? 1 : -1;
      this.spine.push({ edgeId: nextEdge.id, dir: nextDir, length: nextEdge.length });
    }
    return 'none';
  }

  private extendSpineBackward(extraNeeded: number): BlockerKind {
    const span = this.getConsistSpan();
    while (this.spineLeadS - span - extraNeeded < 0) {
      const first = this.spine[0];
      const edge = getEdge(first.edgeId);
      const entryNode = first.dir === 1 ? edge.from : edge.to;
      const res = resolveTransition(entryNode, first.edgeId, this.switches);
      if (!res.nextEdgeId) {
        return res.fault ? 'switch_fault' : 'buffer';
      }
      const nextEdge = getEdge(res.nextEdgeId);
      // Spine runs REAR → FRONT, so moving from nextEdge into spine[0] heads toward entryNode
      const nextDir: 1 | -1 = nextEdge.to === entryNode ? 1 : -1;
      this.spine.unshift({ edgeId: nextEdge.id, dir: nextDir, length: nextEdge.length });
      this.spineLeadS += nextEdge.length;
    }
    return 'none';
  }

  private pruneSpine(): void {
    const span = this.getConsistSpan();
    const rearS = this.spineLeadS - span;
    // Remove segments wholly behind rearS - 4
    while (this.spine.length > 1 && this.spine[0].length < rearS - 4) {
      const removed = this.spine.shift()!;
      this.spineLeadS -= removed.length;
    }
    // Remove segments wholly ahead of leadS + 4
    while (this.spine.length > 1) {
      const total = this.getSpineTotalLength();
      const last = this.spine[this.spine.length - 1];
      if (total - last.length > this.spineLeadS + 4) {
        this.spine.pop();
      } else {
        break;
      }
    }
  }

  private applySpinePositions(): void {
    const chain = this.getConsistOrdered();
    let offsetFromLead = 0;
    for (let i = chain.length - 1; i >= 0; i--) {
      if (i < chain.length - 1) {
        offsetFromLead += this.gapBetweenVehicles(chain[i], chain[i + 1]);
      }
      const sample = this.sampleSpine(this.spineLeadS - offsetFromLead);
      if (!sample) continue;
      const item = chain[i];
      if (item.kind === 'loco') {
        this.loco.edgeId = sample.edgeId;
        this.loco.dist = sample.dist;
        this.loco.dir = sample.dir;
        this.loco.worldX = sample.x;
        this.loco.worldY = sample.y;
        this.loco.angle = sample.angle;
      } else {
        item.car.edgeId = sample.edgeId;
        item.car.dist = sample.dist;
        item.car.dir = sample.dir;
        item.car.worldX = sample.x;
        item.car.worldY = sample.y;
        item.car.angle = sample.angle;
      }
    }
  }

  private renumberCoupledSlots(): void {
    this.getFrontCoupledCars().forEach((c, idx) => {
      c.slotIndex = -(idx + 1);
    });
    this.getRearCoupledCars().forEach((c, idx) => {
      c.slotIndex = idx + 1;
    });
  }

  private areEdgesDirectlyConnected(aId: string, bId: string): boolean {
    if (aId === bId) return true;
    const a = getEdge(aId);
    const b = getEdge(bId);
    return a.from === b.from || a.from === b.to || a.to === b.from || a.to === b.to;
  }

  private angleDiffAbs(a: number, b: number): number {
    let d = Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    if (d > Math.PI / 2) d = Math.PI - d;
    return d;
  }

  private checkClosedGateCrossing(
    edgeId: string,
    d0: number,
    d1: number
  ): { kind: 'gate' | 'crossing'; hitDist: number; gateLabel?: string } | null {
    if (!this.gateOpen && (edgeId === 'e_s_left_1' || edgeId === 'e_s_mijanka_2' || edgeId === 'e_s_2_to_1')) {
      const p0 = sampleEdge(edgeId, d0);
      const p1 = sampleEdge(edgeId, d1);
      const crossed =
        (p0.y < SHAFT_GATE.y && p1.y >= SHAFT_GATE.y) ||
        (p0.y > SHAFT_GATE.y && p1.y <= SHAFT_GATE.y);
      if (crossed) {
        const t = Math.abs(p1.y - p0.y) > 0.0001 ? (SHAFT_GATE.y - p0.y) / (p1.y - p0.y) : 0;
        return { kind: 'gate', hitDist: Math.max(0, d0 + (d1 - d0) * t), gateLabel: 'Brama przed szybem S' };
      }
    }
    for (const kpGate of [KP_GATES.kp1, KP_GATES.kp2]) {
      if (!this.kpGateOpen[kpGate.id] && edgeId === kpGate.edgeId) {
        const p0 = sampleEdge(edgeId, d0);
        const p1 = sampleEdge(edgeId, d1);
        const crossed =
          (p0.y < kpGate.y && p1.y >= kpGate.y) ||
          (p0.y > kpGate.y && p1.y <= kpGate.y);
        if (crossed) {
          const t = Math.abs(p1.y - p0.y) > 0.0001 ? (kpGate.y - p0.y) / (p1.y - p0.y) : 0;
          return { kind: 'gate', hitDist: Math.max(0, d0 + (d1 - d0) * t), gateLabel: kpGate.label };
        }
      }
    }
    // Zamknięte wrota klatki szybowej S (gdy klatka jedzie góra/dół lub trwa cykl wypychaka)
    if (this.shaftCageClosedAnim > 0.25) {
      if (edgeId === 'e_s_shaft_in') {
        const p0 = sampleEdge(edgeId, d0);
        const p1 = sampleEdge(edgeId, d1);
        if (
          (p0.y < SHAFT_CAGE_NORTH_Y && p1.y >= SHAFT_CAGE_NORTH_Y) ||
          (p0.y > SHAFT_CAGE_NORTH_Y && p1.y <= SHAFT_CAGE_NORTH_Y)
        ) {
          const t = Math.abs(p1.y - p0.y) > 0.0001 ? (SHAFT_CAGE_NORTH_Y - p0.y) / (p1.y - p0.y) : 0;
          return { kind: 'gate', hitDist: Math.max(0, d0 + (d1 - d0) * t), gateLabel: 'Wrota klatki szybu S' };
        }
      } else if (edgeId === 'e_s_shaft_out') {
        const p0 = sampleEdge(edgeId, d0);
        const p1 = sampleEdge(edgeId, d1);
        if (
          (p0.y > SHAFT_CAGE_SOUTH_Y && p1.y <= SHAFT_CAGE_SOUTH_Y) ||
          (p0.y < SHAFT_CAGE_SOUTH_Y && p1.y >= SHAFT_CAGE_SOUTH_Y)
        ) {
          const t = Math.abs(p1.y - p0.y) > 0.0001 ? (SHAFT_CAGE_SOUTH_Y - p0.y) / (p1.y - p0.y) : 0;
          return { kind: 'gate', hitDist: Math.max(0, d0 + (d1 - d0) * t), gateLabel: 'Wrota klatki szybu S' };
        }
      }
    }
    if (!this.crossingOpen && edgeId === 'e_cross_l') {
      const p0 = sampleEdge(edgeId, d0);
      const p1 = sampleEdge(edgeId, d1);
      for (const barY of [CROSSING_BARRIERS.topY, CROSSING_BARRIERS.bottomY]) {
        const crossed =
          (p0.y < barY && p1.y >= barY) ||
          (p0.y > barY && p1.y <= barY);
        if (crossed) {
          const t = Math.abs(p1.y - p0.y) > 0.0001 ? (barY - p0.y) / (p1.y - p0.y) : 0;
          return { kind: 'crossing', hitDist: Math.max(0, d0 + (d1 - d0) * t) };
        }
      }
    }
    return null;
  }

  /**
   * Walks along the rail graph from (startEdgeId, startDist) in direction startDir
   * looking for the closest obstacle (car, loco, gate, crossing, buffer, switch fault, or diamond crossing).
   */
  private findFirstBlockerAhead(
    startEdgeId: string,
    startDist: number,
    startDir: 1 | -1,
    maxArc: number,
    ignoreCarIds: Set<string>,
    ignoreLoco: boolean
  ): TrackBlocker | null {
    let edgeId = startEdgeId;
    let dist = startDist;
    let dir: 1 | -1 = startDir;
    let travelled = 0;

    for (let hop = 0; hop < 8 && travelled <= maxArc; hop++) {
      const edge = getEdge(edgeId);
      const segAvail = dir === 1 ? edge.length - dist : dist;
      const take = Math.min(segAvail, maxArc - travelled);
      const endDist = dist + dir * take;

      let best: TrackBlocker | null = null;

      // 1. Gates & crossing barriers along this segment
      const gateHit = this.checkClosedGateCrossing(edgeId, dist, endDist);
      if (gateHit) {
        best = {
          kind: gateHit.kind,
          arcDist: travelled + Math.abs(gateHit.hitDist - dist),
          gateLabel: gateHit.gateLabel,
        };
      }

      // 2. Cars on this exact edge ahead of startDist
      for (const c of this.cars) {
        if (ignoreCarIds.has(c.id) || c.edgeId !== edgeId) continue;
        const delta = (c.dist - dist) * dir;
        if (delta > 0.05 && delta <= take + 0.05) {
          const arc = travelled + delta;
          if (!best || arc < best.arcDist) {
            best = {
              kind: 'car',
              arcDist: arc,
              car: c,
              // Align push direction along the target car's own edge parameterization
              moveDirOnTarget: dir,
              x: c.worldX,
              y: c.worldY,
            };
          }
        }
      }

      // 3. Locomotive on this exact edge ahead of startDist
      if (!ignoreLoco && this.loco.edgeId === edgeId) {
        const delta = (this.loco.dist - dist) * dir;
        if (delta > 0.05 && delta <= take + 0.05) {
          const arc = travelled + delta;
          if (!best || arc < best.arcDist) {
            best = {
              kind: 'loco',
              arcDist: arc,
              moveDirOnTarget: dir,
              x: this.loco.worldX,
              y: this.loco.worldY,
            };
          }
        }
      }

      // 4. Flat diamond crossing check against cars/loco on perpendicular non-connected edges
      const sampleStep = 4;
      for (let dStep = sampleStep; dStep <= take; dStep += sampleStep) {
        const p = sampleEdge(edgeId, dist + dir * dStep);
        const arc = travelled + dStep;
        if (best && arc >= best.arcDist) break;
        for (const c of this.cars) {
          if (ignoreCarIds.has(c.id) || this.areEdgesDirectlyConnected(edgeId, c.edgeId)) continue;
          if (this.angleDiffAbs(p.angle, c.angle) < 0.35) continue;
          if (Math.hypot(p.x - c.worldX, p.y - c.worldY) < DIAMOND_HIT_DIST) {
            best = { kind: 'crossing_car', arcDist: arc, car: c, x: c.worldX, y: c.worldY };
            break;
          }
        }
        if (best && best.arcDist <= arc) break;
        if (!ignoreLoco && !this.areEdgesDirectlyConnected(edgeId, this.loco.edgeId)) {
          if (
            this.angleDiffAbs(p.angle, this.loco.angle) >= 0.35 &&
            Math.hypot(p.x - this.loco.worldX, p.y - this.loco.worldY) < DIAMOND_HIT_DIST
          ) {
            best = { kind: 'crossing_car', arcDist: arc, x: this.loco.worldX, y: this.loco.worldY };
            break;
          }
        }
      }

      if (best) return best;

      travelled += take;
      if (travelled >= maxArc - 0.01) break;

      // Cross node onto next edge
      const nodeId = dir === 1 ? edge.to : edge.from;
      const res = resolveTransition(nodeId, edgeId, this.switches);
      if (!res.nextEdgeId) {
        return { kind: res.fault ? 'switch_fault' : 'buffer', arcDist: travelled };
      }
      const nextEdge = getEdge(res.nextEdgeId);
      const enterFromStart = nextEdge.from === nodeId;
      edgeId = nextEdge.id;
      dist = enterFromStart ? 0 : nextEdge.length;
      dir = enterFromStart ? 1 : -1;
    }

    return null;
  }

  /**
   * Finds which side of the coupled consist (front or rear) an uncoupled car can be coupled onto.
   * Ensures there is no other car between the consist end and the target car.
   */
  private findCouplingAttachment(carId: string): { side: 'front' | 'rear'; gap: number } | null {
    const target = this.cars.find((c) => c.id === carId);
    if (!target || target.coupledToLoco) return null;

    const chain = this.getConsistOrdered();
    const coupledIds = new Set(this.getCoupledCars().map((c) => c.id));
    const frontItem = chain[chain.length - 1];
    const rearItem = chain[0];

    const frontPos = frontItem.kind === 'loco'
      ? { edgeId: this.loco.edgeId, dist: this.loco.dist, dir: this.loco.dir }
      : { edgeId: frontItem.car.edgeId, dist: frontItem.car.dist, dir: frontItem.car.dir };
    const rearPos = rearItem.kind === 'loco'
      ? { edgeId: this.loco.edgeId, dist: this.loco.dist, dir: (this.loco.dir * -1) as 1 | -1 }
      : { edgeId: rearItem.car.edgeId, dist: rearItem.car.dist, dir: (rearItem.car.dir * -1) as 1 | -1 };

    const frontHit = this.findFirstBlockerAhead(
      frontPos.edgeId,
      frontPos.dist,
      frontPos.dir,
      MAX_COUPLE_GRAPH_DIST,
      coupledIds,
      true
    );
    const rearHit = this.findFirstBlockerAhead(
      rearPos.edgeId,
      rearPos.dist,
      rearPos.dir,
      MAX_COUPLE_GRAPH_DIST,
      coupledIds,
      true
    );

    const canFront = frontHit?.kind === 'car' && frontHit.car?.id === carId;
    const canRear = rearHit?.kind === 'car' && rearHit.car?.id === carId;

    if (canFront && canRear) {
      return frontHit!.arcDist <= rearHit!.arcDist
        ? { side: 'front', gap: frontHit!.arcDist }
        : { side: 'rear', gap: rearHit!.arcDist };
    }
    if (canFront) return { side: 'front', gap: frontHit!.arcDist };
    if (canRear) return { side: 'rear', gap: rearHit!.arcDist };

    // Fallback check when camera zoomed out and user is slightly closer straight along an edge
    const dLoco = Math.hypot(target.worldX - this.loco.worldX, target.worldY - this.loco.worldY);
    if (dLoco <= COUPLE_RADIUS) {
      // Only allow if same edge and no blocker
      if (canFront) return { side: 'front', gap: frontHit!.arcDist };
      if (canRear) return { side: 'rear', gap: rearHit!.arcDist };
    }
    return null;
  }

  /**
   * Moves a single uncoupled car along the graph by up to `amount` in direction `moveDir`,
   * recursively pushing other uncoupled cars in front of it. Stops cleanly at buffers, gates,
   * crossings, misaligned switches, or the locomotive/coupled train.
   */
  private tryPushUncoupledCar(
    car: RailCar,
    moveDir: 1 | -1,
    amount: number,
    visited: Set<string>,
    ignoreIds: Set<string>,
    ignoreLoco: boolean
  ): { moved: number; blockedBy: BlockerKind; hitCar?: RailCar; hitX?: number; hitY?: number } {
    if (amount <= 0.001 || visited.has(car.id)) {
      return { moved: 0, blockedBy: 'none' };
    }
    visited.add(car.id);

    const ignoreSet = new Set(ignoreIds);
    ignoreSet.add(car.id);

    const blocker = this.findFirstBlockerAhead(
      car.edgeId,
      car.dist,
      moveDir,
      amount + LOCO_CAR_SPACING,
      ignoreSet,
      ignoreLoco
    );

    const touchDist =
      blocker?.kind === 'loco'
        ? LOCO_CAR_SPACING
        : blocker?.kind === 'car'
        ? CAR_SPACING
        : blocker?.kind === 'crossing_car'
        ? DIAMOND_HIT_DIST
        : 1.5;

    let freeDist = amount;
    if (blocker) {
      freeDist = Math.max(0, Math.min(amount, blocker.arcDist - touchDist));
    }

    // Move car forward by freeDist along graph
    this.advanceSingleCarRaw(car, moveDir, freeDist);

    let remaining = amount - freeDist;
    if (remaining <= 0.001 || !blocker) {
      return { moved: freeDist, blockedBy: 'none' };
    }

    // If blocked by another uncoupled car, push it recursively!
    if (blocker.kind === 'car' && blocker.car && !blocker.car.coupledToLoco) {
      const nextDir: 1 | -1 = blocker.moveDirOnTarget ?? moveDir;
      const sub = this.tryPushUncoupledCar(
        blocker.car,
        nextDir,
        remaining,
        visited,
        ignoreSet,
        false
      );
      if (sub.moved > 0.001) {
        this.advanceSingleCarRaw(car, moveDir, sub.moved);
      }
      return {
        moved: freeDist + sub.moved,
        blockedBy: sub.moved < remaining - 0.01 ? sub.blockedBy : 'none',
        hitCar: sub.hitCar ?? blocker.car,
        hitX: sub.hitX ?? blocker.car.worldX,
        hitY: sub.hitY ?? blocker.car.worldY,
      };
    }

    return {
      moved: freeDist,
      blockedBy: blocker.kind,
      hitCar: blocker.car,
      hitX: blocker.x ?? car.worldX,
      hitY: blocker.y ?? car.worldY,
    };
  }

  private advanceSingleCarRaw(car: RailCar, moveDir: 1 | -1, amount: number): void {
    let rem = amount;
    let dir: 1 | -1 = moveDir;
    for (let guard = 0; guard < 6 && rem > 0.001; guard++) {
      const edge = getEdge(car.edgeId);
      const nextDist = car.dist + dir * rem;
      if (nextDist >= 0 && nextDist <= edge.length) {
        car.dist = nextDist;
        rem = 0;
      } else {
        const atTo = nextDist > edge.length;
        const nodeId = atTo ? edge.to : edge.from;
        const used = atTo ? edge.length - car.dist : car.dist;
        rem = Math.max(0, rem - used);
        const res = resolveTransition(nodeId, edge.id, this.switches);
        if (!res.nextEdgeId) {
          car.dist = atTo ? edge.length - 0.5 : 0.5;
          break;
        }
        const nextEdge = getEdge(res.nextEdgeId);
        const enterFromStart = nextEdge.from === nodeId;
        const nextDir: 1 | -1 = enterFromStart ? 1 : -1;
        if (nextDir !== dir) {
          car.dir = (car.dir * -1) as 1 | -1;
        }
        car.edgeId = nextEdge.id;
        car.dist = enterFromStart ? 0.5 : nextEdge.length - 0.5;
        dir = nextDir;
      }
    }
    const s = sampleEdge(car.edgeId, car.dist);
    car.worldX = s.x;
    car.worldY = s.y;
    car.angle = car.dir === 1 ? s.angle : s.angle + Math.PI;
  }

  private handleSolidImpact(
    blockedBy: BlockerKind,
    impactSpeed: number,
    hitX: number,
    hitY: number,
    gateLabel?: string
  ): void {
    const absSpd = Math.abs(impactSpeed);
    const sign = impactSpeed >= 0 ? 1 : -1;

    if (blockedBy === 'gate') {
      const label = gateLabel || 'Brama przed szybem S';
      this.loco.notch = 0;
      this.loco.speed = 0;
      this.loco.faultTimer = 2.6;
      this.loco.faultMessage = `${label} zamknięta — kliknij bramę, aby ją otworzyć.`;
      if (this.bumpCooldown <= 0) {
        this.bumpCooldown = 0.55;
        mineAudio.playFault();
        this.pushRadio('System', `${label} zamknięta! Wyślij konwojenta do bramy.`, 'urgent');
      }
      return;
    }

    if (blockedBy === 'crossing') {
      this.loco.notch = 0;
      this.loco.speed = 0;
      this.loco.faultTimer = 2.6;
      this.loco.faultMessage =
        'Szlabany na przejeździe zamknięte — kliknij szlaban, aby konwojent otworzył.';
      if (this.bumpCooldown <= 0) {
        this.bumpCooldown = 0.55;
        mineAudio.playFault();
        this.pushRadio(
          'System',
          'Szlabany zamknięte (zielone dla aut)! Wyślij konwojenta, aby je otworzył.',
          'urgent'
        );
      }
      return;
    }

    if (blockedBy === 'switch_fault') {
      this.loco.notch = 0;
      this.loco.speed = 0;
      this.loco.faultTimer = 3.2;
      this.loco.faultMessage = 'Zły rozjazd! Zatrzymano awaryjnie — przełóż zwrotnicę.';
      this.stats.switchFaults += 1;
      this.shakeAmount = Math.max(this.shakeAmount, 4.5);
      this.spawnSparks(hitX, hitY, 10, '#ef4444');
      if (this.bumpCooldown <= 0) {
        this.bumpCooldown = 0.55;
        mineAudio.playFault();
        this.pushRadio('System', 'Zły rozjazd przed kołami! Zatrzymanie awaryjne.', 'urgent');
      }
      return;
    }

    if (blockedBy === 'buffer') {
      if (absSpd > 14 && this.bumpCooldown <= 0) {
        this.bumpCooldown = 0.55;
        this.stats.bufferBumps += 1;
        this.shakeAmount = Math.max(this.shakeAmount, 3);
        this.spawnSparks(hitX, hitY, 8, '#f59e0b');
        mineAudio.playFault();
        this.pushRadio('System', 'Uderzenie w odbój końcowy — zwolnij przy ślepych torach.', 'urgent');
      }
      // Subtle solid rebound off buffer
      this.loco.notch = 0;
      this.loco.speed = absSpd > 10 ? -sign * Math.min(16, absSpd * 0.32) : 0;
      return;
    }

    if (blockedBy === 'car' || blockedBy === 'crossing_car') {
      if (absSpd > 12 && this.bumpCooldown <= 0) {
        this.bumpCooldown = 0.4;
        this.shakeAmount = Math.max(this.shakeAmount, absSpd > 30 ? 3.2 : 1.8);
        this.spawnSparks(hitX, hitY, absSpd > 30 ? 9 : 5, '#fde047');
        mineAudio.playCouple();
      }
      if (absSpd > 14) {
        // Real bounce back off blocked solid rolling stock
        this.loco.notch = 0;
        this.loco.speed = -sign * Math.min(18, Math.max(6, absSpd * 0.34));
      } else {
        this.loco.speed = 0;
      }
    }
  }

  private updateLocomotive(dt: number): void {
    const hasOperator = this.operator.inLoco;
    const facingForwardCab = this.operator.cabSide === 'front';
    // Driving from the cab facing travel direction = 100% speed; opposite cab = slower (60%)
    const targetSpeed =
      this.loco.fuel <= 0 || !hasOperator || this.loco.derailed
        ? 0
        : this.loco.notch === 3
        ? facingForwardCab
          ? 98
          : 58
        : this.loco.notch === 2
        ? facingForwardCab
          ? 64
          : 38
        : this.loco.notch === 1
        ? facingForwardCab
          ? 30
          : 18
        : this.loco.notch === -1
        ? !facingForwardCab
          ? -30
          : -16
        : this.loco.notch === -2
        ? !facingForwardCab
          ? -64
          : -32
        : this.loco.notch === -3
        ? !facingForwardCab
          ? -98
          : -54
        : 0;

    // Ryzyko wykolejenia LDS na maksymalnej prędkości (+3 / -3) na uszkodzonym torze lub zapylonym/ciężkim rozjeździe!
    if (this.derailCheckCooldown > 0) this.derailCheckCooldown -= dt;
    if (!this.loco.derailed && Math.abs(this.loco.notch) === 3 && Math.abs(this.loco.speed) > 74 && this.derailCheckCooldown <= 0) {
      const cond = this.trackConditions[this.loco.edgeId];
      const nearBadSwitch = SWITCH_DEFS.some((sd) => {
        const sw = this.switches[sd.id];
        if (!sw || (sw.dust < 45 && sw.resistance <= 1)) return false;
        const n = getNode(sd.nodeId);
        return Math.hypot(n.x - this.loco.worldX, n.y - this.loco.worldY) <= 20;
      });
      if (cond === 'damaged' || nearBadSwitch) {
        this.derailCheckCooldown = 1.8;
        if (Math.random() < (cond === 'damaged' ? 0.55 : 0.35)) {
          this.loco.derailed = true;
          this.loco.notch = 0;
          this.loco.speed = 0;
          this.shakeAmount = Math.max(this.shakeAmount, 6);
          this.spawnSparks(this.loco.worldX, this.loco.worldY, 16, '#ef4444');
          mineAudio.playFault();
          this.loco.faultTimer = 5.0;
          this.loco.faultMessage = 'WYKOLEJENIE LDS na max prędkości! Wyślij konwojenta (Nastaw LDS).';
          this.pushRadio(
            'Operator',
            'Wykoleiło lokomotywę LDS na maksymalnej prędkości! Trzeba ją nastawić na tory.',
            'urgent'
          );
          this.emitHud();
        }
      }
    }

    const accel = Math.abs(targetSpeed) > Math.abs(this.loco.speed) ? 28 : 42;
    if (this.loco.speed < targetSpeed) {
      this.loco.speed = Math.min(targetSpeed, this.loco.speed + accel * dt);
    } else if (this.loco.speed > targetSpeed) {
      this.loco.speed = Math.max(targetSpeed, this.loco.speed - accel * dt);
    }

    // Zużycie paliwa LDS
    if (this.loco.fuel > 0) {
      const burn = Math.abs(this.loco.notch) === 0 ? 0.08 : Math.abs(this.loco.notch) === 1 ? 0.34 : 0.68;
      this.loco.fuel = Math.max(0, this.loco.fuel - burn * dt);
    }

    // Spaliny z żółtej lokomotywy
    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0 && this.loco.fuel > 0) {
      this.smokeTimer = Math.abs(this.loco.notch) === 0 ? 0.55 : Math.abs(this.loco.notch) === 1 ? 0.24 : 0.13;
      this.particles.push({
        x: this.loco.worldX + Math.cos(this.loco.angle + Math.PI) * 5,
        y: this.loco.worldY + Math.sin(this.loco.angle + Math.PI) * 5,
        vx: (Math.random() - 0.5) * 6,
        vy: -5 - Math.random() * 5,
        life: 0,
        maxLife: 1.2 + Math.random() * 0.6,
        size: Math.abs(this.loco.notch) === 2 ? 4 : 3,
        color: '#64748b',
        kind: 'smoke',
      });
    }

    const totalMove = this.loco.speed * dt;
    if (Math.abs(totalMove) > 0.001) {
      const moveSign: 1 | -1 = totalMove >= 0 ? 1 : -1;
      let remaining = Math.abs(totalMove);
      const maxSubstep = 2.0;

      while (remaining > 0.001) {
        const step = Math.min(maxSubstep, remaining);
        remaining -= step;

        const chain = this.getConsistOrdered();
        const coupledIds = new Set(this.getCoupledCars().map((c) => c.id));
        const leadItem = moveSign === 1 ? chain[chain.length - 1] : chain[0];
        const isLeadLoco = leadItem.kind === 'loco';

        const leadEdgeId = isLeadLoco ? this.loco.edgeId : leadItem.car.edgeId;
        const leadDist = isLeadLoco ? this.loco.dist : leadItem.car.dist;
        const leadBaseDir: 1 | -1 = isLeadLoco ? this.loco.dir : leadItem.car.dir;
        const probeDir: 1 | -1 = moveSign === 1 ? leadBaseDir : ((leadBaseDir * -1) as 1 | -1);

        const blocker = this.findFirstBlockerAhead(
          leadEdgeId,
          leadDist,
          probeDir,
          step + LOCO_CAR_SPACING,
          coupledIds,
          true
        );

        const touchDist =
          blocker?.kind === 'car'
            ? isLeadLoco
              ? LOCO_CAR_SPACING
              : CAR_SPACING
            : blocker?.kind === 'crossing_car'
            ? DIAMOND_HIT_DIST
            : 1.5;

        const freeDist = blocker ? Math.max(0, Math.min(step, blocker.arcDist - touchDist)) : step;
        let allowed = freeDist;
        let stopKind: BlockerKind = 'none';
        let hitX = isLeadLoco ? this.loco.worldX : leadItem.car.worldX;
        let hitY = isLeadLoco ? this.loco.worldY : leadItem.car.worldY;

        if (blocker && freeDist < step - 0.0005) {
          hitX = blocker.x ?? hitX;
          hitY = blocker.y ?? hitY;

          if (blocker.kind === 'car' && blocker.car && !blocker.car.coupledToLoco) {
            const needPush = step - freeDist;
            const pushDir: 1 | -1 = blocker.moveDirOnTarget ?? probeDir;
            const pushRes = this.tryPushUncoupledCar(
              blocker.car,
              pushDir,
              needPush,
              new Set<string>(),
              coupledIds,
              false
            );
            allowed = freeDist + pushRes.moved;

            if (pushRes.blockedBy !== 'none' && pushRes.moved < needPush - 0.01) {
              stopKind = pushRes.blockedBy;
              hitX = pushRes.hitX ?? hitX;
              hitY = pushRes.hitY ?? hitY;
            } else {
              // Fast bump kicks the uncoupled car forward and slightly slows/recoils loco
              const impactAbs = Math.abs(this.loco.speed);
              if (impactAbs > 36) {
                const kick = Math.min(48, impactAbs * 0.88);
                blocker.car.rollSpeed = pushDir * blocker.car.dir * kick;
                if (this.bumpCooldown <= 0) {
                  this.bumpCooldown = 0.35;
                  this.shakeAmount = Math.max(this.shakeAmount, 2.2);
                  this.spawnSparks(blocker.car.worldX, blocker.car.worldY, 6, '#fde047');
                  mineAudio.playCouple();
                }
                this.loco.speed *= 0.45;
              } else {
                // Smooth gentle push keeps contact speed without ghosting
                blocker.car.rollSpeed = 0;
              }
            }
          } else {
            stopKind = blocker.kind;
          }
        }

        // Advance spine strictly by allowed distance
        if (allowed > 0.0005) {
          if (moveSign === 1) {
            const extBlock = this.extendSpineForward(allowed);
            if (extBlock !== 'none') {
              const maxLead = this.getSpineTotalLength() - 1;
              this.spineLeadS = Math.min(maxLead, Math.max(this.spineLeadS, maxLead));
              stopKind = extBlock;
            } else {
              this.spineLeadS += allowed;
            }
          } else {
            const extBlock = this.extendSpineBackward(allowed);
            if (extBlock !== 'none') {
              const span = this.getConsistSpan();
              this.spineLeadS = Math.max(span + 1, this.spineLeadS);
              stopKind = extBlock;
            } else {
              this.spineLeadS -= allowed;
            }
          }
          this.applySpinePositions();
          this.pruneSpine();
        }

        if (stopKind !== 'none') {
          this.handleSolidImpact(stopKind, this.loco.speed, hitX, hitY, blocker?.gateLabel);
          break;
        }
      }
    } else {
      // Still keep spine positions exact when idle
      this.applySpinePositions();
    }

    // WYPADANIE MATERIAŁÓW NA USZKODZONYM TOROWISKU!
    const coupled = this.getCoupledCars();
    for (const car of coupled) {
      const edgeCond = this.trackConditions[car.edgeId];
      const cargoDef = CARGO_CATALOG[car.cargo];
      if (
        edgeCond === 'damaged' &&
        cargoDef.spillable &&
        !car.damagedLoad &&
        Math.abs(this.loco.speed) > 22 &&
        this.spillCooldown <= 0
      ) {
        if (Math.random() < dt * (Math.abs(this.loco.speed) > 42 ? 1.15 : 0.45)) {
          car.damagedLoad = true;
          this.spillCooldown = 4;
          this.stats.spills += 1;
          this.shakeAmount = 3.2;
          mineAudio.playSpill();
          this.spills.push({
            id: `sp_${Date.now()}_${Math.random()}`,
            x: car.worldX + (Math.random() - 0.5) * 14,
            y: car.worldY + (Math.random() - 0.5) * 14,
            cargo: car.cargo,
            edgeId: car.edgeId,
            createdAt: this.time,
          });
          this.spawnSparks(car.worldX, car.worldY, 9, cargoDef.color);
          this.pushRadio(
            'Konwojent',
            `Uwaga! Ładunek (${cargoDef.shortLabel}) wysypał się na rozwalonym torze! Zwolnij albo napraw tor.`,
            'urgent'
          );
        }
      }
    }
  }

  /** Free rolling of uncoupled cars after a bump/shunt, with full solid collisions and friction */
  private updateRollingCars(dt: number): void {
    const friction = 30;
    for (const car of this.cars) {
      if (car.coupledToLoco) {
        car.rollSpeed = 0;
        continue;
      }
      const v = car.rollSpeed ?? 0;
      if (Math.abs(v) < 0.4) {
        car.rollSpeed = 0;
        continue;
      }
      const moveDir: 1 | -1 = v >= 0 ? car.dir : ((car.dir * -1) as 1 | -1);
      const step = Math.abs(v) * dt;
      const res = this.tryPushUncoupledCar(
        car,
        moveDir,
        step,
        new Set<string>(),
        new Set<string>(),
        false
      );
      if (res.blockedBy !== 'none') {
        if (res.blockedBy === 'car' && res.hitCar && !res.hitCar.coupledToLoco) {
          // Elastic transfer into hit car
          const transferred = Math.abs(v) * 0.7;
          res.hitCar.rollSpeed = (res.hitCar.rollSpeed ?? 0) + moveDir * res.hitCar.dir * transferred;
          car.rollSpeed = -Math.sign(v) * Math.min(8, Math.abs(v) * 0.2);
          if (Math.abs(v) > 10) this.spawnSparks(res.hitX ?? car.worldX, res.hitY ?? car.worldY, 4, '#fde047');
        } else {
          // Bounce gently off loco, buffer, gate, or blocked car
          car.rollSpeed = Math.abs(v) > 10 ? -Math.sign(v) * Math.min(10, Math.abs(v) * 0.28) : 0;
          if (Math.abs(v) > 12) this.spawnSparks(res.hitX ?? car.worldX, res.hitY ?? car.worldY, 4, '#f59e0b');
        }
      } else {
        const nextMag = Math.max(0, Math.abs(v) - friction * dt);
        car.rollSpeed = Math.sign(v) * nextMag;
      }
    }
  }

  private updateSwitchLocks(): void {
    for (const def of SWITCH_DEFS) {
      const sw = this.switches[def.id];
      const n = getNode(def.nodeId);
      let occupied = Math.hypot(this.loco.worldX - n.x, this.loco.worldY - n.y) < 16;
      if (!occupied) {
        for (const c of this.cars) {
          if (Math.hypot(c.worldX - n.x, c.worldY - n.y) < 15) {
            occupied = true;
            break;
          }
        }
      }
      sw.locked = occupied;
    }
  }

  private updateChainTowing(dt: number): void {
    if (this.chainFineCooldown > 0) this.chainFineCooldown -= dt;
    if (!this.chainCarId) {
      this.chainFineRisk = Math.max(0, this.chainFineRisk - dt * 5);
      return;
    }
    const car = this.cars.find((c) => c.id === this.chainCarId);
    if (!car || car.coupledToLoco) {
      this.chainCarId = null;
      return;
    }

    const dx = this.loco.worldX - car.worldX;
    const dy = this.loco.worldY - car.worldY;
    const dist = Math.hypot(dx, dy);

    // Przekroczenie maksymalnej odległości łańcucha → wykolejenie / wywalenie materiału z toru + nastawianie (-80 zł)!
    if (dist > 106) {
      this.chainCarId = null;
      this.loco.notch = 0;
      this.loco.speed = 0;
      car.rollSpeed = 0;
      car.damagedLoad = true;
      const penalty = 80;
      this.progress.budget = Math.max(0, this.progress.budget - penalty);
      this.stats.earnedBudget -= penalty;
      this.spawnSparks(car.worldX, car.worldY, 14, '#ef4444');
      this.shakeAmount = Math.max(this.shakeAmount, 5);
      mineAudio.playFault();
      this.loco.faultTimer = 3.5;
      this.loco.faultMessage = `WYKOLEJENIE na łańcuchu! Przekroczono odległość — nastawianie składu (-${penalty} zł).`;
      this.pushRadio(
        'Konwojent',
        `Za daleko na łańcuchu! Wywaliło ${car.code} z toru — nastawiamy skład (-${penalty} zł).`,
        'urgent'
      );
      this.emitHud();
      return;
    }

    // Gdy lokomotywa jedzie, ciągnie wagon po JEGO własnym torowisku (słucha przełożonego rozjazdu!)
    if (Math.abs(this.loco.speed) > 1.2 && dist > 26) {
      const locoVx = Math.cos(this.loco.angle) * this.loco.speed * this.loco.dir;
      const locoVy = Math.sin(this.loco.angle) * this.loco.speed * this.loco.dir;
      const carDirX = Math.cos(car.angle);
      const carDirY = Math.sin(car.angle);
      const proj = locoVx * carDirX + locoVy * carDirY;
      if (Math.abs(proj) > 1) {
        car.rollSpeed = proj * 0.94;
      }

      // Nielegalne wekslowanie zwiększa ryzyko mandatu od dozoru BHP!
      this.chainFineRisk = Math.min(100, this.chainFineRisk + dt * 11);
      if (this.chainFineRisk >= 100 && this.chainFineCooldown <= 0) {
        this.chainFineRisk = 25;
        this.chainFineCooldown = 45;
        const fine = 100;
        this.progress.budget = Math.max(0, this.progress.budget - fine);
        this.stats.earnedBudget -= fine;
        mineAudio.playFault();
        this.loco.faultTimer = 3.2;
        this.loco.faultMessage = `MANDAT BHP (-${fine} zł): nielegalne wekslowanie na łańcuch!`;
        this.pushRadio(
          'System',
          `Dozór BHP: Przyłapano załogę LDS na nielegalnym wekslowaniu na łańcuch! Mandat -${fine} zł.`,
          'urgent'
        );
        this.emitHud();
      }
    }
  }

  private updateKonwojent(dt: number): void {
    this.konwojent.workTimer = Math.max(0, this.konwojent.workTimer - dt);
    const task = this.konwojent.task;

    let tx = this.konwojent.x;
    let ty = this.konwojent.y;
    let moving = false;

    if (task.type === 'IDLE') {
      // Idź dyskretnie obok lokomotywy LDS
      const targetOffsetX = Math.cos(this.loco.angle + Math.PI * 0.5) * 16;
      const targetOffsetY = Math.sin(this.loco.angle + Math.PI * 0.5) * 16;
      tx = this.loco.worldX + targetOffsetX;
      ty = this.loco.worldY + targetOffsetY;
      const d = Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y);
      if (d > 14) {
        moving = true;
      } else {
        this.konwojent.angle = this.loco.angle;
      }
    } else if (task.type === 'SWITCH') {
      const n = getNode(getSwitchDef(task.switchId).nodeId);
      tx = n.x;
      ty = n.y;
      if (Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y) <= SWITCH_REACH * 0.7) {
        this.pullSwitchLever(task.switchId);
      } else {
        moving = true;
      }
    } else if (task.type === 'GATE') {
      tx = (SHAFT_GATE.x1 + SHAFT_GATE.x2) / 2;
      ty = SHAFT_GATE.y;
      if (Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y) <= SWITCH_REACH) {
        this.flipGateNow();
      } else {
        moving = true;
      }
    } else if (task.type === 'KP_GATE') {
      const gate = task.gateId === 'kp_gate_1' ? KP_GATES.kp1 : KP_GATES.kp2;
      tx = (gate.x1 + gate.x2) / 2;
      ty = gate.y;
      if (Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y) <= SWITCH_REACH) {
        this.flipKpGateNow(task.gateId);
      } else {
        moving = true;
      }
    } else if (task.type === 'CROSSING') {
      tx = (CROSSING_BARRIERS.x1 + CROSSING_BARRIERS.x2) / 2;
      const dTop = Math.abs(this.konwojent.y - CROSSING_BARRIERS.topY);
      const dBot = Math.abs(this.konwojent.y - CROSSING_BARRIERS.bottomY);
      ty = dTop <= dBot ? CROSSING_BARRIERS.topY : CROSSING_BARRIERS.bottomY;
      if (Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y) <= SWITCH_REACH) {
        this.flipCrossingNow();
      } else {
        moving = true;
      }
    } else if (task.type === 'COUPLE' || task.type === 'UNCOUPLE') {
      const car = this.cars.find((c) => c.id === task.carId);
      if (!car) {
        this.konwojent.task = { type: 'IDLE' };
      } else {
        tx = car.worldX;
        ty = car.worldY;
        if (Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y) <= 18) {
          if (task.type === 'COUPLE') {
            const attachment = this.findCouplingAttachment(car.id);
            if (!attachment) {
              this.pushRadio(
                'Konwojent',
                `Nie można podpiąć ${car.code} — zły tor lub inny wóz stoi pomiędzy.`,
                'normal'
              );
              this.konwojent.statusText = `Brak dostępu do ${car.code}`;
            } else {
              if (attachment.side === 'front') {
                const frontCount = this.getFrontCoupledCars().length;
                car.coupledToLoco = true;
                car.slotIndex = -(frontCount + 1);
                car.rollSpeed = 0;
                const extra = frontCount === 0 ? LOCO_CAR_SPACING : CAR_SPACING;
                this.extendSpineForward(extra + 2);
                const maxLead = Math.max(this.getConsistSpan() + 0.5, this.getSpineTotalLength() - 0.5);
                this.spineLeadS = Math.min(maxLead, this.spineLeadS + extra);
                this.applySpinePositions();
                this.pruneSpine();
              } else {
                const rearCount = this.getRearCoupledCars().length;
                car.coupledToLoco = true;
                car.slotIndex = rearCount + 1;
                car.rollSpeed = 0;
                const extra = rearCount === 0 ? LOCO_CAR_SPACING : CAR_SPACING;
                this.extendSpineBackward(extra + 2);
                this.applySpinePositions();
                this.pruneSpine();
              }
              mineAudio.playCouple();
              this.spawnSparks(car.worldX, car.worldY, 5, '#eab308');
              this.konwojent.statusText = `Podpięto ${car.code} (${
                attachment.side === 'front' ? 'przód' : 'tył'
              })`;
            }
          } else {
            // Odczepienie odcina również wagony znajdujące się dalej po tej samej stronie
            const targetSlot = car.slotIndex;
            if (targetSlot < 0) {
              for (const c of this.cars) {
                if (c.coupledToLoco && c.slotIndex <= targetSlot) {
                  c.coupledToLoco = false;
                  c.slotIndex = 0;
                  c.rollSpeed = 0;
                }
              }
            } else {
              for (const c of this.cars) {
                if (c.coupledToLoco && c.slotIndex >= targetSlot) {
                  c.coupledToLoco = false;
                  c.slotIndex = 0;
                  c.rollSpeed = 0;
                }
              }
            }
            this.renumberCoupledSlots();
            this.applySpinePositions();
            this.pruneSpine();
            mineAudio.playCouple();
            this.konwojent.statusText = `Odpięto ${car.code}`;
          }
          this.konwojent.task = { type: 'IDLE' };
          this.konwojent.workTimer = 0.35;
          this.emitHud();
        } else {
          moving = true;
        }
      }
    } else if (task.type === 'REPAIR_TRACK') {
      tx = task.x;
      ty = task.y;
      if (Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y) <= 20) {
        task.progress += dt * 0.65;
        this.konwojent.workTimer = 0.25;
        this.konwojent.statusText = `Naprawia tor ${Math.round(task.progress * 100)}%`;
        if (Math.random() < dt * 8) {
          this.spawnSparks(tx, ty, 1, '#fcd34d');
        }
        if (task.progress >= 1) {
          const e = getEdge(task.edgeId);
          const cond = this.trackConditions[task.edgeId];
          const cost = Math.max(60, Math.round(e.repairCost * (cond === 'worn' ? 0.55 : 0.7)));
          this.progress.budget = Math.max(0, this.progress.budget - cost);
          this.trackConditions[task.edgeId] = 'good';
          this.stats.repairsMade += 1;
          mineAudio.playRepair();
          this.pushRadio('Konwojent', `Tor naprawiony doraźnie (-${cost} zł). Można jechać bezpiecznie!`, 'ok');
          this.konwojent.task = { type: 'IDLE' };
          this.konwojent.statusText = 'Gotowy przy LDS';
          this.emitHud();
        }
      } else {
        moving = true;
      }
    } else if (task.type === 'PICKUP_SPILL') {
      tx = task.x;
      ty = task.y;
      if (Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y) <= 18) {
        task.progress += dt * 0.85;
        this.konwojent.workTimer = 0.25;
        this.konwojent.statusText = `Zbiera ładunek ${Math.round(task.progress * 100)}%`;
        if (task.progress >= 1) {
          this.spills = this.spills.filter((s) => s.id !== task.spillId);
          this.stats.spillsRecovered += 1;
          // Odnów najbliższy uszkodzony wagon jeśli jest podpięty
          const damaged = this.cars.find((c) => c.damagedLoad);
          if (damaged) damaged.damagedLoad = false;
          mineAudio.playCouple();
          this.konwojent.task = { type: 'IDLE' };
          this.konwojent.statusText = 'Zebrano rozsypany materiał';
          this.emitHud();
        }
      } else {
        moving = true;
      }
    } else if (task.type === 'BLOW_AIR') {
      tx = task.x;
      ty = task.y;
      if (Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y) <= 22) {
        if (task.progress === 0) {
          mineAudio.playAirBlast();
        }
        task.progress += dt * 0.85;
        this.konwojent.workTimer = 0.3;
        this.konwojent.statusText = `Przedmuchuje rozjazdy ${Math.round(task.progress * 100)}%`;
        const ap = AIR_POINTS.find((a) => a.id === task.airPointId);
        if (ap && Math.random() < dt * 16) {
          for (const sid of ap.switchIds) {
            const sdef = getSwitchDef(sid);
            const sn = getNode(sdef.nodeId);
            this.particles.push({
              x: sn.x + (Math.random() - 0.5) * 10,
              y: sn.y + (Math.random() - 0.5) * 10,
              vx: (Math.random() - 0.5) * 26,
              vy: (Math.random() - 0.5) * 26,
              life: 0,
              maxLife: 0.45 + Math.random() * 0.25,
              size: 2 + Math.random() * 2,
              color: Math.random() < 0.4 ? '#bae6fd' : '#d6d3d1',
              kind: 'dust',
            });
          }
        }
        if (task.progress >= 1) {
          if (ap) {
            for (const sid of ap.switchIds) {
              if (this.switches[sid]) {
                this.switches[sid].dust = 0;
                this.switches[sid].pullsDone = 0;
              }
            }
            this.pushRadio(
              'Konwojent',
              `Rozjazdy przedmuchane sprężonym powietrzem (${ap.label}) — teraz chodzą lekko!`,
              'ok'
            );
          }
          this.konwojent.task = { type: 'IDLE' };
          this.konwojent.statusText = 'Rozjazdy oczyszczone';
          this.emitHud();
        }
      } else {
        moving = true;
      }
    } else if (task.type === 'RERAIL_LOCO') {
      tx = this.loco.worldX;
      ty = this.loco.worldY;
      if (Math.hypot(tx - this.konwojent.x, ty - this.konwojent.y) <= 24) {
        task.progress += dt * 0.38;
        this.konwojent.workTimer = 0.3;
        this.konwojent.statusText = `Nastawia LDS na tory ${Math.round(task.progress * 100)}%`;
        if (Math.random() < dt * 8) {
          this.spawnSparks(tx, ty, 1, '#facc15');
        }
        if (task.progress >= 1) {
          this.loco.derailed = false;
          this.loco.faultMessage = null;
          this.loco.faultTimer = 0;
          mineAudio.playRepair();
          this.pushRadio('Konwojent', 'Lokomotywa LDS nastawiona na tory — jedź wolniej po uszkodzonych odcinkach!', 'ok');
          this.konwojent.task = { type: 'IDLE' };
          this.konwojent.statusText = 'LDS nastawiona';
          this.emitHud();
        }
      } else {
        moving = true;
      }
    }

    if (moving) {
      // Strictly follow carved mine corridors via A* (never walk through rock walls / ociosy!)
      const needRepath =
        this.konwojent.path.length === 0 ||
        !this.konwojentPathGoal ||
        Math.hypot(tx - this.konwojentPathGoal.x, ty - this.konwojentPathGoal.y) > 14;
      if (needRepath) {
        const walkableGoal = findNearestWalkable(tx, ty, 64);
        this.konwojent.path = findCorridorPath(this.konwojent.x, this.konwojent.y, walkableGoal.x, walkableGoal.y);
        this.konwojentPathGoal = { x: tx, y: ty };
      }

      const speed = task.type === 'IDLE' ? this.konwojent.baseSpeed * 1.1 : this.konwojent.baseSpeed;
      let rem = speed * dt;
      while (rem > 0.01 && this.konwojent.path.length > 0) {
        const wp = this.konwojent.path[0];
        const dx = wp.x - this.konwojent.x;
        const dy = wp.y - this.konwojent.y;
        const d = Math.hypot(dx, dy);
        if (d <= 2.5) {
          this.konwojent.path.shift();
          continue;
        }
        const step = Math.min(d, rem);
        const nx = this.konwojent.x + (dx / d) * step;
        const ny = this.konwojent.y + (dy / d) * step;
        if (!isWalkable(nx, ny)) {
          // Stay on carved corridor — recompute path cleanly
          this.konwojent.path = [];
          this.konwojentPathGoal = null;
          break;
        }
        this.konwojent.x = nx;
        this.konwojent.y = ny;
        this.konwojent.angle = Math.atan2(dy, dx);
        this.konwojent.walkPhase += dt * 11;
        rem -= step;
      }
    } else {
      this.konwojent.path = [];
      this.konwojentPathGoal = null;
    }
  }

  private updateOperator(dt: number): void {
    this.operator.switchingCabTimer = Math.max(0, this.operator.switchingCabTimer - dt);
    if (this.operator.inLoco) {
      const pos = this.getLocoCabWorldPos(this.operator.cabSide);
      this.operator.x = pos.x;
      this.operator.y = pos.y;
      this.operator.angle =
        this.operator.cabSide === 'front' ? this.loco.angle : this.loco.angle + Math.PI;
      return;
    }

    // If heading to board the LDS, refresh destination if loco moved
    if (this.operator.targetAction === 'BOARD_FRONT' || this.operator.targetAction === 'BOARD_REAR') {
      const side = this.operator.targetAction === 'BOARD_FRONT' ? 'front' : 'rear';
      const cabPos = this.getLocoCabWorldPos(side);
      const boardSpot = findNearestWalkable(cabPos.x, cabPos.y, 40);
      if (Math.hypot(this.operator.x - boardSpot.x, this.operator.y - boardSpot.y) <= 22) {
        this.completeOperatorBoard(side);
        return;
      }
      if (this.operator.path.length === 0) {
        this.operator.path = findCorridorPath(this.operator.x, this.operator.y, boardSpot.x, boardSpot.y);
      }
    }

    let rem = this.operator.baseSpeed * dt;
    while (rem > 0.01 && this.operator.path.length > 0) {
      const wp = this.operator.path[0];
      const dx = wp.x - this.operator.x;
      const dy = wp.y - this.operator.y;
      const d = Math.hypot(dx, dy);
      if (d <= 2.5) {
        this.operator.path.shift();
        continue;
      }
      const step = Math.min(d, rem);
      const nx = this.operator.x + (dx / d) * step;
      const ny = this.operator.y + (dy / d) * step;
      if (!isWalkable(nx, ny)) {
        this.operator.path = [];
        break;
      }
      this.operator.x = nx;
      this.operator.y = ny;
      this.operator.angle = Math.atan2(dy, dx);
      this.operator.walkPhase += dt * 11;
      rem -= step;
    }

    if (this.operator.path.length === 0 && this.operator.targetAction === 'WALK') {
      this.operator.targetAction = 'NONE';
      this.operator.statusText = 'Czeka na chodniku (kliknij LDS)';
    }
  }

  private updateGateAndWinch(dt: number): void {
    // Płynna animacja skrzydeł bramy S, bram KP i obu szlabanów przejazdu
    const targetAnim = this.gateOpen ? 1 : 0;
    this.gateAnim += (targetAnim - this.gateAnim) * Math.min(1, dt * 6);
    const tKp1 = this.kpGateOpen.kp_gate_1 ? 1 : 0;
    const tKp2 = this.kpGateOpen.kp_gate_2 ? 1 : 0;
    this.kpGateAnim.kp_gate_1 += (tKp1 - this.kpGateAnim.kp_gate_1) * Math.min(1, dt * 6);
    this.kpGateAnim.kp_gate_2 += (tKp2 - this.kpGateAnim.kp_gate_2) * Math.min(1, dt * 6);
    const targetCross = this.crossingOpen ? 1 : 0;
    this.crossingAnim += (targetCross - this.crossingAnim) * Math.min(1, dt * 6);

    // Automatyczne otwarcie bramy przez szybowego punktualnie o 08:00 (koniec jazd ludzi!)
    if (!this.gateReady && !this.isPeopleTransportActive()) {
      this.gateReady = true;
      if (!this.gateOpen) {
        this.gateOpen = true;
        mineAudio.playShaftBell();
        this.pushRadio(
          'Szybowy',
          'Wybiła 08:00 — koniec jazd ludzi! Otwieram bramę przed szybem S, ruszamy z opuszczaniem i wydawaniem jednostek.',
          'ok'
        );
      } else {
        this.pushRadio(
          'Szybowy',
          '08:00 — okno materiałowe otwarte, szyb S przyjmuje puste i opuszcza nowe jednostki.',
          'normal'
        );
      }
      this.emitHud();
    }

    // Ostrzeżenie jeśli gracz wpycha pełny/ładowany wagon na stronę pustych nad szybem S
    if (this.shaftWrongSideCooldown > 0) this.shaftWrongSideCooldown -= dt;
    const loadedOnEmptySide = this.cars.find(
      (c) =>
        c.cargo !== 'PUSTY' &&
        c.cargo !== 'PALIWO_PUSTE' &&
        (c.edgeId === 'e_s_shaft_in' || c.edgeId === 'e_s_left_1' || c.edgeId === 'e_s_mijanka_2')
    );
    if (loadedOnEmptySide && this.shaftWrongSideCooldown <= 0) {
      this.shaftWrongSideCooldown = 14;
      this.pushRadio(
        'Szybowy',
        'Uwaga: góra/lewa strona szybu S jest tylko na puste wagony i platformy! Nowe materiały wychodzą od dołu.',
        'urgent'
      );
    }

    // === Jednowozowa klatka szybu S: naprzemienny cykl ===
    // Każdy z 4 mechanizmów ma własną niezależną statystykę (poziom 0..3):
    const winchLv = this.progress.winchLevel;
    const pusherInLv = this.progress.pusherInLevel;
    const cageLv = this.progress.cageLevel;
    const pusherOutLv = this.progress.pusherOutLevel;
    const winchPullSpeed = 22 + winchLv * 9;
    const pusherInSpeed = 28 + pusherInLv * 10;
    const pusherInRetractDur = Math.max(0.32, 0.72 - pusherInLv * 0.13);
    const gateMoveDur = Math.max(0.32, 0.68 - cageLv * 0.12);
    const hoistUpDownDur = Math.max(1.0, 2.2 - cageLv * 0.38);
    const emptySurfaceWaitDur = Math.max(0.9, 2.1 - cageLv * 0.38);
    const loadSurfaceWaitDur = Math.max(2.0, 4.4 - cageLv * 0.75);
    const pusherOutSpeed = 32 + pusherOutLv * 11;
    const pusherOutRetractDur = Math.max(0.32, 0.72 - pusherOutLv * 0.13);
    const emptyEligible = (c: RailCar): boolean => {
      if (c.coupledToLoco) return false;
      if (
        c.cargo !== 'PUSTY' &&
        c.cargo !== 'PALIWO_PUSTE' &&
        c.cargo !== 'OPONY_MASZYNY' &&
        c.cargo !== 'CZESCI_MASZYNY'
      ) {
        return false;
      }
      if (!this.gateReady) return false;
      if (c.edgeId === 'e_s_shaft_in') return true;
      if (!this.gateOpen) return false;
      return (
        c.edgeId === 'e_s_mijanka_2' ||
        c.edgeId === 'e_s_2_to_1' ||
        c.edgeId === 'e_s_left_1'
      );
    };

    const pickNextEmpty = (): RailCar | undefined => {
      const pool = this.cars.filter(emptyEligible);
      pool.sort((a, b) => b.worldY - a.worldY);
      return pool[0];
    };

    const setPhase = (phase: ShaftPhase, duration = 0): void => {
      this.shaftPhase = phase;
      this.shaftPhaseTimer = 0;
      this.shaftPhaseDuration = Math.max(0.01, duration);
    };

    const moveCarAlongShaftIn = (car: RailCar, step: number, stopAtDist?: number): boolean => {
      // Sygnalista utrzymuje rozjazd 1 na skręt z toru pustych (e_s_mijanka_2 → e_s_shaft_in)
      const sw1 = this.switches['sw_s_1'];
      if (sw1 && sw1.state !== 1 && (car.edgeId === 'e_s_left_1' || car.edgeId === 'e_s_mijanka_2')) {
        sw1.state = 1;
      }
      const edge = getEdge(car.edgeId);
      const blocker = this.findFirstBlockerAhead(
        car.edgeId,
        car.dist,
        1,
        step + LOCO_CAR_SPACING,
        new Set([car.id]),
        false
      );
      const minDist =
        blocker?.kind === 'loco'
          ? LOCO_CAR_SPACING
          : blocker?.kind === 'car'
          ? CAR_SPACING
          : blocker?.kind === 'crossing_car'
          ? DIAMOND_HIT_DIST
          : 0;
      // Ignore switch_fault once sw_s_1 is aligned; stop only for actual cars/loco/closed gates
      if (
        blocker &&
        blocker.kind !== 'switch_fault' &&
        blocker.arcDist - minDist <= 0.1
      ) {
        return false;
      }
      let allowed =
        blocker && blocker.kind !== 'switch_fault'
          ? Math.max(0, Math.min(step, blocker.arcDist - minDist))
          : step;
      if (stopAtDist !== undefined && car.edgeId === 'e_s_shaft_in') {
        allowed = Math.min(allowed, Math.max(0, stopAtDist - car.dist));
      }
      car.dist += allowed;
      if (car.dist >= edge.length && car.edgeId !== 'e_s_shaft_in') {
        if (car.edgeId === 'e_s_left_1') {
          car.edgeId = 'e_s_mijanka_2';
          car.dist = 1;
        } else if (car.edgeId === 'e_s_mijanka_2' || car.edgeId === 'e_s_2_to_1') {
          car.edgeId = 'e_s_shaft_in';
          car.dist = 1;
        }
      }
      const s = sampleEdge(car.edgeId, Math.min(car.dist, getEdge(car.edgeId).length));
      car.worldX = s.x;
      car.worldY = s.y;
      car.angle = s.angle;
      return true;
    };

    const hasLoadedToBringDown = (): boolean =>
      this.shaftQueue.length > 0 && this.findFreeSouthShaftSlot() !== null;

    this.shaftPhaseTimer += dt;
    this.shaftHoistCooldown = 0;

    switch (this.shaftPhase) {
      case 'IDLE': {
        this.winchActive = false;
        this.shaftPusherInAnim = Math.max(0, this.shaftPusherInAnim - dt * 2.5);
        this.shaftPusherOutAnim = Math.max(0, this.shaftPusherOutAnim - dt * 2.5);
        this.shaftCageClosedAnim = Math.max(0, this.shaftCageClosedAnim - dt * 2.5);
        this.shaftCageAnim = 0;

        // Przed 08:00 trwają jazdy ludzi — klatka nie obsługuje wozów materiałowych
        if (!this.gateReady) {
          this.winchTargetCarId = null;
          break;
        }

        const nextEmpty = pickNextEmpty();
        if (nextEmpty) {
          this.winchTargetCarId = nextEmpty.id;
          if (nextEmpty.edgeId === 'e_s_shaft_in' && nextEmpty.dist >= SHAFT_STAGE_DIST - 1) {
            // Gracz już podciągnął pusty wóz pod sam zapychak — od razu wpychamy do klatki!
            setPhase('PUSHER_IN', 1.2);
          } else {
            this.winchActive = true;
            setPhase('WINCH_PULL', 1);
          }
          break;
        }

        // Brak pustych wozów, ale czeka nowy ładunek do opuszczenia na stronę NOWE → klatka jedzie po niego
        if (hasLoadedToBringDown()) {
          this.winchTargetCarId = null;
          setPhase('GATES_CLOSING', gateMoveDur);
        } else {
          this.winchTargetCarId = null;
        }
        break;
      }

      case 'WINCH_PULL': {
        const candidate = this.cars.find((c) => c.id === this.winchTargetCarId && emptyEligible(c)) || pickNextEmpty();
        if (!candidate) {
          this.winchActive = false;
          this.winchTargetCarId = null;
          setPhase('IDLE', 0.1);
          break;
        }
        this.winchTargetCarId = candidate.id;
        this.winchActive = true;

        // Jeśli wóz jest już na wysokości zapychaka (albo gracz sam go podciągnął), przechodzimy do zapychaka
        if (candidate.edgeId === 'e_s_shaft_in' && candidate.dist >= SHAFT_STAGE_DIST - 1) {
          this.winchActive = false;
          setPhase('PUSHER_IN', 1.2);
          break;
        }

        moveCarAlongShaftIn(candidate, winchPullSpeed * dt, SHAFT_STAGE_DIST);
        if (candidate.edgeId === 'e_s_shaft_in' && candidate.dist >= SHAFT_STAGE_DIST - 1) {
          this.winchActive = false;
          setPhase('PUSHER_IN', 1.2);
        }
        break;
      }

      case 'PUSHER_IN': {
        this.winchActive = false;
        const candidate = this.cars.find((c) => c.id === this.winchTargetCarId && !c.coupledToLoco);
        if (!candidate || candidate.edgeId !== 'e_s_shaft_in') {
          this.winchTargetCarId = null;
          setPhase('PUSHER_RETRACT', pusherInRetractDur);
          break;
        }
        const edge = getEdge('e_s_shaft_in');
        moveCarAlongShaftIn(candidate, pusherInSpeed * dt, edge.length);
        const span = Math.max(1, edge.length - SHAFT_STAGE_DIST);
        this.shaftPusherInAnim = Math.min(1, Math.max(0, (candidate.dist - SHAFT_STAGE_DIST) / span));

        if (candidate.dist >= edge.length - 0.5) {
          // Pusty wóz jest już na środku klatki!
          this.shaftPusherInAnim = 1;
          setPhase('PUSHER_RETRACT', pusherInRetractDur);
        }
        break;
      }

      case 'PUSHER_RETRACT': {
        this.shaftPusherInAnim = Math.max(0, 1 - this.shaftPhaseTimer / this.shaftPhaseDuration);
        if (this.shaftPhaseTimer >= this.shaftPhaseDuration) {
          this.shaftPusherInAnim = 0;
          setPhase('GATES_CLOSING', gateMoveDur);
        }
        break;
      }

      case 'GATES_CLOSING': {
        this.shaftCageClosedAnim = Math.min(1, this.shaftPhaseTimer / this.shaftPhaseDuration);
        if (this.shaftPhaseTimer >= this.shaftPhaseDuration) {
          this.shaftCageClosedAnim = 1;
          // Odbiór pustego wozu z klatki (jedzie w górę!)
          if (this.winchTargetCarId) {
            const hoisted = this.cars.find((c) => c.id === this.winchTargetCarId);
            if (hoisted) {
              const matchOrder = this.orders.find(
                (o) => o.status === 'ACTIVE' && o.toZone === 'S' && o.cargo === hoisted.cargo
              );
              this.winchPulledCount += 1;
              if (matchOrder) {
                this.completeDelivery(hoisted, matchOrder);
                mineAudio.playShaftBell();
              } else {
                this.cars = this.cars.filter((c) => c.id !== hoisted.id);
                this.stats.carsDelivered += 1;
                const reward = 65;
                this.stats.earnedBudget += reward;
                this.progress.budget += reward;
                mineAudio.playShaftBell();
                mineAudio.playSuccess();
                const sc = getNode('s_center');
                this.spawnSparks(sc.x, sc.y, 10, '#10b981');
                this.pushRadio(
                  'Szybowy',
                  `Klatka zabrała pusty wóz ${hoisted.code} na górę (${this.winchPulledCount}) +${reward} zł.`,
                  'ok'
                );
                this.emitHud();
              }
            }
            this.winchTargetCarId = null;
          }
          setPhase('HOIST_UP', hoistUpDownDur);
        }
        break;
      }

      case 'HOIST_UP': {
        this.shaftCageAnim = Math.min(1, this.shaftPhaseTimer / this.shaftPhaseDuration);
        if (this.shaftPhaseTimer >= this.shaftPhaseDuration) {
          this.shaftCageAnim = 1;
          // Na górze: jeśli czeka pełny ładunek i jest miejsce od dołu, klatka czeka dłuższą chwilę na załadunek!
          if (hasLoadedToBringDown()) {
            this.shaftCageCargo = this.shaftQueue.shift() || null;
            setPhase('SURFACE_WAIT', loadSurfaceWaitDur);
          } else {
            this.shaftCageCargo = null;
            setPhase('SURFACE_WAIT', emptySurfaceWaitDur);
          }
        }
        break;
      }

      case 'SURFACE_WAIT': {
        this.shaftCageAnim = 1;
        this.shaftHoistCooldown = Math.max(0, this.shaftPhaseDuration - this.shaftPhaseTimer);
        if (this.shaftPhaseTimer >= this.shaftPhaseDuration) {
          this.shaftHoistCooldown = 0;
          setPhase('HOIST_DOWN', hoistUpDownDur);
        }
        break;
      }

      case 'HOIST_DOWN': {
        this.shaftCageAnim = Math.max(0, 1 - this.shaftPhaseTimer / this.shaftPhaseDuration);
        if (this.shaftPhaseTimer >= this.shaftPhaseDuration) {
          this.shaftCageAnim = 0;
          setPhase('GATES_OPENING', gateMoveDur);
        }
        break;
      }

      case 'GATES_OPENING': {
        this.shaftCageClosedAnim = Math.max(0, 1 - this.shaftPhaseTimer / this.shaftPhaseDuration);
        if (this.shaftPhaseTimer >= this.shaftPhaseDuration) {
          this.shaftCageClosedAnim = 0;
          if (this.shaftCageCargo && this.findFreeSouthShaftSlot() !== null) {
            // Wyłaniamy nowy pełny wóz w środku klatki i wypychamy go wypychakiem na stronę NOWE!
            const incoming = this.shaftCageCargo;
            this.shaftCageCargo = null;
            const created = this.spawnCar('e_s_shaft_out', 2, incoming.cargo, incoming.code, incoming.department);
            this.shaftPushOutCarId = created.id;
            mineAudio.playShaftBell();
            this.materialLog.unshift({
              id: `mlog_${this.carSeq}_${Math.floor(this.elapsedSec)}`,
              timeStr: this.getShiftClockStr(),
              cargo: incoming.cargo,
              department: incoming.department || CARGO_CATALOG[incoming.cargo].defaultDestination,
              count: 1,
            });
            if (incoming.orderId) {
              const ord = this.orders.find((o) => o.id === incoming.orderId);
              if (ord) {
                ord.status = 'ACTIVE';
                this.pushRadio(
                  'Szybowy',
                  `Klatka zjechała: ${CARGO_CATALOG[incoming.cargo].label} → wypycham na stronę NOWE (cel: ${ord.toZone}).`,
                  'normal'
                );
              }
            }
            this.emitHud();
            setPhase('PUSHER_OUT', 1.4);
          } else {
            setPhase('IDLE', 0.1);
          }
        }
        break;
      }

      case 'PUSHER_OUT': {
        const car = this.cars.find((c) => c.id === this.shaftPushOutCarId);
        if (!car || car.edgeId !== 'e_s_shaft_out') {
          this.shaftPushOutCarId = null;
          setPhase('PUSHER_OUT_RETRACT', pusherOutRetractDur);
          break;
        }
        const step = pusherOutSpeed * dt;
        const blocker = this.findFirstBlockerAhead(
          car.edgeId,
          car.dist,
          1,
          step + LOCO_CAR_SPACING,
          new Set([car.id]),
          false
        );
        const minDist =
          blocker?.kind === 'loco'
            ? LOCO_CAR_SPACING
            : blocker?.kind === 'car'
            ? CAR_SPACING
            : 0;
        const allowed = blocker ? Math.max(0, Math.min(step, blocker.arcDist - minDist)) : step;
        const finalAllowed = Math.min(allowed, Math.max(0, SHAFT_OUT_PUSH_DIST - car.dist));
        car.dist += finalAllowed;
        const s = sampleEdge('e_s_shaft_out', car.dist);
        car.worldX = s.x;
        car.worldY = s.y;
        car.angle = s.angle;
        this.shaftPusherOutAnim = Math.min(1, Math.max(0, car.dist / SHAFT_OUT_PUSH_DIST));

        if (car.dist >= SHAFT_OUT_PUSH_DIST - 0.5 || (blocker && blocker.arcDist - minDist <= 0.2)) {
          this.shaftPushOutCarId = null;
          setPhase('PUSHER_OUT_RETRACT', pusherOutRetractDur);
        }
        break;
      }

      case 'PUSHER_OUT_RETRACT': {
        this.shaftPusherOutAnim = Math.max(0, 1 - this.shaftPhaseTimer / this.shaftPhaseDuration);
        if (this.shaftPhaseTimer >= this.shaftPhaseDuration) {
          this.shaftPusherOutAnim = 0;
          setPhase('IDLE', 0.1);
        }
        break;
      }
    }
  }

  private findFreeSouthShaftSlot(): number | null {
    // Nowe materiały wyjeżdżają WYŁĄCZNIE z dołu szybu S (e_s_shaft_out, długość 184 px)
    const outEdge = getEdge('e_s_shaft_out');
    const exitBlocked = this.cars.some((c) => c.edgeId === 'e_s_shaft_out' && c.dist < 44);
    if (exitBlocked) return null;
    const candidateDists = [66, 92, 118, 144, 168];
    for (const d of candidateDists) {
      if (d > outEdge.length - 12) continue;
      const occupied = this.cars.some(
        (c) => c.edgeId === 'e_s_shaft_out' && Math.abs(c.dist - d) < CAR_SPACING + 2
      );
      if (!occupied) return d;
    }
    return null;
  }

  private updateOrdersAndEvents(dt: number): void {
    // Aktywacja zaplanowanych zjazdów z szybu S — dopiero od 08:00 po jazdach ludzi
    this.nextSzybSpawnCheck -= dt;
    if (this.nextSzybSpawnCheck <= 0 && this.gateReady) {
      this.nextSzybSpawnCheck = 2.0;
      for (const ord of this.orders) {
        if (ord.status === 'SCHEDULED' && this.elapsedSec >= ord.triggerAtSec) {
          if (ord.fromZone === 'S') {
            const alreadyQueued = this.shaftQueue.some((q) => q.orderId === ord.id);
            if (!alreadyQueued) {
              this.shaftQueue.push({
                cargo: ord.cargo,
                code: ord.cargo === 'MW' ? 'MW' : ord.department || 'SZ',
                orderId: ord.id,
                department: ord.department,
              });
              this.pushRadio(
                'Szybowy',
                `Na górze przygotowano do zjazdu: ${CARGO_CATALOG[ord.cargo].label} — zjedzie klatką na stronę NOWE.`,
                'normal'
              );
              this.emitHud();
              break;
            }
          }
        }
      }
    }

    // Losowe zgłoszenia z Komory Paliw (KP)!
    if (this.elapsedSec >= this.nextKpEventSec) {
      this.nextKpEventSec = this.elapsedSec + 115 + Math.random() * 55;
      const existingKp = this.orders.filter((o) => o.source === 'KP' && o.status === 'ACTIVE').length;
      if (existingKp < 2) {
        const pullNeeded = 1;
        const pushNeeded = 1;
        const emptyEdge = 'e_kp_2_bay';
        if (this.cars.filter((c) => !c.coupledToLoco && c.edgeId === emptyEdge).length < 1) {
          this.spawnCar(emptyEdge, getEdge(emptyEdge).length * 0.5, 'PALIWO_PUSTE', 'CP');
        }
        this.shaftQueue.push({ cargo: 'PALIWO_PELNE', code: 'CF' });
        const pullId = `ord_kp_dyn_pull_${Math.floor(this.elapsedSec)}`;
        const pushId = `ord_kp_dyn_push_${Math.floor(this.elapsedSec)}`;
        this.orders.push(
          {
            id: pullId,
            source: 'KP',
            title: `KP: wyciągnij ${pullNeeded} pustą cysternę → S`,
            cargo: 'PALIWO_PUSTE',
            count: pullNeeded,
            completed: 0,
            fromZone: 'KP',
            toZone: 'S',
            triggerAtSec: this.elapsedSec,
            status: 'ACTIVE',
            reward: 115,
            isPullOut: true,
          },
          {
            id: pushId,
            source: 'KP',
            title: `KP: wsadź ${pushNeeded} pełną cysternę z S → KP`,
            cargo: 'PALIWO_PELNE',
            count: pushNeeded,
            completed: 0,
            fromZone: 'S',
            toZone: 'KP',
            triggerAtSec: this.elapsedSec,
            status: 'ACTIVE',
            reward: 125,
          }
        );
        this.stats.ordersTotal = this.orders.length;
        this.pushRadio(
          'Komora Paliw',
          'Pilne zgłoszenie! Pusta cysterna czeka do wyciągnięcia, zamówiono pełną z góry.',
          'urgent'
        );
        this.emitHud();
      }
    }

    // Losowe wjeżdżanie maszyn górniczych na kanał Wydawki (W) do rozbiórki przez spawacza i 2 pomocników
    if (!this.wywrotMachine.active && this.elapsedSec >= this.nextWywrotEventSec) {
      this.nextWywrotEventSec = this.elapsedSec + 115 + Math.random() * 55;
      const machinePool: Array<{
        label: string;
        kind: MachineAtWywrot['machineKind'];
        tires: number;
        parts: number;
      }> = [
        { label: 'Ładowarka ŁK-1', kind: 'loader', tires: 1, parts: 1 },
        { label: 'Wóz odstawczy CB', kind: 'haul_truck', tires: 1, parts: 2 },
        { label: 'Wiertnica górnicza', kind: 'drill_rig', tires: 1, parts: 1 },
        { label: 'Wóz transportowy', kind: 'transporter', tires: 1, parts: 1 },
      ];
      const pick = machinePool[Math.floor(Math.random() * machinePool.length)];
      this.wywrotMachine = {
        active: true,
        label: pick.label,
        machineKind: pick.kind,
        cargoNeeded: 'PUSTY',
        stage: 'CUTTING',
        progress: 0,
        tiresTotal: pick.tires,
        tiresRemaining: pick.tires,
        partsTotal: pick.parts,
        partsRemaining: pick.parts,
        waitingSec: 0,
        maxWaitSec: 260,
        notifiedWait: false,
      };
      this.pushRadio(
        'Wywrot',
        `${pick.label} wjechała na kanał Wydawki W! Spawacz i pomocnicy zaczynają rozbiórkę — podstawiaj puste platformy na tor W.`,
        'urgent'
      );
      this.emitHud();
    }

    if (this.wywrotMachine.active) {
      this.wywrotMachine.waitingSec += dt;

      if (this.wywrotMachine.stage === 'CUTTING') {
        this.wywrotMachine.progress = Math.min(100, this.wywrotMachine.progress + dt * 11.5);
        // Iskry ze spawania / cięcia palnikiem na kanale Wydawki
        if (Math.random() < dt * 14) {
          this.particles.push({
            x: 716 + (Math.random() - 0.5) * 20,
            y: 833 + (Math.random() - 0.5) * 14,
            vx: (Math.random() - 0.5) * 28,
            vy: (Math.random() - 0.5) * 28 - 8,
            life: 0,
            maxLife: 0.28 + Math.random() * 0.25,
            size: 1.5 + Math.random() * 1.3,
            color: Math.random() < 0.35 ? '#e0f2fe' : '#fde047',
            kind: 'spark',
          });
        }
        if (this.wywrotMachine.progress >= 100) {
          this.wywrotMachine.stage = 'WAIT_FLATBED';
          this.wywrotMachine.notifiedWait = false;
        }
      }

      if (this.wywrotMachine.stage === 'WAIT_FLATBED') {
        // Szukamy zaparkowanej pustej platformy na torze Wydawki (W)
        const emptyFlatbed = this.cars.find(
          (c) =>
            c.cargo === 'PUSTY' &&
            ZONE_MAP.W.edges.includes(c.edgeId) &&
            (!c.coupledToLoco || Math.abs(this.loco.speed) < 5)
        );
        if (emptyFlatbed) {
          const loadTires = this.wywrotMachine.tiresRemaining > 0;
          if (loadTires) {
            this.wywrotMachine.tiresRemaining -= 1;
            emptyFlatbed.cargo = 'OPONY_MASZYNY';
            emptyFlatbed.code = 'OP';
            this.orders.push({
              id: `ord_wywrot_op_${Math.floor(this.elapsedSec)}_${Math.floor(Math.random() * 999)}`,
              source: 'WYWROT',
              title: `Wydawka W: wywieź ściągnięte opony (${this.wywrotMachine.label}) → Szyb S`,
              cargo: 'OPONY_MASZYNY',
              count: 1,
              completed: 0,
              fromZone: 'W',
              toZone: 'S',
              triggerAtSec: this.elapsedSec,
              status: 'ACTIVE',
              reward: 115,
            });
            this.stats.ordersTotal = this.orders.length;
            this.pushRadio(
              'Wywrot',
              `Opony z ${this.wywrotMachine.label} załadowane na platformę na W — zabierz je na Szyb S!`,
              'ok'
            );
          } else if (this.wywrotMachine.partsRemaining > 0) {
            this.wywrotMachine.partsRemaining -= 1;
            emptyFlatbed.cargo = 'CZESCI_MASZYNY';
            emptyFlatbed.code = 'CM';
            this.orders.push({
              id: `ord_wywrot_cm_${Math.floor(this.elapsedSec)}_${Math.floor(Math.random() * 999)}`,
              source: 'WYWROT',
              title: `Wydawka W: wywieź pocięte części (${this.wywrotMachine.label}) → Szyb S`,
              cargo: 'CZESCI_MASZYNY',
              count: 1,
              completed: 0,
              fromZone: 'W',
              toZone: 'S',
              triggerAtSec: this.elapsedSec,
              status: 'ACTIVE',
              reward: 135,
            });
            this.stats.ordersTotal = this.orders.length;
            this.pushRadio(
              'Wywrot',
              `Pocięte części ${this.wywrotMachine.label} załadowane na platformę na W — wywieź na Szyb S!`,
              'ok'
            );
          }

          mineAudio.playCouple();

          if (this.wywrotMachine.tiresRemaining <= 0 && this.wywrotMachine.partsRemaining <= 0) {
            this.wywrotMachine.active = false;
            this.wywrotMachine.stage = 'IDLE';
            this.wywrotMachine.progress = 0;
            this.stats.machinesUnloaded += 1;
            this.stats.earnedBudget += 90;
            this.progress.budget += 90;
            mineAudio.playSuccess();
            this.pushRadio(
              'Wywrot',
              `${this.wywrotMachine.label} rozebrana do czysta! Premia za obsługę kanału +90 zł.`,
              'ok'
            );
          } else {
            this.wywrotMachine.stage = 'CUTTING';
            this.wywrotMachine.progress = 0;
          }
          this.emitHud();
        } else if (!this.wywrotMachine.notifiedWait) {
          this.wywrotMachine.notifiedWait = true;
          const what = this.wywrotMachine.tiresRemaining > 0 ? 'ściągnięte opony' : 'pocięte części';
          this.pushRadio(
            'Wywrot',
            `Wydawka W: mamy gotowe ${what} (${this.wywrotMachine.label}) — podstaw pustą platformę na tor W!`,
            'urgent'
          );
          this.emitHud();
        }
      }
    }

    // === 1. Narastanie pyłu na rozjazdach od szybu S do Wydawki W i w górę do R4–R5 ===
    for (const sid of DUSTY_SWITCH_IDS) {
      const sw = this.switches[sid];
      if (sw && sw.dust < 100) {
        sw.dust = Math.min(100, sw.dust + dt * 0.09);
      }
    }

    // === 2. Dobudówka Komory Paliw (KP) — paliwiak wjeżdża łukiem zza prawej krawędzi mapy, tankuje i łukiem wyjeżdża (bez wchodzenia na tory!) ===
    const evalQuad = (
      p0: { x: number; y: number },
      cp: { x: number; y: number },
      p1: { x: number; y: number },
      t: number
    ) => {
      const u = 1 - t;
      const x = u * u * p0.x + 2 * u * t * cp.x + t * t * p1.x;
      const y = u * u * p0.y + 2 * u * t * cp.y + t * t * p1.y;
      const dx = 2 * u * (cp.x - p0.x) + 2 * t * (p1.x - cp.x);
      const dy = 2 * u * (cp.y - p0.y) + 2 * t * (p1.y - cp.y);
      return { x, y, angle: Math.atan2(dy, dx) };
    };

    if (this.kpStation.phase === 'IDLE' && this.elapsedSec >= this.kpStation.nextArrivalSec) {
      const kpMachines = ['Paliwiak G1', 'Paliwiak C7', 'Paliwiak GA', 'Paliwiak GW', 'Paliwiak T2'];
      this.kpStation.active = true;
      this.kpStation.phase = 'APPROACHING';
      this.kpStation.pathT = 0;
      this.kpStation.label = kpMachines[Math.floor(Math.random() * kpMachines.length)];
      this.kpStation.progress = 0;
    }
    if (this.kpStation.phase === 'APPROACHING') {
      this.kpStation.pathT = Math.min(1, this.kpStation.pathT + dt * 0.34);
      const pt = evalQuad({ x: 1136, y: 632 }, { x: 1052, y: 646 }, { x: 1052, y: 724 }, this.kpStation.pathT);
      this.kpStation.truckX = pt.x;
      this.kpStation.truckY = pt.y;
      this.kpStation.truckAngle = pt.angle;
      if (this.kpStation.pathT >= 1) {
        this.kpStation.truckX = 1052;
        this.kpStation.truckY = 724;
        this.kpStation.truckAngle = Math.PI / 2;
        this.kpStation.phase = 'FUELING';
      }
    } else if (this.kpStation.phase === 'FUELING') {
      this.kpStation.progress += dt * 9.5;
      if (this.kpStation.progress >= 100) {
        this.kpStation.progress = 100;
        this.kpStation.phase = 'LEAVING';
        this.kpStation.pathT = 0;
        this.kpStation.tankerUsesOnSide += 1;
        const sideEdge = this.kpStation.activeSide === 1 ? 'e_kp_1_bay' : 'e_kp_2_bay';
        const fullFuelOnSide = this.cars
          .filter((c) => !c.coupledToLoco && c.edgeId === sideEdge && c.cargo === 'PALIWO_PELNE')
          .sort((a, b) => a.dist - b.dist);
        if (this.kpStation.tankerUsesOnSide >= 3) {
          this.kpStation.tankerUsesOnSide = 0;
          if (fullFuelOnSide.length > 0) {
            fullFuelOnSide[0].cargo = 'PALIWO_PUSTE';
            fullFuelOnSide[0].code = 'CP';
            this.pushRadio(
              'Komora Paliw',
              `Po 3 paliwiakach opróżniono cysternę na KP Tor ${this.kpStation.activeSide} — gotowa do wyciągnięcia na Szyb S.`,
              'normal'
            );
            this.emitHud();
          } else {
            this.kpStation.activeSide = this.kpStation.activeSide === 1 ? 2 : 1;
          }
        }
      }
    } else if (this.kpStation.phase === 'LEAVING') {
      this.kpStation.pathT = Math.min(1, this.kpStation.pathT + dt * 0.36);
      const pt = evalQuad({ x: 1052, y: 724 }, { x: 1052, y: 794 }, { x: 1136, y: 806 }, this.kpStation.pathT);
      this.kpStation.truckX = pt.x;
      this.kpStation.truckY = pt.y;
      this.kpStation.truckAngle = pt.angle;
      if (this.kpStation.pathT >= 1) {
        this.kpStation.active = false;
        this.kpStation.phase = 'IDLE';
        this.kpStation.progress = 0;
        this.kpStation.nextArrivalSec = this.elapsedSec + 18 + Math.random() * 14;
      }
    }

    // === 2b. Droga od ODDZIAŁ/PRZEJAZD do rampy Firma (F) — Landy podjeżdżające po kontenery (postęp 0..1) ===
    if (this.fRampLand.phase === 'IDLE' && this.elapsedSec >= this.fRampLand.nextArrivalSec) {
      this.fRampLand.active = true;
      this.fRampLand.phase = 'APPROACHING';
      this.fRampLand.x = 0;
      this.fRampLand.y = 620;
      this.fRampLand.progress = 0;
    }
    if (this.fRampLand.phase === 'APPROACHING') {
      this.fRampLand.x = Math.min(1, this.fRampLand.x + dt * 0.2);
      if (this.fRampLand.x >= 1) {
        this.fRampLand.x = 1;
        this.fRampLand.phase = 'LOADING';
      }
    } else if (this.fRampLand.phase === 'LOADING') {
      this.fRampLand.progress += dt * 11;
      if (this.fRampLand.progress >= 100) {
        this.fRampLand.progress = 100;
        this.fRampLand.phase = 'LEAVING';
      }
    } else if (this.fRampLand.phase === 'LEAVING') {
      this.fRampLand.x = Math.max(0, this.fRampLand.x - dt * 0.22);
      if (this.fRampLand.x <= 0) {
        this.fRampLand.active = false;
        this.fRampLand.phase = 'IDLE';
        this.fRampLand.progress = 0;
        this.fRampLand.nextArrivalSec = this.elapsedSec + 20 + Math.random() * 16;
      }
    }

    // 3. Maszyna podjeżdżająca po drodze od oddziału pod suwnicę K — TYLKO gdy dany materiał jest faktycznie na torach i oddział zadzwoni!
    if (this.kCrane.phase === 'IDLE' && this.elapsedSec >= this.kCrane.nextArrivalSec) {
      const excludedForK = new Set<CargoType>([
        'PUSTY',
        'PALIWO_PELNE',
        'PALIWO_PUSTE',
        'OLEJ_SILNIKOWY',
        'OLEJ_HV',
        'MW',
        'KONTENER_F',
        'LADUNEK_P',
        'MASZYNA_WYWROT',
        'OPONY_C',
        'CZESCI_MASZYNY',
        'OPONY_MASZYNY',
        'WOZ_RZAPIE_PELNY',
        'WOZ_RZAPIE_PUSTY',
      ]);
      const availableKCars = this.cars.filter(
        (c) => !excludedForK.has(c.cargo) && !c.alreadyStored
      );
      if (availableKCars.length === 0) {
        // Brak materiału na dole dla Kołyski — oddziały nie przyjeżdżają na darmo!
        this.kCrane.nextArrivalSec = this.elapsedSec + 10;
      } else {
        const targetCar = availableKCars[Math.floor(Math.random() * availableKCars.length)];
        const cargo = targetCar.cargo;
        const dept = targetCar.department || (cargo === 'ZWIR' ? 'SKKT' : cargo === 'PIACH' ? 'KPAP' : 'G1');
        const prefersLoader =
          cargo === 'OBUDOWY_BLACHY' ||
          cargo === 'OBUDOWY' ||
          cargo === 'ROLKI' ||
          cargo === 'KOSTKA_BETON' ||
          cargo === 'PIACH';
        const vehicle: 'loader' | 'truck' = prefersLoader ? 'loader' : 'truck';
        const label =
          vehicle === 'loader'
            ? `Ładowarka ŁK (${dept})`
            : `Wóz oddziałowy (${dept})`;

        this.kCrane.active = true;
        this.kCrane.phase = 'APPROACHING';
        this.kCrane.vehicleType = vehicle;
        this.kCrane.department = dept;
        this.kCrane.label = label;
        this.kCrane.cargoWanted = cargo;
        this.kCrane.vehicleX = 0; // postęp drogi 0..1 od strony oddziału
        this.kCrane.trolleyY = 188;
        this.kCrane.progress = 0;
        this.kCrane.notified = false;

        // Najpierw telefon / zgłoszenie z oddziału przed przyjazdem pod Kołyskę!
        this.pushRadio(
          'System',
          `Oddział ${dept}: dzwonimy po ${CARGO_CATALOG[cargo].shortLabel} — widzimy, że jest na stanie. Wysyłamy ${label} pod suwnicę Kołyski (K)!`,
          'urgent'
        );
        this.emitHud();
      }
    }
    if (this.kCrane.phase === 'APPROACHING') {
      this.kCrane.vehicleX = Math.min(1, this.kCrane.vehicleX + dt * 0.28);
      if (this.kCrane.vehicleX >= 1) {
        this.kCrane.vehicleX = 1;
        this.kCrane.phase = 'WAITING';
        if (!this.kCrane.notified) {
          this.kCrane.notified = true;
          this.pushRadio(
            'System',
            `${this.kCrane.label} podjechała od strony oddziału pod suwnicę Kołyski (K)! Przywieź ${CARGO_CATALOG[this.kCrane.cargoWanted].shortLabel} na tor K — konwojent przeładowuje w prawo do ${
              this.kCrane.vehicleType === 'loader' ? 'łyżki' : 'paki'
            }.`,
            'urgent'
          );
          this.emitHud();
        }
      }
    } else if (this.kCrane.phase === 'WAITING' || this.kCrane.phase === 'LOADING') {
      // Sprawdzamy, czy wagon z potrzebnym materiałem (albo dowolnym ładunkiem M) stoi pod suwnicą na torze K
      const carAtK = this.cars.find(
        (c) =>
          (c.edgeId === 'e_k_tail' || c.edgeId === 'e_15_to_k') &&
          c.cargo !== 'PUSTY' &&
          c.cargo !== 'WOZ_RZAPIE_PUSTY' &&
          c.cargo !== 'WOZ_RZAPIE_PELNY' &&
          (!c.coupledToLoco || Math.abs(this.loco.speed) < 6)
      );
      if (carAtK) {
        this.kCrane.phase = 'LOADING';
        this.kCrane.progress = Math.min(100, this.kCrane.progress + dt * 16);
        const isBulkPour = carAtK.cargo === 'ZWIR' || carAtK.cargo === 'PIACH';
        if (isBulkPour) {
          // Kiprowanie / wysypywanie żwiru lub piachu prosto do łyżki ŁK albo na pakę wozu!
          this.kCrane.trolleyY = 188 + Math.min(58, (this.kCrane.progress / 100) * 58);
          if (Math.random() < dt * 28) {
            this.particles.push({
              x: 244 + (Math.random() - 0.5) * 10,
              y: 208 + (Math.random() - 0.5) * 6,
              vx: (Math.random() - 0.5) * 16,
              vy: 36 + Math.random() * 24,
              life: 0,
              maxLife: 0.7 + Math.random() * 0.3,
              size: 2.2 + Math.random() * 1.6,
              color: carAtK.cargo === 'ZWIR' ? (Math.random() < 0.5 ? '#94a3b8' : '#cbd5e1') : '#fde68a',
              kind: 'dust',
            });
          }
          this.konwojent.statusText = `Kipruje ${CARGO_CATALOG[carAtK.cargo].shortLabel} na K (${Math.round(
            this.kCrane.progress
          )}%)`;
        } else {
          // Ruch wózka suwnicy z toru K (x=188) nad stanowisko z drogi (x=246) i z powrotem!
          const cyc = (this.kCrane.progress / 100) * Math.PI * 4;
          const frac = (1 - Math.cos(cyc)) * 0.5;
          this.kCrane.trolleyY = 188 + frac * 58;
          this.konwojent.statusText = `Operuje suwnicą K (${Math.round(this.kCrane.progress)}%)`;
        }
        if (this.kCrane.progress >= 100) {
          this.kCrane.phase = 'LEAVING';
          this.kCrane.trolleyY = 188;
          carAtK.cargo = 'PUSTY';
          carAtK.code = 'WP';
          carAtK.department = undefined;
          this.disbursedCount += 1;
          this.stats.earnedBudget += 125;
          this.progress.budget += 125;
          mineAudio.playSuccess();
          this.pushRadio(
            'Konwojent',
            `Suwnica K: załadowano ${this.kCrane.label} do ${
              this.kCrane.vehicleType === 'loader' ? 'łyżki' : 'paki'
            }! (+125 zł, wagon pusty)`,
            'ok'
          );
          this.emitHud();
        }
      } else {
        this.kCrane.phase = 'WAITING';
        this.kCrane.trolleyY += (188 - this.kCrane.trolleyY) * Math.min(1, dt * 4);
      }
    } else if (this.kCrane.phase === 'LEAVING') {
      this.kCrane.vehicleX = Math.max(0, this.kCrane.vehicleX - dt * 0.32);
      if (this.kCrane.vehicleX <= 0) {
        this.kCrane.active = false;
        this.kCrane.phase = 'IDLE';
        this.kCrane.progress = 0;
        this.kCrane.nextArrivalSec = this.elapsedSec + 28 + Math.random() * 20;
      }
    }

    // === 3. Oddział Rząpie (R, rozjazd 7) — 4 dedykowane wozy: R → WR (losowo: tylko wyciągnięcie albo pełny cykl R→WR→R!) ===
    if (!this.rzapActive && this.elapsedSec >= this.nextRzapEventSec) {
      this.rzapActive = true;
      this.rzapReturnRequired = true; // stały podziemny obieg R ↔ WR — wozy nie wyjeżdżają do góry!
      this.wrTipTimer = 0;
      this.nextRzapEventSec = this.elapsedSec + 240;
      const rEdge = getEdge('e_7_to_r');
      for (let idx = 0; idx < 4; idx++) {
        this.spawnCar('e_7_to_r', Math.max(24, rEdge.length - 12 - idx * 22), 'WOZ_RZAPIE_PELNY', 'R', 'R');
      }
      this.orders.push({
        id: `ord_rzap_out_${Math.floor(this.elapsedSec)}`,
        source: 'SZYB',
        title: this.rzapReturnRequired
          ? 'Rząpie (R): wyciągnij 4 wozy → wywrot WR → odstaw do R'
          : 'Rząpie (R): wyciągnij 4 wozy na wywrot WR (tylko wyciąganie)',
        cargo: 'WOZ_RZAPIE_PELNY',
        department: 'R',
        count: 4,
        completed: 0,
        fromZone: 'R',
        toZone: 'WR',
        triggerAtSec: this.elapsedSec,
        status: 'ACTIVE',
        reward: 150,
      });
      this.stats.ordersTotal = this.orders.length;
      this.pushRadio(
        'System',
        this.rzapReturnRequired
          ? 'Telefon z Rząpia (R): 4 wozy pełne! Wyciągnij na wywrot WR (kiprowanie 1-2-3-4), a potem wkładamy z powrotem do R.'
          : 'Telefon z Rząpia (R): tym razem tylko wyciągamy 4 pełne wozy na wywrot WR (bez powrotu).',
        'urgent'
      );
      this.emitHud();
    }

    // Sekwencyjne kiprowanie wozów Rząpia na wywrocie WR (jeden, drugi, trzeci, czwarty!)
    const wrCars = this.cars
      .filter(
        (c) =>
          c.cargo === 'WOZ_RZAPIE_PELNY' &&
          c.edgeId === 'e_13_to_wr' &&
          (!c.coupledToLoco || Math.abs(this.loco.speed) < 5)
      )
      .sort((a, b) => a.worldX - b.worldX);
    if (wrCars.length > 0) {
      this.wrTipTimer += dt;
      if (this.wrTipTimer >= 1.35) {
        this.wrTipTimer = 0;
        const wc = wrCars[0];
        this.spawnSparks(wc.worldX, wc.worldY, 6, '#a8a29e');
        if (this.rzapReturnRequired) {
          wc.cargo = 'WOZ_RZAPIE_PUSTY';
          wc.code = 'RP';
        } else {
          this.cars = this.cars.filter((c) => c.id !== wc.id);
        }
        const rzapOutOrd = this.orders.find((o) => o.cargo === 'WOZ_RZAPIE_PELNY' && o.status === 'ACTIVE');
        if (rzapOutOrd) {
          rzapOutOrd.completed = Math.min(rzapOutOrd.count, rzapOutOrd.completed + 1);
          if (rzapOutOrd.completed >= rzapOutOrd.count) {
            rzapOutOrd.status = 'DONE';
            this.stats.ordersDone += 1;
            this.stats.earnedBudget += rzapOutOrd.reward;
            this.progress.budget += rzapOutOrd.reward;
            mineAudio.playSuccess();
            if (this.rzapReturnRequired) {
              this.orders.push({
                id: `ord_rzap_in_${Math.floor(this.elapsedSec)}`,
                source: 'SZYB',
                title: 'Rząpie (R): wepchnij 4 puste wozy z powrotem do R',
                cargo: 'WOZ_RZAPIE_PUSTY',
                department: 'R',
                count: 4,
                completed: 0,
                fromZone: 'WR',
                toZone: 'R',
                triggerAtSec: this.elapsedSec,
                status: 'ACTIVE',
                reward: 140,
              });
              this.stats.ordersTotal = this.orders.length;
              this.pushRadio(
                'System',
                'Wywrot WR: wszystkie 4 wozy wykiprowane (1-2-3-4)! Odwieź i wepchnij je z powrotem do Rząpia (R).',
                'ok'
              );
            } else {
              this.rzapActive = false;
              this.pushRadio(
                'System',
                'Wywrot WR: wszystkie 4 wozy Rząpia wykiprowane i odebrane (+150 zł)!',
                'ok'
              );
            }
          }
        }
        this.emitHud();
      }
    } else {
      this.wrTipTimer = 0;
    }
  }

  private updateZonesAndDeliveries(dt: number): void {
    // Tankowanie samej lokomotywy LDS w Komorze Paliw (KP)
    const inKp = ZONE_MAP.KP.edges.includes(this.loco.edgeId) && Math.abs(this.loco.speed) < 6;
    if (inKp && this.loco.fuel < this.loco.maxFuel) {
      this.refueling = true;
      this.loco.fuel = Math.min(this.loco.maxFuel, this.loco.fuel + dt * 22);
    } else {
      this.refueling = false;
    }

    // Sprawdzanie dostarczonych wagonów (zarówno odpiętych, jak i zatrzymanych z LDS w strefie)
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      const locoStill = Math.abs(this.loco.speed) < 5;
      const inOrderZone = this.findMatchingOrder(car);
      if (!inOrderZone) {
        delete this.pendingZoneTimers[car.id];
        continue;
      }
      if (!car.coupledToLoco || locoStill) {
        this.pendingZoneTimers[car.id] = (this.pendingZoneTimers[car.id] || 0) + dt;
        if (this.pendingZoneTimers[car.id] >= 1.2) {
          this.completeDelivery(car, inOrderZone);
          delete this.pendingZoneTimers[car.id];
        }
      }
    }
  }

  private findMatchingOrder(car: RailCar): ShiftOrder | null {
    for (const ord of this.orders) {
      if (ord.status !== 'ACTIVE') continue;
      const zone = ZONE_MAP[ord.toZone];
      if (!zone) continue;
      // Puste jednostki oraz części/opony z Wydawki na szyb S zdajemy od góry/lewej strony (e_s_shaft_in)
      if (ord.toZone === 'S') {
        if (ord.cargo === car.cargo && car.edgeId === 'e_s_shaft_in') {
          return ord;
        }
        continue;
      }
      if (ord.toZone === 'KP' && car.alreadyStored) {
        continue;
      }
      if (ord.cargo === car.cargo && zone.edges.includes(car.edgeId)) {
        return ord;
      }
    }
    return null;
  }

  private completeDelivery(car: RailCar, ord: ShiftOrder): void {
    // W Komorze Paliw (KP) wstawiona pełna cysterna ZOSTAJE na torze (nie znika!) i jest gotowa do tankowania.
    // Na Wydawce (W) opony dla mechanicznych (OPONY_C) są rozładowywane przez załogę i platforma zostaje PUSTA!
    const keepInKp = ord.toZone === 'KP';
    const unloadAtW = ord.toZone === 'W' && car.cargo === 'OPONY_C';
    const wasFrontCoupled = car.coupledToLoco && car.slotIndex < 0;
    const lostFrontGap = wasFrontCoupled
      ? car.slotIndex === -1 && this.getFrontCoupledCars().length === 1
        ? LOCO_CAR_SPACING
        : CAR_SPACING
      : 0;
    if (keepInKp) {
      car.coupledToLoco = false;
      car.slotIndex = 0;
      car.rollSpeed = 0;
      car.alreadyStored = true;
    } else if (unloadAtW) {
      car.cargo = 'PUSTY';
      car.code = 'WW';
      car.department = undefined;
    } else {
      // Usuń wagon z torowiska (wyjechał szybem, wszedł do KMW/R lub został rozładowany na strefie!)
      this.cars = this.cars.filter((c) => c.id !== car.id);
    }
    if (wasFrontCoupled) {
      this.spineLeadS = Math.max(0, this.spineLeadS - lostFrontGap);
    }
    this.renumberCoupledSlots();
    this.applySpinePositions();
    this.pruneSpine();

    ord.completed += 1;
    this.stats.carsDelivered += 1;
    this.disbursedCount += 1;
    if (ord.source === 'KP') this.stats.fuelExchanged += 1;

    if (ord.completed >= ord.count) {
      ord.status = 'DONE';
      this.stats.ordersDone += 1;
      const penalty = car.damagedLoad ? 35 : 0;
      const earned = Math.max(40, ord.reward - penalty);
      this.stats.earnedBudget += earned;
      this.progress.budget += earned;
      mineAudio.playSuccess();
      const kmwMsg =
        ord.toZone === 'KMW'
          ? `Kontener MW wciągnięty do komory KMW (+${earned} zł) — możesz wyjeżdżać!`
          : ord.toZone === 'R'
          ? `Wozy Rząpia (R) przyjęte z powrotem do komory (+${earned} zł) — możesz wyjeżdżać!`
          : `Odebrano ${CARGO_CATALOG[car.cargo].shortLabel} na ${ord.toZone} (+${earned} zł)${
              penalty > 0 ? ' — ubytek po rozsypaniu.' : '.'
            }`;
      if (ord.toZone === 'R') {
        this.rzapActive = false;
      }
      this.pushRadio(
        ord.source === 'KP' ? 'Komora Paliw' : ord.toZone === 'KMW' || ord.toZone === 'R' ? 'System' : 'Szybowy',
        kmwMsg,
        'ok'
      );
      this.spawnSparks(car.worldX, car.worldY, 10, '#10b981');
    }
    this.emitHud();
  }

  private spawnSparks(x: number, y: number, count: number, color: string): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 16 + Math.random() * 44;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.35,
        size: 2,
        color,
        kind: 'spark',
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'spark') {
        p.vx *= 0.94;
        p.vy *= 0.94;
      }
    }
  }

  private finishShift(): void {
    if (!this.logbookEnabled) {
      mineAudio.playShaftBell();
      this.finalizeShiftSummary();
      return;
    }
    // Na koniec zmiany najpierw podpisujemy zdanie sprawnej maszyny w Książce Pracy Maszyny
    this.phase = 'LOGBOOK_END';
    mineAudio.updateEngine(0, false);
    mineAudio.playShaftBell();
    this.emitHud();
  }

  private finalizeShiftSummary(): void {
    this.phase = 'SHIFT_SUMMARY';
    mineAudio.updateEngine(0, false);

    // Bonus za dobrą zmianę
    const bonus = Math.max(0, this.stats.ordersDone * 25 - this.stats.switchFaults * 20 - this.stats.spills * 15);
    this.progress.budget += bonus;
    this.stats.earnedBudget += bonus;
    this.progress.bestScore = Math.max(this.progress.bestScore, this.stats.earnedBudget);
    this.progress.history.unshift({
      shiftNumber: this.progress.shiftNumber,
      durationMin: this.selectedDurationMin,
      ordersDone: this.stats.ordersDone,
      ordersTotal: this.stats.ordersTotal,
      spills: this.stats.spills,
      faults: this.stats.switchFaults,
      earned: this.stats.earnedBudget,
      dateStr: new Date().toLocaleDateString('pl-PL'),
    });
    this.progress.history = this.progress.history.slice(0, 12);
    this.progress.shiftNumber += 1;
    saveProgress(this.progress);
    this.emitHud();
  }

  public getHudSnapshot(): HudSnapshot {
    const zoneCounts: Record<ZoneId, number> = {
      M: 0,
      KMW: 0,
      F: 0,
      P: 0,
      W: 0,
      S: 0,
      KP: 0,
      Z: 0,
      R: 0,
      WR: 0,
    };
    for (const c of this.cars) {
      const e = getEdge(c.edgeId);
      if (e.zone) zoneCounts[e.zone] += 1;
    }

    const initialTrackSummary: { zone: ZoneId; label: string; count: number }[] = [
      { zone: 'S', label: 'Szyb S (czeka)', count: zoneCounts.S },
      { zone: 'KP', label: 'Komora Paliw KP', count: zoneCounts.KP },
      { zone: 'F', label: 'Firma F (bocznica)', count: zoneCounts.F },
      { zone: 'M', label: 'Materiały M / KMW', count: zoneCounts.M + zoneCounts.KMW },
    ];

    return {
      phase: this.phase,
      elapsedSec: this.elapsedSec,
      durationSec: this.durationSec,
      shiftClockStr: this.getShiftClockStr(),
      peopleTransportActive: this.isPeopleTransportActive(),
      operatorSignature: this.progress.operatorSignature || '',
      logbookEnabled: this.logbookEnabled,
      previousShifts: [...this.previousShifts],
      shiftNumber: this.progress.shiftNumber,
      budget: this.progress.budget,
      notch: this.loco.notch,
      speedKmh: Math.round((Math.abs(this.loco.speed) / 64) * 18),
      derailed: !!this.loco.derailed,
      fuel: this.loco.fuel,
      maxFuel: this.loco.maxFuel,
      coupledCars: this.getCoupledCars().map((c) => ({
        id: c.id,
        code: c.code,
        cargo: c.cargo,
        damagedLoad: c.damagedLoad,
      })),
      konwojentStatus: this.konwojent.statusText,
      konwojentBusy: this.konwojent.task.type !== 'IDLE',
      operatorInLoco: this.operator.inLoco,
      operatorCabSide: this.operator.cabSide,
      operatorStatus: this.operator.statusText,
      orders: this.orders.map((o) => ({ ...o })),
      radioLog: this.radioLog.slice(0, 14),
      wywrotMachine: { ...this.wywrotMachine },
      faultMessage: this.loco.faultMessage,
      refueling: this.refueling,
      muted: mineAudio.isMuted(),
      stats: { ...this.stats },
      trackConditions: { ...this.trackConditions },
      switchInfo: SWITCH_DEFS.map((def) => {
        const s = this.switches[def.id];
        return {
          id: def.id,
          label: def.label,
          resistance: s.resistance,
          dust: Math.round(s.dust),
          state: s.state,
          locked: s.locked,
          pullsDone: s.pullsDone,
          upgradeCost: def.upgradeCost,
        };
      }),
      unlockedLamps: [...this.progress.unlockedLamps],
      konwojentLevel: this.progress.konwojentLevel,
      locoTankLevel: this.progress.locoTankLevel,
      winchLevel: this.progress.winchLevel,
      pusherInLevel: this.progress.pusherInLevel,
      cageLevel: this.progress.cageLevel,
      pusherOutLevel: this.progress.pusherOutLevel,
      winchActive: this.winchActive,
      gateOpen: this.gateOpen,
      gateReady: this.gateReady,
      kpGate1Open: this.kpGateOpen.kp_gate_1,
      kpGate2Open: this.kpGateOpen.kp_gate_2,
      crossingOpen: this.crossingOpen,
      initialTrackSummary,
      materialLog: this.materialLog.slice(0, 40),
      disbursedCount: this.disbursedCount,
      stockSummary: Array.from(
        this.cars.reduce((acc, c) => {
          const entry = acc.get(c.cargo) || { cargo: c.cargo, count: 0, departments: new Set<string>() };
          entry.count += 1;
          if (c.department) entry.departments.add(c.department);
          acc.set(c.cargo, entry);
          return acc;
        }, new Map<CargoType, { cargo: CargoType; count: number; departments: Set<string> }>())
      )
        .map(([, v]) => ({ cargo: v.cargo, count: v.count, departments: Array.from(v.departments) }))
        .sort((a, b) => b.count - a.count),
      shaftQueueCount: this.shaftQueue.length,
      chainMode: this.chainMode,
      chainCarId: this.chainCarId,
      chainFineRisk: Math.round(this.chainFineRisk),
      selectedDurationMin: this.selectedDurationMin,
      history: [...this.progress.history],
      bestScore: this.progress.bestScore,
    };
  }

  public emitHud(): void {
    this.onHudUpdate(this.getHudSnapshot());
  }
}
