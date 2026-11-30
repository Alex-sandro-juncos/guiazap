// Última tentativa antes de desistir e falar "não entendi": quando o que a
// pessoa falou não bateu com NENHUMA palavra-chave conhecida (lista em
// js/comandos-navegacao-voz.js), manda pra IA decidir se era um pedido pra
// ir pra alguma página do site — mesmo dito de um jeito criativo,
// inesperado, ou "mudando de ideia" no meio de outra coisa.
//
// Reaproveitável por QUALQUER página com modo voz (blog, papo, vitrine,
// index, pedidos, vagas, currículo...) — é só mandar o texto e o nome da
// página atual.
//
// IMPORTANTE: esse nome de arquivo é só pra ISSO (decidir se é pedido de
// navegação pra outra página) — não reaproveitar pra outros propósitos,
// senão quebra silenciosamente todo mundo que já chama esse endpoint
// esperando esse formato específico de resposta ({ pagina, resposta_falada }).
//
// Usa os mesmos helpers de IA barata (Gemini Flash-Lite → Claude Haiku) e
// cache de comandos de voz que o resto do projeto já usa, pra não gastar
// caro nem repetir chamada pra frase que já foi vista antes.
//
// Endpoint PÚBLICO de propósito (várias dessas páginas não exigem login
// pra usar o modo voz), então tem limite de tentativas por IP.

const { chamarIABarata } = require('./ia-barata-helper');
const { normalizarTexto, buscarCache, salvarPending, salvarAprovado } = require('./comandos-voz-cache');

const ESCOPO = 'navegacao-universal';
const LIMITE_POR_HORA = 40;
const JANELA_MINUTOS = 60;

async function estourouLimite(ip){
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return false;

  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation'
  };
  const chave = 'interpretar-navegacao-universal-voz:' + ip;

  try{
    const buscaResp = await fetch(`${SUPABASE_URL}/rest/v1/rate_limit_publico?chave=eq.${encodeURIComponent(chave)}`, { headers });
    const registros = await buscaResp.json();
    const agora = new Date();

    if(registros[0]){
      const janelaInicio = new Date(registros[0].janela_inicio);
      const minutosPassados = (agora - janelaInicio) / 60000;

      if(minutosPassados >= JANELA_MINUTOS){
        await fetch(`${SUPABASE_URL}/rest/v1/rate_limit_publico?chave=eq.${encodeURIComponent(chave)}`, {
          method: 'PATCH', headers, body: JSON.stringify({ contagem: 1, janela_inicio: agora.toISOString() })
        });
        return false;
      }

      if(registros[0].contagem >= LIMITE_POR_HORA) return true;

      await fetch(`${SUPABASE_URL}/rest/v1/rate_limit_publico?chave=eq.${encodeURIComponent(chave)}`, {
        method: 'PATCH', headers, body: JSON.stringify({ contagem: registros[0].contagem + 1 })
      });
      return false;
    }

    await fetch(`${SUPABASE_URL}/rest/v1/rate_limit_publico`, {
      method: 'POST', headers, body: JSON.stringify({ chave, contagem: 1, janela_inicio: agora.toISOString() })
    });
    return false;
  } catch(e){
    console.warn('erro ao checar limite de uso, bloqueando por segurança', e);
    return true; // fail-closed: bloqueia em vez de liberar se o controle falhar
  }
}

// Lista de destinos que a IA pode escolher — mantém sincronizado com
// js/comandos-navegacao-voz.js (arquivos e propósitos, não as frases)
const DESCRICAO_PAGINAS = `
- index.html: página inicial do GuiaZap (também chamada de "menu", "menu principal" ou "início"), busca de profissionais e empresas locais
- vitrine.html: loja/vitrine de produtos, onde a pessoa compra coisas, vê carrinho, faz pedido
- blog.html: blog do site, artigos escritos pela comunidade
- pedidos.html: tela de pedidos (pra dono de empresa gerenciar pedidos recebidos)
- meus-pedidos.html: histórico de compras da própria pessoa (como cliente, não como empresa)
- vagas.html: vagas de emprego, tanto pra ver vagas quanto pra publicar uma
- curriculo.html: montador de currículo
- sobre.html: página explicando o que é o GuiaZap e como funciona
- chat.html: o "Papo", chat de atendimento com uma empresa específica
- mapa.html: mapa com os profissionais e empresas perto da pessoa
- agenda.html: agenda de contatos salvos no Papo
- chamar-frete.html: pedir um frete/corrida/motoboy pra buscar ou entregar algo
- corridas.html: "GuiaCorridas", tela do entregador pra ver e aceitar corridas
- banco-entregadores.html: lista de entregadores/motoboys disponíveis pra contratar direto
- talentos.html: banco de talentos, currículos de candidatos disponíveis pra empresa contratar
- feed.html: feed de novidades das empresas que a pessoa segue
- videos.html: vídeos publicados pelas empresas
- pacotes.html: planos/pacotes pra cadastrar uma empresa no GuiaZap
- termos.html: termos de uso do GuiaZap (regras de uso do site)
- privacidade.html: política de privacidade (como os dados pessoais são tratados, LGPD)
- contato.html: falar com o GuiaZap / suporte / fale conosco
- depoimentos.html: depoimentos de quem usa o GuiaZap, e deixar um depoimento
- meular.html: Meu Lar — contas, gastos e organização da casa
- meuagro.html: Meu Agro — lavoura, sítio, fazenda, criação
- gerenciar.html: Painel da empresa — resumo de vendas do dia, caixa, estoque baixo, contas a pagar
- empresa.html: Gerenciar empresa — estoque, clientes, equipe, pedidos internos da empresa
- financeiro.html: Financeiro — receitas, despesas, fluxo de caixa
- pdv.html: PDV / caixa — vender no balcão
- entregas.html: Minhas entregas (do entregador/motoboy)
- relatorio.html: Relatório de vendas da empresa
`;

