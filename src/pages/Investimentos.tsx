import { useEffect, useMemo, useRef, useState } from 'react';
import { Page } from '../App';
import { useStore } from '../lib/store';
import type { Asset, Bucket, InvOp } from '../lib/types';
import { incomeByMonth, portfolio, position, rebalancePlan, cdiAccum, type Position } from '../lib/invest';
import { BUCKET_LABEL, CLASS_BUCKET, CLASS_LABEL, guessClass, type AssetClass } from '../lib/import/b3';
import { fetchCDI, fetchIndicators, fetchQuotes, type Indicators } from '../lib/quotes';
import { independence } from '../lib/finance';
import { addMonths, brl, fmtDate, monthLabel, num, parseMoney, pct, round2, sum, today, ym, ymAdd, ymRange } from '../lib/util';
import { Empty, Kpi, Modal, Money } from '../components/ui';
import { LineChart, MonthBars } from '../components/charts';

const BCOL: Record<Bucket, string> = { A: 'var(--bA)', R: 'var(--bR)', C: 'var(--bC)', I: 'var(--bI)' };
const BUCKETS: Bucket[] = ['A', 'R', 'C', 'I'];
type Tab = 'resumo' | 'ativos' | 'proventos' | 'aporte' | 'operacoes' | 'ir';

