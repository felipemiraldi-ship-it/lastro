import { useState } from 'react';
import { Page, useUI } from '../App';
import { useStore } from '../lib/store';
import { invoices } from '../lib/finance';
import { addDays, brl, fmtDate, parts, sum, today, ym } from '../lib/util';
import { Empty, Kpi, Money, MonthNav } from '../components/ui';
import { TxRow } from '../components/TxRow';

export default function Pendencias() {
  const s = useStore();
  const { month, setMonth } = useUI();
  const { data } = s;
  const t0 = today();
  const [kind, setKind] = useState<'D' | 'R'>('D');
  const [day, setDay] = useState<string | null>(null);
  const inMonth = data.transactions.filter(t => ym(t.eff_date) === month && t.kind !== 'T');
  const desp = inMonth.filter(t => t.amount < 0), rec = inMonth.filter(t => t.amount > 0);
  // faturas de cartão entram como um item por vencimento
  const inv = data.cards.flatMap(c => invoices(c, data.transactions).filter(i => i.month === month && !i.paid).map(i => ({ card: c, ...i })));
  const pend = data.transactions.filter(t => t.status === 'P' && !t.card_id && (kind === 'D' ? t.amount < 0 : t.amount > 0));
  const bucket = (from: string | null, to: string) => sum(pend.filter(t => (!from || t.eff_date >= from) && t.eff_date <= to).map(t => t.amount));
  const venc = sum(pend.filter(t => t.eff_date < t0).map(t => t.amount));
  const list = pend.filter(t => ym(t.eff_date) === month || t.eff_date < t0).filter(t => !day || t.eff_date === day).sort((a, b) => a.eff_date.localeCompare(b.eff_date));

  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay(); const days = new Date(y, m, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const dayTotal = (d: string) => sum(data.transactions.filter(t => t.eff_date === d && t.status === 'P' && t.kind !== 'T').map(t => t.amount));

  async function pay(ids: string[]) { await s.updateMany('transactions', ids, { status: 'C' }); s.toast('Marcado como pago', () => s.updateMany('transactions', ids, { status: 'P' })); }

  return (
    <Page title="Pendências" actions={<MonthNav month={month} onChange={m2 => { setMonth(m2); setDay(null); }} />}>
      <div className="grid g3">
        <Kpi label="Despesas do mês" value={<Money v={sum(desp.map(t => t.amount))} />} sub={<span className="mute">pago {brl(-sum(desp.filter(t => t.status === 'C').map(t => t.amount)))} · a pagar {brl(-sum(desp.filter(t => t.status === 'P').map(t => t.amount)))}</span>} />
        <Kpi label="Receitas do mês" value={<Money v={sum(rec.map(t => t.amount))} />} sub={<span className="mute">recebido {brl(sum(rec.filter(t => t.status === 'C').map(t => t.amount)))} · a receber {brl(sum(rec.filter(t => t.status === 'P').map(t => t.amount)))}</span>} />
        <Kpi label="Saldo do mês" value={<Money v={sum(inMonth.map(t => t.amount))} sign />} sub={<span className="mute">realizado {brl(sum(inMonth.filter(t => t.status === 'C').map(t => t.amount)))}</span>} />
      </div>
      <div className="grid g2 sec">
        <div className="card">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: 4, textAlign: 'center' }}>
            {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => <div key={i} className="small mute">{d}</div>)}
            {cells.map((d, i) => {
              if (!d) return <div key={i} />;
              const v = dayTotal(d); const late = d < t0 && v !== 0;
              return <button key={d} onClick={() => setDay(day === d ? null : d)} style={{ minHeight: 52, borderRadius: 10, border: d === t0 ? '2px solid var(--ink)' : '1px solid var(--line)', background: day === d ? 'var(--ink)' : v ? 'var(--panel2)' : 'transparent', color: day === d ? 'var(--bg)' : 'inherit', cursor: 'pointer', padding: 2 }}>
                <div className="num" style={{ fontWeight: 600 }}>{parts(d)[2]}</div>
                {v !== 0 && <div className={`num ${late ? 'neg' : v > 0 ? 'pos' : ''}`} style={{ fontSize: 10 }}>{Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0)}</div>}
              </button>;
            })}
          </div>
          {inv.length > 0 && <><h3 className="sec">Faturas do mês</h3><table><tbody>{inv.map(i => <tr key={i.card.id}><td>{i.card.name}<div className="small mute">vence {i.due ? fmtDate(i.due) : ''}</div></td><td className="r"><Money v={i.total} /></td></tr>)}</tbody></table></>}
        </div>
        <div className="card">
          <div className="split">
            <div className="seg" style={{ minWidth: 220 }}><button className={kind === 'D' ? 'on D' : ''} onClick={() => setKind('D')}>A pagar</button><button className={kind === 'R' ? 'on R' : ''} onClick={() => setKind('R')}>A receber</button></div>
            {day && <button className="btn sm ghost" onClick={() => setDay(null)}>{fmtDate(day)} ✕</button>}
          </div>
          <div className="grid g2" style={{ gap: 8, margin: '12px 0' }}>
            <div className="card flat kpi"><div className="l">Vencido</div><div className={`v ${venc ? 'neg' : ''}`} style={{ fontSize: 18 }}>{brl(Math.abs(venc))}</div></div>
            <div className="card flat kpi"><div className="l">Hoje</div><div className="v" style={{ fontSize: 18 }}>{brl(Math.abs(bucket(t0, t0)))}</div></div>
            <div className="card flat kpi"><div className="l">Próximos 7 dias</div><div className="v" style={{ fontSize: 18 }}>{brl(Math.abs(bucket(addDays(t0, 1), addDays(t0, 7))))}</div></div>
            <div className="card flat kpi"><div className="l">Próximos 30 dias</div><div className="v" style={{ fontSize: 18 }}>{brl(Math.abs(bucket(addDays(t0, 1), addDays(t0, 30))))}</div></div>
          </div>
          {list.length ? list.map(t => <div key={t.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', alignItems: 'center', gap: 8 }}>
            <div><div className={`small ${t.eff_date < t0 ? 'neg' : 'mute'}`} style={{ paddingLeft: 6 }}>{t.eff_date < t0 ? 'Vencido · ' : ''}{fmtDate(t.eff_date)}</div><TxRow t={t} /></div>
            <button className="btn sm" onClick={() => pay([t.id])}>{t.amount < 0 ? 'Pagar' : 'Recebido'}</button>
          </div>) : <Empty>Nada pendente {day ? 'neste dia' : 'neste mês'}.</Empty>}
        </div>
      </div>
    </Page>
  );
}
