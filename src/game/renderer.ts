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
  TRACK_NODES,
  WORLD_H,
  WORLD_W,
  ZONE_DEFS,
  getEdge,
  getNode,
  sampleEdge,
} from './data/mineMap';
import { MineGameEngine } from './engine';

export type GraphicStyle = 'INDUSTRIAL' | 'BLUEPRINT' | 'CLASSIC';

export interface CameraState {
  x: number; // world center X
  y: number; // world center Y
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
  vx: number;
  vy: number;
  alpha: number;
}

export class MinePixelRenderer {
  private bgCanvas: HTMLCanvasElement;
  private lightCanvas: HTMLCanvasElement;
  private dust: DustMote[] = [];
  private hoverHit: HitResult = { kind: 'none' };
  private style: GraphicStyle = 'INDUSTRIAL';

  constructor() {
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = WORLD_W * 2;
    this.bgCanvas.height = WORLD_H * 2;

    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.width = WORLD_W;
    this.lightCanvas.height = WORLD_H;

    this.bakeStaticWorld();
    this.initDust();
  }

  public getStyle(): GraphicStyle {
    return this.style;
  }

  public setStyle(nextStyle: GraphicStyle): void {
    if (this.style === nextStyle) return;
    this.style = nextStyle;
    this.bakeStaticWorld();
  }

  private initDust(): void {
    for (let i = 0; i < 85; i++) {
      this.dust.push({
        x: Math.random() * WORLD_W,
        y: Math.random() * WORLD_H,
        vx: (Math.random() - 0.5) * 4.6,
        vy: (Math.random() - 0.5) * 3.4,
        alpha: 0.16 + Math.random() * 0.42,
      });
    }
  }

  public setHover(hit: HitResult): void {
    this.hoverHit = hit;
  }

  private bakeStaticWorld(): void {
    const ctx = this.bgCanvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.bgCanvas.width, this.bgCanvas.height);
    ctx.scale(2, 2);
    ctx.imageSmoothingEnabled = true;

    const isInd = this.style === 'INDUSTRIAL';
    const isBp = this.style === 'BLUEPRINT';

