// Confere o token do Supabase enviado pelo app (Authorization: Bearer …).
import type { VercelRequest } from '@vercel/node';

export async function requireUser(req: VercelRequest): Promise<{ id: string; email?: string } | null> {
  const token = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const url = process.env.VITE_SUPABASE_URL, anon = process.env.VITE_SUPABASE_ANON_KEY;
  if (!token || !url || !anon) return null;
  const r = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: anon } });
  if (!r.ok) return null;
  const u: any = await r.json();
  return u?.id ? { id: u.id, email: u.email } : null;
}
