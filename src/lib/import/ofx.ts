// OFX (extrato bancário padrão exportado por quase todos os bancos) e CSV simples.
import { keyer, parseMoney, round2 } from '../util';
import type { ImportedTx } from './types';
import { cellDate } from './meuPlanner';

export function parseOFX(text: string): ImportedTx[] {
  const key = keyer('ofx');
  const out: ImportedTx[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  const tag = (b: string, t: string) => (b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1] ?? '').trim();
  for (const b of blocks) {
    const dt = tag(b, 'DTPOSTED'); const amt = parseFloat(tag(b, 'TRNAMT').replace(',', '.'));
    if (!/^\d{8}/.test(dt) || !Number.isFinite(amt)) continue;
    const date = `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}`;
    const desc = [tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' - ');
    const fitid = tag(b, 'FITID');
    const amount = round2(amt);
    out.push({ date, eff_date: date, amount, kind: amount >= 0 ? 'R' : 'D', description: desc, bank_text: desc, status: 'C',
      import_key: fitid ? `ofx:${fitid}` : key(`${date}|${desc}|${amount}`) });
  }
  return out;
}

/** CSV genérico: detecta colunas de data, descrição e valor pelo cabeçalho */
export function parseCSV(text: string): ImportedTx[] {
  const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows = text.split(/\r?\n/).filter(Boolean).map(l => splitCSVLine(l, sep));
  const H = rows[0].map(h => h.toLowerCase());
  const cD = H.findIndex(h => /data/.test(h)), cS = H.findIndex(h => /descri|hist|lan[cç]amento/.test(h)), cV = H.findIndex(h => /valor|amount/.test(h));
  if (cD < 0 || cV < 0) throw new Error('CSV precisa de colunas "Data" e "Valor".');
  const key = keyer('csv');
  return rows.slice(1).flatMap(r => {
    const date = cellDate(r[cD]); const amount = round2(parseMoney(r[cV]));
    if (!date || !Number.isFinite(amount)) return [];
    const desc = (r[cS] ?? '').trim();
    return [{ date, eff_date: date, amount, kind: amount >= 0 ? 'R' : 'D', description: desc, bank_text: desc, status: 'C', import_key: key(`${date}|${desc}|${amount}`) } as ImportedTx];
  });
}

function splitCSVLine(line: string, sep: string): string[] {
  const out: string[] = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === sep && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim());
}
