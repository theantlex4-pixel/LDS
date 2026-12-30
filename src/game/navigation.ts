import {
  BAKED_EDGES,
  CROSSING_BARRIERS,
  CROSSING_ROAD,
  KP_GATES,
  RZAPIE_GATE,
  SHAFT_GATE,
  WORLD_H,
  WORLD_W,
  ZONE_DEFS,
} from './data/mineMap';
import { Point } from './types';

const CELL = 8;
const GRID_W = Math.ceil(WORLD_W / CELL);
const GRID_H = Math.ceil(WORLD_H / CELL);

let walkGrid: Uint8Array | null = null;

function markRect(grid: Uint8Array, x0: number, y0: number, x1: number, y1: number): void {
  const gx0 = Math.max(0, Math.floor(x0 / CELL));
  const gy0 = Math.max(0, Math.floor(y0 / CELL));
  const gx1 = Math.min(GRID_W - 1, Math.floor(x1 / CELL));
  const gy1 = Math.min(GRID_H - 1, Math.floor(y1 / CELL));
  for (let gy = gy0; gy <= gy1; gy++) {
    const row = gy * GRID_W;
    for (let gx = gx0; gx <= gx1; gx++) {
      grid[row + gx] = 1;
    }
  }
}

function clearRect(grid: Uint8Array, x0: number, y0: number, x1: number, y1: number): void {
  const gx0 = Math.max(0, Math.floor(x0 / CELL));
  const gy0 = Math.max(0, Math.floor(y0 / CELL));
  const gx1 = Math.min(GRID_W - 1, Math.floor(x1 / CELL));
  const gy1 = Math.min(GRID_H - 1, Math.floor(y1 / CELL));
  for (let gy = gy0; gy <= gy1; gy++) {
    const row = gy * GRID_W;
    for (let gx = gx0; gx <= gx1; gx++) {
      grid[row + gx] = 0;
    }
  }
}

function markCircle(grid: Uint8Array, cx: number, cy: number, radius: number): void {
  const gx0 = Math.max(0, Math.floor((cx - radius) / CELL));
  const gy0 = Math.max(0, Math.floor((cy - radius) / CELL));
  const gx1 = Math.min(GRID_W - 1, Math.floor((cx + radius) / CELL));
  const gy1 = Math.min(GRID_H - 1, Math.floor((cy + radius) / CELL));
  const r2 = radius * radius;
  for (let gy = gy0; gy <= gy1; gy++) {
    const wy = gy * CELL + CELL * 0.5;
    const dy = wy - cy;
    const row = gy * GRID_W;
    for (let gx = gx0; gx <= gx1; gx++) {
      const wx = gx * CELL + CELL * 0.5;
      const dx = wx - cx;
      if (dx * dx + dy * dy <= r2) {
        grid[row + gx] = 1;
      }
    }
  }
}

function ensureGrid(): Uint8Array {
  if (walkGrid) return walkGrid;
  const grid = new Uint8Array(GRID_W * GRID_H);

  // 1. Carved track corridors (matches bgCanvas width 34px → radius ~16-17px beside tracks)
  for (const e of BAKED_EDGES) {
    for (let i = 0; i < e.samples.length; i++) {
      const p = e.samples[i];
      markCircle(grid, p.x, p.y, 17);
      if (i > 0) {
        const prev = e.samples[i - 1];
        const mx = (p.x + prev.x) * 0.5;
        const my = (p.y + prev.y) * 0.5;
        markCircle(grid, mx, my, 17);
      }
    }
  }

  // 2. All carved mine chambers (S, KP, W, F, P, M, KMW, Z)
  for (const z of ZONE_DEFS) {
    markRect(grid, z.x - 4, z.y - 4, z.x + z.w + 4, z.y + z.h + 4);
  }

  // 3. Zajezdnia plaza, break nook & walkway connecting track to depot entrance
  markRect(grid, 920, 854, 1068, 952);

  // 4. Compacted sand crossing road & K dump apron
  markRect(grid, 76, CROSSING_ROAD.y - 2, CROSSING_ROAD.x + CROSSING_ROAD.w + 4, CROSSING_ROAD.y + CROSSING_ROAD.h + 2);
  markRect(grid, 222, 156, 274, 326);

  // 5. Wydawka drive-in ramp & Czysta Woda basin apron
  markRect(grid, 658, 812, 692, 858);
  markRect(grid, 744, 1030, 796, 1058);

  // 6. Small access pockets around gates & crossing signal
  markRect(grid, SHAFT_GATE.x1 - 6, SHAFT_GATE.y - 8, SHAFT_GATE.x2 + 6, SHAFT_GATE.y + 8);
  markRect(grid, KP_GATES.kp1.x1 - 6, KP_GATES.kp1.y - 10, KP_GATES.kp2.x2 + 6, KP_GATES.kp2.y + 10);
  markCircle(grid, RZAPIE_GATE.x, RZAPIE_GATE.y, 16);
  markCircle(grid, CROSSING_BARRIERS.signalX, CROSSING_BARRIERS.signalY, 18);

  // 7. Szyb S podszybie side walkway (left of the compact 1-car shaft + north/south aprons around the shaft collar)
  markRect(grid, 738, 356, 782, 436);
  markRect(grid, 738, 356, 846, 369);
  markRect(grid, 738, 418, 846, 436);

  // 8. Block the mine shaft well, tubbing collar & cage deck — never walk through the middle of the shaft!
  clearRect(grid, 787, 371, 841, 415);

  walkGrid = grid;
  return grid;
}

