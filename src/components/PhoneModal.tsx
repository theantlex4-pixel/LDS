import { useMemo, useState } from 'react';
import { Phone, RefreshCw, Send, X } from 'lucide-react';
import { CARGO_CATALOG } from '../game/data/cargoCatalog';
import { CargoType, HudSnapshot } from '../game/types';

interface PhoneModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onOrder: (cargo: CargoType, department: string, count: number) => void;
}

interface SurfaceManifestItem {
  id: string;
  cargo: CargoType;
  department: string;
  available: number;
}

const POOL: { cargo: CargoType; depts: string[]; maxAvail: number }[] = [
  { cargo: 'ROLKI', depts: ['T1', 'T2', 'T3'], maxAvail: 3 },
  { cargo: 'GUMY', depts: ['T1', 'T2', 'T3'], maxAvail: 2 },
  { cargo: 'OPONY_C', depts: ['C7', 'C8', 'C9'], maxAvail: 2 },
  { cargo: 'CZESCI_C', depts: ['C7', 'C8', 'C9'], maxAvail: 3 },
  { cargo: 'KASZTY', depts: ['G1', 'G2', 'G6'], maxAvail: 4 },
  { cargo: 'OBUDOWY_BLACHY', depts: ['G1', 'G2', 'G6'], maxAvail: 3 },
  { cargo: 'OBUDOWY', depts: ['G1', 'G2', 'G6'], maxAvail: 3 },
  { cargo: 'KLEJ', depts: ['G1', 'G2', 'G6'], maxAvail: 3 },
  { cargo: 'STOJAKI', depts: ['GA'], maxAvail: 3 },
  { cargo: 'KOSTKA_BETON', depts: ['G1', 'G2', 'G6', 'GA', 'GW'], maxAvail: 3 },
  { cargo: 'ZAPRAWA', depts: ['G1', 'G2', 'G6', 'GA', 'GW'], maxAvail: 2 },
  { cargo: 'RURY_GW', depts: ['GW'], maxAvail: 3 },
  { cargo: 'ZWIR', depts: ['SKKT', 'KPAP', 'C8'], maxAvail: 3 },
  { cargo: 'PIACH', depts: ['SKKT', 'KPAP', 'C8'], maxAvail: 3 },
  { cargo: 'KONTENER_F', depts: ['T1', 'T2', 'T3', 'C7', 'C8', 'C9', 'G1', 'G2', 'G6', 'GA', 'GW'], maxAvail: 2 },
  { cargo: 'PALIWO_PELNE', depts: ['KP'], maxAvail: 3 },
  { cargo: 'OLEJ_SILNIKOWY', depts: ['KP'], maxAvail: 1 },
  { cargo: 'OLEJ_HV', depts: ['KP'], maxAvail: 1 },
  { cargo: 'MW', depts: ['KMW'], maxAvail: 2 },
  { cargo: 'PUSTY', depts: ['W'], maxAvail: 3 },
];

function buildManifest(seed: number): SurfaceManifestItem[] {
  const shuffled = [...POOL].sort((a, b) => {
    const ha = Math.sin(seed * 31 + a.cargo.length * 17 + a.cargo.charCodeAt(0)) * 10000;
    const hb = Math.sin(seed * 31 + b.cargo.length * 17 + b.cargo.charCodeAt(0)) * 10000;
    return (ha - Math.floor(ha)) - (hb - Math.floor(hb));
  });
  return shuffled.slice(0, 8).map((entry, idx) => {
    const r1 = Math.abs(Math.sin(seed * 19 + idx * 73));
    const r2 = Math.abs(Math.sin(seed * 47 + idx * 29));
    const dept = entry.depts[Math.floor(r1 * entry.depts.length) % entry.depts.length];
    const available = 1 + (Math.floor(r2 * entry.maxAvail) % entry.maxAvail);
    return {
      id: `${seed}_${idx}_${entry.cargo}`,
      cargo: entry.cargo,
      department: dept,
      available,
    };
  });
}

