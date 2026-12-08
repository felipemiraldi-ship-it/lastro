// GET /api/indicators → SELIC meta, CDI anualizado, IPCA 12 meses (SGS/Banco Central)
import type { VercelRequest, VercelResponse } from '@vercel/node';

const SERIES = { selic: 432, cdi: 4389, ipca12: 13522 } as const;

async function last(code: number) {
  const r = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados/ultimos/1?formato=json`);
  if (!r.ok) throw new Error(`BCB ${code}: ${r.status}`);
  const [x] = (await r.json()) as { data: string; valor: string }[];
  const [d, m, y] = x.data.split('/');
  return { value: Number(x.valor), date: `${y}-${m}-${d}` };
}

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  try {
    const [selic, cdi, ipca12] = await Promise.all([last(SERIES.selic), last(SERIES.cdi), last(SERIES.ipca12)]);
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
    return res.status(200).json({ selic, cdi, ipca12 });
  } catch (e: any) {
    return res.status(502).json({ error: e?.message ?? 'BCB indisponível' });
  }
}
