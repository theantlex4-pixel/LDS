export type GamePhase =
  | 'TITLE_MENU'
  | 'SHIFT_BRIEFING'
  | 'LOGBOOK_START'
  | 'PLAYING'
  | 'PAUSED'
  | 'LOGBOOK_END'
  | 'SHIFT_SUMMARY';

export type ZoneId = 'M' | 'KMW' | 'F' | 'P' | 'W' | 'S' | 'KP' | 'Z' | 'R' | 'WR';

export type CargoType =
  | 'PALIWO_PELNE'
  | 'PALIWO_PUSTE'
  | 'OLEJ_SILNIKOWY'
  | 'OLEJ_HV'
  | 'MW'
  | 'OBUDOWY'
  | 'OBUDOWY_BLACHY'
  | 'KASZTY'
  | 'STOJAKI'
  | 'KOSTKA_BETON'
  | 'ZAPRAWA'
  | 'ROLKI'
  | 'GUMY'
  | 'RURY_GW'
  | 'OPONY_C'
  | 'CZESCI_C'
  | 'KLEJ'
  | 'POSADZKA'
  | 'ZWIR'
  | 'PIACH'
  | 'KONTENER_F'
  | 'LADUNEK_P'
  | 'MASZYNA_WYWROT'
  | 'CZESCI_MASZYNY'
  | 'OPONY_MASZYNY'
  | 'WOZ_RZAPIE_PELNY'
  | 'WOZ_RZAPIE_PUSTY'
  | 'PUSTY';

export type CarVisual = 'tanker' | 'container' | 'flatbed' | 'hopper' | 'timber' | 'minecar';

export interface CargoDefinition {
  id: CargoType;
  label: string;
  shortLabel: string;
  visual: CarVisual;
  color: string;
  accent: string;
  defaultDestination: ZoneId;
  description: string;
  hazmat?: boolean;
  /** True if cargo can spill on damaged tracks when speeding */
  spillable: boolean;
}

export interface Point {
  x: number;
  y: number;
}

export type TrackCondition = 'good' | 'worn' | 'damaged';

export interface TrackNode {
  id: string;
  x: number;
  y: number;
  isBuffer?: boolean;
  zone?: ZoneId;
  /** If true, this node is a junction controlled by a switch */
  switchId?: string;
}

export interface TrackEdgeDef {
  id: string;
  from: string;
  to: string;
  /** Optional quadratic Bezier control point for smooth faithful curves */
  cp?: Point;
  /** Optional second control point for cubic Bezier */
  cp2?: Point;
  defaultCondition: TrackCondition;
  /** Cost in zł to repair this section permanently */
  repairCost: number;
  zone?: ZoneId;
  label?: string;
  /** Marks crossing over the horizontal main road */
  isCrossing?: boolean;
}

export interface BakedTrackEdge extends TrackEdgeDef {
  samples: Point[];
  cumLen: number[];
  length: number;
}

export interface SwitchDef {
  id: string;
  nodeId: string;
  /** Edge from which the switch splits */
  trunkEdge: string;
  /** Normal/straight branch edge */
  mainEdge: string;
  /** Diverging branch edge */
  divergeEdge: string;
  /** Initial position (0 = main, 1 = diverge) */
  initialState: 0 | 1;
  /** 1 = smooth, 2-5 = stiff rusty switch requiring multiple clicks */
  defaultResistance: number;
  /** Upgrade cost to grease & smooth this switch to 1 click */
  upgradeCost: number;
  label: string;
}

export interface SwitchState {
  id: string;
  state: 0 | 1;
  resistance: number;
  /** Current pull progress toward flipping (0..resistance-1) */
  pullsDone: number;
  /** Locked when wheels are occupying the node */
  locked: boolean;
  /** Timestamp for last yank animation */
  lastYankTime: number;
  /** Zapylenie rozjazdu 0..100 (im więcej pyłu, tym ciężej chodzi) */
  dust: number;
}

export interface AirPointDef {
  id: string;
  x: number;
  y: number;
  label: string;
  switchIds: string[];
}

export interface ZoneDef {
  id: ZoneId;
  name: string;
  shortName: string;
  x: number;
  y: number;
  w: number;
  h: number;
  labelX: number;
  labelY: number;
  color: string;
  /** Edges considered inside this zone for pickups/deliveries */
  edges: string[];
  note?: string;
}

export interface LampDef {
  id: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  /** If true, lamp is dark at start and can be purchased as an upgrade */
  upgradeable?: boolean;
  cost?: number;
  label?: string;
}

