import { Fragment, useMemo, useState } from 'react';
import { Page, useUI } from '../App';
import { useStore } from '../lib/store';
import { monthSummary, rootOf, spendByRoot } from '../lib/finance';
import { brl, monthLabel, pct, round2, sum, ym, ymRange } from '../lib/util';
import { Kpi, Money, MonthNav } from '../components/ui';
import { MonthBars } from '../components/charts';
import type { Tx } from '../lib/types';

export default function Analises() {
  const [tab, setTab] = useState<'mes' | 'ano' | 'matriz'>('mes');
  return (
    <Page title="Análises">
      <div className="tabs">
        <button className={tab === 'mes' ? 'on' : ''} onClick={() => setTab('mes')}>Balanço do mês</button>
        <button className={tab === 'ano' ? 'on' : ''} onClick={() => setTab('ano')}>Ano</button>
        <button className={tab === 'matriz' ? 'on' : ''} onClick={() => setTab('matriz')}>Planejamento e controle</button>
      </div>
      {tab === 'mes' && <Mes />}
      {tab === 'ano' && <Ano />}
      {tab === 'matriz' && <Matriz />}
    </Page>
  );
}

function Mes() {
  const { data, cat } = useStore();
  const { month, setMonth } = useUI();
  const sm = monthSummary(data.transactions, month);
  const spend = [...spendByRoot(data.transactions, month, cat).entries()].sort((a, b) => b[1] - a[1]);
  const budget = new Map(data.budgets.map(b => [b.category_id, b.amount]));
  const [sel, setSel] = useState<string | null>(null);
  const selId = sel ?? spend[0]?.[0];
  const subs = new Map<string, number>();
  for (const t of data.transactions) {
    if (ym(t.eff_date) !== month || t.kind !== 'D' || rootOf(t.category_id, cat)?.id !== selId) continue;
    const c = t.category_id ? cat.get(t.category_id) : undefined;
    const k = c?.parent_id ? c.name : '(geral)';
    subs.set(k, round2((subs.get(k) ?? 0) - t.amount));
  }
  const cards = data.cards.filter(c => !c.archived).map(c => ({ c, v: -sum(data.transactions.filter(t => t.card_id === c.id && ym(t.eff_date) === month).map(t => t.amount)) })).filter(x => x.v || x.c.credit_limit);
  return <>
    <div className="row" style={{ marginBottom: 16 }}><MonthNav month={month} onChange={setMonth} /></div>
    <div className="grid g4">
      <Kpi label="Entradas" value={<Money v={sm.income} />} />
      <Kpi label="Saídas" value={<Money v={sm.expense} />} />
      <Kpi label="Saldo" value={<Money v={sm.net} sign />} />
      <Kpi label="Despesas ÷ receitas" value={<span className="num">{sm.income ? pct(-sm.expense / sm.income) : '—'}</span>} sub={<div className="prog" style={{ marginTop: 6 }}><i style={{ width: `${Math.min(100, sm.income ? (-sm.expense / sm.income) * 100 : 0)}%`, background: -sm.expense > sm.income ? 'var(--acc)' : 'var(--pos)' }} /></div>} />
    </div>
    <div className="grid g2 sec">
      <div className="card"><h3>Realizado × planejado</h3>
        <div className="bars">{spend.map(([id, v]) => { const b = budget.get(id); return <div className="r" key={id} style={{ cursor: 'pointer' }} onClick={() => setSel(id)}>
          <span style={{ fontWeight: id === selId ? 600 : 400 }}>{cat.get(id)?.name}</span>
          <span className="num">{brl(v)} <span className={`small ${b ? (v > b ? 'neg' : 'mute') : 'mute'}`}>{b ? pct(v / b) : 'sem planejamento'}</span></span>
          <div className="track"><div className={`fill ${b && v > b ? 'over' : ''}`} style={{ width: `${Math.min(100, b ? (v / b) * 100 : 100)}%`, opacity: b ? 1 : .35 }} /></div></div>; })}</div>
      </div>
      <div className="card"><h3>% de cada categoria sobre a receita</h3>
        <div className="bars">{spend.map(([id, v]) => <div className="r" key={id}><span>{cat.get(id)?.name}</span><span className="num">{sm.income ? pct(v / sm.income) : '—'}</span><div className="track"><div className="fill" style={{ width: `${sm.income ? Math.min(100, (v / sm.income) * 100 * 3) : 0}%`, background: 'var(--bC)' }} /></div></div>)}</div>
        <p className="small mute">Barra em escala 3× para leitura.</p>
      </div>
    </div>
    <div className="grid g2 sec">
      <div className="card"><h3>Detalhe: {selId ? cat.get(selId)?.name : '—'}</h3>
        <table><tbody>{[...subs.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => <tr key={k}><td>{k}</td><td className="r num">{brl(v)}</td><td className="r num mute">{pct(v / (sum([...subs.values()]) || 1))}</td></tr>)}</tbody></table>
      </div>
      <div className="card"><h3>Gastos com cartões</h3>
        <table><tbody>{cards.map(({ c, v }) => <tr key={c.id}><td>{c.name}</td><td className="r num">{brl(v)}</td><td className="r small mute">{c.credit_limit ? `${pct(v / c.credit_limit)} do limite` : ''}</td></tr>)}</tbody></table>
        <p className="small mute">Total das faturas do mês: <b className="num">{brl(sum(cards.map(x => x.v)))}</b></p>
      </div>
    </div>
  </>;
}

