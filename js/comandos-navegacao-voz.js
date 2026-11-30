// Lista CENTRAL de comandos de voz de NAVEGAÇÃO ENTRE PÁGINAS — usada por
// todas as páginas que têm modo voz (index, vitrine, blog, pedidos, vagas,
// currículo), pra que qualquer comando de "ir pra tal lugar" funcione
// IGUAL, não importa de onde a pessoa estiver falando.
//
// Se um dia precisar adicionar uma página nova na navegação por voz, ou
// ensinar uma frase nova, só mexe AQUI — não precisa editar cada página
// uma por uma.
//
// Uso: verificarNavegacaoUniversalPorVoz(textoNormalizado, 'nome-da-pagina-atual.html')
// Retorna { url, fala } se bateu com algum destino, ou null se não bateu.
// Frases que começam com "=" exigem que a fala inteira seja exatamente
// aquilo (ex: "=blog" só bate se a pessoa falou só "blog", nada mais —
// evita disparar sem querer no meio de outra frase). As demais frases
// bastam estar contidas em qualquer parte do que foi falado.

// ---------- IA GENÉRICA DE INTERPRETAÇÃO DE COMANDO DE VOZ ----------
// Função compartilhada por qualquer página com modo voz — chama a function
// genérica no backend (interpretar-comando-voz-generico.js), passando quais
// ações fazem sentido NAQUELA tela e os dados de contexto relevantes.
// Devolve o resultado (action/params/voice_response) ou null se der erro
// (nesse caso, quem chamou deve cair no "não entendi" de sempre).

async function _pegarSessionTokenGenerico(){
  const candidatos = ['supabaseClientChat', 'supabaseClientV', 'supabaseClient', 'supabaseClientFrete', 'supabaseClientCorridas', 'supabaseClientAgenda'];
  for(const nome of candidatos){
    if(typeof window[nome] !== 'undefined' && window[nome] && window[nome].auth){
      try{
        const { data: { session } } = await window[nome].auth.getSession();
        if(session && session.access_token) return session.access_token;
      } catch(e){}
    }
  }
  return null;
}

async function chamarIAGenericaVoz(texto, contexto, acoesDisponiveis, dadosContexto){
  try{
    const token = await _pegarSessionTokenGenerico();
    if(!token) return null;

    const _ctrl = new AbortController();
    const _tempo = setTimeout(() => _ctrl.abort(), 12000);
    const resp = await fetch('/.netlify/functions/interpretar-comando-voz-generico', {
      signal: _ctrl.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ texto, contexto, acoesDisponiveis, dadosContexto })
    });
    if(!resp.ok) return null;
    const resultado = await resp.json();
    if(resultado.action === 'NENHUMA' && !resultado.voice_response) return null;
    return resultado;
  } catch(e){
    console.error('erro ao chamar IA genérica de voz', e);
    return null;
  }
}

// Verbos/frases que indicam "quero ir pra algum lugar" — usados junto com
// a palavra-chave de cada destino (ver função de match abaixo), pra cobrir
// MUITO mais jeitos de pedir a mesma coisa sem precisar listar frase por
// frase (ex: "vai pra vitrine", "abre o blog", "me leva pro mapa").
const _VERBOS_NAVEGACAO_VOZ = [
  'ir pra', 'ir para', 'ir pro', 'ir ao', 'ir a', 'vai pra', 'vai para', 'vai pro',
  'abre', 'abrir', 'volta pra', 'volta para', 'voltar pra', 'voltar para',
  'bora pra', 'bora para', 'bora pro', 'me leva pra', 'me leva para', 'me leva pro',
  'leva pra', 'leva para', 'mostra', 'mostrar', 'cade', 'cadê', 'acessar',
  'quero acessar', 'quero ir', 'quero ver', 'gostaria de acessar', 'gostaria de ir',
  'poderia abrir', 'preciso ir', 'preciso acessar', 'entrar em', 'entrar na', 'entrar no',
  'levar pra', 'levar para', 'levar pro', 'leva pro', 'leva nos', 'leva nas', 'me leva nos', 'me leva nas',
  'quero ler', 'ler os', 'ler as', 'ler a ', 'ler o ', 'ver os', 'ver as', 'mostra os', 'mostra as'
];

