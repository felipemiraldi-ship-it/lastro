// Gráficos em SVG desenhados no tamanho real do contêiner.
import { useEffect, useRef, useState } from 'react';
import { brl, monthLabel } from '../lib/util';

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [s, set] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => set({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, s] as const;
}

const kfmt = (v: number) => Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k` : v.toFixed(0);

function niceMax(v: number) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return Math.ceil(v / p / 2) * 2 * p; }

/** Barras agrupadas por mês (ex.: receitas × despesas) com linha opcional (saldo) */
export function MonthBars({ months, series, line, height = 'fig' }: {
  months: string[]; series: { name: string; color: string; values: number[] }[]; line?: { name: string; color: string; values: number[] }; height?: string;
}) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: w < 520 ? 34 : 46, r: 8, t: 14, b: 26 };
  const all = series.flatMap(s => s.values).concat(line?.values ?? []);
  const max = niceMax(Math.max(1, ...all.map(Math.abs)));
  const minV = Math.min(0, ...(line?.values ?? [0]));
  const min = minV < 0 ? -niceMax(-minV) : 0;
  const iw = Math.max(0, w - pad.l - pad.r), ih = Math.max(0, h - pad.t - pad.b);
  const x = (i: number) => pad.l + (iw / months.length) * i;
  const y = (v: number) => pad.t + ih * (1 - (v - min) / (max - min || 1));
  const bw = Math.max(2, (iw / months.length) * 0.72 / series.length);
  const ticks = [min, (min + max) / 2, max].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div className={height} ref={ref} onMouseLeave={() => setHover(null)}>
      {w > 0 && <svg role="img" aria-label="Gráfico mensal">
        {ticks.map(t => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" /><text x={pad.l - 6} y={y(t) + 4} fontSize="11" textAnchor="end" fill="var(--mute)">{kfmt(t)}</text></g>)}
        {months.map((m, i) => (
          <g key={m} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
            <rect x={x(i)} y={pad.t} width={iw / months.length} height={ih} fill={hover === i ? 'var(--panel2)' : 'transparent'} />
            {series.map((s, j) => {
              const v = s.values[i] ?? 0;
              const x0 = x(i) + (iw / months.length) * 0.14 + j * bw;
              return <rect key={s.name} x={x0} width={bw - 1} y={Math.min(y(v), y(0))} height={Math.abs(y(v) - y(0))} rx="2" fill={s.color} />;
            })}
            {(w > 520 || i % 2 === 0) && <text x={x(i) + iw / months.length / 2} y={h - 8} fontSize="11" textAnchor="middle" fill="var(--mute)">{monthLabel(m).split('/')[0]}</text>}
          </g>
        ))}
        {line && <polyline fill="none" stroke={line.color} strokeWidth="2.5" points={line.values.map((v, i) => `${x(i) + iw / months.length / 2},${y(v)}`).join(' ')} />}
        {line && line.values.map((v, i) => <circle key={i} cx={x(i) + iw / months.length / 2} cy={y(v)} r="3" fill={line.color} />)}
      </svg>}
      {hover != null && w > 0 && (
        <div className="card" style={{ position: 'absolute', top: 0, left: Math.min(Math.max(0, x(hover) - 60), w - 190), padding: '8px 12px', fontSize: 13, pointerEvents: 'none', minWidth: 180, zIndex: 2 }}>
          <b>{monthLabel(months[hover], true)}</b>
          {series.map(s => <div key={s.name} className="split"><span><i style={{ display: 'inline-block', width: 8, height: 8, background: s.color, borderRadius: 2, marginRight: 6 }} />{s.name}</span><span className="num">{brl(s.values[hover] ?? 0)}</span></div>)}
          {line && <div className="split"><span>{line.name}</span><span className="num">{brl(line.values[hover] ?? 0)}</span></div>}
        </div>
      )}
    </div>
  );
}

/** Linha simples (patrimônio, saldo projetado) com área */
export function LineChart({ labels, values, color = 'var(--pos)', second, height = 'fig' }: { labels: string[]; values: number[]; color?: string; second?: { values: number[]; color: string; name: string }; height?: string }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: w < 520 ? 36 : 48, r: 10, t: 12, b: 24 };
  const all = values.concat(second?.values ?? []);
  const rawMin = Math.min(...all, 0), rawMax = Math.max(...all, 1);
  const max = niceMax(rawMax), min = rawMin < 0 ? -niceMax(-rawMin) : 0;
  const iw = Math.max(1, w - pad.l - pad.r), ih = Math.max(1, h - pad.t - pad.b);
  const n = Math.max(1, values.length - 1);
  const x = (i: number) => pad.l + (iw * i) / n;
  const y = (v: number) => pad.t + ih * (1 - (v - min) / (max - min || 1));
  const pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <div className={height} ref={ref} onMouseLeave={() => setHover(null)}
      onMouseMove={e => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); setHover(Math.max(0, Math.min(values.length - 1, Math.round(((e.clientX - r.left - pad.l) / iw) * n)))); }}>
      {w > 0 && values.length > 0 && <svg role="img" aria-label="Gráfico de linha">
        {[min, (min + max) / 2, max].map(t => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" /><text x={pad.l - 6} y={y(t) + 4} fontSize="11" textAnchor="end" fill="var(--mute)">{kfmt(t)}</text></g>)}
        <polygon points={`${x(0)},${y(Math.max(min, 0))} ${pts} ${x(values.length - 1)},${y(Math.max(min, 0))}`} fill={color} opacity="0.12" />
        <polyline points={pts} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
        {second && <polyline points={second.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={second.color} strokeWidth="2" strokeDasharray="5 4" />}
        {labels.map((l, i) => (labels.length <= 13 || i % Math.ceil(labels.length / 8) === 0) && (w > 520 || i % 2 === 0) ? <text key={i} x={x(i)} y={h - 6} fontSize="11" textAnchor="middle" fill="var(--mute)">{l}</text> : null)}
        {hover != null && <><line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--mute)" strokeDasharray="3 3" /><circle cx={x(hover)} cy={y(values[hover])} r="4" fill={color} /></>}
      </svg>}
      {hover != null && w > 0 && (
        <div className="card" style={{ position: 'absolute', top: 0, left: Math.min(Math.max(0, x(hover) - 70), w - 170), padding: '6px 10px', fontSize: 13, pointerEvents: 'none', zIndex: 2 }}>
          <b>{labels[hover]}</b><div className="num">{brl(values[hover])}</div>
          {second && <div className="num mute">{second.name}: {brl(second.values[hover])}</div>}
        </div>
      )}
    </div>
  );
}