export interface RailCar {
  id: string;
  code: string;
  cargo: CargoType;
  edgeId: string;
  /** Distance from edge.from (0..edge.length) */
  dist: number;
  /** Heading along edge (+1 or -1) for drawing orientation */
  dir: 1 | -1;
  coupledToLoco: boolean;
  /** Positive = behind loco (opposite to initial front), negative = ahead */
  slotIndex: number;
  /** Whether the car has spilled partial cargo on damaged track */
  damagedLoad: boolean;
  /** Rolling speed along car.dir when pushed or bumped uncoupled (px/s) */
  rollSpeed?: number;
  worldX: number;
  worldY: number;
  angle: number;
  /** Optional target mining department (T1..T3, C7..C9, G1/G2/G6, GA, GW, R) */
  department?: string;
  /** True for tankers already parked in KP so they stay on track and don't auto-complete push-in orders */
  alreadyStored?: boolean;
}

export interface TrackHistorySample {
  edgeId: string;
  dist: number;
  x: number;
  y: number;
  angle: number;
}

export interface Locomotive {
  edgeId: string;
  dist: number;
  /** Direction along the current edge: +1 toward edge.to, -1 toward edge.from */
  dir: 1 | -1;
  /** Throttle notch: -3, -2, -1, 0, 1, 2, 3 */
  notch: -3 | -2 | -1 | 0 | 1 | 2 | 3;
  /** Signed speed in world px/s (positive moves in +dir along edge) */
  speed: number;
  /** True when LDS derailed at max speed and needs konwojent to rerail it */
  derailed?: boolean;
  /** Diesel fuel 0..100 */
  fuel: number;
  maxFuel: number;
  headlightOn: boolean;
  worldX: number;
  worldY: number;
  angle: number;
  /** Distance since start for smooth coupled-car following */
  history: TrackHistorySample[];
  /** Active warning timer after hitting a misaligned switch or buffer */
  faultTimer: number;
  faultMessage: string | null;
}

export type KonwojentTask =
  | { type: 'IDLE' }
  | { type: 'SWITCH'; switchId: string }
  | { type: 'COUPLE'; carId: string }
  | { type: 'UNCOUPLE'; carId: string }
  | { type: 'GATE' }
  | { type: 'KP_GATE'; gateId: 'kp_gate_1' | 'kp_gate_2' }
  | { type: 'CROSSING' }
  | { type: 'REPAIR_TRACK'; edgeId: string; x: number; y: number; progress: number }
  | { type: 'PICKUP_SPILL'; spillId: string; x: number; y: number; progress: number }
  | { type: 'BLOW_AIR'; airPointId: string; x: number; y: number; progress: number }
  | { type: 'RERAIL_LOCO'; progress: number }
  | { type: 'OPERATE_K_CRANE' };

export interface Konwojent {
  x: number;
  y: number;
  angle: number;
  walkPhase: number;
  task: KonwojentTask;
  baseSpeed: number;
  statusText: string;
  /** World-space lamp flash timer when working */
  workTimer: number;
  /** Waypoints strictly along carved mine corridors (never through rock walls / ociosy) */
  path: Point[];
}

export interface Operator {
  x: number;
  y: number;
  angle: number;
  walkPhase: number;
  baseSpeed: number;
  inLoco: boolean;
  /** Which end/cab of the double-ended LDS the operator is seated in */
  cabSide: 'front' | 'rear';
  statusText: string;
  path: Point[];
  targetAction: 'NONE' | 'WALK' | 'BOARD_FRONT' | 'BOARD_REAR';
  switchingCabTimer: number;
}

export interface SpilledItem {
  id: string;
  x: number;
  y: number;
  cargo: CargoType;
  edgeId: string;
  createdAt: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'smoke' | 'spark' | 'dust' | 'spill';
}

export type OrderSource = 'SZYB' | 'KP' | 'WYWROT';
export type OrderStatus = 'SCHEDULED' | 'ACTIVE' | 'DONE' | 'MISSED';

export interface ShiftOrder {
  id: string;
  source: OrderSource;
  title: string;
  cargo: CargoType;
  count: number;
  completed: number;
  fromZone: ZoneId;
  toZone: ZoneId;
  /** Shift elapsed seconds when this order becomes active */
  triggerAtSec: number;
  /** Optional deadline seconds (mostly for W machines or late shift) */
  deadlineSec?: number;
  status: OrderStatus;
  reward: number;
  /** Optional target mining department */
  department?: string;
  /** For KP pull-out empty tankers vs push-in full tankers */
  isPullOut?: boolean;
}

export interface RadioMessage {
  id: string;
  timeStr: string;
  sender: 'Szybowy' | 'Komora Paliw' | 'Wywrot' | 'Konwojent' | 'Operator' | 'System';
  text: string;
  tone: 'normal' | 'urgent' | 'ok';
}

export type WywrotMachineKind = 'loader' | 'haul_truck' | 'drill_rig' | 'transporter';

