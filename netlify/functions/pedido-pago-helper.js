// Tudo que acontece quando um pagamento de PEDIDO é confirmado no Mercado
// Pago — usado pelo webhook (mp-webhook-pedido.js) E pela conferência
// automática (conferir-pagamentos-pedidos.js), que pega os pagamentos
// cujo aviso do Mercado Pago não chegou ou foi recusado.
//
// Segurança: o pagamento SEMPRE é consultado direto na API do Mercado Pago
// (com o token da conta que recebeu), e só conta se estiver "approved",
// apontar pra esse pedido (external_reference) e tiver o valor certo.

// Junta um pedido real do GuiaPapo (tabela "pedidos") com o módulo
// Empresa: cadastra/reaproveita o cliente, registra o pedido, lança a
// receita no caixa e baixa o estoque de cada produto vendido. Roda só
// se a empresa tiver as tabelas do módulo Empresa (sql-empresa-zeca.sql)
// — se não tiver, os inserts simplesmente falham/retornam vazio e a
// função sai quieta, sem quebrar nada do fluxo de pedido em si.
// "preco" nos itens do carrinho vem como TEXTO com vírgula decimal (ex:
// "23,00", igual é salvo em produtos.preco) — Number("23,00") vira NaN, tem
// que tratar a vírgula antes, mesmo parsing já usado em precoTextoParaNumeroV
// (js/vitrine.js), reaproveitado aqui porque esse arquivo roda no servidor.
function _precoTextoParaNumero(precoTexto) {
  if (!precoTexto) return 0;
  let limpo = String(precoTexto).replace(/[^0-9,.]/g, '');
  if (limpo.includes(',')) limpo = limpo.replace(/\./g, '').replace(',', '.');
  return parseFloat(limpo) || 0;
}

