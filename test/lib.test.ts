import { describe, expect, it } from 'vitest';
import { addMonths, hash, merchantKey, parseMoney } from '../src/lib/util';
import { cardDueDate, reconcile, splitInstallments, projectFuture } from '../src/lib/finance';
import { position, rebalancePlan, portfolio } from '../src/lib/invest';
import { splitDescription, parseMeuPlanner } from '../src/lib/import/meuPlanner';
import { parseOFX } from '../src/lib/import/ofx';
import { guessClass } from '../src/lib/import/b3';
import type { Asset, InvOp, Tx } from '../src/lib/types';

const tx = (p: Partial<Tx>): Tx => ({ id: Math.random().toString(36), household_id: 'h', kind: 'D', date: '2026-11-10', eff_date: '2026-11-25', amount: -10, description: 'X', category_id: null, account_id: 'a', card_id: null, status: 'C', series_id: null, inst_n: null, inst_of: null, recurring: false, note: null, bank_text: null, import_key: null, created_by: null, ...p });

describe('util', () => {
  it('money', () => {
    expect(parseMoney('-R$ 1.234,56')).toBe(-1234.56);
    expect(parseMoney('R$ 0,01')).toBe(0.01);
    expect(parseMoney('11.163,02')).toBe(11163.02);
    expect(parseMoney(-4.5)).toBe(-4.5);
  });
  it('months clamp end of month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-11-25', 2)).toBe('2027-01-25');
  });
  it('merchant key strips processor prefixes', () => {
    expect(merchantKey('IFD*28 447 929 MARCELLO B')).toBe('MARCELLO');
    expect(merchantKey('Debito visa electron brasil - Armazem Urbano')).toBe('ARMAZEM URBANO');
    expect(merchantKey('ARMAZÉM URBANO')).toBe('ARMAZEM URBANO');
  });
  it('hash stable', () => { expect(hash('abc')).toBe(hash('abc')); expect(hash('abc')).not.toBe(hash('abd')); });
});

describe('cartão', () => {
  const card = { closing_day: 18, due_day: 25 };
  it('compra antes do fechamento vence no mesmo mês', () => expect(cardDueDate(card, '2026-11-10')).toBe('2026-11-25'));
  it('compra no fechamento vai para o próximo', () => expect(cardDueDate(card, '2026-11-18')).toBe('2026-12-25'));
  it('vencimento antes do fechamento cai no mês seguinte', () => expect(cardDueDate({ closing_day: 28, due_day: 5 }, '2026-12-10')).toBe('2027-01-05'));
  it('parcelas somam o total', () => { const p = splitInstallments(100, 3); expect(p).toEqual([33.34, 33.33, 33.33]); });
});

describe('Meu Planner', () => {
  it('separa parcela e recorrência', () => {
    expect(splitDescription('LEROY MERLIN; Gasto Parcelado - Parcela 3/6')).toMatchObject({ description: 'LEROY MERLIN', inst_n: 3, inst_of: 6 });
    expect(splitDescription('NETFLIX; Gasto Recorrente - Mês Out/2026')).toMatchObject({ description: 'NETFLIX', recurring: true });
    expect(splitDescription('13º Salário; Receita Recorrente - Mês Nov/2026')).toMatchObject({ description: '13º Salário', recurring: true });
  });
  it('linhas idênticas recebem chaves diferentes', () => {
    const H = ['Data do evento', 'Data de efetivação', 'Categoria', 'Subcategoria', 'Inst. Financeira - Partição', 'Cartão de crédito', 'Descrição', 'Valor', 'Status'];
    const r = ['20/09/2026', '30/10/2026', 'Gastos Extras', 'Utensílios', 'Santander', 'Visa', 'AMAZON; Gasto Parcelado - Parcela 3/3', -88, 'Pendente'];
    const out = parseMeuPlanner([H, r, r]);
    expect(out).toHaveLength(2);
    expect(out[0].import_key).not.toBe(out[1].import_key);
    expect(out[0]).toMatchObject({ status: 'P', inst_n: 3, kind: 'D', date: '2026-09-20', eff_date: '2026-10-30' });
  });
});

