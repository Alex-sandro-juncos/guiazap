// Estima a latitude/longitude de um endereço. Primeiro confere se alguém já
// confirmou EXATAMENTE esse endereço no mapa antes (rede compartilhada de
// localizações verificadas — muito mais preciso, especialmente em bairros
// rurais onde o mapa público costuma ser impreciso). Se não achar, cai pro
// Nominatim (motor de geocodificação gratuito do OpenStreetMap) — e, no
// último caso, pelo menos o centro da cidade (antes, se nem rua nem bairro
// fossem achados, a empresa ficava SEM localização e o frete não calculava).
//
// A lógica fica no geocodificar-helper.js (a mesma usada pelo frete).

const { geocodificarEndereco } = require('./geocodificar-helper');

exports.handler = async function (event) {
  try {
    const { cidade, bairro, estado, rua, numero } = event.queryStringParameters || {};
    if (!cidade || !estado) {
      return { statusCode: 400, body: JSON.stringify({ error: 'cidade e estado são obrigatórios' }) };
    }

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    };

    const resultado = await geocodificarEndereco({ SUPABASE_URL, headers, rua, numero, bairro, cidade, estado });
    return { statusCode: 200, body: JSON.stringify(resultado) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro ao geocodificar endereço' }) };
  }
};