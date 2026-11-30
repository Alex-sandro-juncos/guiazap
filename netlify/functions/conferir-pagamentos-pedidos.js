// Roda sozinha a cada 5 minutos (agendada no netlify.toml). Pega os
// pedidos "aguardando pagamento" das últimas 48h e confere direto no
// Mercado Pago se já foram pagos — pra quando o aviso automático do
// Mercado Pago (webhook) não chega, chega atrasado ou é recusado.
// Achou pagamento aprovado, desse pedido e com o valor certo: marca como
// pago e avisa a loja, igual o webhook faria.

const { tokenMpDaEmpresa, buscarPagamentoAprovadoDoPedido, marcarPedidoPago } = require('./pedido-pago-helper');

exports.handler = async function () {
  try {
    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    };

    const desde = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const resp = await fetch(
      `${SUPABASE_URL}/rest/v1/pedidos?status=eq.aguardando_pagamento&created_at=gt.${desde}&select=id,profissional_id&order=created_at.desc&limit=60`,
      { headers }
    );
    const pedidos = resp.ok ? await resp.json() : [];

    const tokens = {};
    let pagos = 0;
    for (const pedido of pedidos) {
      try {
        if (!(pedido.profissional_id in tokens)) {
          tokens[pedido.profissional_id] = await tokenMpDaEmpresa({ profissionalId: pedido.profissional_id, SUPABASE_URL, headers });
        }
        const pagamento = await buscarPagamentoAprovadoDoPedido(pedido.id, tokens[pedido.profissional_id]);
        if (pagamento && await marcarPedidoPago({ pagamento, SUPABASE_URL, headers })) pagos++;
      } catch (e) {
        console.error('erro conferindo pagamento do pedido', pedido.id, e);
      }
    }

    return { statusCode: 200, body: JSON.stringify({ ok: true, conferidos: pedidos.length, pagos }) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro ao conferir pagamentos' }) };
  }
};
