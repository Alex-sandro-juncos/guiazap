// Calcula o frete por distância de rota real (OSRM), retornando o valor
// diretamente — usado no carrinho da Vitrine (que não passa pelo fluxo de
// conversa do robô) pra MOSTRAR o frete antes de fechar o pedido.
//
// A conta em si fica no frete-helper.js (a mesma usada na hora de gerar o
// link de pagamento, que é quem vale de verdade) — inclui o limite de
// distância, pra endereço mal localizado não virar frete absurdo.

const { calcularFrete } = require('./frete-helper');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ error: 'method not allowed' }) };
    }

    const { profissionalId, endereco, latitude, longitude } = JSON.parse(event.body || '{}');
    if (!profissionalId || !endereco) {
      return { statusCode: 400, body: JSON.stringify({ error: 'profissionalId e endereco são obrigatórios' }) };
    }
    if (!UUID_REGEX.test(String(profissionalId))) {
      return { statusCode: 400, body: JSON.stringify({ error: 'profissionalId inválido' }) };
    }

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    };

    const resultado = await calcularFrete({ SUPABASE_URL, headers, profissionalId, endereco, latitude, longitude });
    return { statusCode: 200, body: JSON.stringify(resultado) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro ao calcular frete' }) };
  }
};