    // 1. Podłoże skalne / schemat kopalni zależnie od wybranego stylu graficznego
    ctx.fillStyle = isBp ? '#060c16' : isInd ? '#0f1318' : '#241b1a';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Deterministyczna faktura warstwowych skał i ociosów
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    if (isBp) {
      // Siatka dyspozytorska CAD (Blueprint)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
      ctx.lineWidth = 0.6;
      for (let gx = 0; gx <= WORLD_W; gx += 24) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, WORLD_H);
        ctx.stroke();
      }
      for (let gy = 0; gy <= WORLD_H; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(WORLD_W, gy);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 0.9;
      for (let gx = 0; gx <= WORLD_W; gx += 120) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, WORLD_H);
        ctx.stroke();
      }
      for (let gy = 0; gy <= WORLD_H; gy += 120) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(WORLD_W, gy);
        ctx.stroke();
      }
    } else {
      // Poziome warstwy geologiczne (zimny bazalt/dolomit dla INDUSTRIAL vs ciepły łupek dla CLASSIC)
      const bandColors = isInd
        ? ['#0f1318', '#131820', '#0c1015', '#161c24', '#10141b']
        : ['#241b19', '#1b1413', '#291e1b', '#171111', '#221817'];
      const seamDark = isInd ? '#07090d' : '#110b0b';
      const seamBevel = isInd ? '#26303d' : '#46352e';
      for (let y = 0; y < WORLD_H; y += 24) {
        ctx.fillStyle = bandColors[Math.floor(y / 24) % bandColors.length];
        ctx.fillRect(0, y, WORLD_W, 24);
        ctx.fillStyle = seamDark;
        for (let x = 0; x < WORLD_W; x += 8) {
          const j = rand() > 0.65 ? 1 : 0;
          if (rand() > 0.25) {
            ctx.fillRect(x, y + j, 8, 1);
          }
        }
        ctx.fillStyle = seamBevel;
        for (let x = 0; x < WORLD_W; x += 12) {
          if (rand() > 0.45) {
            ctx.fillRect(x, y + 2, 6, 1);
          }
        }
      }

      // Drobne głazy, pęknięcia skalne i naturalne żyłki minerałów
      for (let y = 0; y < WORLD_H; y += 8) {
        for (let x = 0; x < WORLD_W; x += 8) {
          const v = rand();
          if (v > 0.87) {
            ctx.fillStyle = isInd ? '#070a0e' : '#120c0c';
            ctx.fillRect(x + 1, y + 2, 5, 4);
            ctx.fillStyle = isInd ? '#222a34' : '#3d2f29';
            ctx.fillRect(x, y + 1, 5, 3);
            ctx.fillStyle = isInd ? '#384554' : '#5b473e';
            ctx.fillRect(x + 1, y + 1, 2, 1);
          } else if (v < 0.09) {
            ctx.fillStyle = isInd ? '#080b0f' : '#120c0c';
            ctx.fillRect(x + 1, y + 2, 4, 2);
            ctx.fillRect(x + 3, y + 4, 2, 1);
          } else if (v > 0.858 && v <= 0.87) {
            const oreRoll = rand();
            const oreColor = isInd
              ? oreRoll > 0.6
                ? '#a8653b'
                : oreRoll > 0.25
                ? '#64748b'
                : '#b59445'
              : oreRoll > 0.65
              ? '#c87843'
              : oreRoll > 0.35
              ? '#94a3b8'
              : oreRoll > 0.14
              ? '#d9a441'
              : '#8b6bb0';
            ctx.fillStyle = isInd ? '#090c10' : '#171010';
            ctx.fillRect(x, y, 4, 3);
            ctx.fillStyle = oreColor;
            ctx.fillRect(x + 1, y + 1, 2, 1);
          }
        }
      }
    }

    // 2. Wydrążone korytarze (chodniki) wzdłuż wszystkich torów
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const strokeAllEdges = (color: string, width: number): void => {
      for (const e of BAKED_EDGES) {
        ctx.beginPath();
        e.samples.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    };
    if (isBp) {
      strokeAllEdges('#0e243d', 36);
      strokeAllEdges('#1e3a5f', 32);
      strokeAllEdges('#0d192b', 28);
    } else if (isInd) {
      strokeAllEdges('#080b0f', 38); // ostry mrok za ociosem
      strokeAllEdges('#353f4b', 35); // surowy dolomitowy ocios
      strokeAllEdges('#1b2027', 31); // głęboki cień u podstawy ściany
      strokeAllEdges('#2a3038', 27); // ubity szary spąg kopalniany
    } else {
      strokeAllEdges('#120c0c', 38);
      strokeAllEdges('#584135', 35);
      strokeAllEdges('#30231e', 31);
      strokeAllEdges('#4b3a2f', 27);
    }

    // Płaskie kamienie i kruszywo na spągu korytarzy
    if (!isBp) {
      for (const e of BAKED_EDGES) {
        for (let d = 6; d < e.length - 6; d += 9) {
          if (rand() < 0.45) continue;
          const s = sampleEdge(e.id, d);
          const side = (rand() - 0.5) * 16;
          const px = Math.round(s.x + Math.cos(s.angle + Math.PI / 2) * side);
          const py = Math.round(s.y + Math.sin(s.angle + Math.PI / 2) * side);
          const tone = rand();
          ctx.fillStyle = isInd
            ? tone > 0.62
              ? '#3f4752'
              : tone > 0.28
              ? '#20262e'
              : '#4a4e54'
            : tone > 0.62
            ? '#614c3c'
            : tone > 0.28
            ? '#3d2f26'
            : '#6c5a4c';
          ctx.fillRect(px - 1, py - 1, rand() > 0.5 ? 3 : 2, 2);
        }
      }
    }

    // Drewniana obudowa górnicza (stemple dębowe) po bokach dłuższych prostych chodników
    const isNearZoneOrCrossing = (px: number, py: number): boolean => {
      if (py >= 286 && py <= 358 && px >= 55 && px <= 536) return true; // droga przejazdowa
      if (px >= 134 && px <= 284 && py >= 86 && py <= 270) return true; // WR / K / HAK
      if (px >= 656 && px <= 804 && py >= 780 && py <= 890) return true; // W
      if (px >= 916 && px <= 1072 && py >= 848 && py <= 958) return true; // Z
      if (px >= 386 && px <= 446 && py >= 570 && py <= 674) return true; // F
      if (px >= 722 && px <= 912 && py >= 352 && py <= 442) return true; // Podszybie Szybu S (kompakt 1-wozowe)
      if (px >= 896 && px <= 996 && py >= 780 && py <= 806) return true; // KP bramy
      for (const n of TRACK_NODES) {
        if (Math.hypot(n.x - px, n.y - py) < 20) return true;
      }
      for (const z of ZONE_DEFS) {
        if (px >= z.x - 10 && px <= z.x + z.w + 10 && py >= z.y - 10 && py <= z.y + z.h + 10) {
          return true;
        }
      }
      return false;
    };
    for (const e of BAKED_EDGES) {
      if (e.length < 76) continue;
      for (let d = 30; d < e.length - 30; d += 54) {
        const s = sampleEdge(e.id, d);
        if (isNearZoneOrCrossing(s.x, s.y)) continue;
        const nx = Math.cos(s.angle + Math.PI / 2);
        const ny = Math.sin(s.angle + Math.PI / 2);
        for (const side of [-14.5, 14.5]) {
          const tx = Math.round(s.x + nx * side);
          const ty = Math.round(s.y + ny * side);
          if (isBp) {
            ctx.fillStyle = '#38bdf8';
            ctx.fillRect(tx - 1, ty - 1, 2, 2);
          } else if (isInd) {
            // Stalowa obudowa łukowa ŁP (ocynkowane profile stalowe zamiast drewnianych stempli)
            ctx.fillStyle = '#0a0e13';
            ctx.fillRect(tx - 3, ty - 3, 6, 6);
            ctx.fillStyle = '#475569';
            ctx.fillRect(tx - 2, ty - 2, 4, 4);
            ctx.fillStyle = '#94a3b8';
            ctx.fillRect(tx - 2, ty - 2, 3, 1);
            ctx.fillStyle = '#1e293b';
            ctx.fillRect(tx - 1, ty + 1, 3, 1);
          } else {
            ctx.fillStyle = '#160f0c';
            ctx.fillRect(tx - 3, ty - 3, 6, 6);
            ctx.fillStyle = '#6e472b';
            ctx.fillRect(tx - 2, ty - 2, 4, 4);
            ctx.fillStyle = '#996740';
            ctx.fillRect(tx - 2, ty - 2, 3, 1);
            ctx.fillStyle = '#4a2e1a';
            ctx.fillRect(tx - 1, ty + 1, 3, 1);
          }
        }
      }
    }

    // 1b. Stalowe rurociągi i przewody technologiczne wzdłuż głównych ścian korytarzy
    for (const e of BAKED_EDGES) {
      if (e.length < 90) continue;
      const side = e.id.length % 2 === 0 ? -15.5 : 15.5;
      ctx.beginPath();
      let started = false;
      for (let d = 14; d < e.length - 14; d += 8) {
        const s = sampleEdge(e.id, d);
        if (isNearZoneOrCrossing(s.x, s.y)) {
          started = false;
          continue;
        }
        const px = s.x + Math.cos(s.angle + Math.PI / 2) * side;
        const py = s.y + Math.sin(s.angle + Math.PI / 2) * side;
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.strokeStyle = '#1b1d22';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }

    // 1c. Subtelne wilgotne kałuże kopalniane w zagłębieniach (okolice Rząpia R, Szybu S i wyrobisk)
    const puddles: { x: number; y: number; rx: number; ry: number; rot: number }[] = [
      { x: 740, y: 236, rx: 14, ry: 6, rot: 0.1 },
      { x: 766, y: 262, rx: 11, ry: 5, rot: -0.2 },
      { x: 752, y: 422, rx: 10, ry: 4.5, rot: 0.08 },
      { x: 882, y: 374, rx: 9, ry: 4, rot: -0.15 },
      { x: 585, y: 482, rx: 12, ry: 4.5, rot: 0.05 },
      { x: 488, y: 262, rx: 11, ry: 4, rot: -0.1 },
      { x: 652, y: 696, rx: 10, ry: 4.5, rot: 0.18 },
      { x: 960, y: 660, rx: 9, ry: 4, rot: -0.12 },
      { x: 356, y: 158, rx: 11, ry: 4.5, rot: 0.08 },
    ];
    for (const pd of puddles) {
      ctx.save();
      ctx.translate(pd.x, pd.y);
      ctx.rotate(pd.rot);
      // Ciemny wilgotny brzeg skały
      ctx.fillStyle = 'rgba(14, 11, 12, 0.42)';
      ctx.beginPath();
      ctx.ellipse(0, 0, pd.rx + 2.5, pd.ry + 1.8, 0, 0, Math.PI * 2);
      ctx.fill();
      // Tafla wody kopalnianej (głęboki granatowo-brunatny gradient)
      const wg = ctx.createRadialGradient(-pd.rx * 0.25, -pd.ry * 0.25, 1, 0, 0, pd.rx);
      wg.addColorStop(0, 'rgba(56, 86, 108, 0.52)');
      wg.addColorStop(0.65, 'rgba(26, 42, 54, 0.62)');
      wg.addColorStop(1, 'rgba(15, 22, 28, 0.45)');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.ellipse(0, 0, pd.rx, pd.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      // Delikatny refleks światła na wodzie
      ctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
      ctx.beginPath();
      ctx.ellipse(-pd.rx * 0.3, -pd.ry * 0.25, pd.rx * 0.32, pd.ry * 0.22, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Wydrążone komory pod strefy — dopasowane do wybranego stylu
    for (const z of ZONE_DEFS) {
      if (isBp) {
        ctx.fillStyle = '#091526';
        ctx.fillRect(z.x - 4, z.y - 4, z.w + 8, z.h + 8);
        ctx.strokeStyle = `${z.color}88`;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(z.x - 3, z.y - 3, z.w + 6, z.h + 6);
        ctx.fillStyle = '#0d1e34';
        ctx.fillRect(z.x, z.y, z.w, z.h);
      } else {
        ctx.fillStyle = isInd ? '#080b0f' : '#140e0d';
        ctx.fillRect(z.x - 6, z.y - 6, z.w + 12, z.h + 12);
        ctx.fillStyle = isInd ? '#36404d' : '#5a4337';
        ctx.fillRect(z.x - 4, z.y - 4, z.w + 8, z.h + 8);
        ctx.fillStyle = isInd ? '#1b2129' : '#332620';
        ctx.fillRect(z.x - 2, z.y - 2, z.w + 4, z.h + 4);
        ctx.fillStyle = isInd ? '#282f38' : '#46372d';
        ctx.fillRect(z.x, z.y, z.w, z.h);
        // Delikatne płyty / kamienie posadzki w komorze
        for (let fy = z.y + 4; fy < z.y + z.h - 4; fy += 10) {
          for (let fx = z.x + 4; fx < z.x + z.w - 4; fx += 12) {
            if (rand() > 0.55) {
              ctx.fillStyle = isInd
                ? rand() > 0.5
                  ? '#343c47'
                  : '#20262e'
                : rand() > 0.5
                ? '#554336'
                : '#3b2e26';
              ctx.fillRect(fx, fy, 6, 3);
            }
          }
        }
      }
    }

    // 2b. Podszybie Szybu S (kompaktowa klatka na 1 wóz + zapychak + wypychak + budka sygnalisty)
    // Zewnętrzny obrys wyrobiska podszybia (x: 726..906, y: 356..436)
    ctx.fillStyle = '#140e0d';
    ctx.fillRect(726, 356, 180, 80);
    ctx.fillStyle = '#5c493c';
    ctx.fillRect(728, 358, 176, 76);
    ctx.fillStyle = '#332620';
    ctx.fillRect(732, 362, 168, 68);
    // Posadzka betonowa podszybia (płyty z dylatacjami)
    ctx.fillStyle = '#4c4037';
    ctx.fillRect(734, 364, 164, 64);
    ctx.fillStyle = '#3b312a';
    for (let px = 748; px < 896; px += 14) {
      ctx.fillRect(px, 364, 1, 64);
    }
    for (let py = 378; py < 426; py += 14) {
      ctx.fillRect(734, py, 164, 1);
    }
    for (let i = 0; i < 24; i++) {
      const rx = 736 + Math.floor(rand() * 158);
      const ry = 366 + Math.floor(rand() * 58);
      ctx.fillStyle = rand() > 0.5 ? '#5b4d42' : '#40352d';
      ctx.fillRect(rx, ry, 4, 2);
    }

    // Stalowe łuki obudowy chodnikowej ŁP na północnej i południowej ścianie podszybia
    for (const ax of [746, 770, 858, 882]) {
      ctx.fillStyle = '#18110e';
      ctx.fillRect(ax - 2, 357, 5, 7);
      ctx.fillRect(ax - 2, 428, 5, 7);
      ctx.fillStyle = '#7e6c60';
      ctx.fillRect(ax - 1, 358, 3, 5);
      ctx.fillRect(ax - 1, 429, 3, 5);
    }

    // Prowadnice podtorowe zapychaka (od góry przed klatką) i wypychaka (od dołu za klatką)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(809, 338, 10, 36);
    ctx.fillRect(809, 414, 10, 42);
    ctx.fillStyle = '#2d2622';
    ctx.fillRect(811, 340, 6, 34);
    ctx.fillRect(811, 414, 6, 40);
    ctx.fillStyle = '#5c4e46';
    ctx.fillRect(812, 340, 1, 34);
    ctx.fillRect(815, 340, 1, 34);
    ctx.fillRect(812, 414, 1, 40);
    ctx.fillRect(815, 414, 1, 40);

    // Lewa strona podszybia: rurociąg wentylacyjny (lutniociąg) i fundament kołowrotu
    ctx.fillStyle = '#18110e';
    ctx.fillRect(736, 365, 48, 6);
    ctx.fillStyle = '#6c757d';
    ctx.fillRect(737, 366, 46, 4);
    ctx.fillStyle = '#9aa5b1';
    ctx.fillRect(737, 366, 46, 1);
    for (let fx = 746; fx <= 776; fx += 15) {
      ctx.fillStyle = '#3b3330';
      ctx.fillRect(fx, 365, 2, 6);
    }
    // Fundament betonowy pod kołowrót przy (772, 385)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(760, 374, 24, 22);
    ctx.fillStyle = '#63554b';
    ctx.fillRect(762, 376, 20, 18);
    ctx.fillStyle = '#7f6f64';
    ctx.fillRect(762, 376, 20, 2);
    // Kanał linowy do toru przed zapychakiem
    ctx.fillStyle = '#29211d';
    ctx.fillRect(782, 382, 8, 5);

    // Stojak z zapasowymi stemplami i skrzynia narzędziowa na lewym pomoście
    ctx.fillStyle = '#18110e';
    ctx.fillRect(737, 396, 18, 28);
    ctx.fillStyle = '#4a3525';
    ctx.fillRect(738, 397, 16, 26);
    for (let ty = 400; ty < 420; ty += 6) {
      ctx.fillStyle = '#7c5433';
      ctx.fillRect(740, ty, 12, 4);
      ctx.fillStyle = '#a47448';
      ctx.fillRect(740, ty, 12, 1);
    }
    ctx.fillStyle = '#18110e';
    ctx.fillRect(762, 408, 12, 9);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(763, 409, 10, 7);
    ctx.fillStyle = '#fca5a5';
    ctx.fillRect(764, 410, 8, 1);

    // Żółto-czarne krawężniki bezpieczeństwa po bokach kompaktowej rury szybu
    for (let sy = 374; sy < 414; sy += 8) {
      const c = Math.floor((sy - 374) / 8) % 2 === 0 ? '#facc15' : '#211917';
      ctx.fillStyle = c;
      ctx.fillRect(786, sy, 3, 5);
      ctx.fillRect(839, sy, 3, 5);
    }

    // Kompaktowa rura szybu (klatka na 1 wóz, środek s_center = 814, 394)
    ctx.fillStyle = '#140e0d';
    ctx.fillRect(789, 373, 50, 42);
    // Żelbetowy kołnierz stołu szybowego
    ctx.fillStyle = '#6f6157';
    ctx.fillRect(790, 374, 48, 40);
    ctx.fillStyle = '#8f7d70';
    ctx.fillRect(790, 374, 48, 2);
    ctx.fillRect(790, 374, 2, 40);
    // Głęboka ciemna studnia szybu po bokach (piwnica przyszybowa / rząp z wodą)
    ctx.fillStyle = '#0d0b0e';
    ctx.fillRect(792, 376, 44, 36);
    // Krzywizna segmentów obudowy szybu (tubingi)
    ctx.fillStyle = '#2b2528';
    ctx.fillRect(792, 376, 5, 4);
    ctx.fillRect(831, 376, 5, 4);
    ctx.fillRect(792, 408, 5, 4);
    ctx.fillRect(831, 408, 5, 4);
    // Delikatny turkusowy refleks wody w rząpie pod kratownicą
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(793, 386, 6, 12);
    ctx.fillRect(829, 390, 6, 12);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(794, 389, 3, 2);
    ctx.fillRect(830, 394, 3, 2);
    // Stalowa kratownica ochronna nad bokami szybu
    ctx.fillStyle = '#3d3635';
    for (let gy = 380; gy < 410; gy += 5) {
      ctx.fillRect(792, gy, 10, 1);
      ctx.fillRect(826, gy, 10, 1);
    }
    ctx.fillStyle = '#5c524d';
    ctx.fillRect(796, 376, 1, 36);
    ctx.fillRect(831, 376, 1, 36);

    // Stalowy pokład klatki szybowej na 1 wóz (802..826, y: 378..410)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(801, 377, 26, 34);
    ctx.fillStyle = '#474345';
    ctx.fillRect(802, 378, 24, 32);
    ctx.fillStyle = '#5c5657';
    for (let dy = 381; dy < 407; dy += 5) {
      ctx.fillRect(803, dy, 22, 2);
    }
    // Progi najazdowe klatki
    ctx.fillStyle = '#facc15';
    ctx.fillRect(802, 378, 24, 2);
    ctx.fillRect(802, 408, 24, 2);

    // Prawa strona podszybia: Budka sygnalisty szybowego (dopasowana do mniejszej klatki: x: 848..898, y: 364..428)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(848, 364, 50, 64);
    ctx.fillStyle = '#685242';
    ctx.fillRect(850, 366, 46, 60);
    ctx.fillStyle = '#8b6f59';
    ctx.fillRect(850, 366, 46, 2);
    ctx.fillRect(894, 366, 2, 60);
    // Wnętrze budki sygnalisty (ciepłe kafelki)
    ctx.fillStyle = '#3d3028';
    ctx.fillRect(854, 370, 38, 52);
    ctx.fillStyle = '#4d3d32';
    for (let fy = 370; fy < 422; fy += 8) {
      for (let fx = 854; fx < 892; fx += 8) {
        if ((Math.floor(fx / 8) + Math.floor(fy / 8)) % 2 === 0) {
          ctx.fillRect(fx, fy, 8, 8);
        }
      }
    }
    // Okno obserwacyjne sygnalisty od strony szybu
    ctx.fillStyle = '#18110e';
    ctx.fillRect(849, 380, 5, 22);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(850, 381, 3, 20);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(850, 382, 1, 6);
    // Drzwi wejściowe do budki
    ctx.fillStyle = '#5e3c23';
    ctx.fillRect(850, 410, 4, 12);
    ctx.fillStyle = '#d4a36a';
    ctx.fillRect(851, 412, 2, 8);
    // Pulpit sygnalizacji szybowej wewnątrz budki
    ctx.fillStyle = '#18110e';
    ctx.fillRect(856, 377, 10, 26);
    ctx.fillStyle = '#4e5f6b';
    ctx.fillRect(857, 378, 8, 24);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(859, 381, 2, 2);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(859, 387, 2, 2);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(859, 393, 2, 2);
    // Stolik z dziennikiem i mosiężny dzwon (gong)
    ctx.fillStyle = '#784e2b';
    ctx.fillRect(872, 377, 16, 16);
    ctx.fillStyle = '#ab7745';
    ctx.fillRect(873, 378, 14, 14);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(876, 381, 6, 7);
    ctx.fillStyle = '#18110e';
    ctx.fillRect(875, 402, 10, 10);
    ctx.fillStyle = '#d97706';
    ctx.fillRect(876, 403, 8, 8);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(878, 405, 4, 3);
    // Skrzynka elektryczna nad budką i gaśnica przy wejściu
    ctx.fillStyle = '#18110e';
    ctx.fillRect(854, 353, 20, 9);
    ctx.fillStyle = '#5c6b73';
    ctx.fillRect(855, 354, 18, 7);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(858, 356, 3, 2);
    ctx.fillStyle = '#18110e';
    ctx.fillRect(854, 429, 7, 10);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(855, 430, 5, 8);
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(856, 429, 3, 1);

    // Barierki bezpieczeństwa przy prawej krawędzi szybu
    ctx.fillStyle = '#8d7a6c';
    ctx.fillRect(845, 366, 2, 16);
    ctx.fillRect(845, 412, 2, 16);

    // 3. Droga z ubitego piachu:
    //    - prosta główna droga od prawej (524) w lewo aż do urwania się w stronę innego oddziału (~60)
    //    - skręt w górę (x = 248) pod plac rozładunkowy przy zasypie po prawej stronie Kołyski (K)
    //    - połączenie w dół (x = 248, y = 322 → 620) i w prawo (y = 620) do rampy Firma (F)
    const r = CROSSING_ROAD;
    const drawSandRoadShapes = (width: number, color: string): void => {
      ctx.save();
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      // Ciąg główny prosto w lewo (na oddział)
      ctx.beginPath();
      ctx.moveTo(r.x + r.w, 322);
      ctx.lineTo(60, 322);
      ctx.stroke();
      // Łagodny skręt z prawej w górę pod Kołyskę (K)
      ctx.beginPath();
      ctx.moveTo(304, 322);
      ctx.quadraticCurveTo(248, 322, 248, 272);
      ctx.lineTo(248, 168);
      ctx.stroke();
      // Łagodne podcięcie lewego rogu rozjazdu (z oddziału pod K)
      ctx.beginPath();
      ctx.moveTo(206, 322);
      ctx.quadraticCurveTo(248, 322, 248, 272);
      ctx.stroke();
      // Połączenie głównej drogi (przejazd ↔ oddział) w dół do rampy Firma (F)
      ctx.beginPath();
      ctx.moveTo(206, 322);
      ctx.quadraticCurveTo(248, 322, 248, 372);
      ctx.lineTo(248, 578);
      ctx.quadraticCurveTo(248, 620, 290, 620);
      ctx.lineTo(396, 620);
      ctx.stroke();
      // Łagodne podcięcie prawego rogu rozjazdu (z przejazdu w dół do F)
      ctx.beginPath();
      ctx.moveTo(290, 322);
      ctx.quadraticCurveTo(248, 322, 248, 372);
      ctx.stroke();
      ctx.restore();
    };

    // Pobocze i nawierzchnia drogi piaskowo-kamienistej (w INDUSTRIAL surowy kruszony dolomit/żwir, bez bajkowego pomarańczu!)
    const roadEdgeDark = isBp ? '#0a1c33' : isInd ? '#0c0f14' : '#18110e';
    const roadShoulder = isBp ? '#132b4a' : isInd ? '#353430' : '#4c3827';
    const roadMain = isBp ? '#183354' : isInd ? '#4c4943' : '#73553a';
    const roadYard = isBp ? '#1d3c62' : isInd ? '#57534c' : '#846244';

    drawSandRoadShapes(56, roadEdgeDark);
    ctx.fillStyle = roadEdgeDark;
    ctx.fillRect(220, 152, 58, 134);
    ctx.fillRect(349, 585, 54, 70);

    // Zewnętrzna ciemniejsza warstwa ubitej ziemi / kruszywa
    drawSandRoadShapes(50, roadShoulder);
    ctx.fillStyle = roadShoulder;
    ctx.fillRect(222, 156, 54, 126);
    ctx.fillRect(351, 587, 50, 66);

    // Główna nawierzchnia drogi kamienisto-piaskowej
    drawSandRoadShapes(44, roadMain);
    ctx.fillStyle = roadMain;
    ctx.fillRect(223, 159, 51, 120);

    // Plac manewrowy dla ładowarki przed otwartym zsypem po prawej stronie K oraz plac przy rampie Firma (F)
    ctx.fillStyle = roadYard;
    ctx.fillRect(223, 174, 48, 92);
    ctx.fillRect(352, 588, 48, 64);

    // Nierówna faktura piachu i kamyków (deterministycznie)
    const isOnSandRoad = (px: number, py: number): boolean => {
      if (px >= 60 && px <= r.x + r.w && py >= 300 && py <= 344) return true;
      if (px >= 223 && px <= 273 && py >= 159 && py <= 302) return true;
      if (px >= 198 && px <= 304 && py >= 272 && py <= 344) {
        const dx = Math.abs(248 - px);
        const dy = Math.max(0, 300 - py);
        if (dx <= 50 && dy <= 28) return true;
      }
      if (px >= 226 && px <= 270 && py >= 322 && py <= 642) return true;
      if (px >= 226 && px <= 400 && py >= 598 && py <= 642) return true;
      if (px >= 352 && px <= 400 && py >= 588 && py <= 652) return true;
      return false;
    };
    const sandTones = isBp
      ? ['#24466e', '#142c47', '#2c5380', '#162f4d', '#335f91']
      : isInd
      ? ['#5c5850', '#3d3b36', '#6b665c', '#33312d', '#787267']
      : ['#8c6a4a', '#5d442e', '#9e7c58', '#4f3a27', '#b2936c'];
    for (let py = 156; py <= 654; py += 2) {
      for (let px = 60; px <= r.x + r.w; px += 2) {
        if (!isOnSandRoad(px, py)) continue;
        const v = rand();
        if (v > 0.74) {
          ctx.fillStyle = sandTones[Math.floor(rand() * sandTones.length)];
          ctx.fillRect(px, py, 2, 2);
        }
      }
    }
    // Drobne żwirki / rozjaśnienia od piachu przy placu K
    for (let i = 0; i < 60; i++) {
      const px = 224 + Math.floor(rand() * 46);
      const py = 172 + Math.floor(rand() * 102);
      ctx.fillStyle = rand() > 0.4 ? '#c0a27a' : '#4a3625';
      ctx.fillRect(px, py, 2, 1);
    }

    // Głębsze koleiny po kołach: prosto na oddział, w skręt pod K oraz w dół do rampy Firma (F)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(36, 23, 13, 0.58)';
    ctx.lineWidth = 4;
    for (const off of [-10, 10]) {
      // Główny ciąg prosto w lewo
      ctx.beginPath();
      ctx.moveTo(r.x + r.w - 2, 322 + off);
      ctx.lineTo(74, 322 + off);
      ctx.stroke();
      // Odgałęzienie łukiem w górę pod K
      ctx.beginPath();
      ctx.moveTo(304, 322 + off);
      ctx.quadraticCurveTo(248 - off, 322 + off, 248 - off, 272);
      ctx.lineTo(248 - off, 174);
      ctx.stroke();
      // Odgałęzienie od oddziału w dół do rampy Firma (F)
      ctx.beginPath();
      ctx.moveTo(74, 322 + off);
      ctx.lineTo(206, 322 + off);
      ctx.quadraticCurveTo(248 - off, 322 + off, 248 - off, 372);
      ctx.lineTo(248 - off, 578);
      ctx.quadraticCurveTo(248 - off, 620 + off, 290, 620 + off);
      ctx.lineTo(388, 620 + off);
      ctx.stroke();
    }
    // Delikatny jaśniejszy wałek ubitego piachu pośrodku między koleinami
    ctx.strokeStyle = 'rgba(196, 164, 120, 0.28)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(r.x + r.w - 2, 322);
    ctx.lineTo(76, 322);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(304, 322);
    ctx.quadraticCurveTo(248, 322, 248, 272);
    ctx.lineTo(248, 174);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(248, 372);
    ctx.lineTo(248, 578);
    ctx.quadraticCurveTo(248, 620, 290, 620);
    ctx.lineTo(388, 620);
    ctx.stroke();
    ctx.restore();

    // Postrzępione grudki piachu na przejściu w ciepłą skałę
    ctx.fillStyle = '#5e4630';
    for (let x = 90; x < r.x + r.w - 4; x += 6) {
      if (rand() > 0.45 && (x < 214 || x > 282)) ctx.fillRect(x, 297, 3, 2);
      if (rand() > 0.45) ctx.fillRect(x + 2, 345, 3, 2);
    }
    for (let y = 160; y < 276; y += 6) {
      if (rand() > 0.45) ctx.fillRect(274, y, 2, 3);
    }

    // Naturalne urwanie i zanikanie drogi po lewej stronie (wyjazd na inny oddział)
    const fadeRgb = isBp ? '6, 12, 22' : isInd ? '15, 19, 24' : '33, 24, 23';
    const fadeGrad = ctx.createLinearGradient(54, 0, 128, 0);
    fadeGrad.addColorStop(0, `rgba(${fadeRgb}, 1)`);
    fadeGrad.addColorStop(0.55, `rgba(${fadeRgb}, 0.65)`);
    fadeGrad.addColorStop(1, `rgba(${fadeRgb}, 0)`);
    ctx.fillStyle = fadeGrad;
    ctx.fillRect(52, 292, 78, 60);
    // Rozsypane końcowe grudki przy urwaniu drogi
    for (let i = 0; i < 22; i++) {
      const fx = 66 + Math.floor(rand() * 44);
      const fy = 298 + Math.floor(rand() * 48);
      ctx.fillStyle = isBp
        ? '#142c47'
        : isInd
        ? rand() > 0.5
          ? '#353430'
          : '#1e2228'
        : rand() > 0.5
        ? '#4c3827'
        : '#2c2018';
      ctx.fillRect(fx, fy, 3, 2);
    }

    // 3b. Prowadnica bramy między rozjazdami 1 i 2 (dynamiczne skrzydła rysowane co klatkę)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(SHAFT_GATE.x1 - 5, SHAFT_GATE.y - 4, 6, 8);
    ctx.fillRect(SHAFT_GATE.x2 - 1, SHAFT_GATE.y - 4, 6, 8);
    ctx.fillStyle = '#6b5f59';
    ctx.fillRect(SHAFT_GATE.x1 - 4, SHAFT_GATE.y - 3, 4, 6);
    ctx.fillRect(SHAFT_GATE.x2, SHAFT_GATE.y - 3, 4, 6);

    // 3b1. Stalowo-kamienne futryny / słupki obu bram wjazdowych Komory Paliw (KP Tor 1 i Tor 2)
    for (const kpGate of [KP_GATES.kp1, KP_GATES.kp2]) {
      ctx.fillStyle = '#18110e';
      ctx.fillRect(kpGate.x1 - 6, kpGate.y - 5, 6, 10);
      ctx.fillRect(kpGate.x2, kpGate.y - 5, 6, 10);
      ctx.fillStyle = '#6d625a';
      ctx.fillRect(kpGate.x1 - 4, kpGate.y - 3, 3, 6);
      ctx.fillRect(kpGate.x2 + 1, kpGate.y - 3, 3, 6);
    }
    // Mur czołowy KP po bokach i pomiędzy bramami (902..990, y = 789..795)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(901, 789, 8, 6);
    ctx.fillRect(943, 789, 4, 6);
    ctx.fillRect(981, 789, 10, 6);
    ctx.fillStyle = '#5c4e46';
    ctx.fillRect(902, 790, 6, 4);
    ctx.fillRect(944, 790, 2, 4);
    ctx.fillRect(982, 790, 8, 4);

    // 3b1b. Droga dojazdowa łukiem zza prawej krawędzi mapy + Dobudówka Komory Paliw (KP) (nie wchodzi na torowisko!)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const drawKpRoadPath = () => {
      ctx.beginPath();
      ctx.moveTo(1108, 632);
      ctx.quadraticCurveTo(1052, 646, 1052, 724);
      ctx.quadraticCurveTo(1052, 794, 1108, 806);
    };
    drawKpRoadPath();
    ctx.strokeStyle = '#3b2c1e';
    ctx.lineWidth = 44;
    ctx.stroke();
    drawKpRoadPath();
    ctx.strokeStyle = '#735a42';
    ctx.lineWidth = 38;
    ctx.stroke();
    // Koleiny i drobne kamienie na ubitej piaskowej drodze paliwiaków
    drawKpRoadPath();
    ctx.strokeStyle = '#5c4632';
    ctx.lineWidth = 10;
    ctx.setLineDash([5, 9]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Dobudówka stacji paliw przy ścianie KP
    ctx.fillStyle = '#18110e';
    ctx.fillRect(991, 666, 36, 122);
    ctx.fillStyle = '#3f352e';
    ctx.fillRect(993, 668, 32, 118);
    // Płyty posadzki w dobudówce KP
    ctx.fillStyle = '#312822';
    for (let py = 682; py < 784; py += 16) {
      ctx.fillRect(993, py, 32, 1);
    }
    // Pasy ostrzegawcze przy stanowisku tankowania
    for (let sy = 680; sy < 776; sy += 10) {
      ctx.fillStyle = Math.floor((sy - 680) / 10) % 2 === 0 ? '#facc15' : '#1f1916';
      ctx.fillRect(1024, sy, 3, 6);
    }
    // Dystrybutor paliwa i olejów (przy ścianie między KP a stanowiskiem tankowania)
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(997, 710, 14, 24);
    ctx.fillStyle = '#d97706';
    ctx.fillRect(998, 711, 12, 22);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(1000, 714, 8, 6); // licznik litrów
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(1000, 723, 8, 7);
    // Beczki z olejem silnikowym (zielona) i HV (niebieska)
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(997, 676, 10, 10);
    ctx.fillRect(997, 689, 10, 10);
    ctx.fillStyle = '#15803d';
    ctx.fillRect(998, 677, 8, 8);
    ctx.fillStyle = '#0369a1';
    ctx.fillRect(998, 690, 8, 8);
    // Gaśnica przy dystrybutorze KP
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(1000, 744, 5, 8);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(1001, 746, 3, 2);

    // 3b2. Słupki dwóch szlabanów przejazdu drogowego (pod T2 i nad F1) oraz podstawa sygnalizatora
    ctx.fillStyle = '#18110e';
    for (const by of [CROSSING_BARRIERS.topY, CROSSING_BARRIERS.bottomY]) {
      ctx.fillRect(CROSSING_BARRIERS.x1 - 4, by - 3, 5, 6);
      ctx.fillRect(CROSSING_BARRIERS.x2 - 1, by - 3, 5, 6);
    }
    ctx.fillRect(CROSSING_BARRIERS.signalX - 4, CROSSING_BARRIERS.signalY - 8, 8, 16);

    // 3c. Brama przed Rząpiem (R) na odgałęzieniu od rozjazdu 7 (oznaczona na przyszłą mechanikę)
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(RZAPIE_GATE.x + 5, RZAPIE_GATE.y - 5);
    ctx.lineTo(RZAPIE_GATE.x - 5, RZAPIE_GATE.y + 5);
    ctx.stroke();

    // 4. Tłuczeń / podsypka pod torami (szary granit dla INDUSTRIAL, schematyczny dla BLUEPRINT)
    for (const e of BAKED_EDGES) {
      ctx.beginPath();
      e.samples.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = isBp ? '#0a1626' : isInd ? '#101317' : '#1b1513';
      ctx.lineWidth = 15.5;
      ctx.stroke();
      ctx.strokeStyle = isBp ? '#132640' : isInd ? '#1f242c' : '#2f2622';
      ctx.lineWidth = 13.5;
      ctx.stroke();
    }
    // Kamyczki tłucznia wzdłuż podsypki
    if (!isBp) {
      for (const e of BAKED_EDGES) {
        for (let d = 2; d < e.length; d += 4) {
          if (rand() < 0.38) continue;
          const s = sampleEdge(e.id, d);
          const side = (rand() > 0.5 ? 1 : -1) * (4.2 + rand() * 3.1);
          const tone = rand();
          ctx.fillStyle = isInd
            ? tone > 0.68
              ? '#525b66'
              : tone > 0.34
              ? '#343b45'
              : '#14181e'
            : tone > 0.68
            ? '#695c53'
            : tone > 0.34
            ? '#4a3f38'
            : '#1d1614';
          ctx.fillRect(
            s.x + Math.cos(s.angle + Math.PI / 2) * side,
            s.y + Math.sin(s.angle + Math.PI / 2) * side,
            1.2,
            1.1
          );
        }
      }
    }

    // 5. Podkłady torowe (ciemne przemysłowe impregnowane w INDUSTRIAL, techniczne w BLUEPRINT, cedrowe w CLASSIC)
    for (const e of BAKED_EDGES) {
      for (let d = 2; d < e.length; d += 6) {
        const s = sampleEdge(e.id, d);
        const nx = Math.cos(s.angle + Math.PI / 2) * 5.8;
        const ny = Math.sin(s.angle + Math.PI / 2) * 5.8;
        ctx.strokeStyle = isBp ? '#0d2138' : isInd ? '#12151a' : '#241811';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(Math.round(s.x - nx), Math.round(s.y - ny + 0.8));
        ctx.lineTo(Math.round(s.x + nx), Math.round(s.y + ny + 0.8));
        ctx.stroke();
        ctx.strokeStyle = isBp ? '#22446b' : isInd ? '#3c3a39' : '#6c472c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(Math.round(s.x - nx), Math.round(s.y - ny));
        ctx.lineTo(Math.round(s.x + nx), Math.round(s.y + ny));
        ctx.stroke();
        ctx.strokeStyle = isBp ? '#38bdf844' : isInd ? '#57534e' : '#8b5e3b';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(Math.round(s.x - nx * 0.65), Math.round(s.y - ny * 0.65));
        ctx.lineTo(Math.round(s.x + nx * 0.65), Math.round(s.y + ny * 0.65));
        ctx.stroke();
      }
    }

    // 5b. Drewniane belki przejazdowe z gwoździami na skrzyżowaniu z drogą (x = 430, y = 298..346)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(420, 297, 20, 50);
    ctx.fillStyle = '#7c5534';
    ctx.fillRect(421, 298, 18, 48);
    ctx.fillStyle = '#4a311e';
    for (let py = 300; py < 346; py += 6) {
      ctx.fillRect(421, py, 18, 1);
      ctx.fillStyle = '#291c12';
      ctx.fillRect(423, py + 2, 1, 1);
      ctx.fillRect(435, py + 2, 1, 1);
      ctx.fillStyle = '#4a311e';
    }
    ctx.fillStyle = '#9b6e46';
    ctx.fillRect(421, 298, 2, 48);
    ctx.fillRect(437, 298, 2, 48);

    // 6. Dwie stalowe szyny z cieniem i jasnym połyskiem na główce
    for (const e of BAKED_EDGES) {
      for (const offset of [-3.2, 3.2]) {
        const traceRail = (shiftY: number, color: string, width: number) => {
          ctx.beginPath();
          for (let i = 0; i < e.samples.length; i++) {
            const p = e.samples[i];
            const prev = e.samples[Math.max(0, i - 1)];
            const next = e.samples[Math.min(e.samples.length - 1, i + 1)];
            const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
            const ox = p.x + Math.cos(ang + Math.PI / 2) * offset;
            const oy = p.y + Math.sin(ang + Math.PI / 2) * offset + shiftY;
            if (i === 0) ctx.moveTo(ox, oy);
            else ctx.lineTo(ox, oy);
          }
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.stroke();
        };
        traceRail(0.65, '#191210', 2.3);
        traceRail(0, '#8e9aa8', 1.45);
        traceRail(-0.22, '#f1f5f9', 0.72);
      }
    }

    // 7. Pasy ostrzegawcze w komorach KP i W (S ma pełną zabudowę podszybia, Z własną obudowę)
    for (const z of ZONE_DEFS) {
      if (z.id === 'KP' || z.id === 'W') {
        ctx.fillStyle = z.color;
        ctx.globalAlpha = 0.14;
        ctx.fillRect(z.x + 1, z.y + 1, z.w - 2, z.h - 2);
        ctx.globalAlpha = 1;
        // Delikatna pikselowa obwódka
        ctx.strokeStyle = z.color;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 1;
        ctx.strokeRect(z.x + 1, z.y + 1, z.w - 2, z.h - 2);
        ctx.globalAlpha = 1;
      }
    }

    // 7b. Stalowa konstrukcja nośna kompaktowej klatki 1-wozowej (prowadniki, liny nośne, filary)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(796, 375, 4, 38);
    ctx.fillRect(828, 375, 4, 38);
    ctx.fillStyle = '#8a7e77';
    ctx.fillRect(797, 376, 2, 36);
    ctx.fillRect(829, 376, 2, 36);
    // Dwie liny wyciągowe po bokach klatki
    ctx.fillStyle = '#18110e';
    ctx.fillRect(791, 390, 6, 8);
    ctx.fillRect(831, 390, 6, 8);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(792, 391, 4, 6);
    ctx.fillRect(832, 391, 4, 6);
    ctx.fillStyle = '#475569';
    ctx.fillRect(793, 393, 2, 2);
    ctx.fillRect(833, 393, 2, 2);

    // Cztery narożne filary kratownicowe wieży / krzesła szybowego (dopasowane do 1 wozu)
    const shaftPillars = [
      [786, 370],
      [832, 370],
      [786, 408],
      [832, 408],
    ];
    for (const [px, py] of shaftPillars) {
      ctx.fillStyle = '#18110e';
      ctx.fillRect(px, py, 9, 9);
      ctx.fillStyle = '#5c524d';
      ctx.fillRect(px + 1, py + 1, 7, 7);
      ctx.fillStyle = '#8b7b72';
      ctx.fillRect(px + 1, py + 1, 7, 2);
      ctx.fillRect(px + 1, py + 1, 2, 7);
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(px + 2, py + 2, 1, 1);
      ctx.fillRect(px + 6, py + 2, 1, 1);
      ctx.fillRect(px + 2, py + 6, 1, 1);
      ctx.fillRect(px + 6, py + 6, 1, 1);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(px + 3, py + 4, 3, 2);
    }

    // 8. Odboje końcowe (solidne drewniano-stalowe z ciemnym konturem)
    for (const n of TRACK_NODES) {
      if (!n.isBuffer) continue;
      const bx = Math.round(n.x);
      const by = Math.round(n.y);
      ctx.fillStyle = '#18110e';
      ctx.fillRect(bx - 7, by - 7, 14, 14);
      ctx.fillStyle = '#6c472c';
      ctx.fillRect(bx - 6, by - 6, 12, 12);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(bx - 5, by - 5, 10, 4);
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(bx - 5, by - 1, 10, 2);
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(bx - 5, by + 2, 10, 2);
    }

    // 9. Napis i oznaczenia na piaskowym przejeździe drogowym oraz wyjeździe na oddział
    ctx.fillStyle = '#f5e6c8';
    ctx.font = 'bold 7px monospace';
    ctx.fillText('PRZEJAZD', r.x + 10, r.y + 11);
    ctx.fillStyle = '#e7d0a7';
    ctx.font = 'bold 6px monospace';
    ctx.fillText('← ODDZIAŁ', 96, 324);

    // 10. Rampa rozładunkowa Firma (F) — ciepły drewniano-stalowy pomost z konturem i skrzynkami
    ctx.fillStyle = '#18110e';
    ctx.fillRect(390, 576, 32, 90);
    ctx.fillStyle = '#6a4b34';
    ctx.fillRect(392, 578, 28, 86);
    // Deski pokładu rampy
    for (let ry = 582; ry < 662; ry += 8) {
      ctx.fillStyle = '#4f3623';
      ctx.fillRect(393, ry, 25, 1);
      ctx.fillStyle = '#856042';
      ctx.fillRect(393, ry + 1, 25, 1);
    }
    // Małe skrzynki dostawcze na tylnym skraju rampy (dekoracja poza skrajnią)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(394, 586, 8, 8);
    ctx.fillStyle = '#b47a44';
    ctx.fillRect(395, 587, 6, 6);
    ctx.fillStyle = '#d49a5d';
    ctx.fillRect(395, 587, 6, 1);
    ctx.fillStyle = '#18110e';
    ctx.fillRect(394, 646, 9, 9);
    ctx.fillStyle = '#5a7852';
    ctx.fillRect(395, 647, 7, 7);
    ctx.fillStyle = '#7ba06f';
    ctx.fillRect(395, 647, 7, 1);
    // Niebieska stalowa krawędź rampy
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(418, 578, 2, 86);
    // Ograniczniki stanowiska (wg kresek na szkicu)
    ctx.fillStyle = '#60a5fa';
    ctx.fillRect(424, 576, 12, 2);
    ctx.fillRect(424, 666, 12, 2);
    // Podstawki małych światełek przy krawędzi rampy Firma (F)
    for (const ly of [584, 608, 634, 658]) {
      ctx.fillStyle = '#18110e';
      ctx.fillRect(415, ly - 2, 4, 4);
      ctx.fillStyle = '#786c66';
      ctx.fillRect(416, ly - 1, 2, 2);
    }

    // 11. Obudowany Wywrot podłużny (WR), Kołyska (K) i budka suwnicy (HAK) — ciepły kamień, drewno i stal
    // --- A) Obudowa WR ---
    ctx.fillStyle = '#18110e';
    ctx.fillRect(44, 88, 96, 13);
    ctx.fillStyle = '#5c4d44';
    ctx.fillRect(46, 90, 92, 9);
    ctx.fillStyle = '#7e6a5e';
    ctx.fillRect(46, 90, 92, 2);
    ctx.fillStyle = '#2e241f';
    ctx.fillRect(46, 97, 92, 2);
    for (let wx = 54; wx < 134; wx += 14) {
      ctx.fillStyle = '#8b776a';
      ctx.fillRect(wx, 92, 2, 5);
    }

    // Południowa komora / obudowa wywrotu podłużnego WR
    ctx.fillStyle = '#18110e';
    ctx.fillRect(44, 112, 96, 34);
    ctx.fillStyle = '#59483d';
    ctx.fillRect(46, 114, 92, 30);
    // Wnętrze stanowiska WR
    ctx.fillStyle = '#261d18';
    ctx.fillRect(50, 117, 84, 24);
    // Kratownica zsypowa wzdłuż toru WR
    ctx.fillStyle = '#6c5a4d';
    for (let gx = 54; gx < 132; gx += 6) {
      ctx.fillRect(gx, 115, 2, 4);
    }
    // Filary boczne i obwódka bezpieczeństwa WR
    ctx.fillStyle = '#7e6a5e';
    ctx.fillRect(46, 114, 4, 30);
    ctx.fillRect(134, 114, 4, 30);
    ctx.fillStyle = '#2e241f';
    ctx.fillRect(46, 141, 92, 3);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1;
    ctx.strokeRect(50.5, 117.5, 83, 22);
    // Pasy ostrzegawcze na narożnikach obudowy WR
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(46, 114, 4, 3);
    ctx.fillRect(134, 114, 4, 3);
    ctx.fillRect(46, 90, 4, 3);
    ctx.fillRect(134, 90, 4, 3);

    // --- B) Zwarta obudowa Kołyski (K) i budki suwnicy (HAK) ---
    ctx.fillStyle = '#18110e';
    ctx.fillRect(138, 150, 43, 92);
    ctx.fillStyle = '#59483d';
    ctx.fillRect(140, 152, 39, 88);
    ctx.fillStyle = '#7e6a5e';
    ctx.fillRect(140, 152, 39, 2);
    ctx.fillRect(140, 152, 3, 88);
    ctx.fillStyle = '#2c221d';
    ctx.fillRect(140, 237, 39, 3);

    // Budka / stanowisko suwnicy (HAK)
    ctx.fillStyle = '#6c472c';
    ctx.fillRect(145, 157, 33, 22);
    ctx.strokeStyle = '#cbb393';
    ctx.lineWidth = 1;
    ctx.strokeRect(145.5, 157.5, 32, 21);
    ctx.fillStyle = '#8b5e3b';
    ctx.fillRect(147, 159, 29, 3);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(149, 163, 25, 2);

    // Prawa podpora suwnicy nad torem K i WYSIĘGNIK połączony z torem K i wyjazdem z drogi przejazdowej!
    ctx.fillStyle = '#18110e';
    ctx.fillRect(196, 159, 6, 10);
    ctx.fillRect(262, 188, 6, 10);
    ctx.fillRect(262, 224, 6, 10);
    ctx.fillStyle = '#7a685c';
    ctx.fillRect(197, 160, 4, 8);
    ctx.fillRect(263, 189, 4, 8);
    ctx.fillRect(263, 225, 4, 8);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(198, 161, 2, 2);

    // Szyny suwnicy połączone z torem K w stronę podjazdu z drogi przejazdowej
    ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
    ctx.fillRect(172, 191, 94, 3);
    ctx.fillRect(172, 226, 94, 3);

    // Zwarta komora podnośnika / kołyski (K)
    ctx.fillStyle = '#2b211c';
    ctx.fillRect(145, 185, 33, 49);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1;
    ctx.strokeRect(145.5, 185.5, 32, 48);
    ctx.fillStyle = '#9b8b80';
    ctx.fillRect(172, 193, 6, 4);
    ctx.fillRect(172, 222, 6, 4);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(175, 187, 3, 45);

    // --- C) Kompaktowy otwarty zsyp na piach / żwir PO PRAWEJ stronie toru K ---
    ctx.fillStyle = '#18110e';
    ctx.fillRect(194, 187, 30, 5);
    ctx.fillRect(194, 231, 30, 5);
    ctx.fillStyle = '#6c5a4d';
    ctx.fillRect(195, 188, 28, 3);
    ctx.fillRect(195, 232, 28, 3);
    ctx.fillStyle = '#8b776a';
    ctx.fillRect(195, 188, 28, 1);
    ctx.fillRect(195, 234, 28, 1);
    // Stalowa rynna / zsyp
    ctx.fillStyle = '#5c4e46';
    ctx.fillRect(194, 191, 4, 41);
    ctx.fillStyle = '#8f7d72';
    ctx.fillRect(195, 192, 1, 39);
    // Wnętrze wnęki zsypowej
    ctx.fillStyle = '#402f20';
    ctx.fillRect(198, 191, 25, 41);
    // Złocisto-ciepła pryzma piachu i żwiru
    ctx.fillStyle = '#9c784e';
    ctx.fillRect(198, 195, 18, 33);
    ctx.fillStyle = '#b99364';
    ctx.fillRect(198, 199, 14, 25);
    ctx.fillStyle = '#d3b283';
    ctx.fillRect(199, 204, 10, 15);
    for (let i = 0; i < 36; i++) {
      const gx = 198 + Math.floor(rand() * 21);
      const gy = 193 + Math.floor(rand() * 37);
      ctx.fillStyle = rand() > 0.45 ? '#e4c99e' : rand() > 0.5 ? '#7c5d3a' : '#85786c';
      ctx.fillRect(gx, gy, 2, 2);
    }
    for (let i = 0; i < 16; i++) {
      const sx = 220 + Math.floor(rand() * 14);
      const sy = 194 + Math.floor(rand() * 36);
      ctx.fillStyle = rand() > 0.5 ? '#c7a474' : '#856440';
      ctx.fillRect(sx, sy, 2, 2);
    }

    // Krawężnik oporowy nad i pod wnęką zsypową
    ctx.fillStyle = '#7a695d';
    ctx.fillRect(220, 174, 3, 14);
    ctx.fillRect(220, 235, 3, 12);
    ctx.fillStyle = '#a38f80';
    ctx.fillRect(220, 176, 3, 2);
    ctx.fillRect(220, 239, 3, 2);

    // Belka drewniana zamykająca obudowę przy odbojnicy K
    ctx.fillStyle = '#18110e';
    ctx.fillRect(178, 264, 20, 6);
    ctx.fillStyle = '#7c5433';
    ctx.fillRect(179, 265, 18, 4);
    ctx.fillStyle = '#4f331d';
    ctx.fillRect(179, 268, 18, 1);

    // 12. Płyty stalowe krzyżów
    const drawDiamondPlate = (cx: number, cy: number): void => {
      ctx.save();
      ctx.translate(Math.round(cx), Math.round(cy));
      ctx.fillStyle = '#18110e';
      ctx.fillRect(-7, -5, 14, 10);
      ctx.strokeStyle = '#7f726a';
      ctx.lineWidth = 1;
      ctx.strokeRect(-6, -4, 12, 8);
      ctx.strokeStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(-5, -3);
      ctx.lineTo(5, 3);
      ctx.moveTo(5, -3);
      ctx.lineTo(-5, 3);
      ctx.stroke();
      ctx.restore();
    };
    drawDiamondPlate(299, 90);

    const kEdge = getEdge('e_15_to_k');
    let crossX = 198;
    let bestDy = Infinity;
    for (const p of kEdge.samples) {
      const dy = Math.abs(p.y - 108);
      if (dy < bestDy) {
        bestDy = dy;
        crossX = p.x;
      }
    }
    drawDiamondPlate(crossX, 108);

    // 13. Górna belka suwnicy (HAK) nad pionowym torem K
    ctx.fillStyle = 'rgba(253, 224, 71, 0.8)';
    ctx.fillRect(175, 163, 24, 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(186, 162, 4, 4);

    // 14. Stanowisko CZYSTA WODA — kamienna cembrowina i czysta turkusowa woda (Stardew pond)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(744, 1032, 28, 24);
    ctx.fillStyle = '#7d6c60';
    ctx.fillRect(745, 1033, 26, 22);
    ctx.fillStyle = '#0e7490';
    ctx.fillRect(748, 1036, 20, 16);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(750, 1039, 14, 2);
    ctx.fillRect(753, 1046, 10, 2);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(751, 1039, 4, 1);
    ctx.fillRect(758, 1046, 3, 1);

    // 15. Portal wjazdowy KMW — drewniano-kamienny tunel z ostrzegawczą belką
    ctx.fillStyle = '#18110e';
    ctx.fillRect(799, 1039, 34, 36);
    ctx.fillStyle = '#5c4636';
    ctx.fillRect(801, 1041, 30, 32);
    ctx.fillStyle = '#140f0f';
    ctx.fillRect(806, 1050, 20, 22);
    for (let kx = 801; kx < 831; kx += 6) {
      ctx.fillStyle = Math.floor((kx - 801) / 6) % 2 === 0 ? '#dc2626' : '#facc15';
      ctx.fillRect(kx, 1041, 6, 4);
    }
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1;
    ctx.strokeRect(800.5, 1040.5, 31, 33);

    // 16. Poszerzona Wydawka (W) — ciepła kamienno-warsztatowa hala z kanałem i suwnicą
    ctx.fillStyle = '#18110e';
    ctx.fillRect(658, 812, 27, 46);
    ctx.fillStyle = '#52443a';
    ctx.fillRect(660, 814, 24, 42);
    ctx.fillStyle = '#67564a';
    ctx.fillRect(663, 818, 21, 34);
    ctx.fillStyle = 'rgba(34, 24, 19, 0.45)';
    ctx.fillRect(664, 822, 24, 5);
    ctx.fillRect(664, 843, 24, 5);

    // Główna posadzka hali Wydawki (W)
    ctx.fillStyle = '#18110e';
    ctx.fillRect(683, 785, 94, 100);
    ctx.fillStyle = '#473930';
    ctx.fillRect(685, 787, 90, 96);
    // Spoiny płyt kamiennych
    ctx.fillStyle = '#362a23';
    for (let wy = 799; wy < 880; wy += 14) {
      ctx.fillRect(685, wy, 90, 1);
    }
    for (let wx = 699; wx < 774; wx += 16) {
      ctx.fillRect(wx, 787, 1, 96);
    }
    ctx.fillStyle = '#6d594c';
    ctx.fillRect(685, 787, 90, 3);
    ctx.fillRect(685, 880, 90, 3);
    for (let wx = 694; wx < 770; wx += 22) {
      ctx.fillStyle = '#8b7566';
      ctx.fillRect(wx, 787, 3, 4);
      ctx.fillRect(wx, 879, 3, 4);
    }

    // Pasy najazdowe po obu stronach kanału
    ctx.fillStyle = '#5c4b3f';
    ctx.fillRect(685, 814, 66, 8);
    ctx.fillRect(685, 848, 66, 8);

    // Wgłębiony kanał rewizyjny / do rozbiórki maszyn
    ctx.fillStyle = '#150f0d';
    ctx.fillRect(696, 822, 52, 26);
    ctx.fillStyle = '#3b2e28';
    for (let gx = 702; gx < 746; gx += 8) {
      ctx.fillRect(gx, 824, 2, 22);
    }
    ctx.fillStyle = '#665347';
    ctx.fillRect(698, 834, 48, 2);
    for (let kx = 696; kx < 748; kx += 8) {
      ctx.fillStyle = Math.floor((kx - 696) / 8) % 2 === 0 ? '#facc15' : '#261b16';
      ctx.fillRect(kx, 821, 5, 2);
      ctx.fillRect(kx, 847, 5, 2);
    }
    ctx.strokeStyle = '#7e6a5c';
    ctx.lineWidth = 1;
    ctx.strokeRect(695.5, 821.5, 53, 27);

    // Krawędź załadunkowa przy torze W
    for (let ky = 792; ky < 878; ky += 8) {
      ctx.fillStyle = Math.floor((ky - 792) / 8) % 2 === 0 ? '#f59e0b' : '#261b16';
      ctx.fillRect(771, ky, 3, 5);
    }

    // Sprzęt warsztatowy na hali Wydawki (W): spawarka, butle z gazem, gaśnica, stół ślusarski
    // 1. Spawarka na kółkach (niebiesko-żółta z przewodami przy północnej krawędzi kanału)
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(688, 792, 13, 10);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(689, 793, 11, 8);
    ctx.fillStyle = '#60a5fa';
    ctx.fillRect(689, 793, 11, 2);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(691, 796, 4, 3); // panel pokręteł
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(696, 796, 3, 3); // gniazda kabli
    // Przewód spawalniczy w stronę kanału
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(698, 801);
    ctx.quadraticCurveTo(702, 809, 706, 814);
    ctx.stroke();

    // 2. Butle gazowe (tlen + acetylen) w stojaku obok spawarki
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(704, 791, 9, 10);
    ctx.fillStyle = '#0284c7'; // niebieska butla (tlen)
    ctx.fillRect(705, 792, 3, 8);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(706, 792, 1, 2);
    ctx.fillStyle = '#b45309'; // brązowo-żółta butla (acetylen)
    ctx.fillRect(709, 792, 3, 8);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(710, 792, 1, 2);

    // 3. Gaśnica czerwona (na południowej ścianie hali przy przejściu)
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(689, 867, 7, 11);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(690, 869, 5, 8);
    ctx.fillStyle = '#f87171';
    ctx.fillRect(691, 870, 1, 6);
    ctx.fillStyle = '#f8fafc'; // biała etykieta
    ctx.fillRect(691, 872, 3, 2);
    ctx.fillStyle = '#1f2937'; // zawór i dysza
    ctx.fillRect(691, 867, 3, 2);
    ctx.fillRect(694, 868, 2, 1);

    // 4. Stół ślusarski z imadłem i narzędziami (południowo-wschodni róg hali)
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(703, 868, 22, 10);
    ctx.fillStyle = '#6b4c35';
    ctx.fillRect(704, 869, 20, 8);
    ctx.fillStyle = '#8b6548';
    ctx.fillRect(704, 869, 20, 2);
    ctx.fillStyle = '#94a3b8'; // klucze / imadło na stole
    ctx.fillRect(707, 872, 4, 2);
    ctx.fillRect(714, 871, 6, 1);
    ctx.fillRect(716, 874, 5, 1);

    // Prawa podpora suwnicy poza skrajnią toru W
    ctx.fillStyle = '#18110e';
    ctx.fillRect(788, 800, 6, 8);
    ctx.fillRect(788, 861, 6, 8);
    ctx.fillStyle = '#7e6a5c';
    ctx.fillRect(789, 801, 4, 6);
    ctx.fillRect(789, 862, 4, 6);

    // Górne belki suwnicy załadunkowej
    ctx.fillStyle = 'rgba(251, 191, 36, 0.8)';
    ctx.fillRect(694, 803, 98, 2);
    ctx.fillRect(694, 864, 98, 2);
    ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
    ctx.fillRect(757, 803, 3, 63);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(756, 832, 5, 5);

    // 17. Zajezdnia LDS (Z) — przytulny kamienny placyk, drewniany kącik i ciepła warsztatowa podłoga
    // --- 0) Mały kamienny placyk między torem (852) a budynkiem Zajezdni (888) ---
    ctx.fillStyle = '#18110e';
    ctx.fillRect(920, 860, 150, 30);
    ctx.fillStyle = '#604e41';
    ctx.fillRect(922, 862, 146, 26);
    ctx.fillStyle = '#725d4e';
    ctx.fillRect(924, 864, 142, 24);
    ctx.fillStyle = '#4f3f34';
    for (let px = 936; px < 1064; px += 14) {
      ctx.fillRect(px, 864, 1, 24);
    }
    ctx.fillRect(924, 875, 142, 1);
    // Ciepły chodnik prosto do głównych drzwi
    ctx.fillStyle = '#8b725e';
    ctx.fillRect(1002, 864, 26, 24);
    // Żółto-ciemny pas bezpieczeństwa wzdłuż samego toru (852)
    for (let px = 976; px < 1066; px += 8) {
      ctx.fillStyle = Math.floor((px - 976) / 8) % 2 === 0 ? '#facc15' : '#261b16';
      ctx.fillRect(px, 860, 5, 3);
    }
    ctx.fillStyle = '#9b8575';
    ctx.fillRect(922, 862, 2, 26);
    ctx.fillRect(1066, 862, 2, 26);

    // --- A) Kącik wypoczynkowy obok zajezdni (x: 922..970, y: 904..946) ---
    ctx.fillStyle = '#18110e';
    ctx.fillRect(920, 902, 52, 46);
    ctx.fillStyle = '#5c493b';
    ctx.fillRect(922, 904, 48, 42);
    ctx.fillStyle = '#6f5949';
    ctx.fillRect(924, 906, 44, 38);
    ctx.fillStyle = '#4f3e32';
    for (let py = 916; py < 944; py += 10) {
      ctx.fillRect(924, py, 44, 1);
    }
    ctx.fillStyle = '#8f633e';
    ctx.fillRect(922, 904, 2, 42);
    ctx.fillRect(922, 944, 48, 2);

    // Lewe drewniane krzesło (oparcie od lewej)
    ctx.fillStyle = 'rgba(24,14,10,0.55)';
    ctx.fillRect(929, 922, 9, 12);
    ctx.fillStyle = '#18110e';
    ctx.fillRect(927, 919, 10, 13);
    ctx.fillStyle = '#8b5e36';
    ctx.fillRect(928, 920, 8, 11);
    ctx.fillStyle = '#bd8852';
    ctx.fillRect(930, 921, 5, 9);
    ctx.fillStyle = '#643f21';
    ctx.fillRect(928, 920, 2, 11);

    // Stolik pomiędzy krzesłami
    ctx.fillStyle = 'rgba(24,14,10,0.55)';
    ctx.fillRect(940, 919, 15, 17);
    ctx.fillStyle = '#18110e';
    ctx.fillRect(938, 916, 16, 18);
    ctx.fillStyle = '#784e2b';
    ctx.fillRect(939, 917, 14, 16);
    ctx.fillStyle = '#ab7745';
    ctx.fillRect(940, 918, 12, 14);
    ctx.fillStyle = '#cb9a66';
    ctx.fillRect(941, 919, 10, 2);
    // Kubki emaliowane i notes na stoliku
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(942, 922, 2, 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(948, 928, 2, 2);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(943, 927, 3, 4);

    // Prawe drewniane krzesło (oparcie od prawej)
    ctx.fillStyle = 'rgba(24,14,10,0.55)';
    ctx.fillRect(957, 922, 9, 12);
    ctx.fillStyle = '#18110e';
    ctx.fillRect(955, 919, 10, 13);
    ctx.fillStyle = '#8b5e36';
    ctx.fillRect(956, 920, 8, 11);
    ctx.fillStyle = '#bd8852';
    ctx.fillRect(957, 921, 5, 9);
    ctx.fillStyle = '#643f21';
    ctx.fillRect(962, 920, 2, 11);

    // --- B) Główny budynek / pomieszczenie Zajezdni LDS (x: 976..1066, y: 890..952) ---
    ctx.fillStyle = '#140e0d';
    ctx.fillRect(972, 886, 98, 70);
    ctx.fillStyle = '#684e3d';
    ctx.fillRect(974, 888, 94, 66);
    ctx.fillStyle = '#8d6c56';
    ctx.fillRect(974, 888, 94, 2);
    ctx.fillRect(974, 888, 2, 66);
    ctx.fillRect(1066, 888, 2, 66);
    ctx.fillStyle = '#2d2019';
    ctx.fillRect(974, 952, 94, 2);

    // Przytulna terakotowo-łupkowa kafelkowa posadzka
    ctx.fillStyle = '#47362b';
    ctx.fillRect(978, 892, 86, 56);
    ctx.fillStyle = '#5a4435';
    for (let fy = 892; fy < 948; fy += 8) {
      for (let fx = 978; fx < 1064; fx += 8) {
        if ((Math.floor(fx / 8) + Math.floor(fy / 8)) % 2 === 0) {
          ctx.fillRect(fx, fy, 8, 8);
        }
      }
    }
    ctx.fillStyle = 'rgba(26, 16, 12, 0.25)';
    ctx.fillRect(1004, 910, 12, 6);
    ctx.fillRect(1030, 904, 8, 5);

    // Wejście od strony placyku (drzwi / próg + wycieraczka)
    ctx.fillStyle = '#5e3c23';
    ctx.fillRect(1004, 888, 22, 4);
    ctx.fillStyle = '#d4a36a';
    ctx.fillRect(1006, 889, 18, 2);
    ctx.fillStyle = '#7c3f28';
    ctx.fillRect(1006, 894, 18, 6);
    ctx.fillStyle = '#a05a3b';
    ctx.fillRect(1008, 895, 14, 4);

    // Drzwi boczne na zewnątrz w stronę stolika z krzesłami
    ctx.fillStyle = '#5e3c23';
    ctx.fillRect(974, 920, 4, 14);
    ctx.fillStyle = '#d4a36a';
    ctx.fillRect(975, 922, 2, 10);

    // Rząd szafek BHP w środku przy południowej ścianie (5 szafek!)
    for (let lx = 984; lx <= 1028; lx += 11) {
      ctx.fillStyle = '#18110e';
      ctx.fillRect(lx - 1, 931, 12, 17);
      ctx.fillStyle = '#4e5f6b';
      ctx.fillRect(lx, 932, 10, 15);
      ctx.fillStyle = '#6c808f';
      ctx.fillRect(lx + 1, 933, 8, 13);
      ctx.fillStyle = '#25313a';
      ctx.fillRect(lx + 2, 935, 6, 1);
      ctx.fillRect(lx + 2, 937, 6, 1);
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(lx + 7, 940, 1, 2);
    }

    // Stół warsztatowy przy lewej ścianie
    ctx.fillStyle = '#18110e';
    ctx.fillRect(978, 895, 13, 22);
    ctx.fillStyle = '#784e2b';
    ctx.fillRect(979, 896, 11, 20);
    ctx.fillStyle = '#ab7745';
    ctx.fillRect(980, 897, 9, 18);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(982, 899, 4, 3);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(982, 906, 5, 4);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(983, 912, 2, 2);

    // Szafka sterownicza przy prawej ścianie + beczka i gaśnica
    ctx.fillStyle = '#18110e';
    ctx.fillRect(1048, 895, 15, 22);
    ctx.fillStyle = '#4e5f6b';
    ctx.fillRect(1049, 896, 13, 20);
    ctx.fillStyle = '#6c808f';
    ctx.fillRect(1050, 897, 11, 18);
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(1052, 900, 2, 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(1056, 900, 2, 2);
    ctx.fillStyle = '#18110e';
    ctx.fillRect(1051, 923, 12, 12);
    ctx.fillStyle = '#0369a1';
    ctx.fillRect(1052, 924, 10, 10);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(1054, 926, 6, 6);
    ctx.fillStyle = '#18110e';
    ctx.fillRect(1044, 937, 6, 10);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(1045, 938, 4, 8);
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(1046, 937, 2, 1);

    // Półprzezroczysta złota obwódka podkreślająca strefę startową Z
    ctx.strokeStyle = isBp ? 'rgba(56, 189, 248, 0.7)' : 'rgba(253, 224, 71, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(975.5, 889.5, 91, 63);

    // Chłodny przemysłowy filtr kolorystyczny dla spójności wnętrz hal w trybie INDUSTRIAL / BLUEPRINT
    if (isInd) {
      ctx.save();
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = 'rgba(28, 38, 52, 0.24)';
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);
      ctx.restore();
    } else if (isBp) {
      ctx.save();
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = 'rgba(14, 52, 92, 0.48)';
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);
      ctx.restore();
    }
    ctx.restore();
  }

  public fitCamera(viewW: number, viewH: number): CameraState {
    const pad = 26;
    const zoom = Math.max(0.55, Math.min((viewW - pad * 2) / WORLD_W, (viewH - pad * 2) / WORLD_H));
    return {
      x: WORLD_W / 2,
      y: WORLD_H / 2,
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
    return {
      x: (sx - viewW / 2) / cam.zoom + cam.x,
      y: (sy - viewH / 2) / cam.zoom + cam.y,
    };
  }

  public hitTest(engine: MineGameEngine, wx: number, wy: number): HitResult {
    // 1. Rozsypane materiały
    for (const sp of engine.spills) {
      if (Math.hypot(sp.x - wx, sp.y - wy) <= 16) {
        return { kind: 'spill', id: sp.id };
      }
    }
    // 1b. Brama przed szybem S
    if (
      wx >= SHAFT_GATE.x1 - 8 &&
      wx <= SHAFT_GATE.x2 + 8 &&
      Math.abs(wy - SHAFT_GATE.y) <= 10
    ) {
      return { kind: 'gate', id: 'shaft_gate' };
    }
    // 1b2. Dwie bramy wjazdowe na Komorze Paliw (KP Tor 1 i Tor 2)
    for (const kpGate of [KP_GATES.kp1, KP_GATES.kp2]) {
      if (
        wx >= kpGate.x1 - 6 &&
        wx <= kpGate.x2 + 6 &&
        Math.abs(wy - kpGate.y) <= 10
      ) {
        return { kind: 'gate', id: kpGate.id };
      }
    }
    // 1c. Szlabany i sygnalizator przejazdu drogowego (poniżej T2 i powyżej F1)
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
    // 1d. Punkty sprężonego powietrza (przedmuchiwanie zapylonych rozjazdów)
    for (const ap of AIR_POINTS) {
      if (Math.hypot(ap.x - wx, ap.y - wy) <= 10) {
        return { kind: 'air_point', id: ap.id };
      }
    }
    // 2. Rozjazdy (zwrotnice)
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
    // 2c. Lokomotywa LDS (rozróżnienie na przód i tył — do wsiadania / zmiany kabiny!)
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
    // 4. Uszkodzone odcinki toru (do naprawy)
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

  public render(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    cam: CameraState,
    engine: MineGameEngine
  ): void {
    // Tło poza mapą dopasowane do stylu graficznego
    ctx.fillStyle =
      this.style === 'BLUEPRINT' ? '#040911' : this.style === 'INDUSTRIAL' ? '#090c10' : '#140f10';
    ctx.fillRect(0, 0, viewW, viewH);

    const shakeX = engine.shakeAmount > 0 ? (Math.random() - 0.5) * engine.shakeAmount * 2 : 0;
    const shakeY = engine.shakeAmount > 0 ? (Math.random() - 0.5) * engine.shakeAmount * 2 : 0;

    ctx.save();
    ctx.translate(Math.round(viewW / 2 + shakeX), Math.round(viewH / 2 + shakeY));
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-Math.round(cam.x), -Math.round(cam.y));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1. Statyczna mapa 2× HD
    ctx.drawImage(this.bgCanvas, 0, 0, WORLD_W, WORLD_H);

    // 2. Odcinki uszkodzone / zużyte (wyrwy w torowisku!)
    this.drawTrackConditions(ctx, engine);

    // 3. Maszyna na kanale Wydawki (W) + załoga + dobudówka KP + sygnalista w budce Szybu S
    if (engine.wywrotMachine.active) {
      this.drawWywrotMachine(ctx, engine);
    }
    this.drawWydawkaCrew(ctx, engine);
    this.drawKpFuelStation(ctx, engine);
    this.drawFRampLand(ctx, engine);
    this.drawKCraneAndVehicle(ctx, engine);
    this.drawShaftSignalman(ctx, engine);

    // 4. Rozsypane ładunki + pył na rozjazdach i punkty sprężonego powietrza
    this.drawSpills(ctx, engine);
    this.drawDustAndAirPoints(ctx, engine);

    // 5. Podświetlenie ułożonych dróg na rozjazdach + same zwrotnice + bramy S/KP, kołowrót i szlabany
    this.drawSwitches(ctx, engine);
    this.drawShaftGateAndWinch(ctx, engine);
    this.drawKpGates(ctx, engine);
    this.drawCrossingBarriersAndSignal(ctx, engine);

    // 6. Wagony / cysterny / kontenery + widoczne haki/sprzęgi między LDS a składem
    this.drawCouplingHooks(ctx, engine);
    for (const car of engine.cars) {
      this.drawCar(ctx, car, engine);
    }

    // 7. Żółta lokomotywa LDS
    this.drawLocomotive(ctx, engine);

    // 8. Konwojent i operator
    this.drawKonwojent(ctx, engine);
    if (!engine.operator.inLoco) {
      this.drawOperator(ctx, engine);
    }

    // 9. Cząsteczki (spaliny, iskry)
    this.drawParticles(ctx, engine);

    // 10. Warstwa ciemnego oświetlenia (klimat Punch Club!)
    this.renderLightingLayer(ctx, engine);

    // 11. Pył unoszący się w świetle lamp
    this.drawDust(ctx, engine);

    // 12. Czytelne tabliczki stref i podpowiedzi hover ponad ciemnością
    this.drawZoneLabels(ctx, engine);
    this.drawSwitchBadges(ctx, engine);
    this.drawHoverHint(ctx, engine);

    ctx.restore();

    // 13. Subtelna kinowa winieta krawędzi podziemia
    if (this.style !== 'BLUEPRINT') {
      const vigRadius = Math.hypot(viewW, viewH) * 0.56;
      const vig = ctx.createRadialGradient(
        viewW * 0.5,
        viewH * 0.5,
        vigRadius * 0.42,
        viewW * 0.5,
        viewH * 0.5,
        vigRadius
      );
      vig.addColorStop(0, 'rgba(6, 4, 5, 0)');
      vig.addColorStop(1, this.style === 'INDUSTRIAL' ? 'rgba(4, 7, 12, 0.46)' : 'rgba(6, 4, 5, 0.38)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, viewW, viewH);
    }
  }

  private drawTrackConditions(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const pulse = 0.55 + Math.sin(engine.time * 4) * 0.25;
    for (const e of BAKED_EDGES) {
      const cond = engine.trackConditions[e.id];
      if (!cond || cond === 'good') continue;
      const isHover = this.hoverHit.kind === 'damaged_edge' && this.hoverHit.id === e.id;

      ctx.save();
      ctx.beginPath();
      e.samples.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      if (cond === 'damaged') {
        ctx.strokeStyle = isHover ? '#fca5a5' : `rgba(220, 38, 38, ${pulse})`;
        ctx.lineWidth = isHover ? 6 : 4;
        ctx.setLineDash([4, 5]);
        ctx.stroke();
        // Małe wyrwy / wybite podkłady
        const mid = sampleEdge(e.id, e.length * 0.5);
        ctx.setLineDash([]);
        ctx.fillStyle = '#090c11';
        ctx.fillRect(Math.round(mid.x - 5), Math.round(mid.y - 3), 10, 6);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(Math.round(mid.x - 2), Math.round(mid.y - 2), 4, 4);
      } else {
        ctx.strokeStyle = isHover ? '#fde68a' : 'rgba(217, 119, 6, 0.45)';
        ctx.lineWidth = isHover ? 5 : 3;
        ctx.setLineDash([5, 7]);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawSwitches(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    for (const def of SWITCH_DEFS) {
      const sw = engine.switches[def.id];
      const node = getNode(def.nodeId);
      const activeEdgeId = sw.state === 0 ? def.mainEdge : def.divergeEdge;
      const activeEdge = getEdge(activeEdgeId);
      const isHover = this.hoverHit.kind === 'switch' && this.hoverHit.id === def.id;

      // Podświetlenie aktywnego rozgałęzienia (18 px od węzła)
      const fromStart = activeEdge.from === def.nodeId;
      ctx.beginPath();
      const segLen = Math.min(20, activeEdge.length);
      for (let d = 0; d <= segLen; d += 3) {
        const dist = fromStart ? d : activeEdge.length - d;
        const p = sampleEdge(activeEdgeId, dist);
        if (d === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = sw.locked ? '#ef4444' : sw.resistance > 1 ? '#f59e0b' : '#10b981';
      ctx.lineWidth = isHover ? 4.5 : 3;
      ctx.stroke();

      // Mała pikselowa zwrotnica / latarnia zwrotnicowa z ciemnym konturem
      const yank = engine.time - sw.lastYankTime < 0.2 ? 1 : 0;
      const sz = isHover ? 9 : 7;
      ctx.fillStyle = '#18110e';
      ctx.fillRect(Math.round(node.x - sz / 2 - yank), Math.round(node.y - sz / 2), sz, sz);
      ctx.fillStyle = sw.locked ? '#dc2626' : sw.resistance > 1 ? '#f59e0b' : '#10b981';
      ctx.fillRect(Math.round(node.x - (sz - 2) / 2 - yank), Math.round(node.y - (sz - 2) / 2), sz - 2, sz - 2);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(Math.round(node.x - (sz - 2) / 2 - yank), Math.round(node.y - (sz - 2) / 2), sz - 2, 1);
    }
  }

  private drawShaftGateAndWinch(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const { x1, x2, y } = SHAFT_GATE;
    const mid = (x1 + x2) / 2;
    const halfSpan = (x2 - x1) / 2;
    const slide = engine.gateAnim * (halfSpan - 3);
    const isHover = this.hoverHit.kind === 'gate';

    // Przesuwne skrzydła bramy między rozjazdami 1 i 2
    ctx.fillStyle = engine.gateOpen ? '#065f46' : '#7f1d1d';
    ctx.fillRect(Math.round(x1), y - 2, Math.round(halfSpan - slide), 4);
    ctx.fillRect(Math.round(mid + slide), y - 2, Math.round(halfSpan - slide), 4);

    // Pasy ostrzegawcze na bramie
    ctx.fillStyle = engine.gateOpen ? '#10b981' : '#f59e0b';
    ctx.fillRect(Math.round(x1 + halfSpan - slide - 3), y - 2, 3, 4);
    ctx.fillRect(Math.round(mid + slide), y - 2, 3, 4);

    if (isHover) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1;
      ctx.strokeRect(x1 - 3, y - 5, x2 - x1 + 6, 10);
    }

    // Mały napis / lampka stanu bramy
    ctx.fillStyle = engine.gateOpen ? '#10b981' : engine.gateReady ? '#f59e0b' : '#ef4444';
    ctx.fillRect(x1 - 4, y - 2, 2, 4);

    // 1. Wizualizacja ruchu klatki 1-wozowej w głąb szybu (gdy jedzie do góry / czeka / zjeżdża)
    if (engine.shaftCageAnim > 0.02) {
      const a = engine.shaftCageAnim;
      ctx.fillStyle = `rgba(10, 8, 12, ${Math.min(0.92, a * 0.95).toFixed(2)})`;
      ctx.fillRect(801, 377, 26, 34);
      // Linie głębi szybu + przesuwające się prowadnice
      const scroll = (engine.time * (engine.shaftPhase === 'HOIST_UP' ? -36 : engine.shaftPhase === 'HOIST_DOWN' ? 36 : 0)) % 8;
      ctx.strokeStyle = `rgba(100, 116, 139, ${(0.35 * a).toFixed(2)})`;
      ctx.lineWidth = 1;
      for (let gy = 380 + scroll; gy < 409; gy += 8) {
        if (gy >= 378 && gy <= 408) {
          ctx.beginPath();
          ctx.moveTo(803, gy);
          ctx.lineTo(825, gy);
          ctx.stroke();
        }
      }
      // Gdy klatka zjeżdża z nowym ładunkiem — widać zarys wozu w studni!
      if (engine.shaftCageCargo && engine.shaftPhase === 'HOIST_DOWN') {
        const cargoAlpha = Math.max(0.25, 1 - a);
        ctx.fillStyle = `rgba(56, 189, 248, ${(cargoAlpha * 0.85).toFixed(2)})`;
        ctx.fillRect(808, 385, 12, 18);
        ctx.strokeStyle = `rgba(254, 240, 138, ${(cargoAlpha * 0.9).toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.strokeRect(808, 385, 12, 18);
      }
    }

    // 2. Animowane wrota klatki szybowej (północ y=374 i południe y=412)
    // closedAnim: 0 = otwarte (rozsunięte na boki), 1 = zamknięte (na środku toru)
    const closed = engine.shaftCageClosedAnim;
    for (const cy of [374, 412]) {
      const leafW = Math.round(1 + closed * 14);
      ctx.fillStyle = '#18110e';
      ctx.fillRect(799, cy - 2, leafW + 1, 5);
      ctx.fillRect(829 - leafW, cy - 2, leafW + 1, 5);
      ctx.fillStyle = closed > 0.3 ? '#991b1b' : '#5c524d';
      ctx.fillRect(799, cy - 1, leafW, 3);
      ctx.fillRect(829 - leafW, cy - 1, leafW, 3);
      ctx.fillStyle = closed > 0.3 ? '#facc15' : '#4ade80';
      ctx.fillRect(799 + leafW - 2, cy - 1, 2, 3);
      ctx.fillRect(829 - leafW, cy - 1, 2, 3);
    }

    // 3. Północny hydrauliczny ZAPYCHAŁ / ZAPYCHAŁKA (wpycha pusty wóz przed klatką do środka klatki)
    if (engine.shaftPusherInAnim > 0.01) {
      const pLen = Math.round(engine.shaftPusherInAnim * 44);
      // Tłoczysko stalowe
      ctx.fillStyle = '#18110e';
      ctx.fillRect(812, 342, 4, pLen);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(813, 342, 2, pLen);
      // Żółto-czarna głowica zapychaka
      const headY = 342 + pLen;
      ctx.fillStyle = '#18110e';
      ctx.fillRect(808, headY - 2, 12, 5);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(809, headY - 1, 10, 3);
      ctx.fillStyle = '#18110e';
      ctx.fillRect(811, headY - 1, 2, 3);
      ctx.fillRect(815, headY - 1, 2, 3);
    }

    // 4. Południowy hydrauliczny WYPYCHAK (wypycha nowy pełny wóz z klatki na stronę NOWE)
    if (engine.shaftPusherOutAnim > 0.01) {
      const pLen = Math.round(engine.shaftPusherOutAnim * 50);
      ctx.fillStyle = '#18110e';
      ctx.fillRect(812, 404, 4, pLen);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(813, 404, 2, pLen);
      const headY = 404 + pLen;
      ctx.fillStyle = '#18110e';
      ctx.fillRect(808, headY - 2, 12, 5);
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(809, headY - 1, 10, 3);
      ctx.fillStyle = '#18110e';
      ctx.fillRect(811, headY - 1, 2, 3);
      ctx.fillRect(815, headY - 1, 2, 3);
    }

    // 5. Kołowrót przy kompaktowym szybie S (x: 772, y: 385)
    const wx = 772;
    const wy = 385;
    ctx.fillStyle = '#18110e';
    ctx.fillRect(wx - 7, wy - 7, 14, 14);
    const showDrum = engine.progress.winchLevel > 0 || engine.winchActive;
    ctx.fillStyle = engine.winchActive ? '#f59e0b' : showDrum ? '#6c625b' : '#4a3d35';
    ctx.fillRect(wx - 5, wy - 5, 10, 10);
    ctx.fillStyle = '#29211d';
    ctx.fillRect(wx - 3, wy - 3, 6, 6);
    ctx.fillStyle = engine.winchActive ? '#fef08a' : '#94a3b8';
    for (let ry = -2; ry <= 2; ry += 2) {
      ctx.fillRect(wx - 3, wy + ry, 6, 1);
    }
    ctx.fillStyle = '#d97706';
    ctx.fillRect(wx - 8, wy - 3, 3, 6);
    // Stalowa lina ciągnąca pojedynczą pustą jednostkę pod zapychak
    if (engine.winchActive && engine.winchTargetCarId) {
      const car = engine.cars.find((c) => c.id === engine.winchTargetCarId);
      if (car) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 2]);
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(car.worldX, car.worldY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#18110e';
        ctx.fillRect(Math.round(car.worldX) - 2, Math.round(car.worldY) - 2, 5, 5);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(Math.round(car.worldX) - 1, Math.round(car.worldY) - 1, 3, 3);
      }
    }

    // 6. Kompaktowy pasek cyklu / stanu klatki 1-wozowej pod szybem
    if (engine.shaftPhase !== 'IDLE') {
      let label = '';
      let color = '#4ade80';
      let frac = 1;
      switch (engine.shaftPhase) {
        case 'WINCH_PULL':
          label = 'KOŁOWRÓT';
          color = '#facc15';
          break;
        case 'PUSHER_IN':
        case 'PUSHER_RETRACT':
          label = 'ZAPYCHA';
          color = '#fbbf24';
          frac = engine.shaftPusherInAnim;
          break;
        case 'GATES_CLOSING':
        case 'GATES_OPENING':
          label = 'WROTA';
          color = '#f87171';
          frac = engine.shaftCageClosedAnim;
          break;
        case 'HOIST_UP':
          label = 'GÓRA ↑';
          color = '#38bdf8';
          frac = Math.min(1, engine.shaftPhaseTimer / engine.shaftPhaseDuration);
          break;
        case 'SURFACE_WAIT':
          label = engine.shaftCageCargo ? 'ŁADUJE' : 'GÓRA';
          color = engine.shaftCageCargo ? '#38bdf8' : '#4ade80';
          frac = Math.min(1, engine.shaftPhaseTimer / engine.shaftPhaseDuration);
          break;
        case 'HOIST_DOWN':
          label = 'DÓŁ ↓';
          color = '#38bdf8';
          frac = Math.min(1, engine.shaftPhaseTimer / engine.shaftPhaseDuration);
          break;
        case 'PUSHER_OUT':
        case 'PUSHER_OUT_RETRACT':
          label = 'WYPYCHA';
          color = '#fb923c';
          frac = engine.shaftPusherOutAnim;
          break;
      }
      ctx.fillStyle = '#18110e';
      ctx.fillRect(794, 421, 40, 10);
      ctx.fillStyle = color;
      ctx.fillRect(795, 429, Math.round(38 * Math.max(0.08, Math.min(1, frac))), 1);
      ctx.font = 'bold 5.5px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fef3c7';
      ctx.fillText(label, 814, 425);
    }
  }

  private drawKpGates(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    for (const kpGate of [KP_GATES.kp1, KP_GATES.kp2]) {
      const open = engine.kpGateOpen[kpGate.id];
      const anim = engine.kpGateAnim[kpGate.id];
      const mid = (kpGate.x1 + kpGate.x2) / 2;
      const halfSpan = (kpGate.x2 - kpGate.x1) / 2;
      const slide = anim * (halfSpan - 3);
      const isHover = this.hoverHit.kind === 'gate' && this.hoverHit.id === kpGate.id;

      // Dwa przesuwne pancerne skrzydła bramy KP
      ctx.fillStyle = open ? '#065f46' : '#7f1d1d';
      ctx.fillRect(Math.round(kpGate.x1), kpGate.y - 3, Math.round(halfSpan - slide), 6);
      ctx.fillRect(Math.round(mid + slide), kpGate.y - 3, Math.round(halfSpan - slide), 6);

      // Pasy ostrzegawcze na krawędziach skrzydeł
      ctx.fillStyle = open ? '#10b981' : '#f59e0b';
      ctx.fillRect(Math.round(kpGate.x1 + halfSpan - slide - 3), kpGate.y - 3, 3, 6);
      ctx.fillRect(Math.round(mid + slide), kpGate.y - 3, 3, 6);

      // Cienka metalowa prowadnica nad drzwiami
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(kpGate.x1, kpGate.y - 1, kpGate.x2 - kpGate.x1, 1);

      // Lampka kontrolna na lewym słupku bramy
      ctx.fillStyle = open ? '#22c55e' : '#ef4444';
      ctx.fillRect(kpGate.x1 - 4, kpGate.y - 2, 2, 4);

      if (isHover) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1;
        ctx.strokeRect(kpGate.x1 - 3, kpGate.y - 6, kpGate.x2 - kpGate.x1 + 6, 12);
      }
    }
  }

  private drawCrossingBarriersAndSignal(
    ctx: CanvasRenderingContext2D,
    engine: MineGameEngine
  ): void {
    const { x1, x2, topY, bottomY, signalX, signalY } = CROSSING_BARRIERS;
    const span = x2 - x1;
    const isHover = this.hoverHit.kind === 'crossing';
    const swing = engine.crossingAnim * (Math.PI * 0.5);
    const segW = 6;

    // Górny szlaban (pod T2): zawias na lewym słupku — otwiera się w dół na lewą stronę przejazdu
    ctx.fillStyle = '#475569';
    ctx.fillRect(x1 - 3, topY - 2, 4, 4);
    ctx.fillRect(x2 - 1, topY - 2, 4, 4);
    ctx.save();
    ctx.translate(x1, topY);
    ctx.rotate(swing);
    for (let ox = 0; ox < span; ox += segW) {
      const w = Math.min(segW, span - ox);
      ctx.fillStyle = Math.floor(ox / segW) % 2 === 0 ? '#ef4444' : '#f8fafc';
      ctx.fillRect(ox, -1.5, w, 3);
    }
    ctx.restore();
    if (isHover) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1;
      ctx.strokeRect(x1 - 5, topY - 5, span + 10, 10);
    }

    // Dolny szlaban (nad F1): zawias na prawym słupku — otwiera się w górę na prawą stronę przejazdu
    ctx.fillStyle = '#475569';
    ctx.fillRect(x1 - 3, bottomY - 2, 4, 4);
    ctx.fillRect(x2 - 1, bottomY - 2, 4, 4);
    ctx.save();
    ctx.translate(x2, bottomY);
    ctx.rotate(swing);
    for (let ox = 0; ox < span; ox += segW) {
      const w = Math.min(segW, span - ox);
      ctx.fillStyle = Math.floor(ox / segW) % 2 === 0 ? '#ef4444' : '#f8fafc';
      ctx.fillRect(-ox - w, -1.5, w, 3);
    }
    ctx.restore();
    if (isHover) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1;
      ctx.strokeRect(x1 - 5, bottomY - 5, span + 10, 10);
    }

    // Obudowa sygnalizatora drogowego (zamknięte szlabany = zielone dla aut, otwarte = czerwone dla aut)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(signalX - 4, signalY - 8, 8, 16);
    ctx.strokeStyle = isHover ? '#fde047' : '#475569';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(signalX - 4, signalY - 8, 8, 16);

    ctx.fillStyle = engine.crossingOpen ? '#ef4444' : '#450a0a';
    ctx.fillRect(signalX - 2, signalY - 6, 4, 4);
    ctx.fillStyle = !engine.crossingOpen ? '#22c55e' : '#052e16';
    ctx.fillRect(signalX - 2, signalY + 2, 4, 4);
  }

  private drawCouplingHooks(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const drawLink = (ax: number, ay: number, bx: number, by: number) => {
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      if (dist < 4 || dist > 56) return;
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;

      ctx.save();
      // Ciemny obrys łańcucha/cięgna
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Stalowe ogniwa sprzęgu / haka
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);

      // Widoczny żeliwny hak/sworzeń na środku połączenia
      ctx.fillStyle = '#140e0c';
      ctx.fillRect(Math.round(mx - 3), Math.round(my - 3), 6, 6);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(Math.round(mx - 2), Math.round(my - 2), 4, 4);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(Math.round(mx - 1), Math.round(my - 1), 2, 1);
      ctx.restore();
    };

    const front = engine.cars
      .filter((c) => c.coupledToLoco && c.slotIndex < 0)
      .sort((a, b) => b.slotIndex - a.slotIndex); // -1, -2, -3...
    const rear = engine.cars
      .filter((c) => c.coupledToLoco && c.slotIndex > 0)
      .sort((a, b) => a.slotIndex - b.slotIndex); // 1, 2, 3...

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

    // Długi nielegalny ŁAŃCUCH do wekslowania między sąsiednimi torami!
    if (engine.chainCarId) {
      const target = engine.cars.find((c) => c.id === engine.chainCarId);
      if (target) {
        const strained = Math.abs(engine.loco.speed) > 1.5;
        ctx.save();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(target.worldX, target.worldY);
        ctx.stroke();

        ctx.strokeStyle = strained ? '#f97316' : '#cbd5e1';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(target.worldX, target.worldY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Czerwono-pomarańczowy hak na obu końcach łańcucha
        for (const [hx, hy] of [
          [lx, ly],
          [target.worldX, target.worldY],
        ]) {
          ctx.fillStyle = '#140e0c';
          ctx.fillRect(Math.round(hx - 3), Math.round(hy - 3), 6, 6);
          ctx.fillStyle = '#f97316';
          ctx.fillRect(Math.round(hx - 2), Math.round(hy - 2), 4, 4);
        }
        ctx.restore();
      }
    } else if (engine.chainMode) {
      // Zasięg łańcucha (88 px) widoczny wokół lokomotywy przy wybieraniu wagonu
      ctx.save();
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(lx, ly, 88, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  private drawCar(
    ctx: CanvasRenderingContext2D,
    car: MineGameEngine['cars'][number],
    engine: MineGameEngine
  ): void {
    const def = CARGO_CATALOG[car.cargo];
    const isHover = this.hoverHit.kind === 'car' && this.hoverHit.id === car.id;

    ctx.save();
    ctx.translate(Math.round(car.worldX), Math.round(car.worldY));
    ctx.rotate(car.angle);

    // Głębszy uziemiony cień kontaktowy pod wagonem
    ctx.fillStyle = 'rgba(8, 5, 4, 0.65)';
    ctx.fillRect(-9, -2, 21, 11);

    // Sprzęgi / zderzaki z ciemnym konturem
    ctx.fillStyle = '#18110e';
    ctx.fillRect(-12, -2, 24, 4);
    ctx.fillStyle = '#5c4e46';
    ctx.fillRect(-11, -1, 22, 2);

    // Nadwozie zależne od typu — z wyraźnym konturem Stardew Valley i rozjaśnieniem od góry
    if (def.visual === 'tanker') {
      ctx.fillStyle = '#18110e';
      ctx.fillRect(-10, -6, 20, 12);
      ctx.fillStyle = '#3b322e';
      ctx.fillRect(-9, -5, 18, 10);
      ctx.fillStyle = def.color;
      ctx.fillRect(-8, -4, 16, 8);
      ctx.fillStyle = def.accent;
      ctx.fillRect(-7, -3, 14, 2);
      // Obręcze stalowe i właz cysterny
      ctx.fillStyle = '#1f1917';
      ctx.fillRect(-5, -4, 1, 8);
      ctx.fillRect(4, -4, 1, 8);
      ctx.fillStyle = '#29211d';
      ctx.fillRect(-2, -2, 4, 4);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-1, -1, 2, 1);
    } else if (def.visual === 'container') {
      ctx.fillStyle = '#18110e';
      ctx.fillRect(-10, -6, 20, 12);
      ctx.fillStyle = def.color;
      ctx.fillRect(-9, -5, 18, 10);
      ctx.fillStyle = 'rgba(255,248,220,0.22)';
      ctx.fillRect(-9, -5, 18, 2);
      // Żebrowanie kontenera
      ctx.fillStyle = def.accent;
      ctx.fillRect(-6, -4, 2, 8);
      ctx.fillRect(-1, -4, 2, 8);
      ctx.fillRect(4, -4, 2, 8);
      if (def.hazmat) {
        ctx.fillStyle = '#18110e';
        ctx.fillRect(-3, -3, 6, 6);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(-2, -2, 4, 4);
      }
    } else if (def.visual === 'timber') {
      // Drzewiarka z kłonicami (kaszty, rolki, rury GW, długie stojaki GA wystające poza obrys!)
      ctx.fillStyle = '#18110e';
      ctx.fillRect(-10, -6, 20, 12);
      ctx.fillStyle = '#4e331e';
      ctx.fillRect(-9, -5, 18, 10);
      const longOverhang = car.cargo === 'STOJAKI' || car.cargo === 'RURY_GW';
      const lx = longOverhang ? -13 : -8;
      const lw = longOverhang ? 26 : 16;
      // Ładunek długi (stojaki / rury / kaszty / rolki)
      ctx.fillStyle = '#140e0c';
      ctx.fillRect(lx - 1, -4, lw + 2, 8);
      ctx.fillStyle = def.color;
      ctx.fillRect(lx, -3, lw, 6);
      ctx.fillStyle = def.accent;
      ctx.fillRect(lx, -3, lw, 1);
      ctx.fillRect(lx, 0, lw, 1);
      // Kłonice stalowe drzewiarki
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-7, -5, 2, 2);
      ctx.fillRect(5, -5, 2, 2);
      ctx.fillRect(-7, 3, 2, 2);
      ctx.fillRect(5, 3, 2, 2);
    } else if (def.visual === 'minecar') {
      // Górniczy wóz kopalniany z burtami (obudowy bez blach / 4 wozy Rząpia!)
      ctx.fillStyle = '#18110e';
      ctx.fillRect(-10, -6, 20, 12);
      ctx.fillStyle = '#334155';
      ctx.fillRect(-9, -5, 18, 10);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-9, -5, 18, 2);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-7, -3, 14, 6);
      if (car.cargo !== 'WOZ_RZAPIE_PUSTY') {
        ctx.fillStyle = def.color;
        ctx.fillRect(-6, -2, 12, 4);
        ctx.fillStyle = def.accent;
        ctx.fillRect(-4, -2, 8, 2);
      }
    } else if (def.visual === 'hopper') {
      ctx.fillStyle = '#18110e';
      ctx.fillRect(-10, -6, 20, 12);
      ctx.fillStyle = '#5c4e46';
      ctx.fillRect(-9, -5, 18, 10);
      ctx.fillStyle = '#7d6c62';
      ctx.fillRect(-9, -5, 18, 1);
      ctx.fillStyle = def.color;
      ctx.fillRect(-7, -3, 14, 6);
      ctx.fillStyle = def.accent;
      ctx.fillRect(-4, -2, 8, 4);
    } else {
      // Platforma drewniana / obudowy / klej
      ctx.fillStyle = '#18110e';
      ctx.fillRect(-10, -6, 20, 12);
      ctx.fillStyle = '#7a5233';
      ctx.fillRect(-9, -5, 18, 10);
      ctx.fillStyle = '#9c6e45';
      ctx.fillRect(-9, -5, 18, 2);
      ctx.fillStyle = '#4e331e';
      ctx.fillRect(-9, -1, 18, 1);
      ctx.fillRect(-9, 2, 18, 1);
      ctx.fillStyle = def.color;
      if (car.cargo === 'PUSTY') {
        ctx.strokeStyle = '#5a4332';
        ctx.strokeRect(-8, -4, 16, 8);
      } else if (car.cargo === 'OPONY_MASZYNY') {
        // Wielkie czarne opony górnicze ułożone na platformie
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-7, -4, 6, 8);
        ctx.fillRect(1, -4, 6, 8);
        ctx.fillStyle = '#334155';
        ctx.fillRect(-6, -3, 4, 6);
        ctx.fillRect(2, -3, 4, 6);
        ctx.fillStyle = '#140e0c';
        ctx.fillRect(-5, -2, 2, 4);
        ctx.fillRect(3, -2, 2, 4);
        // Pasy spinające
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-4, -5, 1, 10);
        ctx.fillRect(4, -5, 1, 10);
      } else if (car.cargo === 'CZESCI_MASZYNY') {
        // Pocięte stalowo-żółte elementy maszyny górniczej na platformie
        ctx.fillStyle = '#140e0c';
        ctx.fillRect(-8, -4, 9, 8);
        ctx.fillRect(1, -4, 7, 8);
        ctx.fillStyle = '#d97706';
        ctx.fillRect(-7, -3, 7, 6);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(2, -3, 5, 6);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(-6, -2, 4, 2);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(3, -2, 3, 2);
        // Ślady cięcia palnikiem
        ctx.fillStyle = '#f97316';
        ctx.fillRect(0, -3, 1, 6);
      } else if (car.cargo === 'KOSTKA_BETON' || car.cargo === 'ZAPRAWA' || car.cargo === 'KLEJ') {
        // 2–3 wyraźne palety na platformie
        for (const px of [-7, -2, 3]) {
          ctx.fillStyle = '#140e0c';
          ctx.fillRect(px, -4, 5, 8);
          ctx.fillStyle = def.color;
          ctx.fillRect(px + 1, -3, 3, 6);
          ctx.fillStyle = def.accent;
          ctx.fillRect(px + 1, -3, 3, 2);
        }
      } else {
        ctx.fillStyle = '#18110e';
        ctx.fillRect(-7, -5, 6, 10);
        ctx.fillRect(-2, -5, 6, 10);
        ctx.fillRect(3, -5, 5, 10);
        ctx.fillStyle = def.color;
        ctx.fillRect(-6, -4, 4, 8);
        ctx.fillRect(-1, -4, 4, 8);
        ctx.fillRect(4, -4, 3, 8);
        ctx.fillStyle = 'rgba(255,248,220,0.28)';
        ctx.fillRect(-6, -4, 4, 1);
        ctx.fillRect(-1, -4, 4, 1);
        ctx.fillRect(4, -4, 3, 1);
      }
    }

    // Obwódka podpiętego wagonu lub hovera
    if (isHover) {
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-11, -7, 22, 14);
    } else if (car.coupledToLoco) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1;
      ctx.strokeRect(-10, -6, 20, 12);
    }

    // Znak uszkodzonego ładunku po wysypaniu
    if (car.damagedLoad && Math.floor(engine.time * 4) % 2 === 0) {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-2, -7, 4, 2);
    }

    ctx.restore();

    // Mała plakietka oddziału (np. G1, T1, GA, GW, C8, R) nad wagonem
    if (car.department) {
      ctx.save();
      ctx.font = 'bold 7px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(9, 12, 17, 0.85)';
      ctx.fillRect(Math.round(car.worldX - 8), Math.round(car.worldY - 14), 16, 8);
      ctx.fillStyle = '#fef08a';
      ctx.fillText(car.department, Math.round(car.worldX), Math.round(car.worldY - 8));
      ctx.restore();
    }
  }

  private drawLocomotive(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const l = engine.loco;
    ctx.save();
    ctx.translate(Math.round(l.worldX), Math.round(l.worldY));
    ctx.rotate(l.angle + (l.derailed ? 0.28 : 0));
    ctx.scale(1.18, 1.18);

    // Miękki wielowarstwowy cień kontaktowy pod lokomotywą
    ctx.fillStyle = 'rgba(6, 4, 3, 0.38)';
    ctx.beginPath();
    ctx.ellipse(0.5, 2.2, 17, 8.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 5, 4, 0.6)';
    ctx.beginPath();
    ctx.roundRect(-14.5, -5.5, 29, 12.5, 2.5);
    ctx.fill();

    // Tarcze zderzaków i ucho sprzęgu na obu końcach
    ctx.fillStyle = '#1c1917';
    for (const endX of [-15.8, 14.2]) {
      ctx.fillRect(endX, -4.4, 1.6, 2.4);
      ctx.fillRect(endX, 2.0, 1.6, 2.4);
    }
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-16.1, -0.9, 1.8, 1.8);
    ctx.fillRect(14.3, -0.9, 1.8, 1.8);

    // Zewnętrzny kontur i rama podwozia
    ctx.fillStyle = '#140f0c';
    ctx.beginPath();
    ctx.roundRect(-14.8, -6.5, 29.6, 13, 2);
    ctx.fill();
    ctx.fillStyle = '#2c2521';
    ctx.beginPath();
    ctx.roundRect(-13.8, -5.7, 27.6, 11.4, 1.5);
    ctx.fill();

    // Zderzaki żeliwne z żółto-czarnymi ukośnymi pasami ostrzegawczymi
    for (const bx of [-13.6, 11.6]) {
      ctx.fillStyle = '#eab308';
      ctx.fillRect(bx, -5.2, 2, 10.4);
      ctx.fillStyle = '#18110e';
      for (let sy = -5; sy < 5.2; sy += 2.6) {
        ctx.beginPath();
        ctx.moveTo(bx, sy);
        ctx.lineTo(bx + 2, sy + 1.1);
        ctx.lineTo(bx + 2, sy + 2.3);
        ctx.lineTo(bx, sy + 1.2);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Gradientowa żółto-bursztynowa karoseria LDS
    const bodyGrad = ctx.createLinearGradient(0, -5.2, 0, 5.2);
    bodyGrad.addColorStop(0, '#fef08a');
    bodyGrad.addColorStop(0.22, '#facc15');
    bodyGrad.addColorStop(0.68, '#eab308');
    bodyGrad.addColorStop(1, '#9a4a06');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(-11.4, -5.1, 22.8, 10.2, 1.2);
    ctx.fill();

    // Ciemna obwódka pokrywy silnika
    ctx.strokeStyle = 'rgba(24, 17, 14, 0.55)';
    ctx.lineWidth = 0.6;
    ctx.strokeRect(-11, -4.7, 22, 9.4);

    // Metaliczne poręcze boczne (handrails)
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(-4.2, -5.1);
    ctx.lineTo(4.2, -5.1);
    ctx.moveTo(-4.2, 5.1);
    ctx.lineTo(4.2, 5.1);
    ctx.stroke();

    const inFront = engine.operator.inLoco && engine.operator.cabSide === 'front';
    const inRear = engine.operator.inLoco && engine.operator.cabSide === 'rear';

    const drawCab = (cabX: number, winX: number, active: boolean, sideSign: 1 | -1) => {
      // Fazowany dach kabiny
      const cabGrad = ctx.createLinearGradient(cabX, -4.5, cabX, 4.5);
      cabGrad.addColorStop(0, '#fde047');
      cabGrad.addColorStop(0.55, '#eab308');
      cabGrad.addColorStop(1, '#b45309');
      ctx.fillStyle = cabGrad;
      ctx.beginPath();
      ctx.roundRect(cabX, -4.3, 6.2, 8.6, 0.9);
      ctx.fill();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 0.5;
      ctx.stroke();

      // Szyba kabiny z subtelnym niebieskawym refleksem lub ciepłym światłem wnętrza
      const winGrad = ctx.createLinearGradient(winX, -3.2, winX + 4, 3.2);
      if (active) {
        winGrad.addColorStop(0, '#fef3c7');
        winGrad.addColorStop(1, '#d97706');
      } else {
        winGrad.addColorStop(0, '#475569');
        winGrad.addColorStop(0.45, '#1e293b');
        winGrad.addColorStop(1, '#0f172a');
      }
      ctx.fillStyle = winGrad;
      ctx.beginPath();
      ctx.roundRect(winX, -3.1, 4.1, 6.2, 0.6);
      ctx.fill();

      // Odbicie na szybie
      if (!active) {
        ctx.fillStyle = 'rgba(186, 230, 253, 0.25)';
        ctx.beginPath();
        ctx.moveTo(winX + 0.4, -2.8);
        ctx.lineTo(winX + 2.1, -2.8);
        ctx.lineTo(winX + 0.8, 2.5);
        ctx.lineTo(winX + 0.3, 2.5);
        ctx.closePath();
        ctx.fill();
      }

      // Widoczny operator w niebieskim kasku w aktywnej kabinie
      if (active) {
        const opCx = winX + 2.05;
        // Ramiona kombinezonu
        ctx.fillStyle = '#0369a1';
        ctx.beginPath();
        ctx.ellipse(opCx, 0, 1.35, 2.15, 0, 0, Math.PI * 2);
        ctx.fill();
        // Niebieski kask operatora
        ctx.fillStyle = '#1d4ed8';
        ctx.beginPath();
        ctx.arc(opCx + sideSign * 0.2, 0, 1.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2563eb';
        ctx.beginPath();
        ctx.arc(opCx + sideSign * 0.25, -0.15, 1.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#93c5fd';
        ctx.beginPath();
        ctx.arc(opCx + sideSign * 0.05, -0.45, 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    // Tylna i przednia kabina
    drawCab(-10.5, -9.4, inRear, -1);
    drawCab(4.3, 5.3, inFront, 1);

    // Zagłębiona kratka wentylacyjna silnika w środku z żeberkami i nitami
    ctx.fillStyle = '#2a221f';
    ctx.beginPath();
    ctx.roundRect(-3.6, -3.5, 7.2, 7.0, 0.6);
    ctx.fill();
    ctx.fillStyle = '#473c37';
    ctx.fillRect(-3.1, -3.0, 6.2, 6.0);
    ctx.fillStyle = '#140f0c';
    for (let gy = -2.2; gy <= 2.1; gy += 1.4) {
      ctx.fillRect(-2.5, gy, 5.0, 0.65);
    }
    ctx.fillStyle = '#cbd5e1';
    for (const [rx, ry] of [
      [-3.1, -3.0],
      [2.6, -3.0],
      [-3.1, 2.5],
      [2.6, 2.5],
    ]) {
      ctx.fillRect(rx, ry, 0.55, 0.55);
    }

    // Rura wydechowa z kominkiem po prawej stronie silnika
    ctx.fillStyle = '#140f0c';
    ctx.beginPath();
    ctx.arc(1.9, -3.7, 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(1.9, -3.7, 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(1.9, -3.7, 0.45, 0, Math.PI * 2);
    ctx.fill();

    // Obwódka hover przy wsiadaniu / zmianie kabiny
    if (this.hoverHit.kind === 'loco_front' || this.hoverHit.kind === 'loco_rear') {
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1.1;
      if (this.hoverHit.kind === 'loco_front') {
        ctx.strokeRect(2.2, -5.8, 10.5, 11.6);
      } else {
        ctx.strokeRect(-12.7, -5.8, 10.5, 11.6);
      }
    }

    // Reflektory przód (ciepłe kremowe) i tył (rubinowe) z delikatną aureolą
    const headOn = l.headlightOn && engine.operator.inLoco;
    const frontWhite = headOn && engine.operator.cabSide === 'front';
    const rearWhite = headOn && engine.operator.cabSide === 'rear';
    const drawLamp = (lx: number, ly: number, isWhite: boolean) => {
      ctx.fillStyle = isWhite ? 'rgba(254, 249, 195, 0.35)' : 'rgba(239, 68, 68, 0.28)';
      ctx.beginPath();
      ctx.arc(lx, ly, 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isWhite ? '#fef9c3' : '#ef4444';
      ctx.beginPath();
      ctx.arc(lx, ly, 0.95, 0, Math.PI * 2);
      ctx.fill();
    };
    drawLamp(11.8, -3.3, frontWhite);
    drawLamp(11.8, 3.3, frontWhite);
    drawLamp(-11.8, -3.3, rearWhite);
    drawLamp(-11.8, 3.3, rearWhite);

    ctx.restore();

    if (l.derailed) {
      ctx.save();
      ctx.font = 'bold 7px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(Math.round(l.worldX - 24), Math.round(l.worldY - 25), 48, 10);
      ctx.fillStyle = '#fecaca';
      ctx.fillText('WYKOLEJONA', Math.round(l.worldX), Math.round(l.worldY - 17));
      ctx.restore();
    }
  }

  private drawMinerSprite(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
    walkPhase: number,
    moving: boolean,
    working: boolean,
    time: number,
    palette: {
      suitDark: string;
      suitMain: string;
      suitLight: string;
      stripe: string;
      pants: string;
      helmetDark: string;
      helmetMain: string;
      helmetHighlight: string;
      lampGlow: string;
      lampCore: string;
    }
  ): void {
    if (this.style !== 'CLASSIC') {
      // === REALISTYCZNA SYLWETKA TOP-DOWN (SUROWA KOPALNIA / DYSPOZYTOR — BEZ BAJKOWEJ DUŻEJ GŁOWY!) ===
      const stride = moving ? Math.sin(walkPhase) * 2.4 : 0;
      const armWork = working ? Math.sin(time * 14) * 2.2 : moving ? Math.sin(walkPhase) * 1.5 : 0;

      ctx.save();
      ctx.translate(x, y);

      // Miękki kontaktowy cień rzucany na spąg
      ctx.fillStyle = 'rgba(4, 7, 11, 0.58)';
      ctx.beginPath();
      ctx.ellipse(0.8, 1.4, 5.8, 4.4, angle, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(angle);

      // Kierunkowy snop światła z lampy hełmowej (realistyczny stożek)
      const beam = ctx.createLinearGradient(2, 0, 19, 0);
      beam.addColorStop(0, palette.lampGlow);
      beam.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(2.5, -1.5);
      ctx.lineTo(19, -7.5);
      ctx.lineTo(19, 7.5);
      ctx.lineTo(2.5, 1.5);
      ctx.closePath();
      ctx.fill();

      // Buty / stopy wysuwające się podczas kroku
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(stride, -2.1, 2.2, 1.25, 0, 0, Math.PI * 2);
      ctx.ellipse(-stride, 2.1, 2.2, 1.25, 0, 0, Math.PI * 2);
      ctx.fill();

      // Ręce + rękawice ochronne
      ctx.fillStyle = palette.suitDark;
      ctx.beginPath();
      ctx.ellipse(1.2 + armWork, -4.7, 2.4, 1.45, 0.2, 0, Math.PI * 2);
      ctx.ellipse(1.2 - armWork, 4.7, 2.4, 1.45, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(3.0 + armWork, -4.3, 1.15, 0, Math.PI * 2);
      ctx.arc(3.0 - armWork, 4.3, 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Narzędzie w prawej dłoni przy pracy
      if (working) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(3.2 - armWork, 4.3);
        ctx.lineTo(7.4 - armWork * 0.5, 2.4);
        ctx.stroke();
      }

      // Szerokie, anatomiczne barki i kamizelka robocza widziane z góry
      const shGrad = ctx.createLinearGradient(-3, -5, 3, 5);
      shGrad.addColorStop(0, palette.suitLight);
      shGrad.addColorStop(0.5, palette.suitMain);
      shGrad.addColorStop(1, palette.suitDark);
      ctx.fillStyle = '#090d12';
      ctx.beginPath();
      ctx.ellipse(-0.3, 0, 4.0, 5.7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shGrad;
      ctx.beginPath();
      ctx.ellipse(-0.3, 0, 3.4, 5.0, 0, 0, Math.PI * 2);
      ctx.fill();

      // Pasy odblaskowe na ramionach i plecach
      ctx.fillStyle = palette.stripe;
      ctx.fillRect(-1.8, -4.4, 1.1, 8.8);

      // Pochłaniacz (aparat ucieczkowy) i bateria lampy na pasie z tyłu
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-4.1, -2.5, 1.5, 2.3);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(-4.0, 0.5, 1.3, 1.8);

      // Proporcjonalny, realistyczny hełm górniczy widziany z góry (z daszkiem z przodu)
      ctx.fillStyle = '#090d12';
      ctx.beginPath();
      ctx.ellipse(0.6, 0, 3.4, 3.1, 0, 0, Math.PI * 2);
      ctx.fill();
      // Daszek z przodu
      ctx.fillStyle = palette.helmetDark;
      ctx.beginPath();
      ctx.ellipse(2.6, 0, 1.8, 2.3, 0, 0, Math.PI * 2);
      ctx.fill();
      // Kopuła hełmu z 3D połyskiem
      const hGrad = ctx.createRadialGradient(-0.3, -0.9, 0.3, 0.5, 0, 3.3);
      hGrad.addColorStop(0, palette.helmetHighlight);
      hGrad.addColorStop(0.5, palette.helmetMain);
      hGrad.addColorStop(1, palette.helmetDark);
      ctx.fillStyle = hGrad;
      ctx.beginPath();
      ctx.ellipse(0.5, 0, 2.9, 2.65, 0, 0, Math.PI * 2);
      ctx.fill();
      // Żeberko wzmacniające wzdłuż środka hełmu
      ctx.fillStyle = palette.helmetHighlight;
      ctx.globalAlpha = 0.65;
      ctx.fillRect(-1.5, -0.45, 3.6, 0.9);
      ctx.globalAlpha = 1;
      // Lampa czołowa na przodzie hełmu
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(2.7, -1.0, 1.3, 2.0);
      ctx.fillStyle = palette.lampCore;
      ctx.beginPath();
      ctx.arc(3.5, 0, 0.75, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      return;
    }

    // Realistyczna sylwetka ¾ top-down (tryb CLASSIC)
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const facing: 'down' | 'up' | 'left' | 'right' =
      Math.abs(cos) >= Math.abs(sin)
        ? cos >= 0
          ? 'right'
          : 'left'
        : sin >= 0
        ? 'down'
        : 'up';

    const step = moving ? Math.sin(walkPhase) : 0;
    const legL = moving ? step * 2.2 : 0;
    const legR = moving ? -step * 2.2 : 0;
    const bob = moving ? -Math.abs(Math.sin(walkPhase) * 1.15) : Math.sin(time * 2.2) * 0.35;
    const armSwing = working ? Math.sin(time * 13) * 2.4 : moving ? step * 2.0 : 0;
    const isSide = facing === 'left' || facing === 'right';
    const sideDir = facing === 'right' ? 1 : facing === 'left' ? -1 : 0;

    ctx.save();
    ctx.translate(x, y);

    // 1. Miękki eliptyczny cień kontaktowy pod butami
    const shGrad = ctx.createRadialGradient(0, 6.6, 0.5, 0, 6.6, 7.2);
    shGrad.addColorStop(0, 'rgba(8, 5, 4, 0.62)');
    shGrad.addColorStop(0.65, 'rgba(8, 5, 4, 0.28)');
    shGrad.addColorStop(1, 'rgba(8, 5, 4, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(0, 6.6, 7.2, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Miękka kierunkowa poświata lampy czołowej
    const glowDx = facing === 'right' ? 11 : facing === 'left' ? -11 : 0;
    const glowDy = facing === 'down' ? 8 : facing === 'up' ? -11 : -2;
    const lGrad = ctx.createRadialGradient(glowDx * 0.35, glowDy * 0.35 - 5, 1, glowDx, glowDy - 4, 15);
    lGrad.addColorStop(0, palette.lampGlow);
    lGrad.addColorStop(1, 'rgba(255, 240, 180, 0)');
    ctx.fillStyle = lGrad;
    ctx.beginPath();
    ctx.arc(glowDx, glowDy - 4, 15, 0, Math.PI * 2);
    ctx.fill();

    // Podniesienie sylwetki (krok / oddech)
    ctx.translate(0, bob);

    // 3. === NOGI I CIĘŻKIE BUTY GÓRNICZE ===
    const drawLeg = (lx: number, lyOff: number, bootDir: number) => {
      // Spodnie robocze (lekko zwężane)
      ctx.fillStyle = '#120d0b';
      ctx.beginPath();
      ctx.roundRect(lx - 1.9, 0.8 + lyOff * 0.35, 3.8, 5.2, 1.4);
      ctx.fill();

      ctx.fillStyle = palette.pants;
      ctx.beginPath();
      ctx.roundRect(lx - 1.4, 1.0 + lyOff * 0.35, 2.8, 3.6, 1.1);
      ctx.fill();
      // Cień wewnętrznej nogawki
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(lx + (lx < 0 ? 0.4 : -1.2), 1.4 + lyOff * 0.35, 0.8, 2.8);

      // But / gumowiec górniczy z zaokrąglonym noskiem
      const by = 5.1 + lyOff * 0.55;
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.ellipse(lx + bootDir * 0.45, by, 2.1, 1.35, 0, 0, Math.PI * 2);
      ctx.fill();
      // Metaliczny nosek / refleks na bucie
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.ellipse(lx + bootDir * 0.7, by - 0.35, 0.95, 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    const legSpread = isSide ? 1.4 : 2.1;
    drawLeg(-legSpread, legL, isSide ? sideDir : -0.2);
    drawLeg(legSpread, legR, isSide ? sideDir : 0.2);

    // 4. === RAMIONA, RĘKAWY I RĘKAWICE (WARSTWA TYLNA) ===
    const shoulderW = isSide ? 3.8 : 5.4;
    const drawArm = (side: -1 | 1, swing: number) => {
      const ax = side * (shoulderW - 0.6);
      const ay = -5.6;
      const handX = ax + (isSide ? sideDir * 0.8 : side * 0.35);
      const handY = -0.3 + swing * 0.65;
      ctx.lineCap = 'round';
      // Kontur rękawa
      ctx.strokeStyle = '#120d0b';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(ax + side * 0.8, -3.0 + swing * 0.25, handX, handY);
      ctx.stroke();
      // Kolor rękawa kurtki
      ctx.strokeStyle = side === -1 ? palette.suitDark : palette.suitMain;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(ax + side * 0.8, -3.0 + swing * 0.25, handX, handY);
      ctx.stroke();
      // Rękawica ochronna
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(handX, handY + 0.35, 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(handX - 0.3, handY + 0.1, 0.55, 0, Math.PI * 2);
      ctx.fill();
    };
    if (!isSide) {
      drawArm(-1, armSwing);
      drawArm(1, -armSwing);
    } else if (sideDir > 0) {
      drawArm(-1, armSwing);
    } else {
      drawArm(1, -armSwing);
    }

    // 5. === TUŁÓW (ZWĘŻANA KURTKA ROBOCZA Z GRADIENTEM) ===
    const torsoW = isSide ? 6.6 : 9.4;
    const torsoGrad = ctx.createLinearGradient(-torsoW * 0.5, -6.8, torsoW * 0.5, 2.2);
    torsoGrad.addColorStop(0, palette.suitLight);
    torsoGrad.addColorStop(0.45, palette.suitMain);
    torsoGrad.addColorStop(1, palette.suitDark);

    // Ciemny kontur korpusu i barków
    ctx.fillStyle = '#120d0b';
    ctx.beginPath();
    ctx.moveTo(-torsoW * 0.5 - 0.7, -4.6);
    ctx.quadraticCurveTo(0, -7.8, torsoW * 0.5 + 0.7, -4.6);
    ctx.lineTo(torsoW * 0.42 + 0.6, 2.3);
    ctx.quadraticCurveTo(0, 3.0, -torsoW * 0.42 - 0.6, 2.3);
    ctx.closePath();
    ctx.fill();

    // Główny kształt kurtki
    ctx.fillStyle = torsoGrad;
    ctx.beginPath();
    ctx.moveTo(-torsoW * 0.5, -4.5);
    ctx.quadraticCurveTo(0, -6.9, torsoW * 0.5, -4.5);
    ctx.lineTo(torsoW * 0.4, 1.8);
    ctx.quadraticCurveTo(0, 2.3, -torsoW * 0.4, 1.8);
    ctx.closePath();
    ctx.fill();

    // Pasy odblaskowe H-shaped (z miękkim blaskiem)
    ctx.fillStyle = palette.stripe;
    ctx.globalAlpha = 0.92;
    ctx.fillRect(-torsoW * 0.42, -1.6, torsoW * 0.84, 1.0);
    if (!isSide) {
      ctx.fillRect(-2.6, -5.2, 0.95, 4.4);
      ctx.fillRect(1.65, -5.2, 0.95, 4.4);
    } else {
      ctx.fillRect(sideDir * 0.6 - 0.5, -5.2, 1.0, 4.4);
    }
    ctx.globalAlpha = 1;

    // Kołnierz kurtki
    ctx.fillStyle = palette.suitDark;
    ctx.beginPath();
    ctx.ellipse(0, -5.9, isSide ? 2.1 : 2.8, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pas górniczy, pochłaniacz (aparat ucieczkowy) i bateria lampy
    ctx.fillStyle = '#181412';
    ctx.fillRect(-torsoW * 0.43, 0.65, torsoW * 0.86, 1.3);
    if (facing === 'up') {
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.roundRect(-3.4, -0.6, 3.0, 2.7, 0.6);
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.roundRect(0.6, -0.3, 2.2, 2.2, 0.5);
      ctx.fill();
    } else if (facing === 'right') {
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.roundRect(-4.1, -0.3, 2.4, 2.5, 0.5);
      ctx.fill();
    } else if (facing === 'left') {
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.roundRect(1.7, -0.3, 2.4, 2.5, 0.5);
      ctx.fill();
    } else {
      // Klamra pasa z przodu
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-1.1, 0.75, 2.2, 1.0);
    }

    // Przednie ramię w widoku bocznym (na wierzchu tułowia)
    if (isSide) {
      drawArm(sideDir > 0 ? 1 : -1, sideDir > 0 ? -armSwing : armSwing);
    }

    // Narzędzie w dłoni podczas naprawy / pracy (klucz / łom stalowy)
    if (working) {
      ctx.save();
      const tx = facing === 'left' ? -4.5 : 4.5;
      ctx.translate(tx, -1.6 - armSwing * 0.6);
      ctx.rotate(Math.sin(time * 13) * 0.45 + (facing === 'left' ? -0.4 : 0.4));
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(facing === 'left' ? -4.5 : 4.5, -2.5);
      ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(facing === 'left' ? -4.8 : 4.8, -2.7, 1.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 6. === GŁOWA, TWARZ I SZYJA ===
    const headCy = -9.6;
    // Cień szyi
    ctx.fillStyle = '#8b5e3c';
    ctx.beginPath();
    ctx.ellipse(0, -6.5, 2.0, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Kontur głowy
    ctx.fillStyle = '#120d0b';
    ctx.beginPath();
    ctx.ellipse(0, headCy, isSide ? 4.0 : 4.2, 4.3, 0, 0, Math.PI * 2);
    ctx.fill();

    if (facing !== 'up') {
      // Twarz z ciepłym gradientem skóry
      const skinGrad = ctx.createRadialGradient(-0.6, headCy - 0.5, 0.5, 0, headCy + 0.5, 3.8);
      skinGrad.addColorStop(0, '#f6d2b0');
      skinGrad.addColorStop(0.68, '#e3ad82');
      skinGrad.addColorStop(1, '#bd8259');
      ctx.fillStyle = skinGrad;
      ctx.beginPath();
      ctx.ellipse(isSide ? sideDir * 0.45 : 0, headCy + 0.6, isSide ? 3.0 : 3.2, 3.1, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cień pod daszkiem kasku
      ctx.fillStyle = 'rgba(42, 24, 16, 0.34)';
      ctx.beginPath();
      ctx.ellipse(0, headCy - 0.65, 3.1, 1.1, 0, 0, Math.PI * 2);
      ctx.fill();

      // Ucho w widoku z boku
      if (isSide) {
        ctx.fillStyle = '#d49a70';
        ctx.beginPath();
        ctx.arc(-sideDir * 2.2, headCy + 0.6, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      // Brwi i oczy
      ctx.fillStyle = '#1f1612';
      if (facing === 'down') {
        ctx.fillRect(-1.9, headCy + 0.1, 1.2, 0.5);
        ctx.fillRect(0.7, headCy + 0.1, 1.2, 0.5);
        ctx.beginPath();
        ctx.arc(-1.3, headCy + 0.95, 0.55, 0, Math.PI * 2);
        ctx.arc(1.3, headCy + 0.95, 0.55, 0, Math.PI * 2);
        ctx.fill();
        // Delikatny nos / broda
        ctx.fillStyle = 'rgba(180, 118, 82, 0.55)';
        ctx.beginPath();
        ctx.ellipse(0, headCy + 1.8, 0.5, 0.35, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(sideDir * 1.1 - 0.5, headCy + 0.1, 1.0, 0.45);
        ctx.beginPath();
        ctx.arc(sideDir * 1.5, headCy + 0.9, 0.52, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Tył głowy — włosy i kark
      ctx.fillStyle = '#3d2a20';
      ctx.beginPath();
      ctx.ellipse(0, headCy + 0.8, 3.1, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. === ZAOKRĄGLONY HEŁM GÓRNICZY 3D Z ŻEBERKIEM I LAMPĄ CZOŁOWĄ ===
    const helmY = headCy - 1.9;
    // Kontur kopuły hełmu
    ctx.fillStyle = '#120d0b';
    ctx.beginPath();
    ctx.ellipse(0, helmY, isSide ? 4.8 : 4.9, 3.7, 0, Math.PI, 0, false);
    ctx.quadraticCurveTo(isSide ? 4.9 : 5.0, helmY + 2.0, 0, helmY + 2.1);
    ctx.quadraticCurveTo(isSide ? -4.9 : -5.0, helmY + 2.0, isSide ? -4.8 : -4.9, helmY);
    ctx.closePath();
    ctx.fill();

    // Gradient kopuły hełmu
    const helmGrad = ctx.createRadialGradient(-1.4, helmY - 1.6, 0.6, 0, helmY + 0.2, 5.2);
    helmGrad.addColorStop(0, palette.helmetHighlight);
    helmGrad.addColorStop(0.45, palette.helmetMain);
    helmGrad.addColorStop(1, palette.helmetDark);
    ctx.fillStyle = helmGrad;
    ctx.beginPath();
    ctx.ellipse(0, helmY, isSide ? 4.1 : 4.2, 3.05, 0, Math.PI, 0, false);
    ctx.quadraticCurveTo(isSide ? 4.2 : 4.3, helmY + 1.4, 0, helmY + 1.45);
    ctx.quadraticCurveTo(isSide ? -4.2 : -4.3, helmY + 1.4, isSide ? -4.1 : -4.2, helmY);
    ctx.closePath();
    ctx.fill();

    // Przetłoczenie / żeberko wzmacniające na środku hełmu
    ctx.fillStyle = palette.helmetHighlight;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.ellipse(0, helmY - 1.15, isSide ? 1.8 : 0.85, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Daszek hełmu + lampa czołowa
    if (facing === 'down') {
      ctx.fillStyle = palette.helmetDark;
      ctx.beginPath();
      ctx.ellipse(0, helmY + 1.45, 4.3, 0.95, 0, 0, Math.PI);
      ctx.fill();
      // Uchwyt i soczewka lampy czołowej
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(-1.5, helmY - 0.6, 3.0, 2.2, 0.5);
      ctx.fill();
      ctx.fillStyle = palette.lampCore;
      ctx.beginPath();
      ctx.arc(0, helmY + 0.5, 0.95, 0, Math.PI * 2);
      ctx.fill();
    } else if (isSide) {
      ctx.fillStyle = palette.helmetDark;
      ctx.beginPath();
      ctx.ellipse(sideDir * 3.9, helmY + 1.1, 2.1, 0.72, sideDir * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(sideDir > 0 ? 2.8 : -4.9, helmY - 0.8, 2.1, 2.2, 0.45);
      ctx.fill();
      ctx.fillStyle = palette.lampCore;
      ctx.beginPath();
      ctx.arc(sideDir * 4.2, helmY + 0.3, 0.9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Odblask na tyle hełmu
      ctx.fillStyle = palette.stripe;
      ctx.fillRect(-3.0, helmY + 0.1, 6.0, 0.9);
    }

    ctx.restore();
  }

  private drawOperator(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const op = engine.operator;
    const moving = op.path.length > 0;
    const hover = this.hoverHit.kind === 'operator';

    this.drawMinerSprite(ctx, op.x, op.y, op.angle, op.walkPhase, moving, false, engine.time, {
      suitDark: '#0369a1',
      suitMain: '#0284c7',
      suitLight: '#38bdf8',
      stripe: '#e0f2fe',
      pants: '#1e3a5f',
      helmetDark: '#1d4ed8',
      helmetMain: '#2563eb',
      helmetHighlight: '#93c5fd',
      lampGlow: 'rgba(224, 242, 254, 0.36)',
      lampCore: '#e0f2fe',
    });

    if (hover) {
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(op.x - 8), Math.round(op.y - 16), 16, 24);
    }
  }

  private drawKonwojent(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const k = engine.konwojent;
    const moving = k.task.type !== 'IDLE' && k.path.length > 0;
    const working =
      k.task.type === 'REPAIR_TRACK' ||
      k.task.type === 'PICKUP_SPILL' ||
      (k.task.type !== 'IDLE' && k.path.length === 0);

    this.drawMinerSprite(ctx, k.x, k.y, k.angle, k.walkPhase, moving, working, engine.time, {
      suitDark: '#c2410c',
      suitMain: '#ea580c',
      suitLight: '#fb923c',
      stripe: '#fde047',
      pants: '#292524',
      helmetDark: '#5c2d16',
      helmetMain: '#8b4513',
      helmetHighlight: '#c68642',
      lampGlow: 'rgba(254, 240, 138, 0.38)',
      lampCore: '#fef08a',
    });

    // Pasek postępu podczas naprawy / zbierania
    if (k.task.type === 'REPAIR_TRACK' || k.task.type === 'PICKUP_SPILL') {
      const p = k.task.progress;
      ctx.fillStyle = '#1a1312';
      ctx.fillRect(Math.round(k.x - 10), Math.round(k.y - 21), 20, 4);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(Math.round(k.x - 9), Math.round(k.y - 20), Math.round(18 * p), 2);
    }
  }

  private drawWywrotMachine(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const m = engine.wywrotMachine;
    const cx = 722;
    const cy = 835;
    const cutting = m.stage === 'CUTTING';
    const hasTires = m.tiresRemaining > 0;
    const blink = Math.floor(engine.time * 4) % 2 === 0;

    ctx.save();
    ctx.translate(cx, cy);

    // Miękki cień maszyny nad kanałem
    ctx.fillStyle = 'rgba(10, 6, 5, 0.55)';
    ctx.fillRect(-23, -12, 46, 26);

    // 4 wielkie opony górnicze (widoczne dopóki pomocnicy ich nie ściągną!)
    if (hasTires) {
      const wheelCoords = [
        [-17, -14],
        [9, -14],
        [-17, 9],
        [9, 9],
      ];
      for (const [wx, wy] of wheelCoords) {
        ctx.fillStyle = '#0c0a09';
        ctx.fillRect(wx, wy, 9, 5);
        ctx.fillStyle = '#292524';
        ctx.fillRect(wx + 1, wy + 1, 7, 3);
        ctx.fillStyle = '#57534e';
        ctx.fillRect(wx + 2, wy + 1, 1, 3);
        ctx.fillRect(wx + 6, wy + 1, 1, 3);
      }
    } else {
      // Maszyna stoi na klockach/podporach, a ściągnięte opony leżą przy krawędzi załadunkowej
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-15, -12, 5, 3);
      ctx.fillRect(10, -12, 5, 3);
      ctx.fillRect(-15, 9, 5, 3);
      ctx.fillRect(10, 9, 5, 3);
    }

    // Kadłub maszyny w zależności od typu
    const mainColor =
      m.machineKind === 'loader'
        ? '#eab308'
        : m.machineKind === 'haul_truck'
        ? '#d97706'
        : m.machineKind === 'drill_rig'
        ? '#f59e0b'
        : '#ca8a04';
    const darkColor =
      m.machineKind === 'loader'
        ? '#a16207'
        : m.machineKind === 'haul_truck'
        ? '#92400e'
        : '#78350f';

    // Kontur kadłuba
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(-20, -10, 40, 20);
    ctx.fillStyle = darkColor;
    ctx.fillRect(-19, -9, 38, 18);
    ctx.fillStyle = mainColor;
    ctx.fillRect(-17, -7, 34, 14);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-17, -7, 34, 2);

    // Detale konkretnej maszyny
    if (m.machineKind === 'loader') {
      // Łyżka ładowarki ŁK-1 z przodu (po lewej)
      ctx.fillStyle = '#140e0c';
      ctx.fillRect(-27, -9, 8, 18);
      ctx.fillStyle = '#475569';
      ctx.fillRect(-26, -8, 6, 16);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-26, -8, 2, 16);
      // Przegub i kratka silnika
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-2, -7, 3, 14);
      ctx.fillRect(8, -5, 7, 10);
    } else if (m.machineKind === 'haul_truck') {
      // Masywna skrzynia wywrotki CB
      ctx.fillStyle = '#334155';
      ctx.fillRect(-16, -6, 20, 12);
      ctx.fillStyle = '#475569';
      ctx.fillRect(-14, -4, 16, 8);
      // Kabina z przodu
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(8, -6, 7, 12);
    } else if (m.machineKind === 'drill_rig') {
      // Podwójne wysięgniki wiertnicy
      ctx.fillStyle = '#334155';
      ctx.fillRect(-28, -5, 11, 3);
      ctx.fillRect(-28, 2, 11, 3);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-30, -4, 4, 1);
      ctx.fillRect(-30, 3, 4, 1);
    } else {
      // Wóz transportowy z ramą
      ctx.fillStyle = '#475569';
      ctx.fillRect(-15, -5, 22, 10);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(9, -5, 6, 10);
    }

    // Linie cięcia palnikiem i żar na korpusie podczas rozbiórki
    if (cutting) {
      const cutX = -10 + Math.round((m.progress / 100) * 20);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(cutX, -8, 2, 16);
      ctx.fillStyle = blink ? '#f97316' : '#fef08a';
      ctx.fillRect(cutX, -6 + Math.round(Math.sin(engine.time * 16) * 4), 2, 4);
    }

    // Kogut ostrzegawczy
    ctx.fillStyle = blink ? '#fef08a' : '#b45309';
    ctx.fillRect(10, -2, 3, 3);

    // Pasek postępu nad maszyną
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(-18, -20, 36, 4);
    ctx.fillStyle = m.stage === 'WAIT_FLATBED' ? '#ef4444' : '#38bdf8';
    ctx.fillRect(-17, -19, Math.round(34 * (m.progress / 100)), 2);

    ctx.restore();
  }

  private drawWydawkaCrew(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const m = engine.wywrotMachine;
    const active = m.active;
    const cutting = active && m.stage === 'CUTTING';
    const waiting = active && m.stage === 'WAIT_FLATBED';
    const t = engine.time;

    // 1. SPAWACZ (górna krawędź kanału — w ciemnym stroju spawalniczym z maską/przyłbicą)
    const welderX = cutting ? 718 + Math.sin(t * 2.2) * 8 : 708;
    const welderY = cutting ? 816 : 810;
    this.drawMinerSprite(ctx, welderX, welderY, Math.PI / 2, t * 4, false, cutting, t, {
      suitDark: '#1e293b',
      suitMain: '#334155',
      suitLight: '#475569',
      stripe: '#f97316',
      pants: '#0f172a',
      helmetDark: '#090c11',
      helmetMain: '#1e293b',
      helmetHighlight: '#38bdf8',
      lampGlow: cutting ? 'rgba(56, 189, 248, 0.72)' : 'rgba(148, 163, 184, 0.2)',
      lampCore: cutting ? '#e0f2fe' : '#64748b',
    });

    // Błysk łuku spawalniczego przy palniku spawacza
    if (cutting && Math.sin(t * 35) > -0.2) {
      const arcX = Math.round(welderX + 5);
      const arcY = Math.round(welderY + 7);
      const arcGrad = ctx.createRadialGradient(arcX, arcY, 1, arcX, arcY, 13);
      arcGrad.addColorStop(0, 'rgba(224, 242, 254, 0.95)');
      arcGrad.addColorStop(0.4, 'rgba(56, 189, 248, 0.55)');
      arcGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = arcGrad;
      ctx.beginPath();
      ctx.arc(arcX, arcY, 13, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. POMOCNIK 1 (przy dolnej krawędzi kanału — ściąga opony i podaje narzędzia)
    const h1X = active ? 715 + Math.cos(t * 1.8) * 9 : 716;
    const h1Y = active ? 856 : 860;
    this.drawMinerSprite(ctx, h1X, h1Y, -Math.PI / 2, t * 5, active && !waiting, cutting, t + 1.1, {
      suitDark: '#166534',
      suitMain: '#15803d',
      suitLight: '#22c55e',
      stripe: '#fde047',
      pants: '#1c1917',
      helmetDark: '#a16207',
      helmetMain: '#eab308',
      helmetHighlight: '#fef08a',
      lampGlow: 'rgba(254, 240, 138, 0.3)',
      lampCore: '#fef08a',
    });

    // 3. POMOCNIK 2 (przy krawędzi załadunkowej / suwnicy przy torze W — ładuje na platformy)
    const h2X = waiting ? 762 : 756 + Math.sin(t * 1.4) * 3;
    const h2Y = active ? 835 + Math.cos(t * 1.6) * 8 : 836;
    this.drawMinerSprite(ctx, h2X, h2Y, 0, t * 4.5, active, waiting, t + 2.3, {
      suitDark: '#9a3412',
      suitMain: '#c2410c',
      suitLight: '#f97316',
      stripe: '#fef08a',
      pants: '#1e293b',
      helmetDark: '#a16207',
      helmetMain: '#eab308',
      helmetHighlight: '#fef08a',
      lampGlow: 'rgba(254, 240, 138, 0.3)',
      lampCore: '#fef08a',
    });

    // Widoczny stos gotowych opon / części czekających na pustą platformę przy krawędzi W
    if (waiting) {
      const pulse = Math.floor(t * 3) % 2 === 0;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(752, 828, 7, 7);
      ctx.fillStyle = m.tiresRemaining > 0 ? '#334155' : '#d97706';
      ctx.fillRect(753, 829, 5, 5);
      if (pulse) {
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1;
        ctx.strokeRect(751, 827, 9, 9);
      }
    }
  }

  private drawKpFuelStation(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const st = engine.kpStation;
    const t = engine.time;

    // Pracownik Komory Paliw w dobudówce przy dystrybutorze (stoi spokojnie, bez wymachiwania narzędziem)
    const workerX = st.active ? 1016 : 1012;
    const workerY = st.active ? 726 : 720;
    this.drawMinerSprite(ctx, workerX, workerY, 0, 0, false, false, t + 0.5, {
      suitDark: '#1e3a8a',
      suitMain: '#1d4ed8',
      suitLight: '#3b82f6',
      stripe: '#facc15',
      pants: '#1e293b',
      helmetDark: '#b45309',
      helmetMain: '#f59e0b',
      helmetHighlight: '#fef08a',
      lampGlow: 'rgba(254, 240, 138, 0.28)',
      lampCore: '#fef08a',
    });

    // Podjeżdżający długi PALIWIAK (wjeżdża płynnie zza prawej krawędzi mapy → tankuje → wyjeżdża za mapę!)
    if (st.active) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, WORLD_W, WORLD_H);
      ctx.clip();
      const mx = Math.round(st.truckX);
      const my = Math.round(st.truckY);
      const blink = Math.floor(t * 5) % 2 === 0;

      // Wąż paliwowy podłączony wyłącznie podczas tankowania
      if (st.phase === 'FUELING') {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(1010, 725);
        ctx.quadraticCurveTo(1028, 738, mx - 12, my - 4);
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(mx, my);
      // Obrót zgodnie z kierunkiem jazdy po łuku (przód pojazdu = +Y lokalne, stąd angle - PI/2)
      ctx.rotate(st.truckAngle - Math.PI / 2);

      // Długi paliwiak górniczy (kabina z przodu + długa cysterna paliwowa z tyłu + 6 kół)
      ctx.fillStyle = 'rgba(10, 6, 5, 0.52)';
      ctx.fillRect(-14, -30, 30, 64);
      // 6 wielkich kół paliwiaka
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-15, -24, 4, 9);
      ctx.fillRect(11, -24, 4, 9);
      ctx.fillRect(-15, -6, 4, 9);
      ctx.fillRect(11, -6, 4, 9);
      ctx.fillRect(-15, 14, 4, 9);
      ctx.fillRect(11, 14, 4, 9);

      // Rama podwozia
      ctx.fillStyle = '#140e0c';
      ctx.fillRect(-12, -29, 24, 58);
      ctx.fillStyle = '#334155';
      ctx.fillRect(-11, -28, 22, 56);

      // Tylna długa beczka/zbiornik paliwiaka (żółto-pomarańczowa z obręczami)
      ctx.fillStyle = '#b45309';
      ctx.fillRect(-10, -26, 20, 34);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-8, -24, 16, 30);
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(-7, -24, 4, 30);
      // Obręcze zbiornika i właz
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-10, -16, 20, 2);
      ctx.fillRect(-10, -3, 20, 2);
      ctx.fillRect(-3, -12, 6, 6);

      // Przednia kabina paliwiaka
      ctx.fillStyle = '#ca8a04';
      ctx.fillRect(-10, 10, 20, 16);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(-9, 11, 18, 14);
      ctx.fillStyle = '#1e293b'; // przednia szyba
      ctx.fillRect(-7, 19, 14, 5);
      // Reflektory przednie + kogut na dachu
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(-8, 26, 3, 2);
      ctx.fillRect(5, 26, 3, 2);
      ctx.fillStyle = blink ? '#fef08a' : '#d97706';
      ctx.fillRect(-2, 13, 4, 3);

      ctx.restore();

      // Pasek tankowania nad paliwiakiem podczas tankowania
      if (st.phase === 'FUELING') {
        ctx.fillStyle = '#140e0c';
        ctx.fillRect(mx - 16, my - 36, 32, 4);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(mx - 15, my - 35, Math.round(30 * (st.progress / 100)), 2);
      }
      ctx.restore();
    }
  }

  private drawFRampLand(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const land = engine.fRampLand;
    if (!land.active) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_W, WORLD_H);
    ctx.clip();

    const u = Math.max(0, Math.min(1, land.x));
    const leaving = land.phase === 'LEAVING';
    const blink = Math.floor(engine.time * 5) % 2 === 0;
    let lx = 64;
    let ly = 322;
    let rot = 0;

    if (u < 0.3) {
      const p = u / 0.3;
      lx = 64 + (248 - 64) * p;
      ly = 322;
      rot = leaving ? Math.PI : 0;
    } else if (u < 0.78) {
      const p = (u - 0.3) / 0.48;
      lx = 248;
      ly = 322 + (620 - 322) * p;
      rot = leaving ? -Math.PI / 2 : Math.PI / 2;
    } else {
      const p = (u - 0.78) / 0.22;
      lx = 248 + (376 - 248) * p;
      ly = 620;
      rot = leaving ? Math.PI : 0;
    }

    ctx.translate(Math.round(lx), Math.round(ly));
    ctx.rotate(rot);

    // Miękki cień pod Landem górniczym
    ctx.fillStyle = 'rgba(10, 6, 5, 0.5)';
    ctx.fillRect(-18, -9, 38, 20);
    // 4 koła terenowe
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-13, -10, 7, 3);
    ctx.fillRect(6, -10, 7, 3);
    ctx.fillRect(-13, 7, 7, 3);
    ctx.fillRect(6, 7, 7, 3);
    // Nadwozie terenówki (Land Rover górniczy — oliwkowo-szary z żółtym pasem odblaskowym i paką)
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(-17, -8, 34, 16);
    ctx.fillStyle = '#475569';
    ctx.fillRect(-16, -7, 32, 14);
    // Paka z tyłu (na kontener / części)
    ctx.fillStyle = '#334155';
    ctx.fillRect(-15, -6, 15, 12);
    if (leaving) {
      // Załadowana paczka / mały kontener na pace przy wyjeździe
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(-14, -5, 12, 10);
      ctx.fillStyle = '#93c5fd';
      ctx.fillRect(-12, -4, 3, 8);
    }
    // Kabina + maska z przodu
    ctx.fillStyle = '#64748b';
    ctx.fillRect(1, -6, 14, 12);
    ctx.fillStyle = '#1e293b'; // przednia szyba
    ctx.fillRect(6, -5, 4, 10);
    // Reflektory + kogut
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(15, -6, 2, 3);
    ctx.fillRect(15, 3, 2, 3);
    ctx.fillStyle = blink ? '#facc15' : '#b45309';
    ctx.fillRect(2, -1, 3, 2);

    ctx.restore();

    if (land.phase === 'LOADING') {
      ctx.fillStyle = '#140e0c';
      ctx.fillRect(lx - 15, ly - 17, 30, 4);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(lx - 14, ly - 16, Math.round(28 * (land.progress / 100)), 2);
    }
  }

  private drawKCraneAndVehicle(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const kc = engine.kCrane;
    const tx = Math.round(kc.trolleyY); // X pozycja wózka jadącego poziomo W PRAWO (188 -> 284)

    // 1. Maszyna jedzie WYŁĄCZNIE po drodze: CROSSING_ROAD (y=322) → skręt w górę na dojazd (x=246, y=210)!
    if (kc.active) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, WORLD_W, WORLD_H);
      ctx.clip();

      const t = Math.max(0, Math.min(1, kc.vehicleX));
      const leaving = kc.phase === 'LEAVING';
      let vx = 248;
      let vy = kc.vehicleType === 'loader' ? 228 : 222;
      let rot = kc.vehicleType === 'loader' ? -Math.PI / 2 : Math.PI / 2;

      if (t < 0.48) {
        // Odcinek 1: jedzie wyłącznie OD STRONY ODDZIAŁU (z lewej x=64 → x=248, y=322), nigdy z przejazdu!
        const u = t / 0.48;
        vx = 64 + (248 - 64) * u;
        vy = 322;
        rot = leaving ? Math.PI : 0;
      } else {
        // Odcinek 2: jedzie prosto w górę po piaskowej drodze x=248 do punktu pod suwnicą K
        const u = (t - 0.48) / 0.52;
        const stopY = kc.vehicleType === 'loader' ? 228 : 222;
        vx = 248;
        vy = 322 + (stopY - 322) * u;
        if (kc.vehicleType === 'truck') {
          // Wóz wjeżdża paką na wstecznym (kabina skierowana w dół drogi)
          rot = Math.PI / 2;
        } else {
          // ŁK wjeżdża łyżką przodem pod suwnicę, wyjeżdża przodem w dół
          rot = leaving ? Math.PI / 2 : -Math.PI / 2;
        }
      }

      ctx.translate(Math.round(vx), Math.round(vy));
      ctx.rotate(rot);

      // Cień i 4 wielkie koła
      ctx.fillStyle = 'rgba(10, 6, 5, 0.5)';
      ctx.fillRect(-20, -10, 42, 22);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-14, -11, 8, 4);
      ctx.fillRect(6, -11, 8, 4);
      ctx.fillRect(-14, 7, 8, 4);
      ctx.fillRect(6, 7, 8, 4);

      if (kc.vehicleType === 'loader') {
        // Ładowarka łyżkowa ŁK (kopalniana przegubowa LHD z dużą łyżką z przodu!)
        const blink = Math.floor(engine.time * 5) % 2 === 0;
        // Tylna sekcja silnika
        ctx.fillStyle = '#140e0c';
        ctx.fillRect(-22, -8, 17, 16);
        ctx.fillStyle = '#b45309';
        ctx.fillRect(-21, -7, 15, 14);
        ctx.fillStyle = '#eab308';
        ctx.fillRect(-20, -6, 13, 12);
        ctx.fillStyle = '#1e293b'; // kratka chłodnicy
        ctx.fillRect(-19, -4, 5, 8);
        // Przegub centralny
        ctx.fillStyle = '#334155';
        ctx.fillRect(-6, -4, 4, 8);
        // Przednia sekcja z kabiną i ramionami łyżki
        ctx.fillStyle = '#140e0c';
        ctx.fillRect(-3, -8, 15, 16);
        ctx.fillStyle = '#ca8a04';
        ctx.fillRect(-2, -7, 13, 14);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-1, -5, 7, 10);
        // Ramiona wysięgnika
        ctx.fillStyle = '#475569';
        ctx.fillRect(8, -7, 6, 3);
        ctx.fillRect(8, 4, 6, 3);
        // Duża stalowa łyżka z przodu (z zębami!)
        ctx.fillStyle = '#140e0c';
        ctx.fillRect(12, -10, 11, 20);
        ctx.fillStyle = '#475569';
        ctx.fillRect(13, -9, 9, 18);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(20, -9, 2, 18);
        // Reflektory + kogut ostrzegawczy ŁK
        ctx.fillStyle = '#fef9c3';
        ctx.fillRect(10, -7, 2, 2);
        ctx.fillRect(10, 5, 2, 2);
        ctx.fillStyle = blink ? '#fef08a' : '#d97706';
        ctx.fillRect(-12, -1, 3, 2);
        if (leaving || kc.progress > 55) {
          ctx.fillStyle = CARGO_CATALOG[kc.cargoWanted].color;
          ctx.fillRect(14, -7, 6, 14);
        }
      } else {
        // Ulepszony wóz oddziałowy (stalowa paka z burtami, kabina żółto-bursztynowa, szyba, światła i kogut)
        const blink = Math.floor(engine.time * 5) % 2 === 0;
        ctx.fillStyle = '#140e0c';
        ctx.fillRect(-21, -9, 39, 18);
        // Paka z burtami stalowymi (od tyłu = -X, na wstecznym w stronę suwnicy K!)
        ctx.fillStyle = '#475569';
        ctx.fillRect(-20, -8, 23, 16);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(-20, -8, 23, 2);
        ctx.fillRect(-20, 6, 23, 2);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-18, -5, 19, 10);
        if (leaving || kc.progress > 55) {
          ctx.fillStyle = CARGO_CATALOG[kc.cargoWanted].color;
          ctx.fillRect(-16, -4, 15, 8);
          ctx.fillStyle = CARGO_CATALOG[kc.cargoWanted].accent;
          ctx.fillRect(-15, -4, 13, 2);
        }
        // Kabina z przodu (+X, w dół drogi przy postoju pod suwnicą)
        ctx.fillStyle = '#b45309';
        ctx.fillRect(4, -8, 13, 16);
        ctx.fillStyle = '#eab308';
        ctx.fillRect(5, -7, 11, 14);
        ctx.fillStyle = '#1e293b'; // przednia szyba
        ctx.fillRect(10, -5, 4, 10);
        ctx.fillStyle = '#fef9c3'; // reflektory
        ctx.fillRect(16, -6, 2, 3);
        ctx.fillRect(16, 3, 2, 3);
        ctx.fillStyle = blink ? '#fef08a' : '#d97706'; // kogut
        ctx.fillRect(6, -1, 3, 2);
      }

      ctx.restore();

      if (kc.phase === 'LOADING' || kc.phase === 'WAITING') {
        ctx.fillStyle = '#140e0c';
        ctx.fillRect(Math.round(vx) - 18, Math.round(vy) - 20, 36, 4);
        ctx.fillStyle = kc.phase === 'LOADING' ? '#38bdf8' : '#f59e0b';
        ctx.fillRect(Math.round(vx) - 17, Math.round(vy) - 19, Math.round(34 * (kc.progress / 100)), 2);
      }
    }

    // 2. Ruchomy most i wózek suwnicy K (przejeżdża poziomo W PRAWO: z toru K x=188 do stanowiska x=284!)
    ctx.save();
    ctx.fillStyle = 'rgba(253, 224, 71, 0.88)';
    ctx.fillRect(tx - 2, 189, 4, 41);
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(tx - 5, 205, 10, 10);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(tx - 4, 206, 8, 8);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(tx - 2, 208, 4, 4);

    if (kc.phase === 'LOADING' && tx > 202) {
      const col = CARGO_CATALOG[kc.cargoWanted].color;
      ctx.fillStyle = '#140e0c';
      ctx.fillRect(tx - 5, 217, 10, 7);
      ctx.fillStyle = col;
      ctx.fillRect(tx - 4, 218, 8, 5);
    }
    ctx.restore();
  }

  private drawShaftSignalman(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const t = engine.time;
    const busy = engine.shaftPhase !== 'IDLE' || engine.isPeopleTransportActive();

    // Sygnalista siedzący/stojący spokojnie w budce („kapciorze”) przy pulpicie szybu S (x=870, y=392), bez wymachiwania
    this.drawMinerSprite(ctx, 870, 392, Math.PI, 0, false, false, t + 0.7, {
      suitDark: '#065f46',
      suitMain: '#047857',
      suitLight: '#10b981',
      stripe: '#fef08a',
      pants: '#1e293b',
      helmetDark: '#cbd5e1',
      helmetMain: '#f8fafc',
      helmetHighlight: '#ffffff',
      lampGlow: 'rgba(254, 240, 138, 0.22)',
      lampCore: '#fef08a',
    });

    // Migające przyciski na pulpicie sygnalizacyjnym podczas pracy szybu (wciskane przez sygnalistę!)
    const activeLamp = Math.floor(t * (busy ? 5 : 1.2)) % 3;
    ctx.fillStyle = activeLamp === 0 ? '#4ade80' : '#14532d';
    ctx.fillRect(859, 381, 2, 2);
    ctx.fillStyle = activeLamp === 1 ? '#fde047' : '#713f12';
    ctx.fillRect(859, 387, 2, 2);
    ctx.fillStyle = activeLamp === 2 ? '#f87171' : '#7f1d1d';
    ctx.fillRect(859, 393, 2, 2);
  }

  private drawDustAndAirPoints(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    // 0. Leciutkie siwawe zapylenie całego torowiska (szczególnie przy szybie S) — znika po przedmuchaniu powietrzem
    const shaftDustAvg =
      ((engine.switches.sw_s_1?.dust ?? 0) +
        (engine.switches.sw_s_2?.dust ?? 0) +
        (engine.switches.sw_s_3?.dust ?? 0) +
        (engine.switches.sw_s_4?.dust ?? 0)) /
      4;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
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
      if (e.zone === 'S') {
        edgeDust = Math.max(edgeDust, shaftDustAvg * 0.9);
      }
      if (edgeDust < 8) continue;

      const frac = Math.min(1, edgeDust / 100);
      ctx.beginPath();
      e.samples.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = `rgba(186, 184, 180, ${(frac * 0.24).toFixed(3)})`;
      ctx.lineWidth = 14;
      ctx.stroke();
      ctx.strokeStyle = `rgba(218, 215, 210, ${(frac * 0.16).toFixed(3)})`;
      ctx.lineWidth = 7.5;
      ctx.stroke();
    }
    ctx.restore();

    // 1. Umiarkowany, lekko widoczny pył na zapylonych rozjazdach + pasek i % poziomu zapylenia
    for (const def of SWITCH_DEFS) {
      const sw = engine.switches[def.id];
      if (!sw || sw.dust < 18) continue;
      const n = getNode(def.nodeId);
      const dustPct = Math.min(100, Math.round(sw.dust));
      const frac = dustPct / 100;
      const radius = 10 + frac * 9;

      // Subtelna chmura pyłu na podkładach
      const grad = ctx.createRadialGradient(n.x, n.y, 2, n.x, n.y, radius);
      grad.addColorStop(0, `rgba(214, 198, 178, ${0.22 + frac * 0.28})`);
      grad.addColorStop(0.6, `rgba(168, 150, 130, ${0.12 + frac * 0.2})`);
      grad.addColorStop(1, 'rgba(168, 150, 130, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(n.x, n.y, radius, 0, Math.PI * 2);
      ctx.fill();

      // Drobinki pyłu zalegające na szynach zwrotnicy
      const specks = Math.floor(3 + frac * 6);
      for (let i = 0; i < specks; i++) {
        const ang = i * 2.399 + (n.x % 7);
        const r = 3 + ((i * 5) % Math.max(4, Math.round(radius * 0.68)));
        const sx = n.x + Math.cos(ang) * r;
        const sy = n.y + Math.sin(ang) * r;
        ctx.fillStyle = i % 2 === 0 ? '#cfc0ab' : '#9c8a75';
        ctx.beginPath();
        ctx.arc(sx, sy, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      // Kompaktowy pasek poziomu zapylenia pod rozjazdem
      const dustColor = dustPct >= 65 ? '#ef4444' : dustPct >= 35 ? '#f59e0b' : '#a3b18a';
      ctx.fillStyle = 'rgba(18, 13, 12, 0.85)';
      ctx.fillRect(Math.round(n.x - 9), Math.round(n.y + 6), 18, 4);
      ctx.fillStyle = dustColor;
      ctx.fillRect(Math.round(n.x - 8), Math.round(n.y + 7), Math.max(1, Math.round(16 * frac)), 2);

      // Od 35% pokazujemy czytelną pigułkę z dokładnym % zapylenia
      if (dustPct >= 35) {
        const label = `PYŁ ${dustPct}%`;
        ctx.save();
        ctx.font = 'bold 6.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        const pw = 36;
        const px = Math.round(n.x - pw / 2);
        const py = Math.round(n.y + 11);
        ctx.fillStyle = 'rgba(20, 14, 12, 0.9)';
        ctx.fillRect(px, py, pw, 9);
        ctx.strokeStyle = dustPct >= 65 ? '#ef4444' : '#f59e0b';
        ctx.lineWidth = 0.7;
        ctx.strokeRect(px, py, pw, 9);
        ctx.fillStyle = dustPct >= 65 ? '#fecaca' : '#fef08a';
        ctx.fillText(label, Math.round(n.x), py + 6.5);
        ctx.restore();
      }
    }

    // 2. Kompaktowe punkty / zawory sprężonego powietrza wzdłuż strefy zapylenia
    for (const ap of AIR_POINTS) {
      const isHover = this.hoverHit.kind === 'air_point' && this.hoverHit.id === ap.id;
      const maxDust = Math.max(0, ...ap.switchIds.map((sid) => engine.switches[sid]?.dust ?? 0));
      const needsBlow = maxDust >= 35;
      const pulse = Math.floor(engine.time * 3) % 2 === 0;

      ctx.save();
      ctx.translate(ap.x, ap.y);
      ctx.fillStyle = '#140e0c';
      ctx.fillRect(-4, -4, 8, 8);
      ctx.fillStyle = needsBlow ? '#0284c7' : '#334155';
      ctx.fillRect(-3, -3, 6, 6);
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(-2, -2, 4, 2);
      // Zwinięty wąż powietrzny
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-2, 1, 4, 1.5);

      if (isHover || (needsBlow && pulse)) {
        ctx.strokeStyle = isHover ? '#ffffff' : '#38bdf8';
        ctx.lineWidth = 1;
        ctx.strokeRect(-5, -5, 10, 10);
      }
      ctx.restore();
    }
  }

  private drawSpills(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const pulse = Math.floor(engine.time * 3) % 2 === 0;
    for (const sp of engine.spills) {
      const def = CARGO_CATALOG[sp.cargo];
      const hover = this.hoverHit.kind === 'spill' && this.hoverHit.id === sp.id;
      ctx.fillStyle = 'rgba(20, 12, 10, 0.45)';
      ctx.fillRect(Math.round(sp.x - 6), Math.round(sp.y - 3), 12, 9);
      ctx.fillStyle = '#18110e';
      ctx.fillRect(Math.round(sp.x - 6), Math.round(sp.y - 5), 6, 6);
      ctx.fillRect(Math.round(sp.x - 1), Math.round(sp.y - 2), 7, 6);
      ctx.fillStyle = def.color;
      ctx.fillRect(Math.round(sp.x - 5), Math.round(sp.y - 4), 4, 4);
      ctx.fillRect(Math.round(sp.x), Math.round(sp.y - 1), 5, 4);
      ctx.fillStyle = def.accent;
      ctx.fillRect(Math.round(sp.x - 3), Math.round(sp.y + 1), 3, 3);
      if (hover || pulse) {
        ctx.strokeStyle = hover ? '#fef08a' : '#ef4444';
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(sp.x - 7), Math.round(sp.y - 6), 14, 12);
      }
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    for (const p of engine.particles) {
      const t = Math.max(0, Math.min(1, 1 - p.life / p.maxLife));
      if (p.kind === 'smoke') {
        // Miękkie, rozszerzające się kłęby spalin diesla
        const r = Math.max(1.5, p.size * (0.9 + (1 - t) * 1.6));
        const g = ctx.createRadialGradient(p.x, p.y, 0.2, p.x, p.y, r);
        g.addColorStop(0, `rgba(148, 163, 184, ${(t * 0.42).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(71, 85, 105, ${(t * 0.22).toFixed(3)})`);
        g.addColorStop(1, 'rgba(30, 41, 59, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark') {
        // Świecąca smuga kierunku lotu + biało-złoty rdzeń
        ctx.globalAlpha = Math.min(1, t * 1.1);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.8, p.size * 0.6);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045);
        ctx.stroke();

        ctx.fillStyle = '#fefce8';
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.7, p.size * 0.38), 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Miękkie warstwowe chmurki pyłu / sypanego piasku i żwiru
        const r = Math.max(1.2, p.size * (0.85 + (1 - t) * 1.25));
        ctx.globalAlpha = t * 0.6;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  private renderLightingLayer(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const lctx = this.lightCanvas.getContext('2d');
    if (!lctx) return;

    // 1. Półmrok kopalni dopasowany do wybranego stylu (INDUSTRIAL: chłodny mrok, BLUEPRINT: niemal brak mgły, CLASSIC: ciepły zmierzch)
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, WORLD_W, WORLD_H);
    lctx.fillStyle =
      this.style === 'BLUEPRINT'
        ? 'rgba(4, 10, 20, 0.16)'
        : this.style === 'INDUSTRIAL'
        ? 'rgba(6, 10, 16, 0.56)'
        : 'rgba(26, 18, 20, 0.48)';
    lctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // 2. Wycinamy ciepłe plamy lamp
    lctx.globalCompositeOperation = 'destination-out';
    for (const lamp of LAMP_DEFS) {
      if (lamp.upgradeable && !engine.progress.unlockedLamps.includes(lamp.id)) continue;
      const flicker = 1 + Math.sin(engine.time * 2.7 + lamp.x) * 0.025;
      const r = lamp.radius * flicker;
      const g = lctx.createRadialGradient(lamp.x, lamp.y, 4, lamp.x, lamp.y, r);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.55, 'rgba(0,0,0,0.72)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.arc(lamp.x, lamp.y, r, 0, Math.PI * 2);
      lctx.fill();
    }

    // 3. Reflektor żółtej lokomotywy LDS (stożek światła w stronę aktywnej kabiny operatora)
    if (engine.loco.headlightOn) {
      const l = engine.loco;
      const gL = lctx.createRadialGradient(l.worldX, l.worldY, 6, l.worldX, l.worldY, engine.operator.inLoco ? 85 : 58);
      gL.addColorStop(0, 'rgba(0,0,0,1)');
      gL.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = gL;
      lctx.beginPath();
      lctx.arc(l.worldX, l.worldY, engine.operator.inLoco ? 85 : 58, 0, Math.PI * 2);
      lctx.fill();

      if (engine.operator.inLoco) {
        // Daleki snop w stronę kabiny, w której siedzi operator
        const beamAngle = engine.operator.cabSide === 'front' ? l.angle : l.angle + Math.PI;
        lctx.save();
        lctx.translate(l.worldX, l.worldY);
        lctx.rotate(beamAngle);
        const cone = lctx.createLinearGradient(0, 0, 125, 0);
        cone.addColorStop(0, 'rgba(0,0,0,0.95)');
        cone.addColorStop(1, 'rgba(0,0,0,0)');
        lctx.fillStyle = cone;
        lctx.beginPath();
        lctx.moveTo(8, -5);
        lctx.lineTo(128, -42);
        lctx.lineTo(128, 42);
        lctx.lineTo(8, 5);
        lctx.closePath();
        lctx.fill();
        lctx.restore();
      }
    }

    // 4. Lampa hełmowa konwojenta i operatora (gdy poza lokomotywą)
    const k = engine.konwojent;
    const gK = lctx.createRadialGradient(k.x, k.y, 4, k.x, k.y, 58);
    gK.addColorStop(0, 'rgba(0,0,0,0.95)');
    gK.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = gK;
    lctx.beginPath();
    lctx.arc(k.x, k.y, 58, 0, Math.PI * 2);
    lctx.fill();

    if (!engine.operator.inLoco) {
      const op = engine.operator;
      const gOp = lctx.createRadialGradient(op.x, op.y, 4, op.x, op.y, 56);
      gOp.addColorStop(0, 'rgba(0,0,0,0.95)');
      gOp.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = gOp;
      lctx.beginPath();
      lctx.arc(op.x, op.y, 56, 0, Math.PI * 2);
      lctx.fill();
    }

    // Nałożenie ciemności na główny canvas
    ctx.drawImage(this.lightCanvas, 0, 0);

    // 5. Poświata żarówek / opraw przemysłowych
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const lamp of LAMP_DEFS) {
      if (lamp.upgradeable && !engine.progress.unlockedLamps.includes(lamp.id)) continue;
      const g = ctx.createRadialGradient(lamp.x, lamp.y, 2, lamp.x, lamp.y, lamp.radius * 0.78);
      if (this.style === 'INDUSTRIAL') {
        g.addColorStop(0, 'rgba(220, 236, 255, 0.18)');
        g.addColorStop(0.5, 'rgba(255, 210, 128, 0.06)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
      } else if (this.style === 'BLUEPRINT') {
        g.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
      } else {
        g.addColorStop(0, `${lamp.color}36`);
        g.addColorStop(0.5, 'rgba(255, 206, 112, 0.08)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, lamp.radius * 0.78, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5b. Ciepły wolumetryczny stożek światła reflektora lokomotywy LDS
    if (engine.loco.headlightOn && engine.operator.inLoco) {
      const l = engine.loco;
      const beamAngle = engine.operator.cabSide === 'front' ? l.angle : l.angle + Math.PI;
      ctx.save();
      ctx.translate(l.worldX, l.worldY);
      ctx.rotate(beamAngle);
      const beamGrad = ctx.createLinearGradient(10, 0, 134, 0);
      beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.28)');
      beamGrad.addColorStop(0.45, 'rgba(254, 240, 138, 0.12)');
      beamGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(11, -5.5);
      ctx.lineTo(136, -42);
      ctx.lineTo(136, 42);
      ctx.lineTo(11, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 6. Poświata i wyraźny punkt świetlny sygnalizatora drogowego (zamknięte = zielone dla aut, otwarte = czerwone dla aut)
    const sx = CROSSING_BARRIERS.signalX;
    const redForCars = engine.crossingOpen;
    const sy = CROSSING_BARRIERS.signalY + (redForCars ? -4 : 4);
    const pulse = redForCars ? 0.72 + Math.sin(engine.elapsedSec * 7) * 0.28 : 1;
    const gSig = ctx.createRadialGradient(sx, sy, 1, sx, sy, 34);
    gSig.addColorStop(
      0,
      redForCars ? `rgba(239,68,68,${(0.55 * pulse).toFixed(2)})` : 'rgba(34,197,94,0.55)'
    );
    gSig.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gSig;
    ctx.beginPath();
    ctx.arc(sx, sy, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Wyraźne światełko ponad warstwą ciemności (zawsze widoczne nawet bez reflektora na przejeździe)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(CROSSING_BARRIERS.signalX - 3, CROSSING_BARRIERS.signalY - 7, 6, 14);
    ctx.fillStyle = redForCars ? (pulse > 0.78 ? '#ff5555' : '#dc2626') : '#450a0a';
    ctx.fillRect(CROSSING_BARRIERS.signalX - 2, CROSSING_BARRIERS.signalY - 6, 4, 4);
    ctx.fillStyle = !redForCars ? '#4ade80' : '#052e16';
    ctx.fillRect(CROSSING_BARRIERS.signalX - 2, CROSSING_BARRIERS.signalY + 2, 4, 4);

    // 7. Małe światełka przy rampie Firma (F) — widoczne wyraźnie ponad półmrokiem
    const rampLights: { y: number; color: string; glow: string }[] = [
      { y: 584, color: '#fef08a', glow: '253,224,71' },
      { y: 608, color: '#bae6fd', glow: '147,197,253' },
      { y: 634, color: '#bae6fd', glow: '147,197,253' },
      { y: 658, color: '#fef08a', glow: '253,224,71' },
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const rl of rampLights) {
      const shimmer = 0.42 + Math.sin(engine.time * 2.4 + rl.y * 0.2) * 0.08;
      const gR = ctx.createRadialGradient(417, rl.y, 1, 417, rl.y, 14);
      gR.addColorStop(0, `rgba(${rl.glow},${shimmer.toFixed(2)})`);
      gR.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gR;
      ctx.beginPath();
      ctx.arc(417, rl.y, 14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    for (const rl of rampLights) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(415, rl.y - 2, 4, 4);
      ctx.fillStyle = rl.color;
      ctx.fillRect(416, rl.y - 1, 2, 2);
    }

    // 8. Wyraźne lampki stanu bram na Komorze Paliw (KP Tor 1 i Tor 2) ponad półmrokiem
    for (const kpGate of [KP_GATES.kp1, KP_GATES.kp2]) {
      const open = engine.kpGateOpen[kpGate.id];
      ctx.fillStyle = '#18110e';
      ctx.fillRect(kpGate.x1 - 5, kpGate.y - 3, 4, 6);
      ctx.fillStyle = open ? '#4ade80' : '#f87171';
      ctx.fillRect(kpGate.x1 - 4, kpGate.y - 2, 2, 4);
    }

    // 9. Lampki sygnalizacji szybowej i ostrzegawcze latarnie na filarach Szybu S
    const shaftLightColor = engine.gateOpen
      ? '#4ade80'
      : engine.gateReady
      ? '#fde047'
      : '#f87171';
    const shaftGlow = engine.gateOpen
      ? '74,222,128'
      : engine.gateReady
      ? '253,224,71'
      : '248,113,113';
    const shaftBlink = engine.winchActive ? 0.65 + Math.sin(engine.time * 9) * 0.35 : 0.72;
    const beaconPts: [number, number][] = [
      [790, 374],
      [836, 374],
      [790, 412],
      [836, 412],
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [bx, by] of beaconPts) {
      const gS = ctx.createRadialGradient(bx, by, 1, bx, by, 12);
      gS.addColorStop(0, `rgba(${shaftGlow},${(0.42 * shaftBlink).toFixed(2)})`);
      gS.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gS;
      ctx.beginPath();
      ctx.arc(bx, by, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    for (const [bx, by] of beaconPts) {
      ctx.fillStyle = '#18110e';
      ctx.fillRect(bx - 2, by - 2, 4, 4);
      ctx.fillStyle = shaftLightColor;
      ctx.fillRect(bx - 1, by - 1, 2, 2);
    }
    // Lampka na tablicy sygnalisty szybowego
    ctx.fillStyle =
      engine.shaftPhase !== 'IDLE' && Math.floor(engine.time * 6) % 2 === 0 ? '#fde047' : '#4ade80';
    ctx.fillRect(859, 381, 2, 2);
    ctx.fillStyle = engine.gateOpen ? '#4ade80' : '#f59e0b';
    ctx.fillRect(859, 387, 2, 2);
    ctx.fillStyle = engine.shaftCageClosedAnim > 0.3 ? '#f87171' : '#450a0a';
    ctx.fillRect(859, 393, 2, 2);
  }

  private drawDust(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    for (const d of this.dust) {
      d.x = (d.x + d.vx * 0.016 + WORLD_W) % WORLD_W;
      d.y = (d.y + d.vy * 0.016 + WORLD_H) % WORLD_H;
      const nearLoco = Math.hypot(d.x - engine.loco.worldX, d.y - engine.loco.worldY) < 125;
      let litByLamp = nearLoco;
      if (!litByLamp) {
        for (const lamp of LAMP_DEFS) {
          if (lamp.upgradeable && !engine.progress.unlockedLamps.includes(lamp.id)) continue;
          if (Math.hypot(d.x - lamp.x, d.y - lamp.y) < lamp.radius * 0.78) {
            litByLamp = true;
            break;
          }
        }
      }
      const shimmer = 0.52 + Math.sin(engine.time * 1.9 + d.x * 0.11 + d.y * 0.07) * 0.48;
      ctx.fillStyle = nearLoco ? '#fef9c3' : litByLamp ? '#fde68a' : '#d6c1a5';
      ctx.globalAlpha = (nearLoco ? d.alpha * 1.2 : litByLamp ? d.alpha * 0.85 : d.alpha * 0.28) * shimmer;
      ctx.beginPath();
      ctx.arc(d.x, d.y, nearLoco ? 1.25 : litByLamp ? 0.95 : 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawZoneLabels(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    ctx.font = 'bold 11px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const z of ZONE_DEFS) {
      const hasActiveTarget = engine.orders.some(
        (o) => o.status === 'ACTIVE' && o.toZone === z.id
      );
      const pulse = hasActiveTarget ? Math.sin(engine.time * 5) > 0 : false;
      const lx = Math.round(z.labelX);
      const ly = Math.round(z.labelY);
      const w = z.shortName.length > 2 ? 34 : z.shortName.length > 1 ? 24 : 18;

      ctx.fillStyle = '#1f1512';
      ctx.fillRect(lx - w / 2 - 1, ly - 8, w + 2, 16);
      ctx.strokeStyle = pulse ? '#fde047' : z.color;
      ctx.lineWidth = hasActiveTarget ? 1.5 : 1;
      ctx.strokeRect(lx - w / 2 - 1, ly - 8, w + 2, 16);

      ctx.fillStyle = pulse ? '#fef08a' : '#fef3c7';
      ctx.fillText(z.shortName, lx, ly + 0.5);
    }

    // Tabliczka R (powiększone Rząpie) za rozjazdem 7 i bramą
    ctx.fillStyle = '#1f1512';
    ctx.fillRect(732, 216, 22, 16);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1;
    ctx.strokeRect(732, 216, 22, 16);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('R', 743, 224.5);

    // Oznaczenia WR (wywrot podłużny), K (kołyska: żwir/piach/materiały) i budka suwnicy (HAK)
    ctx.font = 'bold 9px monospace';
    ctx.fillStyle = '#fde68a';
    ctx.fillText('WR', 92, 129);
    ctx.fillText('K', 161, 211);
    ctx.font = 'bold 6px monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('HAK', 161, 171.5);

    // Oznaczenie odnogi 8 (od rozjazdu 6)
    ctx.font = 'bold 7px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('8', 652, 24);

    // Etykieta CZYSTA WODA przy odbojnicy za Wydawką W, KANAŁ na Wydawce oraz dopisek WJAZD pod KMW
    ctx.font = 'bold 6px monospace';
    ctx.fillStyle = '#fde68a';
    ctx.fillText('KANAŁ', 722, 858);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('CZYSTA WODA', 758, 1062);
    ctx.fillStyle = '#fca5a5';
    ctx.fillText('WJAZD', 866, 1070);

    // Oznaczenia podszybia Szybu S
    ctx.fillStyle = '#fef08a';
    ctx.fillText('SYG.', 873, 361);
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText('POZ. -600', 760, 361);

    // Czytelne kierunkowe tabliczki ruchu na szybie S (góra/lewo = PUSTE, dół = NOWE)
    ctx.fillStyle = '#1f1512';
    ctx.fillRect(736, 224, 38, 11);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(736, 224, 38, 11);
    ctx.fillStyle = '#fde68a';
    ctx.fillText('PUSTE ↓', 755, 230);

    ctx.fillStyle = '#1f1512';
    ctx.fillRect(830, 502, 36, 11);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(830, 502, 36, 11);
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('NOWE ↓', 848, 508);
  }

  private drawSwitchBadges(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    for (const def of SWITCH_DEFS) {
      const sw = engine.switches[def.id];
      const n = getNode(def.nodeId);
      const hover = this.hoverHit.kind === 'switch' && this.hoverHit.id === def.id;

      const isNumberedSwitch =
        def.id === 'sw_s_1' ||
        def.id === 'sw_s_2' ||
        def.id === 'sw_s_3' ||
        def.id === 'sw_s_4' ||
        def.id === 'sw_5' ||
        def.id === 'sw_6' ||
        def.id === 'sw_7' ||
        def.id === 'sw_9' ||
        def.id === 'sw_10' ||
        def.id === 'sw_11' ||
        def.id === 'sw_12' ||
        def.id === 'sw_13' ||
        def.id === 'sw_14' ||
        def.id === 'sw_15' ||
        def.id === 'sw_15k' ||
        def.id === 'sw_m_left' ||
        def.id === 'sw_f_branch' ||
        def.id === 'sw_f_siding' ||
        def.id === 'sw_f_cross' ||
        def.id === 'sw_p_branch' ||
        def.id === 'sw_w_branch' ||
        def.id === 'sw_s_bypass_bot' ||
        def.id === 'sw_w_cross' ||
        def.id === 'sw_kp_lead' ||
        def.id === 'sw_w_merge' ||
        def.id === 'sw_p_return' ||
        def.id === 'sw_w_to_kmw' ||
        def.id === 'sw_kmw_merge' ||
        def.id === 'sw_kp_inner' ||
        def.id === 'sw_kp_outer';

      // Pokaż wskaźnik oporu dla ciężkich rozjazdów, numerację 1-15/F1/F2/R2 lub hover
      if (sw.resistance > 1 || sw.pullsDone > 0 || hover || isNumberedSwitch) {
        const text =
          sw.resistance > 1
            ? isNumberedSwitch
              ? `${def.label.split(' ')[0]} (${sw.pullsDone}/${sw.resistance})`
              : `${sw.pullsDone}/${sw.resistance}`
            : def.label.split(' ')[0];
        let ox = 0;
        let oy = -12;
        if (def.id === 'sw_s_4') {
          ox = -15;
          oy = 0;
        } else if (def.id.startsWith('sw_s_')) {
          ox = 15;
          oy = 0;
        } else if (def.id === 'sw_f_branch' || def.id === 'sw_f_siding') {
          ox = -18;
          oy = 0;
        } else if (def.id === 'sw_f_cross' || def.id === 'sw_m_left') {
          ox = 18;
          oy = 0;
        } else if (def.id === 'sw_15k') {
          ox = -6;
          oy = -11;
        } else if (def.id === 'sw_p_branch') {
          ox = -26;
          oy = 0;
        } else if (def.id === 'sw_w_branch' || def.id === 'sw_s_bypass_bot') {
          ox = 18;
          oy = 0;
        } else if (def.id === 'sw_w_cross') {
          ox = 28;
          oy = 0;
        } else if (def.id === 'sw_kp_lead') {
          ox = 18;
          oy = -6;
        } else if (def.id === 'sw_w_merge') {
          ox = -18;
          oy = 0;
        } else if (def.id === 'sw_p_return') {
          ox = -18;
          oy = 6;
        } else if (def.id === 'sw_w_to_kmw') {
          ox = -18;
          oy = 0;
        } else if (def.id === 'sw_kmw_merge') {
          ox = 18;
          oy = 0;
        } else if (def.id === 'sw_kp_inner' || def.id === 'sw_kp_outer') {
          ox = 0;
          oy = 14;
        } else if (def.id === 'sw_6' || def.id === 'sw_10' || def.id === 'sw_14' || def.id === 'sw_15') {
          ox = 0;
          oy = -11;
        } else if (
          def.id === 'sw_5' ||
          def.id === 'sw_7' ||
          def.id === 'sw_9' ||
          def.id === 'sw_11' ||
          def.id === 'sw_12' ||
          def.id === 'sw_13'
        ) {
          ox = 0;
          oy = 12;
        }
        const bx = Math.round(n.x + ox);
        const by = Math.round(n.y + oy);
        const w = text.length > 5 ? 40 : text.length > 3 ? 34 : 20;
        ctx.fillStyle = '#1f1512';
        ctx.fillRect(bx - w / 2, by - 5, w, 9);
        ctx.strokeStyle = sw.resistance > 1 ? '#fbbf24' : '#34d399';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(bx - w / 2, by - 5, w, 9);
        ctx.fillStyle = sw.resistance > 1 ? '#fef08a' : '#a7f3d0';
        ctx.fillText(text, bx, by + 2);
      }
    }
  }

  private drawHoverHint(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    if (this.hoverHit.kind === 'none' || !this.hoverHit.id) return;
    let label = '';
    let x = 0;
    let y = 0;

    if (this.hoverHit.kind === 'switch') {
      const def = SWITCH_DEFS.find((s) => s.id === this.hoverHit.id);
      if (!def) return;
      const sw = engine.switches[def.id];
      const n = getNode(def.nodeId);
      x = n.x;
      y = n.y + 18;
      const dustSuffix =
        sw.dust > 0
          ? ` · Pył ${Math.round(sw.dust)}%${sw.dust >= 35 ? ' — przedmuchaj!' : ''}`
          : '';
      label = sw.locked
        ? `${def.label}: zajęty kołami${dustSuffix}`
        : sw.resistance > 1
        ? `${def.label}: ciężki (${sw.pullsDone}/${sw.resistance}) — klikaj${dustSuffix}`
        : `${def.label}: przełóż${dustSuffix}`;
    } else if (this.hoverHit.kind === 'car') {
      const car = engine.cars.find((c) => c.id === this.hoverHit.id);
      if (!car) return;
      x = car.worldX;
      y = car.worldY - 15;
      label = `${car.code} ${CARGO_CATALOG[car.cargo].shortLabel} — ${
        car.coupledToLoco ? 'odczep' : 'podepnij'
      }`;
    } else if (this.hoverHit.kind === 'spill') {
      const sp = engine.spills.find((s) => s.id === this.hoverHit.id);
      if (!sp) return;
      x = sp.x;
      y = sp.y - 14;
      label = 'Rozsypany materiał — kliknij, aby zebrać';
    } else if (this.hoverHit.kind === 'gate') {
      if (this.hoverHit.id === 'kp_gate_1' || this.hoverHit.id === 'kp_gate_2') {
        const kpGate = this.hoverHit.id === 'kp_gate_1' ? KP_GATES.kp1 : KP_GATES.kp2;
        const open = engine.kpGateOpen[kpGate.id];
        x = (kpGate.x1 + kpGate.x2) / 2;
        y = kpGate.y - 16;
        label = open
          ? `${kpGate.label}: OTWARTA — kliknij, aby zamknąć`
          : `${kpGate.label}: ZAMKNIĘTA — kliknij, aby otworzyć`;
      } else {
        x = (SHAFT_GATE.x1 + SHAFT_GATE.x2) / 2;
        y = SHAFT_GATE.y - 16;
        label = engine.gateOpen
          ? 'Brama S (PUSTE): OTWARTA — szyb wydaje puste pojedynczo'
          : 'Brama S (PUSTE): ZAMKNIĘTA — kliknij lub czekaj na sygnalistę';
      }
    } else if (this.hoverHit.kind === 'crossing') {
      x = CROSSING_BARRIERS.signalX;
      y = CROSSING_BARRIERS.topY - 16;
      label = engine.crossingOpen
        ? 'Szlabany OTWARTE (czerwone dla aut) — kliknij, aby zamknąć'
        : 'Szlabany ZAMKNIĘTE (zielone dla aut) — wyślij konwojenta, aby otworzył';
    } else if (this.hoverHit.kind === 'operator') {
      x = engine.operator.x;
      y = engine.operator.y - 14;
      label = 'Operator LDS — kliknij chodnik, aby przeszedł, lub LDS, aby wsiadł';
    } else if (this.hoverHit.kind === 'loco_front' || this.hoverHit.kind === 'loco_rear') {
      const side = this.hoverHit.kind === 'loco_front' ? 'front' : 'rear';
      const sideLabel = side === 'front' ? 'przód' : 'tył';
      x = engine.loco.worldX;
      y = engine.loco.worldY - 18;
      if (!engine.operator.inLoco) {
        label = `LDS (${sideLabel}) — kliknij, aby operator wsiadł`;
      } else if (engine.operator.cabSide !== side) {
        label = `LDS (${sideLabel}) — kliknij, aby przesiadł się (szybciej w tę stronę)`;
      } else {
        label = `LDS (${sideLabel}) — kliknij, aby operator wysiadł`;
      }
    } else if (this.hoverHit.kind === 'air_point') {
      const ap = AIR_POINTS.find((a) => a.id === this.hoverHit.id);
      if (ap) {
        const maxDust = Math.max(0, ...ap.switchIds.map((sid) => engine.switches[sid]?.dust ?? 0));
        x = ap.x;
        y = ap.y - 16;
        label = `${ap.label} (maks. pył: ${Math.round(maxDust)}%) — kliknij, aby konwojent przedmuchał`;
      }
    } else if (this.hoverHit.kind === 'damaged_edge') {
      const e = getEdge(this.hoverHit.id);
      const mid = sampleEdge(e.id, e.length * 0.5);
      const cond = engine.trackConditions[e.id];
      const cost = Math.max(60, Math.round(e.repairCost * (cond === 'worn' ? 0.55 : 0.7)));
      x = mid.x;
      y = mid.y - 12;
      label = `${e.label || 'Uszkodzony tor'} — napraw (${cost} zł)`;
    }

    if (!label) return;
    ctx.font = 'bold 8px sans-serif';
    const w = ctx.measureText(label).width + 10;
    const rx = Math.max(4, Math.min(WORLD_W - w - 4, Math.round(x - w / 2)));
    const ry = Math.max(4, Math.min(WORLD_H - 16, Math.round(y)));
    ctx.fillStyle = 'rgba(31, 21, 18, 0.94)';
    ctx.fillRect(rx, ry, w, 13);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(rx, ry, w, 13);
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'left';
    ctx.fillText(label, rx + 5, ry + 7);
  }
}
