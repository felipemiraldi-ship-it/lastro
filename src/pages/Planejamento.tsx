import { useMemo, useState } from 'react';
import { Page } from '../App';
import { useStore } from '../lib/store';
import { accountBalance, projectFuture, variableAverage } from '../lib/finance';
import { brl, fmtDate, monthLabel, round2, sum, today, ym, ymAdd, ymRange } from '../lib/util';
import { catLabel, Empty, Kpi, Money } from '../components/ui';
import { LineChart, MonthBars } from '../components/charts';
import { TxRow } from '../components/TxRow';

export default function Planejamento() {
  const s = useStore();
  const { data, cat } = s;
  const t0 = today(), cur = ym(t0);
  const [withVar, setWithVar] = useState(true);
  const [horizon, setHorizon] = useState(12);
  const [tab, setTab] = useState<'proj' | 'pagar' | 'recorrentes'>('proj');
  const txs = data.transactions;

  const start = data.accounts.filter(a => !a.archived).reduce((a, c) => a + accountBalance(c, txs, t0), 0);
  const proj = useMemo(() => projectFuture(txs, ymAdd(cur, 1), horizon), [txs, cur, horizon]);
  const varAvg = useMemo(() => variableAverage(txs, cur, 6), [txs, cur]);
  const pendingNow = txs.filter(t => t.status === 'P' && ym(t.eff_date) <= cur);
  const months = ymRange(cur, ymAdd(cur, horizon));
  const rows = months.map(m => {
    const items = m === cur ? pendingNow.map(t => ({ amount: t.amount })) : proj.filter(p => p.month === m);
    const fixedIn = sum(items.filter(i => i.amount > 0).map(i => i.amount));
    const fixedOut = sum(items.filter(i => i.amount < 0).map(i => i.amount));
    const vIn = withVar && m !== cur ? varAvg.in : 0, vOut = withVar && m !== cur ? varAvg.out : 0;
    return { m, inn: round2(fixedIn + vIn), out: round2(fixedOut + vOut), fixedOut, fixedIn };
  });
  let acc = start; const balance = rows.map(r => (acc = round2(acc + r.inn + r.out)));
  const minIdx = balance.indexOf(Math.min(...balance));

  const next = ymAdd(cur, 1);
  const nextRec = proj.filter(p => p.month === next && p.source === 'recorrente');
  async function launchRecurring() {
    const rowsIns = nextRec.map(p => ({ kind: (p.amount >= 0 ? 'R' : 'D') as 'R' | 'D', description: p.description, amount: p.amount, date: `${next}-${String(Math.min(28, +t0.slice(8))).padStart(2, '0')}`, eff_date: `${next}-05`, category_id: p.category_id, account_id: p.account_id, card_id: p.card_id, status: 'P' as const, recurring: true }));
    // usa o mesmo dia do mês do último lançamento da série
    for (const r of rowsIns) {
      const last = txs.filter(t => t.recurring && t.description === r.description).sort((a, b) => b.eff_date.localeCompare(a.eff_date))[0];
      if (last) { r.eff_date = `${next}-${last.eff_date.slice(8)}`; r.date = `${next}-${last.date.slice(8)}`; }
    }
    await s.insert('transactions', rowsIns);
    s.toast(`${rowsIns.length} recorrências lançadas como pendentes em ${monthLabel(next, true)}`);
  }

  async function pay(id: string) { await s.update('transactions', id, { status: 'C' }); s.toast('Marcado como pago', () => s.update('transactions', id, { status: 'P' })); }

  const pend = txs.filter(t => t.status === 'P' && !t.card_id).sort((a, b) => a.eff_date.localeCompare(b.eff_date));
  return (
    <Page title="Planejamento">
      <div className="tabs">
        <button className={tab === 'proj' ? 'on' : ''} onClick={() => setTab('proj')}>Projeção</button>
        <button className={tab === 'pagar' ? 'on' : ''} onClick={() => setTab('pagar')}>Contas a pagar e receber {pend.filter(t => t.eff_date < t0).length > 0 && <span className="badge" style={{ marginLeft: 6 }}>{pend.filter(t => t.eff_date < t0).length}</span>}</button>
        <button className={tab === 'recorrentes' ? 'on' : ''} onClick={() => setTab('recorrentes')}>Recorrências e parcelas</button>
      </div>
      {tab === 'proj' && <>
        <div className="grid g4">
          <Kpi label="Saldo hoje" value={<Money v={start} />} />
          <Kpi label={`Saldo previsto em ${monthLabel(months[months.length - 1])}`} value={<Money v={balance[balance.length - 1]} />} />
          <Kpi label="Ponto mais baixo" value={<Money v={balance[minIdx]} />} sub={<span className={balance[minIdx] < 0 ? 'neg' : 'mute'}>{monthLabel(months[minIdx], true)}</span>} />
          <Kpi label="Gasto variável médio (6m)" value={<Money v={varAvg.out} />} sub={<span className="mute">fora parcelas e recorrentes</span>} />
        </div>
        <div className="row sec">
          <label className="c"><input type="checkbox" checked={withVar} onChange={e => setWithVar(e.target.checked)} />Incluir média de gastos e receitas variáveis</label>
          <select value={horizon} onChange={e => setHorizon(+e.target.value)} style={{ width: 'auto' }} aria-label="Horizonte"><option value={6}>6 meses</option><option value={12}>12 meses</option><option value={24}>24 meses</option></select>
        </div>
        <div className="grid g2 sec">
          <div className="card"><h3>Saldo projetado</h3><LineChart labels={months.map(m => monthLabel(m))} values={balance} color={balance.some(b => b < 0) ? 'var(--acc)' : 'var(--pos)'} /></div>
          <div className="card"><h3>Entradas e saídas previstas</h3><MonthBars months={months} series={[{ name: 'Entradas', color: 'var(--pos)', values: rows.map(r => r.inn) }, { name: 'Saídas', color: 'var(--acc)', values: rows.map(r => -r.out) }]} /></div>
        </div>
        <div className="card sec scroll">
          <table className="stack"><thead><tr><th>Mês</th><th className="r">Entradas</th><th className="r">Saídas fixas</th><th className="r">Saídas totais</th><th className="r">Saldo</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={r.m}><td>{monthLabel(r.m, true)}{r.m === cur && <span className="chip" style={{ marginLeft: 6 }}>pendentes</span>}</td><td className="r num pos">{brl(r.inn)}</td><td className="r num">{brl(r.fixedOut)}</td><td className="r num neg">{brl(r.out)}</td><td className={`r num ${balance[i] < 0 ? 'neg' : ''}`}>{brl(balance[i])}</td></tr>)}</tbody></table>
          <p className="small mute">Saídas fixas = parcelas restantes + recorrências identificadas no histórico + o que já está lançado.</p>
        </div>
      </>}
      {tab === 'pagar' && <div className="card">
        {pend.length ? pend.map(t => <div key={t.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', alignItems: 'center', gap: 8 }}>
          <div><div className={`small ${t.eff_date < t0 ? 'neg' : 'mute'}`} style={{ paddingLeft: 6 }}>{t.eff_date < t0 ? 'Atrasado · ' : ''}{fmtDate(t.eff_date)}</div><TxRow t={t} /></div>
          <button className="btn sm" onClick={() => pay(t.id)}>{t.amount < 0 ? 'Pagar' : 'Recebido'}</button>
        </div>) : <Empty>Nenhuma conta pendente fora dos cartões.</Empty>}
      </div>}
      {tab === 'recorrentes' && <div className="grid g2">
        <div className="card">
          <div className="split"><h2>Recorrências de {monthLabel(next, true)}</h2>{nextRec.length > 0 && <button className="btn sm pri" onClick={launchRecurring}>Lançar como pendentes</button>}</div>
          {nextRec.length ? <table><tbody>{nextRec.map((p, i) => <tr key={i}><td>{p.description}<div className="small mute">{catLabel(p.category_id, cat)}</div></td><td className="r"><Money v={p.amount} /></td></tr>)}</tbody></table> : <Empty>Nenhuma recorrência prevista ou já lançadas.</Empty>}
        </div>
        <div className="card">
          <h2>Parcelas a vencer</h2>
          {(() => {
            const parc = proj.filter(p => p.source === 'parcela');
            const byM = months.slice(1).map(m => ({ m, v: sum(parc.filter(p => p.month === m).map(p => p.amount)) })).filter(x => x.v);
            return byM.length ? <><table><tbody>{byM.map(x => <tr key={x.m}><td>{monthLabel(x.m, true)}</td><td className="r"><Money v={x.v} /></td></tr>)}</tbody></table>
              <p className="small mute">Total ainda a pagar em parcelas: <b className="num">{brl(sum(parc.map(p => p.amount)))}</b></p></> : <Empty>Sem parcelas futuras.</Empty>;
          })()}
        </div>
      </div>}
    </Page>
  );
}
