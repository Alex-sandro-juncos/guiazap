// Fecha um pedido da Vitrine SEM cartão salvo — usado pelo carrinho (toque)
// e pelo modo voz quando a pessoa escolhe pagar com:
//   'pix'            → Pix agora: cria o pedido e manda o link do Mercado
//                      Pago no Papo (lá dá pra pagar com Pix)
//   'dinheiro'       → dinheiro na entrega/retirada
//   'pix_entrega'    → Pix na hora da entrega/retirada
//   'cartao_entrega' → cartão na maquininha, na entrega/retirada
//
// ⚠️ SEGURANÇA: o preço e o frete são SEMPRE recalculados aqui
// (pedido-preco-helper.js) — o navegador só diz quais produtos e quantos.
// E "pagar na entrega" só é aceito se a empresa aceitar essa forma de
// pagamento (configuração do atendimento).

const { recalcularPedido } = require('./pedido-preco-helper');
const { exigirLogin } = require('./exigir-login-helper');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FORMAS = {
  pix: { texto: 'Pix (link de pagamento)', naEntrega: false },
  dinheiro: { texto: 'Dinheiro', naEntrega: true, flag: 'aceita_dinheiro' },
  pix_entrega: { texto: 'Pix na entrega', naEntrega: true, flag: 'aceita_pix' },
  cartao_entrega: { texto: 'Cartão na entrega', naEntrega: true, flag: 'aceita_cartao' }
};

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ error: 'method not allowed' }) };
    }

    const login = await exigirLogin(event);
    if (!login.ok) return { statusCode: login.statusCode, body: JSON.stringify({ error: login.error }) };
    const usuario = login.usuario;

    const { profissionalId, itens, formaPagamento, enderecoEntrega, latitudeEntrega, longitudeEntrega } = JSON.parse(event.body || '{}');
    if (!UUID_REGEX.test(String(profissionalId || ''))) {
      return { statusCode: 400, body: JSON.stringify({ error: 'loja inválida' }) };
    }
    const forma = FORMAS[formaPagamento];
    if (!forma) {
      return { statusCode: 400, body: JSON.stringify({ error: 'forma de pagamento inválida' }) };
    }

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const SITE_URL = process.env.URL || 'https://guiazap.shop';
    const headers = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    };

    const temEntrega = !!enderecoEntrega;

    // 1. A empresa aceita essa forma de pagamento?
    if (forma.naEntrega) {
      const cfgResp = await fetch(`${SUPABASE_URL}/rest/v1/atendimento_config?profissional_id=eq.${profissionalId}&select=*`, { headers });
      const cfg = (cfgResp.ok ? await cfgResp.json() : [])[0] || {};
      // Igual ao robô: na RETIRADA a pessoa está lá pessoalmente, então
      // pagar na hora sempre vale; na ENTREGA depende da configuração
      if (temEntrega && !cfg.aceita_pagamento_entrega) {
        return { statusCode: 200, body: JSON.stringify({ ok: false, erro: 'essa loja não aceita pagamento na entrega — dá pra pagar com Pix agora, pelo link' }) };
      }
      if (cfg[forma.flag] === false) {
        return { statusCode: 200, body: JSON.stringify({ ok: false, erro: `essa loja não aceita ${forma.texto.toLowerCase()}` }) };
      }
    }

    // 2. Recalcula preço e frete no servidor
    const recalculo = await recalcularPedido({
      SUPABASE_URL, headers, profissionalId, itens,
      temEntrega, endereco: enderecoEntrega, latitude: latitudeEntrega, longitude: longitudeEntrega
    });
    if (!recalculo.ok) {
      return { statusCode: 200, body: JSON.stringify({ ok: false, erro: recalculo.erro }) };
    }

    // 3. Conversa entre o cliente e a loja (cria se não existir)
    const convResp = await fetch(`${SUPABASE_URL}/rest/v1/conversas?profissional_id=eq.${profissionalId}&visitante_user_id=eq.${usuario.id}&select=id&limit=1`, { headers });
    const convData = convResp.ok ? await convResp.json() : [];
    let conversaId = convData[0] ? convData[0].id : null;
    if (!conversaId) {
      const novaResp = await fetch(`${SUPABASE_URL}/rest/v1/conversas`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'return=representation' },
        body: JSON.stringify({ profissional_id: profissionalId, visitante_user_id: usuario.id })
      });
      const novaData = await novaResp.json();
      conversaId = novaData[0] ? novaData[0].id : null;
    }
    if (!conversaId) {
      return { statusCode: 500, body: JSON.stringify({ error: 'não deu pra abrir a conversa com a loja' }) };
    }

    // 4. Cria o pedido
    const codigoConfirmacao = String(Math.floor(1000 + Math.random() * 9000));
    const pedidoResp = await fetch(`${SUPABASE_URL}/rest/v1/pedidos`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'return=representation' },
      body: JSON.stringify({
        conversa_id: conversaId,
        profissional_id: profissionalId,
        cliente_user_id: usuario.id,
        itens: recalculo.itens,
        subtotal: recalculo.subtotal,
        taxa_entrega: recalculo.taxaEntrega,
        total: recalculo.total,
        status: forma.naEntrega ? 'aguardando_confirmacao' : 'aguardando_pagamento',
        forma_pagamento: forma.naEntrega ? forma.texto : null,
        codigo_confirmacao: codigoConfirmacao,
        endereco_entrega: enderecoEntrega || null,
        latitude_entrega: recalculo.latitudeEntrega,
        longitude_entrega: recalculo.longitudeEntrega
      })
    });
    const pedidoData = await pedidoResp.json();
    const pedido = Array.isArray(pedidoData) ? pedidoData[0] : null;
    if (!pedido) {
      console.error('erro ao criar pedido', JSON.stringify(pedidoData));
      return { statusCode: 500, body: JSON.stringify({ error: 'erro ao criar o pedido' }) };
    }

    const totalTexto = recalculo.total.toFixed(2).replace('.', ',');

    // Endereço de entrega registrado na conversa (a loja vê no Papo)
    if (temEntrega) {
      await fetch(`${SUPABASE_URL}/rest/v1/mensagens_chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          conversa_id: conversaId,
          remetente_user_id: usuario.id,
          tipo: 'texto',
          texto: `📍 Endereço pra entrega: ${String(enderecoEntrega).slice(0, 500)}`,
          lida: false,
          enviado_por_bot: true // aviso automático: o robô da loja não deve responder "não entendi"

        })
      });
    }

    // 5a. Pix agora: gera o link do Mercado Pago (a mesma function usada
    // pelo carrinho e pelo robô) — ele chega como mensagem no Papo
    if (!forma.naEntrega) {
      const linkResp = await fetch(`${SITE_URL}/.netlify/functions/gerar-link-pagamento`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversaId, profissionalId })
      });
      if (!linkResp.ok) console.error('gerar-link-pagamento falhou', linkResp.status);
      return { statusCode: 200, body: JSON.stringify({ ok: true, pedidoId: pedido.id, conversaId, total: recalculo.total, linkNoPapo: true, codigoConfirmacao }) };
    }

    // 5b. Pagar na entrega/retirada: avisa no Papo, com o código
    await fetch(`${SUPABASE_URL}/rest/v1/mensagens_chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        conversa_id: conversaId,
        remetente_user_id: usuario.id,
        tipo: 'texto',
        texto: `🛒 Pedido feito pela Vitrine — ${recalculo.itens.map(i => `${i.quantidade}x ${i.nome}`).join(', ')}\n💰 Total: R$ ${totalTexto} (pagamento: ${forma.texto}${temEntrega ? ', na entrega' : ', na retirada'})\n🔑 O código de confirmação fica só com quem comprou (em Minhas compras). Ele é informado na hora da entrega.`,
        // O código NÃO vai na conversa (a loja também lê o Papo, e o
        // código serve justamente pra provar que o cliente recebeu)
        lida: false,
        enviado_por_bot: true
      })
    });
    await fetch(`${SUPABASE_URL}/rest/v1/conversas?id=eq.${conversaId}`, {
      method: 'PATCH', headers, body: JSON.stringify({ ultima_mensagem_em: new Date().toISOString() })
    });

    return { statusCode: 200, body: JSON.stringify({ ok: true, pedidoId: pedido.id, conversaId, total: recalculo.total, codigoConfirmacao }) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro ao fechar o pedido' }) };
  }
};