function Ano() {
  const { data, cat } = useStore();
  const { month } = useUI();
  const [year, setYear] = useState(month.slice(0, 4));
  const months = ymRange(`${year}-01`, `${year}-12`);
  const rows = months.map(m => monthSummary(data.transactions, m));
  const planned = sum(data.budgets.map(b => b.amount));
  const inYear = (t: Tx) => t.eff_date.startsWith(year) && t.kind !== 'T';
  const byRoot = (sign: 1 | -1) => {
    const m = new Map<string, number>();
    for (const t of data.transactions) if (inYear(t) && Math.sign(t.amount) === sign) { const r = rootOf(t.category_id, cat); const k = r?.name ?? 'Sem categoria'; m.set(k, round2((m.get(k) ?? 0) + Math.abs(t.amount))); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const bySub = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of data.transactions) if (inYear(t) && t.amount < 0 && t.category_id) { const c = cat.get(t.category_id); if (!c) continue; const p = c.parent_id ? cat.get(c.parent_id) : undefined; const k = p ? `${p.name} · ${c.name}` : c.name; m.set(k, round2((m.get(k) ?? 0) - t.amount)); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data.transactions, cat, year]); // eslint-disable-line react-hooks/exhaustive-deps
  const rec = byRoot(1), des = byRoot(-1);
  const years = [...new Set(data.transactions.map(t => t.eff_date.slice(0, 4)))].sort().reverse();
  const totIn = sum(rec.map(x => x[1])), totOut = sum(des.map(x => x[1]));
  const Rank = ({ list, total, color }: { list: [string, number][]; total: number; color: string }) => <div className="bars">{list.slice(0, 14).map(([k, v]) => <div className="r" key={k}><span>{k}</span><span className="num">{brl(v)} <span className="small mute">{pct(v / (total || 1))}</span></span><div className="track"><div className="fill" style={{ width: `${(v / (list[0]?.[1] || 1)) * 100}%`, background: color }} /></div></div>)}</div>;
  return <>
    <div className="row" style={{ marginBottom: 16 }}><select value={year} onChange={e => setYear(e.target.value)} style={{ width: 'auto' }} aria-label="Ano">{(years.length ? years : [year]).map(y => <option key={y}>{y}</option>)}</select></div>
    <div className="grid g3">
      <Kpi label={`Receitas ${year}`} value={<Money v={totIn} />} />
      <Kpi label={`Despesas ${year}`} value={<Money v={-totOut} />} />
      <Kpi label="Saldo do ano" value={<Money v={round2(totIn - totOut)} sign />} sub={totIn ? <span className="mute">taxa de poupança {pct((totIn - totOut) / totIn)}</span> : null} />
    </div>
    <div className="card sec"><div className="split"><h3>Receitas e despesas por mês</h3><div className="legend"><span><i style={{ background: 'var(--pos)' }} />Receitas</span><span><i style={{ background: 'var(--acc)' }} />Despesas</span>{planned > 0 && <span><i style={{ background: 'var(--ink)' }} />Despesa planejada</span>}</div></div>
      <MonthBars months={months} series={[{ name: 'Receitas', color: 'var(--pos)', values: rows.map(r => r.income) }, { name: 'Despesas', color: 'var(--acc)', values: rows.map(r => -r.expense) }]} line={planned > 0 ? { name: 'Planejado', color: 'var(--ink)', values: months.map(() => planned) } : undefined} />
    </div>
    <div className="grid g2 sec">
      <div className="card"><h3>Despesas por categoria</h3><Rank list={des} total={totOut} color="var(--acc)" /></div>
      <div className="card"><h3>Receitas por categoria</h3><Rank list={rec} total={totIn} color="var(--pos)" /></div>
    </div>
    <div className="card sec"><h3>Despesas por subcategoria</h3><Rank list={bySub} total={totOut} color="var(--ink)" /></div>
  </>;
}