const _DESTINOS_NAVEGACAO_VOZ = [
  {
    arquivo: 'index.html',
    fala: 'Voltando pra página inicial...',
    // "menu" sozinho = menu principal (página inicial). No Papo não vale,
    // porque lá "menu" é comando do robô de atendimento da loja.
    excetoEm: { '=menu': ['chat.html'], '=menu principal': [] },
    gatilhos: ['=menu', '=menu principal', 'menu principal', 'menu inicial', 'ir pro menu', 'ir para o menu', 'ir no menu', 'ir ao menu', 'vai pro menu', 'voltar pro menu', 'volta pro menu', 'voltar para o menu', 'me leva pro menu', 'leva pro menu', '=inicio', '=início', '=guiazap', 'pagina inicial', 'página inicial', 'voltar pro guiazap', 'voltar para o guiazap', 'ir pro guiazap', 'ir para o guiazap', 'ir para pagina inicial', 'ir para página inicial', 'volta pro guiazap', 'volta pro inicio', 'volta ao inicio', 'me leva pro guiazap'],
    palavrasChave: ['guiazap', 'inicio', 'início', 'pagina inicial', 'página inicial']
  },
  {
    arquivo: 'vitrine.html',
    fala: 'Indo pra Vitrine...',
    gatilhos: ['=vitrine', 'ir para vitrine', 'ir pra vitrine', 'ver vitrine', 'abrir vitrine', 'quero comprar', 'fazer compras', 'fazer uma compra', 'ir para compras', 'ir pra compras', 'quero ir para compras', 'quero ir pra compras', 'ir as compras', 'ir às compras', 'ver produtos', 'tô afim de comprar', 'to afim de comprar'],
    palavrasChave: ['vitrine', 'produtos', 'loja']
  },
  {
    arquivo: 'blog.html',
    fala: 'Indo pro blog...',
    gatilhos: [
      '=blog', 'ir para o blog', 'ir pro blog', 'abrir blog', 'ver blog', 'ler blog',
      // O reconhecimento de voz às vezes entende "ler blog" errado, como se
      // fosse inglês — cobre essas variações também
      'learn blog', 'lair blog', 'blair blog'
    ],
    palavrasChave: ['blog']
  },
  {
    arquivo: 'pedidos.html',
    fala: 'Indo pra tela de pedidos recebidos...',
    gatilhos: ['=pedidos', 'pedidos recebidos', 'gerenciar pedidos', 'pedidos da minha empresa', 'ver pedidos recebidos', 'pedidos da empresa', 'desejo gerenciar os pedidos', 'gerenciar os pedidos recebidos'],
    palavrasChave: ['pedidos recebidos', 'pedidos da empresa', 'gerenciar pedidos']
  },
  {
    arquivo: 'meus-pedidos.html',
    fala: 'Indo pra suas compras...',
    gatilhos: ['=minhas compras', 'minhas compras', 'meus pedidos', 'ver meus pedidos', 'ir para meus pedidos', 'ir pra meus pedidos', 'historico de compras', 'histórico de compras', 'acompanhar pedido', 'acompanhar meu pedido', 'cade minhas compras', 'cadê minhas compras', 'quero visualizar o historico de compras', 'quero visualizar o histórico de compras'],
    palavrasChave: ['minhas compras', 'meus pedidos', 'historico de compras', 'histórico de compras']
  },
  {
    arquivo: 'vagas.html',
    fala: 'Indo pra tela de vagas...',
    gatilhos: ['=vagas', 'ir para vagas', 'ir pra vagas', 'ver vagas', 'abrir vagas', 'contrata se', 'contrata-se', 'quero ver vagas', 'peço que abra a secao de vagas', 'peço que abra a seção de vagas', 'tem vaga ai'],
    palavrasChave: ['vagas', 'vagas de emprego', 'contrata se']
  },
  {
    arquivo: 'curriculo.html',
    fala: 'Indo pro montador de currículo...',
    gatilhos: ['=curriculo', '=currículo', 'ir para curriculo', 'ir pra curriculo', 'ir para currículo', 'ir pra currículo', 'montar curriculo', 'montar currículo', 'montar o curriculo', 'montar meu curriculo', 'montar um curriculo', 'montador de curriculo', 'montador de currículo', 'gostaria de montar o meu curriculo', 'gostaria de montar meu curriculo'],
    palavrasChave: ['curriculo', 'currículo']
  },
  {
    arquivo: 'sobre.html',
    fala: 'Indo pra página sobre o GuiaZap...',
    gatilhos: ['=sobre', 'como funciona', 'sobre o guiazap', 'o que e o guiazap', 'o que é o guiazap', 'poderia explicar como funciona', 'como que funciona isso', 'como funciona isso'],
    palavrasChave: ['como funciona', 'sobre o guiazap']
  },
  {
    arquivo: 'chat.html',
    fala: 'Indo pro Papo...',
    gatilhos: ['=papo', 'ir para o papo', 'ir pro papo', 'abrir papo', 'abrir o papo', 'ir para o chat', 'ir pro chat', 'abrir chat', 'abrir o chat', 'quero conversar', 'favor abrir o papo', 'chama o chat', 'chama o papo'],
    palavrasChave: ['papo', 'chat']
  },
  {
    arquivo: 'mapa.html',
    fala: 'Indo pro mapa...',
    gatilhos: ['=mapa', 'ir para o mapa', 'ir pro mapa', 'abrir mapa', 'ver mapa', 'ver no mapa', 'desejo visualizar o mapa', 'mostra o mapa'],
    palavrasChave: ['mapa']
  },
  {
    arquivo: 'agenda.html',
    fala: 'Indo pra sua Agenda...',
    gatilhos: ['=agenda', 'ir para agenda', 'ir pra agenda', 'ver agenda', 'abrir agenda', 'minha agenda', 'ver meus contatos', 'meus contatos'],
    palavrasChave: ['agenda', 'meus contatos']
  },
  {
    arquivo: 'chamar-frete.html',
    fala: 'Indo chamar um frete...',
    gatilhos: ['=chamar frete', 'chamar frete', 'quero um frete', 'preciso de um frete', 'chamar uma corrida', 'preciso de uma moto', 'preciso de um motoboy', 'quero um motoboy', 'preciso de um carreto'],
    palavrasChave: ['chamar frete', 'chamar corrida']
  },
  {
    arquivo: 'corridas.html',
    fala: 'Indo pro GuiaCorridas...',
    gatilhos: ['=guiacorridas', '=corridas', 'guia corridas', 'guiacorridas', 'minhas corridas', 'ver minhas corridas'],
    palavrasChave: ['guiacorridas', 'minhas corridas']
  },
  {
    arquivo: 'banco-entregadores.html',
    fala: 'Indo pro Banco de Entregadores...',
    gatilhos: ['=banco de entregadores', 'banco de entregadores', 'ver entregadores', 'buscar entregador', 'buscar entregadores'],
    palavrasChave: ['banco de entregadores', 'entregadores']
  },
  {
    arquivo: 'talentos.html',
    fala: 'Indo pro Banco de Talentos...',
    gatilhos: ['=banco de talentos', 'banco de talentos', 'ver talentos', 'ver curriculos', 'ver currículos', 'buscar candidato', 'buscar candidatos'],
    palavrasChave: ['banco de talentos', 'talentos', 'curriculos disponiveis']
  },
  {
    arquivo: 'feed.html',
    fala: 'Indo pro feed de novidades...',
    gatilhos: ['=feed', 'ver feed', 'abrir feed', 'novidades', 'ver novidades', 'feed de novidades'],
    palavrasChave: ['feed', 'novidades']
  },
  {
    arquivo: 'videos.html',
    fala: 'Indo pra tela de vídeos...',
    gatilhos: ['=videos', '=vídeos', 'ver videos', 'ver vídeos', 'abrir videos', 'abrir vídeos'],
    palavrasChave: ['videos', 'vídeos']
  },
  {
    arquivo: 'termos.html',
    fala: 'Indo pros termos de uso...',
    gatilhos: ['termos de uso', 'termo de uso', 'termos de servico', 'termos de serviço', 'regras de uso', 'regras do site', 'regras do guiazap', '=termos'],
    palavrasChave: ['termos', 'termo de uso', 'regras']
  },
  {
    arquivo: 'privacidade.html',
    fala: 'Indo pra política de privacidade...',
    gatilhos: ['politica de privacidade', 'política de privacidade', 'meus dados pessoais', 'protecao de dados', 'proteção de dados', 'lgpd', '=privacidade'],
    palavrasChave: ['privacidade', 'lgpd']
  },
  {
    arquivo: 'contato.html',
    fala: 'Indo pra página de contato do GuiaZap...',
    gatilhos: ['fale conosco', 'falar com o guiazap', 'falar com o suporte', 'contato com o guiazap', 'contato do guiazap', 'suporte do guiazap', '=contato', '=suporte'],
    palavrasChave: ['fale conosco', 'suporte', 'contato do guiazap', 'contato com o guiazap']
  },
  {
    arquivo: 'depoimentos.html',
    fala: 'Indo pros depoimentos...',
    gatilhos: ['=depoimentos', 'ver depoimentos', 'deixar um depoimento', 'deixar depoimento', 'opiniao sobre o guiazap', 'opinião sobre o guiazap'],
    palavrasChave: ['depoimentos', 'depoimento']
  },
  {
    arquivo: 'pacotes.html',
    fala: 'Indo pra tela de pacotes...',
    gatilhos: ['=pacotes', 'ver pacotes', 'ver planos', 'mudar meu pacote', 'mudar o pacote', 'mudar pacote', 'trocar meu pacote', 'trocar o pacote', 'trocar pacote', 'mudar meu plano', 'mudar o plano', 'mudar plano', 'trocar meu plano', 'trocar de plano', 'trocar o plano', 'trocar plano', 'mudar de plano', 'mudar de pacote', 'trocar de pacote', 'pacote de assinatura', 'plano de assinatura', 'minha assinatura', 'mudar assinatura', 'mudar a assinatura', 'mudar minha assinatura', 'trocar assinatura', 'migrar pacote', 'migrar de pacote', 'migrar o pacote', 'migrar plano', 'subir de plano', 'melhorar meu plano', 'virar premium', 'pacote premium', 'pacote vendas', 'pacote completo', 'quero ser premium', 'quero cadastrar minha empresa', 'cadastrar empresa', 'cadastrar minha empresa', 'quero anunciar', 'ver precos', 'ver preços'],
    palavrasChave: ['pacotes', 'planos', 'cadastrar empresa']
  },
  {
    // De qualquer página: vai pra página inicial e ela fala o código
    arquivo: 'index.html?voz=codigo',
    fala: 'Vou te mostrar seu código na página inicial...',
    // O reconhecimento costuma ouvir "GuiaZap" como "WhatsApp" ou "via zap"
    excetoEm: { '=meu codigo': ['index.html'], 'codigo guiazap': ['index.html'], 'codigo guia zap': ['index.html'], 'codigo do papo': ['index.html'], 'codigo de whatsapp': ['index.html'], 'codigo do whatsapp': ['index.html'], 'codigo whatsapp': ['index.html'], 'codigo via zap': ['index.html'], 'codigo guia zapp': ['index.html'], 'codigo do guiazap': ['index.html'], 'codigo do guia zap': ['index.html'], 'codigo da guiazap': ['index.html'], 'codigo de guia zap': ['index.html'], 'codigo de guiazap': ['index.html'] },
    gatilhos: ['=meu codigo', 'codigo guiazap', 'codigo guia zap', 'codigo do papo', 'codigo de whatsapp', 'codigo do whatsapp', 'codigo whatsapp', 'codigo via zap', 'codigo guia zapp', 'codigo do guiazap', 'codigo do guia zap', 'codigo da guiazap', 'codigo de guia zap', 'codigo de guiazap'],
    palavrasChave: []
  },
  {
    // De qualquer página: vai pra página inicial, que acha a empresa no
    // plano Vendas e abre o login do Mercado Pago (o botão fica no card)
    arquivo: 'index.html?voz=mercadopago',
    fala: 'Vou abrir a conexão do Mercado Pago na página inicial...',
    excetoEm: {'conectar ao mercado pago': ['index.html'], 'conectar mercado pago': ['index.html'], 'conectar o mercado pago': ['index.html'], 'conectar meu mercado pago': ['index.html'], 'conectar com o mercado pago': ['index.html'], 'conectar com mercado pago': ['index.html'], 'ligar o mercado pago': ['index.html'], 'ligar mercado pago': ['index.html'], 'configurar mercado pago': ['index.html'], 'configurar o mercado pago': ['index.html'], 'vincular mercado pago': ['index.html'], 'vincular o mercado pago': ['index.html'] },
    gatilhos: ['conectar ao mercado pago', 'conectar mercado pago', 'conectar o mercado pago', 'conectar meu mercado pago', 'conectar com o mercado pago', 'conectar com mercado pago', 'ligar o mercado pago', 'ligar mercado pago', 'configurar mercado pago', 'configurar o mercado pago', 'vincular mercado pago', 'vincular o mercado pago'],
    palavrasChave: []
  },
  // ---- Telas de gerenciamento (antes não tinha como ir pra elas por voz)
  {
    arquivo: 'meular.html',
    fala: 'Indo pro Meu Lar...',
    gatilhos: ['=meu lar', 'meu lar', 'contas da casa', 'gastos da casa', 'despesas da casa'],
    palavrasChave: ['meu lar']
  },
  {
    arquivo: 'meuagro.html',
    fala: 'Indo pro Meu Agro...',
    gatilhos: ['=meu agro', 'meu agro', 'minha lavoura', 'minha roca', 'minha roça', 'meu sitio', 'meu sítio', 'minha fazenda', 'minha plantacao', 'minha plantação'],
    palavrasChave: ['meu agro', 'lavoura']
  },
  {
    arquivo: 'gerenciar.html',
    fala: 'Indo pro Painel...',
    gatilhos: ['=painel', '=meu painel', 'meu painel', 'painel da empresa', 'painel de gestao', 'painel de gestão', 'resumo da empresa'],
    palavrasChave: ['painel']
  },
  {
    arquivo: 'empresa.html',
    fala: 'Indo pro gerenciamento da empresa...',
    gatilhos: ['=gerenciar empresa', 'gerenciar empresa', 'gerenciar minha empresa', 'gerenciamento da empresa', '=minha empresa', 'estoque da empresa', 'meu estoque', 'meus clientes', 'minha equipe'],
    palavrasChave: ['gerenciar empresa', 'minha empresa', 'estoque']
  },
  {
    arquivo: 'financeiro.html',
    fala: 'Indo pro Financeiro...',
    gatilhos: ['=financeiro', 'meu financeiro', 'financeiro da empresa', 'fluxo de caixa', 'minhas despesas', 'minhas receitas', 'lancar despesa', 'lançar despesa'],
    palavrasChave: ['financeiro', 'fluxo de caixa', 'despesas']
  },
  {
    arquivo: 'pdv.html',
    fala: 'Indo pro caixa, o PDV...',
    gatilhos: ['=pdv', '=caixa', 'abrir o caixa', 'abre o caixa', 'frente de caixa', 'ponto de venda', 'vender no balcao', 'vender no balcão'],
    palavrasChave: ['pdv', 'ponto de venda', 'frente de caixa']
  },
  {
    arquivo: 'entregas.html',
    fala: 'Indo pras suas entregas...',
    gatilhos: ['=entregas', '=minhas entregas', 'minhas entregas', 'entregas do motoboy', 'minhas corridas de entrega'],
    palavrasChave: ['minhas entregas']
  },
  {
    arquivo: 'relatorio.html',
    fala: 'Indo pro relatório...',
    gatilhos: ['=relatorio', '=relatório', 'relatorio da empresa', 'relatório da empresa', 'meu relatorio', 'meu relatório', 'relatorio de vendas', 'relatório de vendas'],
    palavrasChave: ['relatorio', 'relatório']
  }
];

