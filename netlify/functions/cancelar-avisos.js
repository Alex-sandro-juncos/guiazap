// "Parar de receber avisos" (link que vai no fim de cada aviso em massa).
// Só desliga o aceita_mensagens_massa da conversa do link — nada mais.
// O id da conversa (UUID impossível de adivinhar) funciona como a chave do
// link, igual a um "descadastrar" de e-mail. Antes a página chamava uma
// função do banco (cancelar_avisos_conversa) que não existia, e dava
// "Erro ao processar".
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') return { statusCode: 405, body: JSON.stringify({ error: 'method not allowed' }) };
    const { conversa } = JSON.parse(event.body || '{}');
    if (!UUID.test(String(conversa || ''))) return { statusCode: 400, body: JSON.stringify({ error: 'link inválido' }) };

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/conversas?id=eq.${conversa}`, {
      method: 'PATCH',
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ aceita_mensagens_massa: false })
    });
    if (!r.ok) {
      console.error('cancelar avisos', await r.text());
      return { statusCode: 500, body: JSON.stringify({ error: 'não consegui salvar' }) };
    }
    const linhas = await r.json();
    if (!linhas.length) return { statusCode: 404, body: JSON.stringify({ error: 'conversa não encontrada — o link pode estar incompleto' }) };
    return { statusCode: 200, body: JSON.stringify({ ok: true }) };
  } catch (e) {
    console.error('cancelar-avisos', e);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro interno' }) };
  }
};