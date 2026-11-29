// Arquivo auxiliar (não é uma function pública própria, é usado por dentro
// das outras) — recalcula o valor de um pedido da Vitrine AQUI NO SERVIDOR,
// a partir do preço cadastrado de cada produto, em vez de confiar no preço
// que veio do navegador.
//
// ⚠️ SEGURANÇA: antes, o carrinho mandava "preco" de cada item e o frete
// prontos, e o link de pagamento cobrava exatamente isso — bastava mexer no
// navegador pra pagar R$ 0,01 num produto de R$ 30. Agora o navegador só diz
// QUAL produto, QUAL opção (variação/adicionais) e QUANTOS; o preço e o
// frete são sempre os do banco.

const { calcularFrete } = require('./frete-helper');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function precoParaNumero(precoTexto) {
  if (precoTexto == null) return 0;
  if (typeof precoTexto === 'number') return precoTexto;
  let limpo = String(precoTexto).replace(/[^0-9,.]/g, '');
  if (limpo.includes(',')) limpo = limpo.replace(/\./g, '').replace(',', '.');
  return parseFloat(limpo) || 0;
}

function formatarPreco(valor) {
  return valor.toFixed(2).replace('.', ',');
}

// O carrinho guarda as opções escolhidas na "chaveItem" no formato
// "<produtoId>::<nome da variação>::<adicional1>,<adicional2>". Itens novos
// mandam "variacao" e "adicionais" separados; itens de carrinho antigo
// (salvo no celular antes dessa mudança) só têm a chave — os dois funcionam.
function lerOpcoesDoItem(item) {
  let variacao = typeof item.variacao === 'string' ? item.variacao : null;
  let adicionais = Array.isArray(item.adicionais) ? item.adicionais.filter(a => typeof a === 'string' && a) : null;
  if ((variacao === null || adicionais === null) && typeof item.chave === 'string') {
    const partes = item.chave.split('::');
    if (variacao === null) variacao = partes[1] || '';
    if (adicionais === null) adicionais = partes[2] ? partes[2].split(',').filter(Boolean) : [];
  }
  return { variacao: variacao || '', adicionais: adicionais || [] };
}

async function recalcularPedido({ SUPABASE_URL, headers, profissionalId, itens, temEntrega, endereco, latitude, longitude }) {
  if (!UUID_REGEX.test(String(profissionalId || ''))) {
    return { ok: false, erro: 'loja inválida' };
  }
  if (!Array.isArray(itens) || itens.length === 0) {
    return { ok: false, erro: 'pedido sem itens' };
  }
  if (itens.length > 100) {
    return { ok: false, erro: 'pedido com itens demais' };
  }

  const ids = [...new Set(itens.map(i => String(i && i.id || '')))];
  if (ids.some(id => !UUID_REGEX.test(id))) {
    return { ok: false, erro: 'item do pedido sem produto válido' };
  }

  const resp = await fetch(
    `${SUPABASE_URL}/rest/v1/produtos?id=in.(${ids.join(',')})&profissional_id=eq.${profissionalId}&select=id,nome,preco,variacoes,adicionais,disponivel_venda`,
    { headers }
  );
  const produtos = resp.ok ? await resp.json() : [];
  const porId = {};
  (produtos || []).forEach(p => { porId[p.id] = p; });

  const itensRecalculados = [];
  let subtotal = 0;

  for (const item of itens) {
    const produto = porId[item.id];
    if (!produto) return { ok: false, erro: 'um dos produtos não existe mais nessa loja' };
    if (produto.disponivel_venda === false) return { ok: false, erro: `"${produto.nome}" não está mais à venda` };

    const { variacao, adicionais } = lerOpcoesDoItem(item);

    let precoBase = precoParaNumero(produto.preco);
    let nome = produto.nome;

    if (variacao) {
      const v = (Array.isArray(produto.variacoes) ? produto.variacoes : []).find(x => x && x.nome === variacao);
      if (!v) return { ok: false, erro: `a opção "${variacao}" de "${produto.nome}" não existe mais` };
      precoBase = precoParaNumero(v.preco);
      nome += ` (${v.nome})`;
    }

    let somaAdicionais = 0;
    const nomesAdicionais = [];
    for (const nomeAd of adicionais) {
      const a = (Array.isArray(produto.adicionais) ? produto.adicionais : []).find(x => x && x.nome === nomeAd);
      if (!a) return { ok: false, erro: `o adicional "${nomeAd}" de "${produto.nome}" não existe mais` };
      somaAdicionais += precoParaNumero(a.preco);
      nomesAdicionais.push(a.nome);
    }
    if (nomesAdicionais.length) nome += ' + ' + nomesAdicionais.join(' + ');

    const precoUnitario = Math.round((precoBase + somaAdicionais) * 100) / 100;
    if (!(precoUnitario > 0)) return { ok: false, erro: `"${produto.nome}" está sem preço cadastrado` };

    let quantidade = parseInt(item.quantidade, 10);
    if (!Number.isFinite(quantidade) || quantidade < 1) quantidade = 1;
    if (quantidade > 99) quantidade = 99;

    subtotal += precoUnitario * quantidade;
    itensRecalculados.push({
      id: produto.id,
      nome,
      preco: formatarPreco(precoUnitario),
      quantidade,
      variacao: variacao || null,
      adicionais: nomesAdicionais
    });
  }

  subtotal = Math.round(subtotal * 100) / 100;

  let taxaEntrega = 0;
  let latitudeEntrega = null;
  let longitudeEntrega = null;
  if (temEntrega) {
    const frete = await calcularFrete({ SUPABASE_URL, headers, profissionalId, endereco, latitude, longitude });
    if (!frete.encontrado) {
      return { ok: false, erro: 'não deu pra calcular o frete: ' + (frete.motivo || 'endereço não localizado') };
    }
    taxaEntrega = frete.valorFrete;
    latitudeEntrega = frete.latitudeCliente;
    longitudeEntrega = frete.longitudeCliente;
  }

  return {
    ok: true,
    itens: itensRecalculados,
    subtotal,
    taxaEntrega,
    total: Math.round((subtotal + taxaEntrega) * 100) / 100,
    latitudeEntrega,
    longitudeEntrega
  };
}

module.exports = { recalcularPedido, precoParaNumero };