import { mineAudio } from './audio';
import { CARGO_CATALOG } from './data/cargoCatalog';
import {
  BAKED_EDGES,
  CROSSING_BARRIERS,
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
  Konwojent,
  Locomotive,
  MachineAtWywrot,
  Operator,
  Particle,
  PersistentProgress,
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

export class MineGameEngine {
  public phase: GamePhase = 'TITLE_MENU';
  public progress: PersistentProgress;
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
    cargoNeeded: 'ROZLADUNEK',
    progress: 0,
    waitingSec: 0,
    maxWaitSec: 120,
  };
  public refueling = false;
  public shakeAmount = 0;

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
    if (MAP_BUILD_MODE) {
      this.phase = 'PLAYING';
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
      };
    }
    return out;
  }

  private spawnCar(edgeId: string, dist: number, cargo: CargoType, codePrefix = 'W'): RailCar {
    const e = getEdge(edgeId);
    const d = Math.max(8, Math.min(e.length - 8, dist));
    const s = sampleEdge(edgeId, d);
    const car: RailCar = {
      id: `car_${this.carSeq}`,
      code: `${codePrefix}-${String(this.carSeq).padStart(2, '0')}`,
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
    this.gateOpen = true;
    this.gateReady = true;
    this.gateAnim = 1;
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
    this.nextWywrotEventSec = 105;
    this.nextSzybSpawnCheck = 10;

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
    // 1. Pusta cysterna czeka na wyciągnięcie w KP Tor 2
    this.spawnCar('e_kp_2_bay', getEdge('e_kp_2_bay').length * 0.48, 'PALIWO_PUSTE', 'CP');
    // 2. Nowe materiały zjeżdżają WYŁĄCZNIE od dołu szybu S (tor wyjazdowy e_s_shaft_out)
    this.spawnCar('e_s_shaft_out', 92, 'PALIWO_PELNE', 'CF');
    this.spawnCar('e_s_shaft_out', 118, 'OBUDOWY', 'MO');
    // 3. Pusty wóz na bocznicy F do wywiezienia
    this.spawnCar('e_f_mid', getEdge('e_f_mid').length * 0.45, 'PUSTY', 'WF');
    // 4. Puste jednostki oczekują po lewej/górnej stronie przed bramą do szybu S
    this.spawnCar('e_s_left_1', getEdge('e_s_left_1').length * 0.80, 'PUSTY', 'WP');
    this.spawnCar('e_s_left_1', getEdge('e_s_left_1').length * 0.52, 'PUSTY', 'WP');

    // Maszyna na wywrocie W na start nieobecna
    this.wywrotMachine = {
      active: false,
      label: 'Cisza na wywrocie',
      cargoNeeded: 'ROZLADUNEK',
      progress: 0,
      waitingSec: 0,
      maxWaitSec: 120,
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
        title: 'Dostarcz obudowy górnicze z S → M',
        cargo: 'OBUDOWY',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'M',
        triggerAtSec: 0,
        status: 'ACTIVE',
        reward: 100,
      },
      {
        id: 'ord_f_kont',
        source: 'SZYB',
        title: 'Zjazd z S: kontener dla Firmy (F)',
        cargo: 'KONTENER_F',
        count: 1,
        completed: 0,
        fromZone: 'S',
        toZone: 'F',
        triggerAtSec: 40,
        status: 'SCHEDULED',
        reward: 125,
      },
      {
        id: 'ord_mw',
        source: 'SZYB',
        title: 'Zjazd z S: kontener MW → KMW (przy M)',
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

  public startShift(): void {
    mineAudio.unlock();
    if (this.phase === 'TITLE_MENU') {
      this.setupWorldForShift();
    }
    this.phase = 'PLAYING';
    mineAudio.playShaftBell();
    this.pushRadio('Szybowy', 'Zmiana rozpoczęta. Szerokości na torach!', 'ok');
    this.emitHud();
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

  public setNotch(n: -2 | -1 | 0 | 1 | 2): void {
    mineAudio.unlock();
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
    const next = Math.max(-2, Math.min(2, this.loco.notch + delta)) as -2 | -1 | 0 | 1 | 2;
    this.setNotch(next);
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
    const isStiff = sw.resistance > 1;
    sw.pullsDone += 1;

    if (sw.pullsDone < sw.resistance) {
      mineAudio.playSwitchClick(true, false);
      this.spawnSparks(node.x, node.y, 4, '#f59e0b');
      this.shakeAmount = Math.max(this.shakeAmount, 1.5);
      this.konwojent.statusText = `Szarpie ${def.label} (${sw.pullsDone}/${sw.resistance}) — klikaj dalej!`;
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

  public commandCarAction(carId: string): void {
    mineAudio.unlock();
    const car = this.cars.find((c) => c.id === carId);
    if (!car) return;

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

  public commandUncoupleById(carId: string): void {
    const car = this.cars.find((c) => c.id === carId);
    if (!car || !car.coupledToLoco) return;
    this.commandCarAction(carId);
  }

  public commandToggleGate(): void {
    mineAudio.unlock();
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
      this.loco.fuel <= 0 || !hasOperator
        ? 0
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
        : 0;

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

    // Automatyczne otwarcie bramy przez sygnalistę o wyznaczonej godzinie
    if (!this.gateReady && this.elapsedSec >= SHAFT_GATE.openWindowSec) {
      this.gateReady = true;
      if (!this.gateOpen) {
        this.gateOpen = true;
        mineAudio.playShaftBell();
        this.pushRadio(
          'Szybowy',
          'Wybiła godzina wysyłki! Otworzyłem bramę przed szybem S — podepchnij puste, odbiorę je pojedynczo.',
          'ok'
        );
      } else {
        this.pushRadio(
          'Szybowy',
          'Okno wysyłki pustych aktywne — szyb S odbiera puste jednostki pojedynczo.',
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
      if (c.cargo !== 'PUSTY' && c.cargo !== 'PALIWO_PUSTE') return false;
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
            const created = this.spawnCar('e_s_shaft_out', 2, incoming.cargo, incoming.code);
            this.shaftPushOutCarId = created.id;
            mineAudio.playShaftBell();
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
    // Aktywacja zaplanowanych zjazdów z szybu S → wstawiane do kolejki klatki 1-wozowej (zjeżdżają od dołu!)
    this.nextSzybSpawnCheck -= dt;
    if (this.nextSzybSpawnCheck <= 0) {
      this.nextSzybSpawnCheck = 2.0;
      for (const ord of this.orders) {
        if (ord.status === 'SCHEDULED' && this.elapsedSec >= ord.triggerAtSec) {
          if (ord.fromZone === 'S') {
            const alreadyQueued = this.shaftQueue.some((q) => q.orderId === ord.id);
            if (!alreadyQueued) {
              this.shaftQueue.push({
                cargo: ord.cargo,
                code: ord.cargo === 'MW' ? 'MW' : 'SZ',
                orderId: ord.id,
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

    // Losowe podjeżdżanie maszyn na wywrot (W)
    if (!this.wywrotMachine.active && this.elapsedSec >= this.nextWywrotEventSec) {
      this.nextWywrotEventSec = this.elapsedSec + 130 + Math.random() * 60;
      const machineNames = ['Ładowarka ŁK-1', 'Wóz odstawczy CB', 'Maszyna transportowa', 'Platforma wydawkowa'];
      const label = machineNames[Math.floor(Math.random() * machineNames.length)];
      this.wywrotMachine = {
        active: true,
        label,
        cargoNeeded: 'ROZLADUNEK',
        progress: 0,
        waitingSec: 0,
        maxWaitSec: 125,
      };
      this.orders.push({
        id: `ord_wywrot_${Math.floor(this.elapsedSec)}`,
        source: 'WYWROT',
        title: `Wywrot W: obsłuż ${label} (podjedź LDS)`,
        cargo: 'MASZYNA_WYWROT',
        count: 1,
        completed: 0,
        fromZone: 'W',
        toZone: 'W',
        triggerAtSec: this.elapsedSec,
        status: 'ACTIVE',
        reward: 130,
      });
      this.stats.ordersTotal = this.orders.length;
      this.pushRadio('Wywrot', `${label} podjechała na wywrot W — podjedź LDS do rozładunku!`, 'urgent');
      this.emitHud();
    }

    if (this.wywrotMachine.active) {
      this.wywrotMachine.waitingSec += dt;
      const locoAtW = ZONE_MAP.W.edges.includes(this.loco.edgeId) && Math.abs(this.loco.speed) < 8;
      if (locoAtW) {
        this.wywrotMachine.progress = Math.min(100, this.wywrotMachine.progress + dt * 28);
        if (this.wywrotMachine.progress >= 100) {
          this.wywrotMachine.active = false;
          this.stats.machinesUnloaded += 1;
          const activeW = this.orders.find((o) => o.source === 'WYWROT' && o.status === 'ACTIVE');
          if (activeW) {
            activeW.completed = 1;
            activeW.status = 'DONE';
            this.stats.ordersDone += 1;
            this.stats.earnedBudget += activeW.reward;
            this.progress.budget += activeW.reward;
          }
          mineAudio.playSuccess();
          this.pushRadio('Wywrot', 'Maszyna rozładowana i odjechała! (+130 zł)', 'ok');
          this.emitHud();
        }
      } else if (this.wywrotMachine.waitingSec >= this.wywrotMachine.maxWaitSec) {
        this.wywrotMachine.active = false;
        const activeW = this.orders.find((o) => o.source === 'WYWROT' && o.status === 'ACTIVE');
        if (activeW) activeW.status = 'MISSED';
        this.pushRadio('Wywrot', 'Maszyna nie doczekała się rozładunku i zjechała z kolejki.', 'urgent');
        this.emitHud();
      }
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
      if (ord.source === 'WYWROT') continue;
      const zone = ZONE_MAP[ord.toZone];
      if (!zone) continue;
      // Puste jednostki na szyb S zdajemy wyłącznie od góry/lewej strony (e_s_shaft_in)
      if (ord.toZone === 'S') {
        if (ord.cargo === car.cargo && car.edgeId === 'e_s_shaft_in') {
          return ord;
        }
        continue;
      }
      if (ord.cargo === car.cargo && zone.edges.includes(car.edgeId)) {
        return ord;
      }
    }
    return null;
  }

  private completeDelivery(car: RailCar, ord: ShiftOrder): void {
    // Usuń wagon z torowiska (wyjechał szybem lub został rozładowany na strefie!)
    const wasFrontCoupled = car.coupledToLoco && car.slotIndex < 0;
    const lostFrontGap = wasFrontCoupled
      ? car.slotIndex === -1 && this.getFrontCoupledCars().length === 1
        ? LOCO_CAR_SPACING
        : CAR_SPACING
      : 0;
    this.cars = this.cars.filter((c) => c.id !== car.id);
    if (wasFrontCoupled) {
      this.spineLeadS = Math.max(0, this.spineLeadS - lostFrontGap);
    }
    this.renumberCoupledSlots();
    this.applySpinePositions();
    this.pruneSpine();

    ord.completed += 1;
    this.stats.carsDelivered += 1;
    if (ord.source === 'KP') this.stats.fuelExchanged += 1;

    if (ord.completed >= ord.count) {
      ord.status = 'DONE';
      this.stats.ordersDone += 1;
      const penalty = car.damagedLoad ? 35 : 0;
      const earned = Math.max(40, ord.reward - penalty);
      this.stats.earnedBudget += earned;
      this.progress.budget += earned;
      mineAudio.playSuccess();
      this.pushRadio(
        ord.source === 'KP' ? 'Komora Paliw' : 'Szybowy',
        `Odebrano ${CARGO_CATALOG[car.cargo].shortLabel} na ${ord.toZone} (+${earned} zł)${
          penalty > 0 ? ' — ubytek po rozsypaniu.' : '.'
        }`,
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
    this.phase = 'SHIFT_SUMMARY';
    mineAudio.updateEngine(0, false);
    mineAudio.playShaftBell();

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
      shiftNumber: this.progress.shiftNumber,
      budget: this.progress.budget,
      notch: this.loco.notch,
      speedKmh: Math.round((Math.abs(this.loco.speed) / 64) * 18),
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
      selectedDurationMin: this.selectedDurationMin,
      history: [...this.progress.history],
      bestScore: this.progress.bestScore,
    };
  }

  public emitHud(): void {
    this.onHudUpdate(this.getHudSnapshot());
  }
}
