// Vercel Serverless Function: GET /api/cdi?from=YYYY-MM-DD
// Série 12 do SGS/Banco Central: CDI diário (% ao dia). Público, sem token.
import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const from = String(req.query.from ?? '');
  const m = from.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = new Date(); d.setFullYear(d.getFullYear() - 1);
  const ini = m ? `${m[3]}/${m[2]}/${m[1]}` : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  try {
    const r = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json&dataInicial=${ini}`);
    if (!r.ok) return res.status(502).json({ error: `BCB ${r.status}` });
    const j = (await r.json()) as { data: string; valor: string }[];
    const out = j.map(x => { const [dd, mm, yy] = x.data.split('/'); return { date: `${yy}-${mm}-${dd}`, rate: Number(x.valor) }; });
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
    return res.status(200).json(out);
  } catch (e: any) {
    return res.status(502).json({ error: e?.message ?? 'falha BCB' });
  }
}
