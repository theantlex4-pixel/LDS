import { CARGO_CATALOG } from './data/cargoCatalog';
import {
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

export interface CameraState {
  x: number; // world center X
  y: number; // world center Y
  zoom: number;
}

export interface HitResult {
  kind: 'switch' | 'car' | 'spill' | 'damaged_edge' | 'gate' | 'crossing' | 'loco_front' | 'loco_rear' | 'operator' | 'none';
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

  constructor() {
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = WORLD_W;
    this.bgCanvas.height = WORLD_H;

    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.width = WORLD_W;
    this.lightCanvas.height = WORLD_H;

    this.bakeStaticWorld();
    this.initDust();
  }

  private initDust(): void {
    for (let i = 0; i < 42; i++) {
      this.dust.push({
        x: Math.random() * WORLD_W,
        y: Math.random() * WORLD_H,
        vx: (Math.random() - 0.5) * 4,
        vy: (Math.random() - 0.5) * 3,
        alpha: 0.15 + Math.random() * 0.35,
      });
    }
  }

  public setHover(hit: HitResult): void {
    this.hoverHit = hit;
  }

  private bakeStaticWorld(): void {
    const ctx = this.bgCanvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    // 1. Ciepła, ręcznie stylizowana skała kopalniana (klimat Stardew Valley Mines)
    ctx.fillStyle = '#241b1a';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Deterministyczna faktura warstwowych skał i ociosów
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Poziome warstwy geologiczne (klify / łupki) dające głębię
    const bandColors = ['#291f1d', '#211918', '#2d221f', '#1e1616', '#261c1b'];
    for (let y = 0; y < WORLD_H; y += 24) {
      ctx.fillStyle = bandColors[Math.floor(y / 24) % bandColors.length];
      ctx.fillRect(0, y, WORLD_W, 24);
      // Ciemniejsza szczelina na granicy warstwy
      ctx.fillStyle = '#181111';
      for (let x = 0; x < WORLD_W; x += 8) {
        const j = rand() > 0.65 ? 1 : 0;
        if (rand() > 0.25) {
          ctx.fillRect(x, y + j, 8, 1);
        }
      }
      // Delikatny ciepły brzeg nad szczeliną (pixel bevel)
      ctx.fillStyle = '#382a26';
      for (let x = 0; x < WORLD_W; x += 12) {
        if (rand() > 0.45) {
          ctx.fillRect(x, y + 2, 6, 1);
        }
      }
    }

    // Drobne głazy, pęknięcia i subtelne błyski rudy (miedź, kwarc, złoto, ametyst)
    for (let y = 0; y < WORLD_H; y += 8) {
      for (let x = 0; x < WORLD_W; x += 8) {
        const v = rand();
        if (v > 0.87) {
          // Mały zaokrąglony pikselowy kamień / wybrzuszenie skały
          ctx.fillStyle = '#191212';
          ctx.fillRect(x + 1, y + 2, 5, 4);
          ctx.fillStyle = '#3b2d28';
          ctx.fillRect(x, y + 1, 5, 3);
          ctx.fillStyle = '#4e3c34';
          ctx.fillRect(x + 1, y + 1, 2, 1);
        } else if (v < 0.09) {
          ctx.fillStyle = '#191212';
          ctx.fillRect(x + 1, y + 2, 4, 2);
          ctx.fillRect(x + 3, y + 4, 2, 1);
        } else if (v > 0.858 && v <= 0.87) {
          // Drobna żyłka rudy / minerału (akcent Stardew Valley)
          const oreRoll = rand();
          const oreColor =
            oreRoll > 0.65 ? '#c87843' : oreRoll > 0.35 ? '#94a3b8' : oreRoll > 0.14 ? '#d9a441' : '#8b6bb0';
          ctx.fillStyle = '#171010';
          ctx.fillRect(x, y, 4, 3);
          ctx.fillStyle = oreColor;
          ctx.fillRect(x + 1, y + 1, 2, 1);
        }
      }
    }

    // 2. Wydrążone korytarze (chodniki) wzdłuż wszystkich torów — wyraźne ociosy z ciepłym brzegiem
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
    strokeAllEdges('#120c0c', 38); // ciemny pikselowy kontur ociosu
    strokeAllEdges('#584135', 35); // ciepła skalna półka / obramowanie
    strokeAllEdges('#30231e', 31); // głęboki cień u podstawy ściany
    strokeAllEdges('#4b3a2f', 27); // ubita, ciepła ziemia w chodniku

    // Płaskie kamienie i ciepłe plamki ziemi na dnie korytarzy
    for (const e of BAKED_EDGES) {
      for (let d = 6; d < e.length - 6; d += 9) {
        if (rand() < 0.45) continue;
        const s = sampleEdge(e.id, d);
        const side = (rand() - 0.5) * 16;
        const px = Math.round(s.x + Math.cos(s.angle + Math.PI / 2) * side);
        const py = Math.round(s.y + Math.sin(s.angle + Math.PI / 2) * side);
        const tone = rand();
        ctx.fillStyle = tone > 0.62 ? '#614c3c' : tone > 0.28 ? '#3d2f26' : '#6c5a4c';
        ctx.fillRect(px - 1, py - 1, rand() > 0.5 ? 3 : 2, 2);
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

    // Wydrążone komory pod strefy — ciepłe kamienne obramowanie z wyraźnym konturem
    for (const z of ZONE_DEFS) {
      ctx.fillStyle = '#140e0d';
      ctx.fillRect(z.x - 6, z.y - 6, z.w + 12, z.h + 12);
      ctx.fillStyle = '#5a4337';
      ctx.fillRect(z.x - 4, z.y - 4, z.w + 8, z.h + 8);
      ctx.fillStyle = '#332620';
      ctx.fillRect(z.x - 2, z.y - 2, z.w + 4, z.h + 4);
      ctx.fillStyle = '#46372d';
      ctx.fillRect(z.x, z.y, z.w, z.h);
      // Delikatne ciepłe kamienie posadzki w komorze
      for (let fy = z.y + 4; fy < z.y + z.h - 4; fy += 10) {
        for (let fx = z.x + 4; fx < z.x + z.w - 4; fx += 12) {
          if (rand() > 0.55) {
            ctx.fillStyle = rand() > 0.5 ? '#554336' : '#3b2e26';
            ctx.fillRect(fx, fy, 6, 3);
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
      ctx.restore();
    };

    // Ciepłe skalisto-ziemiste pobocze wyrobiska wokół piaskowej drogi i placu przy K (Stardew ochre dirt)
    drawSandRoadShapes(56, '#18110e');
    ctx.fillStyle = '#18110e';
    ctx.fillRect(220, 152, 58, 134);

    // Zewnętrzna ciemniejsza warstwa ubitej ziemi
    drawSandRoadShapes(50, '#4c3827');
    ctx.fillStyle = '#4c3827';
    ctx.fillRect(222, 156, 54, 126);

    // Główna nawierzchnia z ciepłego złocisto-ochrowego piachu / żwiru
    drawSandRoadShapes(44, '#73553a');
    ctx.fillStyle = '#73553a';
    ctx.fillRect(223, 159, 51, 120);

    // Plac manewrowy dla ładowarki przed otwartym zsypem po prawej stronie K
    ctx.fillStyle = '#846244';
    ctx.fillRect(223, 174, 48, 92);

    // Nierówna faktura piachu i kamyków (deterministycznie)
    const isOnSandRoad = (px: number, py: number): boolean => {
      if (px >= 60 && px <= r.x + r.w && py >= 300 && py <= 344) return true;
      if (px >= 223 && px <= 273 && py >= 159 && py <= 302) return true;
      if (px >= 198 && px <= 304 && py >= 272 && py <= 344) {
        const dx = Math.abs(248 - px);
        const dy = Math.max(0, 300 - py);
        if (dx <= 50 && dy <= 28) return true;
      }
      return false;
    };
    const sandTones = ['#8c6a4a', '#5d442e', '#9e7c58', '#4f3a27', '#b2936c'];
    for (let py = 156; py <= 346; py += 2) {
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

    // Subtelne ciemniejsze koleiny po kołach: prosto na oddział i w skręt pod K
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(54, 37, 23, 0.45)';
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
    const fadeGrad = ctx.createLinearGradient(54, 0, 128, 0);
    fadeGrad.addColorStop(0, 'rgba(33, 24, 23, 1)');
    fadeGrad.addColorStop(0.55, 'rgba(33, 24, 23, 0.65)');
    fadeGrad.addColorStop(1, 'rgba(33, 24, 23, 0)');
    ctx.fillStyle = fadeGrad;
    ctx.fillRect(52, 292, 78, 60);
    // Rozsypane końcowe grudki przy urwaniu drogi
    for (let i = 0; i < 22; i++) {
      const fx = 66 + Math.floor(rand() * 44);
      const fy = 298 + Math.floor(rand() * 48);
      ctx.fillStyle = rand() > 0.5 ? '#4c3827' : '#2c2018';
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

    // 4. Ciepły tłuczeń / żwir (podsypka) pod torami
    for (const e of BAKED_EDGES) {
      ctx.beginPath();
      e.samples.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = '#2d2522';
      ctx.lineWidth = 14;
      ctx.stroke();
    }
    // Kamyczki tłucznia wzdłuż podsypki
    for (const e of BAKED_EDGES) {
      for (let d = 3; d < e.length; d += 5) {
        if (rand() < 0.5) continue;
        const s = sampleEdge(e.id, d);
        const side = (rand() > 0.5 ? 1 : -1) * (5 + rand() * 2);
        ctx.fillStyle = rand() > 0.5 ? '#594c44' : '#211a17';
        ctx.fillRect(
          Math.round(s.x + Math.cos(s.angle + Math.PI / 2) * side),
          Math.round(s.y + Math.sin(s.angle + Math.PI / 2) * side),
          1,
          1
        );
      }
    }

    // 5. Drewniane podkłady cedrowe z jasną krawędzią i gwoździami szynowymi
    for (const e of BAKED_EDGES) {
      for (let d = 2; d < e.length; d += 6) {
        const s = sampleEdge(e.id, d);
        const nx = Math.cos(s.angle + Math.PI / 2) * 5.8;
        const ny = Math.sin(s.angle + Math.PI / 2) * 5.8;
        // Cień podkładu
        ctx.strokeStyle = '#241811';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(Math.round(s.x - nx), Math.round(s.y - ny + 0.8));
        ctx.lineTo(Math.round(s.x + nx), Math.round(s.y + ny + 0.8));
        ctx.stroke();
        // Główna belka drewniana
        ctx.strokeStyle = '#6c472c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(Math.round(s.x - nx), Math.round(s.y - ny));
        ctx.lineTo(Math.round(s.x + nx), Math.round(s.y + ny));
        ctx.stroke();
        // Ciepły refleks drewna
        ctx.strokeStyle = '#8b5e3b';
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
        traceRail(0.6, '#1e1715', 2.2);
        traceRail(0, '#8d99a6', 1.4);
        traceRail(-0.2, '#e2e8ef', 0.65);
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

    // Prawa podpora suwnicy nad torem K
    ctx.fillStyle = '#18110e';
    ctx.fillRect(196, 159, 6, 10);
    ctx.fillStyle = '#7a685c';
    ctx.fillRect(197, 160, 4, 8);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(198, 161, 2, 2);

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
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(975.5, 889.5, 91, 63);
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
    if (Math.hypot(lx, ly) <= 16) {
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
    // Tło poza mapą (ciepła ciemna skała / espresso)
    ctx.fillStyle = '#140f10';
    ctx.fillRect(0, 0, viewW, viewH);

    const shakeX = engine.shakeAmount > 0 ? (Math.random() - 0.5) * engine.shakeAmount * 2 : 0;
    const shakeY = engine.shakeAmount > 0 ? (Math.random() - 0.5) * engine.shakeAmount * 2 : 0;

    ctx.save();
    ctx.translate(Math.round(viewW / 2 + shakeX), Math.round(viewH / 2 + shakeY));
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-Math.round(cam.x), -Math.round(cam.y));
    ctx.imageSmoothingEnabled = false;

    // 1. Statyczna mapa pikselowa
    ctx.drawImage(this.bgCanvas, 0, 0);

    // 2. Odcinki uszkodzone / zużyte (wyrwy w torowisku!)
    this.drawTrackConditions(ctx, engine);

    // 3. Maszyna na wywrocie W (jeśli aktywna)
    if (engine.wywrotMachine.active) {
      this.drawWywrotMachine(ctx, engine);
    }

    // 4. Rozsypane ładunki
    this.drawSpills(ctx, engine);

    // 5. Podświetlenie ułożonych dróg na rozjazdach + same zwrotnice + bramy S/KP, kołowrót i szlabany
    this.drawSwitches(ctx, engine);
    this.drawShaftGateAndWinch(ctx, engine);
    this.drawKpGates(ctx, engine);
    this.drawCrossingBarriersAndSignal(ctx, engine);

    // 6. Wagony / cysterny / kontenery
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

    // Miękki uziemiony cień pod wagonem
    ctx.fillStyle = 'rgba(20, 12, 10, 0.45)';
    ctx.fillRect(-10, -4, 21, 11);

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
  }

  private drawLocomotive(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const l = engine.loco;
    ctx.save();
    ctx.translate(Math.round(l.worldX), Math.round(l.worldY));
    ctx.rotate(l.angle);

    // Miękki cień
    ctx.fillStyle = 'rgba(20, 12, 10, 0.5)';
    ctx.fillRect(-13, -5, 27, 13);

    // Wyraźny ciemny kontur całej lokomotywy
    ctx.fillStyle = '#18110e';
    ctx.fillRect(-15, -6, 30, 12);
    ctx.fillRect(-13, -7, 26, 14);

    // Zderzaki żeliwne
    ctx.fillStyle = '#3d332f';
    ctx.fillRect(-14, -5, 2, 10);
    ctx.fillRect(12, -5, 2, 10);

    // Rama podwozia
    ctx.fillStyle = '#29211d';
    ctx.fillRect(-12, -6, 24, 12);

    // Ciepła żółto-bursztynowa karoseria LDS (Stardew palette!)
    ctx.fillStyle = '#b45309';
    ctx.fillRect(-11, -5, 22, 10);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(-10, -4, 20, 8);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-10, -4, 20, 2);

    const inFront = engine.operator.inLoco && engine.operator.cabSide === 'front';
    const inRear = engine.operator.inLoco && engine.operator.cabSide === 'rear';

    // Tylna kabina
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-10, -4, 6, 8);
    ctx.fillStyle = inRear ? '#fde68a' : '#26323e';
    ctx.fillRect(-9, -3, 4, 6);
    if (inRear) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-8, -1, 2, 2);
    }

    // Kratka silnika w środku z nitami
    ctx.fillStyle = '#4e423d';
    ctx.fillRect(-3, -3, 6, 6);
    ctx.fillStyle = '#18110e';
    ctx.fillRect(-2, -2, 4, 1);
    ctx.fillRect(-2, 1, 4, 1);
    ctx.fillStyle = '#9b8d84';
    ctx.fillRect(-3, -3, 1, 1);
    ctx.fillRect(2, -3, 1, 1);
    ctx.fillRect(-3, 2, 1, 1);
    ctx.fillRect(2, 2, 1, 1);

    // Przednia kabina
    ctx.fillStyle = '#facc15';
    ctx.fillRect(4, -4, 6, 8);
    ctx.fillStyle = inFront ? '#fde68a' : '#26323e';
    ctx.fillRect(5, -3, 4, 6);
    if (inFront) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(6, -1, 2, 2);
    }

    // Obwódka hover przy wsiadaniu / zmianie kabiny
    if (this.hoverHit.kind === 'loco_front' || this.hoverHit.kind === 'loco_rear') {
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1.2;
      if (this.hoverHit.kind === 'loco_front') {
        ctx.strokeRect(2, -6, 11, 12);
      } else {
        ctx.strokeRect(-13, -6, 11, 12);
      }
    }

    // Reflektory przód (ciepłe kremowe) i tył (rubinowe)
    const headOn = l.headlightOn && engine.operator.inLoco;
    const frontWhite = headOn && engine.operator.cabSide === 'front';
    const rearWhite = headOn && engine.operator.cabSide === 'rear';
    ctx.fillStyle = frontWhite ? '#fef9c3' : '#ef4444';
    ctx.fillRect(11, -4, 2, 2);
    ctx.fillRect(11, 2, 2, 2);

    ctx.fillStyle = rearWhite ? '#fef9c3' : '#ef4444';
    ctx.fillRect(-13, -4, 2, 2);
    ctx.fillRect(-13, 2, 2, 2);

    ctx.restore();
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
    // Kierunek patrzenia (4-kierunkowy ¾ top-down zamiast rozmazanego obrotu)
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
    const legL = moving ? Math.round(step * 2) : 0;
    const legR = moving ? Math.round(-step * 2) : 0;
    const bob = moving ? -Math.abs(Math.round(Math.sin(walkPhase) * 1.4)) : Math.round(Math.sin(time * 2.4) * 0.4);
    const armSwing = working ? Math.round(Math.sin(time * 14) * 2) : moving ? Math.round(step * 1.8) : 0;

    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));

    // Miękki owalny cień pod butami
    ctx.fillStyle = 'rgba(12, 8, 7, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0, 6, 6, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Lekka poświata z lampy czołowej w kierunku patrzenia
    const glowDx = facing === 'right' ? 9 : facing === 'left' ? -9 : 0;
    const glowDy = facing === 'down' ? 7 : facing === 'up' ? -10 : -2;
    const grad = ctx.createRadialGradient(glowDx * 0.4, glowDy * 0.4 - 4, 1, glowDx, glowDy - 3, 14);
    grad.addColorStop(0, palette.lampGlow);
    grad.addColorStop(1, 'rgba(255, 240, 180, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(glowDx, glowDy - 3, 14, 0, Math.PI * 2);
    ctx.fill();

    // Podniesienie ciała (krok / oddech)
    ctx.translate(0, bob);

    // === BUTY I NOGI ===
    // Kontur nóg
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(-4, 1 + Math.min(0, legL), 4, 6 + Math.max(0, legL));
    ctx.fillRect(0, 1 + Math.min(0, legR), 4, 6 + Math.max(0, legR));
    // Spodnie robocze
    ctx.fillStyle = palette.pants;
    ctx.fillRect(-3, 1 + legL * 0.5, 2, 3);
    ctx.fillRect(1, 1 + legR * 0.5, 2, 3);
    // Gumowce / buty górnicze z noskiem
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(-3, 4 + Math.max(-1, legL), 3, 2);
    ctx.fillRect(0, 4 + Math.max(-1, legR), 3, 2);
    ctx.fillStyle = '#475569';
    ctx.fillRect(-3, 4 + Math.max(-1, legL), 1, 1);
    ctx.fillRect(1, 4 + Math.max(-1, legR), 1, 1);

    // === TUŁÓW I KAMIZELKA / KOMBINEZON ===
    // Ciemny kontur korpusu
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(-6, -6, 12, 9);

    // Ręce / ramiona (z rękawicami roboczymi)
    ctx.fillStyle = palette.suitDark;
    ctx.fillRect(-6, -5 + armSwing, 2, 5);
    ctx.fillRect(4, -5 - armSwing, 2, 5);
    // Rękawice
    ctx.fillStyle = '#334155';
    ctx.fillRect(-6, -1 + armSwing, 2, 2);
    ctx.fillRect(4, -1 - armSwing, 2, 2);

    // Główny korpus
    ctx.fillStyle = palette.suitMain;
    ctx.fillRect(-4, -5, 8, 7);
    // Rozjaśnienie na barkach
    ctx.fillStyle = palette.suitLight;
    ctx.fillRect(-4, -5, 8, 2);

    // Pasy odblaskowe (H-shaped jak w prawdziwej kamizelce / kombinezonie górniczym)
    ctx.fillStyle = palette.stripe;
    ctx.fillRect(-4, -1, 8, 1); // pas poziomy
    ctx.fillRect(-3, -4, 1, 4); // szelka lewa
    ctx.fillRect(2, -4, 1, 4);  // szelka prawa

    // Pas górniczy z pochłaniaczem (aparat ucieczkowy + bateria lampy na biodrze)
    ctx.fillStyle = '#1e1b18';
    ctx.fillRect(-4, 1, 8, 1);
    ctx.fillStyle = '#94a3b8';
    if (facing === 'up') {
      // Widoczny pochłaniacz na plecach / pasie
      ctx.fillRect(-3, 0, 3, 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(1, 0, 2, 2);
    } else if (facing === 'right') {
      ctx.fillRect(-4, 0, 2, 2);
    } else if (facing === 'left') {
      ctx.fillRect(2, 0, 2, 2);
    } else {
      ctx.fillRect(-1, 1, 2, 1); // klamra pasa
    }

    // Narzędzie w ręce podczas naprawy / pracy
    if (working) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(5, -3 - armSwing, 3, 1);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(7, -4 - armSwing, 2, 3);
    }

    // === GŁOWA I TWARZ ===
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(-5, -13, 10, 8);

    // Skóra twarzy (widoczna z przodu i lekko z boku)
    if (facing !== 'up') {
      ctx.fillStyle = '#f1c29b';
      ctx.fillRect(-3, -9, 6, 4);
      ctx.fillStyle = '#d99b72';
      ctx.fillRect(-3, -6, 6, 1); // cień pod brodą

      // Oczy
      ctx.fillStyle = '#140e0c';
      if (facing === 'down') {
        ctx.fillRect(-2, -8, 1, 1);
        ctx.fillRect(1, -8, 1, 1);
      } else if (facing === 'right') {
        ctx.fillRect(1, -8, 1, 1);
      } else if (facing === 'left') {
        ctx.fillRect(-2, -8, 1, 1);
      }
    } else {
      // Tył głowy / kark
      ctx.fillStyle = '#5c4033';
      ctx.fillRect(-3, -9, 6, 3);
    }

    // === HEŁM GÓRNICZY 3D Z LAMPĄ CZOŁOWĄ ===
    // Kontur daszka i kopuły
    ctx.fillStyle = '#140e0c';
    ctx.fillRect(-5, -14, 10, 6);
    ctx.fillRect(-4, -15, 8, 2);

    // Ciemna dolna krawędź hełmu
    ctx.fillStyle = palette.helmetDark;
    ctx.fillRect(-4, -10, 8, 2);
    // Główna kopuła hełmu
    ctx.fillStyle = palette.helmetMain;
    ctx.fillRect(-4, -13, 8, 4);
    ctx.fillRect(-3, -14, 6, 2);
    // Połysk na górze kopuły (pixel highlight)
    ctx.fillStyle = palette.helmetHighlight;
    ctx.fillRect(-2, -13, 3, 2);

    // Daszek hełmu + lampa czołowa skierowana w stronę patrzenia
    if (facing === 'down') {
      ctx.fillStyle = palette.helmetDark;
      ctx.fillRect(-4, -9, 8, 1);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-1, -12, 2, 2);
      ctx.fillStyle = palette.lampCore;
      ctx.fillRect(-1, -11, 2, 2);
    } else if (facing === 'right') {
      ctx.fillStyle = palette.helmetDark;
      ctx.fillRect(3, -10, 3, 1);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(3, -12, 2, 2);
      ctx.fillStyle = palette.lampCore;
      ctx.fillRect(4, -12, 2, 2);
    } else if (facing === 'left') {
      ctx.fillStyle = palette.helmetDark;
      ctx.fillRect(-6, -10, 3, 1);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-5, -12, 2, 2);
      ctx.fillStyle = palette.lampCore;
      ctx.fillRect(-6, -12, 2, 2);
    } else {
      // Tył hełmu — pasek odblaskowy
      ctx.fillStyle = palette.stripe;
      ctx.fillRect(-3, -11, 6, 1);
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
      helmetDark: '#ca8a04',
      helmetMain: '#facc15',
      helmetHighlight: '#fef9c3',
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
      helmetDark: '#cbd5e1',
      helmetMain: '#f8fafc',
      helmetHighlight: '#ffffff',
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
    const wx = 712;
    const wy = 810;
    const blink = Math.floor(engine.time * 4) % 2 === 0;

    ctx.fillStyle = '#18110e';
    ctx.fillRect(wx - 19, wy - 8, 20, 16);
    ctx.fillStyle = '#92400e';
    ctx.fillRect(wx - 18, wy - 7, 18, 14);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(wx - 16, wy - 5, 14, 10);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(wx - 16, wy - 5, 14, 2);
    // Kogut ostrzegawczy
    ctx.fillStyle = blink ? '#fef08a' : '#b45309';
    ctx.fillRect(wx - 10, wy - 2, 4, 4);

    if (engine.wywrotMachine.progress > 0) {
      ctx.fillStyle = '#1a1312';
      ctx.fillRect(wx - 18, wy - 14, 20, 4);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(wx - 17, wy - 13, Math.round(18 * (engine.wywrotMachine.progress / 100)), 2);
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
      const t = 1 - p.life / p.maxLife;
      ctx.globalAlpha = Math.max(0, t * (p.kind === 'smoke' ? 0.45 : 0.95));
      ctx.fillStyle = p.color;
      const sz = Math.max(1, Math.round(p.size));
      ctx.fillRect(Math.round(p.x - sz / 2), Math.round(p.y - sz / 2), sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  private renderLightingLayer(ctx: CanvasRenderingContext2D, engine: MineGameEngine): void {
    const lctx = this.lightCanvas.getContext('2d');
    if (!lctx) return;

    // 1. Przytulny ciepły półmrok kopalni (klimat Stardew Valley — śliwkowo-brązowy zmierzch zamiast zimnej czerni)
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, WORLD_W, WORLD_H);
    lctx.fillStyle = 'rgba(26, 18, 20, 0.48)';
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

    // 5. Ciepła miodowa poświata żarówek (klimat latarni w kopalni Stardew Valley)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const lamp of LAMP_DEFS) {
      if (lamp.upgradeable && !engine.progress.unlockedLamps.includes(lamp.id)) continue;
      const g = ctx.createRadialGradient(lamp.x, lamp.y, 2, lamp.x, lamp.y, lamp.radius * 0.78);
      g.addColorStop(0, `${lamp.color}36`);
      g.addColorStop(0.5, 'rgba(255, 206, 112, 0.08)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, lamp.radius * 0.78, 0, Math.PI * 2);
      ctx.fill();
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
      const nearLoco = Math.hypot(d.x - engine.loco.worldX, d.y - engine.loco.worldY) < 120;
      const shimmer = 0.55 + Math.sin(engine.time * 1.8 + d.x * 0.1) * 0.45;
      ctx.fillStyle = nearLoco ? '#fef08a' : '#ffd580';
      ctx.globalAlpha = (nearLoco ? d.alpha * 1.15 : d.alpha * 0.52) * shimmer;
      ctx.fillRect(Math.round(d.x), Math.round(d.y), nearLoco ? 2 : 1, nearLoco ? 2 : 1);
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

    // Tabliczka R (Rząpie) za rozjazdem 7 i bramą
    ctx.fillStyle = '#1f1512';
    ctx.fillRect(730, 146, 22, 16);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1;
    ctx.strokeRect(730, 146, 22, 16);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('R', 741, 154.5);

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
      label = sw.locked
        ? `${def.label}: zajęty kołami`
        : sw.resistance > 1
        ? `${def.label}: ciężki (${sw.pullsDone}/${sw.resistance}) — klikaj`
        : `${def.label}: przełóż`;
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
