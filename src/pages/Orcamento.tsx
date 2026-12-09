import { useState } from 'react';
import { Page, useUI } from '../App';
import { useStore } from '../lib/store';
import { categoryHistory, monthSummary, spendByRoot } from '../lib/finance';
import { brl, parseMoney, round2 } from '../lib/util';
import { Kpi, Money, MonthNav } from '../components/ui';

export default function Orcamento() {
  const s = useStore();
  const { month, setMonth } = useUI();
  const { data, cat } = s;
  const spend = spendByRoot(data.transactions, month, cat);
  const budget = new Map(data.budgets.map(b => [b.category_id, b.amount]));
  const roots = data.categories.filter(c => !c.parent_id && c.kind === 'D' && !c.archived);
  const rows = roots.map(c => ({ c, real: spend.get(c.id) ?? 0, plan: budget.get(c.id) ?? 0, h: categoryHistory(c.id, data.transactions, month, cat) }))
    .filter(r => r.real || r.plan || r.h.months).sort((a, b) => b.plan - a.plan || b.real - a.real);
  const totalPlan = round2(rows.reduce((a, r) => a + r.plan, 0));
  const totalReal = round2(rows.reduce((a, r) => a + r.real, 0));
  const sm = monthSummary(data.transactions, month);
  const [edit, setEdit] = useState<Record<string, string>>({});

  async function save(id: string, v: number) {
    try {
      if (v > 0) await s.upsert('budgets', [{ category_id: id, amount: round2(v) }], 'household_id,category_id');
      else if (budget.has(id)) await s.remove('budgets', [id]);
    } catch (e: any) { s.toast(e.message); }
  }
  async function suggestAll() {
    const list = rows.filter(r => r.h.avg > 0).map(r => ({ category_id: r.c.id, amount: Math.ceil(r.h.avg / 10) * 10 }));
    await s.upsert('budgets', list, 'household_id,category_id');
    s.toast('Orçamento sugerido pela média de 12 meses');
  }

  return (
    <Page title="Orçamento" actions={<><MonthNav month={month} onChange={setMonth} /><button className="btn sm" onClick={suggestAll}>Sugerir pela média</button></>}>
      <div className="grid g4">
        <Kpi label="Planejado" value={<Money v={totalPlan} />} />
        <Kpi label="Realizado" value={<Money v={totalReal} />} sub={totalPlan ? <span className={totalReal > totalPlan ? 'neg' : 'pos'}>{Math.round((totalReal / totalPlan) * 100)}% do planejado</span> : null} />
        <Kpi label="Disponível" value={totalPlan ? <Money v={round2(totalPlan - totalReal)} sign /> : <span className="mute">—</span>} sub={totalPlan ? null : <span className="mute">defina o planejado ou use “Sugerir pela média”</span>} />
        <Kpi label="Receita do mês" value={<Money v={sm.income} />} sub={sm.income ? <span className="mute">orçamento = {Math.round((totalPlan / sm.income) * 100)}% da receita</span> : null} />
      </div>
      <div className="card sec scroll">
        <table className="stack">
          <thead><tr><th>Categoria</th><th className="r">Planejado</th><th className="r">Realizado</th><th style={{ width: '32%' }}>Uso</th><th className="r">Mín · Média · Máx (12m)</th></tr></thead>
          <tbody>{rows.map(({ c, real, plan, h }) => {
            const scale = Math.max(real, plan, h.max) || 1;
            return <tr key={c.id}>
              <td><b>{c.name}</b></td>
              <td className="r"><input inputMode="decimal" style={{ width: 120, textAlign: 'right' }} aria-label={`Planejado ${c.name}`}
                value={edit[c.id] ?? (plan ? String(plan).replace('.', ',') : '')} placeholder="—"
                onChange={e => setEdit(p => ({ ...p, [c.id]: e.target.value }))}
                onBlur={e => { const v = parseMoney(e.target.value || '0'); setEdit(p => { const n = { ...p }; delete n[c.id]; return n; }); if (Number.isFinite(v) && v !== plan) save(c.id, v); }} /></td>
              <td className="r num">{brl(real)}</td>
              <td><div className="track" title={`mín ${brl(h.min)} · máx ${brl(h.max)}`}>
                {h.months > 0 && <div className="band" style={{ left: `${(h.min / scale) * 100}%`, width: `${((h.max - h.min) / scale) * 100}%` }} />}
                <div className={`fill ${plan && real > plan ? 'over' : ''}`} style={{ width: `${(real / scale) * 100}%`, opacity: .9 }} />
                {plan > 0 && <div className="mark" style={{ left: `${(plan / scale) * 100}%`, background: 'var(--acc)' }} />}
              </div></td>
              <td className="r num small mute">{h.months ? `${brl(h.min)} · ${brl(h.avg)} · ${brl(h.max)}` : '—'}</td>
            </tr>;
          })}</tbody>
        </table>
        <p className="small mute">A faixa cinza mostra do menor ao maior gasto mensal nos últimos 12 meses; o traço rosa é o planejado. O orçamento vale para todos os meses.</p>
      </div>
    </Page>
  );
}
