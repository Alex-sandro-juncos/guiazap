// Arquivo auxiliar (não é uma function pública própria, é usado por dentro
// das outras) — confere se quem está chamando está logado de verdade no
// GuiaZap (token JWT válido do Supabase). Usado nas functions que chamam
// serviço de fora (busca de link, código de barras) pra que ninguém consiga
// usar elas como "proxy grátis" sem nem ter conta no site.

async function exigirLogin(event) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;

  const headers = event.headers || {};
  const token = (headers.authorization || headers.Authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { ok: false, statusCode: 401, error: 'não autenticado' };
  }

  try {
    const resp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` }
    });
    if (!resp.ok) {
      return { ok: false, statusCode: 401, error: 'sessão inválida ou expirada' };
    }
    const usuario = await resp.json();
    if (!usuario || !usuario.id) {
      return { ok: false, statusCode: 401, error: 'sessão inválida ou expirada' };
    }
    return { ok: true, usuario };
  } catch (e) {
    console.error('erro ao conferir login:', e);
    return { ok: false, statusCode: 500, error: 'não consegui conferir o login agora' };
  }
}

module.exports = { exigirLogin };