// Confere se o texto tem um VERBO de navegação junto com a PALAVRA-CHAVE
// de algum destino — cobre "vai pra X", "abre X", "me leva pro X" etc. sem
// precisar listar cada combinação de frase manualmente.
function _bateuPorVerboEChave(textoNormalizado, destino){
  if(!destino.palavrasChave) return false;
  const temChave = destino.palavrasChave.some(chave => textoNormalizado.includes(chave));
  if(!temChave) return false;
  return _VERBOS_NAVEGACAO_VOZ.some(verbo => textoNormalizado.includes(verbo));
}


// ---------- MODO VOZ PERMANENTE ----------
// Diferente do "retomarModoVozAoCarregar" (que é usado só UMA vez, ao
// navegar de uma página do GuiaZap pra outra), essa flag NUNCA se apaga
// sozinha — fica salva até a pessoa mandar desativar de propósito. Serve
// pra alguém que usa o modo voz sempre (ex: pessoa cega) não precisar
// reativar toda vez que fecha e abre o navegador de novo.
const _CHAVE_MODO_VOZ_PERMANENTE = 'modo_voz_permanente_ativo';

function modoVozPermanenteAtivo(){
  return localStorage.getItem(_CHAVE_MODO_VOZ_PERMANENTE) === '1';
}
function ativarModoVozPermanente(){
  localStorage.setItem(_CHAVE_MODO_VOZ_PERMANENTE, '1');
}
function desativarModoVozPermanente(){
  localStorage.removeItem(_CHAVE_MODO_VOZ_PERMANENTE);
}

