import { useState } from 'react';
import { BookOpen, Plus, X } from 'lucide-react';
import { CARGO_CATALOG } from '../game/data/cargoCatalog';
import { CargoType, HudSnapshot } from '../game/types';

interface MaterialLogbookModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onAddManualEntry: (cargo: CargoType, department: string, count: number) => void;
  onIncrementDisbursed: () => void;
}

const LOGGABLE_CARGOS: CargoType[] = [
  'ROLKI',
  'GUMY',
  'OPONY_C',
  'CZESCI_C',
  'KASZTY',
  'OBUDOWY_BLACHY',
  'OBUDOWY',
  'KLEJ',
  'STOJAKI',
  'KOSTKA_BETON',
  'ZAPRAWA',
  'RURY_GW',
  'ZWIR',
  'PIACH',
  'KONTENER_F',
  'MW',
  'PALIWO_PELNE',
  'OLEJ_SILNIKOWY',
  'OLEJ_HV',
];

const DEPT_LIST = ['T1', 'T2', 'T3', 'C7', 'C8', 'C9', 'G1', 'G2', 'G6', 'GA', 'GW', 'SKKT', 'KPAP', 'KP', 'KMW', 'R'];

export function MaterialLogbookModal({
  hud,
  onClose,
  onAddManualEntry,
  onIncrementDisbursed,
}: MaterialLogbookModalProps) {
  const [cargo, setCargo] = useState<CargoType>('ROLKI');
  const [dept, setDept] = useState<string>('T1');
  const [count, setCount] = useState<number>(1);

  const totalOnTracks = hud.stockSummary.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="fixed inset-0 z-40 bg-[#06090f]/80 flex items-center justify-center p-4">
      <div className="max-w-3xl w-full max-h-[88vh] bg-[#0f141d] border border-[#2a364a] p-5 flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between mb-4 shrink-0">
          <div className="flex items-center gap-2 text-[#eab308]">
            <BookOpen className="w-5 h-5" />
            <h2 className="font-display text-2xl font-bold text-[#f8fafc]">
              Książka Materiałów · Zmiana I ({hud.shiftClockStr})
            </h2>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 bg-[#161e2b] hover:bg-[#232f42] text-[#cbd5e1] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Górne kafelki: WYDAŁ (sama liczba!) + STAN OGÓLNY */}
        <div className="grid grid-cols-2 gap-3 mb-4 shrink-0">
          <div className="p-3.5 bg-[#141a24] border border-[#243044] flex items-center justify-between">
            <div>
              <span className="block text-xs text-[#94a3b8]">Wydał (łącznie sztuk)</span>
              <strong className="font-mono text-3xl text-[#34d399] tabular-nums">
                {hud.disbursedCount}
              </strong>
            </div>
            <button
              type="button"
              onClick={onIncrementDisbursed}
              title="Ręcznie dopisz +1 wydaną jednostkę"
              className="h-9 px-3 bg-[#1e293b] hover:bg-[#334155] text-[#e2e8f0] text-xs font-mono flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+1 wydał</span>
            </button>
          </div>
          <div className="p-3.5 bg-[#141a24] border border-[#243044]">
            <span className="block text-xs text-[#94a3b8]">Stan ogólny na dole (wszystkie jednostki)</span>
            <strong className="font-mono text-3xl text-[#eab308] tabular-nums">
              {totalOnTracks} szt.
            </strong>
          </div>
        </div>

        {/* Dwie kolumny: ZESZŁO Z SZYBU (materiał + oddział) | STAN OGÓLNY (co i ile mamy) */}
        <div className="grid md:grid-cols-2 gap-4 flex-1 min-h-0 overflow-hidden">
          {/* Lewa: Ewidencja — co zeszło i na jaki oddział */}
          <div className="bg-[#121822] border border-[#243044] p-3.5 flex flex-col min-h-0">
            <h3 className="text-xs font-semibold text-[#f1f5f9] uppercase tracking-wide mb-2 shrink-0">
              Zeszło z szybu (materiał → oddział)
            </h3>

            {/* Ręczny wpis do książki */}
            <div className="flex flex-wrap gap-1.5 mb-3 pb-3 border-b border-[#1e2633] shrink-0">
              <select
                value={cargo}
                onChange={(e) => setCargo(e.target.value as CargoType)}
                className="flex-1 min-w-[120px] h-8 px-2 bg-[#090c11] border border-[#2d3a50] text-xs text-[#e2e8f0]"
              >
                {LOGGABLE_CARGOS.map((c) => (
                  <option key={c} value={c}>
                    {CARGO_CATALOG[c].shortLabel}
                  </option>
                ))}
              </select>
              <select
                value={dept}
                onChange={(e) => setDept(e.target.value)}
                className="w-16 h-8 px-1.5 bg-[#090c11] border border-[#2d3a50] text-xs font-mono text-[#e2e8f0]"
              >
                {DEPT_LIST.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={20}
                value={count}
                onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))}
                className="w-12 h-8 px-1.5 bg-[#090c11] border border-[#2d3a50] text-xs font-mono text-[#e2e8f0]"
              />
              <button
                type="button"
                onClick={() => onAddManualEntry(cargo, dept, count)}
                className="h-8 px-2.5 bg-[#eab308] hover:bg-[#facc15] text-[#090c11] text-xs font-semibold cursor-pointer"
              >
                Wpisz
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
              {hud.materialLog.length === 0 ? (
                <p className="text-xs text-[#64748b] py-3">
                  Brak wpisów zjazdów. Zjazdy z szybu S dopisują się automatycznie, możesz też wpisać ręcznie powyżej.
                </p>
              ) : (
                hud.materialLog.map((entry) => {
                  const def = CARGO_CATALOG[entry.cargo];
                  return (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between text-xs px-2.5 py-1.5 bg-[#161e2b] border border-[#232f42]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[11px] text-[#64748b]">{entry.timeStr}</span>
                        <span
                          className="w-2 h-2 shrink-0"
                          style={{ backgroundColor: def.color }}
                        />
                        <span className="text-[#e2e8f0] truncate">{def.shortLabel}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono">
                        <span className="px-1.5 py-0.5 bg-[#090c11] text-[#eab308] text-[11px]">
                          {entry.department}
                        </span>
                        <span className="text-[#cbd5e1] tabular-nums">{entry.count} szt.</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Prawa: Stan ogólny — co i ile mamy aktualnie na dole */}
          <div className="bg-[#121822] border border-[#243044] p-3.5 flex flex-col min-h-0">
            <h3 className="text-xs font-semibold text-[#f1f5f9] uppercase tracking-wide mb-2 shrink-0">
              Stan ogólny (co i ile mamy na torach)
            </h3>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
              {hud.stockSummary.map((row) => {
                const def = CARGO_CATALOG[row.cargo];
                return (
                  <div
                    key={row.cargo}
                    className="flex items-center justify-between text-xs px-2.5 py-1.5 bg-[#161e2b] border border-[#232f42]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 shrink-0"
                        style={{ backgroundColor: def.color }}
                      />
                      <span className="text-[#e2e8f0] truncate">{def.label}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono">
                      {row.departments.length > 0 && (
                        <span className="text-[11px] text-[#94a3b8]">
                          ({row.departments.join(', ')})
                        </span>
                      )}
                      <strong className="text-[#eab308] tabular-nums">{row.count} szt.</strong>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
