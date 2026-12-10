// Roda a cada 2 minutos (configurado no netlify.toml). Procura corridas
// que estão "pendente" (esperando resposta do motoboy) há mais de 5
// minutos, marca como "expirada", e avisa quem pediu: se veio do robô
// automático (tem pedido_id), oferece escolher outro motoboy ou deixar a
// empresa decidir; se veio do Chamar Frete direto, avisa que não teve
// resposta e sugere tentar outro entregador.

const LIMITE_MINUTOS = 5;

exports.handler = async function () {
  try {
    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    };

    const limiteData = new Date(Date.now() - LIMITE_MINUTOS * 60 * 1000).toISOString();

    const corridasResp = await fetch(
      `${SUPABASE_URL}/rest/v1/corridas_motoboy?status=eq.pendente&created_at=lt.${limiteData}&select=id,pedido_id,conversa_id,motoboy_id,entregador_profissional_id`,
      { headers }
    );
    const corridasExpiradas = await corridasResp.json();

    if (!corridasExpiradas || corridasExpiradas.length === 0) {
      return { statusCode: 200, body: JSON.stringify({ ok: true, expiradas: 0 }) };
    }

    // Notificação no celular de quem chamou (antes só ia mensagem no Papo,
    // e quem chamou pela tela de Pedidos nem isso recebia).
    const base = process.env.URL || 'https://guiazap.shop';
    const push = (userId, titulo, mensagem, url) => fetch(`${base}/.netlify/functions/enviar-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-secret': process.env.INTERNAL_FUNCTIONS_SECRET || '' },
      body: JSON.stringify({ titulo, mensagem, url, userIds: [userId] })
    }).catch(e => console.error('push timeout', e));
    const pedidosDaLoja = new Set();   // pedidos chamados pela loja (sem conversa)
    const fretesPorQuemChamou = {};    // user_id -> nº de entregadores que não responderam

    for (const corrida of corridasExpiradas) {
      // Marca como expirada primeiro, pra não processar ela de novo na
      // próxima rodada mesmo se algo abaixo der erro
      await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?id=eq.${corrida.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: 'expirada', respondido_em: new Date().toISOString() })
      });

      if (corrida.pedido_id && !corrida.conversa_id) {
        // Chamado pela LOJA na tela de Pedidos ("Entregadores do GuiaZap"):
        // não é o cliente que escolhe — o aviso vai pra loja (depois do laço)
        pedidosDaLoja.add(corrida.pedido_id);
      } else if (corrida.pedido_id) {
        // Veio do robô automático — busca o pedido pra achar a conversa do
        // CLIENTE (diferente da conversa com o motoboy) e oferece escolher outro
        const pedidoResp = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${corrida.pedido_id}&select=conversa_id,profissional_id`, { headers });
        const pedidos = await pedidoResp.json();
        const pedido = pedidos[0];
        if (pedido && pedido.conversa_id) {
          const donoResp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${pedido.profissional_id}&select=user_id`, { headers });
          const donos = await donoResp.json();
          const donoId = donos[0] ? donos[0].user_id : null;

          await fetch(`${SUPABASE_URL}/rest/v1/mensagens_chat`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              conversa_id: pedido.conversa_id,
              remetente_user_id: donoId,
              tipo: 'texto',
              texto: '⏳ O entregador escolhido não respondeu em 5 minutos. Digite o nome de outro entregador, ou *0* pra deixar a empresa escolher.',
              lida: false,
              enviado_por_bot: true
            })
          });
          await fetch(`${SUPABASE_URL}/rest/v1/atendimento_estado?conversa_id=eq.${pedido.conversa_id}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ estado: 'menu_principal', updated_at: new Date().toISOString() })
          });
          await fetch(`${SUPABASE_URL}/rest/v1/conversas?id=eq.${pedido.conversa_id}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ ultima_mensagem_em: new Date().toISOString() })
          });
        }
      } else if (corrida.conversa_id) {
        // Chamado direto (Chamar Frete) — avisa na mesma conversa (cliente
        // e entregador conversam direto ali) que não teve resposta a tempo
        const conversaResp = await fetch(`${SUPABASE_URL}/rest/v1/conversas?id=eq.${corrida.conversa_id}&select=profissional_id`, { headers });
        const conversas = await conversaResp.json();
        const profissionalIdConversa = conversas[0] ? conversas[0].profissional_id : null;
        let donoId = null;
        if (profissionalIdConversa) {
          const donoResp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${profissionalIdConversa}&select=user_id`, { headers });
          const donos = await donoResp.json();
          donoId = donos[0] ? donos[0].user_id : null;
        }

        const visResp = await fetch(`${SUPABASE_URL}/rest/v1/conversas?id=eq.${corrida.conversa_id}&select=visitante_user_id`, { headers });
        const vis = visResp.ok ? (await visResp.json())[0] : null;
        if (vis && vis.visitante_user_id) fretesPorQuemChamou[vis.visitante_user_id] = (fretesPorQuemChamou[vis.visitante_user_id] || 0) + 1;

        await fetch(`${SUPABASE_URL}/rest/v1/mensagens_chat`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            conversa_id: corrida.conversa_id,
            remetente_user_id: donoId,
            tipo: 'texto',
            texto: '⏳ Esse entregador não respondeu em 5 minutos. Tenta chamar outro no Banco de Entregadores ou no Chamar Frete.',
            lida: false,
            enviado_por_bot: true
          })
        });
        await fetch(`${SUPABASE_URL}/rest/v1/conversas?id=eq.${corrida.conversa_id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ ultima_mensagem_em: new Date().toISOString() })
        });
      }
    }

    // Loja: avisa uma vez por pedido, só se ninguém mais pode aceitar
    for (const pedidoId of pedidosDaLoja) {
      try {
        const [rAinda, rPed] = await Promise.all([
          fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?pedido_id=eq.${pedidoId}&status=in.(pendente,aceita,finalizada)&select=id`, { headers }),
          fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${pedidoId}&select=total,profissionais(user_id)`, { headers })
        ]);
        const ainda = rAinda.ok ? await rAinda.json() : [];
        const ped = rPed.ok ? (await rPed.json())[0] : null;
        const donoId = ped && ped.profissionais ? ped.profissionais.user_id : null;
        if (!ainda.length && donoId) {
          await push(donoId, '⏳ Nenhum entregador respondeu', `Ninguém aceitou a entrega do pedido de R$ ${Number(ped.total || 0).toFixed(2).replace('.', ',')} em 5 minutos. Chame de novo ou outros entregadores em Pedidos.`, '/pedidos.html');
        }
      } catch (e) { console.error('aviso loja timeout', e); }
    }
    // Frete pessoal: um aviso por pessoa, só se nenhum dos chamados está pendente/aceito
    for (const [userId, qtd] of Object.entries(fretesPorQuemChamou)) {
      try {
        const rc = await fetch(`${SUPABASE_URL}/rest/v1/conversas?visitante_user_id=eq.${userId}&select=id`, { headers });
        const ids = (rc.ok ? await rc.json() : []).map(c => c.id);
        let algumAinda = false;
        if (ids.length) {
          const desde = new Date(Date.now() - 60 * 60 * 1000).toISOString();
          const ra = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?conversa_id=in.(${ids.join(',')})&pedido_id=is.null&status=in.(pendente,aceita)&created_at=gt.${desde}&select=id`, { headers });
          algumAinda = (ra.ok ? await ra.json() : []).length > 0;
        }
        if (!algumAinda) {
          await push(userId, '⏳ Nenhum entregador respondeu', qtd > 1 ? `Os ${qtd} entregadores chamados não responderam em 5 minutos. Tente outros no Chamar Frete.` : 'O entregador que você chamou não respondeu em 5 minutos. Tente outro no Chamar Frete.', '/chamar-frete.html');
        }
      } catch (e) { console.error('aviso frete timeout', e); }
    }

    return { statusCode: 200, body: JSON.stringify({ ok: true, expiradas: corridasExpiradas.length }) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};