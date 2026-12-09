// Aceitar / recusar / finalizar uma corrida que NÃO tem conversa no Papo
// (as criadas pela tela de Pedidos em "Entregadores do GuiaZap"). As corridas
// com conversa continuam sendo respondidas pelo robô do chat.
// Confere que quem responde é o próprio entregador/motoboy da corrida.
//   aceitar: só se ninguém pegou ainda; as outras chamadas do mesmo pedido
//            expiram, e o pedido passa a ter esse entregador.
//   recusar: marca recusada.
//   finalizar: só depois que o pedido já foi concluído com o código
//              (confirmar_entrega_pedido), marca a corrida como entregue.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const resp = (code, obj) => ({ statusCode: code, body: JSON.stringify(obj) });

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') return resp(405, { error: 'method not allowed' });
    const { corridaId, acao } = JSON.parse(event.body || '{}');
    if (!UUID.test(String(corridaId || ''))) return resp(400, { error: 'corrida inválida' });
    if (!['aceitar', 'recusar', 'finalizar'].includes(acao)) return resp(400, { error: 'ação inválida' });

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
    const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

    const token = (event.headers.authorization || event.headers.Authorization || '').replace('Bearer ', '');
    if (!token) return resp(401, { error: 'não autenticado' });
    const uResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
    if (!uResp.ok) return resp(401, { error: 'sessão inválida ou expirada' });
    const usuario = await uResp.json();

    const cResp = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?id=eq.${corridaId}&select=id,pedido_id,status,motoboy_id,entregador_profissional_id`, { headers });
    const corrida = cResp.ok ? (await cResp.json())[0] : null;
    if (!corrida) return resp(404, { error: 'corrida não encontrada' });

    // É mesmo dessa pessoa?
    let dono = false;
    if (corrida.entregador_profissional_id) {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${corrida.entregador_profissional_id}&select=user_id`, { headers });
      const p = r.ok ? (await r.json())[0] : null;
      dono = !!(p && p.user_id === usuario.id);
    }
    if (!dono && corrida.motoboy_id) {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/motoboys?id=eq.${corrida.motoboy_id}&select=user_id`, { headers });
      const m = r.ok ? (await r.json())[0] : null;
      dono = !!(m && m.user_id === usuario.id);
    }
    if (!dono) return resp(403, { error: 'essa corrida não é sua' });

    const agora = new Date().toISOString();
    const patch = async (filtro, corpo) => fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?${filtro}`, {
      method: 'PATCH', headers: Object.assign({ Prefer: 'return=representation' }, headers), body: JSON.stringify(corpo)
    });

    if (acao === 'recusar') {
      if (corrida.status !== 'pendente') return resp(400, { error: 'essa corrida já foi respondida' });
      await patch(`id=eq.${corridaId}&status=eq.pendente`, { status: 'recusada', respondido_em: agora });
      return resp(200, { ok: true, status: 'recusada' });
    }

    if (acao === 'aceitar') {
      if (corrida.status !== 'pendente') return resp(400, { error: 'essa corrida já foi respondida' });
      if (corrida.pedido_id) {
        const jaResp = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?pedido_id=eq.${corrida.pedido_id}&status=in.(aceita,finalizada)&id=neq.${corridaId}&select=id`, { headers });
        const ja = jaResp.ok ? await jaResp.json() : [];
        if (ja.length) {
          await patch(`id=eq.${corridaId}&status=eq.pendente`, { status: 'expirada', respondido_em: agora });
          return resp(409, { error: 'outro entregador já pegou essa entrega' });
        }
      }
      // Só aceita se ainda estiver pendente (evita dois aceitarem ao mesmo tempo)
      const up = await patch(`id=eq.${corridaId}&status=eq.pendente`, { status: 'aceita', respondido_em: agora });
      const linhas = up.ok ? await up.json() : [];
      if (!linhas.length) return resp(409, { error: 'essa corrida não está mais disponível' });

      if (corrida.pedido_id) {
        // As outras chamadas do mesmo pedido saem da lista dos outros entregadores
        await patch(`pedido_id=eq.${corrida.pedido_id}&status=eq.pendente&id=neq.${corridaId}`, { status: 'expirada', respondido_em: agora });
        // O pedido passa a ter esse entregador (é ele quem confirma a entrega com o código)
        const pr = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${corrida.pedido_id}&select=status`, { headers });
        const ped = pr.ok ? (await pr.json())[0] : null;
        const corpo = { motoboy_user_id: usuario.id, updated_at: agora };
        if (ped && ['aceito', 'preparando', 'pronto'].includes(ped.status)) corpo.status = 'saiu_entrega';
        const upPed = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${corrida.pedido_id}`, { method: 'PATCH', headers, body: JSON.stringify(corpo) });
        if (!upPed.ok) {
          console.error('pedido não atualizado no aceite', await upPed.text());
          // tenta ao menos ligar o entregador ao pedido
          await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${corrida.pedido_id}`, { method: 'PATCH', headers, body: JSON.stringify({ motoboy_user_id: usuario.id }) });
        }
      }
      return resp(200, { ok: true, status: 'aceita' });
    }

    // finalizar
    if (corrida.status !== 'aceita') return resp(400, { error: 'essa corrida não está em andamento' });
    if (corrida.pedido_id) {
      const pr = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${corrida.pedido_id}&select=status`, { headers });
      const ped = pr.ok ? (await pr.json())[0] : null;
      if (!ped || ped.status !== 'concluido') return resp(400, { error: 'o pedido ainda não foi confirmado com o código' });
    }
    await patch(`id=eq.${corridaId}&status=eq.aceita`, { status: 'finalizada', respondido_em: agora });
    return resp(200, { ok: true, status: 'finalizada' });
  } catch (e) {
    console.error('responder-corrida-entregador', e);
    return resp(500, { error: 'erro interno' });
  }
};