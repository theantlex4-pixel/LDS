import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Crosshair,
  Layers,
  Maximize2,
  Palette,
  Pause,
  Phone,
  Play,
  Volume2,
  VolumeX,
  Wind,
  Wrench,
} from 'lucide-react';
import { DispatchPanel } from './components/DispatchPanel';
import { DriverDesk } from './components/DriverDesk';
import { MachineLogbookModal } from './components/MachineLogbookModal';
import { MaterialLogbookModal } from './components/MaterialLogbookModal';
import { PhoneModal } from './components/PhoneModal';
import { WorkshopModal } from './components/WorkshopModal';
import { MAP_BUILD_MODE } from './game/data/mineMap';
import { MineGameEngine } from './game/engine';
import { CameraState, IsometricMineRenderer } from './game/isoRenderer';
import { GraphicStyle, MinePixelRenderer } from './game/renderer';
import { HudSnapshot } from './game/types';

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MineGameEngine | null>(null);
  const isoRendererRef = useRef<IsometricMineRenderer | null>(null);
  const flatRendererRef = useRef<MinePixelRenderer | null>(null);
  const viewModeRef = useRef<'ISO' | '2D'>('2D');
  const cameraRef = useRef<CameraState>({ x: 548, y: 550, zoom: 1 });
  const followLocoRef = useRef<boolean>(false);
  const dragRef = useRef<{ active: boolean; moved: boolean; lx: number; ly: number }>({
    active: false,
    moved: false,
    lx: 0,
    ly: 0,
  });

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [materialBookOpen, setMaterialBookOpen] = useState(false);
  const [followLoco, setFollowLoco] = useState(false);
  const [viewMode, setViewMode] = useState<'ISO' | '2D'>('2D');
  const [graphicStyle, setGraphicStyle] = useState<GraphicStyle>('INDUSTRIAL');

  const getActiveRenderer = () =>
    viewModeRef.current === 'ISO' ? isoRendererRef.current : flatRendererRef.current;

  // Inicjalizacja silnika oraz OBU rendererów (Izometria PNG + klasyczny 2D z góry)
  useEffect(() => {
    const engine = new MineGameEngine((snap) => setHud(snap));
    const isoRenderer = new IsometricMineRenderer();
    const flatRenderer = new MinePixelRenderer();
    engineRef.current = engine;
    isoRendererRef.current = isoRenderer;
    flatRendererRef.current = flatRenderer;
    setHud(engine.getHudSnapshot());

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      if (viewModeRef.current === 'ISO' && followLocoRef.current) {
        const target = isoRenderer.getLocoCameraTarget(engine);
        cameraRef.current = { x: target.x, y: target.y, zoom: 1.65 };
      } else if (viewModeRef.current === 'ISO') {
        cameraRef.current = isoRenderer.fitCamera(rect.width, rect.height);
      } else {
        cameraRef.current = flatRenderer.fitCamera(rect.width, rect.height);
      }
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;
    let lastTs = performance.now();
    const loop = (ts: number) => {
      const dt = Math.min(0.1, (ts - lastTs) / 1000);
      lastTs = ts;
      engine.tick(dt);

      if (followLocoRef.current) {
        const target =
          viewModeRef.current === 'ISO'
            ? isoRenderer.getLocoCameraTarget(engine)
            : { x: engine.loco.worldX, y: engine.loco.worldY };
        const lerp = Math.min(1, dt * 6);
        cameraRef.current.x += (target.x - cameraRef.current.x) * lerp;
        cameraRef.current.y += (target.y - cameraRef.current.y) * lerp;
      }

      const ctx = canvas.getContext('2d');
      const rect = container.getBoundingClientRect();
      if (ctx) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const active = viewModeRef.current === 'ISO' ? isoRenderer : flatRenderer;
        active.render(ctx, rect.width, rect.height, cameraRef.current, engine);
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  // Obsługa klawiatury
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine || engine.phase !== 'PLAYING') {
        if (e.key === 'p' || e.key === 'P') engine?.togglePause();
        return;
      }
      if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') {
        e.preventDefault();
        engine.stepNotch(1);
      } else if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') {
        e.preventDefault();
        engine.stepNotch(-1);
      } else if (e.key === ' ') {
        e.preventDefault();
        engine.emergencyBrake();
      } else if (e.key === 'h' || e.key === 'H') {
        engine.honkHorn();
      } else if (e.key === 'e' || e.key === 'E') {
        engine.triggerContextAction();
      } else if (e.key === 'q' || e.key === 'Q') {
        engine.commandSwitchOperatorCab();
      } else if (e.key === 'f' || e.key === 'F') {
        engine.commandToggleOperatorBoard();
      } else if (e.key === 'c' || e.key === 'C') {
        engine.toggleChainMode();
      } else if (e.key === 'l' || e.key === 'L') {
        engine.toggleHeadlight();
      } else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        engine.togglePause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleFitCamera = () => {
    const container = containerRef.current;
    const renderer = getActiveRenderer();
    if (!container || !renderer) return;
    followLocoRef.current = false;
    setFollowLoco(false);
    const rect = container.getBoundingClientRect();
    cameraRef.current = renderer.fitCamera(rect.width, rect.height);
  };

  const handleToggleViewMode = () => {
    const container = containerRef.current;
    const engine = engineRef.current;
    const next: 'ISO' | '2D' = viewModeRef.current === 'ISO' ? '2D' : 'ISO';
    viewModeRef.current = next;
    setViewMode(next);
    if (!container || !engine) return;
    const rect = container.getBoundingClientRect();
    if (next === 'ISO' && isoRendererRef.current) {
      followLocoRef.current = true;
      setFollowLoco(true);
      const t = isoRendererRef.current.getLocoCameraTarget(engine);
      cameraRef.current = { x: t.x, y: t.y, zoom: 1.65 };
    } else if (flatRendererRef.current) {
      followLocoRef.current = false;
      setFollowLoco(false);
      cameraRef.current = flatRendererRef.current.fitCamera(rect.width, rect.height);
    }
  };

  const handleCycleStyle = () => {
    const order: GraphicStyle[] = ['INDUSTRIAL', 'BLUEPRINT', 'CLASSIC'];
    const next = order[(order.indexOf(graphicStyle) + 1) % order.length];
    setGraphicStyle(next);
    flatRendererRef.current?.setStyle(next);
    if (viewModeRef.current !== '2D') {
      viewModeRef.current = '2D';
      setViewMode('2D');
      followLocoRef.current = false;
      setFollowLoco(false);
      const container = containerRef.current;
      if (container && flatRendererRef.current) {
        const rect = container.getBoundingClientRect();
        cameraRef.current = flatRendererRef.current.fitCamera(rect.width, rect.height);
      }
    }
  };

  const styleLabels: Record<GraphicStyle, string> = {
    INDUSTRIAL: 'Surowy',
    BLUEPRINT: 'Dyspozytor',
    CLASSIC: 'Klasyczny',
  };

  const handleToggleFollowLoco = () => {
    const isoRenderer = isoRendererRef.current;
    const engine = engineRef.current;
    const next = !followLocoRef.current;
    followLocoRef.current = next;
    setFollowLoco(next);
    if (next && engine) {
      if (viewModeRef.current === 'ISO' && isoRenderer) {
        const target = isoRenderer.getLocoCameraTarget(engine);
        cameraRef.current.x = target.x;
        cameraRef.current.y = target.y;
        cameraRef.current.zoom = Math.max(1.5, cameraRef.current.zoom);
      } else {
        cameraRef.current.x = engine.loco.worldX;
        cameraRef.current.y = engine.loco.worldY;
        cameraRef.current.zoom = Math.max(1.4, cameraRef.current.zoom);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const cam = cameraRef.current;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    cam.zoom = Math.max(0.45, Math.min(4.0, cam.zoom * factor));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, moved: false, lx: e.clientX, ly: e.clientY };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const container = containerRef.current;
    const renderer = getActiveRenderer();
    const engine = engineRef.current;
    if (!container || !renderer || !engine) return;
    const rect = container.getBoundingClientRect();

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.lx;
      const dy = e.clientY - dragRef.current.ly;
      if (Math.hypot(dx, dy) > 2) {
        dragRef.current.moved = true;
        if (followLocoRef.current) {
          followLocoRef.current = false;
          setFollowLoco(false);
        }
      }
      cameraRef.current.x -= dx / cameraRef.current.zoom;
      cameraRef.current.y -= dy / cameraRef.current.zoom;
      dragRef.current.lx = e.clientX;
      dragRef.current.ly = e.clientY;
    }

    const wPos = renderer.screenToWorld(
      e.clientX - rect.left,
      e.clientY - rect.top,
      rect.width,
      rect.height,
      cameraRef.current
    );
    const hit = renderer.hitTest(engine, wPos.x, wPos.y);
    renderer.setHover(hit);
    if (canvasRef.current) {
      canvasRef.current.style.cursor =
        hit.kind !== 'none' ? 'pointer' : dragRef.current.active ? 'grabbing' : 'grab';
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasDrag = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasDrag) return;

    const container = containerRef.current;
    const renderer = getActiveRenderer();
    const engine = engineRef.current;
    if (!container || !renderer || !engine || engine.phase !== 'PLAYING') return;
    const rect = container.getBoundingClientRect();
    const wPos = renderer.screenToWorld(
      e.clientX - rect.left,
      e.clientY - rect.top,
      rect.width,
      rect.height,
      cameraRef.current
    );
    const hit = renderer.hitTest(engine, wPos.x, wPos.y);

    if (hit.kind === 'switch' && hit.id) {
      engine.commandSwitch(hit.id);
    } else if (hit.kind === 'gate') {
      if (hit.id === 'kp_gate_1' || hit.id === 'kp_gate_2') {
        engine.commandToggleKpGate(hit.id);
      } else {
        engine.commandToggleGate();
      }
    } else if (hit.kind === 'crossing') {
      engine.commandToggleCrossing();
    } else if (hit.kind === 'air_point' && hit.id) {
      engine.commandBlowAir(hit.id);
    } else if (hit.kind === 'car' && hit.id) {
      engine.commandCarAction(hit.id);
    } else if (hit.kind === 'loco_front' || hit.kind === 'loco_rear') {
      engine.commandBoardOperator(hit.kind === 'loco_front' ? 'front' : 'rear');
    } else if (hit.kind === 'operator') {
      // Clicking operator itself gently leaves him ready
    } else if (hit.kind === 'spill' && hit.id) {
      engine.commandPickupSpill(hit.id);
    } else if (hit.kind === 'damaged_edge' && hit.id) {
      engine.commandRepairEdge(hit.id);
    } else if (hit.kind === 'none' && !engine.operator.inLoco) {
      engine.commandWalkOperator(wPos.x, wPos.y);
    }
  };

  const engine = engineRef.current;
  const remainingSec = hud ? Math.max(0, hud.durationSec - hud.elapsedSec) : 0;
  const dustySwitches = hud ? hud.switchInfo.filter((s) => s.dust > 0) : [];
  const maxDustSwitch = dustySwitches.reduce<(typeof dustySwitches)[number] | null>(
    (best, s) => (!best || s.dust > best.dust ? s : best),
    null
  );
  const maxDust = maxDustSwitch ? maxDustSwitch.dust : 0;
  const highDustCount = dustySwitches.filter((s) => s.dust >= 50).length;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#070a0f] text-[#e2e8f0] overflow-hidden">
      {/* Pasek górny */}
      <header className="h-12 shrink-0 bg-[#0d1118] border-b border-[#1e2633] px-4 flex items-center justify-between gap-6">
        <div className="font-display text-xl font-bold tracking-wide text-[#eab308] whitespace-nowrap shrink-0">
          Kolej Dołowa LDS
        </div>

        {MAP_BUILD_MODE ? (
          <div className="text-xs text-[#94a3b8] whitespace-nowrap shrink-0">
            Podgląd torowiska (tryb budowy mapy)
          </div>
        ) : (
          hud && (
            <div className="flex items-center gap-5 text-xs text-[#94a3b8] overflow-hidden">
              <span className="whitespace-nowrap shrink-0">
                Zmiana I{' '}
                <strong className="font-mono text-[#f1f5f9] tabular-nums">
                  {hud.shiftClockStr}
                </strong>
                <span className="text-[#64748b] ml-1">/ 14:00</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap shrink-0">
                Szyb S:{' '}
                <strong
                  className={`font-mono ${
                    hud.peopleTransportActive ? 'text-[#f59e0b]' : 'text-[#34d399]'
                  }`}
                >
                  {hud.peopleTransportActive ? 'Jazdy ludzi (do 08:00)' : 'Otwarty'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap shrink-0 text-[#64748b]">
                Pozostało{' '}
                <strong
                  className={`font-mono tabular-nums ${
                    remainingSec < 90 && hud.phase === 'PLAYING'
                      ? 'text-[#f87171]'
                      : 'text-[#cbd5e1]'
                  }`}
                >
                  {formatClock(remainingSec)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap shrink-0">
                Budżet <strong className="font-mono text-[#eab308] tabular-nums">{hud.budget} zł</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span
                className="whitespace-nowrap shrink-0 flex items-center gap-1.5"
                title={
                  maxDustSwitch
                    ? `Największe zapylenie: ${maxDustSwitch.label} (${maxDust}%)${
                        highDustCount > 1 ? ` · Rozjazdy ≥50%: ${highDustCount}` : ''
                      }`
                    : 'Brak zapylenia na rozjazdach'
                }
              >
                <Wind
                  className={`w-3.5 h-3.5 ${
                    maxDust >= 65
                      ? 'text-[#f87171]'
                      : maxDust >= 35
                      ? 'text-[#f59e0b]'
                      : 'text-[#34d399]'
                  }`}
                />
                <span>Zapylenie</span>
                <span className="w-12 h-1.5 bg-[#1e2633] overflow-hidden inline-block">
                  <span
                    className={`block h-full transition-all duration-300 ${
                      maxDust >= 65
                        ? 'bg-[#ef4444]'
                        : maxDust >= 35
                        ? 'bg-[#f59e0b]'
                        : 'bg-[#34d399]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, maxDust))}%` }}
                  />
                </span>
                <strong
                  className={`font-mono tabular-nums ${
                    maxDust >= 65
                      ? 'text-[#f87171]'
                      : maxDust >= 35
                      ? 'text-[#f59e0b]'
                      : 'text-[#34d399]'
                  }`}
                >
                  {maxDust}%
                </strong>
              </span>
            </div>
          )
        )}

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleCycleStyle}
            title="Przełącz styl widoku 2D z góry (Surowy / Dyspozytor / Klasyczny)"
            className="h-8 px-2.5 bg-[#161e2b] hover:bg-[#232f42] border border-[#2a364a] text-[#cbd5e1] text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Palette className="w-3.5 h-3.5 text-[#eab308]" />
            <span>Styl: {styleLabels[graphicStyle]}</span>
          </button>
          <button
            onClick={handleToggleViewMode}
            title="Przełącz między widokiem izometrycznym ze sprite'ami PNG a klasycznym widokiem 2D z góry"
            className="h-8 px-2.5 bg-[#161e2b] hover:bg-[#232f42] border border-[#2a364a] text-[#cbd5e1] text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-[#38bdf8]" />
            <span>{viewMode === 'ISO' ? 'Izometria' : '2D z góry'}</span>
          </button>
          <button
            onClick={handleToggleFollowLoco}
            title="Śledź żółtą lokomotywę LDS z bliska w rzucie izometrycznym"
            className={`h-8 px-2.5 text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer border ${
              followLoco
                ? 'bg-[#eab308]/20 border-[#eab308] text-[#fde047]'
                : 'bg-[#161e2b] hover:bg-[#232f42] border-[#2a364a] text-[#cbd5e1]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Śledź LDS</span>
          </button>
          <button
            onClick={handleFitCamera}
            title="Dopasuj widok torowiska"
            className="h-8 px-2.5 bg-[#161e2b] hover:bg-[#232f42] text-[#cbd5e1] text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Widok</span>
          </button>
          {!MAP_BUILD_MODE && (
            <>
              <button
                onClick={() => setPhoneOpen(true)}
                title="Telefon do Szybowego — zamów zjazd materiałów"
                className="h-8 px-2.5 bg-[#161e2b] hover:bg-[#232f42] text-[#cbd5e1] text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Phone className="w-3.5 h-3.5 text-[#34d399]" />
                <span>Telefon</span>
              </button>
              <button
                onClick={() => setMaterialBookOpen(true)}
                title="Książka Materiałów — zjazdy, wydania i stan ogólny"
                className="h-8 px-2.5 bg-[#161e2b] hover:bg-[#232f42] text-[#cbd5e1] text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>Książka</span>
              </button>
              <button
                onClick={() => setWorkshopOpen(true)}
                className="h-8 px-2.5 bg-[#161e2b] hover:bg-[#232f42] text-[#cbd5e1] text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5 text-[#eab308]" />
                <span>Warsztat</span>
              </button>
              <button
                onClick={() => engine?.advanceTwoDays()}
                title="Przeskocz 2 dni do przodu (+6 zmian) i zobacz nowy losowy stan po poprzednich zmianach"
                className="h-8 px-2.5 bg-[#161e2b] hover:bg-[#232f42] border border-[#2a364a] text-[#fde047] text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                +2 dni
              </button>
              <button
                onClick={() => engine?.toggleLogbookEnabled()}
                title="Włącz lub wyłącz wypisywanie Książki Pracy Maszyny (OC) na starcie i końcu zmiany"
                className={`h-8 px-2.5 text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer border ${
                  hud?.logbookEnabled
                    ? 'bg-[#161e2b] hover:bg-[#232f42] border-[#10b981]/60 text-[#a7f3d0]'
                    : 'bg-[#161e2b] hover:bg-[#232f42] border-[#2a364a] text-[#64748b]'
                }`}
              >
                <span>OC: {hud?.logbookEnabled ? 'Wł' : 'Wył'}</span>
              </button>
            </>
          )}
          <button
            onClick={() => engine?.toggleMute()}
            title="Dźwięk"
            className="h-8 w-8 bg-[#161e2b] hover:bg-[#232f42] text-[#cbd5e1] flex items-center justify-center shrink-0 cursor-pointer"
          >
            {hud?.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          {!MAP_BUILD_MODE && hud && (hud.phase === 'PLAYING' || hud.phase === 'PAUSED') && (
            <button
              onClick={() => engine?.togglePause()}
              className="h-8 px-3 bg-[#eab308] hover:bg-[#facc15] text-[#090c11] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {hud.phase === 'PAUSED' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span>{hud.phase === 'PAUSED' ? 'Wznów' : 'Pauza'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Główny widok gry */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <div ref={containerRef} className="flex-1 min-w-0 h-full relative overflow-hidden">
          <canvas
            ref={canvasRef}
            className="pixelated block w-full h-full touch-none"
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          />

          {/* Ostrzeżenie awaryjne nad torowiskiem */}
          {hud?.faultMessage && hud.phase === 'PLAYING' && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-[#450a0a]/95 border border-[#ef4444] text-xs font-medium text-[#fecaca] pointer-events-none">
              {hud.faultMessage}
            </div>
          )}

          {/* Wyskakujący alert poziomu zapylenia nad mapą */}
          {hud?.phase === 'PLAYING' && maxDust >= 50 && maxDustSwitch && (
            <div
              className={`absolute ${
                hud.faultMessage ? 'top-14' : 'top-4'
              } left-1/2 -translate-x-1/2 px-3.5 py-1.5 flex items-center gap-2.5 text-xs font-medium border shadow-lg pointer-events-none ${
                maxDust >= 70
                  ? 'bg-[#450a0a]/92 border-[#ef4444] text-[#fecaca] animate-pulse'
                  : 'bg-[#451a03]/92 border-[#f59e0b] text-[#fef3c7]'
              }`}
            >
              <Wind className="w-3.5 h-3.5 shrink-0" />
              <span className="whitespace-nowrap">
                Poziom zapylenia: <strong className="font-mono tabular-nums">{maxDust}%</strong> (
                {maxDustSwitch.label}
                {highDustCount > 1 ? ` +${highDustCount - 1}` : ''}) — przedmuchaj rozjazdy
                powietrzem!
              </span>
              <span className="w-16 h-1.5 bg-[#0f172a]/80 overflow-hidden shrink-0">
                <span
                  className={`block h-full ${maxDust >= 70 ? 'bg-[#ef4444]' : 'bg-[#f59e0b]'}`}
                  style={{ width: `${Math.min(100, Math.max(0, maxDust))}%` }}
                />
              </span>
            </div>
          )}

          {/* Krótka legenda na dole mapy */}
          {hud?.phase === 'PLAYING' && (
            <div className="absolute bottom-3 left-3 px-3 py-1.5 bg-[#090c11]/85 border border-[#1e2633] text-[11px] text-[#94a3b8] pointer-events-none">
              Klik LDS (przód/tył): wsiądź / zmień kabinę (Q) / wysiądź (F) · Klik chodnik: idź operatorem · W/S: jazda · Klik rozjazd/brama/wagon: konwojent
            </div>
          )}

          {/* Ekran startowy (TITLE_MENU) */}
          {hud?.phase === 'TITLE_MENU' && (
            <div className="absolute inset-0 bg-[#06090f]/75 flex items-center justify-center p-6">
              <div className="max-w-lg w-full bg-[#0f141d] border border-[#2a364a] p-7">
                <p className="text-xs text-[#eab308] font-medium mb-1">
                  Symulator zmianowy 2D pixel art
                </p>
                <h1 className="font-display text-4xl font-bold text-[#f8fafc] tracking-wide mb-3">
                  Kolej Dołowa LDS
                </h1>
                <p className="text-sm text-[#cbd5e1] leading-relaxed mb-5">
                  Usiądź za sterami żółtej lokomotywy LDS na wyrobisku odwzorowanym z Twojego szkicu.
                  Współpracuj z konwojentem przy ciężko chodzących rozjazdach, pilnuj wyrw w torach,
                  obsługuj zjazdy z szybu S, Komorę Paliw KP i wywrot W.
                </p>

                <div className="mb-5">
                  <span className="block text-xs text-[#94a3b8] mb-2">Długość zmiany:</span>
                  <div className="flex gap-2">
                    {[8, 12, 20].map((min) => (
                      <button
                        key={min}
                        onClick={() => engine?.setDurationMin(min)}
                        className={`px-4 py-2 text-xs font-mono font-semibold border cursor-pointer ${
                          hud.selectedDurationMin === min
                            ? 'bg-[#eab308] border-[#eab308] text-[#090c11]'
                            : 'bg-[#141a24] border-[#243044] text-[#cbd5e1] hover:border-[#475569]'
                        }`}
                      >
                        {min} min
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => engine?.openBriefing()}
                    className="px-6 py-2.5 bg-[#eab308] hover:bg-[#facc15] text-[#090c11] text-sm font-semibold cursor-pointer"
                  >
                    Odprawa u szybowego
                  </button>
                  <button
                    onClick={() => setWorkshopOpen(true)}
                    className="px-4 py-2.5 bg-[#1e293b] hover:bg-[#334155] text-[#e2e8f0] text-sm font-medium cursor-pointer"
                  >
                    Warsztat ({hud.budget} zł)
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Odprawa u szybowego (SHIFT_BRIEFING) */}
          {hud?.phase === 'SHIFT_BRIEFING' && (
            <div className="absolute inset-0 bg-[#06090f]/80 flex items-center justify-center p-6">
              <div className="max-w-xl w-full bg-[#0f141d] border border-[#2a364a] p-6">
                <p className="text-xs text-[#10b981] font-medium mb-1">
                  Zmiana nr {hud.shiftNumber} · Odprawa przed zjazdem
                </p>
                <h2 className="font-display text-3xl font-bold text-[#f8fafc] mb-4">
                  Ustalenia z szybowym
                </h2>

                <div className="grid sm:grid-cols-2 gap-3 mb-5">
                  <div className="p-3.5 bg-[#141a24] border border-[#243044]">
                    <h3 className="text-xs font-semibold text-[#e2e8f0] mb-2">
                      Stan na torowisku
                    </h3>
                    <div className="space-y-1.5 text-xs text-[#cbd5e1]">
                      {hud.initialTrackSummary.map((row) => (
                        <div key={row.zone} className="flex justify-between">
                          <span>{row.label}</span>
                          <span className="font-mono tabular-nums text-[#eab308]">
                            {row.count} szt.
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="p-3.5 bg-[#141a24] border border-[#243044]">
                    <h3 className="text-xs font-semibold text-[#e2e8f0] mb-2">
                      Ostrzeżenia torowe
                    </h3>
                    <ul className="space-y-1.5 text-xs text-[#cbd5e1]">
                      <li>
                        Wyrwy na torze:{' '}
                        <strong className="font-mono text-[#f87171]">
                          {Object.values(hud.trackConditions).filter((c) => c === 'damaged').length}
                        </strong>{' '}
                        (jedź powoli lub napraw)
                      </li>
                      <li>
                        Ciężkie rozjazdy:{' '}
                        <strong className="font-mono text-[#f59e0b]">
                          {hud.switchInfo.filter((s) => s.resistance > 1).length}
                        </strong>{' '}
                        (wymagają klikania)
                      </li>
                      <li>Paliwo w LDS tankujesz w Komorze Paliw (KP).</li>
                    </ul>
                  </div>
                </div>

                <p className="text-xs text-[#94a3b8] mb-5">
                  Na początku zmiany wyciągnij pustą cysternę z KP na szyb S, wsadź pełną cysternę z S do KP
                  oraz odstaw obudowy na M. W trakcie zmiany KP i wywrot W będą wysyłać kolejne losowe zgłoszenia.
                </p>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => engine?.startShift()}
                    className="px-6 py-2.5 bg-[#eab308] hover:bg-[#facc15] text-[#090c11] text-sm font-semibold cursor-pointer"
                  >
                    Rozpocznij zmianę
                  </button>
                  <button
                    onClick={() => setWorkshopOpen(true)}
                    className="px-4 py-2.5 bg-[#1e293b] hover:bg-[#334155] text-[#e2e8f0] text-sm font-medium cursor-pointer"
                  >
                    Napraw tory przed startem
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Książka Pracy Maszyny — wpis OC o 06:00 przed startem */}
          {hud?.phase === 'LOGBOOK_START' && (
            <MachineLogbookModal
              mode="start"
              shiftNumber={hud.shiftNumber}
              clockStr="06:00"
              defaultSignature={hud.operatorSignature}
              previousShifts={hud.previousShifts}
              onSubmit={(sig) => engine?.submitStartLogbook(sig)}
              onReroll={() => engine?.rerollNewShift()}
              onSkip={() => engine?.skipLogbook(false)}
              onDisable={() => engine?.skipLogbook(true)}
            />
          )}

          {/* Książka Pracy Maszyny — zdanie sprawnej maszyny na koniec zmiany */}
          {hud?.phase === 'LOGBOOK_END' && (
            <MachineLogbookModal
              mode="end"
              shiftNumber={hud.shiftNumber}
              clockStr={hud.shiftClockStr}
              defaultSignature={hud.operatorSignature}
              onSubmit={(sig) => engine?.submitEndLogbook(sig)}
              onSkip={() => engine?.skipLogbook(false)}
              onDisable={() => engine?.skipLogbook(true)}
            />
          )}

          {/* Pauza */}
          {hud?.phase === 'PAUSED' && (
            <div className="absolute inset-0 bg-[#06090f]/75 flex items-center justify-center p-6">
              <div className="max-w-sm w-full bg-[#0f141d] border border-[#2a364a] p-6 text-center">
                <h2 className="font-display text-3xl font-bold text-[#f8fafc] mb-4">Pauza</h2>
                <div className="flex flex-col gap-2">
                  <button
                    onClick={() => engine?.togglePause()}
                    className="py-2.5 bg-[#eab308] hover:bg-[#facc15] text-[#090c11] text-sm font-semibold cursor-pointer"
                  >
                    Wznów zmianę
                  </button>
                  <button
                    onClick={() => setWorkshopOpen(true)}
                    className="py-2.5 bg-[#1e293b] hover:bg-[#334155] text-[#e2e8f0] text-sm font-medium cursor-pointer"
                  >
                    Warsztat i ulepszenia
                  </button>
                  <button
                    onClick={() => engine?.endShiftEarly()}
                    className="py-2.5 bg-[#3f1d1d] hover:bg-[#5c2626] text-[#fecaca] text-sm font-medium cursor-pointer"
                  >
                    Zakończ zmianę teraz
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Podsumowanie zmiany */}
          {hud?.phase === 'SHIFT_SUMMARY' && (
            <div className="absolute inset-0 bg-[#06090f]/82 flex items-center justify-center p-6">
              <div className="max-w-lg w-full bg-[#0f141d] border border-[#2a364a] p-6">
                <p className="text-xs text-[#eab308] font-medium mb-1">Raport końcowy</p>
                <h2 className="font-display text-3xl font-bold text-[#f8fafc] mb-4">
                  Koniec zmiany
                </h2>
                <div className="grid grid-cols-2 gap-2.5 text-xs mb-5">
                  <div className="p-3 bg-[#141a24] border border-[#243044]">
                    <span className="text-[#94a3b8] block">Wykonane zlecenia</span>
                    <strong className="font-mono text-lg text-[#34d399] tabular-nums">
                      {hud.stats.ordersDone}/{hud.stats.ordersTotal}
                    </strong>
                  </div>
                  <div className="p-3 bg-[#141a24] border border-[#243044]">
                    <span className="text-[#94a3b8] block">Zarobiony budżet</span>
                    <strong className="font-mono text-lg text-[#eab308] tabular-nums">
                      +{hud.stats.earnedBudget} zł
                    </strong>
                  </div>
                  <div className="p-3 bg-[#141a24] border border-[#243044]">
                    <span className="text-[#94a3b8] block">Wysypania / usterki</span>
                    <strong className="font-mono text-lg text-[#f87171] tabular-nums">
                      {hud.stats.spills} / {hud.stats.switchFaults}
                    </strong>
                  </div>
                  <div className="p-3 bg-[#141a24] border border-[#243044]">
                    <span className="text-[#94a3b8] block">Wymiany paliwa KP</span>
                    <strong className="font-mono text-lg text-[#f1f5f9] tabular-nums">
                      {hud.stats.fuelExchanged}
                    </strong>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setWorkshopOpen(true)}
                    className="px-4 py-2.5 bg-[#1e293b] hover:bg-[#334155] text-[#e2e8f0] text-sm font-medium cursor-pointer"
                  >
                    Warsztat ({hud.budget} zł)
                  </button>
                  <button
                    onClick={() => engine?.openBriefing()}
                    className="px-6 py-2.5 bg-[#eab308] hover:bg-[#facc15] text-[#090c11] text-sm font-semibold cursor-pointer"
                  >
                    Nowa zmiana
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Prawy panel dyspozytorski (ukryty w trybie budowy mapy) */}
        {!MAP_BUILD_MODE && hud && <DispatchPanel hud={hud} />}
      </div>

      {/* Dolny pulpit operatora LDS */}
      {hud && (
        <DriverDesk
          hud={hud}
          headlightOn={engine?.loco.headlightOn ?? true}
          onSetNotch={(n) => engine?.setNotch(n)}
          onBrake={() => engine?.emergencyBrake()}
          onHorn={() => engine?.honkHorn()}
          onToggleLight={() => engine?.toggleHeadlight()}
          onContextAction={() => engine?.triggerContextAction()}
          onUncouple={(id) => engine?.commandUncoupleById(id)}
          onToggleCab={() => engine?.commandSwitchOperatorCab()}
          onToggleBoard={() => engine?.commandToggleOperatorBoard()}
          onToggleChain={() => engine?.toggleChainMode()}
          onRerail={() => engine?.commandRerailLoco()}
        />
      )}

      {/* Telefon do Szybowego */}
      {phoneOpen && hud && (
        <PhoneModal
          hud={hud}
          onClose={() => setPhoneOpen(false)}
          onOrder={(c, d, n) => engine?.requestShaftMaterials(c, d, n)}
        />
      )}

      {/* Książka Materiałów */}
      {materialBookOpen && hud && (
        <MaterialLogbookModal
          hud={hud}
          onClose={() => setMaterialBookOpen(false)}
          onAddManualEntry={(c, d, n) => engine?.addManualMaterialLog(c, d, n)}
          onIncrementDisbursed={() => engine?.incrementDisbursed(1)}
        />
      )}

      {/* Modal warsztatu */}
      {workshopOpen && hud && (
        <WorkshopModal
          hud={hud}
          onClose={() => setWorkshopOpen(false)}
          onRepairTrack={(id) => engine?.buyTrackRepair(id)}
          onUpgradeSwitch={(id) => engine?.buySwitchUpgrade(id)}
          onBuyLamp={(id) => engine?.buyLamp(id)}
          onUpgradeKonwojent={() => engine?.buyKonwojentUpgrade()}
          onUpgradeTank={() => engine?.buyLocoTankUpgrade()}
          onUpgradeWinch={() => engine?.buyWinchUpgrade()}
          onUpgradePusherIn={() => engine?.buyPusherInUpgrade()}
          onUpgradeCage={() => engine?.buyCageUpgrade()}
          onUpgradePusherOut={() => engine?.buyPusherOutUpgrade()}
          onResetSave={() => {
            engine?.wipeSave();
            setWorkshopOpen(false);
          }}
        />
      )}
    </div>
  );
}
