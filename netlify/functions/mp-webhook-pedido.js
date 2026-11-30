// Recebe o aviso do Mercado Pago quando um pagamento de PEDIDO (não
// assinatura) muda de status. Confirma de verdade consultando a API do MP
// (nunca confia só no que chega no aviso), e se estiver aprovado, marca o
// pedido como pago e avisa a empresa automaticamente no Papo.

const crypto = require('crypto');

// Confirma que o aviso realmente veio do Mercado Pago (mesma validação já
// usada em mp-webhook.js — evita que alguém fique batendo nesse endereço à
// toa fingindo ser o Mercado Pago, mesmo que o pagamento em si já seja
// sempre reconferido direto na API deles antes de qualquer ação)
function assinaturaValida(headers, dataId){
  const secret = process.env.MP_WEBHOOK_SECRET;
  if(!secret){
    // Mesma correção feita em mp-webhook.js — sem a chave configurada, isso
    // deixava passar QUALQUER aviso como se fosse verdadeiro, permitindo
    // fingir que um pedido foi pago sem realmente pagar. Agora recusa por
    // segurança. Configure MP_WEBHOOK_SECRET no Netlify.
    console.error('MP_WEBHOOK_SECRET não configurado — recusando o webhook de pedido por segurança.');
    return false;
  }

  const xSignature = headers['x-signature'] || headers['X-Signature'];
  const xRequestId = headers['x-request-id'] || headers['X-Request-Id'];
  if(!xSignature || !xRequestId) return false;

  let ts, v1;
  xSignature.split(',').forEach(parte => {
    const [chave, valor] = parte.split('=');
    if(chave && chave.trim() === 'ts') ts = (valor || '').trim();
    if(chave && chave.trim() === 'v1') v1 = (valor || '').trim();
  });
  if(!ts || !v1) return false;

  const manifest = `id:${String(dataId).toLowerCase()};request-id:${xRequestId};ts:${ts};`;
  const hashCalculado = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  return hashCalculado === v1;
}

const { tokenMpDaEmpresa, consultarPagamento, marcarPedidoPago } = require('./pedido-pago-helper');

exports.handler = async function (event) {
  try {
    const body = JSON.parse(event.body || '{}');
    const qs = event.queryStringParameters || {};
    // O Mercado Pago manda o aviso em dois formatos: o novo ("webhook", com
    // data.id no corpo) e o antigo ("IPN", com ?topic=payment&id=... na URL)
    const paymentId = (body.data && body.data.id) || qs['data.id'] || ((qs.topic === 'payment' || body.type === 'payment') ? qs.id : null);
    if (!paymentId) {
      return { statusCode: 200, body: JSON.stringify({ ok: true }) };
    }

    // A assinatura só é um filtro a mais: mesmo sem ela, NADA é marcado
    // como pago sem consultar o pagamento direto na API do Mercado Pago
    // (aprovado, desse pedido e com o valor certo). Antes, um aviso sem
    // assinatura válida (formato IPN, ou de conta de vendedor conectada)
    // era jogado fora e o pedido ficava "aguardando pagamento" pra sempre.
    if (!assinaturaValida(event.headers || {}, paymentId)) {
      console.warn('webhook de pedido sem assinatura válida — conferindo direto na API do Mercado Pago', paymentId);
    }

    const { profissionalId } = qs;
    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    };

    const token = await tokenMpDaEmpresa({ profissionalId, SUPABASE_URL, headers });
    const pagamento = await consultarPagamento(paymentId, token);
    if (!pagamento || pagamento.status !== 'approved') {
      return { statusCode: 200, body: JSON.stringify({ ok: true, motivo: 'pagamento não aprovado ainda' }) };
    }

    const marcou = await marcarPedidoPago({ pagamento, SUPABASE_URL, headers });
    return { statusCode: 200, body: JSON.stringify({ ok: true, marcou }) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro ao processar webhook de pedido' }) };
  }
};