export interface KCraneState {
  active: boolean;
  phase: 'IDLE' | 'APPROACHING' | 'WAITING' | 'LOADING' | 'LEAVING';
  vehicleType: 'loader' | 'truck';
  department: string;
  label: string;
  cargoWanted: CargoType;
  vehicleX: number;
  trolleyY: number; // x-offset od toru K (188) w PRAWO do stanowiska wyładunku (284)!
  progress: number; // 0..100
  nextArrivalSec: number;
  notified: boolean;
}

export interface MachineAtWywrot {
  active: boolean;
  label: string;
  machineKind: WywrotMachineKind;
  cargoNeeded: CargoType | 'ROZLADUNEK';
  stage: 'IDLE' | 'CUTTING' | 'WAIT_FLATBED';
  progress: number; // 0..100 (postęp cięcia/ściągania bieżącej partii)
  tiresTotal: number;
  tiresRemaining: number;
  partsTotal: number;
  partsRemaining: number;
  waitingSec: number;
  maxWaitSec: number;
  notifiedWait?: boolean;
}

export interface PersistentProgress {
  budget: number;
  repairedEdges: string[];
  upgradedSwitches: string[];
  unlockedLamps: string[];
  konwojentLevel: number;
  locoTankLevel: number;
  /** Poziom kołowrotu przy szybie S (0–3, prędkość przyciągania pustych wozów) */
  winchLevel: number;
  /** Poziom zapychaka północnego (0–3, prędkość wpychania pustego wozu do klatki) */
  pusherInLevel: number;
  /** Poziom maszyny wyciągowej / klatki S (0–3, szybkość jazdy klatki, wrót i załadunku) */
  cageLevel: number;
  /** Poziom wypychaka południowego (0–3, prędkość wypychania pełnego wozu na NOWE) */
  pusherOutLevel: number;
  shiftNumber: number;
  bestScore: number;
  operatorSignature: string;
  history: ShiftHistoryEntry[];
}

export interface ShiftHistoryEntry {
  shiftNumber: number;
  durationMin: number;
  ordersDone: number;
  ordersTotal: number;
  spills: number;
  faults: number;
  earned: number;
  dateStr: string;
}

export interface ShiftStats {
  ordersDone: number;
  ordersTotal: number;
  carsDelivered: number;
  fuelExchanged: number;
  machinesUnloaded: number;
  spills: number;
  spillsRecovered: number;
  switchFaults: number;
  bufferBumps: number;
  repairsMade: number;
  earnedBudget: number;
}

export interface MaterialLogEntry {
  id: string;
  timeStr: string;
  cargo: CargoType;
  department: string;
  count: number;
  manual?: boolean;
}

export interface PreviousShiftSummary {
  shiftLabel: string;
  operator: string;
  konwojent: string;
  summary: string;
}

export interface HudSnapshot {
  phase: GamePhase;
  elapsedSec: number;
  durationSec: number;
  shiftClockStr: string;
  peopleTransportActive: boolean;
  operatorSignature: string;
  logbookEnabled: boolean;
  previousShifts: PreviousShiftSummary[];
  shiftNumber: number;
  budget: number;
  notch: -3 | -2 | -1 | 0 | 1 | 2 | 3;
  speedKmh: number;
  derailed: boolean;
  fuel: number;
  maxFuel: number;
  coupledCars: { id: string; code: string; cargo: CargoType; damagedLoad: boolean }[];
  konwojentStatus: string;
  konwojentBusy: boolean;
  operatorInLoco: boolean;
  operatorCabSide: 'front' | 'rear';
  operatorStatus: string;
  orders: ShiftOrder[];
  radioLog: RadioMessage[];
  wywrotMachine: MachineAtWywrot;
  faultMessage: string | null;
  refueling: boolean;
  muted: boolean;
  stats: ShiftStats;
  /** Live counts for briefing & workshop */
  trackConditions: Record<string, TrackCondition>;
  switchInfo: {
    id: string;
    label: string;
    resistance: number;
    dust: number;
    state: 0 | 1;
    locked: boolean;
    pullsDone: number;
    upgradeCost: number;
  }[];
  unlockedLamps: string[];
  konwojentLevel: number;
  locoTankLevel: number;
  winchLevel: number;
  pusherInLevel: number;
  cageLevel: number;
  pusherOutLevel: number;
  winchActive: boolean;
  gateOpen: boolean;
  gateReady: boolean;
  kpGate1Open: boolean;
  kpGate2Open: boolean;
  crossingOpen: boolean;
  /** Upcoming descents for Szybowy briefing */
  initialTrackSummary: { zone: ZoneId; label: string; count: number }[];
  materialLog: MaterialLogEntry[];
  disbursedCount: number;
  stockSummary: { cargo: CargoType; count: number; departments: string[] }[];
  shaftQueueCount: number;
  chainMode: boolean;
  chainCarId: string | null;
  chainFineRisk: number; // 0..100 ryzyko mandatu BHP za wekslowanie na łańcuch
  selectedDurationMin: number;
  history: ShiftHistoryEntry[];
  bestScore: number;
}