async function _sincronizarPedidoComEmpresa({ pedido, pedidoId, SUPABASE_URL, headers }) {
  // Idempotência: se o Mercado Pago reenviar o aviso, o índice único em
  // empresa_pedidos.pedido_guiapapo_id impede duplicar — mas confere
  // antes também, pra nem tentar de novo à toa.
  const jaSincResp = await fetch(`${SUPABASE_URL}/rest/v1/empresa_pedidos?pedido_guiapapo_id=eq.${pedidoId}&select=id&limit=1`, { headers });
  const jaSinc = jaSincResp.ok ? await jaSincResp.json() : [];
  if (jaSinc.length) return;

  // 1. Acha ou cria o cliente no CRM da empresa, ligado à conta real de
  // quem comprou (cliente_user_id) — repete pedido, reaproveita o mesmo
  // cadastro em vez de duplicar.
  let clienteId = null;
  if (pedido.cliente_user_id) {
    const clienteExistenteResp = await fetch(
      `${SUPABASE_URL}/rest/v1/empresa_clientes?profissional_id=eq.${pedido.profissional_id}&cliente_user_id=eq.${pedido.cliente_user_id}&select=id&limit=1`,
      { headers }
    );
    const clienteExistente = clienteExistenteResp.ok ? await clienteExistenteResp.json() : [];
    if (clienteExistente[0]) {
      clienteId = clienteExistente[0].id;
    } else {
      const perfilResp = await fetch(`${SUPABASE_URL}/rest/v1/perfis_usuario?user_id=eq.${pedido.cliente_user_id}&select=nome_exibicao`, { headers });
      const perfilData = perfilResp.ok ? await perfilResp.json() : [];
      const nomeCliente = (perfilData[0] && perfilData[0].nome_exibicao) || 'Cliente do GuiaPapo';
      const criarClienteResp = await fetch(`${SUPABASE_URL}/rest/v1/empresa_clientes`, {
        method: 'POST', headers: { ...headers, Prefer: 'return=representation' },
        body: JSON.stringify({ profissional_id: pedido.profissional_id, cliente_user_id: pedido.cliente_user_id, nome: nomeCliente, endereco: pedido.endereco_entrega || null })
      });
      const clienteCriado = criarClienteResp.ok ? await criarClienteResp.json() : [];
      if (clienteCriado[0]) clienteId = clienteCriado[0].id;
    }
  }

  // 2. Registra o pedido no painel, já como "concluído" (o dinheiro já
  // caiu — o status de entrega em si continua controlado em pedidos.html,
  // esse aqui é só o espelho financeiro/histórico no módulo Empresa).
  const criarPedidoEmpResp = await fetch(`${SUPABASE_URL}/rest/v1/empresa_pedidos`, {
    method: 'POST', headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({
      profissional_id: pedido.profissional_id,
      cliente_id: clienteId,
      status: 'concluido',
      valor_total: pedido.total,
      forma_pagamento: 'mercado_pago',
      origem: 'guiapapo',
      pedido_guiapapo_id: pedidoId
    })
  });
  const pedidoEmpCriado = criarPedidoEmpResp.ok ? await criarPedidoEmpResp.json() : [];
  const pedidoEmpId = pedidoEmpCriado[0] ? pedidoEmpCriado[0].id : null;

  // 3. Itens do pedido — agrupa por produto (o carrinho manda uma linha
  // por unidade, então junta pra virar "quantidade: 2" em vez de duas
  // linhas de quantidade 1) e cria os itens + baixa o estoque de quem
  // tem produto_id (item avulso sem produto cadastrado só não baixa).
  const itensPedido = pedido.itens || [];
  const itensAgrupados = {};
  // Quantas unidades vendidas no preço da oferta, por produto (pra contar
  // no limite de unidades da oferta)
  const vendidasEmOferta = {};
  itensPedido.forEach((item) => {
    // A chave leva o preço junto: o mesmo produto pode vir numa linha no
    // preço da oferta e noutra no preço normal
    const chave = (item.id || item.nome) + '|' + item.preco;
    // Cada linha já diz quantas unidades (antes contava 1 por linha e
    // "2x Bolo" virava 1 no estoque e no pedido)
    let qtd = parseInt(item.quantidade, 10);
    if (!Number.isFinite(qtd) || qtd < 1) qtd = 1;
    if (!itensAgrupados[chave]) itensAgrupados[chave] = { produtoId: item.id || null, nome: item.nome, preco: _precoTextoParaNumero(item.preco), quantidade: 0 };
    itensAgrupados[chave].quantidade += qtd;
    if (item.oferta && item.id) vendidasEmOferta[item.id] = (vendidasEmOferta[item.id] || 0) + qtd;
  });

  if (pedidoEmpId) {
    const itensParaInserir = Object.values(itensAgrupados).map((i) => ({
      pedido_id: pedidoEmpId,
      produto_id: i.produtoId,
      nome_item: i.nome,
      quantidade: i.quantidade,
      valor_unitario: i.preco,
      valor_total: i.preco * i.quantidade
    }));
    if (itensParaInserir.length) {
      await fetch(`${SUPABASE_URL}/rest/v1/empresa_pedido_itens`, { method: 'POST', headers, body: JSON.stringify(itensParaInserir) });
    }
  }

  // 4. Baixa o estoque de cada produto vendido (só quem tem produto_id —
  // item avulso digitado na hora não tem estoque pra controlar).
  for (const item of Object.values(itensAgrupados)) {
    if (!item.produtoId) continue;
    const produtoResp = await fetch(`${SUPABASE_URL}/rest/v1/produtos?id=eq.${item.produtoId}&select=quantidade`, { headers });
    const produtoData = produtoResp.ok ? await produtoResp.json() : [];
    if (!produtoData[0]) continue;
    const novaQtd = Math.max(0, Number(produtoData[0].quantidade || 0) - item.quantidade);
    await fetch(`${SUPABASE_URL}/rest/v1/produtos?id=eq.${item.produtoId}`, { method: 'PATCH', headers, body: JSON.stringify({ quantidade: novaQtd }) });
    await fetch(`${SUPABASE_URL}/rest/v1/empresa_estoque_movimentos`, {
      method: 'POST', headers,
      body: JSON.stringify({ produto_id: item.produtoId, tipo: 'saida', quantidade: item.quantidade, motivo: 'venda pelo GuiaPapo', pedido_id: pedidoEmpId })
    });
  }

  // 4b. Conta as unidades vendidas no preço da oferta. Bateu o limite, a
  // oferta acaba (sai a faixa e volta o preço normal na Vitrine).
  for (const [produtoId, qtd] of Object.entries(vendidasEmOferta)) {
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/produtos?id=eq.${produtoId}&select=oferta_unidades,oferta_vendidas`, { headers });
      const d = r.ok ? await r.json() : [];
      if (!d[0]) continue;
      const vendidas = Number(d[0].oferta_vendidas || 0) + qtd;
      const mudanca = { oferta_vendidas: vendidas };
      if (d[0].oferta_unidades && vendidas >= Number(d[0].oferta_unidades)) mudanca.oferta_ate = new Date().toISOString();
      await fetch(`${SUPABASE_URL}/rest/v1/produtos?id=eq.${produtoId}`, { method: 'PATCH', headers, body: JSON.stringify(mudanca) });
    } catch (e) { console.error('erro ao contar unidades da oferta', e); }
  }

  // 5. Lança a receita no caixa — número vem direto do pedido real
  // (nunca recalculado/estimado), é o mesmo total que o Mercado Pago
  // confirmou como pago.
  await fetch(`${SUPABASE_URL}/rest/v1/empresa_caixa`, {
    method: 'POST', headers,
    body: JSON.stringify({
      profissional_id: pedido.profissional_id,
      tipo: 'receita',
      categoria: 'venda',
      descricao: `Pedido pelo GuiaPapo — ${Object.values(itensAgrupados).map((i) => i.nome).join(', ')}`.slice(0, 200),
      valor: pedido.total,
      forma_pagamento: 'pix/cartão (Mercado Pago)',
      cliente_id: clienteId,
      pedido_id: pedidoEmpId
    })
  });
}


// Token do Mercado Pago que consegue ver os pagamentos dessa empresa:
// o da conta dela (se conectou o Mercado Pago dela) ou o do GuiaZap.
async function tokenMpDaEmpresa({ profissionalId, SUPABASE_URL, headers }) {
  let token = process.env.MP_ACCESS_TOKEN;
  if (profissionalId) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/mp_conexoes?profissional_id=eq.${profissionalId}&select=mp_access_token,conectado`, { headers });
    const d = r.ok ? await r.json() : [];
    if (d[0] && d[0].conectado && d[0].mp_access_token) token = d[0].mp_access_token;
  }
  return token;
}

