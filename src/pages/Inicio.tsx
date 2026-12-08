import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Page, useUI } from '../App';
import { useStore } from '../lib/store';
import { accountBalance, accountForecast, categoryHistory, monthSummary, spendByRoot, invoices } from '../lib/finance';
import { portfolio } from '../lib/invest';
import { addDays, brl, fmtDay, monthLabel, today, ym, ymAdd, ymRange } from '../lib/util';
import { Empty, Kpi, Money, MonthNav } from '../components/ui';
import { MonthBars } from '../components/charts';
import { TxRow } from '../components/TxRow';

export default function Inicio() {
  const s = useStore();
  const { month, setMonth } = useUI();
  const { data, cat } = s;
  const t0 = today();
  const txs = data.transactions;

  if (!txs.length && !data.accounts.length) return (
    <Page title="Bem-vindo ao Lastro">
      <div className="card grid" style={{ maxWidth: 640 }}>
        <h2>Comece trazendo seu histórico</h2>
        <p className="mute" style={{ margin: 0 }}>Importe o arquivo de lançamentos exportado do Meu Planner Financeiro. Contas, cartões, categorias, parcelas e recorrências são criados automaticamente.</p>
        <div className="row"><Link className="btn acc" to="/importar">Importar histórico</Link><Link className="btn" to="/ajustes">Criar contas manualmente</Link></div>
      </div>
    </Page>
  );

  const endOfMonth = `${month}-31`;
  const accs = data.accounts.filter(a => !a.archived);
  const balNow = accs.reduce((a, c) => a + accountBalance(c, txs, t0), 0);
  const balEnd = accs.reduce((a, c) => a + accountForecast(c, txs, endOfMonth), 0);
  const sm = monthSummary(txs, month);
  const prev = monthSummary(txs, ymAdd(month, -1));
  const pf = portfolio(data.assets, data.inv_ops);
  const months = ymRange(ymAdd(month, -11), month);
  const series = months.map(m => monthSummary(txs, m));

  const spend = [...spendByRoot(txs, month, cat).entries()].sort((a, b) => b[1] - a[1]).slice(0, 7);
  const budget = new Map(data.budgets.map(b => [b.category_id, b.amount]));
  const upcoming = txs.filter(t => t.status === 'P' && t.eff_date <= addDays(t0, 15)).sort((a, b) => a.eff_date.localeCompare(b.eff_date));
  const overdue = upcoming.filter(t => t.eff_date < t0);
  const openInv = data.cards.filter(c => !c.archived).map(c => ({ c, inv: invoices(c, txs).filter(i => !i.paid && i.month >= ym(t0)).sort((a, b) => a.month.localeCompare(b.month))[0] })).filter(x => x.inv);
  const recent = [...txs].filter(t => ym(t.eff_date) === month).sort((a, b) => b.date.localeCompare(a.date) || (b.created_at ?? '').localeCompare(a.created_at ?? '')).slice(0, 8);

  return (
    <Page title="Visão geral" actions={<MonthNav month={month} onChange={setMonth} />}>
      <div className="hero">
        <div className="card ink grid" style={{ alignContent: 'space-between' }}>
          <div>
            <div className="mute small">Saldo em contas hoje</div>
            <div className="big">{brl(balNow)}</div>
          </div>
          <div className="grid g2" style={{ gap: 8 }}>
            <div><div className="mute small">Previsto fim de {monthLabel(month)}</div><div className="num" style={{ fontSize: 20 }}>{brl(balEnd)}</div></div>
            <div><div className="mute small">Investido</div><div className="num" style={{ fontSize: 20 }}>{brl(pf.total)}</div></div>
          </div>
        </div>
        <div className="card">
          <div className="split"><h3>Receitas e despesas, 12 meses</h3><div className="legend"><span><i style={{ background: 'var(--pos)' }} />Receitas</span><span><i style={{ background: 'var(--acc)' }} />Despesas</span><span><i style={{ background: 'var(--ink)' }} />Resultado</span></div></div>
          <MonthBars months={months} series={[{ name: 'Receitas', color: 'var(--pos)', values: series.map(x => x.income) }, { name: 'Despesas', color: 'var(--acc)', values: series.map(x => -x.expense) }]} line={{ name: 'Resultado', color: 'var(--ink)', values: series.map(x => x.net) }} />
        </div>
      </div>
      <div className="grid g4">
        <Kpi label={`Receitas de ${monthLabel(month)}`} value={<Money v={sm.income} />} sub={sm.pendingIn ? <span className="warn">{brl(sm.pendingIn)} a receber</span> : <Delta now={sm.income} before={prev.income} />} />
        <Kpi label={`Despesas de ${monthLabel(month)}`} value={<Money v={-sm.expense} />} sub={sm.pendingOut ? <span className="warn">{brl(-sm.pendingOut)} a pagar</span> : <Delta now={-sm.expense} before={-prev.expense} invert />} />
        <Kpi label="Resultado do mês" value={<Money v={sm.net} sign />} sub={sm.income > 0 ? <span className="mute">{Math.round((sm.net / sm.income) * 100)}% da receita</span> : null} />
        <Kpi label="Proventos acumulados" value={<Money v={pf.income} />} sub={<Link to="/investimentos" className="mute">ver carteira</Link>} />
      </div>

      {(() => {
        const alerts = [...budget.entries()].map(([id, b]) => ({ id, b, v: spendByRoot(txs, month, cat).get(id) ?? 0 })).filter(x => x.b > 0 && x.v >= x.b * 0.8).sort((a, b) => b.v / b.b - a.v / a.b);
        return alerts.length > 0 && <div className="card sec" style={{ borderLeft: '4px solid var(--acc)' }}>
          <h3>Alertas de orçamento</h3>
          <div className="row">{alerts.map(a => <span key={a.id} className={`chip ${a.v >= a.b * 0.95 ? 'a' : 'p'}`}>{cat.get(a.id)?.name}: {Math.round((a.v / a.b) * 100)}% · {brl(a.v)} de {brl(a.b)}</span>)}</div>
        </div>;
      })()}
      <div className="grid g2 sec">
        <div className="card">
          <div className="split"><h2>Para onde foi o dinheiro</h2><Link className="small mute" to="/orcamento">orçamento</Link></div>
          {spend.length ? <div className="bars">{spend.map(([id, v]) => {
            const b = budget.get(id); const h = categoryHistory(id, txs, month, cat);
            const scale = Math.max(v, b ?? 0, h.max) || 1;
            return <div className="r" key={id}><span>{cat.get(id)?.name}</span><span className="num">{brl(v)}{b ? <span className="mute small"> / {brl(b)}</span> : null}</span>
              <div className="track"><div className={`fill ${b && v > b ? 'over' : ''}`} style={{ width: `${(v / scale) * 100}%` }} />{h.avg > 0 && <div className="mark" style={{ left: `${(h.avg / scale) * 100}%` }} title={`média ${brl(h.avg)}`} />}</div></div>;
          })}<p className="small mute">O traço marca a média dos últimos 12 meses.</p></div> : <Empty>Nenhuma despesa neste mês.</Empty>}
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          <div className="card">
            <h2>Contas</h2>
            {accs.map(a => <div key={a.id} className="split" style={{ padding: '6px 0' }}><span>{a.name}</span><Money v={accountBalance(a, txs, t0)} /></div>)}
          </div>
          {openInv.length > 0 && <div className="card">
            <div className="split"><h2>Faturas abertas</h2><Link className="small mute" to="/cartoes">cartões</Link></div>
            {openInv.map(({ c, inv }) => <div key={c.id} className="split" style={{ padding: '6px 0' }}><span>{c.name} <span className="mute small">vence {inv!.due ? fmtDay(inv!.due) : ''}</span></span><Money v={inv!.total} /></div>)}
          </div>}
          <div className="card">
            <div className="split"><h2>Próximos 15 dias {overdue.length > 0 && <span className="badge">{overdue.length} atrasado{overdue.length > 1 ? 's' : ''}</span>}</h2><Link className="small mute" to="/planejamento">planejamento</Link></div>
            {upcoming.length ? <div className="txl">{upcoming.filter(t => !t.card_id).slice(0, 6).map(t => <TxRow key={t.id} t={t} showDate />)}</div> : <Empty>Nada pendente.</Empty>}
          </div>
        </div>
      </div>
      <div className="grid g2 sec">
        <Constancia />
        <Notas month={month} />
      </div>
      <div className="card sec">
        <div className="split"><h2>Últimos lançamentos</h2><Link className="small mute" to="/lancamentos">ver todos</Link></div>
        {recent.length ? <div className="txl">{recent.map(t => <TxRow key={t.id} t={t} showDate />)}</div> : <Empty>Sem lançamentos em {monthLabel(month, true)}.</Empty>}
      </div>
    </Page>
  );
}