export function PhoneModal({ hud, onClose, onOrder }: PhoneModalProps) {
  const [tab, setTab] = useState<'manifest' | 'urgent'>('manifest');
  const [seed, setSeed] = useState<number>(() => Math.floor(hud.elapsedSec / 30) + hud.shiftNumber * 13);
  const manifest = useMemo(() => buildManifest(seed), [seed]);
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [urgentDept, setUrgentDept] = useState<string>('G1');
  const [urgentCargo, setUrgentCargo] = useState<CargoType>('KASZTY');
  const [urgentCount, setUrgentCount] = useState<number>(1);

  const urgentDepts = ['T1', 'T2', 'T3', 'C7', 'C8', 'C9', 'G1', 'G2', 'G6', 'GA', 'GW', 'SKKT', 'KPAP', 'KP', 'KMW', 'W'];
  const urgentCargos = useMemo(() => {
    const matched = POOL.filter((p) => p.depts.includes(urgentDept)).map((p) => p.cargo);
    return matched.length > 0 ? matched : POOL.map((p) => p.cargo);
  }, [urgentDept]);

  const totalSelected = manifest.reduce((sum, item) => sum + (selected[item.id] || 0), 0);

  const changeQty = (id: string, max: number, delta: number) => {
    setSelected((prev) => {
      const cur = prev[id] || 0;
      const next = Math.max(0, Math.min(max, cur + delta));
      return { ...prev, [id]: next };
    });
  };

  const handleConfirm = () => {
    for (const item of manifest) {
      const qty = selected[item.id] || 0;
      if (qty > 0) {
        onOrder(item.cargo, item.department, qty);
      }
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#06090f]/80 flex items-center justify-center p-4">
      <div className="max-w-xl w-full max-h-[88vh] bg-[#0f141d] border border-[#2a364a] p-5 flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between mb-3 shrink-0">
          <div className="flex items-center gap-2 text-[#eab308]">
            <Phone className="w-4 h-4" />
            <h2 className="font-display text-2xl font-bold text-[#f8fafc]">
              Telefon — Sygnalista (Szyb S)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSeed((s) => s + 1);
                setSelected({});
              }}
              title="Zapytaj o nową listę z powierzchni"
              className="h-8 px-2.5 bg-[#161e2b] hover:bg-[#232f42] text-[#cbd5e1] text-xs flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Nowa lista</span>
            </button>
            <button
              onClick={onClose}
              className="w-8 h-8 bg-[#161e2b] hover:bg-[#232f42] text-[#cbd5e1] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Zakładki: Lista od sygnalisty (domyślna) / Pilne zamówienie na oddział */}
        <div className="flex gap-2 mb-3 shrink-0">
          <button
            type="button"
            onClick={() => setTab('manifest')}
            className={`flex-1 py-1.5 text-xs font-semibold border cursor-pointer ${
              tab === 'manifest'
                ? 'bg-[#eab308] border-[#eab308] text-[#090c11]'
                : 'bg-[#141a24] border-[#243044] text-[#cbd5e1]'
            }`}
          >
            Lista od sygnalisty
          </button>
          <button
            type="button"
            onClick={() => setTab('urgent')}
            className={`flex-1 py-1.5 text-xs font-semibold border cursor-pointer ${
              tab === 'urgent'
                ? 'bg-[#f97316] border-[#f97316] text-[#090c11]'
                : 'bg-[#141a24] border-[#243044] text-[#cbd5e1]'
            }`}
          >
            Pilne na oddział
          </button>
        </div>

        {tab === 'manifest' ? (
          <>
            <p className="text-xs text-[#94a3b8] mb-3 shrink-0">
              Sygnalista podaje materiały stojące na górze z losowo przydzielonymi oddziałami. Zaznacz, ile sztuk ma zjechać teraz na dół.
              {hud.peopleTransportActive
                ? ' (Do 08:00 trwają jazdy ludzi — zjadą po otwarciu szybu).'
                : ` W kolejce klatki: ${hud.shaftQueueCount} szt.`}
            </p>

            {/* Lista materiałów gotowych na powierzchni */}
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1 mb-4">
              {manifest.map((item) => {
                const def = CARGO_CATALOG[item.cargo];
                const qty = selected[item.id] || 0;
                return (
                  <div
                    key={item.id}
                    className={`px-3 py-2 border flex items-center justify-between gap-3 ${
                      qty > 0
                        ? 'bg-[#172130] border-[#eab308]'
                        : 'bg-[#141a24] border-[#243044]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 shrink-0"
                        style={{ backgroundColor: def.color }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#f1f5f9] truncate">{def.label}</div>
                        <div className="text-[11px] text-[#94a3b8] font-mono">
                          Oddział:{' '}
                          <span className="text-[#eab308] font-semibold">{item.department}</span> · na górze:{' '}
                          {item.available} szt.
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => changeQty(item.id, item.available, -1)}
                        disabled={qty === 0}
                        className="w-7 h-7 bg-[#090c11] border border-[#2d3a50] text-[#cbd5e1] font-mono text-sm disabled:opacity-35 cursor-pointer"
                      >
                        -
                      </button>
                      <span className="w-6 text-center font-mono text-xs font-bold text-[#f8fafc] tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => changeQty(item.id, item.available, 1)}
                        disabled={qty >= item.available}
                        className="w-7 h-7 bg-[#090c11] border border-[#2d3a50] text-[#cbd5e1] font-mono text-sm disabled:opacity-35 cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              disabled={totalSelected === 0}
              onClick={handleConfirm}
              className={`w-full py-2.5 text-sm font-semibold flex items-center justify-center gap-2 shrink-0 ${
                totalSelected > 0
                  ? 'bg-[#eab308] hover:bg-[#facc15] text-[#090c11] cursor-pointer'
                  : 'bg-[#1e293b] text-[#64748b] cursor-not-allowed'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>
                {totalSelected > 0
                  ? `Potwierdź zjazd z Szybu S (${totalSelected} szt.)`
                  : 'Wybierz ilość materiałów powyżej'}
              </span>
            </button>
          </>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-[#94a3b8]">
              Gdy dany oddział zadzwoni z pilną prośbą, wybierz docelowy oddział, materiał i ilość.
            </p>
            <div>
              <label className="block text-xs text-[#cbd5e1] mb-1.5">Oddział:</label>
              <div className="grid grid-cols-5 gap-1.5">
                {urgentDepts.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setUrgentDept(d);
                      const nextList = POOL.filter((p) => p.depts.includes(d)).map((p) => p.cargo);
                      if (nextList.length > 0 && !nextList.includes(urgentCargo)) {
                        setUrgentCargo(nextList[0]);
                      }
                    }}
                    className={`py-1.5 text-xs font-mono border cursor-pointer ${
                      urgentDept === d
                        ? 'bg-[#f97316] border-[#f97316] text-[#090c11] font-semibold'
                        : 'bg-[#141a24] border-[#243044] text-[#cbd5e1]'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#cbd5e1] mb-1.5">Materiał:</label>
              <select
                value={urgentCargo}
                onChange={(e) => setUrgentCargo(e.target.value as CargoType)}
                className="w-full h-9 px-2.5 bg-[#090c11] border border-[#2d3a50] text-xs text-[#f1f5f9]"
              >
                {urgentCargos.map((c) => (
                  <option key={c} value={c}>
                    {CARGO_CATALOG[c].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#cbd5e1]">Ilość:</span>
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setUrgentCount(n)}
                  className={`w-10 h-8 font-mono text-xs font-bold border cursor-pointer ${
                    urgentCount === n
                      ? 'bg-[#f97316] border-[#f97316] text-[#090c11]'
                      : 'bg-[#141a24] border-[#243044] text-[#cbd5e1]'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                onOrder(urgentCargo, urgentDept, urgentCount);
                onClose();
              }}
              className="w-full py-2.5 bg-[#f97316] hover:bg-[#fb923c] text-[#090c11] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>
                Pilny zjazd: {urgentCount}× {CARGO_CATALOG[urgentCargo].shortLabel} ({urgentDept})
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
