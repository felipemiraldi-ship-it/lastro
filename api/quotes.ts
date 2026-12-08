// Vercel Serverless Function: GET /api/quotes?tickers=PETR4,HGLG11,BTC
// Ações, FIIs, ETFs e BDRs via brapi.dev; cripto via /api/v2/crypto. O token fica só no servidor.
import type { VercelRequest, VercelResponse } from '@vercel/node';

const CRYPTO = new Set(['BTC', 'ETH', 'SOL', 'USDT', 'USDC', 'ADA', 'XRP', 'BNB', 'DOGE', 'LINK', 'DOT', 'AVAX', 'MATIC']);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const token = process.env.BRAPI_TOKEN;
  if (!token) return res.status(500).json({ error: 'BRAPI_TOKEN não configurado' });
  const list = String(req.query.tickers ?? '').split(',').map(s => s.trim().toUpperCase()).filter(s => /^[A-Z0-9.]{2,12}$/.test(s)).slice(0, 40);
  if (!list.length) return res.status(400).json({ error: 'informe tickers' });
  const out: Record<string, { price: number; name?: string; change?: number; currency?: string; time?: string }> = {};
  const stocks = list.filter(t => !CRYPTO.has(t)), coins = list.filter(t => CRYPTO.has(t));
  try {
    // o plano gratuito da brapi aceita 1 ticker por requisição: busca em paralelo
    await Promise.all(stocks.map(async t => {
      const r = await fetch(`https://brapi.dev/api/quote/${t}?token=${token}`);
      if (!r.ok) return;
      const j: any = await r.json();
      const q = j?.results?.[0];
      if (q?.regularMarketPrice != null) out[t] = { price: q.regularMarketPrice, name: q.longName || q.shortName, change: q.regularMarketChangePercent, currency: q.currency, time: q.regularMarketTime };
    }));
    if (coins.length) {
      const r = await fetch(`https://brapi.dev/api/v2/crypto?coin=${coins.join(',')}&currency=BRL&token=${token}`);
      if (r.ok) {
        const j: any = await r.json();
        for (const c of j?.coins ?? []) out[String(c.coin).toUpperCase()] = { price: c.regularMarketPrice, name: c.coinName, change: c.regularMarketChangePercent, currency: 'BRL' };
      }
    }
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    return res.status(200).json(out);
  } catch (e: any) {
    return res.status(502).json({ error: e?.message ?? 'falha ao consultar brapi' });
  }
}
