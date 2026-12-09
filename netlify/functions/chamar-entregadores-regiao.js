// Chama os "Entregadores do GuiaZap" (Pacote Corridas e Fretes) pra uma
// entrega de um pedido da loja. Antes a tela de Pedidos criava a corrida
// direto no banco e a permissão da tabela corridas_motoboy bloqueava
// ("Não consegui criar a corrida pros entregadores do GuiaZap (permissão do
// banco)"). Aqui o servidor cria, depois de conferir:
//   - quem pede está logado e é DONO da loja do pedido;
//   - cada entregador é mesmo um entregador ativo do GuiaZap;
//   - o pedido ainda está numa etapa em que faz sentido chamar entrega.
// Também manda o push pros entregadores chamados.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ error: 'method not allowed' }) };
    }

    const { pedidoId, entregadorIds, veiculo } = JSON.parse(event.body || '{}');
    if (!UUID.test(String(pedidoId || ''))) {
      return { statusCode: 400, body: JSON.stringify({ error: 'pedido inválido' }) };
    }
    const ids = [...new Set((Array.isArray(entregadorIds) ? entregadorIds : []).map(String))].filter(id => UUID.test(id)).slice(0, 50);
    if (!ids.length) {
      return { statusCode: 400, body: JSON.stringify({ error: 'nenhum entregador escolhido' }) };
    }

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    };

    // Login
    const token = (event.headers.authorization || event.headers.Authorization || '').replace('Bearer ', '');
    if (!token) return { statusCode: 401, body: JSON.stringify({ error: 'não autenticado' }) };
    const uResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
    if (!uResp.ok) return { statusCode: 401, body: JSON.stringify({ error: 'sessão inválida ou expirada' }) };
    const usuario = await uResp.json();

    // Pedido + loja (e se é do usuário)
    const pResp = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${pedidoId}&select=id,status,profissional_id,endereco_entrega,taxa_entrega,profissionais(name,user_id)`, { headers });
    const pedido = pResp.ok ? (await pResp.json())[0] : null;
    if (!pedido) return { statusCode: 404, body: JSON.stringify({ error: 'pedido não encontrado' }) };
    if (!pedido.profissionais || pedido.profissionais.user_id !== usuario.id) {
      return { statusCode: 403, body: JSON.stringify({ error: 'esse pedido não é da sua loja' }) };
    }
    if (['concluido', 'recusado', 'cancelado'].includes(pedido.status)) {
      return { statusCode: 400, body: JSON.stringify({ error: 'esse pedido já foi finalizado' }) };
    }

    // Só entregadores ativos do GuiaZap
    const eResp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=in.(${ids.join(',')})&plano=eq.entregador&status_pagamento=eq.ativo&select=id,user_id`, { headers });
    const entregadores = eResp.ok ? await eResp.json() : [];
    if (!entregadores.length) {
      return { statusCode: 400, body: JSON.stringify({ error: 'nenhum desses é entregador ativo do GuiaZap' }) };
    }

    // Não duplica: quem já tem corrida pendente desse pedido fica de fora
    const jaResp = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy?pedido_id=eq.${pedidoId}&status=eq.pendente&select=entregador_profissional_id`, { headers });
    const jaChamados = new Set((jaResp.ok ? await jaResp.json() : []).map(c => String(c.entregador_profissional_id)));
    const novos = entregadores.filter(e => !jaChamados.has(String(e.id)));

    const marcaVeiculo = veiculo === 'carro' ? ' · precisa de CARRO 🚗' : veiculo === 'moto' ? ' · moto' : '';
    // valor_manual é numérico no banco — antes ia como texto "6,50" e a corrida não era criada
    const valor = pedido.taxa_entrega ? Math.round(Number(pedido.taxa_entrega) * 100) / 100 : null;
    const linhas = novos.map(e => ({
      pedido_id: pedido.id,
      entregador_profissional_id: e.id,
      status: 'pendente',
      endereco_manual: pedido.endereco_entrega || null,
      valor_manual: valor,
      empresa_nome_manual: (pedido.profissionais.name || 'Loja') + marcaVeiculo
    }));

    // Cria uma corrida por entregador, uma de cada vez: se uma falhar, as
    // outras ainda saem. Se a linha completa não entrar (coluna que o banco
    // não tem), tenta de novo só com o essencial. O erro real do banco volta
    // pra tela, pra dar pra saber o que travou.
    let criadas = 0;
    let erroBanco = '';
    for (const linha of linhas) {
      let ins = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy`, { method: 'POST', headers, body: JSON.stringify(linha) });
      if (!ins.ok) {
        const t1 = await ins.text();
        console.error('corrida (completa) falhou', t1);
        const minima = { pedido_id: linha.pedido_id, entregador_profissional_id: linha.entregador_profissional_id, status: 'pendente' };
        ins = await fetch(`${SUPABASE_URL}/rest/v1/corridas_motoboy`, { method: 'POST', headers, body: JSON.stringify(minima) });
        if (!ins.ok) {
          const t2 = await ins.text();
          console.error('corrida (mínima) falhou', t2);
          let det = t2 || t1;
          try { const j = JSON.parse(det); det = [j.message, j.details, j.hint].filter(Boolean).join(' — '); } catch (e) {}
          erroBanco = String(det).slice(0, 300);
          continue;
        }
      }
      criadas++;
    }
    if (linhas.length && !criadas) {
      return { statusCode: 500, body: JSON.stringify({ error: 'não deu pra criar a corrida (' + (erroBanco || 'erro do banco') + ')' }) };
    }

    // Push pros chamados (o enviar-push já existe; chama direto com a chave de serviço)
    const userIds = novos.map(e => e.user_id).filter(Boolean);
    // (se só parte das corridas entrou, ainda avisa todos — quem não tiver corrida não vê nada)
    if (userIds.length) {
      try {
        const base = process.env.URL || 'https://guiazap.shop';
        await fetch(`${base}/.netlify/functions/enviar-push`, {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, process.env.INTERNAL_FUNCTIONS_SECRET ? { 'x-internal-secret': process.env.INTERNAL_FUNCTIONS_SECRET } : {}),
          body: JSON.stringify({
            titulo: veiculo === 'carro' ? '🚗 Nova entrega (precisa de carro)!' : '🛵 Nova entrega disponível!',
            mensagem: `Corrida de R$ ${Number(pedido.taxa_entrega || 0).toFixed(2).replace('.', ',')} esperando`,
            url: '/corridas.html',
            userIds
          })
        });
      } catch (e) { console.error('push dos entregadores', e); }
    }

    return { statusCode: 200, body: JSON.stringify({ ok: true, chamados: novos.length + (entregadores.length - novos.length) }) };
  } catch (e) {
    console.error(e);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro interno' }) };
  }
};