/** Matriz categorias × meses, como uma planilha de planejamento e controle */
function Matriz() {
  const { data, cat } = useStore();
  const { month } = useUI();
  const [year, setYear] = useState(month.slice(0, 4));
  const [open, setOpen] = useState<Set<string>>(new Set());
  const months = ymRange(`${year}-01`, `${year}-12`);
  const val = useMemo(() => {
    const m = new Map<string, number>(); // `${catId}|${ym}`
    for (const t of data.transactions) {
      if (!t.eff_date.startsWith(year) || t.kind === 'T' || !t.category_id) continue;
      const mm = ym(t.eff_date); const c = cat.get(t.category_id); if (!c) continue;
      for (const id of [c.id, c.parent_id].filter(Boolean) as string[]) { const k = `${id}|${mm}`; m.set(k, round2((m.get(k) ?? 0) + t.amount)); }
    }
    return m;
  }, [data.transactions, cat, year]);
  const rows = months.map(m => monthSummary(data.transactions, m));
  let acc = 0; const accum = rows.map(r => (acc = round2(acc + r.net)));
  const section = (kind: 'R' | 'D') => data.categories.filter(c => !c.parent_id && c.kind === kind && !c.archived).sort((a, b) => a.name.localeCompare(b.name));
  const cell = (id: string, m: string) => { const v = val.get(`${id}|${m}`); return v ? brl(Math.abs(v)).replace('R$', '').trim() : '—'; };
  const total = (id: string) => brl(Math.abs(sum(months.map(m => val.get(`${id}|${m}`) ?? 0)))).replace('R$', '').trim();
  const Section = ({ kind, label }: { kind: 'R' | 'D'; label: string }) => <>
    <tr style={{ background: 'var(--panel2)' }}><td><b>{label}</b></td>{rows.map((r, i) => <td key={i} className="r num"><b>{brl(kind === 'R' ? r.income : -r.expense).replace('R$', '').trim()}</b></td>)}<td className="r num"><b>{brl(kind === 'R' ? sum(rows.map(r => r.income)) : -sum(rows.map(r => r.expense))).replace('R$', '').trim()}</b></td></tr>
    {section(kind).map(c => <Fragment key={c.id}>
      <tr className="click" onClick={() => setOpen(o => { const n = new Set(o); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })}>
        <td style={{ whiteSpace: 'nowrap' }}>{data.categories.some(x => x.parent_id === c.id) ? (open.has(c.id) ? '▾ ' : '▸ ') : '  '}{c.name}</td>
        {months.map(m => <td key={m} className="r num">{cell(c.id, m)}</td>)}<td className="r num"><b>{total(c.id)}</b></td></tr>
      {open.has(c.id) && data.categories.filter(x => x.parent_id === c.id).sort((a, b) => a.name.localeCompare(b.name)).map(sc =>
        <tr key={sc.id} className="small"><td style={{ paddingLeft: 28, whiteSpace: 'nowrap' }} className="mute">{sc.name}</td>{months.map(m => <td key={m} className="r num mute">{cell(sc.id, m)}</td>)}<td className="r num mute">{total(sc.id)}</td></tr>)}
    </Fragment>)}
  </>;
  const years = [...new Set(data.transactions.map(t => t.eff_date.slice(0, 4)))].sort().reverse();
  return <div className="card">
    <div className="split"><select value={year} onChange={e => setYear(e.target.value)} style={{ width: 'auto' }} aria-label="Ano">{(years.length ? years : [year]).map(y => <option key={y}>{y}</option>)}</select><span className="small mute">Clique numa categoria para abrir as subcategorias. Valores pela data de efetivação.</span></div>
    <div className="scroll" style={{ marginTop: 12 }}><table style={{ fontSize: 13 }}>
      <thead><tr><th>Categoria</th>{months.map(m => <th key={m} className="r">{monthLabel(m)}</th>)}<th className="r">Total</th></tr></thead>
      <tbody>
        <Section kind="R" label="Receitas" />
        <Section kind="D" label="Despesas" />
        <tr style={{ background: 'var(--panel2)' }}><td><b>Saldo mensal</b></td>{rows.map((r, i) => <td key={i} className={`r num ${r.net < 0 ? 'neg' : ''}`}><b>{brl(r.net).replace('R$', '').trim()}</b></td>)}<td className="r num"><b>{brl(sum(rows.map(r => r.net))).replace('R$', '').trim()}</b></td></tr>
        <tr><td><b>Saldo acumulado</b></td>{accum.map((v, i) => <td key={i} className={`r num ${v < 0 ? 'neg' : ''}`}>{brl(v).replace('R$', '').trim()}</td>)}<td /></tr>
      </tbody>
    </table></div>
  </div>;
}