export function isWalkable(x: number, y: number): boolean {
  const grid = ensureGrid();
  const gx = Math.floor(x / CELL);
  const gy = Math.floor(y / CELL);
  if (gx < 0 || gy < 0 || gx >= GRID_W || gy >= GRID_H) return false;
  return grid[gy * GRID_W + gx] === 1;
}

function cellCenter(gx: number, gy: number): Point {
  return { x: gx * CELL + CELL * 0.5, y: gy * CELL + CELL * 0.5 };
}

function findNearestWalkableCell(gx: number, gy: number, maxCells = 12): { gx: number; gy: number } | null {
  const grid = ensureGrid();
  const cx = Math.max(0, Math.min(GRID_W - 1, gx));
  const cy = Math.max(0, Math.min(GRID_H - 1, gy));
  if (grid[cy * GRID_W + cx] === 1) return { gx: cx, gy: cy };

  let best: { gx: number; gy: number } | null = null;
  let bestDist2 = Infinity;
  for (let r = 1; r <= maxCells; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= GRID_W || ny >= GRID_H) continue;
        if (grid[ny * GRID_W + nx] !== 1) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDist2) {
          bestDist2 = d2;
          best = { gx: nx, gy: ny };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

export function findNearestWalkable(x: number, y: number, maxRadiusPx = 96): Point {
  const gx = Math.floor(x / CELL);
  const gy = Math.floor(y / CELL);
  const c = findNearestWalkableCell(gx, gy, Math.ceil(maxRadiusPx / CELL));
  if (!c) return { x, y };
  return cellCenter(c.gx, c.gy);
}

/**
 * Finds an A* path strictly inside carved mine corridors (never crossing rock walls / ociosy).
 */
export function findCorridorPath(sx: number, sy: number, tx: number, ty: number): Point[] {
  const grid = ensureGrid();
  const startCell = findNearestWalkableCell(Math.floor(sx / CELL), Math.floor(sy / CELL), 10);
  const goalCell = findNearestWalkableCell(Math.floor(tx / CELL), Math.floor(ty / CELL), 12);
  if (!startCell || !goalCell) return [];

  const startIdx = startCell.gy * GRID_W + startCell.gx;
  const goalIdx = goalCell.gy * GRID_W + goalCell.gx;
  if (startIdx === goalIdx) {
    return [cellCenter(goalCell.gx, goalCell.gy)];
  }

  const size = GRID_W * GRID_H;
  const gScore = new Float32Array(size);
  gScore.fill(1e9);
  const fScore = new Float32Array(size);
  fScore.fill(1e9);
  const cameFrom = new Int32Array(size);
  cameFrom.fill(-1);
  const inOpen = new Uint8Array(size);
  const closed = new Uint8Array(size);

  const heap: number[] = [];
  const heapPush = (idx: number) => {
    heap.push(idx);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fScore[heap[p]] <= fScore[heap[i]]) break;
      const tmp = heap[p];
      heap[p] = heap[i];
      heap[i] = tmp;
      i = p;
    }
  };
  const heapPop = (): number => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < heap.length && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l;
        if (r < heap.length && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r;
        if (smallest === i) break;
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  const heuristic = (gx: number, gy: number) => {
    const dx = Math.abs(gx - goalCell.gx);
    const dy = Math.abs(gy - goalCell.gy);
    return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
  };

  gScore[startIdx] = 0;
  fScore[startIdx] = heuristic(startCell.gx, startCell.gy);
  heapPush(startIdx);
  inOpen[startIdx] = 1;

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [-1, 1, 1.414],
    [1, -1, 1.414],
    [-1, -1, 1.414],
  ];

  let found = false;
  let expansions = 0;
  while (heap.length > 0 && expansions < 6500) {
    expansions++;
    const current = heapPop();
    inOpen[current] = 0;
    if (current === goalIdx) {
      found = true;
      break;
    }
    closed[current] = 1;

    const cx = current % GRID_W;
    const cy = (current / GRID_W) | 0;

    for (let d = 0; d < dirs.length; d++) {
      const dx = dirs[d][0];
      const dy = dirs[d][1];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= GRID_W || ny >= GRID_H) continue;
      const nIdx = ny * GRID_W + nx;
      if (closed[nIdx] || grid[nIdx] !== 1) continue;
      // Prevent diagonal corner cutting through rock walls (ociosy)
      if (dx !== 0 && dy !== 0) {
        if (grid[cy * GRID_W + nx] !== 1 || grid[ny * GRID_W + cx] !== 1) continue;
      }

      const tentative = gScore[current] + dirs[d][2];
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentative;
        fScore[nIdx] = tentative + heuristic(nx, ny);
        if (!inOpen[nIdx]) {
          heapPush(nIdx);
          inOpen[nIdx] = 1;
        }
      }
    }
  }

  if (!found) return [];

  // Reconstruct cell path and keep corner/turn waypoints (light thinning)
  const raw: Point[] = [];
  let cur = goalIdx;
  while (cur !== -1 && cur !== startIdx) {
    const gx = cur % GRID_W;
    const gy = (cur / GRID_W) | 0;
    raw.push(cellCenter(gx, gy));
    cur = cameFrom[cur];
  }
  raw.reverse();

  // Thin collinear intermediate points
  const out: Point[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (i === 0 || i === raw.length - 1) {
      out.push(raw[i]);
      continue;
    }
    const prev = out[out.length - 1];
    const curr = raw[i];
    const next = raw[i + 1];
    const cross = Math.abs((curr.x - prev.x) * (next.y - curr.y) - (curr.y - prev.y) * (next.x - curr.x));
    if (cross > 0.1) out.push(curr);
  }
  return out;
}