// ---------- RETOMAR DIRETO (sem pausa de "ativar") ----------
// O "retomarModoVozAoCarregar" sozinho sempre pausa esperando a pessoa
// falar "ativar" antes de continuar — isso é bom quando é só reabrir uma
// página fechada (modo voz permanente), mas é ruim quando a pessoa ACABOU
// de pedir pra ir pra essa página no meio de uma conversa já em andamento
// (ex: perguntou "quer comprar?", ela disse "sim", e aí precisar falar
// "ativar" de novo faz a conversa "cair do script"). Essa flag marca que
// é pra continuar direto, sem pausa nenhuma.
const _CHAVE_RETOMAR_DIRETO = 'retomar_modo_voz_direto';

function marcarRetomarModoVozDireto(){
  localStorage.setItem(_CHAVE_RETOMAR_DIRETO, '1');
}
function consumirRetomarModoVozDireto(){
  const v = localStorage.getItem(_CHAVE_RETOMAR_DIRETO) === '1';
  localStorage.removeItem(_CHAVE_RETOMAR_DIRETO);
  return v;
}

function verificarNavegacaoUniversalPorVoz(textoNormalizado, paginaAtual){
  if(!textoNormalizado) return null;

  for(const destino of _DESTINOS_NAVEGACAO_VOZ){
    if(destino.arquivo === paginaAtual) continue; // já está lá, não faz nada

    const bateuGatilhoExato = destino.gatilhos.some(gatilho => {
      if(destino.excetoEm && destino.excetoEm[gatilho] && destino.excetoEm[gatilho].includes(paginaAtual)) return false;
      if(gatilho.startsWith('=')) return textoNormalizado === gatilho.slice(1);
      return textoNormalizado.includes(gatilho);
    });

    if(bateuGatilhoExato || _bateuPorVerboEChave(textoNormalizado, destino)){
      return { url: destino.arquivo, fala: destino.fala };
    }
  }

  return null;
}

