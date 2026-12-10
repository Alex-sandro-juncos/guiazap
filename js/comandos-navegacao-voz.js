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
  // Fica em PRIMEIRO: "excluir conta e dados" tem "dados" e antes caía na
  // política de privacidade
  {
    arquivo: 'excluir-conta.html',
    fala: 'Indo pra página de exclusão de conta...',
    gatilhos: ['excluir conta', 'excluir minha conta', 'excluir a conta', 'excluir a minha conta', 'apagar conta', 'apagar minha conta', 'apagar a minha conta', 'deletar conta', 'deletar minha conta', 'excluir meus dados', 'apagar meus dados', 'excluir dados', 'apagar dados', 'cancelar minha conta', 'encerrar conta', 'encerrar minha conta', 'excluir cadastro', 'excluir meu cadastro', 'apagar meu cadastro', 'remover minha conta', 'remover meus dados'],
    palavrasChave: ['excluir conta', 'exclusao de conta', 'apagar conta']
  },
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
    gatilhos: ['=vitrine', 'ir para vitrine', 'ir pra vitrine', 'ver vitrine', 'abrir vitrine', 'quero comprar', 'fazer compras', 'fazer uma compra', 'ir para compras', 'ir pra compras', 'quero ir para compras', 'quero ir pra compras', 'ir as compras', 'ir às compras', 'ver produtos', 'tô afim de comprar', 'to afim de comprar', 'produtos em destaque', 'vitrine completa', 'ver vitrine completa', 'ver a vitrine completa'],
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
    gatilhos: ['=vagas', '=vagas de emprego', '=vaga de emprego', '=emprego', '=empregos', '=vagas de trabalho', 'ir para vagas', 'ir pra vagas', 'ver vagas', 'abrir vagas', 'contrata se', 'contrata-se', 'quero ver vagas', 'peço que abra a secao de vagas', 'peço que abra a seção de vagas', 'tem vaga ai'],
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
    gatilhos: ['=papo', '=guia papo', '=guiapapo', '=o papo', '=abrir guia papo', 'abrir o guia papo', 'ir pro guia papo', 'ir para o guia papo', 'ir para o papo', 'ir pro papo', 'abrir papo', 'abrir o papo', 'ir para o chat', 'ir pro chat', 'abrir chat', 'abrir o chat', 'quero conversar', 'favor abrir o papo', 'chama o chat', 'chama o papo'],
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
    gatilhos: ['=videos', '=vídeos', '=video', '=vídeo', 'ver videos', 'ver vídeos', 'abrir videos', 'abrir vídeos', 'videos em destaque', 'vídeos em destaque', 'video em destaque', 'vídeo em destaque', 'ver todos os videos', 'ver todos os vídeos', 'videos das empresas', 'vídeos das empresas', 'assistir videos', 'assistir vídeos', 'quero ver videos', 'quero ver vídeos', 'os videos', 'os vídeos'],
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
  {
    // Trocar a senha da conta: o lugar é a página inicial (logado)
    arquivo: 'index.html?voz=senha',
    fala: 'Vou abrir a troca de senha na página inicial...',
    excetoEm: {'trocar senha': ['index.html'], 'trocar a senha': ['index.html'], 'trocar minha senha': ['index.html'], 'mudar senha': ['index.html'], 'mudar a senha': ['index.html'], 'mudar minha senha': ['index.html'], 'alterar senha': ['index.html'], 'alterar a senha': ['index.html'], 'alterar minha senha': ['index.html'], 'nova senha': ['index.html'], 'redefinir senha': ['index.html'], 'senha da conta': ['index.html'], 'senha da minha conta': ['index.html'], 'senha do guiazap': ['index.html'] },
    gatilhos: ['trocar senha', 'trocar a senha', 'trocar minha senha', 'mudar senha', 'mudar a senha', 'mudar minha senha', 'alterar senha', 'alterar a senha', 'alterar minha senha', 'nova senha', 'redefinir senha', 'senha da conta', 'senha da minha conta', 'senha do guiazap'],
    palavrasChave: []
  },
  // Sair / trocar de conta: é feito na página inicial, com confirmação
  {
    arquivo: 'index.html?voz=trocarconta',
    fala: 'Vou pra página inicial pra trocar de conta...',
    excetoEm: {'trocar de conta': ['index.html'], 'trocar a conta': ['index.html'], 'mudar de conta': ['index.html'], 'entrar em outra conta': ['index.html'], 'entrar com outra conta': ['index.html'], 'usar outra conta': ['index.html']},
    gatilhos: ['trocar de conta', 'trocar a conta', 'mudar de conta', 'entrar em outra conta', 'entrar com outra conta', 'usar outra conta'],
    palavrasChave: []
  },
  {
    arquivo: 'index.html?voz=sairconta',
    fala: 'Vou pra página inicial pra sair da conta...',
    excetoEm: {'sair da minha conta': ['index.html'], 'sair da conta': ['index.html'], 'sair dessa conta': ['index.html'], 'sair do meu login': ['index.html'], 'deslogar': ['index.html'], 'desconectar da conta': ['index.html'], 'fazer logout': ['index.html'], 'logout': ['index.html']},
    gatilhos: ['sair da minha conta', 'sair da conta', 'sair dessa conta', 'sair do meu login', 'deslogar', 'desconectar da conta', 'fazer logout', 'logout'],
    palavrasChave: []
  },
  {
    // Postar vídeo: o formulário fica na página inicial (no card da empresa)
    arquivo: 'index.html?voz=video',
    fala: 'Indo postar o vídeo na página inicial...',
    excetoEm: {'postar video': ['index.html', 'videos.html'], 'postar vídeo': ['index.html', 'videos.html'], 'postar um video': ['index.html', 'videos.html'], 'postar um vídeo': ['index.html', 'videos.html'], 'publicar video': ['index.html', 'videos.html'], 'publicar vídeo': ['index.html', 'videos.html'], 'publicar um video': ['index.html', 'videos.html'], 'publicar um vídeo': ['index.html', 'videos.html'], 'gravar video': ['index.html', 'videos.html'], 'gravar vídeo': ['index.html', 'videos.html'], 'gravar um video': ['index.html', 'videos.html'], 'gravar um vídeo': ['index.html', 'videos.html'], 'colocar video': ['index.html', 'videos.html'], 'colocar vídeo': ['index.html', 'videos.html'], 'colocar um video': ['index.html', 'videos.html'], 'colocar um vídeo': ['index.html', 'videos.html'], 'enviar video': ['index.html', 'videos.html'], 'enviar vídeo': ['index.html', 'videos.html'], 'subir video': ['index.html', 'videos.html'], 'subir vídeo': ['index.html', 'videos.html']},
    gatilhos: ['postar video', 'postar vídeo', 'postar um video', 'postar um vídeo', 'publicar video', 'publicar vídeo', 'publicar um video', 'publicar um vídeo', 'gravar video', 'gravar vídeo', 'gravar um video', 'gravar um vídeo', 'colocar video', 'colocar vídeo', 'colocar um video', 'colocar um vídeo', 'enviar video', 'enviar vídeo', 'subir video', 'subir vídeo'],
    palavrasChave: []
  },
  {
    // Stories/novidades postadas ficam na fileira da página inicial
    arquivo: 'index.html?voz=stories',
    fala: 'Indo ver as novidades na página inicial...',
    excetoEm: {'=stories': ['index.html'], '=story': ['index.html'], '=storys': ['index.html'], '=estori': ['index.html'], '=estoris': ['index.html'], '=estorias': ['index.html'], '=historias': ['index.html'], '=novidades': ['index.html'], 'ver stories': ['index.html'], 'ver os stories': ['index.html'], 'ver story': ['index.html'], 'ver o story': ['index.html'], 'ver estori': ['index.html'], 'ver estoris': ['index.html'], 'ver as historias': ['index.html'], 'ver as novidades': ['index.html'], 'ver novidades': ['index.html'], 'stories publicados': ['index.html'], 'os stories': ['index.html'], 'novidades publicadas': ['index.html'], 'ver os status': ['index.html']},
    gatilhos: ['=stories', '=story', '=storys', '=estori', '=estoris', '=estorias', '=historias', '=novidades', 'ver stories', 'ver os stories', 'ver story', 'ver o story', 'ver estori', 'ver estoris', 'ver as historias', 'ver as novidades', 'ver novidades', 'stories publicados', 'os stories', 'novidades publicadas', 'ver os status'],
    palavrasChave: []
  },
  {
    // "Indique e ganhe": o link de indicação fica na página inicial
    arquivo: 'index.html?voz=indique',
    fala: 'Vou abrir o indique e ganhe na página inicial...',
    excetoEm: {'indique e ganhe': ['index.html'], 'indica e ganha': ['index.html'], 'indique ganhe': ['index.html'], 'link de indicacao': ['index.html'], 'meu link de indicacao': ['index.html'], 'indicar o guiazap': ['index.html'], 'indicar empresa': ['index.html'], 'indicar uma empresa': ['index.html'], 'indicacao': ['index.html'] },
    gatilhos: ['indique e ganhe', 'indica e ganha', 'indique ganhe', 'link de indicacao', 'meu link de indicacao', 'indicar o guiazap', 'indicar empresa', 'indicar uma empresa', 'indicacao'],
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
    arquivo: 'agro-mapa.html',
    fala: 'Abrindo o mapa da fazenda...',
    gatilhos: ['=mapa', 'mapa da fazenda', 'mapa da propriedade', 'mapa do sitio', 'mapa do sítio', 'mapa dos talhoes', 'mapa dos talhões', 'desenhar a fazenda', 'demarcar a area', 'demarcar a área', 'demarcar a fazenda', 'dividir os talhoes', 'dividir os talhões'],
    palavrasChave: ['mapa da fazenda', 'mapa da propriedade', 'demarcar']
  },
  {
    arquivo: 'mercado-atacado.html',
    fala: 'Indo pro Mercado Atacado...',
    gatilhos: ['=mercado atacado', '=atacado', 'mercado atacado', 'mercado de atacado', 'vender por atacado', 'comprar por atacado', 'ofertas de atacado'],
    palavrasChave: ['mercado atacado', 'atacado']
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
  // O celular escreve "guia zap" separado — junta pra bater com "guiazap"
  textoNormalizado = textoNormalizado.replace(/\bguia\s+zap\b/g, 'guiazap');
  // "voltar" sozinho = página anterior (no Papo, "voltar" dentro de uma
  // conversa fecha a conversa — lá isso é tratado pela própria página)
  if(paginaAtual !== 'chat.html' && pedeVoltarPaginaVoz(textoNormalizado)) return destinoVoltarPaginaVoz();

  // "Falar com o Zeca" em qualquer página: vai pra página do Zeca já
  // conversando por voz (a Vitrine e a página inicial abrem o Zeca ali
  // mesmo, antes de chegar aqui)
  if(paginaAtual !== 'zeca.html' && typeof pedeFalarComZeca === 'function'){
    const pedidoZeca = pedeFalarComZeca(textoNormalizado);
    if(pedidoZeca){
      try{ localStorage.setItem('abrir_zeca_por_voz', JSON.stringify({ pergunta: pedidoZeca.pergunta || '', voltarPara: paginaAtual || 'index.html' })); } catch(e){}
      return { url: 'zeca.html', fala: 'Chamando o Zeca...' };
    }
  }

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


// ---------- TOCOU NUM LINK COM O MODO VOZ LIGADO ----------
// Se a pessoa está com o modo voz ligado e toca num link do próprio GuiaZap
// (ex: "📦 Pedidos recebidos"), a próxima página continua com a voz ligada,
// falando direto, igual quando o pedido é feito falando.
(function(){
  function _modoVozVisivelNaTela(){
    const paineis = document.querySelectorAll('[id^="painel-modo-voz"], [id^="painel-voz"]');
    for(const p of paineis){
      if(p.style.display && p.style.display !== 'none') return true;
      if(!p.style.display && p.offsetParent !== null) return true;
    }
    return false;
  }
  document.addEventListener('click', function(ev){
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if(!a) return;
    const href = a.getAttribute('href') || '';
    if(!href || /^(#|javascript:|mailto:|tel:|whatsapp:|sms:)/i.test(href)) return;
    if(/^https?:/i.test(href) && a.host !== location.host) return;
    if(a.target === '_blank') return;
    if(!_modoVozVisivelNaTela()) return;
    try{
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      marcarRetomarModoVozDireto();
    } catch(e){}
  }, true);
})();


// ---------- FALAR COM O ZECA ----------
// "falar com o Zeca", "chama o Zeca", "oi Zeca, ...", "abrir o Zeca".
// Devolve null se não é com o Zeca; senão { pergunta } — a pergunta é o
// resto da frase (ex: "Zeca, cria uma imagem de um bolo"), ou '' se a
// pessoa só chamou ele.
function pedeFalarComZeca(textoNormalizado){
  const t = (textoNormalizado || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
  if(!/\bzeca\b/.test(t)) return null;
  const chamou = /\b(falar|fala|conversar|converso|chamar|chama|chame|abrir|abre|abra|quero|preciso|cade|ativar|ativa|liga|ligar|perguntar|pergunta|pede|pedir)\b.{0,20}\bzeca\b/.test(t) || /^(oi|ei|ola|e ai|alo|hey|opa)?\s*zeca\b/.test(t) || /\bzeca$/.test(t);
  if(!chamou) return null;
  const resto = t
    .replace(/\b((eu )?(quero|preciso|vou|queria|gostaria de) )?(falar|fala|conversar|chamar|chama|chame|abrir|abre|abra|ativar|ativa|liga|ligar|perguntar|pergunta|pedir|pede)?\s*(com |pro |pra |para |ao |a |o )?(o )?zeca\b/, ' ')
    .replace(/^(oi|ei|ola|e ai|alo|hey|opa)\b/, ' ')
    .replace(/\b(pra mim|por favor|ai|aqui)\s*$/, ' ')
    .replace(/\s+/g, ' ').trim();
  return { pergunta: resto.split(' ').filter(Boolean).length >= 2 ? resto : '' };
}

// Passa a conversa pro Zeca. Na página que tem o botão do Zeca, abre ele
// ali mesmo (pausando a voz da página e voltando quando a pessoa sair);
// nas outras, vai pra página do Zeca.
function entregarVozAoZeca(pedido, pararVozDaPagina, retomarVozDaPagina){
  if(typeof window.abrirZecaPorVoz === 'function' && document.getElementById('painel-zeca')){
    if(typeof pararVozDaPagina === 'function') pararVozDaPagina();
    setTimeout(() => {
      window.abrirZecaPorVoz({
        pergunta: pedido && pedido.pergunta,
        aoSair: function(){ if(typeof retomarVozDaPagina === 'function') retomarVozDaPagina(); }
      });
    }, 500);
    return true;
  }
  try{
    localStorage.setItem('abrir_zeca_por_voz', JSON.stringify({ pergunta: (pedido && pedido.pergunta) || '', voltarPara: location.pathname.split('/').pop() || 'index.html' }));
  } catch(e){}
  if(typeof pararVozDaPagina === 'function') pararVozDaPagina();
  window.location.href = 'zeca.html';
  return true;
}


// ---------- DENÚNCIA POR VOZ (genérico) ----------
// Pra quem não enxerga: lê os motivos do <select> numerados, pergunta se
// quer explicar, confirma e envia. Uso:
//   iniciarDenunciaVozGenerica({ nome, selectId, descricaoId, msgId, boxId, enviar, falar })
//   tratarDenunciaVozGenerica(transcricao) → true se a fala era pra isso
let _denunciaVozGen = null;

function _limparDenunciaVoz(x){
  return (x || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function _motivosDenunciaVozGen(cfg){
  const sel = document.getElementById(cfg.selectId);
  return sel ? Array.from(sel.options).filter(o => o.value).map(o => ({ valor: o.value, texto: o.textContent.trim() })) : [];
}
function iniciarDenunciaVozGenerica(cfg){
  const box = document.getElementById(cfg.boxId);
  if(box){ box.style.display = 'block'; if(box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  const motivos = _motivosDenunciaVozGen(cfg);
  _denunciaVozGen = Object.assign({}, cfg, { etapa: 'motivo' });
  cfg.falar('Denúncia de ' + cfg.nome + '. Qual o motivo? ' + motivos.map((m, i) => (i + 1) + ': ' + m.texto).join('. ') + '. Fala o número ou o motivo, ou "cancelar".');
}
async function tratarDenunciaVozGenerica(transcricao){
  const est = _denunciaVozGen;
  if(!est) return false;
  const t = _limparDenunciaVoz(transcricao);
  const fechar = () => { const b = document.getElementById(est.boxId); if(b) b.style.display = 'none'; };
  if(/^(cancelar|cancela|deixa|deixa pra la|desistir|esquece|nao quero mais)$/.test(t)){
    _denunciaVozGen = null; fechar(); est.falar('Tudo bem, cancelei a denúncia.'); return true;
  }
  if(est.etapa === 'motivo'){
    const motivos = _motivosDenunciaVozGen(est);
    if(/^(repete|repetir|quais|quais sao|de novo|nao entendi)/.test(t)){
      est.falar('Os motivos são: ' + motivos.map((m, i) => (i + 1) + ': ' + m.texto).join('. ') + '.'); return true;
    }
    const ord = { um: 1, primeiro: 1, dois: 2, segundo: 2, tres: 3, terceiro: 3, quatro: 4, quarto: 4, cinco: 5, quinto: 5, seis: 6, sexto: 6 };
    const dig = t.match(/\b(\d)\b/);
    let n = dig ? parseInt(dig[1], 10) : null;
    if(!n) for(const w of t.split(' ')){ if(ord[w]){ n = ord[w]; break; } }
    let escolhido = n && motivos[n - 1] ? motivos[n - 1] : null;
    if(!escolhido){
      const pares = [[/golpe|fraude|engan(ou|aram)/, /golpe|fraude/], [/falso|fake|nao existe/, /falso/], [/ofensiv|palavrao|racis|preconceit|pornogra|violen/, /ofensiv/], [/categoria|lugar errado/, /categoria/], [/preco|valor|caro/, /preco/], [/foto|descri|enganos/, /enganos|foto/], [/outro|outra coisa|nenhum desses/, /outro/]];
      for(const [fala, mot] of pares){ if(fala.test(t)){ escolhido = motivos.find(x => mot.test(_limparDenunciaVoz(x.texto))); if(escolhido) break; } }
    }
    if(!escolhido){ est.falar('Não entendi o motivo. Fala o número de 1 a ' + motivos.length + ', ou "repete".'); return true; }
    document.getElementById(est.selectId).value = escolhido.valor;
    est.motivo = escolhido.texto; est.etapa = 'descricao';
    est.falar('Motivo: ' + escolhido.texto + '. Quer explicar o que aconteceu? Fala agora, ou "pular".');
    return true;
  }
  if(est.etapa === 'descricao'){
    const campo = document.getElementById(est.descricaoId);
    if(campo) campo.value = /^(pular|pula|nao|nao precisa|sem descricao|nada|so isso)$/.test(t) ? '' : transcricao.trim();
    est.etapa = 'confirmar';
    est.falar('Vou denunciar ' + est.nome + ' por: ' + est.motivo + (campo && campo.value ? ', dizendo: ' + campo.value : '') + '. Posso enviar? Fala sim ou não.');
    return true;
  }
  if(est.etapa === 'confirmar'){
    if(/^(sim|pode|envia|enviar|manda|confirmo|isso|ok|beleza)\b/.test(t)){
      _denunciaVozGen = null;
      await est.enviar();
      const msg = document.getElementById(est.msgId);
      est.falar(msg && /erro/.test(msg.textContent) ? 'Não consegui enviar a denúncia agora. Tenta de novo daqui a pouco.' : 'Denúncia enviada. Obrigado por ajudar a manter o GuiaZap seguro.');
      return true;
    }
    if(/^nao\b/.test(t)){ _denunciaVozGen = null; fechar(); est.falar('Ok, não enviei a denúncia.'); return true; }
    est.falar('Fala "sim" pra enviar a denúncia, ou "não" pra cancelar.');
    return true;
  }
  return false;
}


// ---------- AVALIAÇÃO POR VOZ (genérico) ----------
// "De 1 a 5, que nota você dá?" → comentário opcional → confirmar → envia.
//   iniciarAvaliacaoVozGenerica({ nome, boxId, comentarioId, msgId, selecionarNota(n), enviar(), falar(t) }, notaJaFalada?)
//   tratarAvaliacaoVozGenerica(transcricao) → true se a fala era pra isso
// Se a pessoa abriu a avaliação tocando e fala "cinco estrelas", a página
// pode ensinar onde está a caixinha aberta em window._acharAvaliacaoAbertaVoz.
let _avaliacaoVozGen = null;

function _notaFaladaVoz(t){
  const m = t.match(/\b([1-5])\b/);
  if(m) return parseInt(m[1], 10);
  const n = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5 };
  for(const w of t.split(' ')){ if(n[w]) return n[w]; }
  if(/\b(excelente|perfeito|maravilhos|otimo|otima|nota maxima|nota dez|top)\b/.test(t)) return 5;
  if(/\b(muito bom|muito boa|gostei muito)\b/.test(t)) return 4;
  if(/\b(pessimo|pessima|horrivel|terrivel)\b/.test(t)) return 1;
  return null;
}

function iniciarAvaliacaoVozGenerica(cfg, notaJaFalada){
  const box = document.getElementById(cfg.boxId);
  if(box){ box.style.display = 'block'; if(box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  _avaliacaoVozGen = Object.assign({}, cfg, { etapa: 'nota' });
  if(notaJaFalada) return _registrarNotaAvaliacaoVoz(notaJaFalada);
  cfg.falar('Avaliação de ' + cfg.nome + '. De 1 a 5 estrelas, que nota você dá? 5 é ótimo e 1 é muito ruim.');
}

function _registrarNotaAvaliacaoVoz(nota){
  const est = _avaliacaoVozGen;
  est.selecionarNota(nota);
  est.nota = nota;
  est.etapa = 'comentario';
  est.falar(nota + (nota === 1 ? ' estrela' : ' estrelas') + '. Quer deixar um comentário? Fala agora, ou "pular".');
}

async function tratarAvaliacaoVozGenerica(transcricao){
  const t = _limparDenunciaVoz(transcricao);
  if(!_avaliacaoVozGen){
    // Abriu a avaliação tocando e falou a nota ("cinco estrelas")
    if(!/(estrela|nota|avali)/.test(t) || typeof window._acharAvaliacaoAbertaVoz !== 'function') return false;
    const cfg = window._acharAvaliacaoAbertaVoz();
    if(!cfg) return false;
    iniciarAvaliacaoVozGenerica(cfg, _notaFaladaVoz(t));
    return true;
  }
  const est = _avaliacaoVozGen;
  if(/^(cancelar|cancela|deixa|deixa pra la|desistir|esquece|nao quero mais)$/.test(t)){
    _avaliacaoVozGen = null;
    const b = document.getElementById(est.boxId); if(b) b.style.display = 'none';
    est.falar('Tudo bem, cancelei a avaliação.');
    return true;
  }
  if(est.etapa === 'nota'){
    const nota = _notaFaladaVoz(t);
    if(!nota){ est.falar('Não entendi a nota. Fala um número de 1 a 5.'); return true; }
    _registrarNotaAvaliacaoVoz(nota);
    return true;
  }
  if(est.etapa === 'comentario'){
    const campo = document.getElementById(est.comentarioId);
    if(campo) campo.value = /^(pular|pula|nao|nao precisa|sem comentario|nada|so isso|nenhum)$/.test(t) ? '' : transcricao.trim();
    est.etapa = 'confirmar';
    est.falar('Vou mandar ' + est.nota + (est.nota === 1 ? ' estrela' : ' estrelas') + ' pra ' + est.nome + (campo && campo.value ? ', com o comentário: ' + campo.value : '') + '. Posso enviar? Fala sim ou não.');
    return true;
  }
  if(est.etapa === 'confirmar'){
    if(/^(sim|pode|envia|enviar|manda|confirmo|isso|ok|beleza)\b/.test(t)){
      _avaliacaoVozGen = null;
      await est.enviar();
      const msg = document.getElementById(est.msgId);
      const txt = msg ? msg.textContent : '';
      est.falar(/erro/.test(txt) ? 'Não consegui enviar a avaliação agora. Tenta de novo daqui a pouco.' : (/ja avaliou|já avaliou/.test(txt) ? 'Você já avaliou isso nesse aparelho.' : 'Avaliação enviada. Obrigado!'));
      return true;
    }
    if(/^nao\b/.test(t)){ _avaliacaoVozGen = null; const b = document.getElementById(est.boxId); if(b) b.style.display = 'none'; est.falar('Ok, não enviei a avaliação.'); return true; }
    est.falar('Fala "sim" pra enviar a avaliação, ou "não" pra cancelar.');
    return true;
  }
  return false;
}


// ---------- ZECA E PAPO: BOTÕES FLUTUANTES ARRASTÁVEIS ----------
// Os botões "✨ Zeca" e "💬 Papo" ficam por cima da tela e às vezes tampam
// o que a pessoa quer ver. Agora dá pra ARRASTAR cada um pra onde quiser
// (segura e arrasta); o lugar fica salvo nesse aparelho. Segurar parado
// por 1 segundo, sem arrastar, volta o botão pro lugar de origem.
(function(){
  const SELETORES = { '.btn-zeca-flutuante': 'pos_botao_zeca', '.btn-chat-flutuante': 'pos_botao_papo' };

  function avisoRapido(texto){
    let el = document.getElementById('aviso-botao-flutuante');
    if(!el){
      el = document.createElement('div');
      el.id = 'aviso-botao-flutuante';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;top:18px;transform:translateX(-50%);background:#1c1c2e;color:#fff;padding:9px 14px;border-radius:12px;font-size:0.85rem;z-index:100001;box-shadow:0 4px 16px rgba(0,0,0,.3);max-width:90vw;text-align:center;';
      document.body.appendChild(el);
    }
    el.textContent = texto;
    el.style.display = 'block';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.display = 'none'; }, 2600);
  }

  function aplicarPosicao(btn, pos){
    const w = window.innerWidth, h = window.innerHeight;
    const bw = btn.offsetWidth || 120, bh = btn.offsetHeight || 52;
    const x = Math.min(Math.max(4, pos.x * w), w - bw - 4);
    const y = Math.min(Math.max(4, pos.y * h), h - bh - 4);
    btn.style.left = x + 'px';
    btn.style.top = y + 'px';
    btn.style.right = 'auto';
    btn.style.bottom = 'auto';
  }

  function voltarOrigem(btn, chave){
    try{ localStorage.removeItem(chave); } catch(e){}
    btn.style.left = btn.style.top = btn.style.right = btn.style.bottom = '';
  }

  function prepararBotao(btn, chave){
    if(btn._arrastavel) return;
    btn._arrastavel = true;
    btn.style.touchAction = 'none';
    btn.title = (btn.title ? btn.title + ' — ' : '') + 'segura e arrasta pra mudar de lugar';

    try{
      const salvo = JSON.parse(localStorage.getItem(chave) || 'null');
      if(salvo && typeof salvo.x === 'number') aplicarPosicao(btn, salvo);
    } catch(e){}

    let inicio = null, arrastou = false, timerSegurar = null;

    btn.addEventListener('pointerdown', ev => {
      if(ev.button !== undefined && ev.button !== 0) return;
      const r = btn.getBoundingClientRect();
      inicio = { px: ev.clientX, py: ev.clientY, dx: ev.clientX - r.left, dy: ev.clientY - r.top };
      arrastou = false;
      try{ btn.setPointerCapture(ev.pointerId); } catch(e){}
      clearTimeout(timerSegurar);
      timerSegurar = setTimeout(() => {
        if(inicio && !arrastou){
          voltarOrigem(btn, chave);
          arrastou = true; // não abre o Zeca/Papo nesse toque
          avisoRapido('Botão de volta no lugar de origem');
          if(navigator.vibrate) try{ navigator.vibrate(30); } catch(e){}
        }
      }, 1000);
    });

    btn.addEventListener('pointermove', ev => {
      if(!inicio) return;
      if(!arrastou && Math.hypot(ev.clientX - inicio.px, ev.clientY - inicio.py) < 10) return;
      if(!arrastou){ arrastou = true; clearTimeout(timerSegurar); }
      ev.preventDefault();
      const w = window.innerWidth, h = window.innerHeight;
      aplicarPosicao(btn, { x: (ev.clientX - inicio.dx) / w, y: (ev.clientY - inicio.dy) / h });
    });

    const terminar = () => {
      clearTimeout(timerSegurar);
      if(inicio && arrastou && btn.style.left){
        const w = window.innerWidth, h = window.innerHeight;
        try{ localStorage.setItem(chave, JSON.stringify({ x: parseFloat(btn.style.left) / w, y: parseFloat(btn.style.top) / h })); } catch(e){}
      }
      inicio = null;
    };
    btn.addEventListener('pointerup', terminar);
    btn.addEventListener('pointercancel', terminar);

    // Arrastou ou segurou: esse toque não conta como clique
    btn.addEventListener('click', ev => {
      if(arrastou){ ev.preventDefault(); ev.stopImmediatePropagation(); arrastou = false; }
    }, true);
  }

  function prepararTodos(){
    Object.keys(SELETORES).forEach(sel => {
      document.querySelectorAll(sel).forEach(btn => prepararBotao(btn, SELETORES[sel]));
    });
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', prepararTodos);
  else prepararTodos();
  window.addEventListener('load', prepararTodos);
  // Girou a tela / mudou o tamanho: mantém o botão dentro da tela
  window.addEventListener('resize', () => {
    Object.keys(SELETORES).forEach(sel => {
      document.querySelectorAll(sel).forEach(btn => {
        try{
          const salvo = JSON.parse(localStorage.getItem(SELETORES[sel]) || 'null');
          if(salvo) aplicarPosicao(btn, salvo);
        } catch(e){}
      });
    });
  });
})();


// ---------- WHATSAPP: MANDAR PRA UM NÚMERO OU ESCOLHER NA LISTA ----------
// O site não consegue mexer dentro do WhatsApp (escolher o contato lá é
// com a pessoa). Por isso, pelo modo voz, primeiro pergunta o número: com o
// número, abre direto a conversa certa já com a mensagem escrita. Sem
// número, abre a lista "Enviar para..." do próprio WhatsApp.
function numeroWhatsappFalado(texto){
  let d = (texto || '').replace(/\D/g, '');
  if(d.startsWith('55') && d.length >= 12) d = d.slice(2);
  if(d.startsWith('0')) d = d.replace(/^0+/, '');
  return (d.length === 10 || d.length === 11) ? d : null;
}
// Abre a CONVERSA com o número direto no app do WhatsApp, mesmo que o
// número não esteja salvo nos contatos. O link "wa.me" no Android abria
// uma página do WhatsApp no navegador e, depois do "Abrir app", às vezes
// caía na tela de procurar conversa.
function urlWhatsappConversa(numeroComDdi, texto){
  const num = String(numeroComDdi || '').replace(/\D/g, '');
  const txt = texto ? encodeURIComponent(texto) : '';
  const web = 'https://wa.me/' + num + (txt ? '?text=' + txt : '');
  if(!/Android/i.test(navigator.userAgent)) return web;
  if(!num) return 'whatsapp://send' + (txt ? '?text=' + txt : '');
  return 'intent://send/?phone=' + num + (txt ? '&text=' + txt : '') + '#Intent;scheme=whatsapp;S.browser_fallback_url=' + encodeURIComponent(web) + ';end';
}

// Converte um link wa.me / api.whatsapp.com no jeito que abre direto no app
function _converterLinkWhatsapp(href){
  try{
    const u = new URL(href, location.href);
    let num = '', texto = u.searchParams.get('text') || '';
    if(/(^|\.)wa\.me$/.test(u.hostname)) num = u.pathname.replace(/\D/g, '');
    else if(/api\.whatsapp\.com$|web\.whatsapp\.com$/.test(u.hostname)) num = (u.searchParams.get('phone') || '').replace(/\D/g, '');
    else return null;
    return urlWhatsappConversa(num, texto);
  } catch(e){ return null; }
}

if(typeof window !== 'undefined' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent) && !window.__whatsDiretoGuiaZap){
  window.__whatsDiretoGuiaZap = true;
  // Toques em botões/links de WhatsApp
  document.addEventListener('click', function(e){
    const a = e.target && e.target.closest && e.target.closest('a[href*="wa.me/"], a[href*="api.whatsapp.com/send"]');
    if(!a) return;
    const novo = _converterLinkWhatsapp(a.getAttribute('href'));
    if(!novo) return;
    e.preventDefault();
    e.stopPropagation();
    window.location.href = novo;
  }, true);
  // window.open('https://wa.me/...') usado em alguns botões
  const _abrirOriginal = window.open;
  window.open = function(url){
    const novo = typeof url === 'string' ? _converterLinkWhatsapp(url) : null;
    if(novo){ abrirWhatsappGuiaZap(novo); return null; }
    return _abrirOriginal.apply(window, arguments);
  };
}

// Abre o WhatsApp a partir da VOZ. Sem um toque na tela, o celular às
// vezes não deixa um site abrir outro app (ou abre só a página do
// WhatsApp no navegador). Então: tenta abrir; se em 1,5s a página ainda
// estiver na frente, cobre a tela com um botão gigante e pede um toque.
function abrirWhatsappGuiaZap(url){
  const destino = _converterLinkWhatsapp(url) || url;
  // Sem toque na tela, o "intent://" do Android desiste do app e cai no
  // link reserva (a página do WhatsApp no navegador, com "Abrir app").
  // Então a tentativa automática usa "whatsapp://", que não tem reserva:
  // se não abrir, a página continua aqui e aparece o botão grande pra tocar.
  let automatico = destino;
  if(/Android/i.test(navigator.userAgent)){
    const mi = String(destino).match(/^intent:\/\/send\/\?([^#]*)#Intent/);
    if(mi) automatico = 'whatsapp://send?' + mi[1];
    else {
      try{
        const u = new URL(destino, location.href);
        if(/(^|\.)wa\.me$/.test(u.hostname) || /api\.whatsapp\.com$/.test(u.hostname)){
          const num = /(^|\.)wa\.me$/.test(u.hostname) ? u.pathname.replace(/\D/g, '') : (u.searchParams.get('phone') || '').replace(/\D/g, '');
          const txt = u.searchParams.get('text') || '';
          automatico = 'whatsapp://send?' + (num ? 'phone=' + num + (txt ? '&' : '') : '') + (txt ? 'text=' + encodeURIComponent(txt) : '');
        }
      }catch(e){}
    }
  }
  try{ window.location.href = automatico; } catch(e){}
  setTimeout(() => {
    if(document.visibilityState !== 'visible' || document.getElementById('tela-abrir-whatsapp')) return;
    const tela = document.createElement('a');
    tela.id = 'tela-abrir-whatsapp';
    tela.href = destino;
    tela.setAttribute('role', 'button');
    tela.setAttribute('aria-label', 'Toque pra abrir o WhatsApp');
    tela.style.cssText = 'position:fixed; inset:0; z-index:2147483600; background:rgba(18,140,74,0.96); color:#fff; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; font-size:1.6rem; font-weight:800; padding:24px; text-decoration:none;';
    tela.innerHTML = '<div style="font-size:5rem;">💬</div><div>Toque em qualquer lugar<br>pra abrir o WhatsApp</div><div style="font-size:1rem; font-weight:500; margin-top:18px; opacity:.85;">ou espere 15 segundos pra cancelar</div>';
    tela.addEventListener('click', () => { setTimeout(() => tela.remove(), 500); });
    document.body.appendChild(tela);
    setTimeout(() => { if(tela.parentNode) tela.remove(); }, 15000);
    try{
      const u = new SpeechSynthesisUtterance('Toca uma vez em qualquer lugar da tela pra abrir o WhatsApp.');
      u.lang = 'pt-BR';
      window.speechSynthesis.speak(u);
    } catch(e){}
  }, 1500);
}
window.abrirWhatsappGuiaZap = abrirWhatsappGuiaZap;

function urlWhatsappCompartilhar(mensagem, numero){
  const txt = encodeURIComponent(mensagem);
  if(numero) return urlWhatsappConversa('55' + String(numero).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''), mensagem);
  // No Android, "whatsapp://send" abre direto a lista "Enviar para..."
  if(/Android/i.test(navigator.userAgent)) return 'whatsapp://send?text=' + txt;
  return 'https://api.whatsapp.com/send?text=' + txt;
}


// ---------- "VOLTAR" EM QUALQUER PÁGINA ----------
// "voltar", "volta", "página anterior", "voltar pra trás": volta pra página
// de onde a pessoa veio (do próprio GuiaZap); se não tiver, vai pra inicial.
function pedeVoltarPaginaVoz(texto){
  const t = (texto || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[.,!?]/g, '').replace(/\s+/g, ' ').trim();
  return /^(voltar|volta|volte|voltar pagina|volta pagina|pagina anterior|voltar a pagina anterior|volta a pagina anterior|voltar pra tras|volta pra tras|voltar para tras|voltar uma pagina|volta uma pagina|voltar de onde eu vim|voltar pra pagina anterior|voltar para a pagina anterior)$/.test(t);
}
function destinoVoltarPaginaVoz(){
  let url = 'index.html';
  try{
    if(document.referrer){
      const r = new URL(document.referrer);
      if(r.origin === location.origin && r.pathname !== location.pathname) url = r.pathname.replace(/^\//, '') + (/[?&]voz=/.test(r.search) ? '' : r.search); // sem refazer pedidos de voz (?voz=...)
    }
  } catch(e){}
  if(!url || url === '/') url = 'index.html';
  return { url, fala: 'Voltando...' };
}


// ---------- MODO SOMENTE VOZ (bloqueia toque) — escolha salva ----------
// Vale pra página inicial e Vitrine juntas (antes cada uma tinha a sua, e
// ativar numa não valia na outra). Só sai com "desativar modo somente voz"
// + PIN; sair do app ou a voz parar não desliga mais.
function modoSomenteVozSalvo(){
  return localStorage.getItem('modo_somente_voz_ativo') === '1'
    || localStorage.getItem('modo_somente_voz_ativo_vitrine') === '1'
    || localStorage.getItem('modo_somente_voz_ativo_index') === '1';
}
function salvarModoSomenteVoz(ligado){
  ['modo_somente_voz_ativo', 'modo_somente_voz_ativo_vitrine', 'modo_somente_voz_ativo_index'].forEach(k => {
    if(ligado) localStorage.setItem(k, '1'); else localStorage.removeItem(k);
  });
}

// ---------- VELOCIDADE DA VOZ (todas as páginas) ----------
// A voz do GuiaZap fala em 1,5x por padrão (antes era 1x — lento demais pra
// quem usa o modo voz o tempo todo). A pessoa pode mudar falando, em
// qualquer tela: "fala mais rápido", "fala mais devagar", "velocidade
// normal" ou "velocidade 2". Fica guardado neste aparelho.
// Funciona sem mexer em cada página: ajusta toda fala do speechSynthesis e
// pega o comando direto do reconhecimento de voz, antes da página.
(function(){
  if(window.__velocidadeVozGuiaZap) return;
  window.__velocidadeVozGuiaZap = true;
  const CHAVE = 'velocidade_voz_guiazap';
  const PADRAO = 1.5, MIN = 0.75, MAX = 2.5;

  function velocidadeVozGuiaZap(){
    try{
      const v = parseFloat(localStorage.getItem(CHAVE));
      if(isFinite(v) && v >= MIN && v <= MAX) return v;
    } catch(_){}
    return PADRAO;
  }
  function salvarVelocidade(v){
    v = Math.round(Math.min(MAX, Math.max(MIN, v)) * 100) / 100;
    try{ localStorage.setItem(CHAVE, String(v)); } catch(_){}
    return v;
  }
  window.velocidadeVozGuiaZap = velocidadeVozGuiaZap;
  window.definirVelocidadeVozGuiaZap = salvarVelocidade;

  // 1) Toda fala sai na velocidade escolhida. Fala que a página deixou
  //    mais lenta de propósito (ex: ditar um código número por número)
  //    continua proporcionalmente mais lenta.
  if(window.speechSynthesis && window.SpeechSynthesisUtterance){
    try{
      const original = window.speechSynthesis.speak.bind(window.speechSynthesis);
      window.speechSynthesis.speak = function(u){
        try{
          // guarda o que o app falou, pra não obedecer ao próprio eco
          if(u && u.text){
            window.__ultimaFalaGuiaZap = { texto: String(u.text), fim: Date.now() + 60000 };
            // guarda também o que dá pra repetir quando a pessoa fala "repete"
            // (confirmações do próprio sistema, tipo "Ok, assim", não contam)
            if(!u.__naoRepetir && String(u.text).trim().length >= 4) window.__falaParaRepetirGuiaZap = String(u.text);
            const marcarFim = () => { if(window.__ultimaFalaGuiaZap) window.__ultimaFalaGuiaZap.fim = Date.now(); };
            if(u.addEventListener){ u.addEventListener('end', marcarFim); u.addEventListener('error', marcarFim); }
          }
        } catch(_){}
        try{
          if(u && !u.__velocidadeAplicada){
            u.__velocidadeAplicada = true;
            const v = velocidadeVozGuiaZap();
            const r = typeof u.rate === 'number' ? u.rate : 1;
            u.rate = r < 0.95 ? Math.max(0.5, r * v) : v;
          }
        } catch(_){}
        return original(u);
      };
    } catch(_){}
  }

  // 2) Comando de velocidade falado
  function _norm(t){ return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ,.]/g, ' ').replace(/\s+/g, ' ').trim(); }
  const _ALVO = '(fala|falar|fale|falando|le|ler|leia|lendo|voz|velocidade|narra|narrando)';
  function comandoVelocidade(texto){
    const t = _norm(texto);
    if(!t || t.split(' ').length > 8) return null;
    if(new RegExp('^(velocidade|voz) normal$|' + _ALVO + '.*\\b(normal|velocidade normal)\\b').test(t) && /normal/.test(t)) return { valor: 1 };
    const mNum = t.match(/^(velocidade|voz)( em| no| pra| para)? ([0-9]+(?:[.,][0-9]+)?|um e meio|um|dois|dois e meio|meio)( vezes| x)?$/);
    if(mNum){
      const mapa = { 'um': 1, 'um e meio': 1.5, 'dois': 2, 'dois e meio': 2.5, 'meio': 0.75 };
      const v = mapa[mNum[3]] !== undefined ? mapa[mNum[3]] : parseFloat(mNum[3].replace(',', '.'));
      if(isFinite(v)) return { valor: v };
    }
    const rapido = /\b(mais rapido|mais depressa|acelera|acelerar|mais ligeiro)\b/.test(t);
    const devagar = /\b(mais devagar|mais lento|mais devagarinho|diminui a velocidade|reduz a velocidade)\b/.test(t);
    if(!rapido && !devagar) return null;
    const soComando = /^(mais rapido|mais depressa|mais devagar|mais lento)$/.test(t);
    if(!soComando && !new RegExp('\\b' + _ALVO + '\\b').test(t)) return null;
    return { passo: rapido ? 0.25 : -0.25 };
  }
  window.comandoVelocidadeVozGuiaZap = comandoVelocidade;

  // O microfone às vezes pega a voz do próprio app (ex: "fala o nome de um
  // contato, ou 'bloqueados' pra ver essa lista") e a página obedecia como
  // se fosse a pessoa. Descarta o que for quase igual ao que o app acabou
  // de falar. Respostas curtas ("sim", "dois") nunca são descartadas.
  function ehEcoDaPropriaVoz(ouvido){
    try{
      const f = window.__ultimaFalaGuiaZap;
      if(!f || !ouvido) return false;
      const agora = Date.now();
      const falandoAgora = window.speechSynthesis && window.speechSynthesis.speaking;
      if(!falandoAgora && agora - f.fim > 4000) return false;
      const limpa = x => ' ' + _norm(x).replace(/[.,]/g, ' ').replace(/\bpara\b/g, 'pra').replace(/\s+/g, ' ').trim() + ' ';
      const pal = limpa(ouvido).trim().split(' ').filter(w => w.length > 1);
      if(pal.length < 5) return false;
      const falado = limpa(f.texto);
      const iguais = pal.filter(w => falado.includes(' ' + w + ' ')).length;
      const prop = iguais / pal.length;
      return pal.length >= 8 ? prop >= 0.8 : prop >= 0.95;
    } catch(_){ return false; }
  }
  window.ehEcoDaPropriaVozGuiaZap = ehEcoDaPropriaVoz;

  let _ultimaTroca = 0;
  function aplicarComando(cmd){
    // evita repetir se o microfone ouvir a própria confirmação
    if(Date.now() - _ultimaTroca < 2500) return true;
    _ultimaTroca = Date.now();
    const atual = velocidadeVozGuiaZap();
    const nova = salvarVelocidade(cmd.valor !== undefined ? cmd.valor : atual + cmd.passo);
    const limite = cmd.passo > 0 && nova >= MAX ? ' Essa é a mais rápida.' : (cmd.passo < 0 && nova <= MIN ? ' Essa é a mais lenta.' : '');
    try{
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance('Ok, assim.' + limite + ' Pode continuar.');
      u.lang = 'pt-BR';
      u.__naoRepetir = true;
      window.speechSynthesis.speak(u);
    } catch(_){}
    return true;
  }

  // 3) "Repete" / "repita" em qualquer tela: fala de novo a última coisa
  //    que o app disse, sem a página tratar como comando (antes caía em
  //    "não entendi"). Só vale quando a pessoa fala SÓ isso — "de novo"
  //    sozinho fica de fora porque em algumas telas quer dizer "refazer".
  const _RE_REPETIR = /^(?:(?:pode|podia|poderia|da pra|consegue|por favor) )?(?:repita|repete|repetir|repeti|repite|repetia)(?: (?:ai|de novo|novamente|outra vez|por favor|pra mim|isso|ai pra mim|o que (?:voce|vc) (?:disse|falou)|a ultima|a pergunta))*$|^(?:fala|fale|diz|diga|le|leia)(?: isso)? (?:de novo|outra vez|novamente)(?: por favor)?$|^o que (?:voce|vc) (?:disse|falou)$|^nao (?:ouvi|escutei)(?: direito)?$/;
  function pedeRepetir(texto){
    const t = _norm(texto).replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
    return !!t && _RE_REPETIR.test(t);
  }
  window.pedeRepetirVozGuiaZap = pedeRepetir;

  let _ultimaRepeticao = 0;
  function repetirUltimaFala(){
    if(Date.now() - _ultimaRepeticao < 1500) return; // o microfone ouviu duas vezes
    _ultimaRepeticao = Date.now();
    const texto = window.__falaParaRepetirGuiaZap;
    try{
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(texto || 'Ainda não falei nada pra repetir.');
      u.lang = 'pt-BR';
      if(!texto) u.__naoRepetir = true;
      window.speechSynthesis.speak(u);
    } catch(_){}
  }

  // Embrulha o reconhecimento de voz: se a fala for comando de
  // velocidade ou "repete", trata aqui e a página nem recebe
  const Orig = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(Orig && !Orig.__comVelocidade){
    try{
      const desc = Object.getOwnPropertyDescriptor(Orig.prototype, 'onresult');
      class ReconhecimentoGuiaZap extends Orig {
        set onresult(fn){
          const envolvido = typeof fn === 'function' ? function(ev){
            try{
              const ult = ev && ev.results && ev.results[ev.results.length - 1];
              if(ult && ult.isFinal){
                if(ehEcoDaPropriaVoz(ult[0] && ult[0].transcript)) return; // o microfone ouviu o próprio app falando
                const cmd = comandoVelocidade(ult[0] && ult[0].transcript);
                if(cmd){ aplicarComando(cmd); return; }
                if(pedeRepetir(ult[0] && ult[0].transcript)){ repetirUltimaFala(); return; }
              }
            } catch(_){}
            return fn.call(this, ev);
          } : fn;
          if(desc && desc.set) desc.set.call(this, envolvido);
        }
        get onresult(){ return desc && desc.get ? desc.get.call(this) : null; }
      }
      ReconhecimentoGuiaZap.__comVelocidade = true;
      if(window.SpeechRecognition) window.SpeechRecognition = ReconhecimentoGuiaZap;
      if(window.webkitSpeechRecognition) window.webkitSpeechRecognition = ReconhecimentoGuiaZap;
    } catch(_){}
  }
})();


// ---------- MODO SOMENTE VOZ: DEIXA CLARO QUE O TOQUE ESTÁ BLOQUEADO ----------
// Com o modo somente voz ligado, uma camada quase invisível cobre a tela
// (inclusive o ✕ do painel de voz). A pessoa tocava no ✕ ou fora e nada
// acontecia, sem saber por quê. Agora: aparece uma faixa avisando, o botão
// do painel mostra que está ligado, e tocar no ✕ ou em qualquer lugar fala
// como sair ("desativar modo somente voz" + PIN). O bloqueio continua — é
// de propósito, pra ninguém mexer no celular de quem usa só a voz.
(function(){
  const PARES = [
    { overlay: 'overlay-modo-somente-voz-index', painel: 'painel-modo-voz-index', botao: 'btn-toggle-somente-voz-index' },
    { overlay: 'overlay-modo-somente-voz-vitrine', painel: 'painel-modo-voz-vitrine', botao: 'btn-toggle-somente-voz-vitrine' }
  ];
  const DICA = 'O toque está bloqueado porque o modo somente voz está ligado. Pra sair, fala "desativar modo somente voz" e depois o seu PIN.';
  let ultimaDica = 0;
  function falarDica(){
    if(Date.now() - ultimaDica < 5000) return;
    ultimaDica = Date.now();
    try{
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(DICA);
      u.lang = 'pt-BR';
      window.speechSynthesis.speak(u);
    } catch(e){}
  }
  function visivel(el){ return !!el && el.style.display !== 'none' && getComputedStyle(el).display !== 'none'; }

  function preparar(par){
    const ov = document.getElementById(par.overlay);
    const painel = document.getElementById(par.painel);
    if(!ov || ov._avisoPreparado) return;
    ov._avisoPreparado = true;

    const faixa = document.createElement('div');
    faixa.setAttribute('role', 'status');
    faixa.style.cssText = 'position:fixed; top:8px; left:50%; transform:translateX(-50%); background:#1c1c2e; color:#fff; padding:8px 14px; border-radius:12px; font-size:0.82rem; font-weight:700; max-width:92vw; text-align:center; box-shadow:0 4px 16px rgba(0,0,0,.35); pointer-events:none;';
    faixa.textContent = '🔒 Modo somente voz ligado — toque bloqueado. Pra sair, fala "desativar modo somente voz".';
    ov.appendChild(faixa);
    ov.addEventListener('click', falarDica);

    if(painel){
      // O painel fica por cima da camada, pra o ✕ responder com a dica
      painel.style.zIndex = '1700';
      painel.addEventListener('click', ev => {
        if(!visivel(ov)) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        falarDica();
      }, true);
    }

    const btn = document.getElementById(par.botao);
    const textoOriginal = btn ? btn.textContent : '';
    setInterval(() => {
      if(!btn) return;
      const ligado = visivel(ov);
      const novo = ligado ? '🔒 Modo somente voz LIGADO — fala "desativar modo somente voz" pra sair' : textoOriginal;
      if(btn.textContent !== novo) btn.textContent = novo;
    }, 1000);
  }

  function prepararTodos(){ PARES.forEach(preparar); }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', prepararTodos);
  else prepararTodos();
  window.addEventListener('load', prepararTodos);
})();