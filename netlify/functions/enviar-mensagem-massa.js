// Manda uma mensagem (tipo aviso de promoção) pra TODOS os contatos que já
// conversaram com uma empresa no Papo. Tem um limite de uso (1x por dia por
// empresa) pra evitar virar spam — a empresa é dona da lista, mas ainda
// assim precisa ter bom senso de uso.

const LIMITE_HORAS_ENTRE_ENVIOS = 24;

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ error: 'method not allowed' }) };
    }

    const { profissionalId, mensagem, produtoIds } = JSON.parse(event.body || '{}');
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const idsProdutos = [...new Set((Array.isArray(produtoIds) ? produtoIds : []).map(String))].filter(id => UUID.test(id)).slice(0, 6);
    if (!profissionalId || !mensagem || !mensagem.trim()) {
      return { statusCode: 400, body: JSON.stringify({ error: 'profissionalId e mensagem são obrigatórios' }) };
    }
    if (mensagem.length > 700) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Mensagem muito longa (máximo 700 caracteres).' }) };
    }

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    };

    // Confere login e que quem está pedindo é DONO dessa empresa
    const tokenUsuario = (event.headers.authorization || event.headers.Authorization || '').replace('Bearer ', '');
    if (!tokenUsuario) {
      return { statusCode: 401, body: JSON.stringify({ error: 'não autenticado' }) };
    }
    const usuarioResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${tokenUsuario}` }
    });
    if (!usuarioResp.ok) {
      return { statusCode: 401, body: JSON.stringify({ error: 'sessão inválida ou expirada' }) };
    }
    const usuario = await usuarioResp.json();

    const empresaResp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${profissionalId}&select=id,name,user_id,ultimo_envio_massa`, { headers });
    const empresas = await empresaResp.json();
    const empresa = empresas[0];
    if (!empresa || empresa.user_id !== usuario.id) {
      return { statusCode: 403, body: JSON.stringify({ error: 'Essa empresa não é sua.' }) };
    }

    if (empresa.ultimo_envio_massa) {
      const horasDesdeUltimo = (Date.now() - new Date(empresa.ultimo_envio_massa).getTime()) / (1000 * 60 * 60);
      if (horasDesdeUltimo < LIMITE_HORAS_ENTRE_ENVIOS) {
        const faltam = Math.ceil(LIMITE_HORAS_ENTRE_ENVIOS - horasDesdeUltimo);
        return { statusCode: 429, body: JSON.stringify({ error: `Você já mandou uma mensagem em massa recentemente. Espera mais ${faltam}h pra mandar outra.` }) };
      }
    }

    // Busca todas as conversas dessa empresa que AINDA aceitam receber
    // esse tipo de mensagem — quem já clicou pra sair fica de fora
    const conversasResp = await fetch(`${SUPABASE_URL}/rest/v1/conversas?profissional_id=eq.${profissionalId}&aceita_mensagens_massa=eq.true&select=id`, { headers });
    const conversas = await conversasResp.json();

    if (!conversas || conversas.length === 0) {
      // Explica por que ninguém recebeu (e não gasta o limite de 24h)
      const todasResp = await fetch(`${SUPABASE_URL}/rest/v1/conversas?profissional_id=eq.${profissionalId}&select=aceita_mensagens_massa`, { headers });
      const todas = todasResp.ok ? await todasResp.json() : [];
      const sairam = todas.filter(c => c.aceita_mensagens_massa === false).length;
      return { statusCode: 200, body: JSON.stringify({ ok: true, total: 0, conversas: todas.length, sairam }) };
    }

    const agora = new Date().toISOString();

    // Produtos marcados na oferta: vão como FOTO que abre o produto na
    // Vitrine (antes só ia texto, e o único link da mensagem era o de
    // "parar de receber avisos").
    let produtos = [];
    if (idsProdutos.length) {
      const pr = await fetch(`${SUPABASE_URL}/rest/v1/produtos?id=in.(${idsProdutos.join(',')})&profissional_id=eq.${profissionalId}&select=id,nome,preco,preco_oferta,oferta_ate,foto`, { headers });
      produtos = pr.ok ? await pr.json() : [];
      produtos.sort((a, b) => idsProdutos.indexOf(a.id) - idsProdutos.indexOf(b.id));
    }
    const fmt = v => 'R$ ' + Number(String(v).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.') || 0).toFixed(2).replace('.', ',');
    const legenda = p => {
      const emOferta = p.preco_oferta && p.oferta_ate && new Date(p.oferta_ate) > new Date();
      if (emOferta) return `🔥 ${p.nome} — de ${fmt(p.preco)} por ${fmt(p.preco_oferta)}`;
      return `🛍️ ${p.nome}${p.preco ? ' — ' + fmt(p.preco) : ''}`;
    };

    // Ordem na conversa: texto → fotos dos produtos → link de sair (por último, separado)
    const base = Date.now();
    const mensagens = [];
    conversas.forEach(c => {
      let k = 0;
      const em = () => new Date(base + (k++) * 5).toISOString();
      mensagens.push({ conversa_id: c.id, remetente_user_id: empresa.user_id, tipo: 'texto', texto: `📢 *${empresa.name}*\n\n${mensagem.trim()}`, lida: false, enviado_por_bot: false, created_at: em() });
      produtos.forEach(p => {
        const link = `https://guiazap.shop/vitrine.html?produto=${p.id}`;
        if (p.foto) {
          // arquivo_nome "produto:<id>" faz o Papo mostrar como cartão do produto (foto + botão)
          mensagens.push({ conversa_id: c.id, remetente_user_id: empresa.user_id, tipo: 'imagem', arquivo_url: p.foto, arquivo_nome: 'produto:' + p.id, texto: legenda(p), lida: false, enviado_por_bot: false, created_at: em() });
        } else {
          mensagens.push({ conversa_id: c.id, remetente_user_id: empresa.user_id, tipo: 'link', arquivo_url: link, arquivo_nome: legenda(p), lida: false, enviado_por_bot: false, created_at: em() });
        }
      });
      mensagens.push({ conversa_id: c.id, remetente_user_id: empresa.user_id, tipo: 'texto', texto: `_Não quer mais receber avisos como esse? Toque aqui: https://guiazap.shop/cancelar-avisos.html?conversa=${c.id}_`, lida: false, enviado_por_bot: false, created_at: em() });
    });

    // Insere em lotes de 100 pra não estourar limite de tamanho da requisição
    for (let i = 0; i < mensagens.length; i += 100) {
      const lote = mensagens.slice(i, i + 100);
      let r = await fetch(`${SUPABASE_URL}/rest/v1/mensagens_chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify(lote)
      });
      if (!r.ok) {
        // Sem a coluna created_at liberada pra escrever: manda sem ela
        console.error('massa (lote)', await r.text());
        r = await fetch(`${SUPABASE_URL}/rest/v1/mensagens_chat`, { method: 'POST', headers, body: JSON.stringify(lote.map(({ created_at, ...m }) => m)) });
        if (!r.ok) console.error('massa (lote sem data)', await r.text());
      }
    }

    // Atualiza "ultima_mensagem_em" de todas as conversas de uma vez
    await fetch(`${SUPABASE_URL}/rest/v1/conversas?profissional_id=eq.${profissionalId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ ultima_mensagem_em: agora })
    });

    await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${profissionalId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ ultimo_envio_massa: agora })
    });

    return { statusCode: 200, body: JSON.stringify({ ok: true, total: conversas.length }) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro ao enviar mensagem em massa' }) };
  }
};