// Versão com IA de reserva: primeiro tenta a lista local (rápido, grátis).
// Se não bater com nada, manda pra IA interpretar — cobre qualquer jeito
// criativo ou inesperado de pedir pra navegar, tipo "mudei de ideia, quero
// comprar uma coisa" no meio de outra conversa. Retorna uma Promise.
async function verificarNavegacaoUniversalPorVozComIA(textoNormalizado, textoOriginal, paginaAtual){
  const localMatch = verificarNavegacaoUniversalPorVoz(textoNormalizado, paginaAtual);
  if(localMatch) return localMatch;

  try{
    const _ctrl = new AbortController();
    const _tempo = setTimeout(() => _ctrl.abort(), 12000);
    const resp = await fetch('/.netlify/functions/interpretar-navegacao-universal-voz', {
      signal: _ctrl.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: textoOriginal, paginaAtual })
    });
    const resultado = await resp.json();
    if(resultado.pagina){
      return { url: resultado.pagina, fala: resultado.resposta_falada || ('Indo pra ' + resultado.pagina + '...') };
    }
    // IA não achou nenhuma página, mas pode ter uma resposta falada útil
    return { url: null, fala: resultado.resposta_falada || null };
  } catch(e){
    console.warn('erro ao consultar IA de navegação por voz', e);
    return null;
  }
}
// ---------- ESCOLHER A MELHOR TRANSCRIÇÃO ----------
// O reconhecimento de voz do celular pode devolver VÁRIAS versões do que
// ouviu (ex: "quero um bolo" / "quero um polo" / "quero um volume"). Antes
// a gente usava sempre a primeira, que nem sempre é a certa — principalmente
// com nome de produto/empresa, que o celular não conhece.
// Essa função dá nota pra cada versão: quanto mais palavras ela tiver que
// existem no GuiaZap (comandos + nomes da tela atual), maior a nota. Empate
// fica com a versão que o celular achou mais provável.
//
// Uso no onresult: const texto = melhorTranscricaoVoz(event.results[event.results.length - 1], listaDeNomes);
// (e no reconhecimento: .maxAlternatives = 4)

