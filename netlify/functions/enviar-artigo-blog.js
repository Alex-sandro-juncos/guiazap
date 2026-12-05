// Recebe o artigo do blog e grava no banco pelo servidor.
//
// Antes o site gravava direto no Supabase e pedia o id de volta
// (insert + select). Só que a leitura pública do blog_posts só mostra
// artigo JÁ APROVADO — então o banco recusava devolver o artigo recém
// gravado e a pessoa via "Erro ao enviar", sem saber por quê.
//
// Aqui o servidor confere tudo (tamanhos, mínimo de 200 caracteres), grava
// sempre como NÃO aprovado e devolve o id pra revisão automática.
//
// ⚠️ Endpoint público (quem não tem conta também escreve), por isso tem
// limite por IP com FAIL-CLOSED na tabela rate_limit_publico.

const LIMITE_POR_HORA = 6;
const JANELA_MINUTOS = 60;

function cabecalhos() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

async function podeEnviar(ip) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const headers = cabecalhos();
  const chave = 'enviar-artigo-blog:' + ip;
  const buscaResp = await fetch(`${SUPABASE_URL}/rest/v1/rate_limit_publico?chave=eq.${encodeURIComponent(chave)}`, { headers });
  if (!buscaResp.ok) throw new Error('não consegui checar o limite de uso');
  const registros = await buscaResp.json();
  const agora = new Date();
  if (registros[0]) {
    const minutos = (agora - new Date(registros[0].janela_inicio)) / 60000;
    if (minutos >= JANELA_MINUTOS) {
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

function gerarSlug(texto) {
  return String(texto || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'artigo';
}

const resposta = (status, obj) => ({ statusCode: status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return resposta(405, { error: 'method not allowed' });
  try {
    const SUPABASE_URL = process.env.SUPABASE_URL;
    if (!SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return resposta(500, { error: 'Servidor sem configuração do banco.' });

    let dados;
    try { dados = JSON.parse(event.body || '{}'); } catch (_) { return resposta(400, { error: 'Dados inválidos.' }); }

    const limpar = (v, max) => String(v || '').replace(/\u0000/g, '').trim().slice(0, max);
    const autor = limpar(dados.autor, 80);
    const email = limpar(dados.email, 120);
    const titulo = limpar(dados.titulo, 150);
    const tema = limpar(dados.tema, 60);
    const conteudo = limpar(dados.conteudo, 20000);

    if (!autor || !titulo || !conteudo) return resposta(400, { error: 'Preencha nome, título e conteúdo.' });
    if (conteudo.length < 200) return resposta(400, { error: `O texto precisa ter pelo menos 200 caracteres (tem ${conteudo.length}).` });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return resposta(400, { error: 'O e-mail parece errado. Confere ou deixa em branco.' });

    const ip = event.headers['x-nf-client-connection-ip'] || (event.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'desconhecido';
    let liberado = false;
    try { liberado = await podeEnviar(ip); } catch (e) { console.error(e); return resposta(503, { error: 'Não consegui enviar agora. Tenta de novo em alguns minutos.' }); }
    if (!liberado) return resposta(429, { error: 'Muitos artigos enviados seguidos. Espera um pouco e tenta de novo.' });

    const slug = `${gerarSlug(titulo)}-${Date.now().toString().slice(-5)}`;
    const insResp = await fetch(`${SUPABASE_URL}/rest/v1/blog_posts`, {
      method: 'POST',
      headers: { ...cabecalhos(), Prefer: 'return=representation' },
      body: JSON.stringify({ titulo, conteudo, autor_nome: autor, autor_email: email || null, tema: tema || null, slug, aprovado: false })
    });
    const insDados = await insResp.json().catch(() => null);
    if (!insResp.ok || !Array.isArray(insDados) || !insDados[0]) {
      console.error('erro ao gravar artigo:', insResp.status, JSON.stringify(insDados));
      return resposta(500, { error: 'O banco não aceitou o artigo agora. Tenta de novo daqui a pouco.' });
    }
    return resposta(200, { ok: true, id: insDados[0].id });
  } catch (err) {
    console.error(err);
    return resposta(500, { error: 'Erro ao enviar o artigo.' });
  }
};
