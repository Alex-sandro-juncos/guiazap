// Código de 4 dígitos do FRETE PESSOAL (chamar-frete.html → entregador).
// Só quem chamou o frete (o "visitante" da conversa com o entregador) pode
// ver. Se a corrida ainda não tiver código, cria um agora — antes, quando o
// banco não gerava, o entregador pedia o código e ninguém tinha.
// O entregador nunca recebe o código por aqui (ele não é o visitante).
const crypto = require('crypto');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const resp = (c, o) => ({ statusCode: c, body: JSON.stringify(o) });

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') return resp(405, { error: 'method not allowed' });
    const { conversaId } = JSON.parse(event.body || '{}');
    if (!UUID.test(String(conversaId || ''))) return resp(400, { error: 'conversa inválida' });

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

    const token = (event.headers.authorization || event.headers.Authorization || '').replace('Bearer ', '');
    if (!token) return resp(401, { error: 'não autenticado' });
    const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
    if (!u.ok) return resp(401, { error: 'sessão inválida' });
    const usuario = await u.json();

    const rc = await fetch(`${SUPABASE_URL}/rest/v1/conversas?id=eq.${conversaId}&select=visitante_user_id`, { headers });
    const conversa = rc.ok ? (await rc.json())[0] : null;
    if (!conversa || conversa.visitante_user_id !== usuario.id) return resp(200, { ok: true, codigo: null });

    // Frete pessoal = corrida dessa conversa sem pedido, ainda não finalizada
    const rr = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?conversa_id=eq.${conversaId}&pedido_id=is.null&status=in.(pendente,aceita)&select=id,status,created_at&order=created_at.desc&limit=1`, { headers });
    const corrida = rr.ok ? (await rr.json())[0] : null;
    if (!corrida) return resp(200, { ok: true, codigo: null });

    const rcod = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy_codigo?corrida_id=eq.${corrida.id}&select=codigo`, { headers });
    let codigo = rcod.ok ? ((await rcod.json())[0] || {}).codigo : null;
    if (!codigo) {
      codigo = String(crypto.randomInt(1000, 10000));
      const ins = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy_codigo`, { method: 'POST', headers, body: JSON.stringify({ corrida_id: corrida.id, codigo }) });
      if (!ins.ok) {
        console.error('criar código do frete', await ins.text());
        return resp(500, { error: 'não consegui gerar o código' });
      }
    }
    return resp(200, { ok: true, codigo, status: corrida.status });
  } catch (e) {
    console.error('codigo-frete', e);
    return resp(500, { error: 'erro interno' });
  }
};