const _PALAVRAS_COMANDO_VOZ = [
  'ativar','desativar','desligar','sair','parar','sim','nao','cancelar','finalizar','fechar','pedido','pedidos',
  'carrinho','comprar','quero','adicionar','tirar','remover','so','somente','apenas','um','uma','dois','duas',
  'tres','quatro','cinco','seis','sete','oito','nove','dez','zero','retirar','retirada','entrega','casa','receber',
  'buscar','procurar','vitrine','inicio','pagina','papo','chat','mensagem','ligar','cardapio','menu','pin',
  'endereco','rua','numero','bairro','cidade','esvaziar','limpar','descartar','ver','abrir','voltar','proximo','anterior',
  'meia','onze','doze','treze','quatorze','catorze','quinze','dezesseis','dezessete','dezoito','dezenove',
  'vinte','trinta','quarenta','cinquenta','sessenta','setenta','oitenta','noventa','cvv','codigo'
];

let _cacheVocabularioVoz = { chave: null, palavras: null };

function _normalizarVozAlt(texto){
  return (texto || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[.,!?;:]/g, ' ');
}

function _montarVocabularioVoz(nomesExtras){
  const lista = Array.isArray(nomesExtras) ? nomesExtras : [];
  const chave = lista.length + ':' + (lista[0] || '') + ':' + (lista[lista.length - 1] || '');
  if(_cacheVocabularioVoz.chave === chave && _cacheVocabularioVoz.palavras) return _cacheVocabularioVoz.palavras;
  const palavras = new Set(_PALAVRAS_COMANDO_VOZ);
  lista.forEach(nome => {
    _normalizarVozAlt(nome).split(/\s+/).forEach(w => { if(w.length >= 3) palavras.add(w); });
  });
  _cacheVocabularioVoz = { chave, palavras };
  return palavras;
}

