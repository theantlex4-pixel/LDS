import { Bell, Fuel, Lightbulb, Link2, Octagon, Unlink, UserCheck } from 'lucide-react';
import { CARGO_CATALOG } from '../game/data/cargoCatalog';
import { HudSnapshot } from '../game/types';

interface DriverDeskProps {
  hud: HudSnapshot;
  headlightOn: boolean;
  onSetNotch: (n: -3 | -2 | -1 | 0 | 1 | 2 | 3) => void;
  onBrake: () => void;
  onHorn: () => void;
  onToggleLight: () => void;
  onContextAction: () => void;
  onUncouple: (carId: string) => void;
  onToggleCab: () => void;
  onToggleBoard: () => void;
  onToggleChain: () => void;
  onRerail: () => void;
}

const NOTCHES: { value: -3 | -2 | -1 | 0 | 1 | 2 | 3; label: string }[] = [
  { value: -3, label: '-3' },
  { value: -2, label: '-2' },
  { value: -1, label: '-1' },
  { value: 0, label: '0' },
  { value: 1, label: '+1' },
  { value: 2, label: '+2' },
  { value: 3, label: '+3' },
];

export function DriverDesk({
  hud,
  headlightOn,
  onSetNotch,
  onBrake,
  onHorn,
  onToggleLight,
  onContextAction,
  onUncouple,
  onToggleCab,
  onToggleBoard,
  onToggleChain,
  onRerail,
}: DriverDeskProps) {
  const fuelPct = Math.round((hud.fuel / Math.max(1, hud.maxFuel)) * 100);
  const lowFuel = fuelPct < 25;

  return (
    <footer className="h-[68px] shrink-0 bg-[#0d1118] border-t border-[#1e2633] px-4 flex items-center justify-between gap-4 overflow-x-auto">
      {/* Przepustnica LDS */}
      <div className="flex items-center gap-3 shrink-0">
        <span className="font-display text-sm font-semibold text-[#eab308] tracking-wide whitespace-nowrap">
          LDS
        </span>
        <div className="flex items-center bg-[#090c11] border border-[#243044] p-0.5">
          {NOTCHES.map((n) => {
            const active = hud.notch === n.value;
            return (
              <button
                key={n.value}
                onClick={() => onSetNotch(n.value)}
                className={`w-8 h-8 font-mono text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? n.value === 0
                      ? 'bg-[#334155] text-white'
                      : Math.abs(n.value) === 3
                      ? 'bg-[#ef4444] text-white'
                      : 'bg-[#eab308] text-[#090c11]'
                    : Math.abs(n.value) === 3
                    ? 'text-[#f87171] hover:text-white'
                    : 'text-[#94a3b8] hover:text-white'
                }`}
              >
                {n.label}
              </button>
            );
          })}
        </div>
        <button
          onClick={onBrake}
          title="Hamulec (Spacja)"
          className="h-9 px-3 bg-[#7f1d1d] hover:bg-[#991b1b] text-[#fee2e2] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Octagon className="w-3.5 h-3.5" />
          <span>Stop</span>
        </button>
        <div className="font-mono text-xs text-[#e2e8f0] tabular-nums w-16 whitespace-nowrap shrink-0">
          {hud.speedKmh} km/h
        </div>
      </div>

      {/* Paliwo LDS */}
      <div className="flex items-center gap-2 shrink-0 min-w-[140px]">
        <Fuel className={`w-4 h-4 shrink-0 ${lowFuel ? 'text-[#ef4444]' : 'text-[#f59e0b]'}`} />
        <div className="w-24">
          <div className="flex justify-between text-[11px] font-mono tabular-nums mb-0.5">
            <span className={lowFuel ? 'text-[#f87171]' : 'text-[#cbd5e1]'}>
              {hud.refueling ? 'Tankowanie' : 'Paliwo'}
            </span>
            <span className="text-[#94a3b8]">{fuelPct}%</span>
          </div>
          <div className="h-1.5 bg-[#1e293b]">
            <div
              className={`h-full transition-all duration-150 ${
                lowFuel ? 'bg-[#ef4444]' : 'bg-[#f59e0b]'
              }`}
              style={{ width: `${fuelPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Podpięty skład */}
      <div className="flex items-center gap-2 min-w-0 flex-1 overflow-x-auto">
        <span className="text-[11px] text-[#64748b] whitespace-nowrap shrink-0">Skład:</span>
        {hud.coupledCars.length === 0 ? (
          <span className="text-xs text-[#64748b] whitespace-nowrap shrink-0">Brak wagonów</span>
        ) : (
          hud.coupledCars.map((car) => {
            const def = CARGO_CATALOG[car.cargo];
            return (
              <button
                key={car.id}
                onClick={() => onUncouple(car.id)}
                title="Kliknij, aby wysłać konwojenta do odpięcia"
                className="h-8 px-2.5 bg-[#131924] border border-[#2d3a50] hover:border-[#eab308] text-xs text-[#e2e8f0] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span
                  className="w-2 h-2 shrink-0"
                  style={{ backgroundColor: def.color }}
                />
                <span>{def.shortLabel}</span>
                {car.damagedLoad && <span className="text-[#f87171]">!</span>}
                <Unlink className="w-3 h-3 text-[#94a3b8]" />
              </button>
            );
          })
        )}
      </div>

      {/* Konwojent i akcje */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="hidden xl:flex items-center gap-1.5 text-xs text-[#cbd5e1] max-w-[180px] truncate pr-2 border-r border-[#1e2633]">
          <UserCheck className={`w-3.5 h-3.5 shrink-0 ${hud.konwojentBusy ? 'text-[#eab308]' : 'text-[#64748b]'}`} />
          <span className="truncate">{hud.konwojentStatus}</span>
        </div>
        {hud.operatorInLoco ? (
          <button
            onClick={onToggleCab}
            title="Przenieś operatora na drugą stronę lokomotywy (Q)"
            className="h-9 px-2.5 bg-[#0c4a6e] hover:bg-[#0369a1] text-[#e0f2fe] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            Kabina: {hud.operatorCabSide === 'front' ? 'Przód' : 'Tył'} (Q)
          </button>
        ) : null}
        <button
          onClick={onToggleBoard}
          title={hud.operatorInLoco ? 'Wysiądź z lokomotywy (F)' : 'Wsiądź do lokomotywy (F)'}
          className={`h-9 px-2.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
            hud.operatorInLoco
              ? 'bg-[#1e293b] hover:bg-[#334155] text-[#cbd5e1]'
              : 'bg-[#0284c7] hover:bg-[#0369a1] text-white'
          }`}
        >
          {hud.operatorInLoco ? 'Wysiądź (F)' : 'Wsiądź (F)'}
        </button>
        {hud.derailed && (
          <button
            onClick={onRerail}
            title="Wyślij konwojenta, aby nastawił wykolejoną lokomotywę LDS na tory"
            className="h-9 px-3 bg-[#dc2626] hover:bg-[#ef4444] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer animate-pulse"
          >
            Nastaw LDS!
          </button>
        )}
        <button
          onClick={onToggleChain}
          title="Nielegalny łańcuch do wekslowania między sąsiednimi torami (C) — ryzyko mandatu BHP!"
          className={`h-9 px-2.5 text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
            hud.chainCarId
              ? 'bg-[#b91c1c] hover:bg-[#dc2626] text-white'
              : hud.chainMode
              ? 'bg-[#ea580c] hover:bg-[#f97316] text-white'
              : 'bg-[#1e293b] hover:bg-[#334155] text-[#fdba74]'
          }`}
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>
            {hud.chainCarId
              ? `Odepnij łańcuch (${hud.chainFineRisk}%)`
              : hud.chainMode
              ? 'Kliknij wagon...'
              : 'Łańcuch (C)'}
          </span>
        </button>
        <button
          onClick={onContextAction}
          title="Akcja konwojenta (E)"
          className="h-9 px-3 bg-[#1e293b] hover:bg-[#334155] text-[#e2e8f0] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
        >
          Akcja (E)
        </button>
        <button
          onClick={onHorn}
          title="Sygnał LDS (H)"
          className="h-9 px-2.5 bg-[#1e293b] hover:bg-[#334155] text-[#e2e8f0] text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Bell className="w-3.5 h-3.5" />
          <span>H</span>
        </button>
        <button
          onClick={onToggleLight}
          title="Reflektor LDS (L)"
          className={`h-9 px-2.5 text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
            headlightOn
              ? 'bg-[#854d0e] text-[#fef08a] hover:bg-[#a16207]'
              : 'bg-[#1e293b] text-[#94a3b8] hover:text-white'
          }`}
        >
          <Lightbulb className="w-3.5 h-3.5" />
        </button>
      </div>
    </footer>
  );
}
