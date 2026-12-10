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
    const { corridaId, acao, codigo } = JSON.parse(event.body || '{}');
    if (!UUID.test(String(corridaId || ''))) return resp(400, { error: 'corrida inválida' });
    if (!['aceitar', 'recusar', 'finalizar', 'entregar'].includes(acao)) return resp(400, { error: 'ação inválida' });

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
      // Avisa a loja que chamou: quem recusou e quantos ainda podem aceitar
      if (corrida.pedido_id) {
        try {
          const [rp, rr, rn] = await Promise.all([
            fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${corrida.pedido_id}&select=total,profissionais(user_id)`, { headers }),
            fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?pedido_id=eq.${corrida.pedido_id}&status=eq.pendente&select=id`, { headers }),
            corrida.entregador_profissional_id ? fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${corrida.entregador_profissional_id}&select=name`, { headers }) : Promise.resolve(null)
          ]);
          const ped = rp.ok ? (await rp.json())[0] : null;
          const restam = rr.ok ? (await rr.json()).length : 0;
          const nome = rn && rn.ok ? ((await rn.json())[0] || {}).name : null;
          const donoId = ped && ped.profissionais ? ped.profissionais.user_id : null;
          if (donoId) {
            await fetch(`${process.env.URL || 'https://guiazap.shop'}/.netlify/functions/enviar-push`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-internal-secret': process.env.INTERNAL_FUNCTIONS_SECRET || '' },
              body: JSON.stringify({
                titulo: '❌ Entregador recusou',
                mensagem: `${nome || 'Um entregador'} recusou a entrega do pedido de R$ ${Number(ped.total || 0).toFixed(2).replace('.', ',')}. ` + (restam ? `Ainda esperando ${restam}.` : 'Ninguém mais foi chamado — chame outro em Pedidos.'),
                url: '/pedidos.html', userIds: [donoId]
              })
            });
          }
        } catch (e) { console.error('push recusa', e); }
      }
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

    // entregar: confere o código do cliente AQUI (no servidor, com o código
    // guardado no pedido) e conclui. Antes dependia de outra função do banco
    // que respondia "código incorreto" mesmo com o código certo.
    if (acao === 'entregar') {
      if (corrida.status !== 'aceita') return resp(400, { error: 'essa corrida não está em andamento' });
      if (!corrida.pedido_id) return resp(400, { error: 'corrida sem pedido' });
      const digitado = String(codigo || '').replace(/\D/g, '');
      if (!digitado) return resp(400, { error: 'digite o código' });

      // Limite: 5 erros em 15 min bloqueiam por 15 min (mesma regra do robô)
      const desde = new Date(Date.now() - 15 * 60000).toISOString();
      const tResp = await fetch(`${SUPABASE_URL}/rest/v1/codigo_tentativas_erradas?corrida_id=eq.${corridaId}&criado_em=gt.${desde}&select=id`, { headers });
      const tentativas = tResp.ok ? await tResp.json() : [];
      if (tentativas.length >= 5) return resp(429, { error: 'muitas tentativas erradas — espera 15 minutos e confere o código com o cliente' });

      const pr = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${corrida.pedido_id}&select=id,status,codigo_confirmacao,taxa_entrega,profissional_id,total`, { headers });
      if (!pr.ok) { console.error('ler pedido', await pr.text()); return resp(500, { error: 'não consegui ler o pedido' }); }
      const ped = (await pr.json())[0];
      if (!ped) return resp(404, { error: 'pedido não encontrado' });
      if (ped.status === 'concluido') {
        await patch(`id=eq.${corridaId}&status=eq.aceita`, { status: 'finalizada', respondido_em: agora });
        return resp(200, { ok: true, status: 'finalizada', jaConcluido: true });
      }
      const certo = String(ped.codigo_confirmacao || '').replace(/\D/g, '');
      if (!certo || certo !== digitado) {
        await fetch(`${SUPABASE_URL}/rest/v1/codigo_tentativas_erradas`, { method: 'POST', headers, body: JSON.stringify({ corrida_id: corridaId }) }).catch(() => {});
        // Dica: o código é de outra entrega que essa pessoa também está fazendo?
        let dica = '';
        const outras = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?status=eq.aceita&id=neq.${corridaId}&or=(entregador_profissional_id.eq.${corrida.entregador_profissional_id || '00000000-0000-0000-0000-000000000000'},motoboy_id.eq.${corrida.motoboy_id || '00000000-0000-0000-0000-000000000000'})&select=pedido_id`, { headers });
        const idsOutras = (outras.ok ? await outras.json() : []).map(c => c.pedido_id).filter(Boolean);
        if (idsOutras.length) {
          const op = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=in.(${idsOutras.join(',')})&select=id,total,codigo_confirmacao`, { headers });
          const achou = (op.ok ? await op.json() : []).find(p => String(p.codigo_confirmacao || '').replace(/\D/g, '') === digitado);
          if (achou) dica = ` Esse é o código da OUTRA entrega (pedido de R$ ${Number(achou.total || 0).toFixed(2).replace('.', ',')}) — confirma naquela.`;
        }
        return resp(400, { error: 'código não confere.' + (dica || ' Confere com o cliente (é o código do pedido de R$ ' + Number(ped.total || 0).toFixed(2).replace('.', ',') + ').') });
      }

      // Código certo: conclui o pedido. 1º a função própria do entregador
      // (sql/entregador-conclui-pedido.sql, já cria o repasse); se ela ainda
      // não existir, tenta a do robô; por último, atualiza o pedido direto.
      let concluiu = false, erroConcluir = '';
      const r1 = await fetch(`${SUPABASE_URL}/rest/v1/rpc/guiazap_concluir_pedido_entregador`, { method: 'POST', headers, body: JSON.stringify({ p_pedido_id: ped.id, p_entregador_user: usuario.id }) });
      if (r1.ok) {
        const j1 = await r1.json().catch(() => ({}));
        if (j1 && j1.ok) concluiu = true; else erroConcluir = (j1 && j1.erro) || 'erro';
      } else {
        erroConcluir = await r1.text();
        console.error('concluir (entregador)', erroConcluir);
        const r2 = await fetch(`${SUPABASE_URL}/rest/v1/rpc/guiazap_concluir_pedido_da_corrida`, { method: 'POST', headers, body: JSON.stringify({ p_corrida_id: corridaId }) });
        if (r2.ok) concluiu = true;
        else {
          console.error('concluir (robô)', await r2.text());
          const r3 = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${ped.id}`, { method: 'PATCH', headers: Object.assign({ Prefer: 'return=representation' }, headers), body: JSON.stringify({ status: 'concluido', motoboy_user_id: usuario.id, updated_at: agora }) });
          if (r3.ok && (await r3.json()).length) concluiu = true;
          else erroConcluir = 'rode o sql/entregador-conclui-pedido.sql no Supabase';
        }
      }
      if (!concluiu) {
        let det = erroConcluir;
        try { const j = JSON.parse(det); det = j.message || det; } catch (e) {}
        return resp(500, { error: 'código certo, mas não consegui concluir o pedido (' + String(det).slice(0, 160) + ')' });
      }
      // Repasse do frete pro entregador (se a função usada não criou)
      if (Number(ped.taxa_entrega || 0) > 0) {
        const rr = await fetch(`${SUPABASE_URL}/rest/v1/repasses_motoboy?pedido_id=eq.${ped.id}&select=id`, { headers });
        const ja = rr.ok ? await rr.json() : [];
        if (!ja.length) {
          await fetch(`${SUPABASE_URL}/rest/v1/repasses_motoboy`, { method: 'POST', headers, body: JSON.stringify({ motoboy_user_id: usuario.id, pedido_id: ped.id, profissional_id: ped.profissional_id, valor: ped.taxa_entrega, status: 'pendente' }) })
            .then(async r => { if (!r.ok) console.error('repasse', await r.text()); }).catch(() => {});
        }
      }
      await patch(`id=eq.${corridaId}&status=eq.aceita`, { status: 'finalizada', respondido_em: agora });
      return resp(200, { ok: true, status: 'finalizada', valor: Number(ped.taxa_entrega || 0) });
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