function melhorTranscricaoVoz(resultado, nomesExtras){
  if(!resultado || !resultado.length) return '';
  const primeira = (resultado[0].transcript || '').trim();
  if(resultado.length === 1) return primeira;

  const vocabulario = _montarVocabularioVoz(nomesExtras);
  let melhor = primeira;
  let melhorNota = -1;

  for(let i = 0; i < resultado.length; i++){
    const alt = resultado[i];
    const texto = (alt.transcript || '').trim();
    if(!texto) continue;
    const palavras = _normalizarVozAlt(texto).split(/\s+/).filter(Boolean);
    if(palavras.length === 0) continue;
    const conhecidas = palavras.filter(w => /^\d+$/.test(w) || vocabulario.has(w) || vocabulario.has(w.replace(/s$/, ''))).length;
    // nota: proporção de palavras conhecidas + um pouco da confiança do
    // celular + um bônus pequeno pra ordem original (desempate)
    const confianca = typeof alt.confidence === 'number' && alt.confidence > 0 ? alt.confidence : 0;
    const nota = (conhecidas / palavras.length) * 10 + confianca + (resultado.length - i) * 0.01;
    if(nota > melhorNota){ melhorNota = nota; melhor = texto; }
  }
  return melhor;
}

// ---------- NÚMEROS FALADOS (PIN de voz) ----------
// Mesmo jeito da Vitrine, pra Página principal e Papo entenderem igual:
// "um dois três quatro", "meia" (= 6), dezenas ("trinta e quatro" = 34),
// "dezesseis", algarismos, e o PIN falado em pedaços com pausa.
const _UNIDADES_FALADAS_COMUM = { zero:0, um:1, uma:1, dois:2, duas:2, tres:3, quatro:4, cinco:5, seis:6, meia:6, sete:7, oito:8, nove:9 };
const _DEZ_A_DEZENOVE_COMUM = { dez:10, onze:11, doze:12, treze:13, quatorze:14, catorze:14, quinze:15, dezesseis:16, dezeseis:16, dezessete:17, dezesete:17, dezoito:18, dezenove:19 };
const _DEZENAS_COMUM = { vinte:20, trinta:30, quarenta:40, cinquenta:50, sessenta:60, setenta:70, oitenta:80, noventa:90 };

