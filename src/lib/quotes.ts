// Cotações via função serverless /api/quotes (brapi.dev) e CDI via /api/cdi (Banco Central).
export interface Quote { price: number; name?: string; change?: number; currency?: string; time?: string }

export async function fetchQuotes(tickers: string[]): Promise<Record<string, Quote>> {
  const uniq = [...new Set(tickers.map(t => t.toUpperCase().trim()).filter(Boolean))];
  if (!uniq.length) return {};
  const out: Record<string, Quote> = {};
  for (let i = 0; i < uniq.length; i += 20) {
    const r = await fetch(`/api/quotes?tickers=${encodeURIComponent(uniq.slice(i, i + 20).join(','))}`);
    if (!r.ok) throw new Error(`Cotações indisponíveis (${r.status}). Confira o BRAPI_TOKEN no deploy.`);
    Object.assign(out, await r.json());
  }
  return out;
}

export async function fetchCDI(from: string): Promise<{ date: string; rate: number }[]> {
  const r = await fetch(`/api/cdi?from=${from}`);
  if (!r.ok) throw new Error('CDI indisponível');
  return r.json();
}

export interface Indicators { selic: { value: number; date: string }; cdi: { value: number; date: string }; ipca12: { value: number; date: string } }
export async function fetchIndicators(): Promise<Indicators> {
  const r = await fetch('/api/indicators');
  if (!r.ok) throw new Error('Indicadores indisponíveis');
  return r.json();
}