// Lista dos arquivos que a IA tem permissão de escolher — extraída da
// descrição acima, então sempre fica sincronizada sem precisar duplicar
// a lista à mão. Qualquer "pagina" que a IA devolver e não estiver aqui
// é jogada fora (vira null), mesmo que pareça um nome de arquivo válido.
// Sem essa trava, um texto malicioso dito por voz (tentando confundir a
// IA barata) poderia, em teoria, fazer o navegador ir pra uma URL que a
// IA "inventou" — como o front usa window.location.href direto no valor
// que essa function devolve, isso é a única barreira entre "a IA disse"
// e "o navegador foi".
const PAGINAS_PERMITIDAS = DESCRICAO_PAGINAS
  .split('\n')
  .map(linha => { const m = linha.match(/^-\s*([a-z0-9_-]+\.html)\s*:/i); return m ? m[1].toLowerCase() : null; })
  .filter(Boolean);

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ error: 'method not allowed' }) };
    }

    const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
    if (!ANTHROPIC_API_KEY && !process.env.GEMINI_API_KEY) {
      return { statusCode: 500, body: JSON.stringify({ error: 'nenhuma chave de IA configurada' }) };
    }

    const ip = event.headers['x-nf-client-connection-ip'] || event.headers['client-ip'] || (event.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'desconhecido';
    if (await estourouLimite(ip)) {
      return { statusCode: 429, body: JSON.stringify({ pagina: null, resposta_falada: 'Muitas tentativas seguidas. Espera um pouco e tenta de novo.' }) };
    }

    const { texto, paginaAtual } = JSON.parse(event.body || '{}');
    if (!texto) {
      return { statusCode: 400, body: JSON.stringify({ error: 'texto é obrigatório' }) };
    }

    const textoNorm = normalizarTexto(texto + '|' + (paginaAtual || ''));
    const cache = await buscarCache(ESCOPO, textoNorm);
    if (cache) {
      return { statusCode: 200, body: JSON.stringify(cache) };
    }
    await salvarPending(ESCOPO, textoNorm, texto);

    const promptSistema = `Você interpreta o que uma pessoa falou por VOZ, no modo "mãos livres", num site chamado GuiaZap. A pessoa pode ter mudado de ideia no meio de outra coisa, falado de um jeito inesperado ou criativo, ou simplesmente usado palavras diferentes das que o site reconhece por padrão.

Sua única tarefa: decidir se o que ela falou indica vontade de IR PRA ALGUMA PÁGINA do site. Responda APENAS com um JSON válido, sem texto antes/depois, sem markdown, no formato:
{"pagina": "nome-do-arquivo.html" ou null, "resposta_falada": "resposta curta e natural, em português, pra ser lida em voz alta"}

Páginas disponíveis:
${DESCRICAO_PAGINAS}

A pessoa está atualmente em: ${paginaAtual || '(desconhecido)'}

Regras:
- Só escolha uma página se a intenção de navegar for razoavelmente clara (ex: "quero comprar uma coisa" = vitrine.html; "deixa eu ver vagas de emprego" = vagas.html; "vou escrever sobre isso depois" NÃO é pedido de navegação, é só um comentário).
- Nunca escolha a página em que a pessoa já está.
- Se não tiver certeza, ou não for pedido de navegação nenhum, pagina = null, e a resposta_falada explica rapidamente que não entendeu e o que ela pode fazer.
- resposta_falada deve ser curta (1 frase), natural, sem soar robótica.
- NUNCA faça pergunta na resposta_falada (tipo "você quer X ou Y?"): a pessoa responde e o site não tem como entender a resposta. Se for ambíguo, escolha a página mais provável; se não der, pagina = null e diga UM exemplo de frase que funciona (ex: "Fala, por exemplo, ir pra vitrine").
- "menu" ou "menu principal" sozinho = index.html.`;

    const ia = await chamarIABarata(promptSistema, texto, 300, true);
    let resultado = ia.ok ? ia.json : null;
    if (!resultado || typeof resultado !== 'object') {
      resultado = { pagina: null, resposta_falada: 'Não entendi. Pode repetir de outro jeito?' };
    }

    // Nunca deixa a IA mandar pra própria página atual, mesmo que ela erre
    if (resultado.pagina === paginaAtual) resultado.pagina = null;

    // Nunca deixa passar um "pagina" que não esteja na lista de arquivos
    // conhecidos do site — mesmo que a IA erre, alucine, ou seja enganada
    // por uma fala malformada, o navegador nunca recebe uma URL inventada
    if (resultado.pagina && !PAGINAS_PERMITIDAS.includes(String(resultado.pagina).toLowerCase())) {
      console.warn('IA devolveu página fora da lista permitida, descartando:', resultado.pagina);
      resultado.pagina = null;
      resultado.resposta_falada = 'Não entendi. Pode repetir de outro jeito?';
    }

    // Só guarda no cache quando achou uma página — resposta de "não
    // entendi" não fica presa no cache (assim melhorias na regra valem já)
    if (ia.ok && resultado.pagina) await salvarAprovado(ESCOPO, textoNorm, resultado);

    return { statusCode: 200, body: JSON.stringify(resultado) };
  } catch (err) {
    console.error(err);
    return { statusCode: 200, body: JSON.stringify({ pagina: null, resposta_falada: 'Não entendi. Pode repetir de outro jeito?' }) };
  }
};