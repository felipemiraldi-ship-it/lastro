import { useMemo, useState } from 'react';
import { Page, useUI } from '../App';
import { useStore } from '../lib/store';
import { brl, fmtDate, norm, sum, ym } from '../lib/util';
import { catLabel, CategorySelect, Empty, Money, MonthNav } from '../components/ui';
import { TxRow } from '../components/TxRow';
import { exportXlsx } from '../lib/exporter';

export default function Lancamentos() {
  const s = useStore();
  const { month, setMonth } = useUI();
  const { data, cat } = s;
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [catF, setCatF] = useState<string | null>(null);
  const [accF, setAccF] = useState('');
  const [status, setStatus] = useState('');
  const [allMonths, setAll] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkCat, setBulkCat] = useState<string | null>(null);

  const list = useMemo(() => {
    const nq = norm(q);
    const catIds = catF ? new Set([catF, ...data.categories.filter(c => c.parent_id === catF).map(c => c.id)]) : null;
    return data.transactions.filter(t =>
      (allMonths || ym(t.eff_date) === month) &&
      (!kind || t.kind === kind) &&
      (!catIds || (t.category_id && catIds.has(t.category_id))) &&
      (!accF || (accF.startsWith('c:') ? t.card_id === accF.slice(2) : t.account_id === accF && !t.card_id)) &&
      (!status || t.status === status) &&
      (!nq || norm(`${t.description} ${t.bank_text ?? ''} ${t.note ?? ''} ${catLabel(t.category_id, cat)} ${t.amount.toFixed(2).replace('.', ',')}`).includes(nq))
    ).sort((a, b) => b.eff_date.localeCompare(a.eff_date) || b.date.localeCompare(a.date));
  }, [data.transactions, data.categories, q, kind, catF, accF, status, allMonths, month, cat]);

  const byDay = useMemo(() => {
    const m = new Map<string, typeof list>();
    for (const t of list.slice(0, 1500)) (m.get(t.eff_date) ?? m.set(t.eff_date, []).get(t.eff_date)!).push(t);
    return [...m.entries()];
  }, [list]);

  const inc = sum(list.filter(t => t.amount > 0 && t.kind !== 'T').map(t => t.amount));
  const out = sum(list.filter(t => t.amount < 0 && t.kind !== 'T').map(t => t.amount));
  const toggle = (id: string) => setSel(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function bulk(action: 'paid' | 'cat' | 'del') {
    const ids = [...sel]; if (!ids.length) return;
    try {
      if (action === 'paid') await s.updateMany('transactions', ids, { status: 'C' });
      if (action === 'cat') await s.updateMany('transactions', ids, { category_id: bulkCat });
      if (action === 'del') {
        const rows = data.transactions.filter(t => sel.has(t.id));
        await s.remove('transactions', ids);
        s.toast(`${ids.length} excluídos`, () => s.insert('transactions', rows.map(({ created_at: _c, updated_at: _u, ...r }) => r)));
      } else s.toast(`${ids.length} atualizados`);
      setSel(new Set());
    } catch (e: any) { s.toast(e.message); }
  }

  return (
    <Page title="Lançamentos" actions={<>{!allMonths && <MonthNav month={month} onChange={setMonth} />}
      <button className="btn sm" onClick={() => exportXlsx(list, s, `lancamentos_${allMonths ? 'todos' : month}.xlsx`)}>Exportar</button></>}>
      <div className="tabs">{([['', '', 'Todas'], ['D', 'C', 'Pagas'], ['R', 'C', 'Recebidas'], ['D', 'P', 'A pagar'], ['R', 'P', 'A receber']] as const).map(([k, st, l]) =>
        <button key={l} className={kind === k && status === st ? 'on' : ''} onClick={() => { setKind(k); setStatus(st); }}>{l}</button>)}</div>
      <div className="filters">
        <input type="search" placeholder="Buscar descrição, valor, categoria…" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar" />
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Tipo"><option value="">Todos os tipos</option><option value="D">Despesas</option><option value="R">Receitas</option><option value="T">Transferências</option></select>
        <CategorySelect cats={data.categories} value={catF} onChange={setCatF} emptyLabel="Todas as categorias" />
        <select value={accF} onChange={e => setAccF(e.target.value)} aria-label="Conta ou cartão"><option value="">Contas e cartões</option>
          {data.accounts.map(a => <option key={a.id} value={a.id}>{a.name} (débito)</option>)}
          {data.cards.map(c => <option key={c.id} value={'c:' + c.id}>{c.name}</option>)}</select>
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Situação"><option value="">Qualquer situação</option><option value="C">Concluídos</option><option value="P">Pendentes</option></select>
        <label className="c small"><input type="checkbox" checked={allMonths} onChange={e => setAll(e.target.checked)} />Todos os meses</label>
      </div>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="card kpi"><div className="l">Entradas</div><div className="v"><Money v={inc} /></div></div>
        <div className="card kpi"><div className="l">Saídas</div><div className="v"><Money v={out} /></div></div>
        <div className="card kpi"><div className="l">Saldo do filtro · {list.length} itens</div><div className="v"><Money v={inc + out} sign /></div></div>
      </div>
      {sel.size > 0 && <div className="card row" style={{ position: 'sticky', top: 8, zIndex: 5, marginBottom: 12 }}>
        <b>{sel.size} selecionados</b>
        <button className="btn sm" onClick={() => bulk('paid')}>Marcar concluído</button>
        <span style={{ width: 220 }}><CategorySelect cats={data.categories} value={bulkCat} onChange={setBulkCat} /></span>
        <button className="btn sm" onClick={() => bulk('cat')}>Aplicar categoria</button>
        <button className="btn sm danger" onClick={() => bulk('del')}>Excluir</button>
        <button className="btn sm ghost" onClick={() => setSel(new Set())}>Limpar</button>
      </div>}
      <div className="card">
        {byDay.length ? byDay.map(([d, items]) => (
          <div key={d}>
            <div className="day"><span>{fmtDate(d)}</span><span className="num">{brl(sum(items.map(t => t.amount)))}</span></div>
            {items.map(t => <div key={t.id} style={{ display: 'grid', gridTemplateColumns: '28px minmax(0,1fr)', alignItems: 'center' }}>
              <input type="checkbox" aria-label="Selecionar" checked={sel.has(t.id)} onChange={() => toggle(t.id)} />
              <TxRow t={t} showDate />
            </div>)}
          </div>
        )) : <Empty>Nenhum lançamento encontrado.</Empty>}
        {list.length > 1500 && <p className="small mute">Mostrando os 1.500 mais recentes. Refine os filtros.</p>}
      </div>
    </Page>
  );
}
