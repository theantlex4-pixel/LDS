import { Wrench, X } from 'lucide-react';
import { BAKED_EDGES, LAMP_DEFS } from '../game/data/mineMap';
import { HudSnapshot } from '../game/types';

interface WorkshopModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onRepairTrack: (edgeId: string) => void;
  onUpgradeSwitch: (switchId: string) => void;
  onBuyLamp: (lampId: string) => void;
  onUpgradeKonwojent: () => void;
  onUpgradeTank: () => void;
  onUpgradeWinch: () => void;
  onUpgradePusherIn: () => void;
  onUpgradeCage: () => void;
  onUpgradePusherOut: () => void;
  onResetSave: () => void;
}

export function WorkshopModal({
  hud,
  onClose,
  onRepairTrack,
  onUpgradeSwitch,
  onBuyLamp,
  onUpgradeKonwojent,
  onUpgradeTank,
  onUpgradeWinch,
  onUpgradePusherIn,
  onUpgradeCage,
  onUpgradePusherOut,
  onResetSave,
}: WorkshopModalProps) {
  const repairableTracks = BAKED_EDGES.filter(
    (e) => e.repairCost > 0 && e.defaultCondition !== 'good'
  );
  const stiffSwitches = hud.switchInfo.filter((s) => s.resistance > 1);
  const upgradeLamps = LAMP_DEFS.filter((l) => l.upgradeable && l.cost);

  const konwCost = 150 * hud.konwojentLevel;
  const tankCost = 160 * hud.locoTankLevel;
  const winchCost = 150 * (hud.winchLevel + 1);
  const pusherInCost = 130 * (hud.pusherInLevel + 1);
  const cageCost = 190 * (hud.cageLevel + 1);
  const pusherOutCost = 140 * (hud.pusherOutLevel + 1);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[86vh] bg-[#0f141d] border border-[#2a364a] flex flex-col">
        <div className="px-5 py-3.5 border-b border-[#1e2633] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-4 h-4 text-[#eab308]" />
            <h2 className="font-display text-xl font-semibold text-[#f8fafc] tracking-wide">
              Warsztat i Ulepszenia Torowiska
            </h2>
          </div>
          <div className="flex items-center gap-4">
            <span className="font-mono text-sm font-semibold text-[#eab308] tabular-nums">
              Budżet: {hud.budget} zł
            </span>
            <button
              onClick={onClose}
              className="p-1.5 text-[#94a3b8] hover:text-white cursor-pointer"
              aria-label="Zamknij"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-6">
          {/* Odcinki torów */}
          <section>
            <h3 className="text-sm font-semibold text-[#e2e8f0] mb-2">
              Naprawa uszkodzonych odcinków torowiska
            </h3>
            <p className="text-xs text-[#94a3b8] mb-3">
              Na rozwalonych odcinkach podczas szybszej jazdy wypadają materiały. Naprawa trwała usuwa wyrwy na kolejne zmiany.
            </p>
            <div className="grid sm:grid-cols-2 gap-2">
              {repairableTracks.map((edge) => {
                const cond = hud.trackConditions[edge.id];
                const repaired = cond === 'good';
                const canAfford = hud.budget >= edge.repairCost;
                return (
                  <div
                    key={edge.id}
                    className="p-3 bg-[#141a24] border border-[#243044] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#f1f5f9] truncate">
                        {edge.label || edge.id}
                      </p>
                      <p className="text-[11px] text-[#94a3b8]">
                        {repaired
                          ? 'Stan: naprawiony'
                          : cond === 'damaged'
                          ? 'Stan: rozwalony (wypadanie ładunku)'
                          : 'Stan: zużyty'}
                      </p>
                    </div>
                    {repaired ? (
                      <span className="text-xs text-[#34d399] font-medium shrink-0">Gotowe</span>
                    ) : (
                      <button
                        disabled={!canAfford}
                        onClick={() => onRepairTrack(edge.id)}
                        className="px-3 py-1.5 text-xs font-mono font-semibold bg-[#eab308] text-[#090c11] hover:bg-[#facc15] disabled:bg-[#1e293b] disabled:text-[#64748b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {edge.repairCost} zł
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Ciężkie rozjazdy */}
          <section>
            <h3 className="text-sm font-semibold text-[#e2e8f0] mb-2">
              Smarowanie i regeneracja ciężkich rozjazdów
            </h3>
            <p className="text-xs text-[#94a3b8] mb-3">
              Ciężkie zwrotnice wymagają wielokrotnego klikania przez konwojenta. Po naprawie przełączają się jednym kliknięciem.
            </p>
            {stiffSwitches.length === 0 ? (
              <p className="text-xs text-[#34d399]">Wszystkie ciężkie rozjazdy zostały zregenerowane.</p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                {stiffSwitches.map((sw) => {
                  const canAfford = hud.budget >= sw.upgradeCost;
                  return (
                    <div
                      key={sw.id}
                      className="p-3 bg-[#141a24] border border-[#243044] flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="text-xs font-medium text-[#f1f5f9]">{sw.label}</p>
                        <p className="text-[11px] text-[#f59e0b]">
                          Opór: {sw.resistance} kliknięcia → 1 klik
                        </p>
                      </div>
                      <button
                        disabled={!canAfford}
                        onClick={() => onUpgradeSwitch(sw.id)}
                        className="px-3 py-1.5 text-xs font-mono font-semibold bg-[#eab308] text-[#090c11] hover:bg-[#facc15] disabled:bg-[#1e293b] disabled:text-[#64748b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {sw.upgradeCost} zł
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Oświetlenie wyrobiska */}
          <section>
            <h3 className="text-sm font-semibold text-[#e2e8f0] mb-2">
              Oświetlenie w ciemnych miejscach wyrobiska
            </h3>
            <div className="grid sm:grid-cols-2 gap-2">
              {upgradeLamps.map((lamp) => {
                const unlocked = hud.unlockedLamps.includes(lamp.id);
                const cost = lamp.cost || 120;
                const canAfford = hud.budget >= cost;
                return (
                  <div
                    key={lamp.id}
                    className="p-3 bg-[#141a24] border border-[#243044] flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-xs font-medium text-[#f1f5f9]">{lamp.label}</p>
                      <p className="text-[11px] text-[#94a3b8]">
                        {unlocked ? 'Zamontowana i świeci' : 'Ciemny odcinek'}
                      </p>
                    </div>
                    {unlocked ? (
                      <span className="text-xs text-[#34d399] font-medium shrink-0">Świeci</span>
                    ) : (
                      <button
                        disabled={!canAfford}
                        onClick={() => onBuyLamp(lamp.id)}
                        className="px-3 py-1.5 text-xs font-mono font-semibold bg-[#eab308] text-[#090c11] hover:bg-[#facc15] disabled:bg-[#1e293b] disabled:text-[#64748b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {cost} zł
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Konwojent i zbiornik LDS */}
          <section>
            <h3 className="text-sm font-semibold text-[#e2e8f0] mb-2">Załoga i lokomotywa LDS</h3>
            <div className="grid sm:grid-cols-2 gap-2">
              <div className="p-3 bg-[#141a24] border border-[#243044] flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#f1f5f9]">
                    Sprawność konwojenta (poz. {hud.konwojentLevel}/4)
                  </p>
                  <p className="text-[11px] text-[#94a3b8]">Szybsze dobieganie do rozjazdów i napraw</p>
                </div>
                {hud.konwojentLevel >= 4 ? (
                  <span className="text-xs text-[#34d399] font-medium">Maks</span>
                ) : (
                  <button
                    disabled={hud.budget < konwCost}
                    onClick={onUpgradeKonwojent}
                    className="px-3 py-1.5 text-xs font-mono font-semibold bg-[#eab308] text-[#090c11] hover:bg-[#facc15] disabled:bg-[#1e293b] disabled:text-[#64748b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {konwCost} zł
                  </button>
                )}
              </div>

              <div className="p-3 bg-[#141a24] border border-[#243044] flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#f1f5f9]">
                    Zbiornik paliwa LDS (poz. {hud.locoTankLevel}/4)
                  </p>
                  <p className="text-[11px] text-[#94a3b8]">Więcej jazdy między wizytami w KP</p>
                </div>
                {hud.locoTankLevel >= 4 ? (
                  <span className="text-xs text-[#34d399] font-medium">Maks</span>
                ) : (
                  <button
                    disabled={hud.budget < tankCost}
                    onClick={onUpgradeTank}
                    className="px-3 py-1.5 text-xs font-mono font-semibold bg-[#eab308] text-[#090c11] hover:bg-[#facc15] disabled:bg-[#1e293b] disabled:text-[#64748b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {tankCost} zł
                  </button>
                )}
              </div>

            </div>
          </section>

          <section>
            <h3 className="text-xs uppercase tracking-wider text-[#94a3b8] mb-2 font-mono">
              Mechanizmy szybu S (osobne statystyki)
            </h3>
            <div className="grid sm:grid-cols-2 gap-2">
              <div className="p-3 bg-[#141a24] border border-[#243044] flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#f1f5f9]">
                    Kołowrót (poz. {hud.winchLevel}/3)
                  </p>
                  <p className="text-[11px] text-[#94a3b8]">
                    Prędkość przyciągania pustych: {22 + hud.winchLevel * 9} px/s
                  </p>
                </div>
                {hud.winchLevel >= 3 ? (
                  <span className="text-xs text-[#34d399] font-medium">Maks</span>
                ) : (
                  <button
                    disabled={hud.budget < winchCost}
                    onClick={onUpgradeWinch}
                    className="px-3 py-1.5 text-xs font-mono font-semibold bg-[#eab308] text-[#090c11] hover:bg-[#facc15] disabled:bg-[#1e293b] disabled:text-[#64748b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {winchCost} zł
                  </button>
                )}
              </div>

              <div className="p-3 bg-[#141a24] border border-[#243044] flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#f1f5f9]">
                    Zapychak — wjazd (poz. {hud.pusherInLevel}/3)
                  </p>
                  <p className="text-[11px] text-[#94a3b8]">
                    Wpychanie pustego do klatki: {28 + hud.pusherInLevel * 10} px/s
                  </p>
                </div>
                {hud.pusherInLevel >= 3 ? (
                  <span className="text-xs text-[#34d399] font-medium">Maks</span>
                ) : (
                  <button
                    disabled={hud.budget < pusherInCost}
                    onClick={onUpgradePusherIn}
                    className="px-3 py-1.5 text-xs font-mono font-semibold bg-[#eab308] text-[#090c11] hover:bg-[#facc15] disabled:bg-[#1e293b] disabled:text-[#64748b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {pusherInCost} zł
                  </button>
                )}
              </div>

              <div className="p-3 bg-[#141a24] border border-[#243044] flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#f1f5f9]">
                    Maszyna wyciągowa / klatka (poz. {hud.cageLevel}/3)
                  </p>
                  <p className="text-[11px] text-[#94a3b8]">
                    Jazda klatki: {Math.max(1.0, 2.2 - hud.cageLevel * 0.38).toFixed(1)} s · załadunek: {Math.max(2.0, 4.4 - hud.cageLevel * 0.75).toFixed(1)} s
                  </p>
                </div>
                {hud.cageLevel >= 3 ? (
                  <span className="text-xs text-[#34d399] font-medium">Maks</span>
                ) : (
                  <button
                    disabled={hud.budget < cageCost}
                    onClick={onUpgradeCage}
                    className="px-3 py-1.5 text-xs font-mono font-semibold bg-[#eab308] text-[#090c11] hover:bg-[#facc15] disabled:bg-[#1e293b] disabled:text-[#64748b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {cageCost} zł
                  </button>
                )}
              </div>

              <div className="p-3 bg-[#141a24] border border-[#243044] flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#f1f5f9]">
                    Wypychak — wyjazd (poz. {hud.pusherOutLevel}/3)
                  </p>
                  <p className="text-[11px] text-[#94a3b8]">
                    Wypychanie pełnego na NOWE: {32 + hud.pusherOutLevel * 11} px/s
                  </p>
                </div>
                {hud.pusherOutLevel >= 3 ? (
                  <span className="text-xs text-[#34d399] font-medium">Maks</span>
                ) : (
                  <button
                    disabled={hud.budget < pusherOutCost}
                    onClick={onUpgradePusherOut}
                    className="px-3 py-1.5 text-xs font-mono font-semibold bg-[#eab308] text-[#090c11] hover:bg-[#facc15] disabled:bg-[#1e293b] disabled:text-[#64748b] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {pusherOutCost} zł
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>

        <div className="px-5 py-3 border-t border-[#1e2633] flex items-center justify-between">
          <button
            onClick={onResetSave}
            className="text-xs text-[#94a3b8] hover:text-[#f87171] cursor-pointer"
          >
            Resetuj postęp zapisany lokalnie
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold bg-[#1e293b] hover:bg-[#334155] text-white cursor-pointer"
          >
            Zamknij warsztat
          </button>
        </div>
      </div>
    </div>
  );
}
