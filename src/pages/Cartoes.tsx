import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../App';
import { useStore } from '../lib/store';
import { invoices, rootOf } from '../lib/finance';
import { brl, fmtDate, monthLabel, pct, sum, today, ym, ymAdd, ymRange } from '../lib/util';
import { Empty, Kpi, Money } from '../components/ui';
import { MonthBars } from '../components/charts';
import { TxRow } from '../components/TxRow';

export default function Cartoes() {
  const s = useStore();
  const { data, cat } = s;
  const cards = data.cards.filter(c => !c.archived);
  const [cid, setCid] = useState(cards[0]?.id ?? '');
  const card = cards.find(c => c.id === cid) ?? cards[0];
  const invs = useMemo(() => card ? invoices(card, data.transactions) : [], [card, data.transactions]);
  const cur = invs.filter(i => !i.paid).sort((a, b) => a.month.localeCompare(b.month))[0]?.month ?? invs[0]?.month;
  const [im, setIm] = useState<string | null>(null);
  const inv = invs.find(i => i.month === (im ?? cur));
  const [byHolder, setByHolder] = useState(false);

  if (!cards.length) return <Page title="Cartões"><Empty>Nenhum cartão cadastrado. <Link to="/ajustes">Cadastrar cartão</Link></Empty></Page>;

  const futureOpen = sum(data.transactions.filter(t => t.card_id === card.id && t.status === 'P').map(t => t.amount));
  const byCat = new Map<string, number>();
  for (const t of inv?.items ?? []) { const r = rootOf(t.category_id, cat); const k = r?.name ?? 'Sem categoria'; byCat.set(k, (byCat.get(k) ?? 0) - t.amount); }
  const holders = new Map<string, number>();
  for (const t of inv?.items ?? []) { const k = t.note?.match(/final \d{4}.*$/i)?.[0] ?? 'Sem identificação'; holders.set(k, (holders.get(k) ?? 0) + t.amount); }

  async function pay() {
    if (!inv) return;
    const ids = inv.items.filter(t => t.status === 'P').map(t => t.id);
    await s.updateMany('transactions', ids, { status: 'C' });
    s.toast(`Fatura de ${monthLabel(inv.month)} marcada como paga`, () => s.updateMany('transactions', ids, { status: 'P' }));
  }

  return (
    <Page title="Cartões" actions={<Link className="btn sm" to={`/conciliar?card=${card.id}${inv ? `&due=${inv.due}` : ''}`}>Conciliar fatura</Link>}>
      <div className="tabs">{cards.map(c => <button key={c.id} className={c.id === card.id ? 'on' : ''} onClick={() => { setCid(c.id); setIm(null); }}>{c.name}</button>)}</div>
      <div className="grid g4">
        <Kpi label={inv ? `Fatura ${monthLabel(inv.month, true)}` : 'Fatura'} value={<Money v={inv?.total ?? 0} />} sub={inv ? (inv.paid ? <span className="chip g">paga</span> : <span className="chip p">vence {inv.due ? fmtDate(inv.due) : ''}</span>) : null} />
        <Kpi label="Comprometido (faturas abertas)" value={<Money v={futureOpen} />} sub={card.credit_limit ? <><span className="mute">limite livre {brl(card.credit_limit + futureOpen)} · {pct(-futureOpen / card.credit_limit)} usado</span><div className="prog" style={{ marginTop: 6 }}><i style={{ width: `${Math.min(100, (-futureOpen / card.credit_limit) * 100)}%`, background: -futureOpen / card.credit_limit > .8 ? 'var(--acc)' : 'var(--pos)' }} /></div></> : <span className="mute">defina o limite em Ajustes</span>} />
        <Kpi label="Fechamento / vencimento" value={<span className="num">dia {card.closing_day} / {card.due_day}</span>} />
        <Kpi label="Itens na fatura" value={<span className="num">{inv?.items.length ?? 0}</span>} sub={inv && <span className="mute">{inv.items.filter(t => t.inst_of).length} parcelas · {inv.items.filter(t => t.recurring).length} recorrentes</span>} />
      </div>
      {(() => { const ms = ymRange(ymAdd(ym(today()), -11), ymAdd(ym(today()), 1)); const by = new Map(invs.map(i => [i.month, -i.total]));
        return <div className="card sec"><h3>Faturas de {card.name}, últimos 12 meses</h3><MonthBars height="fig short" months={ms} series={[{ name: 'Fatura', color: 'var(--acc)', values: ms.map(m => by.get(m) ?? 0) }]} /></div>; })()}
      <div className="row sec" style={{ marginTop: 16 }}>
        <select value={inv?.month ?? ''} onChange={e => setIm(e.target.value)} style={{ width: 'auto' }} aria-label="Fatura">
          {invs.map(i => <option key={i.month} value={i.month}>{monthLabel(i.month, true)} · {brl(i.total)}{i.paid ? ' · paga' : ''}{i.month > ym(today()) ? ' · futura' : ''}</option>)}
        </select>
        {inv && !inv.paid && <button className="btn pri sm" onClick={pay}>Marcar fatura como paga</button>}
        <label className="c small"><input type="checkbox" checked={byHolder} onChange={e => setByHolder(e.target.checked)} />Separar por cartão adicional</label>
      </div>
      <div className="grid g2 sec">
        <div className="card">
          <h2>Lançamentos da fatura</h2>
          {inv ? (byHolder ? [...holders.keys()].map(h => <div key={h}><div className="day"><span>{h}</span><span className="num">{brl(holders.get(h)!)}</span></div>
            {inv.items.filter(t => (t.note?.match(/final \d{4}.*$/i)?.[0] ?? 'Sem identificação') === h).map(t => <TxRow key={t.id} t={t} showDate />)}</div>)
            : <div className="txl">{inv.items.map(t => <TxRow key={t.id} t={t} showDate />)}</div>) : <Empty>Sem faturas.</Empty>}
        </div>
        <div className="card" style={{ alignSelf: 'start' }}>
          <h2>Por categoria</h2>
          <div className="bars">{[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => {
            const max = Math.max(...byCat.values());
            return <div className="r" key={k}><span>{k}</span><span className="num">{brl(v)}</span><div className="track"><div className="fill" style={{ width: `${(v / max) * 100}%` }} /></div></div>;
          })}</div>
          <h2 className="sec">Histórico de faturas</h2>
          <table><thead><tr><th>Vencimento</th><th className="r">Total</th><th>Situação</th></tr></thead>
            <tbody>{invs.slice(0, 14).map(i => <tr key={i.month} className="click" onClick={() => setIm(i.month)}><td>{monthLabel(i.month, true)}</td><td className="r num">{brl(i.total)}</td><td>{i.paid ? <span className="chip g">paga</span> : <span className="chip p">aberta</span>}</td></tr>)}</tbody></table>
        </div>
      </div>
    </Page>
  );
}