function Delta({ now, before, invert }: { now: number; before: number; invert?: boolean }) {
  if (!before) return null;
  const d = (now - before) / Math.abs(before);
  const good = invert ? d < 0 : d > 0;
  return <span className={good ? 'pos' : 'neg'}>{d > 0 ? '▲' : '▼'} {Math.abs(Math.round(d * 100))}% vs mês anterior</span>;
}

/** Semanas seguidas em que alguém da casa lançou ou conferiu algo */
function Constancia() {
  const { data } = useStore();
  const t0 = today();
  const dow = new Date().getDay();
  const weekStart = addDays(t0, -dow);
  const weeks = Array.from({ length: 12 }, (_, i) => addDays(weekStart, -7 * (11 - i)));
  const stamps = data.transactions.map(t => (t.updated_at ?? t.created_at ?? '').slice(0, 10)).filter(Boolean);
  const active = weeks.map(w => stamps.some(d => d >= w && d <= addDays(w, 6)));
  let streak = 0; for (let i = active.length - 1; i >= 0 && active[i]; i--) streak++;
  return <div className="card">
    <div className="split"><h2>Constância</h2><span className="num">{streak} semana{streak === 1 ? '' : 's'} seguida{streak === 1 ? '' : 's'}</span></div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12,minmax(0,1fr))', gap: 6, margin: '8px 0' }}>
      {weeks.map((w, i) => <div key={w} title={`semana de ${fmtDay(w)}`} style={{ height: 28, borderRadius: 6, background: active[i] ? 'var(--pos)' : 'var(--panel2)', border: i === 11 ? '2px solid var(--ink)' : 'none' }} />)}
    </div>
    <p className="small mute" style={{ margin: 0 }}>{active[11] ? 'Semana em dia. ' : 'Ainda não houve registro nesta semana. '}Conferir as finanças toda semana é o que mantém os números confiáveis.</p>
  </div>;
}

function Notas({ month }: { month: string }) {
  const s = useStore();
  const note = s.data.notes.find(n => n.month === `${month}-01`);
  const [text, setText] = useState(note?.body ?? '');
  useEffect(() => setText(note?.body ?? ''), [note?.body, month]);
  async function save() {
    if ((note?.body ?? '') === text) return;
    try {
      if (note) { if (text.trim()) await s.update('notes', note.id, { body: text }); else await s.remove('notes', [note.id]); }
      else if (text.trim()) await s.insert('notes', [{ month: `${month}-01`, body: text }]);
      s.toast('Anotação salva');
    } catch (e: any) { s.toast(e.message); }
  }
  return <div className="card grid" style={{ gap: 8 }}>
    <h2 style={{ margin: 0 }}>Anotações de {monthLabel(month, true)}</h2>
    <textarea value={text} onChange={e => setText(e.target.value)} onBlur={save} placeholder="Ex.: IPVA em janeiro; décimo terceiro reservado para a viagem…" aria-label="Anotações do mês" />
    <span className="small mute">Salva ao sair do campo e aparece para todos da casa.</span>
  </div>;
}
