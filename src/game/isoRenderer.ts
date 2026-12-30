import { CARGO_CATALOG } from './data/cargoCatalog';
import {
  AIR_POINTS,
  BAKED_EDGES,
  CROSSING_BARRIERS,
  CROSSING_ROAD,
  KP_GATES,
  LAMP_DEFS,
  RZAPIE_GATE,
  SHAFT_GATE,
  SWITCH_DEFS,
  WORLD_H,
  WORLD_W,
  ZONE_DEFS,
  getEdge,
  getNode,
  sampleEdge,
} from './data/mineMap';
import { MineGameEngine } from './engine';
import { SpriteKey, getSprite, preloadSprites } from './spriteAtlas';

export interface CameraState {
  x: number; // isometric canvas center X
  y: number; // isometric canvas center Y
  zoom: number;
}

export interface HitResult {
  kind:
    | 'switch'
    | 'car'
    | 'spill'
    | 'damaged_edge'
    | 'gate'
    | 'crossing'
    | 'air_point'
    | 'loco_front'
    | 'loco_rear'
    | 'operator'
    | 'none';
  id?: string;
}

interface DustMote {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  alpha: number;
}

interface DrawItem {
  depth: number;
  draw: () => void;
}

interface IsoBoxColors {
  top: string;
  left: string;
  right: string;
  outline?: string;
  highlight?: string;
}

const ISO_SX = 0.88;
const ISO_SY = 0.44; // dokładny stosunek izometryczny pixel art 2:1
const ISO_SZ = 1.0;
const ISO_W = 2040;
const ISO_H = 1080;
const ISO_OX = 1020;
const ISO_OY = 64;