describe('conciliação', () => {
  it('casa valor exato, ajusta centavos e aponta faltantes', () => {
    const app = [tx({ amount: -97.89, description: 'FECHADURA', inst_n: 5, inst_of: 6, date: '2026-07-02' }), tx({ amount: -50, description: 'SEM PARAR', date: '2026-10-25' }), tx({ amount: -5.95, description: 'CLUBE IFOOD', recurring: true, date: '2026-11-21' })];
    const doc = [
      { date: '2026-07-02', amount: -97.85, description: 'AMAZON BR', inst_n: 5, inst_of: 6 },
      { date: '2026-10-25', amount: -50, description: 'SEM PARAR' },
      { date: '2026-11-16', amount: -50, description: 'SEM PARAR' },
      { date: '2026-11-21', amount: -8.95, description: 'IFD*IFOOD' },
    ];
    const r = reconcile(doc, app);
    expect(r.matched).toHaveLength(1);
    expect(r.adjusted.map(a => a.diff).sort()).toEqual([-3, 0.04]);
    expect(r.missing).toHaveLength(1);
    expect(r.extra).toHaveLength(0);
  });
});

describe('projeção', () => {
  it('projeta parcelas restantes e recorrências', () => {
    const list = [
      tx({ description: 'TV', inst_n: 10, inst_of: 12, eff_date: '2026-11-25', amount: -100 }),
      tx({ description: 'NETFLIX', recurring: true, eff_date: '2026-11-25', amount: -59.9 }),
    ];
    const p = projectFuture(list, '2026-12', 3);
    expect(p.filter(x => x.source === 'parcela').map(x => x.inst)).toEqual(['11/12', '12/12']);
    expect(p.filter(x => x.source === 'recorrente')).toHaveLength(3);
  });
});

describe('investimentos', () => {
  const a: Asset = { id: 'x', household_id: 'h', ticker: 'PETR4', name: null, class: 'acao', bucket: 'A', currency: 'BRL', broker: null, owner: null, target_weight: null, quote_source: 'brapi', price: 40, price_at: null, index_rate: null, maturity: null, archived: false };
  const op = (p: Partial<InvOp>): InvOp => ({ id: Math.random() + '', household_id: 'h', asset_id: 'x', date: '2026-01-01', kind: 'C', qty: 0, price: 0, fees: 0, amount: 0, subkind: null, note: null, import_key: null, ...p });
  it('preço médio, venda e proventos', () => {
    const p = position(a, [op({ qty: 100, price: 30, amount: 3000 }), op({ date: '2026-02-01', qty: 100, price: 40, amount: 4000 }), op({ date: '2026-03-01', kind: 'V', qty: 50, price: 45, amount: 2250 }), op({ date: '2026-03-10', kind: 'P', amount: 120 })]);
    expect(p.qty).toBe(150);
    expect(p.avgPrice).toBeCloseTo(35);
    expect(p.realized).toBeCloseTo(500);
    expect(p.market).toBe(6000);
    expect(p.income).toBe(120);
  });
  it('aporte vai para a classe abaixo da meta', () => {
    const fii = { ...a, id: 'f', ticker: 'HGLG11', class: 'fii' as const, bucket: 'R' as const, price: 100 };
    const pf = portfolio([a, fii], [op({ qty: 100, price: 40, amount: 4000 }), op({ asset_id: 'f', qty: 10, price: 100, amount: 1000 })]);
    const plan = rebalancePlan(pf.live, { A: 50, R: 50, C: 0, I: 0 }, 1000);
    expect(plan.find(p => p.bucket === 'R')!.buy).toBe(1000);
  });
  it('classifica tickers', () => {
    expect(guessClass('PETR4')).toBe('acao'); expect(guessClass('HGLG11', 'CSHG LOGISTICA FII')).toBe('fii');
    expect(guessClass('BOVA11')).toBe('etf'); expect(guessClass('AAPL34')).toBe('bdr'); expect(guessClass('Tesouro IPCA+ 2035')).toBe('tesouro');
  });
});

describe('OFX', () => {
  it('lê transações', () => {
    const t = parseOFX('<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261207120000[-3:BRT]<TRNAMT>-33.04<FITID>123<MEMO>Armazem Urbano</STMTTRN></OFX>');
    expect(t[0]).toMatchObject({ date: '2026-12-07', amount: -33.04, import_key: 'ofx:123' });
  });
});

describe('periodicidade de recorrências', () => {
  it('13º salário é anual; mensalidade é mensal', async () => {
    const { recurrenceStep, projectFuture } = await import('../src/lib/finance');
    expect(recurrenceStep([tx({ description: '13º Salário', recurring: true, amount: 13500 })])).toBe(12);
    expect(recurrenceStep([tx({ eff_date: '2026-10-25' }), tx({ eff_date: '2026-11-25' })])).toBe(1);
    const p = projectFuture([tx({ description: '13º Salário', recurring: true, amount: 13500, eff_date: '2026-12-20' })], '2027-01', 12);
    expect(p.map(x => x.month)).toEqual(['2027-12']);
  });
});
