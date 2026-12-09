import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Page } from '../App';
import { useStore } from '../lib/store';
import { readPdf, readSheetRows, sniffPdf } from '../lib/fileread';
import { parseFaturaSantander, parseExtratoSantander, extratoInfo, faturaMonthFromName } from '../lib/import/santander';
import { parseModelo } from '../lib/import/meuPlanner';
import { parseOFX } from '../lib/import/ofx';
import type { ImportedTx } from '../lib/import/types';
import { reconcile, suggest, type Reconciled } from '../lib/finance';
import type { Tx } from '../lib/types';
import { brl, fmtDate, round2, sum, toISO, today, ym } from '../lib/util';
import { catLabel, CategorySelect, Empty, Kpi, Money } from '../components/ui';

type Mode = 'fatura' | 'extrato';

export default function Conciliar() {
  const s = useStore();
  const { data, cat, card: cardMap } = s;
  const [params] = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get('card') ? 'fatura' : 'extrato');
  const [cardId, setCardId] = useState(params.get('card') ?? data.cards[0]?.id ?? '');
  const [accId, setAccId] = useState(data.accounts[0]?.id ?? '');
  const [due, setDue] = useState(params.get('due') ?? '');
  const [period, setPeriod] = useState<{ start: string; end: string }>({ start: '', end: '' });
  const [doc, setDoc] = useState<ImportedTx[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<Record<string, { on: boolean; cat: string | null; desc: string }>>({});
  const [closing, setClosing] = useState<number | null>(null);

  async function onFile(f: File) {
    setErr(''); setBusy(true); setFileName(f.name); setDoc(null);
    try {
      let lines: ImportedTx[] = [];
      let isFatura = false;
      if (/\.pdf$/i.test(f.name)) {
        const pages = await readPdf(f);
        const kind = sniffPdf(pages);
        if (kind === 'fatura') {
          setMode('fatura'); isFatura = true;
          const c = cardMap.get(cardId) ?? data.cards[0];
          const fm = faturaMonthFromName(f.name) ?? (due ? ym(due) : ym(today()));
          const d = due && ym(due) === fm ? due : toISO(+fm.slice(0, 4), +fm.slice(5), c?.due_day ?? 10);
          setDue(d);
          lines = parseFaturaSantander(pages, { due: d });
        } else if (kind === 'extrato') {
          setMode('extrato');
          const info = extratoInfo(pages);
          setPeriod({ start: info.start ?? '', end: info.end ?? '' }); setClosing(info.closing ?? null);
          lines = parseExtratoSantander(pages);
        } else throw new Error('PDF não reconhecido. Por enquanto: fatura e extrato do Santander. Para outros bancos use OFX ou a planilha modelo.');
      } else if (/\.ofx$/i.test(f.name)) { lines = parseOFX(await f.text()); setMode('extrato'); }
      else { lines = parseModelo(await readSheetRows(f)); }
      if (!lines.length) throw new Error('Nenhum lançamento encontrado no arquivo.');
      if (!isFatura && (mode === 'extrato' || /\.(ofx|pdf)$/i.test(f.name))) {
        const ds = lines.map(l => l.date).sort();
        setPeriod(p => ({ start: p.start || ds[0], end: p.end || ds[ds.length - 1] }));
      }
      setDoc(lines);
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  }

  // escopo do app a comparar
  const scope = useMemo<Tx[]>(() => {
    if (!doc) return [];
    if (mode === 'fatura') return data.transactions.filter(t => t.card_id === cardId && due && ym(t.eff_date) === ym(due) && Math.abs(t.amount) > 0.004);
    const inP = (t: Tx) => t.account_id === accId && t.eff_date >= period.start && t.eff_date <= period.end && Math.abs(t.amount) > 0.004;
    // no extrato vale a data em que o dinheiro saiu da conta (efetivação), não a data da compra
    const direct = data.transactions.filter(t => inP(t) && !t.card_id).map(t => ({ ...t, date: t.eff_date }));
    // compras no cartão entram no extrato como um único pagamento de fatura
    const inv = new Map<string, Tx>();
    for (const t of data.transactions.filter(t => inP(t) && t.card_id)) {
      const k = `${t.card_id}|${t.eff_date}`;
      const cur = inv.get(k);
      inv.set(k, cur ? { ...cur, amount: round2(cur.amount + t.amount) } : { ...t, id: `inv:${k}`, description: `Fatura ${cardMap.get(t.card_id!)?.name ?? ''}`, date: t.eff_date, bank_text: 'Pagamento cartao credito', inst_n: null, inst_of: null, recurring: false });
    }
    return [...direct, ...inv.values()];
  }, [doc, mode, data.transactions, cardId, due, accId, period, cardMap]);

  const res: Reconciled | null = useMemo(() => doc ? reconcile(doc.map(d => ({ ...d })), scope) : null, [doc, scope]);

  // sugestões de categoria para os faltantes
  const missing = res?.missing ?? [];
  const pickFor = (d: ImportedTx) => pick[d.import_key] ?? (() => { const sg = suggest(s.learned, d.description, data.rules); return { on: true, cat: sg?.category_id ?? null, desc: sg?.description && sg.hits >= 2 ? sg.description : prettify(d.description) }; })();

  async function addMissing() {
    const chosen = (missing as ImportedTx[]).filter(d => pickFor(d).on);
    if (!chosen.length) return;
    setBusy(true);
    try {
      const c = cardMap.get(cardId);
      await s.insert('transactions', chosen.map(d => {
        const p = pickFor(d);
        return {
          kind: (d.amount >= 0 ? 'R' : 'D') as 'R' | 'D', date: d.date, eff_date: mode === 'fatura' ? due : d.date, amount: d.amount,
          description: p.desc, bank_text: d.bank_text ?? d.description, category_id: p.cat,
          account_id: mode === 'fatura' ? c?.pay_account_id ?? null : accId, card_id: mode === 'fatura' ? cardId : null,
          status: (mode === 'fatura' ? (due <= today() ? 'C' : 'P') : 'C') as 'P' | 'C',
          inst_n: d.inst_n ?? null, inst_of: d.inst_of ?? null, import_key: d.import_key,
          note: d.holder ? `Cartão final ${d.holder}` : null,
        };
      }));
      s.toast(`${chosen.length} lançamentos adicionados`);
    } catch (e: any) { s.toast(e.message); }
    setBusy(false);
  }
  async function adjust(list: Reconciled['adjusted']) {
    setBusy(true);
    try {
      for (const a of list) if (!a.tx.id.startsWith('inv:')) await s.update('transactions', a.tx.id, { amount: a.doc.amount, bank_text: a.tx.bank_text ?? a.doc.description });
      s.toast(`${list.length} valores ajustados`);
    } catch (e: any) { s.toast(e.message); }
    setBusy(false);
  }

  const diff = res ? round2(res.docTotal - res.appTotal) : 0;
  return (
    <Page title="Conciliar">
      <div className="card grid" style={{ marginBottom: 16 }}>
        <div className="seg" style={{ maxWidth: 420 }}>
          <button className={mode === 'fatura' ? 'on' : ''} onClick={() => setMode('fatura')}>Fatura de cartão</button>
          <button className={mode === 'extrato' ? 'on' : ''} onClick={() => setMode('extrato')}>Extrato de conta</button>
        </div>
        <div className="form">
          {mode === 'fatura' ? <>
            <label className="f"><span>Cartão</span><select value={cardId} onChange={e => setCardId(e.target.value)}>{data.cards.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="f"><span>Vencimento da fatura</span><input type="date" value={due} onChange={e => setDue(e.target.value)} /></label>
          </> : <>
            <label className="f"><span>Conta</span><select value={accId} onChange={e => setAccId(e.target.value)}>{data.accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <div className="row"><label className="f" style={{ flex: 1 }}><span>De</span><input type="date" value={period.start} onChange={e => setPeriod({ ...period, start: e.target.value })} /></label><label className="f" style={{ flex: 1 }}><span>Até</span><input type="date" value={period.end} onChange={e => setPeriod({ ...period, end: e.target.value })} /></label></div>
          </>}
        </div>
        <label className="drop" onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('over'); }} onDragLeave={e => e.currentTarget.classList.remove('over')}
          onDrop={e => { e.preventDefault(); e.currentTarget.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}>
          <input type="file" accept=".pdf,.ofx,.xlsx,.xls,.csv" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
          <b>{busy ? 'Lendo…' : fileName || 'Solte aqui o PDF da fatura ou do extrato'}</b>
          <div className="small mute">PDF Santander (fatura e extrato), OFX de qualquer banco ou planilha Data/Descrição/Valor</div>
        </label>
        {err && <p className="err">{err}</p>}
      </div>

      {res && <>
        <div className="grid g4">
          <Kpi label={mode === 'fatura' ? 'Total do documento' : 'Movimento do extrato'} value={<Money v={res.docTotal} />} sub={<span className="mute">{doc!.length} linhas</span>} />
          <Kpi label="Total no Lastro" value={<Money v={res.appTotal} />} sub={<span className="mute">{scope.length} lançamentos</span>} />
          <Kpi label="Diferença" value={<Money v={diff} sign />} sub={Math.abs(diff) < 0.01 ? <span className="pos">fechado no centavo</span> : <span className="warn">explicada abaixo</span>} />
          <Kpi label="Conferidos" value={<span className="num">{res.matched.length}</span>} sub={<span className="mute">{res.adjusted.length} com valor diferente · {res.missing.length} faltando</span>} />
        </div>
        {mode === 'extrato' && closing != null && <p className="small mute">Saldo final do extrato: <b className="num">{brl(closing)}</b>. Depois de adicionar os faltantes, compare com o saldo da conta em Ajustes.</p>}

        <div className="card sec">
          <div className="split"><h2>No documento e não no Lastro <span className="chip a">{missing.length}</span></h2>
            {missing.length > 0 && <button className="btn acc" disabled={busy} onClick={addMissing}>Adicionar selecionados ({(missing as ImportedTx[]).filter(d => pickFor(d).on).length})</button>}</div>
          {missing.length ? <div className="scroll"><table className="stack"><thead><tr><th></th><th>Data</th><th>Descrição no banco</th><th>Lançar como</th><th>Categoria</th><th className="r">Valor</th></tr></thead>
            <tbody>{(missing as ImportedTx[]).map(d => {
              const p = pickFor(d); const set = (x: Partial<typeof p>) => setPick(prev => ({ ...prev, [d.import_key]: { ...p, ...x } }));
              return <tr key={d.import_key}>
                <td><input type="checkbox" checked={p.on} onChange={e => set({ on: e.target.checked })} aria-label="Incluir" /></td>
                <td className="num">{fmtDate(d.date)}</td>
                <td className="small">{d.description}{d.inst_of ? <span className="chip" style={{ marginLeft: 6 }}>{d.inst_n}/{d.inst_of}</span> : null}{d.holder ? <div className="mute">{d.holder}</div> : null}</td>
                <td><input value={p.desc} onChange={e => set({ desc: e.target.value })} aria-label="Descrição" /></td>
                <td style={{ minWidth: 200 }}><CategorySelect cats={data.categories} kind={d.amount >= 0 ? 'R' : 'D'} value={p.cat} onChange={v => set({ cat: v })} /></td>
                <td className="r"><Money v={d.amount} sign /></td>
              </tr>;
            })}</tbody></table></div> : <Empty>Nada faltando.</Empty>}
          {missing.length > 0 && <p className="small mute">Soma dos faltantes: <b className="num">{brl(sum(missing.map(m => m.amount)))}</b>. Parcelados entram só com a parcela desta fatura.</p>}
        </div>

        <div className="card sec">
          <div className="split"><h2>Mesma compra, valor diferente <span className="chip p">{res.adjusted.length}</span></h2>
            {res.adjusted.length > 0 && <button className="btn pri" disabled={busy} onClick={() => adjust(res.adjusted)}>Usar os valores do documento</button>}</div>
          {res.adjusted.length ? <table className="stack"><thead><tr><th>No Lastro</th><th>No documento</th><th className="r">Lastro</th><th className="r">Documento</th><th className="r">Diferença</th><th></th></tr></thead>
            <tbody>{res.adjusted.map(a => <tr key={a.tx.id}><td>{a.tx.description}<div className="small mute">{catLabel(a.tx.category_id, cat)}</div></td><td className="small">{a.doc.description}</td><td className="r num">{brl(a.tx.amount)}</td><td className="r num">{brl(a.doc.amount)}</td><td className="r"><Money v={a.diff} sign /></td>
              <td>{!a.tx.id.startsWith('inv:') && <button className="btn sm" onClick={() => adjust([a])}>Ajustar</button>}</td></tr>)}</tbody></table> : <Empty>Nenhuma diferença de valor.</Empty>}
          {res.adjusted.length > 0 && <p className="small mute">Diferenças de centavos são arredondamento de parcelas; compras em dólar variam com o câmbio. Soma: <b className="num">{brl(sum(res.adjusted.map(a => a.diff)))}</b>.</p>}
        </div>

        <div className="card sec">
          <h2>No Lastro e não no documento <span className="chip">{res.extra.length}</span></h2>
          {res.extra.length ? <table><tbody>{res.extra.map(t => <tr key={t.id}><td className="num">{fmtDate(t.date)}</td><td>{t.description}{t.status === 'P' && <span className="chip p" style={{ marginLeft: 6 }}>pendente</span>}<div className="small mute">{catLabel(t.category_id, cat)}</div></td><td className="r"><Money v={t.amount} sign /></td>
            <td>{!t.id.startsWith('inv:') && <button className="btn sm danger" onClick={async () => { await s.remove('transactions', [t.id]); s.toast('Excluído', () => s.insert('transactions', [(({ created_at: _c, updated_at: _u, ...r }) => r)(t)])); }}>Excluir</button>}</td></tr>)}</tbody></table>
            : <Empty>Tudo o que está no Lastro aparece no documento.</Empty>}
          <p className="small mute">Podem ser lançamentos duplicados, com data fora do período, ou cobrados em outro cartão/conta.</p>
        </div>
        <details className="card sec"><summary><b>Conferidos ({res.matched.length})</b></summary>
          <table><tbody>{res.matched.map(m => <tr key={m.tx.id}><td className="num">{fmtDate(m.doc.date)}</td><td className="small">{m.doc.description}</td><td>{m.tx.description}</td><td className="r num">{brl(m.doc.amount)}</td></tr>)}</tbody></table>
        </details>
      </>}
    </Page>
  );
}

function prettify(s: string) {
  return s.replace(/^(Debito visa electron brasil|Pix enviado|Pix recebido|Pagamento de boleto outros bancos) - /i, (m) => /pix/i.test(m) ? 'PIX - ' : '')
    .replace(/^(IFD|DL|MP|PG|EC|HTM|IG)\*\s*/i, '').trim().toUpperCase();
}
