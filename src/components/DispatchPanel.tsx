import { Radio } from 'lucide-react';
import { CARGO_CATALOG } from '../game/data/cargoCatalog';
import { HudSnapshot } from '../game/types';

interface DispatchPanelProps {
  hud: HudSnapshot;
}

export function DispatchPanel({ hud }: DispatchPanelProps) {
  const activeOrders = hud.orders.filter((o) => o.status === 'ACTIVE');
  const scheduledOrders = hud.orders.filter((o) => o.status === 'SCHEDULED');
  const doneCount = hud.orders.filter((o) => o.status === 'DONE').length;

  return (
    <aside className="w-[290px] shrink-0 bg-[#0d1118] border-l border-[#1e2633] flex flex-col h-full overflow-hidden">
      {/* Zlecenia */}
      <div className="p-3.5 border-b border-[#1e2633] flex-1 min-h-0 overflow-y-auto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#f1f5f9]">
            Zlecenia zmiany
          </h2>
          <span className="font-mono text-xs text-[#94a3b8] tabular-nums">
            {doneCount}/{hud.orders.length}
          </span>
        </div>

        {/* Maszyna na kanale Wydawki W */}
        {hud.wywrotMachine.active && (
          <div className="mb-3 p-2.5 bg-[#1b1409] border border-[#b45309]">
            <div className="flex items-center justify-between text-xs font-semibold text-[#fbbf24]">
              <span>Wydawka W · Kanał</span>
              <span className="font-mono tabular-nums text-[11px]">
                {hud.wywrotMachine.stage === 'WAIT_FLATBED' ? 'Czeka platforma' : `${Math.round(hud.wywrotMachine.progress)}%`}
              </span>
            </div>
            <p className="text-xs text-[#fde68a] mt-1">{hud.wywrotMachine.label}</p>
            <p className="text-[11px] text-[#cbd5e1] mt-0.5">
              Opony: {hud.wywrotMachine.tiresRemaining}/{hud.wywrotMachine.tiresTotal} · Części:{' '}
              {hud.wywrotMachine.partsRemaining}/{hud.wywrotMachine.partsTotal}
            </p>
            {hud.wywrotMachine.stage === 'WAIT_FLATBED' && (
              <p className="text-[11px] text-[#f87171] font-medium mt-1">
                Podstaw pustą platformę na tor W!
              </p>
            )}
            <div className="h-1.5 bg-[#090c11] mt-2">
              <div
                className={`h-full transition-all duration-150 ${
                  hud.wywrotMachine.stage === 'WAIT_FLATBED' ? 'bg-[#ef4444]' : 'bg-[#38bdf8]'
                }`}
                style={{ width: `${Math.round(hud.wywrotMachine.progress)}%` }}
              />
            </div>
          </div>
        )}

        {activeOrders.length === 0 ? (
          <p className="text-xs text-[#64748b] py-2">
            Brak aktywnych zleceń. Czekaj na zjazd z szybu S lub meldunek z KP.
          </p>
        ) : (
          <div className="space-y-2">
            {activeOrders.map((ord) => {
              const cargo = CARGO_CATALOG[ord.cargo];
              return (
                <div
                  key={ord.id}
                  className="p-2.5 bg-[#131924] border border-[#243044]"
                >
                  <div className="flex items-center justify-between text-[11px] text-[#94a3b8] mb-1">
                    <span className="font-medium text-[#cbd5e1]">
                      {ord.source === 'KP'
                        ? 'Komora Paliw'
                        : ord.source === 'WYWROT'
                        ? 'Wywrot W'
                        : 'Szyb S'}
                    </span>
                    <span className="font-mono tabular-nums text-[#eab308]">
                      +{ord.reward} zł
                    </span>
                  </div>
                  <p className="text-xs text-[#e2e8f0] leading-snug">{ord.title}</p>
                  <div className="flex items-center gap-2 mt-1.5 text-[11px] text-[#94a3b8]">
                    <span
                      className="inline-block w-2 h-2 shrink-0"
                      style={{ backgroundColor: cargo.color }}
                    />
                    <span>{cargo.shortLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>Cel: {ord.toZone}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {scheduledOrders.length > 0 && (
          <div className="mt-4 pt-3 border-t border-[#1e2633]">
            <h3 className="text-xs font-medium text-[#64748b] mb-2">
              Planowane zjazdy z szybu ({scheduledOrders.length})
            </h3>
            <div className="space-y-1.5">
              {scheduledOrders.slice(0, 4).map((ord) => (
                <div
                  key={ord.id}
                  className="flex items-center justify-between text-xs text-[#94a3b8]"
                >
                  <span className="truncate pr-2">
                    {CARGO_CATALOG[ord.cargo].shortLabel} → {ord.toZone}
                  </span>
                  <span className="font-mono text-[11px] text-[#64748b] tabular-nums shrink-0">
                    {Math.floor(ord.triggerAtSec / 60)}:
                    {String(ord.triggerAtSec % 60).padStart(2, '0')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Radio dyspozytorskie */}
      <div className="h-[220px] shrink-0 p-3.5 border-t border-[#1e2633] flex flex-col bg-[#0a0e14]">
        <div className="flex items-center gap-2 mb-2 text-xs font-medium text-[#94a3b8]">
          <Radio className="w-3.5 h-3.5 text-[#eab308]" />
          <span>Radio dyspozytorskie</span>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
          {hud.radioLog.map((msg) => (
            <div key={msg.id} className="text-xs leading-snug border-b border-[#171e2b] pb-1.5">
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <span
                  className={
                    msg.tone === 'urgent'
                      ? 'font-semibold text-[#f87171]'
                      : msg.tone === 'ok'
                      ? 'font-semibold text-[#34d399]'
                      : 'font-semibold text-[#cbd5e1]'
                  }
                >
                  {msg.sender}
                </span>
                <span className="font-mono text-[#64748b] tabular-nums">{msg.timeStr}</span>
              </div>
              <p className="text-[#cbd5e1]">{msg.text}</p>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