export default function Investimentos() {
  const s = useStore();
  const { data } = s;
  const [tab, setTab] = useState<Tab>('resumo');
  const [assetModal, setAssetModal] = useState<Partial<Asset> | null>(null);
  const [opModal, setOpModal] = useState<Partial<InvOp> & { ticker?: string } | null>(null);
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);
  const [cdi12, setCdi12] = useState<number | null>(null);
  const [ind, setInd] = useState<Indicators | null>(null);
  const settings = data.inv_settings[0];
  const targets = settings?.targets ?? { A: 25, R: 25, C: 25, I: 25 };

  const assets = owner ? data.assets.filter(a => (a.owner ?? '') === owner) : data.assets;
  const pf = useMemo(() => portfolio(assets, data.inv_ops), [assets, data.inv_ops]);
  const owners = [...new Set(data.assets.map(a => a.owner ?? '').filter(Boolean))];
  const lastQuote = data.assets.map(a => a.price_at ?? '').sort().pop();

  async function refresh(silent = false) {
    const live = data.assets.filter(a => a.quote_source === 'brapi' && !a.archived);
    if (!live.length) return;
    setBusy(true);
    try {
      const q = await fetchQuotes(live.map(a => a.ticker));
      const now = new Date().toISOString();
      const upd = live.filter(a => q[a.ticker.toUpperCase()]).map(a => ({ ...a, price: q[a.ticker.toUpperCase()].price, price_at: now, name: a.name || q[a.ticker.toUpperCase()].name || null }));
      if (upd.length) await s.upsert('assets', upd, 'id');
      // fotografia mensal do patrimônio
      const p2 = portfolio(data.assets.map(a => upd.find(u => u.id === a.id) ?? a), data.inv_ops);
      await s.upsert('inv_snapshots', [{ month: `${ym(today())}-01`, market: p2.total, invested: p2.cost, by_bucket: p2.byBucket }], 'household_id,month');
      if (!silent) s.toast(`${upd.length} cotações atualizadas${upd.length < live.length ? ` · ${live.length - upd.length} sem cotação` : ''}`);
    } catch (e: any) { if (!silent) s.toast(e.message); }
    setBusy(false);
  }
  const auto = useRef(false);
  useEffect(() => {
    if (auto.current) return; auto.current = true;
    const stale = !lastQuote || Date.now() - new Date(lastQuote).getTime() > 30 * 60e3;
    if (stale) refresh(true);
    fetchIndicators().then(setInd).catch(() => {});
    fetchCDI(addMonths(today(), -12)).then(sr => setCdi12(cdiAccum(sr, addMonths(today(), -12), today()))).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveTargets(t: Record<Bucket, number>) { await s.upsert('inv_settings', [{ targets: t }], 'household_id'); }

  const inc12 = sum(incomeByMonth(data.inv_ops.filter(o => assets.some(a => a.id === o.asset_id)), ym(today()), 12).map(x => x.value));
  const totalRet = pf.unrealized + pf.realized + pf.income;

  return (
    <Page title="Investimentos" actions={<div className="row">
      {owners.length > 0 && <select value={owner} onChange={e => setOwner(e.target.value)} style={{ width: 'auto' }} aria-label="Titular"><option value="">Toda a família</option>{owners.map(o => <option key={o}>{o}</option>)}</select>}
      <button className="btn sm" disabled={busy} onClick={() => refresh()}>{busy ? 'Atualizando…' : 'Atualizar cotações'}</button>
      <button className="btn sm pri" onClick={() => setOpModal({ kind: 'C', date: today() })}>Nova operação</button>
    </div>}>
      <div className="tabs">
        {([['resumo', 'Resumo'], ['ativos', 'Ativos'], ['proventos', 'Proventos'], ['aporte', 'Aporte e rebalanceamento'], ['operacoes', 'Operações'], ['ir', 'Imposto de renda']] as [Tab, string][]).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {!data.assets.length ? <div className="card"><Empty>Nenhum ativo ainda. Importe a <b>Movimentação</b> da Área do Investidor B3 em <a href="/importar">Importar</a>, ou registre uma operação.</Empty></div> : <>
        {tab === 'resumo' && <Resumo pf={pf} targets={targets} totalRet={totalRet} inc12={inc12} cdi12={cdi12} lastQuote={lastQuote} ind={ind} />}
        {tab === 'ativos' && <Ativos pf={pf} onAsset={setAssetModal} />}
        {tab === 'proventos' && <Proventos assets={assets} pf={pf} onAdd={() => setOpModal({ kind: 'P', date: today() })} />}
        {tab === 'aporte' && <Aporte pf={pf} targets={targets} onTargets={saveTargets} />}
        {tab === 'operacoes' && <Operacoes assets={assets} onOp={setOpModal} />}
        {tab === 'ir' && <IR assets={assets} />}
      </>}
      <AssetModal asset={assetModal} onClose={() => setAssetModal(null)} onOp={o => { setAssetModal(null); setOpModal(o); }} />
      <OpModal op={opModal} onClose={() => setOpModal(null)} />
    </Page>
  );
}

function Resumo({ pf, targets, totalRet, inc12, cdi12, lastQuote, ind }: { pf: ReturnType<typeof portfolio>; targets: Record<Bucket, number>; totalRet: number; inc12: number; cdi12: number | null; lastQuote?: string; ind: Indicators | null }) {
  const { data, cat } = useStore();
  const fi = independence(data.transactions, cat, inc12, ym(today()));
  const tSum = BUCKETS.reduce((a, b) => a + (targets[b] || 0), 0) || 1;
  const snaps = [...data.inv_snapshots].sort((a, b) => a.month.localeCompare(b.month)).slice(-24);
  const byClass = new Map<AssetClass, number>();
  for (const p of pf.live) byClass.set(p.asset.class, (byClass.get(p.asset.class) ?? 0) + p.market);
  const top = [...pf.live].sort((a, b) => b.market - a.market).slice(0, 8);
  const months = ymRange(ymAdd(ym(today()), -11), ym(today()));
  const inc = incomeByMonth(data.inv_ops, ym(today()), 12);
  return <>
    <div className="hero">
      <div className="card ink grid" style={{ alignContent: 'space-between' }}>
        <div><div className="mute small">Patrimônio investido</div><div className="big">{brl(pf.total)}</div></div>
        <div className="grid g2" style={{ gap: 8 }}>
          <div><div className="mute small">Resultado total</div><div className="num" style={{ fontSize: 20 }}>{totalRet >= 0 ? '+' : ''}{brl(totalRet)}</div></div>
          <div><div className="mute small">Sobre o custo</div><div className="num" style={{ fontSize: 20 }}>{pct(pf.cost ? pf.unrealized / pf.cost : 0)}</div></div>
        </div>
        <div className="mute small">{lastQuote ? `Cotações de ${new Date(lastQuote).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Sem cotações ainda'}</div>
      </div>
      <div className="card">
        <div className="split"><h3>Alocação ARCA: atual × meta</h3><div className="legend">{BUCKETS.map(b => <span key={b}><i style={{ background: BCOL[b] }} />{BUCKET_LABEL[b]}</span>)}</div></div>
        <div className="grid" style={{ gap: 14, marginTop: 8 }}>
          {BUCKETS.map(b => {
            const cur = pf.total ? pf.byBucket[b] / pf.total : 0, tgt = (targets[b] || 0) / tSum;
            return <div key={b}>
              <div className="split small"><b>{BUCKET_LABEL[b]}</b><span className="num">{brl(pf.byBucket[b])} · {pct(cur)} <span className="mute">meta {pct(tgt)}</span></span></div>
              <div className="track" style={{ height: 12, marginTop: 4 }}><div className="fill" style={{ width: `${Math.min(100, cur * 100)}%`, background: BCOL[b] }} /><div className="mark" style={{ left: `${tgt * 100}%`, background: 'var(--ink)' }} /></div>
            </div>;
          })}
        </div>
      </div>
    </div>
    <div className="grid g4">
      <Kpi label="Valor aplicado (custo)" value={<Money v={pf.cost} />} />
      <Kpi label="Ganho não realizado" value={<Money v={pf.unrealized} sign />} />
      <Kpi label="Proventos 12 meses" value={<Money v={inc12} />} sub={pf.total ? <span className="mute">yield {pct(inc12 / pf.total)}</span> : null} />
      <Kpi label="CDI acumulado 12 meses" value={<span className="num">{cdi12 != null ? pct(cdi12) : '—'}</span>} sub={ind ? <span className="mute">SELIC {ind.selic.value.toLocaleString('pt-BR')}% · CDI {ind.cdi.value.toLocaleString('pt-BR')}% a.a. · IPCA 12m {ind.ipca12.value.toLocaleString('pt-BR')}%</span> : <span className="mute">Banco Central</span>} />
    </div>
    <div className="card sec">
      <div className="split"><h3>Grau de independência financeira</h3><span className="big" style={{ fontSize: 34 }}>{pct(fi.ratio)}</span></div>
      <div className="prog" style={{ margin: '8px 0 10px' }}><i style={{ width: `${Math.min(100, fi.ratio * 100)}%` }} /></div>
      <p className="small mute" style={{ margin: 0 }}>Renda passiva de <b className="num">{brl(fi.passive)}</b>/mês (proventos {brl(fi.dividends)} + aluguéis {brl(fi.rent)}) contra despesa média de <b className="num">{brl(fi.expense)}</b>/mês nos últimos 12 meses.{fi.ratio < 1 && fi.expense > 0 ? ` Faltam ${brl(fi.expense - fi.passive)}/mês de renda passiva para cobrir 100%.` : ''}</p>
    </div>
    <div className="grid g2 sec">
      <div className="card"><h3>Evolução do patrimônio</h3>
        {snaps.length >= 2 ? <><LineChart labels={snaps.map(x => monthLabel(x.month.slice(0, 7)))} values={snaps.map(x => x.market)} second={{ name: 'Aplicado', color: 'var(--mute)', values: snaps.map(x => x.invested) }} />
          <div className="legend"><span><i style={{ background: 'var(--pos)' }} />Valor de mercado</span><span><i style={{ background: 'var(--mute)' }} />Aplicado</span></div></>
          : <Empty>A curva começa a aparecer a partir do segundo mês com cotações atualizadas (uma foto por mês).</Empty>}
      </div>
      <div className="card"><h3>Proventos por mês</h3><MonthBars months={months} series={[{ name: 'Proventos', color: 'var(--pos)', values: inc.map(x => x.value) }]} /></div>
    </div>
    <div className="grid g2 sec">
      <div className="card"><h3>Por classe de ativo</h3>
        <div className="bars">{[...byClass.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => <div className="r" key={c}><span>{CLASS_LABEL[c]}</span><span className="num">{brl(v)} <span className="mute small">{pct(v / (pf.total || 1))}</span></span><div className="track"><div className="fill" style={{ width: `${(v / (pf.total || 1)) * 100}%`, background: BCOL[CLASS_BUCKET[c]] }} /></div></div>)}</div>
      </div>
      <div className="card"><h3>Maiores posições</h3>
        <table><tbody>{top.map(p => <tr key={p.asset.id}><td><b>{p.asset.ticker}</b><div className="small mute">{CLASS_LABEL[p.asset.class]}</div></td><td className="r num">{brl(p.market)}<div className={`small ${p.unrealized >= 0 ? 'pos' : 'neg'}`}>{pct(p.cost ? p.unrealized / p.cost : 0)}</div></td></tr>)}</tbody></table>
      </div>
    </div>
  </>;
}

function Ativos({ pf, onAsset }: { pf: ReturnType<typeof portfolio>; onAsset: (a: Asset) => void }) {
  const [cls, setCls] = useState<Bucket | ''>('');
  const [showZero, setShowZero] = useState(false);
  const list = pf.positions.filter(p => (!cls || p.asset.bucket === cls) && (showZero || p.market > 0.005)).sort((a, b) => b.market - a.market);
  return <div className="card">
    <div className="filters"><select value={cls} onChange={e => setCls(e.target.value as Bucket | '')} style={{ flex: '0 1 220px' }} aria-label="Classe"><option value="">Todas as classes</option>{BUCKETS.map(b => <option key={b} value={b}>{BUCKET_LABEL[b]}</option>)}</select>
      <label className="c small"><input type="checkbox" checked={showZero} onChange={e => setShowZero(e.target.checked)} />Mostrar ativos zerados</label></div>
    <div className="scroll"><table className="stack">
      <thead><tr><th>Ativo</th><th className="r">Qtd</th><th className="r">Preço médio</th><th className="r">Cotação</th><th className="r">Valor</th><th className="r">% carteira</th><th className="r">Resultado</th><th className="r">Proventos</th></tr></thead>
      <tbody>{list.map(p => <tr key={p.asset.id} className="click" onClick={() => onAsset(p.asset)}>
        <td><b>{p.asset.ticker}</b> <span className="chip" style={{ background: 'transparent', border: '1px solid var(--line)' }}>{CLASS_LABEL[p.asset.class]}</span><div className="small mute">{[p.asset.name, p.asset.owner, p.asset.broker].filter(Boolean).join(' · ')}</div></td>
        <td className="r num">{p.manualValue ? '—' : num(p.qty)}</td>
        <td className="r num">{p.manualValue ? '—' : brl(p.avgPrice)}</td>
        <td className="r num">{p.manualValue ? <span className="mute small">manual</span> : brl(p.asset.price ?? 0)}</td>
        <td className="r num">{brl(p.market)}</td>
        <td className="r num">{pct(p.market / (pf.total || 1))}</td>
        <td className={`r num ${p.unrealized >= 0 ? 'pos' : 'neg'}`}>{brl(p.unrealized)}<div className="small">{pct(p.cost ? p.unrealized / p.cost : 0)}</div></td>
        <td className="r num">{brl(p.income)}</td>
      </tr>)}</tbody>
    </table></div>
    {!list.length && <Empty>Nada nesta classe.</Empty>}
  </div>;
}

function Proventos({ assets, pf, onAdd }: { assets: Asset[]; pf: ReturnType<typeof portfolio>; onAdd: () => void }) {
  const { data, asset } = useStore();
  const ids = new Set(assets.map(a => a.id));
  const ops = data.inv_ops.filter(o => o.kind === 'P' && ids.has(o.asset_id));
  const to = ym(today());
  const m24 = incomeByMonth(ops, to, 24);
  const year = to.slice(0, 4);
  const byAsset = new Map<string, number>();
  for (const o of ops) if (o.date >= addMonths(today(), -12)) byAsset.set(o.asset_id, (byAsset.get(o.asset_id) ?? 0) + o.amount);
  const posMap = new Map<string, Position>(pf.positions.map(p => [p.asset.id, p]));
  return <>
    <div className="grid g4">
      <Kpi label={`Recebido em ${year}`} value={<Money v={sum(ops.filter(o => o.date.startsWith(year)).map(o => o.amount))} />} />
      <Kpi label="Últimos 12 meses" value={<Money v={sum([...byAsset.values()])} />} />
      <Kpi label="Média mensal (12m)" value={<Money v={round2(sum([...byAsset.values()]) / 12)} />} />
      <Kpi label="Desde o início" value={<Money v={sum(ops.map(o => o.amount))} />} />
    </div>
    <div className="card sec"><div className="split"><h3>Proventos, 24 meses</h3><button className="btn sm" onClick={onAdd}>Registrar provento</button></div>
      <MonthBars months={m24.map(x => x.month)} series={[{ name: 'Proventos', color: 'var(--pos)', values: m24.map(x => x.value) }]} /></div>
    <div className="grid g2 sec">
      <div className="card"><h3>Por ativo (12 meses)</h3>
        <table><thead><tr><th>Ativo</th><th className="r">Recebido</th><th className="r">Yield on cost</th></tr></thead>
          <tbody>{[...byAsset.entries()].sort((a, b) => b[1] - a[1]).map(([id, v]) => { const p = posMap.get(id); return <tr key={id}><td>{asset.get(id)?.ticker}</td><td className="r num">{brl(v)}</td><td className="r num">{p?.cost ? pct(v / p.cost) : '—'}</td></tr>; })}</tbody></table>
      </div>
      <div className="card"><h3>Últimos recebimentos</h3>
        <table><tbody>{[...ops].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15).map(o => <tr key={o.id}><td>{fmtDate(o.date)}</td><td>{asset.get(o.asset_id)?.ticker} <span className="mute small">{o.subkind}</span></td><td className="r num pos">{brl(o.amount)}</td></tr>)}</tbody></table>
      </div>
    </div>
  </>;
}

function Aporte({ pf, targets, onTargets }: { pf: ReturnType<typeof portfolio>; targets: Record<Bucket, number>; onTargets: (t: Record<Bucket, number>) => void }) {
  const [value, setValue] = useState('5000');
  const [t, setT] = useState(targets);
  useEffect(() => setT(targets), [targets]);
  const contribution = Math.max(0, parseMoney(value) || 0);
  const plan = rebalancePlan(pf.live, t, contribution);
  const tSum = BUCKETS.reduce((a, b) => a + (t[b] || 0), 0);
  return <div className="grid g2">
    <div className="card grid" style={{ alignContent: 'start' }}>
      <h2>Quanto vai aportar?</h2>
      <input inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} aria-label="Valor do aporte" style={{ fontSize: 28, fontFamily: '"Space Grotesk",Inter,sans-serif' }} />
      <h3 style={{ marginTop: 8 }}>Metas por classe (método ARCA)</h3>
      <div className="form">{BUCKETS.map(b => <label className="f" key={b}><span>{BUCKET_LABEL[b]} (%)</span><input inputMode="decimal" value={t[b]} onChange={e => setT({ ...t, [b]: Number(e.target.value.replace(',', '.')) || 0 })} /></label>)}</div>
      <div className="split"><span className={tSum === 100 ? 'mute small' : 'warn small'}>Soma: {tSum}%</span><button className="btn sm" onClick={() => onTargets(t)}>Salvar metas</button></div>
      <p className="small mute" style={{ margin: 0 }}>O aporte vai primeiro para as classes mais abaixo da meta, sem vender nada. Dentro de cada classe, os ativos com menor peso em relação ao alvo recebem mais. O peso-alvo de cada ativo pode ser definido ao abrir o ativo; sem peso, todos valem igual.</p>
    </div>
    <div className="card">
      <h2>Onde colocar {brl(contribution)}</h2>
      {plan.map(l => <div key={l.bucket} style={{ marginBottom: 16 }}>
        <div className="split"><b style={{ color: BCOL[l.bucket] }}>{BUCKET_LABEL[l.bucket]}</b><span className="num">{brl(l.buy)}</span></div>
        <div className="small mute">hoje {brl(l.current)} · alvo após aporte {brl(l.target)}</div>
        {l.assets.slice(0, 6).map(a => <div key={a.asset.id} className="split small" style={{ paddingLeft: 12 }}><span>{a.asset.ticker}{a.asset.price && !['tesouro', 'cdb', 'lci_lca'].includes(a.asset.class) ? <span className="mute"> · ~{Math.floor(a.buy / a.asset.price)} cotas</span> : null}</span><span className="num">{brl(a.buy)}</span></div>)}
        {l.buy > 0 && !l.assets.length && <div className="small mute" style={{ paddingLeft: 12 }}>Escolha um ativo novo nesta classe.</div>}
      </div>)}
    </div>
  </div>;
}

function Operacoes({ assets, onOp }: { assets: Asset[]; onOp: (o: InvOp) => void }) {
  const { data, asset } = useStore();
  const [q, setQ] = useState('');
  const ids = new Set(assets.map(a => a.id));
  const ops = data.inv_ops.filter(o => ids.has(o.asset_id) && (!q || (asset.get(o.asset_id)?.ticker ?? '').includes(q.toUpperCase()))).sort((a, b) => b.date.localeCompare(a.date));
  const K: Record<string, string> = { C: 'Compra', V: 'Venda', P: 'Provento', B: 'Bonificação', S: 'Desdobro', A: 'Atualização' };
  return <div className="card">
    <div className="filters"><input type="search" placeholder="Filtrar por ticker" value={q} onChange={e => setQ(e.target.value)} aria-label="Ticker" /></div>
    <div className="scroll"><table className="stack"><thead><tr><th>Data</th><th>Ativo</th><th>Tipo</th><th className="r">Qtd</th><th className="r">Preço</th><th className="r">Valor</th></tr></thead>
      <tbody>{ops.slice(0, 500).map(o => <tr key={o.id} className="click" onClick={() => onOp(o)}><td>{fmtDate(o.date)}</td><td>{asset.get(o.asset_id)?.ticker}</td><td>{K[o.kind]}{o.subkind ? ` · ${o.subkind}` : ''}</td><td className="r num">{o.qty ? num(o.qty) : ''}</td><td className="r num">{o.price ? brl(o.price) : ''}</td><td className="r num">{brl(o.amount)}</td></tr>)}</tbody></table></div>
    {!ops.length && <Empty>Sem operações.</Empty>}
  </div>;
}

/** Resumo mensal de vendas para apuração de IR (swing trade). Não substitui um contador. */
function IR({ assets }: { assets: Asset[] }) {
  const { data } = useStore();
  const [year, setYear] = useState(today().slice(0, 4));
  const months = ymRange(`${year}-01`, `${year}-12`);
  const rows = months.map(m => {
    const r = { m, acoesVendas: 0, acoesLucro: 0, fiiLucro: 0, outrosLucro: 0 };
    for (const a of assets) {
      const sells = data.inv_ops.filter(o => o.asset_id === a.id && o.kind === 'V' && ym(o.date) === m);
      for (const v of sells) {
        const before = position(a, data.inv_ops.filter(o => o.id !== v.id && (o.date < v.date || (o.date === v.date && o.kind !== 'V'))));
        const gain = (v.amount || v.qty * v.price) - (v.fees || 0) - before.avgPrice * v.qty;
        if (a.class === 'acao' || a.class === 'bdr' || a.class === 'etf') { if (a.class === 'acao') r.acoesVendas += v.amount; r.acoesLucro += gain; }
        else if (a.class === 'fii') r.fiiLucro += gain; else r.outrosLucro += gain;
      }
    }
    return r;
  });
  const years = [...new Set(data.inv_ops.map(o => o.date.slice(0, 4)))].sort().reverse();
  return <div className="card scroll">
    <div className="split"><h2>Vendas e lucro por mês</h2><select value={year} onChange={e => setYear(e.target.value)} style={{ width: 'auto' }} aria-label="Ano">{(years.length ? years : [year]).map(y => <option key={y}>{y}</option>)}</select></div>
    <table className="stack"><thead><tr><th>Mês</th><th className="r">Vendas de ações</th><th className="r">Lucro ações/ETF/BDR</th><th className="r">Lucro FIIs</th><th>Observação</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.m}><td>{monthLabel(r.m, true)}</td><td className="r num">{brl(r.acoesVendas)}</td><td className={`r num ${r.acoesLucro < 0 ? 'neg' : ''}`}>{brl(r.acoesLucro)}</td><td className={`r num ${r.fiiLucro < 0 ? 'neg' : ''}`}>{brl(r.fiiLucro)}</td>
        <td className="small">{r.acoesLucro > 0 && r.acoesVendas > 20000 ? <span className="warn">vendas de ações acima de R$ 20 mil: lucro tributável (15%)</span> : r.acoesLucro > 0 ? <span className="mute">ações: isento (vendas ≤ R$ 20 mil)</span> : null}{r.fiiLucro > 0 && <div className="warn">FII: 20% sobre o lucro</div>}</td></tr>)}</tbody></table>
    <p className="small mute">Estimativa com preço médio e sem day trade. ETFs e BDRs não têm a isenção de R$ 20 mil. Compensação de prejuízos e DARF devem ser conferidos com seu contador ou no programa da Receita.</p>
  </div>;
}

function AssetModal({ asset, onClose, onOp }: { asset: Partial<Asset> | null; onClose: () => void; onOp: (o: Partial<InvOp>) => void }) {
  const s = useStore();
  const [a, setA] = useState<Partial<Asset>>({});
  useEffect(() => setA(asset ?? {}), [asset]);
  if (!asset) return null;
  const p = asset.id ? position(asset as Asset, s.data.inv_ops) : null;
  async function save() {
    const row = { ticker: (a.ticker ?? '').toUpperCase().trim(), name: a.name || null, class: a.class ?? 'acao', bucket: a.bucket ?? CLASS_BUCKET[a.class ?? 'acao'], broker: a.broker || null, owner: a.owner || null, target_weight: a.target_weight ?? null, quote_source: a.quote_source ?? 'brapi', price: a.price ?? null, index_rate: a.index_rate || null, maturity: a.maturity || null, archived: !!a.archived };
    if (asset!.id) await s.update('assets', asset!.id, row); else await s.insert('assets', [row]);
    onClose();
  }
  return <Modal open={!!asset} title={asset.id ? asset.ticker! : 'Novo ativo'} onClose={onClose}
    footer={<>{asset.id && <button className="btn" onClick={() => onOp({ asset_id: asset.id, kind: 'C', date: today() })}>Nova operação</button>}<span style={{ flex: 1 }} /><button className="btn" onClick={onClose}>Cancelar</button><button className="btn pri" onClick={save}>Salvar</button></>}>
    {p && <div className="grid g3" style={{ marginBottom: 16 }}>
      <div className="card flat kpi"><div className="l">Valor</div><div className="v" style={{ fontSize: 20 }}>{brl(p.market)}</div></div>
      <div className="card flat kpi"><div className="l">Resultado total</div><div className={`v ${p.totalReturn >= 0 ? 'pos' : 'neg'}`} style={{ fontSize: 20 }}>{brl(p.totalReturn)}</div></div>
      <div className="card flat kpi"><div className="l">Rentabilidade</div><div className="v" style={{ fontSize: 20 }}>{pct(p.returnPct)}</div></div>
    </div>}
    <div className="form">
      <label className="f"><span>Ticker / nome curto</span><input value={a.ticker ?? ''} onChange={e => setA({ ...a, ticker: e.target.value })} /></label>
      <label className="f"><span>Nome</span><input value={a.name ?? ''} onChange={e => setA({ ...a, name: e.target.value })} /></label>
      <label className="f"><span>Classe</span><select value={a.class ?? 'acao'} onChange={e => { const c = e.target.value as AssetClass; setA({ ...a, class: c, bucket: CLASS_BUCKET[c], quote_source: ['tesouro', 'cdb', 'lci_lca', 'debenture', 'fundo', 'previdencia', 'caixa', 'outro'].includes(c) ? 'manual' : 'brapi' }); }}>
        {Object.entries(CLASS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="f"><span>Grupo ARCA</span><select value={a.bucket ?? 'A'} onChange={e => setA({ ...a, bucket: e.target.value as Bucket })}>{BUCKETS.map(b => <option key={b} value={b}>{BUCKET_LABEL[b]}</option>)}</select></label>
      <label className="f"><span>Titular</span><input value={a.owner ?? ''} onChange={e => setA({ ...a, owner: e.target.value })} placeholder="Felipe, Patricia, Miguel…" /></label>
      <label className="f"><span>Corretora</span><input value={a.broker ?? ''} onChange={e => setA({ ...a, broker: e.target.value })} /></label>
      <label className="f"><span>Cotação</span><select value={a.quote_source ?? 'brapi'} onChange={e => setA({ ...a, quote_source: e.target.value as 'brapi' | 'manual' })}><option value="brapi">Automática (B3/cripto)</option><option value="manual">Manual</option></select></label>
      <label className="f"><span>{a.quote_source === 'manual' && ['tesouro', 'cdb', 'lci_lca', 'debenture', 'fundo', 'previdencia', 'caixa', 'outro'].includes(a.class ?? '') ? 'Valor atual total (R$)' : 'Preço atual'}</span><input inputMode="decimal" defaultValue={a.price != null ? String(a.price).replace('.', ',') : ''} onChange={e => setA({ ...a, price: parseMoney(e.target.value) || null })} /></label>
      <label className="f"><span>Peso-alvo na classe (opcional)</span><input inputMode="decimal" value={a.target_weight ?? ''} onChange={e => setA({ ...a, target_weight: e.target.value ? Number(e.target.value.replace(',', '.')) : null })} /></label>
      <label className="f"><span>Indexador (renda fixa)</span><input value={a.index_rate ?? ''} onChange={e => setA({ ...a, index_rate: e.target.value })} placeholder="110% CDI · IPCA+6%" /></label>
      <label className="f"><span>Vencimento</span><input type="date" value={a.maturity ?? ''} onChange={e => setA({ ...a, maturity: e.target.value })} /></label>
      <label className="c"><input type="checkbox" checked={!!a.archived} onChange={e => setA({ ...a, archived: e.target.checked })} />Arquivar ativo</label>
    </div>
    {asset.id && <><h3 className="sec">Operações</h3><table><tbody>{s.data.inv_ops.filter(o => o.asset_id === asset.id).sort((x, y) => y.date.localeCompare(x.date)).slice(0, 30).map(o => <tr key={o.id} className="click" onClick={() => onOp(o)}><td>{fmtDate(o.date)}</td><td>{{ C: 'Compra', V: 'Venda', P: o.subkind || 'Provento', B: 'Bonificação', S: 'Desdobro', A: 'Atualização' }[o.kind]}</td><td className="r num">{o.qty ? num(o.qty) : ''}</td><td className="r num">{brl(o.amount)}</td></tr>)}</tbody></table></>}
  </Modal>;
}

function OpModal({ op, onClose }: { op: (Partial<InvOp> & { ticker?: string }) | null; onClose: () => void }) {
  const s = useStore();
  const [o, setO] = useState<Partial<InvOp> & { ticker?: string }>({});
  const [err, setErr] = useState('');
  useEffect(() => { setO(op ? { ...op, ticker: op.asset_id ? s.asset.get(op.asset_id)?.ticker : op.ticker } : {}); setErr(''); }, [op]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!op) return null;
  const k = o.kind ?? 'C';
  const autoAmount = round2((o.qty ?? 0) * (o.price ?? 0));
  async function save() {
    setErr('');
    try {
      const ticker = (o.ticker ?? '').toUpperCase().trim();
      if (!ticker) throw new Error('Informe o ativo.');
      let asset = s.data.assets.find(a => a.id === o.asset_id) ?? s.data.assets.find(a => a.ticker === ticker);
      if (!asset) {
        const cls = guessClass(ticker);
        asset = (await s.insert('assets', [{ ticker, class: cls, bucket: CLASS_BUCKET[cls], quote_source: ['tesouro', 'cdb', 'lci_lca', 'debenture', 'outro'].includes(cls) ? 'manual' : 'brapi' }]))[0];
      }
      const row = { asset_id: asset.id, date: o.date ?? today(), kind: k, qty: o.qty ?? 0, price: o.price ?? 0, fees: o.fees ?? 0, amount: o.amount ?? autoAmount, subkind: o.subkind || null, note: o.note || null };
      if (op!.id) await s.update('inv_ops', op!.id, row); else await s.insert('inv_ops', [row]);
      onClose(); s.toast('Operação salva');
    } catch (e: any) { setErr(e.message); }
  }
  return <Modal open={!!op} title={op.id ? 'Editar operação' : 'Nova operação'} onClose={onClose}
    footer={<>{op.id && <button className="btn danger" onClick={async () => { await s.remove('inv_ops', [op.id!]); onClose(); }}>Excluir</button>}<span style={{ flex: 1 }} /><button className="btn" onClick={onClose}>Cancelar</button><button className="btn pri" onClick={save}>Salvar</button></>}>
    <div className="form">
      <label className="f"><span>Ativo</span><input list="tickers" value={o.ticker ?? ''} onChange={e => setO({ ...o, ticker: e.target.value, asset_id: undefined })} placeholder="PETR4, HGLG11, Tesouro IPCA 2035…" /></label>
      <datalist id="tickers">{s.data.assets.map(a => <option key={a.id} value={a.ticker} />)}</datalist>
      <label className="f"><span>Tipo</span><select value={k} onChange={e => setO({ ...o, kind: e.target.value as InvOp['kind'] })}>
        <option value="C">Compra / aporte</option><option value="V">Venda / resgate</option><option value="P">Provento (dividendo, JCP, rendimento)</option><option value="B">Bonificação (quantidade)</option><option value="S">Desdobro / grupamento (fator)</option><option value="A">Atualizar valor (renda fixa)</option></select></label>
      <label className="f"><span>Data</span><input type="date" value={o.date ?? today()} onChange={e => setO({ ...o, date: e.target.value })} /></label>
      {(k === 'C' || k === 'V' || k === 'B' || k === 'S') && <label className="f"><span>{k === 'S' ? 'Fator (ex.: 2 = 1 vira 2)' : 'Quantidade'}</span><input inputMode="decimal" defaultValue={o.qty ? String(o.qty).replace('.', ',') : ''} onChange={e => setO({ ...o, qty: parseMoney(e.target.value) || 0 })} /></label>}
      {(k === 'C' || k === 'V') && <label className="f"><span>Preço unitário</span><input inputMode="decimal" defaultValue={o.price ? String(o.price).replace('.', ',') : ''} onChange={e => setO({ ...o, price: parseMoney(e.target.value) || 0 })} /></label>}
      {k !== 'B' && k !== 'S' && <label className="f"><span>{k === 'A' ? 'Valor atual total' : 'Valor total'}{(k === 'C' || k === 'V') && autoAmount ? ` (calc. ${brl(autoAmount)})` : ''}</span><input inputMode="decimal" defaultValue={o.amount ? String(o.amount).replace('.', ',') : ''} onChange={e => setO({ ...o, amount: parseMoney(e.target.value) || undefined })} /></label>}
      {(k === 'C' || k === 'V') && <label className="f"><span>Taxas</span><input inputMode="decimal" defaultValue={o.fees ? String(o.fees).replace('.', ',') : ''} onChange={e => setO({ ...o, fees: parseMoney(e.target.value) || 0 })} /></label>}
      {k === 'P' && <label className="f"><span>Tipo de provento</span><select value={o.subkind ?? 'Dividendo'} onChange={e => setO({ ...o, subkind: e.target.value })}><option>Dividendo</option><option>JCP</option><option>Rendimento</option><option>Juros</option></select></label>}
      <label className="f w"><span>Observação</span><input value={o.note ?? ''} onChange={e => setO({ ...o, note: e.target.value })} /></label>
      {err && <p className="err w">{err}</p>}
    </div>
  </Modal>;
}
