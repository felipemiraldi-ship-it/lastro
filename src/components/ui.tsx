import { useEffect, useRef, type ReactNode } from 'react';
import { brl, monthLabel, ymAdd } from '../lib/util';
import type { Category } from '../lib/types';

export const ICONS: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  card: 'M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20M6 15h4',
  pie: 'M21 12A9 9 0 1 1 12 3v9zM15 3.5A9 9 0 0 1 20.5 9H15z',
  cal: 'M4 5h16v16H4zM4 9h16M8 3v4M16 3v4M8 13h3M8 17h6',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  up: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  check: 'M4 12l5 5L20 6M4 4h16v16H4z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2.2-1.3L14 3h-4l-.3 2.4a7 7 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2.2 1.3L10 21h4l.3-2.4a7 7 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3z',
  inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  chat: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  bars: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeoff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6C3.8 8.4 2 12 2 12s4 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  moon: 'M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  auto: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18',
  calc: 'M6 3h12v18H6zM9 7h6M9 11h.01M12 11h.01M15 11h.01M9 14h.01M12 14h.01M15 14h.01M9 17h.01M12 17h.01M15 17h.01',
};
export function Icon({ name, className = 'i' }: { name: string; className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}
export function Logo() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="8" fill="#ff2e7e" />
      <path d="M10 8v13h12" stroke="#fff" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 25c3-2 5-2 8 0s5 2 8 0" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Money({ v, sign = false, className = '' }: { v: number; sign?: boolean; className?: string }) {
  const cls = v < 0 ? 'neg' : v > 0 && sign ? 'pos' : '';
  return <span className={`num ${cls} ${className}`}>{sign && v > 0 ? '+' : ''}{brl(v)}</span>;
}

export function MonthNav({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <div className="mnav">
      <button className="ib" aria-label="Mês anterior" onClick={() => onChange(ymAdd(month, -1))}>‹</button>
      <b>{monthLabel(month, true)}</b>
      <button className="ib" aria-label="Próximo mês" onClick={() => onChange(ymAdd(month, 1))}>›</button>
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal(); else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onCancel={e => { e.preventDefault(); onClose(); }} style={wide ? { width: 'min(980px,calc(100vw - 20px))' } : undefined}>
      {open && <>
        <div className="hd"><h2 style={{ margin: 0 }}>{title}</h2><button className="ib" aria-label="Fechar" onClick={onClose}>✕</button></div>
        <div className="bd">{children}</div>
        {footer && <div className="ft">{footer}</div>}
      </>}
    </dialog>
  );
}

/** Seleção hierárquica de categoria/subcategoria */
export function CategorySelect({ cats, kind, value, onChange, allowEmpty = true, id, emptyLabel = 'Sem categoria' }: { cats: Category[]; kind?: 'D' | 'R' | 'T'; value: string | null; onChange: (id: string | null) => void; allowEmpty?: boolean; id?: string; emptyLabel?: string }) {
  const roots = cats.filter(c => !c.parent_id && !c.archived && (!kind || c.kind === kind)).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <select id={id} value={value ?? ''} onChange={e => onChange(e.target.value || null)}>
      {allowEmpty && <option value="">{emptyLabel}</option>}
      {roots.map(r => {
        const subs = cats.filter(c => c.parent_id === r.id && !c.archived).sort((a, b) => a.name.localeCompare(b.name));
        return subs.length ? (
          <optgroup key={r.id} label={r.name}>
            <option value={r.id}>{r.name} (geral)</option>
            {subs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </optgroup>
        ) : <option key={r.id} value={r.id}>{r.name}</option>;
      })}
    </select>
  );
}

export function catLabel(id: string | null, cat: Map<string, Category>): string {
  const c = id ? cat.get(id) : undefined;
  if (!c) return 'Sem categoria';
  const p = c.parent_id ? cat.get(c.parent_id) : undefined;
  return p ? `${p.name} · ${c.name}` : c.name;
}

export function initials(s: string) {
  return s.replace(/[^A-Za-zÀ-ú ]/g, ' ').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '·';
}

export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }

export function Kpi({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return <div className={`card kpi ${className ?? ''}`}><div className="l">{label}</div><div className="v">{value}</div>{sub && <div className="d">{sub}</div>}</div>;
}
