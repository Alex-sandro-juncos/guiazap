// Situação do chamado de entrega dos pedidos da loja: quantos entregadores
// foram chamados, se alguém aceitou e quem. Usado pela tela de Pedidos pra
// mostrar "procurando entregador…" e avisar quando um aceitar.
// Só devolve dados de pedidos de lojas do usuário logado.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ error: 'method not allowed' }) };
    }
    const { pedidoIds } = JSON.parse(event.body || '{}');
    const ids = [...new Set((Array.isArray(pedidoIds) ? pedidoIds : []).map(String))].filter(id => UUID.test(id)).slice(0, 40);
    if (!ids.length) return { statusCode: 200, body: JSON.stringify({ ok: true, pedidos: {} }) };

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };

    const token = (event.headers.authorization || event.headers.Authorization || '').replace('Bearer ', '');
    if (!token) return { statusCode: 401, body: JSON.stringify({ error: 'não autenticado' }) };
    const uResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
    if (!uResp.ok) return { statusCode: 401, body: JSON.stringify({ error: 'sessão inválida ou expirada' }) };
    const usuario = await uResp.json();

    // Só os pedidos que são de lojas desse usuário
    const pResp = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=in.(${ids.join(',')})&select=id,profissionais(user_id)`, { headers });
    const pedidos = pResp.ok ? await pResp.json() : [];
    const meus = pedidos.filter(p => p.profissionais && p.profissionais.user_id === usuario.id).map(p => p.id);
    if (!meus.length) return { statusCode: 200, body: JSON.stringify({ ok: true, pedidos: {} }) };

    const cResp = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?pedido_id=in.(${meus.join(',')})&select=pedido_id,status,motoboy_id,entregador_profissional_id`, { headers });
    const corridas = cResp.ok ? await cResp.json() : [];

    // Nomes de quem aceitou
    const aceitas = corridas.filter(c => c.status === 'aceita' || c.status === 'finalizada');
    const idsMoto = [...new Set(aceitas.map(c => c.motoboy_id).filter(Boolean))];
    const idsEnt = [...new Set(aceitas.map(c => c.entregador_profissional_id).filter(Boolean))];
    const nomes = {};
    if (idsMoto.length) {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/motoboys?id=in.(${idsMoto.join(',')})&select=id,nome_exibicao`, { headers });
      (r.ok ? await r.json() : []).forEach(m => { nomes['m:' + m.id] = m.nome_exibicao; });
    }
    if (idsEnt.length) {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=in.(${idsEnt.join(',')})&select=id,name`, { headers });
      (r.ok ? await r.json() : []).forEach(p => { nomes['e:' + p.id] = p.name; });
    }

    const out = {};
    meus.forEach(id => { out[id] = { chamados: 0, pendentes: 0, recusadas: 0, aceitaPor: null }; });
    corridas.forEach(c => {
      const o = out[c.pedido_id];
      if (!o) return;
      o.chamados++;
      if (c.status === 'pendente') o.pendentes++;
      else if (c.status === 'recusada') o.recusadas++;
      else if (c.status === 'aceita' || c.status === 'finalizada') {
        o.aceitaPor = (c.motoboy_id && nomes['m:' + c.motoboy_id]) || (c.entregador_profissional_id && nomes['e:' + c.entregador_profissional_id]) || 'Um entregador';
      }
    });
    return { statusCode: 200, body: JSON.stringify({ ok: true, pedidos: out }) };
  } catch (e) {
    console.error('status-corridas-pedidos', e);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro ao consultar' }) };
  }
};