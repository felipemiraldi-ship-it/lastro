// Carteira: posição, preço médio, resultado, proventos, alocação ARCA e sugestão de aporte.
import type { Asset, Bucket, InvOp } from './types';
import { round2, sum, ym, ymAdd, ymRange, type ISODate } from './util';

export interface Position {
  asset: Asset;
  qty: number;
  avgPrice: number;       // preço médio de compra (vendas não alteram)
  cost: number;           // custo da posição atual
  invested: number;       // aportes líquidos totais (compras − vendas pelo custo)
  market: number;         // valor de mercado
  realized: number;       // lucro realizado em vendas
  income: number;         // proventos recebidos
  unrealized: number;     // market − cost
  totalReturn: number;    // unrealized + realized + income
  returnPct: number;      // totalReturn / (cost + custo vendido)
  lastOp?: ISODate;
  manualValue: boolean;   // renda fixa avaliada manualmente
}

const isFixedIncome = (a: Asset) => ['tesouro', 'cdb', 'lci_lca', 'debenture', 'fundo', 'previdencia', 'caixa', 'outro'].includes(a.class) && a.quote_source === 'manual';

export function position(asset: Asset, ops: InvOp[], asOf?: ISODate): Position {
  const list = ops.filter(o => o.asset_id === asset.id && (!asOf || o.date <= asOf)).sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
  let qty = 0, cost = 0, realized = 0, income = 0, soldCost = 0, lastValue: number | null = null;
  for (const o of list) {
    if (o.kind === 'C') { const v = (o.amount || o.qty * o.price) + (o.fees || 0); qty += o.qty; cost += v; }
    else if (o.kind === 'V') {
      const pm = qty > 0 ? cost / qty : 0;
      const q = Math.min(o.qty || 0, qty);
      const out = pm * q;
      realized += (o.amount || q * o.price) - (o.fees || 0) - out;
      qty -= q; cost -= out; soldCost += out;
      if (qty < 1e-9) { qty = 0; cost = 0; }
      if (isFixedIncome(asset) && lastValue != null) lastValue = Math.max(0, lastValue - (o.amount || 0));
    }
    else if (o.kind === 'P') income += o.amount;
    else if (o.kind === 'B') qty += o.qty;                          // bonificação / desdobro em quantidade
    else if (o.kind === 'S' && o.qty > 0) qty = qty * o.qty;        // fator de desdobro/grupamento
    else if (o.kind === 'A') lastValue = o.amount;                  // atualização de valor (RF)
  }
  const manual = isFixedIncome(asset);
  let market: number;
  if (manual) market = lastValue ?? (asset.price != null && asset.price > 0 ? asset.price : cost);
  else market = qty * (asset.price ?? (qty ? cost / qty : 0));
  market = round2(market); cost = round2(cost);
  const unrealized = round2(market - cost);
  const totalReturn = round2(unrealized + realized + income);
  const base = cost + soldCost;
  return {
    asset, qty, avgPrice: qty ? cost / qty : 0, cost, invested: round2(cost), market, realized: round2(realized), income: round2(income),
    unrealized, totalReturn, returnPct: base > 0 ? totalReturn / base : 0, lastOp: list[list.length - 1]?.date, manualValue: manual,
  };
}

export function portfolio(assets: Asset[], ops: InvOp[]) {
  const pos = assets.filter(a => !a.archived).map(a => position(a, ops)).filter(p => p.qty > 0 || p.market > 0 || p.income > 0 || p.realized !== 0);
  const live = pos.filter(p => p.market > 0.005);
  const total = sum(live.map(p => p.market));
  const byBucket: Record<Bucket, number> = { A: 0, R: 0, C: 0, I: 0 };
  for (const p of live) byBucket[p.asset.bucket] = round2(byBucket[p.asset.bucket] + p.market);
  return {
    positions: pos, live, total, byBucket,
    cost: sum(live.map(p => p.cost)), income: sum(pos.map(p => p.income)), realized: sum(pos.map(p => p.realized)),
    unrealized: sum(live.map(p => p.unrealized)),
  };
}

/** Proventos por mês (últimos N meses até `to`) */
export function incomeByMonth(ops: InvOp[], to: string, n = 12) {
  const months = ymRange(ymAdd(to, -(n - 1)), to);
  return months.map(m => ({ month: m, value: sum(ops.filter(o => o.kind === 'P' && ym(o.date) === m).map(o => o.amount)) }));
}

export interface PlanLine { bucket: Bucket; current: number; target: number; targetPct: number; buy: number; assets: { asset: Asset; buy: number; current: number }[] }

/**
 * Sugestão de aporte (método ARCA): distribui o aporte para as classes mais abaixo da meta,
 * sem vender nada; dentro de cada classe, prioriza os ativos mais abaixo do peso-alvo (ou peso igual).
 */
export function rebalancePlan(live: Position[], targets: Record<Bucket, number>, contribution: number): PlanLine[] {
  const buckets: Bucket[] = ['A', 'R', 'C', 'I'];
  const cur: Record<Bucket, number> = { A: 0, R: 0, C: 0, I: 0 };
  for (const p of live) cur[p.asset.bucket] += p.market;
  const tSum = buckets.reduce((s, b) => s + (targets[b] || 0), 0) || 1;
  const total = buckets.reduce((s, b) => s + cur[b], 0) + contribution;
  const gap = Object.fromEntries(buckets.map(b => [b, Math.max(0, (targets[b] / tSum) * total - cur[b])])) as Record<Bucket, number>;
  const gapSum = buckets.reduce((s, b) => s + gap[b], 0);
  const buy = Object.fromEntries(buckets.map(b => [b, gapSum > 0 ? round2(contribution * gap[b] / gapSum) : round2(contribution * targets[b] / tSum)])) as Record<Bucket, number>;
  return buckets.map(b => {
    const inB = live.filter(p => p.asset.bucket === b);
    const wSum = inB.reduce((s, p) => s + (p.asset.target_weight ?? 1), 0) || 1;
    const after = cur[b] + buy[b];
    const g = inB.map(p => ({ p, g: Math.max(0, after * (p.asset.target_weight ?? 1) / wSum - p.market) }));
    const gs = g.reduce((s, x) => s + x.g, 0);
    return {
      bucket: b, current: round2(cur[b]), target: round2((targets[b] / tSum) * total), targetPct: targets[b] / tSum, buy: buy[b],
      assets: g.map(x => ({ asset: x.p.asset, current: x.p.market, buy: gs > 0 ? round2(buy[b] * x.g / gs) : 0 })).filter(x => x.buy >= 1).sort((a, b2) => b2.buy - a.buy),
    };
  });
}

/** Rentabilidade acumulada de uma série CDI diária (% a.d.) entre datas */
export function cdiAccum(series: { date: ISODate; rate: number }[], from: ISODate, to: ISODate) {
  return series.filter(s => s.date > from && s.date <= to).reduce((acc, s) => acc * (1 + s.rate / 100), 1) - 1;
}
