import { useMemo, useState } from 'react';
import { Page } from '../App';
import { brl, parseMoney, round2 } from '../lib/util';
import { Kpi } from '../components/ui';
import { LineChart } from '../components/charts';

type Sys = 'SAC' | 'Price';

/** Tabela de amortização SAC (amortização constante) ou Price (parcela constante) */
export function amortize(pv: number, rateMonth: number, n: number, sys: Sys) {
  const rows: { k: number; parcela: number; juros: number; amort: number; saldo: number }[] = [];
  let saldo = pv;
  const pmt = rateMonth > 0 ? pv * rateMonth / (1 - (1 + rateMonth) ** -n) : pv / n;
  for (let k = 1; k <= n; k++) {
    const juros = saldo * rateMonth;
    const amort = sys === 'SAC' ? pv / n : pmt - juros;
    const parcela = sys === 'SAC' ? amort + juros : pmt;
    saldo = Math.max(0, saldo - amort);
    rows.push({ k, parcela: round2(parcela), juros: round2(juros), amort: round2(amort), saldo: round2(saldo) });
  }
  return rows;
}

export default function Simuladores() {
  const [pv, setPv] = useState('300000');
  const [rate, setRate] = useState('11');
  const [rateKind, setRateKind] = useState<'ano' | 'mes'>('ano');
  const [n, setN] = useState('360');
  const [extra, setExtra] = useState('0');
  const r = Number(rate.replace(',', '.')) / 100;
  const rm = rateKind === 'ano' ? (1 + r) ** (1 / 12) - 1 : r;
  const months = Math.max(1, Math.min(600, parseInt(n) || 1));
  const v = Math.max(0, parseMoney(pv) || 0);
  const sac = useMemo(() => amortize(v, rm, months, 'SAC'), [v, rm, months]);
  const price = useMemo(() => amortize(v, rm, months, 'Price'), [v, rm, months]);
  const tot = (x: typeof sac) => round2(x.reduce((a, b) => a + b.parcela, 0));
  // amortização extra mensal no SAC: quantos meses economiza
  const ex = Math.max(0, parseMoney(extra) || 0);
  let saldo = v, k = 0, juros = 0;
  while (saldo > 0.01 && k < 1200) { const j = saldo * rm; juros += j; saldo -= v / months + ex; k++; }
  const step = Math.max(1, Math.ceil(months / 60));
  const idx = sac.filter((_, i) => i % step === 0);
  return (
    <Page title="Simuladores de financiamento">
      <div className="grid g2">
        <div className="card form" style={{ alignContent: 'start' }}>
          <label className="f w"><span>Valor financiado</span><input inputMode="decimal" value={pv} onChange={e => setPv(e.target.value)} /></label>
          <label className="f"><span>Taxa de juros (%)</span><input inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} /></label>
          <label className="f"><span>Período da taxa</span><select value={rateKind} onChange={e => setRateKind(e.target.value as 'ano' | 'mes')}><option value="ano">ao ano</option><option value="mes">ao mês</option></select></label>
          <label className="f"><span>Prazo (meses)</span><input inputMode="numeric" value={n} onChange={e => setN(e.target.value)} /></label>
          <label className="f"><span>Amortização extra mensal (SAC)</span><input inputMode="decimal" value={extra} onChange={e => setExtra(e.target.value)} /></label>
          <p className="w small mute" style={{ margin: 0 }}>Taxa mensal equivalente: {(rm * 100).toFixed(4).replace('.', ',')}% · sem seguros e taxas administrativas.</p>
        </div>
        <div className="grid g2" style={{ alignContent: 'start' }}>
          <Kpi label="SAC · 1ª parcela" value={brl(sac[0]?.parcela ?? 0)} sub={<span className="mute">última {brl(sac[sac.length - 1]?.parcela ?? 0)}</span>} />
          <Kpi label="Price · parcela fixa" value={brl(price[0]?.parcela ?? 0)} />
          <Kpi label="SAC · total pago" value={brl(tot(sac))} sub={<span className="mute">juros {brl(tot(sac) - v)}</span>} />
          <Kpi label="Price · total pago" value={brl(tot(price))} sub={<span className="mute">juros {brl(tot(price) - v)}</span>} />
          {ex > 0 && <Kpi className="w" label={`SAC com ${brl(ex)} extra por mês`} value={`${k} meses`} sub={<span className="pos">{months - k} meses a menos · juros {brl(juros)}</span>} />}
        </div>
      </div>
      <div className="card sec"><h3>Parcela ao longo do tempo</h3>
        <LineChart labels={idx.map(x => `${x.k}`)} values={idx.map(x => x.parcela)} color="var(--acc)" second={{ name: 'Price', color: 'var(--ink)', values: price.filter((_, i) => i % step === 0).map(x => x.parcela) }} />
        <div className="legend"><span><i style={{ background: 'var(--acc)' }} />SAC</span><span><i style={{ background: 'var(--ink)' }} />Price</span></div>
      </div>
      <details className="card sec"><summary><b>Tabela completa (SAC × Price)</b></summary>
        <div className="scroll" style={{ maxHeight: 480 }}><table><thead><tr><th>Mês</th><th className="r">SAC parcela</th><th className="r">SAC saldo</th><th className="r">Price parcela</th><th className="r">Price saldo</th></tr></thead>
          <tbody>{sac.map((x, i) => <tr key={x.k}><td>{x.k}</td><td className="r num">{brl(x.parcela)}</td><td className="r num">{brl(x.saldo)}</td><td className="r num">{brl(price[i].parcela)}</td><td className="r num">{brl(price[i].saldo)}</td></tr>)}</tbody></table></div>
      </details>
    </Page>
  );
}
