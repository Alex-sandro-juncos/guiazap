// Busca por imagem: a pessoa tira uma foto (ou escolhe da galeria/arquivos)
// de alguma coisa que não sabe o nome, e a IA diz o que é e quais palavras
// usar pra procurar no GuiaZap (empresa/profissional ou produto da Vitrine).
// A IA só devolve palavras de busca — não grava nada e não guarda a foto.
//
// ⚠️ Endpoint público (quem não tem conta também pode buscar), por isso tem
// limite por IP com FAIL-CLOSED na tabela rate_limit_publico (a mesma das
// dicas do currículo): se o Supabase falhar, bloqueia em vez de liberar.

const LIMITE_POR_HORA = 15;
const JANELA_MINUTOS = 60;
const TAMANHO_MAX_BASE64 = 2_000_000; // ~1,5 MB de imagem (o site já reduz antes de mandar)
const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

async function podeChamar(ip) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json'
  };
  const chave = 'buscar-por-imagem:' + ip;

  const buscaResp = await fetch(`${SUPABASE_URL}/rest/v1/rate_limit_publico?chave=eq.${encodeURIComponent(chave)}`, { headers });
  if (!buscaResp.ok) throw new Error('não consegui checar o limite de uso');
  const registros = await buscaResp.json();
  const agora = new Date();

  if (registros[0]) {
    const minutosPassados = (agora - new Date(registros[0].janela_inicio)) / 60000;
    if (minutosPassados >= JANELA_MINUTOS) {
      await fetch(`${SUPABASE_URL}/rest/v1/rate_limit_publico?chave=eq.${encodeURIComponent(chave)}`, {
        method: 'PATCH', headers, body: JSON.stringify({ contagem: 1, janela_inicio: agora.toISOString() })
      });
      return true;
    }
    if (registros[0].contagem >= LIMITE_POR_HORA) return false;
    await fetch(`${SUPABASE_URL}/rest/v1/rate_limit_publico?chave=eq.${encodeURIComponent(chave)}`, {
      method: 'PATCH', headers, body: JSON.stringify({ contagem: registros[0].contagem + 1 })
    });
    return true;
  }

  await fetch(`${SUPABASE_URL}/rest/v1/rate_limit_publico`, {
    method: 'POST', headers, body: JSON.stringify({ chave, contagem: 1, janela_inicio: agora.toISOString() })
  });
  return true;
}

function limparLista(lista, max) {
  if (!Array.isArray(lista)) return [];
  return lista
    .filter(x => typeof x === 'string')
    .map(x => x.replace(/[^\p{L}\p{N} &\-\/]/gu, '').trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, max);
}

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ error: 'method not allowed' }) };
    }

    const { imagemBase64, mediaType, contexto, categorias } = JSON.parse(event.body || '{}');
    if (!imagemBase64 || typeof imagemBase64 !== 'string') {
      return { statusCode: 400, body: JSON.stringify({ error: 'manda uma imagem' }) };
    }
    if (imagemBase64.length > TAMANHO_MAX_BASE64) {
      return { statusCode: 413, body: JSON.stringify({ error: 'imagem grande demais, tenta outra foto' }) };
    }
    const tipo = TIPOS_ACEITOS.includes(mediaType) ? mediaType : 'image/jpeg';
    const ehProduto = contexto === 'produtos';

    const ip = event.headers['x-nf-client-connection-ip'] || (event.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'desconhecido';
    let liberado;
    try {
      liberado = await podeChamar(ip);
    } catch (eLimite) {
      console.error('checagem de limite falhou, bloqueando por segurança:', eLimite);
      return { statusCode: 429, body: JSON.stringify({ error: 'muitas tentativas, tenta de novo em instantes' }) };
    }
    if (!liberado) {
      return { statusCode: 429, body: JSON.stringify({ error: 'Muitas buscas por foto seguidas. Espera um pouco e tenta de novo.' }) };
    }

    const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
    if (!ANTHROPIC_API_KEY) {
      return { statusCode: 500, body: JSON.stringify({ error: 'ANTHROPIC_API_KEY não configurada no Netlify' }) };
    }

    const listaCategorias = limparLista(categorias, 120);
    const dicaCategorias = listaCategorias.length
      ? `\nCategorias que existem no site (prefira usar uma delas quando servir): ${listaCategorias.join(', ')}.`
      : '';

    const promptSistema = `Você ajuda pessoas a buscar no GuiaZap, um guia de empresas, profissionais e produtos de cidades pequenas do Brasil. A pessoa mandou uma foto de algo que ela não sabe o nome ou não sabe como procurar.

${ehProduto
  ? 'Ela está na VITRINE (loja de produtos). Diga qual PRODUTO é esse, do jeito que um vendedor brasileiro cadastraria (nome curto e comum, sem marca se não tiver certeza).'
  : 'Ela está procurando uma EMPRESA ou PROFISSIONAL. Diga que tipo de empresa/profissional vende, conserta, faz ou resolve isso (ex: foto de pneu furado → "borracharia"; de torneira vazando → "encanador"; de bolo → "confeitaria"; de um dente → "dentista").'}${dicaCategorias}

Responda APENAS com JSON válido (sem markdown), exatamente assim:
{
  "oQueE": "o que aparece na foto, em até 6 palavras",
  "termo": "a melhor palavra ou expressão curta pra digitar na busca (1 a 3 palavras, em português, minúsculas)",
  "alternativas": ["até 4 outras palavras de busca, da mais provável pra menos"],
  "produto": "nome curto do produto que aparece, se for um produto (senão null)",
  "codigoBarras": "os números do código de barras se estiverem legíveis na foto (senão null)"
}

Regras: nunca invente marca que não está visível. Se a foto não mostrar nada reconhecível, use "termo": null. Não identifique pessoas pelo rosto nem diga quem elas são.`;

    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: process.env.HAIKU_MODEL || 'claude-haiku-4-5-20251001',
        max_tokens: 400,
        system: promptSistema,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: tipo, data: imagemBase64 } },
            { type: 'text', text: 'O que é isso e como procuro no GuiaZap? Responda só o JSON.' }
          ]
        }]
      })
    });

    const data = await resp.json();
    if (!resp.ok) {
      console.error('erro da API da Anthropic:', JSON.stringify(data));
      return { statusCode: 500, body: JSON.stringify({ error: 'não consegui analisar a foto agora' }) };
    }

    const texto = data.content && data.content[0] ? data.content[0].text : '';
    let r;
    try {
      const m = texto.replace(/```json|```/g, '').match(/\{[\s\S]*\}/);
      r = JSON.parse(m ? m[0] : texto);
    } catch (e) {
      console.error('resposta da IA fora do formato:', texto);
      return { statusCode: 500, body: JSON.stringify({ error: 'não entendi a foto, tenta outra mais nítida' }) };
    }

    const limpo = s => (typeof s === 'string' ? s.replace(/[<>]/g, '').trim().slice(0, 60) : null);
    const codigo = typeof r.codigoBarras === 'string' ? r.codigoBarras.replace(/\D/g, '') : '';

    return {
      statusCode: 200,
      body: JSON.stringify({
        oQueE: limpo(r.oQueE),
        termo: limpo(r.termo),
        alternativas: limparLista(r.alternativas, 4),
        produto: limpo(r.produto),
        codigoBarras: codigo.length >= 8 && codigo.length <= 14 ? codigo : null
      })
    };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro ao buscar pela foto' }) };
  }
};