function iso(wx: number, wy: number, wz = 0): { x: number; y: number } {
  return {
    x: ISO_OX + (wx - wy) * ISO_SX,
    y: ISO_OY + (wx + wy) * ISO_SY - wz * ISO_SZ,
  };
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`;
}

export class IsometricMineRenderer {
  private bgCanvas: HTMLCanvasElement;
  private lightCanvas: HTMLCanvasElement;
  private dust: DustMote[] = [];
  private hoverHit: HitResult = { kind: 'none' };

  constructor() {
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = ISO_W;
    this.bgCanvas.height = ISO_H;

    // Półrozdzielcza warstwa oświetlenia — szybka i miękka
    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.width = Math.floor(ISO_W / 2);
    this.lightCanvas.height = Math.floor(ISO_H / 2);

    this.bakeIsoWorld();
    this.initDust();
    preloadSprites();
  }

  private drawIsoSprite(
    ctx: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    z: number,
    key: SpriteKey,
    drawW: number,
    flipX: boolean,
    opts?: { alpha?: number; shadowRx?: number; shadowRy?: number; anchorY?: number; hoverColor?: string }
  ): boolean {
    const img = getSprite(key);
    if (!img) return false;
    const p = iso(wx, wy, z);
    const drawH = drawW * (img.naturalHeight / img.naturalWidth);
    const anchorY = opts?.anchorY ?? 0.68;

    // Miękki eliptyczny cień kontaktowy na spągu
    if (opts?.shadowRx !== 0) {
      const pSh = iso(wx, wy, 0);
      ctx.save();
      ctx.fillStyle = 'rgba(4, 6, 10, 0.56)';
      ctx.beginPath();
      ctx.ellipse(
        pSh.x,
        pSh.y + 1,
        opts?.shadowRx ?? drawW * 0.36,
        opts?.shadowRy ?? drawW * 0.17,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(Math.round(p.x), Math.round(p.y));
    if (opts?.alpha !== undefined) ctx.globalAlpha = opts.alpha;
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(
      img,
      Math.round(-drawW * 0.5),
      Math.round(-drawH * anchorY),
      Math.round(drawW),
      Math.round(drawH)
    );
    if (opts?.hoverColor) {
      ctx.strokeStyle = opts.hoverColor;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(
        Math.round(-drawW * 0.48),
        Math.round(-drawH * anchorY),
        Math.round(drawW * 0.96),
        Math.round(drawH * 0.96)
      );
    }
    ctx.restore();
    return true;
  }

  private initDust(): void {
    for (let i = 0; i < 70; i++) {
      this.dust.push({
        x: Math.random() * WORLD_W,
        y: Math.random() * WORLD_H,
        z: 4 + Math.random() * 18,
        vx: (Math.random() - 0.5) * 4.5,
        vy: (Math.random() - 0.5) * 3.5,
        alpha: 0.2 + Math.random() * 0.45,
      });
    }
  }

  public setHover(hit: HitResult): void {
    this.hoverHit = hit;
  }

  public getLocoCameraTarget(engine: MineGameEngine): { x: number; y: number } {
    return iso(engine.loco.worldX, engine.loco.worldY, 6);
  }

  public fitCamera(viewW: number, viewH: number): CameraState {
    const pad = 24;
    const zoom = Math.max(0.45, Math.min((viewW - pad * 2) / 1940, (viewH - pad * 2) / 990));
    const center = iso(WORLD_W / 2, WORLD_H / 2, 0);
    return {
      x: center.x,
      y: center.y,
      zoom,
    };
  }

  public screenToWorld(
    sx: number,
    sy: number,
    viewW: number,
    viewH: number,
    cam: CameraState
  ): { x: number; y: number } {
    const ix = (sx - viewW / 2) / cam.zoom + cam.x;
    const iy = (sy - viewH / 2) / cam.zoom + cam.y;
    const u = (ix - ISO_OX) / ISO_SX;
    const v = (iy - ISO_OY) / ISO_SY;
    return {
      x: (u + v) * 0.5,
      y: (v - u) * 0.5,
    };
  }

  public hitTest(engine: MineGameEngine, wx: number, wy: number): HitResult {
    // 1. Rozsypane ładunki
    for (const sp of engine.spills) {
      if (Math.hypot(sp.x - wx, sp.y - wy) <= 13) {
        return { kind: 'spill', id: sp.id };
      }
    }
    // 1b. Brama przed szybem S
    if (wx >= SHAFT_GATE.x1 - 8 && wx <= SHAFT_GATE.x2 + 8 && Math.abs(wy - SHAFT_GATE.y) <= 11) {
      return { kind: 'gate', id: 'shaft_gate' };
    }
    // 1b2. Bramy Komory Paliw (KP Tor 1 i Tor 2)
    for (const kpGate of [KP_GATES.kp1, KP_GATES.kp2]) {
      if (wx >= kpGate.x1 - 4 && wx <= kpGate.x2 + 4 && Math.abs(wy - kpGate.y) <= 10) {
        return { kind: 'gate', id: kpGate.id };
      }
    }
    // 1c. Szlabany drogowe i sygnalizator
    const onTopBarrier =
      wx >= CROSSING_BARRIERS.x1 - 8 &&
      wx <= CROSSING_BARRIERS.x2 + 8 &&
      Math.abs(wy - CROSSING_BARRIERS.topY) <= 10;
    const onBotBarrier =
      wx >= CROSSING_BARRIERS.x1 - 8 &&
      wx <= CROSSING_BARRIERS.x2 + 8 &&
      Math.abs(wy - CROSSING_BARRIERS.bottomY) <= 10;
    const onSignal =
      Math.hypot(wx - CROSSING_BARRIERS.signalX, wy - CROSSING_BARRIERS.signalY) <= 13;
    if (onTopBarrier || onBotBarrier || onSignal) {
      return { kind: 'crossing', id: 'crossing_barriers' };
    }
    // 1d. Zawory sprężonego powietrza
    for (const ap of AIR_POINTS) {
      if (Math.hypot(ap.x - wx, ap.y - wy) <= 10) {
        return { kind: 'air_point', id: ap.id };
      }
    }
    // 2. Rozjazdy
    for (const def of SWITCH_DEFS) {
      const n = getNode(def.nodeId);
      if (Math.hypot(n.x - wx, n.y - wy) <= 16) {
        return { kind: 'switch', id: def.id };
      }
    }
    // 2b. Operator (gdy stoi poza lokomotywą)
    if (!engine.operator.inLoco && Math.hypot(engine.operator.x - wx, engine.operator.y - wy) <= 12) {
      return { kind: 'operator', id: 'operator' };
    }
    // 2c. Lokomotywa LDS (przód/tył)
    const lx = wx - engine.loco.worldX;
    const ly = wy - engine.loco.worldY;
    if (Math.hypot(lx, ly) <= 19) {
      const proj = lx * Math.cos(engine.loco.angle) + ly * Math.sin(engine.loco.angle);
      return { kind: proj >= 0 ? 'loco_front' : 'loco_rear', id: 'loco' };
    }
    // 3. Wagony / cysterny / kontenery
    for (const car of engine.cars) {
      if (Math.hypot(car.worldX - wx, car.worldY - wy) <= 15) {
        return { kind: 'car', id: car.id };
      }
    }
    // 4. Uszkodzone odcinki toru
    for (const e of BAKED_EDGES) {
      const cond = engine.trackConditions[e.id];
      if (cond === 'good') continue;
      for (let i = 0; i < e.samples.length; i += 2) {
        const p = e.samples[i];
        if (Math.hypot(p.x - wx, p.y - wy) <= 10) {
          return { kind: 'damaged_edge', id: e.id };
        }
      }
    }
    return { kind: 'none' };
  }

  // ============ PRYMITYWY IZOMETRYCZNE PIXEL ART ============

  private drawIsoPoly(
    ctx: CanvasRenderingContext2D,
    pts: { x: number; y: number }[],
    fill: string,
    stroke?: string,
    lineWidth = 1
  ): void {
    if (pts.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(Math.round(pts[0].x), Math.round(pts[0].y));
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(Math.round(pts[i].x), Math.round(pts[i].y));
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  private drawIsoQuadWorld(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    z: number,
    fill: string,
    stroke?: string
  ): void {
    this.drawIsoPoly(
      ctx,
      [iso(x1, y1, z), iso(x2, y1, z), iso(x2, y2, z), iso(x1, y2, z)],
      fill,
      stroke
    );
  }

  private drawIsoBox(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    z0: number,
    len: number,
    wid: number,
    h: number,
    angle: number,
    colors: IsoBoxColors
  ): void {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const hl = len * 0.5;
    const hw = wid * 0.5;

    const localCorners: [number, number][] = [
      [-hl, -hw],
      [hl, -hw],
      [hl, hw],
      [-hl, hw],
    ];
    const wPts = localCorners.map(([lx, ly]) => ({
      x: cx + lx * c - ly * s,
      y: cy + lx * s + ly * c,
    }));
    const bot = wPts.map((p) => iso(p.x, p.y, z0));
    const top = wPts.map((p) => iso(p.x, p.y, z0 + h));
    const ol = colors.outline ?? '#0b0e14';

    // Dwie widoczne ściany boczne (normalna skierowana w stronę kamery iff nx + ny > 0)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const ex = wPts[j].x - wPts[i].x;
      const ey = wPts[j].y - wPts[i].y;
      // Normalna zewnętrzna dla obrysu zgodnego z ruchem wskazówek zegara w Y-down
      const nx = ey;
      const ny = -ex;
      if (nx + ny > 0.001) {
        const faceFill = nx - ny < 0 ? colors.left : colors.right;
        this.drawIsoPoly(ctx, [bot[i], bot[j], top[j], top[i]], faceFill, ol, 0.9);
      }
    }

    // Górna ściana
    this.drawIsoPoly(ctx, top, colors.top, ol, 0.9);

    // Subtelny pikselowy błysk na przedniej krawędzi dachu
    if (colors.highlight) {
      ctx.strokeStyle = colors.highlight;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(top[0].x), Math.round(top[0].y));
      ctx.lineTo(Math.round(top[1].x), Math.round(top[1].y));
      ctx.stroke();
    }
  }

  private drawIsoCylinder(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    z0: number,
    len: number,
    rad: number,
    angle: number,
    colors: { main: string; dark: string; light: string; end: string; band?: string }
  ): void {
    // Przybliżenie poziomego zbiornika cylindrycznego za pomocą wielowarstwowych pudełek (super ostry pixel-art!)
    this.drawIsoBox(ctx, cx, cy, z0, len, rad * 1.9, rad * 0.65, angle, {
      top: colors.dark,
      left: colors.dark,
      right: shadeHex(colors.dark, 0.8),
      outline: '#0b0e14',
    });
    this.drawIsoBox(ctx, cx, cy, z0 + rad * 0.52, len * 0.98, rad * 2.0, rad * 0.92, angle, {
      top: colors.main,
      left: colors.main,
      right: colors.dark,
      outline: '#0b0e14',
    });
    this.drawIsoBox(ctx, cx, cy, z0 + rad * 1.32, len * 0.94, rad * 1.3, rad * 0.45, angle, {
      top: colors.light,
      left: colors.main,
      right: colors.dark,
      outline: colors.dark,
    });
    // Obręcze wzmacniające
    if (colors.band) {
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      for (const off of [-len * 0.25, len * 0.25]) {
        this.drawIsoBox(
          ctx,
          cx + c * off,
          cy + s * off,
          z0 + rad * 0.5,
          1.5,
          rad * 2.08,
          rad * 1.05,
          angle,
          { top: colors.band, left: colors.band, right: shadeHex(colors.band, 0.78) }
        );
      }
    }
    // Właz na górze cysterny
    this.drawIsoBox(ctx, cx, cy, z0 + rad * 1.72, 3.6, 3.6, 1.4, angle, {
      top: colors.end,
      left: shadeHex(colors.end, 0.85),
      right: shadeHex(colors.end, 0.65),
      outline: '#0b0e14',
    });
  }

  private drawIsoRoadStroke(
    ctx: CanvasRenderingContext2D,
    worldPts: { x: number; y: number }[],
    halfW: number,
    fill: string
  ): void {
    if (worldPts.length < 2) return;
    const leftPts: { x: number; y: number }[] = [];
    const rightPts: { x: number; y: number }[] = [];
    for (let i = 0; i < worldPts.length; i++) {
      const prev = worldPts[Math.max(0, i - 1)];
      const next = worldPts[Math.min(worldPts.length - 1, i + 1)];
      const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
      const nx = -Math.sin(ang) * halfW;
      const ny = Math.cos(ang) * halfW;
      leftPts.push(iso(worldPts[i].x + nx, worldPts[i].y + ny, 0));
      rightPts.push(iso(worldPts[i].x - nx, worldPts[i].y - ny, 0));
    }
    this.drawIsoPoly(ctx, [...leftPts, ...rightPts.reverse()], fill);
  }

  private drawIsoPolylineWorld(
    ctx: CanvasRenderingContext2D,
    worldPts: { x: number; y: number }[],
    z: number,
    color: string,
    width: number,
    dash?: number[]
  ): void {
    if (worldPts.length < 2) return;
    ctx.save();
    ctx.beginPath();
    const p0 = iso(worldPts[0].x, worldPts[0].y, z);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < worldPts.length; i++) {
      const pi = iso(worldPts[i].x, worldPts[i].y, z);
      ctx.lineTo(pi.x, pi.y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash);
    ctx.stroke();
    ctx.restore();
  }

  // ============ WYPIEKANIE IZOMETRYCZNEGO ŚWIATA (DIORAMA CUTAWAY) ============

  private bakeIsoWorld(): void {
    const ctx = this.bgCanvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    // Głębokie tło podziemia
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, ISO_W, ISO_H);

    // Deterministyczny generator liczb losowych
    let seed = 4242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 1. Maska wydrążonych korytarzy, stref i dróg w przestrzeni świata (1096×1100)
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = WORLD_W;
    maskCanvas.height = WORLD_H;
    const mctx = maskCanvas.getContext('2d');
    if (!mctx) return;
    mctx.fillStyle = '#000';
    mctx.fillRect(0, 0, WORLD_W, WORLD_H);
    mctx.strokeStyle = '#fff';
    mctx.fillStyle = '#fff';
    mctx.lineCap = 'round';
    mctx.lineJoin = 'round';

    // Wszystkie korytarze torowe
    mctx.lineWidth = 36;
    for (const e of BAKED_EDGES) {
      mctx.beginPath();
      e.samples.forEach((p, idx) => (idx === 0 ? mctx.moveTo(p.x, p.y) : mctx.lineTo(p.x, p.y)));
      mctx.stroke();
    }
    // Strefy kopalniane
    for (const z of ZONE_DEFS) {
      mctx.fillRect(z.x - 8, z.y - 8, z.w + 16, z.h + 16);
    }
    // Podszybie szybu S
    mctx.fillRect(722, 352, 192, 92);
    // Powiększona zatoka Rząpia (R)
    mctx.fillRect(682, 124, 100, 152);
    // Dobudówka Komory Paliw (KP) + łukowa droga paliwiaka
    mctx.fillRect(994, 670, 96, 122);
    mctx.lineWidth = 48;
    mctx.beginPath();
    mctx.moveTo(1100, 626);
    mctx.quadraticCurveTo(1050, 650, 1052, 724);
    mctx.quadraticCurveTo(1052, 794, 1100, 816);
    mctx.stroke();
    // Drogi piaskowo-kamieniste (CROSSING_ROAD + K + F)
    mctx.lineWidth = 52;
    mctx.beginPath();
    mctx.moveTo(56, 322);
    mctx.lineTo(CROSSING_ROAD.x + CROSSING_ROAD.w + 6, 322);
    mctx.stroke();
    mctx.beginPath();
    mctx.moveTo(248, 322);
    mctx.lineTo(248, 160);
    mctx.stroke();
    mctx.beginPath();
    mctx.moveTo(248, 322);
    mctx.lineTo(248, 620);
    mctx.lineTo(408, 620);
    mctx.stroke();
    mctx.fillRect(216, 150, 64, 136);
    mctx.fillRect(346, 580, 60, 78);
    // Otoczenie Wydawki W, Zajezdni Z, KMW
    mctx.fillRect(654, 782, 148, 108);
    mctx.fillRect(964, 882, 112, 78);

    const maskData = mctx.getImageData(0, 0, WORLD_W, WORLD_H).data;
    const isCarved = (wx: number, wy: number): boolean => {
      const x = Math.max(0, Math.min(WORLD_W - 1, Math.round(wx)));
      const y = Math.max(0, Math.min(WORLD_H - 1, Math.round(wy)));
      return maskData[(y * WORLD_W + x) * 4] > 128;
    };

    // 2. Podstawa izometrycznej dioramy kopalni (gruby przekrój skalny na dolnych krawędziach!)
    const baseDepth = 28;
    const cNW = iso(0, 0, 0);
    const cNE = iso(WORLD_W, 0, 0);
    const cSE = iso(WORLD_W, WORLD_H, 0);
    const cSW = iso(0, WORLD_H, 0);
    // Spąg główny dioramy (ciemny bazalt)
    this.drawIsoPoly(ctx, [cNW, cNE, cSE, cSW], '#14171e', '#262d38', 1);
    // Przekrój geologiczny lewej przedniej krawędzi (SW -> SE)
    this.drawIsoPoly(
      ctx,
      [cSW, cSE, { x: cSE.x, y: cSE.y + baseDepth }, { x: cSW.x, y: cSW.y + baseDepth }],
      '#1e1a18',
      '#0b0d12',
      1
    );
    // Przekrój prawej przedniej krawędzi (SE -> NE)
    this.drawIsoPoly(
      ctx,
      [cSE, cNE, { x: cNE.x, y: cNE.y + baseDepth }, { x: cSE.x, y: cSE.y + baseDepth }],
      '#151312',
      '#0b0d12',
      1
    );
    // Warstwy geologiczne na przekroju dioramy
    for (const [dy, col] of [
      [7, '#2c2520'],
      [15, '#191c24'],
      [22, '#241f1c'],
    ] as [number, string][]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cSW.x, cSW.y + dy);
      ctx.lineTo(cSE.x, cSE.y + dy);
      ctx.lineTo(cNE.x, cNE.y + dy);
      ctx.stroke();
    }

    // 3. Spąg wydrążonych korytarzy (z=0)
    const floorCols = ['#2b2a29', '#32302e', '#272627', '#35322e'];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const e of BAKED_EDGES) {
      this.drawIsoPolylineWorld(ctx, e.samples, 0, '#18191d', 36 * ISO_SY * 1.45);
      this.drawIsoPolylineWorld(ctx, e.samples, 0, '#32312e', 28 * ISO_SY * 1.45);
    }

    // Kamienne płytki i kruszywo na spągu wyrobisk
    const TILE = 12;
    for (let gy = 0; gy < WORLD_H; gy += TILE) {
      for (let gx = 0; gx < WORLD_W; gx += TILE) {
        if (!isCarved(gx + TILE / 2, gy + TILE / 2)) continue;
        if (rand() > 0.55) {
          this.drawIsoQuadWorld(
            ctx,
            gx,
            gy,
            gx + TILE,
            gy + TILE,
            0,
            floorCols[Math.floor(rand() * floorCols.length)]
          );
        }
      }
    }

    // 4. Strefy specjalne na spągu (beton, pasy ostrzegawcze, kanały)
    for (const z of ZONE_DEFS) {
      const floorFill =
        z.id === 'Z'
          ? '#3b3833'
          : z.id === 'W'
          ? '#373532'
          : z.id === 'KP'
          ? '#30343a'
          : z.id === 'F'
          ? '#3f3d38'
          : z.id === 'KMW'
          ? '#3a2c29'
          : '#2f2d2b';
      this.drawIsoQuadWorld(ctx, z.x, z.y, z.x + z.w, z.y + z.h, 0, floorFill, '#1b1d22');
      // Cienka ramka koloru strefy
      this.drawIsoPolylineWorld(
        ctx,
        [
          { x: z.x + 2, y: z.y + 2 },
          { x: z.x + z.w - 2, y: z.y + 2 },
          { x: z.x + z.w - 2, y: z.y + z.h - 2 },
          { x: z.x + 2, y: z.y + z.h - 2 },
          { x: z.x + 2, y: z.y + 2 },
        ],
        0.1,
        `${z.color}88`,
        1.2
      );
    }

    // Wydawka (W) — kanał remontowy pod maszynę + stół + gaśnica (statyczne podłoże)
    this.drawIsoQuadWorld(ctx, 694, 822, 750, 848, 0, '#17191f', '#eab308');
    // Zajezdnia (Z) — kanał rewizyjny i złoty obrys startowy
    this.drawIsoQuadWorld(ctx, 976, 890, 1066, 952, 0, '#36332f', '#eab308');
    this.drawIsoQuadWorld(ctx, 1002, 913, 1044, 929, 0, '#16181e', '#57534e');
    // Powiększone Rząpie (R) — mokry spąg zatoki
    this.drawIsoQuadWorld(ctx, 686, 132, 774, 266, 0, '#272c33', '#38bdf866');
    // Podszybie Szybu S — płyty betonowe + czarna studnia szybu
    this.drawIsoQuadWorld(ctx, 730, 360, 902, 432, 0, '#3d3935', '#1b1d22');
    this.drawIsoQuadWorld(ctx, 798, 375, 830, 411, 0, '#090b10', '#facc15');
    // Dobudówka KP — betonowy podjazd tankowania
    this.drawIsoQuadWorld(ctx, 996, 680, 1034, 772, 0, '#383d46', '#f59e0b88');

    // Wilgotne kałuże kopalniane (przy R, S i wyrobiskach)
    for (const [px, py, rx, ry] of [
      [740, 236, 12, 6],
      [764, 258, 9, 5],
      [754, 420, 9, 5],
      [584, 480, 10, 5],
      [652, 694, 9, 5],
      [356, 158, 10, 5],
    ]) {
      const p = iso(px, py, 0);
      ctx.save();
      ctx.fillStyle = 'rgba(28, 56, 78, 0.58)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx * ISO_SX * 1.1, ry * ISO_SY * 1.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(147, 197, 253, 0.25)';
      ctx.beginPath();
      ctx.ellipse(p.x - 2, p.y - 1, rx * 0.35, ry * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 5. Drogi z ubitego piachu / kruszywa kamienistego (bez szarego betonu!)
    const mainRoad: { x: number; y: number }[] = [
      { x: 64, y: 322 },
      { x: CROSSING_ROAD.x + CROSSING_ROAD.w, y: 322 },
    ];
    const kRoad: { x: number; y: number }[] = [
      { x: 248, y: 322 },
      { x: 248, y: 170 },
    ];
    const fRoad: { x: number; y: number }[] = [
      { x: 248, y: 322 },
      { x: 248, y: 604 },
      { x: 266, y: 620 },
      { x: 394, y: 620 },
    ];
    // Łukowa droga paliwiaka przy KP (100% poza torowiskiem!)
    const kpPts: { x: number; y: number }[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const x = (1 - t) * (1 - t) * 1106 + 2 * (1 - t) * t * 1052 + t * t * 1052;
      const y = (1 - t) * (1 - t) * 632 + 2 * (1 - t) * t * 652 + t * t * 724;
      kpPts.push({ x, y });
    }
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const x = (1 - t) * (1 - t) * 1052 + 2 * (1 - t) * t * 1052 + t * t * 1106;
      const y = (1 - t) * (1 - t) * 724 + 2 * (1 - t) * t * 794 + t * t * 808;
      kpPts.push({ x, y });
    }

    for (const seg of [mainRoad, kRoad, fRoad, kpPts]) {
      this.drawIsoRoadStroke(ctx, seg, 25, '#2b241c');
      this.drawIsoRoadStroke(ctx, seg, 21, '#594835');
      this.drawIsoRoadStroke(ctx, seg, 17, '#6c5840');
    }
    // Plac manewrowy przed Kołyską (K) i rampą Firma (F)
    this.drawIsoQuadWorld(ctx, 222, 168, 274, 272, 0, '#725d43');
    this.drawIsoQuadWorld(ctx, 350, 588, 398, 652, 0, '#725d43');
    // Koleiny po kołach na piaskowych drogach
    for (const off of [-8, 8]) {
      this.drawIsoPolylineWorld(
        ctx,
        mainRoad.map((p) => ({ x: p.x, y: p.y + off })),
        0,
        'rgba(34, 24, 15, 0.48)',
        2.2
      );
      this.drawIsoPolylineWorld(
        ctx,
        kRoad.map((p) => ({ x: p.x + off, y: p.y })),
        0,
        'rgba(34, 24, 15, 0.48)',
        2.2
      );
      this.drawIsoPolylineWorld(
        ctx,
        [
          { x: 248 + off, y: 322 },
          { x: 248 + off, y: 604 },
          { x: 266, y: 620 + off },
          { x: 392, y: 620 + off },
        ],
        0,
        'rgba(34, 24, 15, 0.48)',
        2.2
      );
    }

    // 6. Rampa rozładunkowa 3D (F) + pryzma piachu/żwiru przy Kołysce (K)
    this.drawIsoBox(ctx, 405, 622, 0, 18, 68, 6, 0, {
      top: '#4b5563',
      left: '#334155',
      right: '#1e293b',
      outline: '#090c11',
      highlight: '#94a3b8',
    });
    // Pryzma żwiru / piachu po prawej stronie toru K
    this.drawIsoBox(ctx, 210, 210, 0, 20, 32, 5, 0, {
      top: '#a88759',
      left: '#8c6d44',
      right: '#6b5130',
      outline: '#2b2014',
    });
    this.drawIsoBox(ctx, 210, 210, 4.5, 13, 20, 4, 0, {
      top: '#c2a070',
      left: '#a38255',
      right: '#7c603b',
    });

    // 7. Torowisko izometryczne (podsypka, podkłady, belki przejazdowe, stalowe szyny!)
    for (const e of BAKED_EDGES) {
      this.drawIsoPolylineWorld(ctx, e.samples, 0, '#141519', 11.5);
      this.drawIsoPolylineWorld(ctx, e.samples, 0, '#27292e', 9.2);
    }
    // Podkłady poprzeczne co 6 px
    ctx.strokeStyle = '#4e3a29';
    ctx.lineWidth = 1.8;
    for (const e of BAKED_EDGES) {
      for (let d = 2; d < e.length; d += 6) {
        const s = sampleEdge(e.id, d);
        const nx = Math.cos(s.angle + Math.PI / 2) * 5.6;
        const ny = Math.sin(s.angle + Math.PI / 2) * 5.6;
        const a = iso(s.x - nx, s.y - ny, 0);
        const b = iso(s.x + nx, s.y + ny, 0);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    // Belki przejazdowe na skrzyżowaniu z drogą (x = 430, y = 298..346)
    this.drawIsoQuadWorld(ctx, 420, 297, 440, 347, 0.2, '#6d5034', '#241811');

    // Podwójne stalowe szyny z połyskiem
    for (const e of BAKED_EDGES) {
      for (const offset of [-3.2, 3.2]) {
        const railPts = e.samples.map((p, i) => {
          const prev = e.samples[Math.max(0, i - 1)];
          const next = e.samples[Math.min(e.samples.length - 1, i + 1)];
          const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
          return {
            x: p.x + Math.cos(ang + Math.PI / 2) * offset,
            y: p.y + Math.sin(ang + Math.PI / 2) * offset,
          };
        });
        this.drawIsoPolylineWorld(ctx, railPts, 0.4, '#12151b', 2.0);
        this.drawIsoPolylineWorld(ctx, railPts, 0.6, '#9aa5b1', 1.15);
        this.drawIsoPolylineWorld(ctx, railPts, 0.8, '#e2e8f0', 0.55);
      }
    }

    // 8. Prawdziwe 3D ociosy skalne (Cutaway Isometric Cliffs — Painter's Order po gx + gy!)
    const gridW = Math.ceil(WORLD_W / TILE);
    const gridH = Math.ceil(WORLD_H / TILE);
    for (let sum = 0; sum <= gridW + gridH - 2; sum++) {
      for (let ix = 0; ix < gridW; ix++) {
        const iy = sum - ix;
        if (iy < 0 || iy >= gridH) continue;
        const wx = ix * TILE;
        const wy = iy * TILE;
        if (isCarved(wx + TILE / 2, wy + TILE / 2)) continue;

        const openSE =
          isCarved(wx + TILE * 1.5, wy + TILE / 2) ||
          isCarved(wx + TILE / 2, wy + TILE * 1.5);
        const openNW =
          isCarved(wx - TILE * 0.5, wy + TILE / 2) ||
          isCarved(wx + TILE / 2, wy - TILE * 0.5);

        if (openSE) {
          // Tylna pełna ściana skalna 3D z warstwami geologicznymi i żyłkami rudy!
          const h = 16 + (rand() > 0.72 ? 2 : 0);
          const rTone = rand();
          const topCol = rTone > 0.7 ? '#252b35' : rTone > 0.35 ? '#1f242d' : '#1b2028';
          const ore = rand() > 0.94;
          this.drawIsoBox(ctx, wx + TILE / 2, wy + TILE / 2, 0, TILE + 0.3, TILE + 0.3, h, 0, {
            top: topCol,
            left: ore ? '#6e4e39' : '#3a3430',
            right: ore ? '#4f3829' : '#262321',
            outline: '#0d1016',
            highlight: '#495364',
          });
        } else if (openNW) {
          // Niski przedni mur cutaway, żeby NIGDY nie zasłaniał torów, LDS ani górników!
          this.drawIsoBox(ctx, wx + TILE / 2, wy + TILE / 2, 0, TILE + 0.3, TILE + 0.3, 4.5, 0, {
            top: '#1d222a',
            left: '#302b28',
            right: '#201e1d',
            outline: '#0d1016',
            highlight: '#3d4756',
          });
        } else {
          // Głęboki masyw skalny w tle (płaska tekstura z drobnym szumem i błyskiem rudy)
          const rTone = rand();
          const col =
            rTone > 0.96
              ? '#3f352e'
              : rTone > 0.65
              ? '#181c23'
              : rTone > 0.3
              ? '#14171d'
              : '#11141a';
          this.drawIsoQuadWorld(ctx, wx, wy, wx + TILE + 0.5, wy + TILE + 0.5, 16, col);
        }
      }
    }

    // 9. Stalowe łuki obudowy ŁP przy głównych chodnikach (dają skalę 3D i industrialny klimat)
    for (const e of BAKED_EDGES) {
      if (e.length < 96) continue;
      for (let d = 34; d < e.length - 34; d += 64) {
        const s = sampleEdge(e.id, d);
        if (s.y >= 286 && s.y <= 358 && s.x >= 55 && s.x <= 536) continue;
        if (Math.hypot(s.x - 814, s.y - 394) < 88) continue;
        const nx = Math.cos(s.angle + Math.PI / 2) * 14;
        const ny = Math.sin(s.angle + Math.PI / 2) * 14;
        // Słupek po tylnej (NW) stronie toru
        const side = nx + ny < 0 ? 1 : -1;
        this.drawIsoBox(ctx, s.x + nx * side, s.y + ny * side, 0, 2.5, 2.5, 14, 0, {
          top: '#64748b',
          left: '#475569',
          right: '#334155',
          outline: '#0f172a',
        });
      }
    }
  }

  // ============ GŁÓWNA PĘTLA RENDEROWANIA ============

  public render(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    cam: CameraState,
    engine: MineGameEngine
  ): void {
    ctx.fillStyle = '#07090d';
    ctx.fillRect(0, 0, viewW, viewH);

    const shakeX = engine.shakeAmount > 0 ? (Math.random() - 0.5) * engine.shakeAmount * 2 : 0;
    const shakeY = engine.shakeAmount > 0 ? (Math.random() - 0.5) * engine.shakeAmount * 2 : 0;

    ctx.save();
    ctx.translate(Math.round(viewW / 2 + shakeX), Math.round(viewH / 2 + shakeY));
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-Math.round(cam.x), -Math.round(cam.y));
    ctx.imageSmoothingEnabled = false;

    // 1. Statyczna izometryczna diorama kopalni
    ctx.drawImage(this.bgCanvas, 0, 0);

    // 2. Warstwa spągu: uszkodzone tory, siwawe zapylenie torów, pył na rozjazdach, łańcuch/sprzęgi
    this.drawIsoTrackConditions(ctx, engine);
    this.drawIsoDustTracksAndSwitches(ctx, engine);
    this.drawIsoSwitchHighlights(ctx, engine);
    this.drawIsoCouplingHooks(ctx, engine);

    // 3. Zbieramy wszystkie obiekty 3D i sortujemy Painter's Order (wx + wy)
    const items: DrawItem[] = [];

    // Rozjazdy (latarnie zwrotnicowe 3D)
    for (const def of SWITCH_DEFS) {
      const n = getNode(def.nodeId);
      items.push({
        depth: n.x + n.y - 2,
        draw: () => this.drawIsoSwitchLantern(ctx, engine, def.id),
      });
    }

    // Zawory sprężonego powietrza (kompaktowe 3D słupki)
    for (const ap of AIR_POINTS) {
      items.push({
        depth: ap.x + ap.y,
        draw: () => this.drawIsoAirValve(ctx, engine, ap),
      });
    }

    // Brama Szybu S, bramy KP, brama Rząpia i szlabany
    items.push({
      depth: (SHAFT_GATE.x1 + SHAFT_GATE.x2) * 0.5 + SHAFT_GATE.y,
      draw: () => this.drawIsoShaftGate(ctx, engine),
    });
    for (const kpGate of [KP_GATES.kp1, KP_GATES.kp2]) {
      items.push({
        depth: (kpGate.x1 + kpGate.x2) * 0.5 + kpGate.y,
        draw: () => this.drawIsoKpGate(ctx, engine, kpGate),
      });
    }
    items.push({
      depth: RZAPIE_GATE.x + RZAPIE_GATE.y,
      draw: () => this.drawIsoRzapGate(ctx),
    });
    items.push({
      depth: CROSSING_BARRIERS.signalX + CROSSING_BARRIERS.bottomY,
      draw: () => this.drawIsoCrossingBarriers(ctx, engine),
    });

    // Szyb S — wieża 3D, klatka, zapychak, wypychak, kołowrót, budka + spokojny sygnalista
    items.push({
      depth: 814 + 392,
      draw: () => this.drawIsoShaftComplex(ctx, engine),
    });
    items.push({
      depth: 870 + 392 + 4,
      draw: () => this.drawIsoShaftSignalman(ctx, engine),
    });

    // Wydawka (W) — wyposażenie, maszyna na kanale + 3-osobowa załoga
    items.push({
      depth: 722 + 835,
      draw: () => this.drawIsoWydawkaProps(ctx, engine),
    });
    if (engine.wywrotMachine.active) {
      items.push({
        depth: 722 + 835 + 1,
        draw: () => this.drawIsoWywrotMachine(ctx, engine),
      });
    }
    this.pushIsoWydawkaCrew(ctx, engine, items);

    // Komora Paliw (KP) — dobudówka, pracownik (spokojny!) + paliwiak
    items.push({
      depth: 1012 + 722,
      draw: () => this.drawIsoKpAnnexAndWorker(ctx, engine),
    });
    if (engine.kpStation.active) {
      items.push({
        depth: engine.kpStation.truckX + engine.kpStation.truckY,
        draw: () => this.drawIsoFuelTruck(ctx, engine),
      });
    }

    // Kołyska (K) — suwnica 3D + podjeżdżająca ŁK / wóz
    items.push({
      depth: 215 + 218 + 60, // most suwnicy malujemy nad wagonem i pojazdem
      draw: () => this.drawIsoKCrane(ctx, engine),
    });
    if (engine.kCrane.active) {
      const kPos = this.getKVehiclePose(engine);
      items.push({
        depth: kPos.x + kPos.y,
        draw: () => this.drawIsoKVehicle(ctx, engine, kPos),
      });
    }

    // Firma (F) — Land Rover
    if (engine.fRampLand.active) {
      const fPos = this.getFLandPose(engine);
      items.push({
        depth: fPos.x + fPos.y,
        draw: () => this.drawIsoFLand(ctx, engine, fPos),
      });
    }

    // Rozsypki
    for (const sp of engine.spills) {
      items.push({
        depth: sp.x + sp.y,
        draw: () => this.drawIsoSpill(ctx, engine, sp),
      });
    }

    // Wagony 3D
    for (const car of engine.cars) {
      items.push({
        depth: car.worldX + car.worldY,
        draw: () => this.drawIsoCar(ctx, car, engine),
      });
    }

    // Żółta lokomotywa LDS 3D (powiększona 1.18×)
    items.push({
      depth: engine.loco.worldX + engine.loco.worldY + 0.5,
      draw: () => this.drawIsoLocomotive(ctx, engine),
    });

    // Konwojent i operator
    items.push({
      depth: engine.konwojent.x + engine.konwojent.y + 0.8,
      draw: () => this.drawIsoKonwojent(ctx, engine),
    });
    if (!engine.operator.inLoco) {
      items.push({
        depth: engine.operator.x + engine.operator.y + 0.8,
        draw: () => this.drawIsoOperator(ctx, engine),
      });
    }

    items.sort((a, b) => a.depth - b.depth);
    for (const item of items) {
      item.draw();
    }

    // 4. Cząsteczki 3D (spaliny, iskry, przedmuchiwany pył, żwir/piach)
    this.drawIsoParticles(ctx, engine);

    // 5. Oświetlenie izometryczne i pyłki
    this.renderIsoLighting(ctx, engine);
    this.drawIsoAmbientDust(ctx, engine);

    // 6. Czytelne tabliczki stref, rozjazdów, % pyłu i podpowiedzi hover ponad ciemnością
    this.drawIsoZoneLabels(ctx, engine);
    this.drawIsoSwitchBadgesAndDustPills(ctx, engine);
    this.drawIsoHoverHint(ctx, engine);

    ctx.restore();

    // Delikatna winieta krawędzi
    const vigR = Math.hypot(viewW, viewH) * 0.58;
    const vig = ctx.createRadialGradient(viewW / 2, viewH / 2, vigR * 0.45, viewW / 2, viewH / 2, vigR);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4, 6, 10, 0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, viewW, viewH);
  }

  // ============ ELEMENTY SPĄGU (TOROWISKO, PYŁ, SPRZĘGI) ============

  private drawIsoTrackConditions(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const pulse = 0.55 + Math.sin(engine.time * 4) * 0.25;
    for (const e of BAKED_EDGES) {
      const cond = engine.trackConditions[e.id];
      if (!cond || cond === 'good') continue;
      const isHover = this.hoverHit.kind === 'damaged_edge' && this.hoverHit.id === e.id;
      if (cond === 'damaged') {
        this.drawIsoPolylineWorld(
          ctx,
          e.samples,
          1.1,
          isHover ? '#fca5a5' : `rgba(220, 38, 38, ${pulse})`,
          isHover ? 5 : 3.5,
          [4, 4]
        );
        const mid = sampleEdge(e.id, e.length * 0.5);
        this.drawIsoBox(ctx, mid.x, mid.y, 0.5, 7, 7, 2.5, 0, {
          top: '#ef4444',
          left: '#991b1b',
          right: '#7f1d1d',
          outline: '#140e0c',
        });
      } else {
        this.drawIsoPolylineWorld(
          ctx,
          e.samples,
          1.0,
          isHover ? '#fde68a' : 'rgba(217, 119, 6, 0.5)',
          isHover ? 4 : 2.8,
          [5, 6]
        );
      }
    }
  }

  private drawIsoDustTracksAndSwitches(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const shaftDustAvg =
      ((engine.switches.sw_s_1?.dust ?? 0) +
        (engine.switches.sw_s_2?.dust ?? 0) +
        (engine.switches.sw_s_3?.dust ?? 0) +
        (engine.switches.sw_s_4?.dust ?? 0)) /
      4;

    // Leciutko siwawe torowisko przy szybie S i zapylonych rozjazdach
    for (const e of BAKED_EDGES) {
      const fromSwId = getNode(e.from).switchId;
      const toSwId = getNode(e.to).switchId;
      const d1 = fromSwId ? engine.switches[fromSwId]?.dust ?? 0 : -1;
      const d2 = toSwId ? engine.switches[toSwId]?.dust ?? 0 : -1;
      let edgeDust = 0;
      if (d1 >= 0 && d2 >= 0) edgeDust = (d1 + d2) * 0.5;
      else if (d1 >= 0) edgeDust = d1;
      else if (d2 >= 0) edgeDust = d2;
      else if (e.zone === 'S') edgeDust = shaftDustAvg;
      if (e.zone === 'S') edgeDust = Math.max(edgeDust, shaftDustAvg * 0.9);
      if (edgeDust < 8) continue;

      const frac = Math.min(1, edgeDust / 100);
      this.drawIsoPolylineWorld(
        ctx,
        e.samples,
        0.9,
        `rgba(186, 184, 180, ${(frac * 0.24).toFixed(3)})`,
        11
      );
      this.drawIsoPolylineWorld(
        ctx,
        e.samples,
        1.0,
        `rgba(220, 217, 212, ${(frac * 0.16).toFixed(3)})`,
        5.5
      );
    }

    // Chmurki pyłu przy samych rozjazdach
    for (const def of SWITCH_DEFS) {
      const sw = engine.switches[def.id];
      if (!sw || sw.dust < 18) continue;
      const n = getNode(def.nodeId);
      const frac = Math.min(1, sw.dust / 100);
      const p = iso(n.x, n.y, 0.5);
      const rx = (10 + frac * 9) * ISO_SX;
      const ry = (10 + frac * 9) * ISO_SY;
      const grad = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, rx);
      grad.addColorStop(0, `rgba(214, 206, 196, ${0.24 + frac * 0.26})`);
      grad.addColorStop(1, 'rgba(168, 158, 146, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawIsoSwitchHighlights(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    for (const def of SWITCH_DEFS) {
      const sw = engine.switches[def.id];
      const activeEdgeId = sw.state === 0 ? def.mainEdge : def.divergeEdge;
      const activeEdge = getEdge(activeEdgeId);
      const isHover = this.hoverHit.kind === 'switch' && this.hoverHit.id === def.id;
      const fromStart = activeEdge.from === def.nodeId;
      const segLen = Math.min(22, activeEdge.length);
      const pts: { x: number; y: number }[] = [];
      for (let d = 0; d <= segLen; d += 4) {
        const dist = fromStart ? d : activeEdge.length - d;
        const p = sampleEdge(activeEdgeId, dist);
        pts.push({ x: p.x, y: p.y });
      }
      this.drawIsoPolylineWorld(
        ctx,
        pts,
        1.1,
        sw.locked ? '#ef4444' : sw.resistance > 1 ? '#f59e0b' : '#10b981',
        isHover ? 4.2 : 2.8
      );
    }
  }

  private drawIsoCouplingHooks(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const drawLink = (ax: number, ay: number, bx: number, by: number) => {
      if (Math.hypot(bx - ax, by - ay) < 4 || Math.hypot(bx - ax, by - ay) > 56) return;
      const pa = iso(ax, ay, 4);
      const pb = iso(bx, by, 4);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(Math.round((pa.x + pb.x) / 2 - 2), Math.round((pa.y + pb.y) / 2 - 2), 4, 4);
    };

    const front = engine.cars
      .filter((c) => c.coupledToLoco && c.slotIndex < 0)
      .sort((a, b) => b.slotIndex - a.slotIndex);
    const rear = engine.cars
      .filter((c) => c.coupledToLoco && c.slotIndex > 0)
      .sort((a, b) => a.slotIndex - b.slotIndex);
    const lx = engine.loco.worldX;
    const ly = engine.loco.worldY;
    if (front.length > 0) {
      drawLink(lx, ly, front[0].worldX, front[0].worldY);
      for (let i = 1; i < front.length; i++) {
        drawLink(front[i - 1].worldX, front[i - 1].worldY, front[i].worldX, front[i].worldY);
      }
    }
    if (rear.length > 0) {
      drawLink(lx, ly, rear[0].worldX, rear[0].worldY);
      for (let i = 1; i < rear.length; i++) {
        drawLink(rear[i - 1].worldX, rear[i - 1].worldY, rear[i].worldX, rear[i].worldY);
      }
    }

    // Długi nielegalny łańcuch do wekslowania między sąsiednimi torami
    if (engine.chainCarId) {
      const target = engine.cars.find((c) => c.id === engine.chainCarId);
      if (target) {
        const pa = iso(lx, ly, 4);
        const pb = iso(target.worldX, target.worldY, 4);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
        ctx.strokeStyle = Math.abs(engine.loco.speed) > 1.5 ? '#f97316' : '#cbd5e1';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const p of [pa, pb]) {
          ctx.fillStyle = '#f97316';
          ctx.fillRect(Math.round(p.x - 2), Math.round(p.y - 2), 4, 4);
        }
      }
    } else if (engine.chainMode) {
      const pl = iso(lx, ly, 1);
      ctx.save();
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.ellipse(pl.x, pl.y, 88 * ISO_SX, 88 * ISO_SY, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ============ OBIEKTY 3D SORTOWANE PO GŁĘBOKOŚCI ============

  private drawIsoSwitchLantern(ctx: CanvasRenderingContext2D, engine: MineGameEngine, id: string): void {
    const def = SWITCH_DEFS.find((s) => s.id === id);
    if (!def) return;
    const sw = engine.switches[id];
    const n = getNode(def.nodeId);
    const isHover = this.hoverHit.kind === 'switch' && this.hoverHit.id === id;
    const col = sw.locked ? '#dc2626' : sw.resistance > 1 ? '#f59e0b' : '#10b981';

    this.drawIsoBox(ctx, n.x, n.y, 0, 5, 5, 3, 0, {
      top: '#475569',
      left: '#334155',
      right: '#1e293b',
      outline: '#090c11',
    });
    this.drawIsoBox(ctx, n.x, n.y, 3, isHover ? 6 : 4.5, isHover ? 6 : 4.5, 4.5, 0, {
      top: isHover ? '#fef08a' : col,
      left: col,
      right: shadeHex(col, 0.72),
      outline: '#090c11',
    });
  }

  private drawIsoAirValve(
    ctx: CanvasRenderingContext2D,
    engine: MineGameEngine,
    ap: (typeof AIR_POINTS)[number]
  ): void {
    const isHover = this.hoverHit.kind === 'air_point' && this.hoverHit.id === ap.id;
    const maxDust = Math.max(0, ...ap.switchIds.map((sid) => engine.switches[sid]?.dust ?? 0));
    const needsBlow = maxDust >= 35;
    const pulse = Math.floor(engine.time * 3) % 2 === 0;
    const baseCol = needsBlow ? '#0284c7' : '#334155';

    // Mały kompaktowy słupek zaworu sprężonego powietrza
    this.drawIsoBox(ctx, ap.x, ap.y, 0, 5.5, 5.5, 8, 0, {
      top: '#bae6fd',
      left: baseCol,
      right: shadeHex(baseCol, 0.72),
      outline: isHover || (needsBlow && pulse) ? '#38bdf8' : '#090c11',
    });
    this.drawIsoBox(ctx, ap.x, ap.y, 2, 6.2, 6.2, 1.5, 0, {
      top: '#facc15',
      left: '#eab308',
      right: '#a16207',
    });
  }

  private drawIsoShaftGate(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const { x1, x2, y } = SHAFT_GATE;
    const mid = (x1 + x2) / 2;
    const halfSpan = (x2 - x1) / 2;
    const slide = engine.gateAnim * (halfSpan - 3);
    const leafW = Math.max(3, halfSpan - slide);
    const col = engine.gateOpen ? '#10b981' : '#b91c1c';
    this.drawIsoBox(ctx, x1 + leafW / 2, y, 0, leafW, 4, 12, 0, {
      top: engine.gateOpen ? '#34d399' : '#f59e0b',
      left: col,
      right: shadeHex(col, 0.72),
      outline: '#090c11',
    });
    this.drawIsoBox(ctx, mid + slide + leafW / 2, y, 0, leafW, 4, 12, 0, {
      top: engine.gateOpen ? '#34d399' : '#f59e0b',
      left: col,
      right: shadeHex(col, 0.72),
      outline: '#090c11',
    });
  }

  private drawIsoKpGate(
    ctx: CanvasRenderingContext2D,
    engine: MineGameEngine,
    kpGate: (typeof KP_GATES)['kp1'] | (typeof KP_GATES)['kp2']
  ): void {
    const open = engine.kpGateOpen[kpGate.id];
    const anim = engine.kpGateAnim[kpGate.id];
    const span = kpGate.x2 - kpGate.x1;
    const leafW = Math.max(4, span * (1 - anim * 0.85));
    const col = open ? '#10b981' : '#dc2626';
    this.drawIsoBox(ctx, kpGate.x1 + leafW / 2, kpGate.y, 0, leafW, 4, 11, 0, {
      top: open ? '#6ee7b7' : '#f87171',
      left: col,
      right: shadeHex(col, 0.7),
      outline: '#090c11',
    });
  }

  private drawIsoRzapGate(ctx: CanvasRenderingContext2D): void {
    this.drawIsoBox(ctx, RZAPIE_GATE.x, RZAPIE_GATE.y, 0, 5, 16, 10, 0, {
      top: '#38bdf8',
      left: '#0284c7',
      right: '#0369a1',
      outline: '#090c11',
    });
  }

  private drawIsoCrossingBarriers(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const open = engine.crossingOpen;
    const armZ = open ? 11 : 4;
    for (const by of [CROSSING_BARRIERS.topY, CROSSING_BARRIERS.bottomY]) {
      // Słupek
      this.drawIsoBox(ctx, CROSSING_BARRIERS.x1, by, 0, 4, 4, 12, 0, {
        top: '#94a3b8',
        left: '#475569',
        right: '#334155',
        outline: '#090c11',
      });
      // Ramię szlabanu (w górze lub opuszczone)
      this.drawIsoBox(
        ctx,
        (CROSSING_BARRIERS.x1 + CROSSING_BARRIERS.x2) / 2,
        by,
        armZ,
        open ? 14 : CROSSING_BARRIERS.x2 - CROSSING_BARRIERS.x1,
        2.5,
        2,
        0,
        {
          top: '#fef2f2',
          left: '#ef4444',
          right: '#b91c1c',
          outline: '#090c11',
        }
      );
    }
    // Sygnalizator drogowy 3D
    const sx = CROSSING_BARRIERS.signalX;
    const sy = CROSSING_BARRIERS.signalY;
    this.drawIsoBox(ctx, sx, sy, 0, 3, 3, 14, 0, {
      top: '#475569',
      left: '#334155',
      right: '#1e293b',
    });
    const sigCol = open ? '#ef4444' : '#22c55e';
    this.drawIsoBox(ctx, sx, sy, 14, 5, 5, 6, 0, {
      top: '#1e293b',
      left: sigCol,
      right: shadeHex(sigCol, 0.72),
      outline: '#090c11',
    });
  }

  private drawIsoShaftComplex(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    // 4 filary stalowej klatki szybowej 3D
    for (const [fx, fy] of [
      [794, 372],
      [834, 372],
      [794, 414],
      [834, 414],
    ]) {
      this.drawIsoBox(ctx, fx, fy, 0, 5, 5, 32, 0, {
        top: '#94a3b8',
        left: '#475569',
        right: '#334155',
        outline: '#090c11',
      });
    }
    // Górna rama szybu
    this.drawIsoBox(ctx, 814, 393, 30, 44, 46, 3, 0, {
      top: '#64748b',
      left: '#475569',
      right: '#334155',
      outline: '#090c11',
      highlight: '#cbd5e1',
    });
    // Klatka szybowa 3D (w górze / w środku szybu)
    if (engine.shaftCageAnim > 0.04) {
      const zOff = engine.shaftPhase === 'HOIST_UP' ? engine.shaftCageAnim * 26 : -engine.shaftCageAnim * 10;
      this.drawIsoBox(ctx, 814, 393, Math.max(0, 6 + zOff), 22, 28, 12, 0, {
        top: '#475569',
        left: engine.shaftCageCargo ? '#0284c7' : '#334155',
        right: '#1e293b',
        outline: '#facc15',
      });
    }
    // Wrota klatki (północ/południe)
    const closed = engine.shaftCageClosedAnim;
    if (closed > 0.2) {
      for (const cy of [374, 412]) {
        this.drawIsoBox(ctx, 814, cy, 0, 26 * closed, 3, 12, 0, {
          top: '#facc15',
          left: '#991b1b',
          right: '#7f1d1d',
          outline: '#090c11',
        });
      }
    }
    // Północny zapychak i południowy wypychak
    if (engine.shaftPusherInAnim > 0.02) {
      const len = engine.shaftPusherInAnim * 38;
      this.drawIsoBox(ctx, 814, 344 + len / 2, 2, 6, len, 4, 0, {
        top: '#cbd5e1',
        left: '#facc15',
        right: '#ca8a04',
        outline: '#090c11',
      });
    }
    if (engine.shaftPusherOutAnim > 0.02) {
      const len = engine.shaftPusherOutAnim * 44;
      this.drawIsoBox(ctx, 814, 404 + len / 2, 2, 6, len, 4, 0, {
        top: '#cbd5e1',
        left: '#fb923c',
        right: '#c2410c',
        outline: '#090c11',
      });
    }
    // Kołowrót 3D + lina
    this.drawIsoBox(ctx, 772, 385, 0, 12, 12, 9, 0, {
      top: engine.winchActive ? '#f59e0b' : '#64748b',
      left: '#475569',
      right: '#334155',
      outline: '#090c11',
    });
    if (engine.winchActive && engine.winchTargetCarId) {
      const car = engine.cars.find((c) => c.id === engine.winchTargetCarId);
      if (car) {
        this.drawIsoPolylineWorld(
          ctx,
          [
            { x: 772, y: 385 },
            { x: car.worldX, y: car.worldY },
          ],
          4,
          '#fde047',
          1.5,
          [4, 2]
        );
      }
    }
    // Budka sygnalisty („kapciora”) z pulpitem
    this.drawIsoBox(ctx, 870, 392, 0, 26, 36, 3, 0, {
      top: '#475569',
      left: '#334155',
      right: '#1e293b',
      outline: '#090c11',
    });
    this.drawIsoBox(ctx, 859, 388, 3, 6, 18, 9, 0, {
      top: '#64748b',
      left: '#1e293b',
      right: '#0f172a',
      outline: '#090c11',
    });
    // Migające diody na pulpicie
    const busy = engine.shaftPhase !== 'IDLE' || engine.isPeopleTransportActive();
    const lamp = Math.floor(engine.time * (busy ? 5 : 1.2)) % 3;
    const pLed = iso(858, 383 + lamp * 5, 11);
    ctx.fillStyle = lamp === 0 ? '#4ade80' : lamp === 1 ? '#fde047' : '#f87171';
    ctx.fillRect(Math.round(pLed.x - 1.5), Math.round(pLed.y - 1.5), 3, 3);
  }

  private drawIsoShaftSignalman(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    // Spokojny sygnalista w budce — bez wymachiwania narzędziem!
    this.drawIsoMiner(ctx, 870, 392, Math.PI, 0, false, false, engine.time, {
      suit: '#047857',
      stripe: '#fef08a',
      pants: '#1e293b',
      helmet: '#f8fafc',
      lamp: '#fef08a',
    });
  }

  private drawIsoWydawkaProps(ctx: CanvasRenderingContext2D, _engine: MineGameEngine): void {
    // Stół ślusarski
    this.drawIsoBox(ctx, 682, 816, 0, 14, 24, 9, 0, {
      top: '#92623a',
      left: '#6e472b',
      right: '#4a2e1a',
      outline: '#090c11',
    });
    // Spawarka + butle gazowe
    this.drawIsoBox(ctx, 738, 804, 0, 9, 9, 10, 0, {
      top: '#0284c7',
      left: '#0369a1',
      right: '#1e3a5f',
      outline: '#090c11',
    });
    this.drawIsoBox(ctx, 748, 804, 0, 5, 5, 13, 0, {
      top: '#94a3b8',
      left: '#475569',
      right: '#334155',
      outline: '#090c11',
    });
    // Czerwona gaśnica
    this.drawIsoBox(ctx, 700, 802, 0, 4.5, 4.5, 10, 0, {
      top: '#ef4444',
      left: '#dc2626',
      right: '#991b1b',
      outline: '#090c11',
    });
  }

  private drawIsoWywrotMachine(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const m = engine.wywrotMachine;
    const cx = 722;
    const cy = 835;
    const sprKey: SpriteKey = m.machineKind === 'loader' ? 'machine_lk' : 'machine_truck';
    if (!this.drawIsoSprite(ctx, cx, cy, 0, sprKey, 52, false, { shadowRx: 20, shadowRy: 10 })) {
      const main =
        m.machineKind === 'loader'
          ? '#eab308'
          : m.machineKind === 'haul_truck'
          ? '#d97706'
          : '#f59e0b';
      if (m.tiresRemaining > 0) {
        for (const [ox, oy] of [
          [-12, -10],
          [12, -10],
          [-12, 10],
          [12, 10],
        ]) {
          this.drawIsoBox(ctx, cx + ox, cy + oy, 0, 8, 5, 6, 0, {
            top: '#292524',
            left: '#1c1917',
            right: '#0c0a09',
          });
        }
      }
      this.drawIsoBox(ctx, cx, cy, 3, 36, 18, 10, 0, {
        top: main,
        left: shadeHex(main, 0.85),
        right: shadeHex(main, 0.65),
        outline: '#090c11',
        highlight: '#fef08a',
      });
      if (m.machineKind === 'loader') {
        this.drawIsoBox(ctx, cx - 22, cy, 2, 9, 18, 7, 0, {
          top: '#64748b',
          left: '#475569',
          right: '#334155',
          outline: '#090c11',
        });
      }
    }
    // Błysk cięcia palnikiem podczas rozbiórki
    if (m.stage === 'CUTTING' && Math.floor(engine.time * 8) % 2 === 0) {
      const cutP = iso(cx - 8 + (m.progress / 100) * 16, cy, 9);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(Math.round(cutP.x - 1.5), Math.round(cutP.y - 1.5), 3, 3);
    }
    // Pasek postępu nad maszyną
    const pTop = iso(cx, cy, 24);
    ctx.fillStyle = '#090c11';
    ctx.fillRect(Math.round(pTop.x - 16), Math.round(pTop.y - 3), 32, 4);
    ctx.fillStyle = m.stage === 'WAIT_FLATBED' ? '#ef4444' : '#38bdf8';
    ctx.fillRect(Math.round(pTop.x - 15), Math.round(pTop.y - 2), Math.round(30 * (m.progress / 100)), 2);
  }

  private pushIsoWydawkaCrew(
    ctx: CanvasRenderingContext2D,
    engine: MineGameEngine,
    items: DrawItem[]
  ): void {
    const m = engine.wywrotMachine;
    const t = engine.time;
    const cutting = m.active && m.stage === 'CUTTING';
    const waiting = m.active && m.stage === 'WAIT_FLATBED';

    const wx = cutting ? 718 + Math.sin(t * 2.2) * 8 : 708;
    const wy = cutting ? 816 : 810;
    items.push({
      depth: wx + wy,
      draw: () => {
        this.drawIsoMiner(ctx, wx, wy, Math.PI / 2, t * 4, false, cutting, t, {
          suit: '#334155',
          stripe: '#f97316',
          pants: '#0f172a',
          helmet: '#1e293b',
          lamp: cutting ? '#38bdf8' : '#64748b',
        });
        if (cutting && Math.sin(t * 35) > -0.2) {
          const arc = iso(wx + 4, wy + 8, 9);
          const g = ctx.createRadialGradient(arc.x, arc.y, 1, arc.x, arc.y, 12);
          g.addColorStop(0, 'rgba(224,242,254,0.95)');
          g.addColorStop(0.5, 'rgba(56,189,248,0.5)');
          g.addColorStop(1, 'rgba(56,189,248,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(arc.x, arc.y, 12, 0, Math.PI * 2);
          ctx.fill();
        }
      },
    });
    const h1x = m.active ? 715 + Math.cos(t * 1.8) * 9 : 716;
    const h1y = m.active ? 856 : 860;
    items.push({
      depth: h1x + h1y,
      draw: () =>
        this.drawIsoMiner(ctx, h1x, h1y, -Math.PI / 2, t * 4, m.active && !waiting, cutting, t, {
          suit: '#15803d',
          stripe: '#fde047',
          pants: '#1c1917',
          helmet: '#eab308',
          lamp: '#fef08a',
        }),
    });
    const h2x = waiting ? 762 : 756 + Math.sin(t * 1.4) * 3;
    const h2y = m.active ? 835 + Math.cos(t * 1.6) * 8 : 836;
    items.push({
      depth: h2x + h2y,
      draw: () =>
        this.drawIsoMiner(ctx, h2x, h2y, 0, t * 4, m.active, waiting, t, {
          suit: '#c2410c',
          stripe: '#fef08a',
          pants: '#1e293b',
          helmet: '#eab308',
          lamp: '#fef08a',
        }),
    });
  }

  private drawIsoKpAnnexAndWorker(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    // Dystrybutor paliwa 3D + budka dobudówki
    this.drawIsoBox(ctx, 1004, 722, 0, 12, 16, 14, 0, {
      top: '#f59e0b',
      left: '#b45309',
      right: '#78350f',
      outline: '#090c11',
    });
    const wx = engine.kpStation.active ? 1018 : 1014;
    const wy = engine.kpStation.active ? 726 : 720;
    // Spokojny pracownik KP (bez wymachiwania)
    this.drawIsoMiner(ctx, wx, wy, 0, 0, false, false, engine.time, {
      suit: '#1d4ed8',
      stripe: '#facc15',
      pants: '#1e293b',
      helmet: '#f59e0b',
      lamp: '#fef08a',
    });
  }

  private drawIsoFuelTruck(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const st = engine.kpStation;
    const ang = st.truckAngle;
    const c = Math.cos(ang);
    const s = Math.sin(ang);

    if (st.phase === 'FUELING') {
      this.drawIsoPolylineWorld(
        ctx,
        [
          { x: 1008, y: 722 },
          { x: st.truckX - c * 10, y: st.truckY - s * 10 },
        ],
        7,
        '#0f172a',
        2.2
      );
    }

    const flipFuel = Math.abs(Math.sin(ang)) > Math.abs(Math.cos(ang)) ? false : true;
    if (!this.drawIsoSprite(ctx, st.truckX, st.truckY, 0, 'machine_paliwiak', 66, flipFuel, { shadowRx: 24, shadowRy: 11 })) {
      // Fallback 3D gdy sprite jeszcze się ładuje
      this.drawIsoBox(ctx, st.truckX, st.truckY, 1.5, 50, 19, 5, ang, {
        top: '#334155',
        left: '#1e293b',
        right: '#0f172a',
        outline: '#090c11',
      });
      this.drawIsoCylinder(ctx, st.truckX - c * 9, st.truckY - s * 9, 5, 29, 7.2, ang, {
        main: '#f59e0b',
        dark: '#b45309',
        light: '#fde68a',
        end: '#1e293b',
        band: '#1e293b',
      });
      this.drawIsoBox(ctx, st.truckX + c * 15, st.truckY + s * 15, 6, 14, 17, 11, ang, {
        top: '#facc15',
        left: '#eab308',
        right: '#a16207',
        outline: '#090c11',
        highlight: '#fef9c3',
      });
    }
    if (st.phase === 'FUELING') {
      const top = iso(st.truckX, st.truckY, 26);
      ctx.fillStyle = '#090c11';
      ctx.fillRect(Math.round(top.x - 16), Math.round(top.y - 3), 32, 4);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(Math.round(top.x - 15), Math.round(top.y - 2), Math.round(30 * (st.progress / 100)), 2);
    }
  }

  private getKVehiclePose(engine: MineGameEngine): { x: number; y: number; rot: number } {
    const kc = engine.kCrane;
    const t = Math.max(0, Math.min(1, kc.vehicleX));
    const leaving = kc.phase === 'LEAVING';
    if (t < 0.48) {
      const u = t / 0.48;
      return { x: 64 + (248 - 64) * u, y: 322, rot: leaving ? Math.PI : 0 };
    }
    const u = (t - 0.48) / 0.52;
    const stopY = kc.vehicleType === 'loader' ? 228 : 222;
    const rot =
      kc.vehicleType === 'truck' ? Math.PI / 2 : leaving ? Math.PI / 2 : -Math.PI / 2;
    return { x: 248, y: 322 + (stopY - 322) * u, rot };
  }

  private drawIsoKVehicle(
    ctx: CanvasRenderingContext2D,
    engine: MineGameEngine,
    pos: { x: number; y: number; rot: number }
  ): void {
    const kc = engine.kCrane;
    const c = Math.cos(pos.rot);
    const s = Math.sin(pos.rot);
    const onApproachHoriz = Math.abs(c) >= Math.abs(s);

    if (kc.vehicleType === 'loader') {
      // Na dojeździe z lewej (↘) -> machine_lk; podczas jazdy w górę pod suwnicę (↗) -> machine_lk_back (łyżką pod suwnicę!)
      const key: SpriteKey = onApproachHoriz ? 'machine_lk' : 'machine_lk_back';
      const flip = onApproachHoriz ? c < 0 : false;
      const drew = this.drawIsoSprite(ctx, pos.x, pos.y, 0, key, 50, flip, { shadowRx: 18, shadowRy: 9 });
      if (!drew) {
        this.drawIsoBox(ctx, pos.x - c * 8, pos.y - s * 8, 2, 16, 15, 9, pos.rot, {
          top: '#eab308',
          left: '#ca8a04',
          right: '#92400e',
          outline: '#090c11',
        });
        this.drawIsoBox(ctx, pos.x + c * 6, pos.y + s * 6, 2, 13, 15, 11, pos.rot, {
          top: '#facc15',
          left: '#eab308',
          right: '#a16207',
          outline: '#090c11',
        });
        this.drawIsoBox(ctx, pos.x + c * 17, pos.y + s * 17, 1, 9, 19, 6, pos.rot, {
          top: '#94a3b8',
          left: '#64748b',
          right: '#334155',
          outline: '#090c11',
        });
      }
      if (kc.phase === 'LEAVING' || kc.progress > 55) {
        this.drawIsoBox(ctx, pos.x + c * 14, pos.y + s * 14, 7, 6, 12, 4, pos.rot, {
          top: CARGO_CATALOG[kc.cargoWanted].color,
          left: shadeHex(CARGO_CATALOG[kc.cargoWanted].color, 0.8),
          right: shadeHex(CARGO_CATALOG[kc.cargoWanted].color, 0.62),
        });
      }
    } else {
      // Wóz oddziałowy cofający paką na wstecznym pod suwnicę K
      const flip = onApproachHoriz ? c < 0 : true;
      const drew = this.drawIsoSprite(ctx, pos.x, pos.y, 0, 'machine_truck', 52, flip, { shadowRx: 19, shadowRy: 9 });
      if (!drew) {
        this.drawIsoBox(ctx, pos.x - c * 8, pos.y - s * 8, 2, 22, 16, 8, pos.rot, {
          top: '#475569',
          left: '#334155',
          right: '#1e293b',
          outline: '#090c11',
        });
        this.drawIsoBox(ctx, pos.x + c * 10, pos.y + s * 10, 2, 13, 16, 11, pos.rot, {
          top: '#facc15',
          left: '#eab308',
          right: '#a16207',
          outline: '#090c11',
        });
      }
      if (kc.phase === 'LEAVING' || kc.progress > 55) {
        this.drawIsoBox(ctx, pos.x - c * 6, pos.y - s * 6, 9, 14, 10, 4, pos.rot, {
          top: CARGO_CATALOG[kc.cargoWanted].color,
          left: shadeHex(CARGO_CATALOG[kc.cargoWanted].color, 0.8),
          right: shadeHex(CARGO_CATALOG[kc.cargoWanted].color, 0.62),
        });
      }
    }
  }

  private drawIsoKCrane(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const kc = engine.kCrane;
    const tx = kc.trolleyY; // 188..246 w prawo nad drogę!
    // 4 filary suwnicy bramowej K (wychodzącej nad tor i drogę!)
    for (const [px, py] of [
      [172, 198],
      [272, 198],
      [172, 232],
      [272, 232],
    ]) {
      this.drawIsoBox(ctx, px, py, 0, 5, 5, 25, 0, {
        top: '#facc15',
        left: '#eab308',
        right: '#a16207',
        outline: '#090c11',
      });
    }
    // Belka mostu suwnicy
    this.drawIsoBox(ctx, 222, 215, 24, 108, 10, 4, 0, {
      top: '#fde047',
      left: '#eab308',
      right: '#b45309',
      outline: '#090c11',
    });
    // Ruchomy wózek suwnicy + lina + hak
    this.drawIsoBox(ctx, tx, 215, 21, 9, 8, 5, 0, {
      top: '#94a3b8',
      left: '#475569',
      right: '#334155',
      outline: '#090c11',
    });
    const pTop = iso(tx, 215, 21);
    const hookZ = kc.phase === 'LOADING' ? 11 : 16;
    const pBot = iso(tx, 215, hookZ);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(pTop.x, pTop.y);
    ctx.lineTo(pBot.x, pBot.y);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(Math.round(pBot.x - 2), Math.round(pBot.y - 2), 4, 4);
  }

  private getFLandPose(engine: MineGameEngine): { x: number; y: number; rot: number } {
    const u = Math.max(0, Math.min(1, engine.fRampLand.x));
    const leaving = engine.fRampLand.phase === 'LEAVING';
    if (u < 0.3) {
      const p = u / 0.3;
      return { x: 64 + (248 - 64) * p, y: 322, rot: leaving ? Math.PI : 0 };
    }
    if (u < 0.78) {
      const p = (u - 0.3) / 0.48;
      return { x: 248, y: 322 + (620 - 322) * p, rot: leaving ? -Math.PI / 2 : Math.PI / 2 };
    }
    const p = (u - 0.78) / 0.22;
    return { x: 248 + (376 - 248) * p, y: 620, rot: leaving ? Math.PI : 0 };
  }

  private drawIsoFLand(
    ctx: CanvasRenderingContext2D,
    engine: MineGameEngine,
    pos: { x: number; y: number; rot: number }
  ): void {
    const c = Math.cos(pos.rot);
    const s = Math.sin(pos.rot);
    const flip = Math.abs(c) >= Math.abs(s) ? c < 0 : s > 0;
    if (!this.drawIsoSprite(ctx, pos.x, pos.y, 0, 'machine_land', 44, flip, { shadowRx: 15, shadowRy: 8 })) {
      this.drawIsoBox(ctx, pos.x, pos.y, 1.5, 32, 15, 5, pos.rot, {
        top: '#475569',
        left: '#334155',
        right: '#1e293b',
        outline: '#090c11',
      });
      this.drawIsoBox(ctx, pos.x + c * 8, pos.y + s * 8, 6, 13, 14, 8, pos.rot, {
        top: '#94a3b8',
        left: '#64748b',
        right: '#475569',
        outline: '#090c11',
      });
      if (engine.fRampLand.phase === 'LEAVING') {
        this.drawIsoBox(ctx, pos.x - c * 7, pos.y - s * 7, 6, 12, 11, 7, pos.rot, {
          top: '#3b82f6',
          left: '#2563eb',
          right: '#1d4ed8',
          outline: '#090c11',
        });
      }
    }
  }

  private drawIsoSpill(
    ctx: CanvasRenderingContext2D,
    engine: MineGameEngine,
    sp: MineGameEngine['spills'][number]
  ): void {
    const def = CARGO_CATALOG[sp.cargo];
    const hover = this.hoverHit.kind === 'spill' && this.hoverHit.id === sp.id;
    const pulse = Math.floor(engine.time * 3) % 2 === 0;
    this.drawIsoBox(ctx, sp.x, sp.y, 0, 10, 10, 4, 0, {
      top: def.accent,
      left: def.color,
      right: shadeHex(def.color, 0.72),
      outline: hover ? '#fef08a' : pulse ? '#ef4444' : '#090c11',
    });
  }

  private drawIsoCar(
    ctx: CanvasRenderingContext2D,
    car: MineGameEngine['cars'][number],
    engine: MineGameEngine
  ): void {
    const def = CARGO_CATALOG[car.cargo];
    const isHover = this.hoverHit.kind === 'car' && this.hoverHit.id === car.id;
    const outline = isHover ? '#fef08a' : car.coupledToLoco ? '#fbbf24' : '#090c11';
    const cx = car.worldX;
    const cy = car.worldY;
    const ang = car.angle;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const flipX = Math.abs(s) > Math.abs(c); // poziome tory -> SE (false), pionowe -> SW (true)

    let spriteKey: SpriteKey = 'car_flatbed_cargo';
    let drawW = 40;
    let alpha = 1;
    if (car.cargo === 'PALIWO_PELNE') {
      spriteKey = 'car_tanker';
    } else if (car.cargo === 'PALIWO_PUSTE') {
      spriteKey = 'car_tanker';
      alpha = 0.72;
    } else if (car.cargo === 'OLEJ_SILNIKOWY' || car.cargo === 'OLEJ_HV') {
      spriteKey = 'car_tanker_oil';
    } else if (car.cargo === 'KONTENER_F' || car.cargo === 'MW' || car.cargo === 'LADUNEK_P') {
      spriteKey = 'car_container';
    } else if (
      car.cargo === 'WOZ_RZAPIE_PELNY' ||
      car.cargo === 'ZWIR' ||
      car.cargo === 'PIACH' ||
      car.cargo === 'OBUDOWY'
    ) {
      spriteKey = 'car_minecar';
    } else if (car.cargo === 'WOZ_RZAPIE_PUSTY') {
      spriteKey = 'car_minecar';
      alpha = 0.72;
    } else if (def.visual === 'timber') {
      spriteKey = 'car_timber';
      if (car.cargo === 'STOJAKI' || car.cargo === 'RURY_GW') drawW = 46;
    } else if (car.cargo === 'PUSTY') {
      spriteKey = 'car_flatbed_empty';
    }

    const drewSprite = this.drawIsoSprite(ctx, cx, cy, 0, spriteKey, drawW, flipX, {
      alpha,
      shadowRx: drawW * 0.36,
      shadowRy: drawW * 0.16,
      hoverColor: isHover ? '#fef08a' : car.coupledToLoco ? '#fbbf24' : undefined,
    });

    if (!drewSprite) {
      // Fallback 3D dopóki PNG się ładuje
      this.drawIsoBox(ctx, cx, cy, 0.8, 22, 11, 3.2, ang, {
        top: '#475569',
        left: '#292524',
        right: '#1c1917',
        outline,
      });
      if (def.visual === 'tanker') {
        const empty = car.cargo === 'PALIWO_PUSTE';
        this.drawIsoCylinder(ctx, cx, cy, 3.2, 20, 4.9, ang, {
          main: empty ? '#64748b' : def.color,
          dark: shadeHex(empty ? '#475569' : def.color, 0.72),
          light: empty ? '#94a3b8' : def.accent,
          end: '#1e293b',
          band: '#0f172a',
        });
      } else if (def.visual === 'container') {
        this.drawIsoBox(ctx, cx, cy, 4, 21, 10.5, 9.5, ang, {
          top: def.accent,
          left: def.color,
          right: shadeHex(def.color, 0.74),
          outline,
          highlight: 'rgba(255,255,255,0.28)',
        });
      } else if (def.visual === 'minecar') {
        const empty = car.cargo === 'PUSTY' || car.cargo === 'WOZ_RZAPIE_PUSTY';
        this.drawIsoBox(ctx, cx, cy, 4, 19, 10.5, 6.2, ang, {
          top: empty ? '#1e293b' : def.color,
          left: '#475569',
          right: '#334155',
          outline,
        });
      } else if (def.visual === 'timber') {
        const isLong = car.cargo === 'STOJAKI' || car.cargo === 'RURY_GW';
        this.drawIsoBox(ctx, cx, cy, 4, isLong ? 28 : 21, 7, 3.5, ang, {
          top: def.accent,
          left: def.color,
          right: shadeHex(def.color, 0.7),
          outline: '#090c11',
        });
      } else if (car.cargo !== 'PUSTY') {
        this.drawIsoBox(ctx, cx, cy, 4, 17, 8.5, 5.2, ang, {
          top: def.accent,
          left: def.color,
          right: shadeHex(def.color, 0.74),
          outline: '#090c11',
        });
      }
    }

    if (car.cargo === 'MW') {
      const p = iso(cx, cy, 17);
      ctx.font = 'bold 6.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(Math.round(p.x - 8), Math.round(p.y - 4), 16, 8);
      ctx.fillStyle = '#fef08a';
      ctx.fillText('MW', Math.round(p.x), Math.round(p.y + 2));
    } else if (car.cargo === 'PALIWO_PUSTE') {
      const p = iso(cx, cy, 17);
      ctx.font = 'bold 6px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.fillRect(Math.round(p.x - 12), Math.round(p.y - 4), 24, 7);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('PUSTY', Math.round(p.x), Math.round(p.y + 1.5));
    }

    // Mała etykieta oddziału nad wagonem
    if (car.department) {
      const p = iso(cx, cy, 19);
      ctx.font = 'bold 6.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(9, 12, 17, 0.88)';
      ctx.fillRect(Math.round(p.x - 9), Math.round(p.y - 5), 18, 8);
      ctx.fillStyle = '#fef08a';
      ctx.fillText(car.department, Math.round(p.x), Math.round(p.y + 1.5));
    }

    if (car.damagedLoad && Math.floor(engine.time * 4) % 2 === 0) {
      const p = iso(cx, cy, 16);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(Math.round(p.x - 2), Math.round(p.y - 2), 4, 4);
    }
  }

  private drawIsoLocomotive(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const l = engine.loco;
    const scale = 1.18;
    const ang = l.angle + (l.derailed ? 0.25 : 0);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const cx = l.worldX;
    const cy = l.worldY;
    const flipX = Math.abs(s) > Math.abs(c);
    const hoverCol =
      this.hoverHit.kind === 'loco_front' || this.hoverHit.kind === 'loco_rear'
        ? '#7dd3fc'
        : undefined;

    const drew = this.drawIsoSprite(ctx, cx, cy, 0, 'lds_loco', 54, flipX, {
      shadowRx: 21,
      shadowRy: 10,
      anchorY: 0.67,
      hoverColor: hoverCol,
    });

    if (!drew) {
      // Fallback 3D gdy sprite jeszcze się ładuje
      const pShadow = iso(cx, cy, 0);
      ctx.fillStyle = 'rgba(4, 6, 10, 0.58)';
      ctx.beginPath();
      ctx.ellipse(pShadow.x, pShadow.y + 1, 20, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      this.drawIsoBox(ctx, cx, cy, 1, 29 * scale, 12.2 * scale, 4.2, ang, {
        top: '#3f3f46',
        left: '#27272a',
        right: '#18181b',
        outline: '#090c11',
      });
      this.drawIsoBox(ctx, cx, cy, 5, 11 * scale, 10.6 * scale, 7.2, ang, {
        top: '#facc15',
        left: '#eab308',
        right: '#a16207',
        outline: '#090c11',
        highlight: '#fef9c3',
      });
    }

    // Delikatny niebieski znacznik aktywnej kabiny operatora
    if (engine.operator.inLoco) {
      const sign = engine.operator.cabSide === 'front' ? 1 : -1;
      const pCab = iso(cx + c * 8.6 * scale * sign, cy + s * 8.6 * scale * sign, 16);
      ctx.fillStyle = '#1d4ed8';
      ctx.beginPath();
      ctx.arc(pCab.x, pCab.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#93c5fd';
      ctx.beginPath();
      ctx.arc(pCab.x - 0.7, pCab.y - 0.7, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Reflektory przód / tył
    const headOn = l.headlightOn && engine.operator.inLoco;
    const frontWhite = headOn && engine.operator.cabSide === 'front';
    const rearWhite = headOn && engine.operator.cabSide === 'rear';
    for (const [sign, isWhite] of [
      [1, frontWhite],
      [-1, rearWhite],
    ] as [number, boolean][]) {
      for (const lat of [-3.4, 3.4]) {
        const lp = iso(
          cx + c * 15 * scale * sign - s * lat,
          cy + s * 15 * scale * sign + c * lat,
          7
        );
        ctx.fillStyle = isWhite ? '#fef9c3' : '#ef4444';
        ctx.fillRect(Math.round(lp.x - 1.5), Math.round(lp.y - 1.5), 3, 3);
      }
    }

    if (l.derailed) {
      const pTop = iso(cx, cy, 26);
      ctx.font = 'bold 7px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(Math.round(pTop.x - 24), Math.round(pTop.y - 5), 48, 10);
      ctx.fillStyle = '#fecaca';
      ctx.fillText('WYKOLEJONA', Math.round(pTop.x), Math.round(pTop.y + 2.5));
    }
  }

  private drawIsoMiner(
    ctx: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    angle: number,
    walkPhase: number,
    moving: boolean,
    working: boolean,
    time: number,
    palette: { suit: string; stripe: string; pants: string; helmet: string; lamp: string }
  ): void {
    const p = iso(wx, wy, 0);
    const sx = Math.round(p.x);
    const sy = Math.round(p.y);
    const bob = moving ? Math.abs(Math.round(Math.sin(walkPhase) * 1.4)) : 0;
    const stride = moving ? Math.round(Math.sin(walkPhase) * 2) : 0;
    const armWork = working ? Math.round(Math.sin(time * 12) * 2) : 0;

    // Cień
    ctx.fillStyle = 'rgba(4, 6, 10, 0.55)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1, 5.5, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Nogi / buty
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(sx - 3 + stride, sy - 5, 3, 5);
    ctx.fillRect(sx + 0 - stride, sy - 5, 3, 5);
    ctx.fillStyle = palette.pants;
    ctx.fillRect(sx - 2 + stride, sy - 5, 2, 3);
    ctx.fillRect(sx + 1 - stride, sy - 5, 2, 3);

    // Tułów / kurtka z pasami odblaskowymi H
    ctx.fillStyle = '#090c11';
    ctx.fillRect(sx - 4, sy - 12 - bob, 8, 8);
    ctx.fillStyle = palette.suit;
    ctx.fillRect(sx - 3, sy - 11 - bob, 6, 6);
    ctx.fillStyle = palette.stripe;
    ctx.fillRect(sx - 3, sy - 7 - bob, 6, 1);
    ctx.fillRect(sx - 2, sy - 11 - bob, 1, 4);
    ctx.fillRect(sx + 1, sy - 11 - bob, 1, 4);

    // Narzędzie w dłoni tylko u pracujących (konwojent / spawacz / pomocnicy)
    if (working) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(sx + 3, sy - 10 - bob + armWork, 4, 1);
    }

    // Głowa i hełm górniczy 3D z lampą czołową
    ctx.fillStyle = '#090c11';
    ctx.fillRect(sx - 3, sy - 17 - bob, 6, 5);
    ctx.fillStyle = '#e3ad82';
    ctx.fillRect(sx - 2, sy - 14 - bob, 4, 2);
    ctx.fillStyle = palette.helmet;
    ctx.fillRect(sx - 3, sy - 17 - bob, 6, 3);
    ctx.fillRect(sx - 2, sy - 18 - bob, 4, 1);
    // Błysk lampy na przodzie hełmu
    const lampOff = Math.cos(angle) >= 0 ? 1 : -2;
    ctx.fillStyle = palette.lamp;
    ctx.fillRect(sx + lampOff, sy - 16 - bob, 2, 2);
  }

  private drawIsoOperator(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const op = engine.operator;
    this.drawIsoMiner(ctx, op.x, op.y, op.angle, op.walkPhase, op.path.length > 0, false, engine.time, {
      suit: '#0284c7',
      stripe: '#e0f2fe',
      pants: '#1e3a5f',
      helmet: '#2563eb', // Operator = niebieski kask!
      lamp: '#e0f2fe',
    });
  }

  private drawIsoKonwojent(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const k = engine.konwojent;
    const moving = k.task.type !== 'IDLE' && k.path.length > 0;
    const working =
      k.task.type === 'REPAIR_TRACK' ||
      k.task.type === 'PICKUP_SPILL' ||
      (k.task.type !== 'IDLE' && k.path.length === 0);
    this.drawIsoMiner(ctx, k.x, k.y, k.angle, k.walkPhase, moving, working, engine.time, {
      suit: '#ea580c',
      stripe: '#fde047',
      pants: '#292524',
      helmet: '#8b4513', // Konwojent = brązowy kask!
      lamp: '#fef08a',
    });
    if (k.task.type === 'REPAIR_TRACK' || k.task.type === 'PICKUP_SPILL') {
      const pTop = iso(k.x, k.y, 23);
      ctx.fillStyle = '#090c11';
      ctx.fillRect(Math.round(pTop.x - 10), Math.round(pTop.y - 2), 20, 4);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(Math.round(pTop.x - 9), Math.round(pTop.y - 1), Math.round(18 * k.task.progress), 2);
    }
  }

  // ============ CZĄSTECZKI, OŚWIETLENIE I ETYKIETY ============

  private drawIsoParticles(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    for (const p of engine.particles) {
      const t = Math.max(0, Math.min(1, 1 - p.life / p.maxLife));
      const z = p.kind === 'smoke' ? 14 + (1 - t) * 18 : p.kind === 'dust' ? 4 + (1 - t) * 9 : 8;
      const ip = iso(p.x, p.y, z);
      ctx.globalAlpha = t * (p.kind === 'smoke' ? 0.5 : p.kind === 'dust' ? 0.65 : 0.95);
      ctx.fillStyle = p.color;
      const sz = Math.max(1.5, p.kind === 'smoke' ? p.size * (1 + (1 - t)) : p.size);
      ctx.fillRect(Math.round(ip.x - sz / 2), Math.round(ip.y - sz / 2), Math.round(sz), Math.round(sz));
    }
    ctx.globalAlpha = 1;
  }

  private renderIsoLighting(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const lctx = this.lightCanvas.getContext('2d');
    if (!lctx) return;
    const lw = this.lightCanvas.width;
    const lh = this.lightCanvas.height;
    const hs = 0.5;

    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, lw, lh);
    lctx.fillStyle = 'rgba(8, 10, 16, 0.50)';
    lctx.fillRect(0, 0, lw, lh);

    lctx.globalCompositeOperation = 'destination-out';
    const punchEllipse = (wx: number, wy: number, rWorld: number) => {
      const p = iso(wx, wy, 4);
      const rx = rWorld * ISO_SX * hs;
      const ry = rWorld * ISO_SY * hs * 1.15;
      lctx.save();
      lctx.translate(p.x * hs, p.y * hs);
      lctx.scale(1, ry / Math.max(1, rx));
      const g = lctx.createRadialGradient(0, 0, 2, 0, 0, rx);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.68)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.arc(0, 0, rx, 0, Math.PI * 2);
      lctx.fill();
      lctx.restore();
    };

    for (const lamp of LAMP_DEFS) {
      if (lamp.upgradeable && !engine.progress.unlockedLamps.includes(lamp.id)) continue;
      const flicker = 1 + Math.sin(engine.time * 2.5 + lamp.x) * 0.02;
      punchEllipse(lamp.x, lamp.y, lamp.radius * flicker);
    }
    if (engine.loco.headlightOn) {
      punchEllipse(engine.loco.worldX, engine.loco.worldY, engine.operator.inLoco ? 105 : 65);
      if (engine.operator.inLoco) {
        const ang = engine.operator.cabSide === 'front' ? engine.loco.angle : engine.loco.angle + Math.PI;
        punchEllipse(
          engine.loco.worldX + Math.cos(ang) * 72,
          engine.loco.worldY + Math.sin(ang) * 72,
          82
        );
      }
    }
    punchEllipse(engine.konwojent.x, engine.konwojent.y, 62);
    if (!engine.operator.inLoco) {
      punchEllipse(engine.operator.x, engine.operator.y, 60);
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.lightCanvas, 0, 0, ISO_W, ISO_H);
    ctx.restore();

    // Delikatny ciepły snop reflektora LDS
    if (engine.loco.headlightOn && engine.operator.inLoco) {
      const ang = engine.operator.cabSide === 'front' ? engine.loco.angle : engine.loco.angle + Math.PI;
      const p0 = iso(engine.loco.worldX + Math.cos(ang) * 14, engine.loco.worldY + Math.sin(ang) * 14, 6);
      const pL = iso(
        engine.loco.worldX + Math.cos(ang) * 124 - Math.sin(ang) * 34,
        engine.loco.worldY + Math.sin(ang) * 124 + Math.cos(ang) * 34,
        2
      );
      const pR = iso(
        engine.loco.worldX + Math.cos(ang) * 124 + Math.sin(ang) * 34,
        engine.loco.worldY + Math.sin(ang) * 124 - Math.cos(ang) * 34,
        2
      );
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(p0.x, p0.y, (pL.x + pR.x) / 2, (pL.y + pR.y) / 2);
      g.addColorStop(0, 'rgba(254, 249, 195, 0.28)');
      g.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(pL.x, pL.y);
      ctx.lineTo(pR.x, pR.y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawIsoAmbientDust(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    for (const d of this.dust) {
      d.x = (d.x + d.vx * 0.016 + WORLD_W) % WORLD_W;
      d.y = (d.y + d.vy * 0.016 + WORLD_H) % WORLD_H;
      const near = Math.hypot(d.x - engine.loco.worldX, d.y - engine.loco.worldY) < 130;
      const p = iso(d.x, d.y, d.z);
      ctx.fillStyle = near ? '#fef9c3' : '#d6d3d1';
      ctx.globalAlpha = near ? d.alpha : d.alpha * 0.25;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), near ? 2 : 1, near ? 2 : 1);
    }
    ctx.globalAlpha = 1;
  }

  private drawIsoZoneLabels(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    ctx.font = 'bold 10px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const z of ZONE_DEFS) {
      const hasActive = engine.orders.some((o) => o.status === 'ACTIVE' && o.toZone === z.id);
      const pulse = hasActive ? Math.sin(engine.time * 5) > 0 : false;
      const p = iso(z.labelX, z.labelY, 18);
      const w = z.shortName.length > 2 ? 32 : z.shortName.length > 1 ? 22 : 17;
      ctx.fillStyle = 'rgba(12, 15, 22, 0.9)';
      ctx.fillRect(Math.round(p.x - w / 2), Math.round(p.y - 7), w, 14);
      ctx.strokeStyle = pulse ? '#fde047' : z.color;
      ctx.lineWidth = hasActive ? 1.4 : 1;
      ctx.strokeRect(Math.round(p.x - w / 2), Math.round(p.y - 7), w, 14);
      ctx.fillStyle = pulse ? '#fef08a' : '#f8fafc';
      ctx.fillText(z.shortName, Math.round(p.x), Math.round(p.y + 0.5));
    }
    // Dodatkowe etykiety R, WR, K
    for (const [text, wx, wy, col] of [
      ['R', 742, 224, '#38bdf8'],
      ['WR', 92, 129, '#fde047'],
      ['K', 161, 211, '#fde047'],
    ] as [string, number, number, string][]) {
      const p = iso(wx, wy, 18);
      ctx.fillStyle = 'rgba(12, 15, 22, 0.9)';
      ctx.fillRect(Math.round(p.x - 10), Math.round(p.y - 6), 20, 12);
      ctx.strokeStyle = col;
      ctx.lineWidth = 0.9;
      ctx.strokeRect(Math.round(p.x - 10), Math.round(p.y - 6), 20, 12);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(text, Math.round(p.x), Math.round(p.y + 0.5));
    }
  }

  private drawIsoSwitchBadgesAndDustPills(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    ctx.font = 'bold 6.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const def of SWITCH_DEFS) {
      const sw = engine.switches[def.id];
      const n = getNode(def.nodeId);
      const hover = this.hoverHit.kind === 'switch' && this.hoverHit.id === def.id;
      const dustPct = Math.min(100, Math.round(sw.dust));
      const p = iso(n.x, n.y, 12);

      if (hover || sw.resistance > 1 || dustPct >= 35) {
        const shortLabel = def.label.split(' ')[0];
        const text =
          dustPct >= 35
            ? `${shortLabel} ${dustPct}%`
            : sw.resistance > 1
            ? `${shortLabel} (${sw.pullsDone}/${sw.resistance})`
            : shortLabel;
        const w = Math.max(20, text.length * 4.5 + 8);
        ctx.fillStyle = 'rgba(12, 15, 22, 0.92)';
        ctx.fillRect(Math.round(p.x - w / 2), Math.round(p.y - 11), Math.round(w), 10);
        ctx.strokeStyle = dustPct >= 65 ? '#ef4444' : dustPct >= 35 || sw.resistance > 1 ? '#f59e0b' : '#34d399';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(Math.round(p.x - w / 2), Math.round(p.y - 11), Math.round(w), 10);
        ctx.fillStyle = dustPct >= 65 ? '#fecaca' : '#fef08a';
        ctx.fillText(text, Math.round(p.x), Math.round(p.y - 5.5));
      }
    }
  }

  private drawIsoHoverHint(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    if (this.hoverHit.kind === 'none' || !this.hoverHit.id) return;
    let label = '';
    let wx = 0;
    let wy = 0;

    if (this.hoverHit.kind === 'switch') {
      const def = SWITCH_DEFS.find((s) => s.id === this.hoverHit.id);
      if (!def) return;
      const sw = engine.switches[def.id];
      const n = getNode(def.nodeId);
      wx = n.x;
      wy = n.y;
      const dustSuffix =
        sw.dust > 0 ? ` · Pył ${Math.round(sw.dust)}%${sw.dust >= 35 ? ' — przedmuchaj!' : ''}` : '';
      label = sw.locked
        ? `${def.label}: zajęty kołami${dustSuffix}`
        : sw.resistance > 1
        ? `${def.label}: ciężki (${sw.pullsDone}/${sw.resistance})${dustSuffix}`
        : `${def.label}: przełóż${dustSuffix}`;
    } else if (this.hoverHit.kind === 'car') {
      const car = engine.cars.find((c) => c.id === this.hoverHit.id);
      if (!car) return;
      wx = car.worldX;
      wy = car.worldY;
      label = `${car.code} ${CARGO_CATALOG[car.cargo].shortLabel} — ${
        car.coupledToLoco ? 'odczep' : 'podepnij'
      }`;
    } else if (this.hoverHit.kind === 'air_point') {
      const ap = AIR_POINTS.find((a) => a.id === this.hoverHit.id);
      if (!ap) return;
      const maxDust = Math.max(0, ...ap.switchIds.map((sid) => engine.switches[sid]?.dust ?? 0));
      wx = ap.x;
      wy = ap.y;
      label = `${ap.label} (maks. pył: ${Math.round(maxDust)}%) — przedmuchaj`;
    } else if (this.hoverHit.kind === 'loco_front' || this.hoverHit.kind === 'loco_rear') {
      wx = engine.loco.worldX;
      wy = engine.loco.worldY;
      const sideLabel = this.hoverHit.kind === 'loco_front' ? 'przód' : 'tył';
      label = !engine.operator.inLoco
        ? `LDS (${sideLabel}) — wsiądź`
        : engine.operator.cabSide !== (this.hoverHit.kind === 'loco_front' ? 'front' : 'rear')
        ? `LDS (${sideLabel}) — zmień kabinę`
        : `LDS (${sideLabel}) — wysiądź`;
    } else if (this.hoverHit.kind === 'gate') {
      if (this.hoverHit.id === 'kp_gate_1' || this.hoverHit.id === 'kp_gate_2') {
        const g = this.hoverHit.id === 'kp_gate_1' ? KP_GATES.kp1 : KP_GATES.kp2;
        wx = (g.x1 + g.x2) / 2;
        wy = g.y;
        label = `${g.label}: ${engine.kpGateOpen[g.id] ? 'OTWARTA' : 'ZAMKNIĘTA'}`;
      } else {
        wx = (SHAFT_GATE.x1 + SHAFT_GATE.x2) / 2;
        wy = SHAFT_GATE.y;
        label = `Brama S: ${engine.gateOpen ? 'OTWARTA' : 'ZAMKNIĘTA'}`;
      }
    } else if (this.hoverHit.kind === 'crossing') {
      wx = CROSSING_BARRIERS.signalX;
      wy = CROSSING_BARRIERS.topY;
      label = `Szlabany: ${engine.crossingOpen ? 'OTWARTE' : 'ZAMKNIĘTE'}`;
    } else if (this.hoverHit.kind === 'spill') {
      const sp = engine.spills.find((s) => s.id === this.hoverHit.id);
      if (!sp) return;
      wx = sp.x;
      wy = sp.y;
      label = 'Rozsypany materiał — zbierz';
    } else if (this.hoverHit.kind === 'damaged_edge') {
      const e = getEdge(this.hoverHit.id);
      const mid = sampleEdge(e.id, e.length * 0.5);
      wx = mid.x;
      wy = mid.y;
      label = `${e.label || 'Uszkodzony tor'} — napraw`;
    } else if (this.hoverHit.kind === 'operator') {
      wx = engine.operator.x;
      wy = engine.operator.y;
      label = 'Operator LDS';
    }

    if (!label) return;
    const p = iso(wx, wy, 28);
    ctx.font = 'bold 8px sans-serif';
    const w = ctx.measureText(label).width + 10;
    const rx = Math.round(p.x - w / 2);
    const ry = Math.round(p.y - 14);
    ctx.fillStyle = 'rgba(12, 15, 22, 0.94)';
    ctx.fillRect(rx, ry, Math.round(w), 14);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(rx, ry, Math.round(w), 14);
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, rx + 5, ry + 7.5);
  }
}
