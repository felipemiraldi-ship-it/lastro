import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../App';
import { useStore } from '../lib/store';
import { readSheetRows, sniffRows } from '../lib/fileread';
import { parseMeuPlanner, parseModelo } from '../lib/import/meuPlanner';
import { parseB3Movimentacao, parseB3Negociacao } from '../lib/import/b3';
import { parseCSV, parseOFX } from '../lib/import/ofx';
import type { ImportedOp, ImportedTx } from '../lib/import/types';
import { importOps, importTransactions } from '../lib/importHistory';
import { suggest } from '../lib/finance';
import { brl, diffDays, fmtDate, sum } from '../lib/util';

type Parsed = { kind: 'tx'; source: string; rows: ImportedTx[]; full: boolean } | { kind: 'ops'; source: string; rows: ImportedOp[] };

export default function Importar() {
  const s = useStore();
  const { data } = s;
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [target, setTarget] = useState('');
  const [owner, setOwner] = useState('');
  const [sens, setSens] = useState<'rigoroso' | 'padrao' | 'amplo'>('padrao');

  async function onFile(f: File) {
    setErr(''); setMsg(''); setParsed(null);
    try {
      if (/\.pdf$/i.test(f.name)) throw new Error('PDFs de fatura e extrato são tratados em Conciliar, que compara com o que já existe antes de lançar.');
      if (/\.ofx$/i.test(f.name)) return setParsed({ kind: 'tx', source: 'OFX', rows: parseOFX(await f.text()), full: false });
      if (/\.csv$/i.test(f.name)) return setParsed({ kind: 'tx', source: 'CSV', rows: parseCSV(await f.text()), full: false });
      const rows = await readSheetRows(f);
      const k = sniffRows(rows);
      if (k === 'meuplanner') return setParsed({ kind: 'tx', source: 'Meu Planner Financeiro', rows: parseMeuPlanner(rows), full: true });
      if (k === 'modelo') return setParsed({ kind: 'tx', source: 'Planilha modelo', rows: parseModelo(rows), full: false });
      if (k === 'b3mov') return setParsed({ kind: 'ops', source: 'B3 · Movimentação', rows: parseB3Movimentacao(rows) });
      if (k === 'b3neg') return setParsed({ kind: 'ops', source: 'B3 · Negociação', rows: parseB3Negociacao(rows) });
      throw new Error('Formato não reconhecido.');
    } catch (e: any) { setErr(e.message); }
  }

  async function run() {
    if (!parsed) return;
    setBusy(true); setErr('');
    try {
      if (parsed.kind === 'tx') {
        let rows = parsed.rows;
        let opts: Parameters<typeof importTransactions>[3] = { onProgress: setMsg };
        if (!parsed.full) {
          const isCard = target.startsWith('c:');
          const card = isCard ? data.cards.find(c => c.id === target.slice(2)) : undefined;
          opts = { ...opts, account_id: isCard ? card?.pay_account_id ?? null : target || null, card_id: card?.id ?? null };
          rows = rows.filter(r => !likelyDup.has(r.import_key));
          rows = rows.map(r => { const sg = suggest(s.learned, r.description, data.rules); return sg?.category_id ? { ...r, category_id: sg.category_id } : r; });
          const r = await importTransactions(rows, data, s.insert, opts);
          setMsg(`${r.inserted} lançamentos importados${r.skipped ? `, ${r.skipped} já existiam` : ''}.`);
        } else {
          const r = await importTransactions(rows, data, s.insert, opts);
          setMsg(`${r.inserted} lançamentos importados${r.skipped ? `, ${r.skipped} já existiam` : ''}. Agora ajuste o saldo atual das contas e o fechamento dos cartões em Ajustes.`);
        }
      } else {
        const r = await importOps(parsed.rows, data, s.insert, owner || undefined);
        setMsg(`${r.inserted} operações importadas, ${r.newAssets} ativos criados${r.skipped ? `, ${r.skipped} já existiam` : ''}.`);
      }
      setParsed(null);
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  }

  const existingTx = new Set(data.transactions.map(t => t.import_key));
  // duplicados prováveis (mesmo valor e data próxima) em importações avulsas
  const tol = sens === 'rigoroso' ? 0 : sens === 'padrao' ? 2 : 5;
  const likelyDup = new Set<string>();
  if (parsed?.kind === 'tx' && !parsed.full) {
    const pool = [...data.transactions];
    for (const r of parsed.rows) {
      const i = pool.findIndex(t => Math.abs(t.amount - r.amount) < (sens === 'amplo' ? Math.max(0.01, Math.abs(r.amount) * 0.01) : 0.005) && Math.abs(diffDays(t.date, r.date)) <= tol);
      if (i >= 0) { likelyDup.add(r.import_key); pool.splice(i, 1); }
    }
  }
  const existingOps = new Set(data.inv_ops.map(o => o.import_key));
  const dup = parsed ? parsed.rows.filter(r => (parsed.kind === 'tx' ? existingTx : existingOps).has(r.import_key)).length : 0;

  return (
    <Page title="Importar">
      <div className="grid g2">
        <div className="card grid" style={{ alignContent: 'start' }}>
          <label className="drop" onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('over'); }} onDragLeave={e => e.currentTarget.classList.remove('over')}
            onDrop={e => { e.preventDefault(); e.currentTarget.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}>
            <input type="file" accept=".xlsx,.xls,.csv,.ofx" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
            <b>Solte um arquivo ou toque para escolher</b>
            <div className="small mute">O tipo é detectado sozinho. Reimportar o mesmo arquivo não duplica nada.</div>
          </label>
          {err && <p className="err">{err}</p>}
          {msg && <div className="note">{msg}</div>}
        </div>
        <div className="card">
          <h2>O que dá para importar</h2>
          <table><tbody>
            <tr><td><b>Meu Planner Financeiro</b></td><td className="small mute">lancamentos_*.xlsx · histórico completo, cria contas, cartões e categorias</td></tr>
            <tr><td><b>B3 · Movimentação</b></td><td className="small mute">Área do Investidor → Extratos → Movimentação → Baixar Excel · compras, vendas, proventos, bonificações</td></tr>
            <tr><td><b>B3 · Negociação</b></td><td className="small mute">Área do Investidor → Extratos → Negociação</td></tr>
            <tr><td><b>OFX / CSV</b></td><td className="small mute">extrato de qualquer banco</td></tr>
            <tr><td><b>Planilha modelo</b></td><td className="small mute">colunas Data · Descricao · Valor</td></tr>
            <tr><td><b>PDF de fatura ou extrato</b></td><td className="small mute">use <Link to="/conciliar">Conciliar</Link></td></tr>
          </tbody></table>
        </div>
      </div>
      {parsed && <div className="card sec">
        <div className="split"><h2>{parsed.source}: {parsed.rows.length} linhas</h2>{dup > 0 && <span className="chip p">{dup} já importadas serão ignoradas</span>}</div>
        {parsed.kind === 'tx' && !parsed.full && <label className="f" style={{ maxWidth: 420, marginBottom: 12 }}><span>Lançar em</span>
          <select value={target} onChange={e => setTarget(e.target.value)}><option value="">Escolha a conta ou o cartão…</option>
            {data.accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}{data.cards.map(c => <option key={c.id} value={'c:' + c.id}>Cartão {c.name}</option>)}</select></label>}
        {parsed.kind === 'tx' && !parsed.full && <div className="row" style={{ marginBottom: 12 }}><span className="small mute">Detecção de duplicados:</span>
          <div className="seg">{(['rigoroso', 'padrao', 'amplo'] as const).map(k => <button key={k} className={sens === k ? 'on' : ''} onClick={() => setSens(k)}>{k === 'rigoroso' ? 'Rigoroso' : k === 'padrao' ? 'Padrão' : 'Amplo'}</button>)}</div>
          <span className="small">{likelyDup.size} provável(is) duplicado(s) serão ignorados</span></div>}
        {parsed.kind === 'ops' && <label className="f" style={{ maxWidth: 420, marginBottom: 12 }}><span>Titular (CPF desta área do investidor)</span><input value={owner} onChange={e => setOwner(e.target.value)} placeholder="Felipe" /></label>}
        <div className="scroll" style={{ maxHeight: 420 }}><table className="stack">
          {parsed.kind === 'tx' ? <>
            <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Cartão/conta</th><th className="r">Valor</th></tr></thead>
            <tbody>{parsed.rows.slice(0, 200).map(r => <tr key={r.import_key} style={existingTx.has(r.import_key) || likelyDup.has(r.import_key) ? { opacity: .45 } : undefined} title={likelyDup.has(r.import_key) ? 'Provável duplicado' : undefined}><td className="num">{fmtDate(r.date)}</td><td>{r.description}{r.inst_of ? ` (${r.inst_n}/${r.inst_of})` : ''}</td><td className="small">{[r.category, r.subcategory].filter(Boolean).join(' · ')}</td><td className="small">{r.card ?? r.account}</td><td className="r num">{brl(r.amount)}</td></tr>)}</tbody>
          </> : <>
            <thead><tr><th>Data</th><th>Ativo</th><th>Tipo</th><th className="r">Qtd</th><th className="r">Valor</th></tr></thead>
            <tbody>{parsed.rows.slice(0, 200).map(r => <tr key={r.import_key}><td className="num">{fmtDate(r.date)}</td><td>{r.ticker}</td><td>{{ C: 'Compra', V: 'Venda', P: r.subkind ?? 'Provento', B: 'Bonificação', S: 'Desdobro', A: 'Atualização' }[r.kind]}</td><td className="r num">{r.qty || ''}</td><td className="r num">{brl(r.amount)}</td></tr>)}</tbody>
          </>}
        </table></div>
        {parsed.rows.length > 200 && <p className="small mute">Prévia das 200 primeiras linhas.</p>}
        {parsed.kind === 'tx' && <p className="small mute">Total: {brl(sum(parsed.rows.map(r => r.amount)))}</p>}
        <div className="row"><button className="btn acc" disabled={busy || (parsed.kind === 'tx' && !parsed.full && !target)} onClick={run}>{busy ? msg || 'Importando…' : `Importar ${parsed.rows.length - dup - likelyDup.size}`}</button><button className="btn" onClick={() => setParsed(null)}>Cancelar</button></div>
      </div>}
    </Page>
  );
}
