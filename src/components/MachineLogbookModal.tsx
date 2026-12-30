import { useState } from 'react';
import { CheckSquare, ClipboardList, PenTool } from 'lucide-react';
import { PreviousShiftSummary } from '../game/types';

interface MachineLogbookModalProps {
  mode: 'start' | 'end';
  shiftNumber: number;
  clockStr: string;
  defaultSignature: string;
  previousShifts?: PreviousShiftSummary[];
  onSubmit: (signature: string) => void;
  onReroll?: () => void;
  onSkip?: () => void;
  onDisable?: () => void;
}

const START_CHECKS = [
  { id: 'brakes', label: 'Hamulce robocze i awaryjne LDS — sprawne' },
  { id: 'lights', label: 'Reflektory (przód/tył) i sygnał dźwiękowy — sprawne' },
  { id: 'fluids', label: 'Paliwo, olej i płyny eksploatacyjne — skontrolowane' },
  { id: 'safety', label: 'Gaśnica na lokomotywie i obsługa codzienna (OC) — wykonane' },
];

const END_CHECKS = [
  { id: 'parked', label: 'Lokomotywa LDS odstawiona bezpiecznie, hamulec zaciągnięty' },
  { id: 'healthy', label: 'Maszyna oddana sprawna technicznie dla kolejnej zmiany' },
  { id: 'finished', label: 'Zakończenie zmiany i zdanie pracy potwierdzone wpisem' },
];

export function MachineLogbookModal({
  mode,
  shiftNumber,
  clockStr,
  defaultSignature,
  previousShifts,
  onSubmit,
  onReroll,
  onSkip,
  onDisable,
}: MachineLogbookModalProps) {
  const items = mode === 'start' ? START_CHECKS : END_CHECKS;
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [signature, setSignature] = useState(defaultSignature || '');

  const allChecked = items.every((item) => checked[item.id]);
  const canSubmit = allChecked && signature.trim().length >= 2;

  const toggleItem = (id: string) => {
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const checkAll = () => {
    const next: Record<string, boolean> = {};
    for (const item of items) next[item.id] = true;
    setChecked(next);
  };

  return (
    <div className="absolute inset-0 z-30 bg-[#06090f]/85 flex items-center justify-center p-4">
      <div className="max-w-lg w-full bg-[#11161f] border border-[#334155] p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="flex items-center gap-2 text-[#eab308]">
            <ClipboardList className="w-5 h-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Książka Pracy Maszyny · LDS
            </span>
          </div>
          <span className="font-mono text-xs text-[#94a3b8] tabular-nums">
            Zmiana I (nr {shiftNumber}) · {clockStr}
          </span>
        </div>

        <h2 className="font-display text-3xl font-bold text-[#f8fafc] mb-2">
          {mode === 'start' ? 'Wpis rozpoczęcia zmiany (OC)' : 'Wpis zakończenia zmiany'}
        </h2>
        <p className="text-xs text-[#94a3b8] mb-3 leading-relaxed">
          {mode === 'start'
            ? 'Przed ruszeniem z Zajezdni (Z) o 06:00 wykonaj obsługę codzienną (OC) lokomotywy LDS i potwierdź wpis własnym podpisem. Pamiętaj: do 08:00 na szybie S trwają jazdy ludzi.'
            : 'Przed zejściem ze zmiany potwierdź zdanie sprawnej maszyny LDS i złóż podpis końcowy w książce pracy.'}
        </p>

        {mode === 'start' && previousShifts && previousShifts.length > 0 && (
          <div className="mb-4 p-3 bg-[#090c11] border border-[#243044] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#38bdf8]">
                Zdanie poprzednich zmian (II, III, IV)
              </div>
              {onReroll && (
                <button
                  type="button"
                  onClick={onReroll}
                  className="px-2 py-0.5 bg-[#161e2b] hover:bg-[#232f42] border border-[#2a364a] text-[10px] text-[#fde047] cursor-pointer"
                >
                  Losuj inną zmianę
                </button>
              )}
            </div>
            {previousShifts.map((ps) => (
              <div key={ps.shiftLabel} className="text-[11px] leading-snug text-[#cbd5e1]">
                <span className="font-semibold text-[#fde047]">{ps.shiftLabel}</span>{' '}
                <span className="text-[#64748b]">
                  ({ps.operator} / {ps.konwojent})
                </span>
                : {ps.summary}
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 mb-4">
          {items.map((item) => {
            const isOn = !!checked[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleItem(item.id)}
                className={`w-full text-left px-3 py-2.5 border text-xs flex items-center gap-2.5 cursor-pointer transition-colors ${
                  isOn
                    ? 'bg-[#13261d] border-[#10b981] text-[#d1fae5]'
                    : 'bg-[#161d29] border-[#263245] text-[#cbd5e1] hover:border-[#475569]'
                }`}
              >
                <CheckSquare
                  className={`w-4 h-4 shrink-0 ${isOn ? 'text-[#34d399]' : 'text-[#475569]'}`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {!allChecked && (
          <button
            type="button"
            onClick={checkAll}
            className="text-[11px] text-[#eab308] hover:underline mb-4 cursor-pointer"
          >
            Zaznacz wszystkie punkty {mode === 'start' ? 'OC' : 'zdania maszyny'}
          </button>
        )}

        <div className="mb-5">
          <label className="flex items-center gap-1.5 text-xs text-[#cbd5e1] mb-1.5">
            <PenTool className="w-3.5 h-3.5 text-[#eab308]" />
            <span>Podpis operatora LDS:</span>
          </label>
          <input
            type="text"
            value={signature}
            onChange={(e) => setSignature(e.target.value)}
            placeholder="Wpisz imię i nazwisko lub inicjały..."
            maxLength={32}
            className="w-full h-10 px-3 bg-[#090c11] border border-[#334155] focus:border-[#eab308] outline-none text-sm font-mono text-[#f8fafc]"
          />
        </div>

        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => onSubmit(signature.trim())}
          className={`w-full py-2.5 text-sm font-semibold transition-colors ${
            canSubmit
              ? 'bg-[#eab308] hover:bg-[#facc15] text-[#090c11] cursor-pointer'
              : 'bg-[#1e293b] text-[#64748b] cursor-not-allowed'
          }`}
        >
          {mode === 'start'
            ? 'Podpisz OC (06:00) i rozpocznij pracę'
            : 'Podpisz zdanie sprawnej maszyny i zakończ zmianę'}
        </button>

        {(onSkip || onDisable) && (
          <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-[#1e293b]">
            {onSkip && (
              <button
                type="button"
                onClick={onSkip}
                className="px-3 py-1.5 bg-[#161e2b] hover:bg-[#232f42] text-[#cbd5e1] text-xs cursor-pointer"
              >
                Pomiń teraz
              </button>
            )}
            {onDisable && (
              <button
                type="button"
                onClick={onDisable}
                className="px-3 py-1.5 bg-[#3f1d1d] hover:bg-[#5c2626] border border-[#7f1d1d] text-[#fecaca] text-xs cursor-pointer"
              >
                Wyłącz Książkę OC
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