async function consultarPagamento(paymentId, token) {
  const r = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: `Bearer ${token}` } });
  return r.ok ? r.json() : null;
}

// Procura no Mercado Pago um pagamento APROVADO desse pedido
async function buscarPagamentoAprovadoDoPedido(pedidoId, token) {
  const r = await fetch(`https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(pedidoId)}&sort=date_created&criteria=desc&limit=10`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const d = await r.json();
  return (d.results || []).find(p => p.status === 'approved' && String(p.external_reference) === String(pedidoId)) || null;
}

// Marca o pedido como pago (se ainda não estava) e faz o resto: espelha no
// módulo Empresa, avisa a loja no Papo e manda push. Devolve true se marcou.
async function marcarPedidoPago({ pagamento, SUPABASE_URL, headers }) {
  if (!pagamento || pagamento.status !== 'approved') return false;
  const pedidoId = pagamento.external_reference;
  if (!pedidoId) return false;
  const paymentId = pagamento.id;

  const pedidoResp = await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${pedidoId}&select=*`, { headers });
  const pedidoData = pedidoResp.ok ? await pedidoResp.json() : [];
  const pedido = pedidoData[0];
  // Só mexe em pedido que ainda está esperando pagamento (ou foi cancelado
  // por "esquecido" mas na verdade foi pago) — nunca volta um pedido que já
  // andou (aceito, em preparo, entregue...)
  if (!pedido || !['aguardando_pagamento', 'cancelado'].includes(pedido.status)) return false;
  if (pedido.status === 'cancelado' && pedido.pago_em) return false;

  // O valor pago tem que cobrir o total do pedido
  const pago = Number(pagamento.transaction_amount || 0);
  if (pago + 0.01 < Number(pedido.total || 0)) {
    console.warn('pagamento menor que o total do pedido', pedidoId, pago, pedido.total);
    return false;
  }

    // Marca como pago
    await fetch(`${SUPABASE_URL}/rest/v1/pedidos?id=eq.${pedidoId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'aguardando_confirmacao', pago_em: new Date().toISOString(), mp_payment_id: String(paymentId) })
    });

    // 3b. Sincroniza com o Gerenciamento (módulo Empresa) — assim um
    // pedido de verdade, pago pelo GuiaPapo, já aparece sozinho no caixa,
    // no estoque e no cadastro de clientes do painel, sem a empresa ter
    // que lançar nada na mão. Nunca falha o webhook por causa disso (é
    // um "bônus" — o pedido em si já foi confirmado no passo 3 acima).
    try {
      await _sincronizarPedidoComEmpresa({ pedido, pedidoId, SUPABASE_URL, headers });
    } catch (erroSync) {
      console.error('erro ao sincronizar pedido com o módulo Empresa (não bloqueia o pedido):', erroSync);
    }

    // 4. Avisa a empresa automaticamente no Papo
    const donoResp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${pedido.profissional_id}&select=user_id`, { headers });
    const donoData = await donoResp.json();
    const donoUserId = donoData[0] ? donoData[0].user_id : null;

    if (pedido.conversa_id && donoUserId) {
      const itensTexto = (pedido.itens || []).map((i) => `• ${i.nome} — R$ ${i.preco}`).join('\n');
      await fetch(`${SUPABASE_URL}/rest/v1/mensagens_chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          conversa_id: pedido.conversa_id,
          remetente_user_id: donoUserId,
          tipo: 'texto',
          texto: `🎉 Pagamento confirmado! Pedido pago via Mercado Pago:\n${itensTexto}\n\nTotal: R$ ${Number(pedido.total).toFixed(2).replace('.', ',')}\n🔑 O código de confirmação fica só com quem comprou (em Minhas compras). Ele é informado na hora da entrega.`,
          lida: false,
          enviado_por_bot: true
        })
      });
      await fetch(`${SUPABASE_URL}/rest/v1/conversas?id=eq.${pedido.conversa_id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ ultima_mensagem_em: new Date().toISOString() })
      });

      // Também manda notificação push pro dono, caso ele não esteja no site
      const SITE_URL = process.env.URL || 'https://guiazap.shop';
      await fetch(`${SITE_URL}/.netlify/functions/enviar-push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-internal-secret': process.env.INTERNAL_FUNCTIONS_SECRET || '' },
        body: JSON.stringify({
          titulo: '🎉 Pedido pago!',
          mensagem: `Novo pedido de R$ ${Number(pedido.total).toFixed(2).replace('.', ',')} já foi pago — pode preparar.`,
          url: '/pedidos.html',
          userIds: [donoUserId]
        })
      }).catch(() => {});
    }


    return true;
}

module.exports = { tokenMpDaEmpresa, consultarPagamento, buscarPagamentoAprovadoDoPedido, marcarPedidoPago };