function extrairDigitosFaladosComum(texto){
  const normalizado = String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.,;!?\-\/]/g, ' ');
  const palavras = normalizado.split(/\s+/).filter(Boolean);
  let digitos = '';
  for(let k = 0; k < palavras.length; k++){
    const w = palavras[k];
    if(/^\d+$/.test(w)){ digitos += w; continue; }
    if(_DEZENAS_COMUM[w] !== undefined){
      if(palavras[k + 1] === 'e' && _UNIDADES_FALADAS_COMUM[palavras[k + 2]] > 0){
        digitos += String(_DEZENAS_COMUM[w] + _UNIDADES_FALADAS_COMUM[palavras[k + 2]]);
        k += 2;
      } else {
        digitos += String(_DEZENAS_COMUM[w]);
      }
      continue;
    }
    if(_DEZ_A_DEZENOVE_COMUM[w] !== undefined){ digitos += String(_DEZ_A_DEZENOVE_COMUM[w]); continue; }
    if(_UNIDADES_FALADAS_COMUM[w] !== undefined){ digitos += String(_UNIDADES_FALADAS_COMUM[w]); continue; }
  }
  return digitos;
}

// Junta os pedaços que chegam em sequência (até 6 s entre um e outro).
// Devolve os dígitos completos, ou null se ainda está esperando o resto.
let _digitosParciaisComum = { digitos: '', quando: 0, contexto: null };
function juntarDigitosFaladosComum(transcricao, contexto, minimo){
  const novos = extrairDigitosFaladosComum(transcricao);
  const agora = Date.now();
  let acumulado = novos;
  if(_digitosParciaisComum.digitos && _digitosParciaisComum.contexto === contexto && agora - _digitosParciaisComum.quando < 6000 && novos){
    acumulado = _digitosParciaisComum.digitos + novos;
  }
  if(acumulado && acumulado.length < minimo){
    _digitosParciaisComum = { digitos: acumulado, quando: agora, contexto };
    return null;
  }
  _digitosParciaisComum = { digitos: '', quando: 0, contexto: null };
  return acumulado;
}


// ---------- ECO: o microfone ouvindo a própria voz do site ----------
// Tira do começo da fala o pedaço que é repetição do que o site acabou de
// falar (ex: "modo voz ativado, pode falar o que você procura... meu código
// guiazap" -> "meu código guiazap"). Se a fala era só eco, devolve ''.
function tirarEcoDaFalaComum(transcricao, textoFalado){
  // "para" e "pra" contam como a mesma palavra (o site fala "pra", o
  // reconhecimento às vezes escreve "para")
  const norm = w => { const x = String(w || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); return x === 'para' ? 'pra' : x; };
  const fala = String(textoFalado || '').split(/\s+/).map(norm).filter(Boolean);
  const original = String(transcricao || '').trim().split(/\s+/).filter(Boolean);
  const ouvido = original.map(norm);
  if(ouvido.length < 4 || fala.length < 4) return transcricao;
  let fim = -1;
  for(let i = 0; i < 2 && i < ouvido.length; i++){
    for(let j = 0; j < fala.length; j++){
      let k = 0;
      while(i + k < ouvido.length && j + k < fala.length && ouvido[i + k] === fala[j + k]) k++;
      if(k >= 4 && i + k > fim) fim = i + k;
    }
  }
  return fim < 0 ? transcricao : original.slice(fim).join(' ');
}
