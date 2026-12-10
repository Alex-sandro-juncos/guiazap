let supabaseClientV;
let produtos = [];
let avaliacoesProdutosMap = {};

// ---------- FAVORITOS DE PRODUTO (salvos no navegador) ----------
let favoritosProdutos = new Set(JSON.parse(localStorage.getItem('favoritos_produtos') || '[]'));
let mostrandoSoFavoritosProdutos = false;

function toggleFavoritoProduto(id, event){
  if(event) event.stopPropagation();
  if(favoritosProdutos.has(id)) favoritosProdutos.delete(id);
  else favoritosProdutos.add(id);
  localStorage.setItem('favoritos_produtos', JSON.stringify([...favoritosProdutos]));
  const buscaTrazida = localStorage.getItem('guiazap_busca_vitrine');
  if(buscaTrazida){
    localStorage.removeItem('guiazap_busca_vitrine');
    produtoFiltroId = null;
    empresaFiltroId = null;
    const campo = document.getElementById('v-search');
    if(campo) campo.value = buscaTrazida;
  }
  renderProdutos();
}

function toggleFiltroFavoritosProdutos(){
  mostrandoSoFavoritosProdutos = !mostrandoSoFavoritosProdutos;
  const btn = document.getElementById('btn-favoritos-produtos');
  if(btn) btn.classList.toggle('ativo', mostrandoSoFavoritosProdutos);
  renderProdutos();
}
let meusCadastros = [];
let currentUserV = null;
let idadeConfirmada18 = sessionStorage.getItem('idadeConfirmada18') === '1';

function confirmarIdade18Mais(){
  idadeConfirmada18 = true;
  sessionStorage.setItem('idadeConfirmada18', '1');
  renderProdutos();
}
let seguindoEmpresasV = new Set();

async function loadSeguindoV(){
  if(!currentUserV){ seguindoEmpresasV = new Set(); return; }
  const { data, error } = await supabaseClientV.from('seguidores').select('profissional_id').eq('user_id', currentUserV.id);
  if(error){ console.error(error); return; }
  seguindoEmpresasV = new Set((data || []).map(s => s.profissional_id));
}

function initSupabaseV(){
  if(!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  supabaseClientV = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  // Se a pessoa trocar de conta (sair e entrar em outra) sem sair da página,
  // troca pro carrinho certo daquela conta — sem isso, o carrinho de uma
  // conta "vazava" pra outra no mesmo navegador
  supabaseClientV.auth.onAuthStateChange((event, session) => {
    const novoUserId = session ? session.user.id : null;
    const userIdAnterior = currentUserV ? currentUserV.id : null;
    if(novoUserId !== userIdAnterior){
      currentUserV = session ? session.user : null;
      carregarCarrinhoDoUsuarioAtual();
    }
  });

  return true;
}

async function initAuthV(){
  const { data: { session } } = await supabaseClientV.auth.getSession();
  currentUserV = session ? session.user : null;
  carregarCarrinhoDoUsuarioAtual();
  await loadSeguindoV();
  document.getElementById('v-add-btn').style.display = currentUserV ? 'inline-block' : 'none';
  document.getElementById('v-ver-meus-btn').style.display = 'none';

  if(currentUserV){
    const { data } = await supabaseClientV
      .from('profissionais')
      .select('id, name')
      .eq('user_id', currentUserV.id)
      .eq('status_pagamento', 'ativo')
      .eq('plano', 'vendas');
    meusCadastros = data || [];

    const sel = document.getElementById('p-profissional');
    sel.innerHTML = meusCadastros.map(c => `<option value="${c.id}">${escapeHtmlV(c.name)}</option>`).join('');

    if(meusCadastros.length === 0){
      document.getElementById('v-add-btn').style.display = 'none';
    } else {
      document.getElementById('v-ver-meus-btn').style.display = 'inline-block';
      document.getElementById('v-config-atendimento-btn').style.display = 'inline-block';
      document.getElementById('v-ia-cardapio-btn').style.display = 'inline-block';
      document.getElementById('v-massa-bot-btn').style.display = 'inline-block';
      document.getElementById('v-comando-voz-btn').style.display = 'inline-block';
      document.getElementById('v-importar-planilha-btn').style.display = 'inline-block';
      document.getElementById('v-sync-api-btn').style.display = 'inline-block';
      document.getElementById('v-ferramentas-ia-grupo').style.display = 'block';
      document.getElementById('v-ferramentas-integracao-grupo').style.display = 'block';
    }
  }
}

// Produto marcado como "Oferta da semana" no Gerenciar empresa (aba Oferta)
// — vale até a data em oferta_ate (7 dias a partir de quando marcou)
function produtoEmOfertaV(p){
  if(!(p && p.oferta_ate && new Date(p.oferta_ate).getTime() > Date.now())) return false;
  // Oferta com limite de unidades: acabou as unidades, acabou a oferta
  if(p.oferta_unidades && Number(p.oferta_vendidas || 0) >= Number(p.oferta_unidades)) return false;
  return true;
}
// Preço que vale agora: o da oferta (se tem preço de oferta e está valendo)
// ou o normal. O servidor confere isso de novo na hora do pedido.
function precoAtualV(p){
  if(produtoEmOfertaV(p) && Number(p.preco_oferta) > 0) return Number(p.preco_oferta).toFixed(2).replace('.', ',');
  return p ? p.preco : '';
}
function unidadesRestantesOfertaV(p){
  if(!produtoEmOfertaV(p) || !p.oferta_unidades || !(Number(p.preco_oferta) > 0)) return null;
  return Math.max(0, Number(p.oferta_unidades) - Number(p.oferta_vendidas || 0));
}

let empresaFiltroId = null;
let produtoFiltroId = null;

// ---------- CIDADE: busca mostra o que tem NA CIDADE da pessoa ----------
// (js/minha-cidade.js guarda a cidade no aparelho; aqui só filtra)
let _verTodasCidadesV = false;
let _estadoCidadeVozV = null; // { pendente: 'fala da busca' } | { viagem: {cidade, estado} }
function _cidadeAtivaV(){
  if(typeof GZCidade === 'undefined' || _verTodasCidadesV) return null;
  if(produtoFiltroId || empresaFiltroId || modoGerenciarVitrineAtivo) return null;
  return GZCidade.get();
}
function cidadesComProdutosV(){
  const mapa = {};
  (produtos || []).forEach(p => {
    const c = p.profissionais && p.profissionais.cidade;
    if(c && c.trim()){ const k = GZCidade.norm(c); mapa[k] = mapa[k] || { cidade: c.trim(), estado: (p.profissionais.estado || '').trim(), qtd: 0 }; mapa[k].qtd++; }
  });
  return Object.values(mapa).sort((a, b) => b.qtd - a.qtd);
}
function produtosDaCidadeV(){
  const c = _cidadeAtivaV();
  if(!c) return produtos || [];
  const locais = (produtos || []).filter(p => p.profissionais && GZCidade.mesma(p.profissionais.cidade, c.cidade));
  // Cidade ainda sem nenhuma empresa no GuiaZap: mostra tudo (e a barra avisa)
  return locais.length ? locais : (produtos || []);
}
function _cidadeSemProdutosV(){
  const c = _cidadeAtivaV();
  return !!c && !(produtos || []).some(p => p.profissionais && GZCidade.mesma(p.profissionais.cidade, c.cidade));
}
function _precisaPerguntarCidadeV(){
  return typeof GZCidade !== 'undefined' && !GZCidade.get() && !_verTodasCidadesV && !produtoFiltroId && !empresaFiltroId && !modoGerenciarVitrineAtivo && cidadesComProdutosV().length > 1;
}
function renderBarraCidadeV(viagem){
  const barra = document.getElementById('v-cidade-barra');
  if(!barra || typeof GZCidade === 'undefined') return;
  if(modoGerenciarVitrineAtivo || produtoFiltroId || empresaFiltroId){ barra.style.display = 'none'; return; }
  const c = GZCidade.get();
  const cidades = cidadesComProdutosV();
  const opcoes = cidades.map(x => `<option value="${escapeHtmlV(x.cidade)}|${escapeHtmlV(x.estado)}">${escapeHtmlV(x.cidade)}${x.estado ? ' – ' + escapeHtmlV(x.estado) : ''}</option>`).join('');
  const seletor = `<select onchange="escolherCidadeV(this.value)" aria-label="Escolher cidade" style="padding:6px 8px; border-radius:8px; border:1px solid #ccc; font-size:0.85rem; max-width:180px;">
      <option value="">Escolher cidade…</option>${opcoes}<option value="__todas">🇧🇷 Todas as cidades</option></select>`;
  barra.style.display = 'block';
  if(viagem){
    barra.innerHTML = `<div style="background:#fff8e1; border:1px solid #ffd54f; border-radius:12px; padding:10px 12px;">
      📍 Parece que você está em <b>${escapeHtmlV(viagem.cidade)}</b> agora.
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
        <button type="button" class="btn-add-produto" data-v="${escapeHtmlV(viagem.cidade + '|' + (viagem.estado || ''))}" onclick="escolherCidadeV(this.dataset.v)">Ver o que tem aqui</button>
        <button type="button" class="btn-add-produto" style="background:#777;" onclick="renderBarraCidadeV()">Continuar em ${escapeHtmlV(c ? c.cidade : '')}</button>
      </div></div>`;
    return;
  }
  if(_verTodasCidadesV){
    barra.innerHTML = `📍 Mostrando <b>todas as cidades</b> · ${seletor}`;
    return;
  }
  if(!c){
    if(cidades.length <= 1){ barra.style.display = 'none'; return; }
    barra.innerHTML = `<div style="background:#e8f5e9; border-radius:12px; padding:10px 12px;">📍 <b>Em qual cidade você está?</b> Assim a busca mostra o que tem perto de você.
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; align-items:center;">
        <button type="button" class="btn-add-produto" onclick="usarGpsCidadeV()">📍 Usar minha localização</button> ${seletor}
      </div></div>`;
    return;
  }
  barra.innerHTML = `📍 <b>${escapeHtmlV(GZCidade.rotulo(c))}</b>${_cidadeSemProdutosV() ? ' <span style="color:#a4402f;">(ainda sem lojas aqui — mostrando de outras cidades)</span>' : ''} · ${seletor}
    <button type="button" onclick="usarGpsCidadeV()" style="border:none; background:none; color:#0a7a5a; font-weight:700; cursor:pointer;">usar GPS</button>`;
}
function escolherCidadeV(valor){
  if(!valor) return;
  if(valor === '__todas'){ _verTodasCidadesV = true; }
  else {
    const [cidade, estado] = valor.split('|');
    GZCidade.set(cidade, estado, 'manual');
    _verTodasCidadesV = false;
  }
  renderBarraCidadeV();
  renderProdutos();
}
async function usarGpsCidadeV(){
  const barra = document.getElementById('v-cidade-barra');
  if(barra) barra.innerHTML = '📍 Procurando sua cidade pelo GPS...';
  try{
    const c = await GZCidade.peloGps();
    _verTodasCidadesV = false;
    renderBarraCidadeV();
    renderProdutos();
    return c;
  } catch(e){
    renderBarraCidadeV();
    alert('Não consegui pegar sua localização. Confere se o GPS está ligado e liberado pro navegador, ou escolhe a cidade na lista.');
    return null;
  }
}
// Voz: "trocar de cidade", "procurar em Pato Branco", "todas as cidades",
// resposta à pergunta "em qual cidade você está?" e ao aviso de viagem
async function tratarCidadePorVozV(transcricao){
  if(typeof GZCidade === 'undefined') return false;
  const t = normalizarTextoV(transcricao).replace(/[.,!?]/g, '').trim();
  const est = _estadoCidadeVozV;
  const falarCidadeAtual = () => {
    const c = GZCidade.get();
    return _verTodasCidadesV ? 'Estou mostrando todas as cidades.' : (c ? 'Estou mostrando o que tem em ' + c.cidade + '.' : 'Ainda não sei sua cidade.');
  };
  const continuar = async (pendente) => {
    renderBarraCidadeV();
    renderProdutos();
    if(pendente){ await _processarComandoVozVitrineInterno(pendente); }
  };
  if(est && est.viagem){
    _estadoCidadeVozV = null;
    if(/^(sim|pode|quero|isso|ok|ver|ver aqui|mostra)\b/.test(t)){
      GZCidade.set(est.viagem.cidade, est.viagem.estado, 'gps');
      _verTodasCidadesV = false;
      await continuar(null);
      falarVozVitrine('Pronto, agora mostro o que tem em ' + est.viagem.cidade + '. O que você procura?');
      return true;
    }
    if(/^(nao|continuar|continua|deixa|fica)\b/.test(t)){
      renderBarraCidadeV();
      falarVozVitrine('Tá bom, continuo em ' + (GZCidade.get() || {}).cidade + '.');
      return true;
    }
    // falou outra coisa: segue como comando normal
  }
  if(est && 'pendente' in est){
    if(/^(cancelar|cancela|deixa)$/.test(t)){ _estadoCidadeVozV = null; falarVozVitrine('Ok.'); return true; }
    if(/\b(localizacao|gps|aqui|onde (eu )?estou|minha posicao)\b/.test(t)){
      _estadoCidadeVozV = null;
      falarVozVitrine('Pegando sua localização...');
      try{
        const c = await GZCidade.peloGps();
        falarVozVitrine('Você está em ' + c.cidade + '.');
      } catch(e){
        _estadoCidadeVozV = est;
        falarVozVitrine('Não consegui pelo GPS. Fala o nome da sua cidade.');
        return true;
      }
      await continuar(est.pendente);
      return true;
    }
    if(/\b(todas|todo o brasil|qualquer (cidade|lugar)|tanto faz)\b/.test(t)){
      _estadoCidadeVozV = null;
      _verTodasCidadesV = true;
      await continuar(est.pendente);
      return true;
    }
    const achada = GZCidade.acharCidade(t, cidadesComProdutosV());
    if(!achada){ falarVozVitrine('Não entendi a cidade. Fala o nome da cidade, ou "localização" pra eu usar o GPS.'); return true; }
    _estadoCidadeVozV = null;
    GZCidade.set(achada.cidade, achada.estado, 'manual');
    _verTodasCidadesV = false;
    if(_cidadeSemProdutosV()){
      const outras = cidadesComProdutosV().slice(0, 3).map(x => x.cidade).join(', ');
      falarVozVitrine('Guardei ' + achada.cidade + '. Ainda não tem lojas daí no GuiaZap, então vou mostrar de ' + outras + '.');
    }
    await continuar(est.pendente);
    return true;
  }
  if(/^(trocar|mudar|escolher) (de |a )?cidade\b|^outra cidade$/.test(t)){
    _estadoCidadeVozV = { pendente: null };
    const cs = cidadesComProdutosV().slice(0, 5).map(x => x.cidade).join(', ');
    falarVozVitrine('Em qual cidade você quer procurar? Tem lojas em ' + cs + '. Ou fala "localização" pra eu usar o GPS, ou "todas as cidades".');
    return true;
  }
  if(/^(qual|que) cidade|^em que cidade|^onde (voce|vc) (ta|esta) procurando/.test(t)){
    falarVozVitrine(falarCidadeAtual() + ' Pra mudar, fala "trocar de cidade".');
    return true;
  }
  if(/^(procurar|buscar|ver|mostrar|mostra) (em|de) (todas as cidades|todo o brasil|qualquer cidade)$|^todas as cidades$/.test(t)){
    _verTodasCidadesV = true;
    renderBarraCidadeV(); renderProdutos();
    falarVozVitrine('Pronto, agora mostro de todas as cidades. ' + (normalizarTextoV(document.getElementById('v-search').value) ? lerResultadosBuscaVitrine() : 'O que você procura?'));
    return true;
  }
  const m = t.match(/^(?:procurar|buscar|ver|mostrar|mostra|quero ver) (?:o que tem )?(?:em|no|na) (.+)$/);
  if(m){
    const conhecida = cidadesComProdutosV().find(x => GZCidade.norm(x.cidade) === m[1] || m[1].includes(GZCidade.norm(x.cidade)));
    if(conhecida){
      GZCidade.set(conhecida.cidade, conhecida.estado, 'manual');
      _verTodasCidadesV = false;
      renderBarraCidadeV(); renderProdutos();
      falarVozVitrine('Pronto, agora mostro o que tem em ' + conhecida.cidade + '. ' + (normalizarTextoV(document.getElementById('v-search').value) ? lerResultadosBuscaVitrine() : 'O que você procura?'));
      return true;
    }
  }
  return false;
}

async function loadProdutos(){
  const { data, error } = await supabaseClientV
    .from('produtos')
    .select('*, profissionais(id, name, whatsapp, status_pagamento, user_id, plano, cidade, bairro, estado, cat)')
    .order('created_at', { ascending: false });

  if(error){ console.error(error); return; }

  produtos = (data || []).filter(p => p.profissionais && p.profissionais.status_pagamento === 'ativo');

  // Sorteia uma posição pra cada produto UMA VEZ, quando a página carrega —
  // assim a ordem não fica pulando toda vez que a pessoa digita na busca,
  // mas ainda vem diferente a cada nova visita à Vitrine.
  produtos.forEach(p => { p._ordemAleatoria = Math.random(); });

  loadAvaliacoesProdutos().then(renderProdutos);
  popularFiltrosProduto();
  // Viajou? Se o GPS já foi liberado antes, confere se mudou de cidade
  if(typeof GZCidade !== 'undefined') GZCidade.verificarViagem().then(nova => {
    if(!nova) return;
    renderBarraCidadeV(nova);
    if(typeof _vozVitrineAtiva !== 'undefined' && _vozVitrineAtiva){
      _estadoCidadeVozV = { viagem: nova };
      falarVozVitrine('Parece que você está em ' + nova.cidade + ' agora. Quer ver o que tem aqui? Fala "sim", ou "continuar" pra seguir em ' + (GZCidade.get() || {}).cidade + '.');
    }
  });

  const params = new URLSearchParams(window.location.search);
  empresaFiltroId = params.get('empresa');
  produtoFiltroId = params.get('produto');

  if(produtoFiltroId){
    const produtoCompartilhado = produtos.find(p => p.id === produtoFiltroId);
    if(produtoCompartilhado && produtoCompartilhado.profissionais){
      // Mostra o produto em destaque + os outros produtos da mesma empresa
      empresaFiltroId = produtoCompartilhado.profissionais.id;
      const nomeEmpresa = produtoCompartilhado.profissionais.name;
      document.querySelector('.vitrine-header h1').textContent = `Produtos de ${nomeEmpresa}`;
      document.querySelector('.vitrine-header p').innerHTML = `<a href="vitrine.html" style="color:white; text-decoration:underline;">← Ver vitrine completa</a>`;
    } else {
      document.querySelector('.vitrine-header h1').textContent = 'Produto compartilhado';
      document.querySelector('.vitrine-header p').innerHTML = `<a href="vitrine.html" style="color:white; text-decoration:underline;">← Ver vitrine completa</a>`;
    }
  } else if(empresaFiltroId){
    const empresa = produtos.find(p => p.profissionais && p.profissionais.id === empresaFiltroId);
    const nomeEmpresa = empresa ? empresa.profissionais.name : '';
    document.querySelector('.vitrine-header h1').textContent = nomeEmpresa ? `Produtos de ${nomeEmpresa}` : 'GuiaZap Vitrine';
    document.querySelector('.vitrine-header p').innerHTML = `<a href="vitrine.html" style="color:white; text-decoration:underline;">← Ver vitrine completa</a>`;
  }

  renderProdutos();
}

async function loadAvaliacoesProdutos(){
  const { data, error } = await supabaseClientV.from('avaliacoes_produtos').select('produto_id, nota');
  if(error){ console.error(error); return; }

  avaliacoesProdutosMap = {};
  data.forEach(a => {
    if(!avaliacoesProdutosMap[a.produto_id]) avaliacoesProdutosMap[a.produto_id] = { soma: 0, count: 0 };
    avaliacoesProdutosMap[a.produto_id].soma += a.nota;
    avaliacoesProdutosMap[a.produto_id].count += 1;
  });
}

function mediaDeProduto(id){
  const dados = avaliacoesProdutosMap[id];
  if(!dados || dados.count === 0) return { media: 0, count: 0 };
  return { media: dados.soma / dados.count, count: dados.count };
}

function starStringV(rating){
  const full = Math.round(rating);
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}

function jaAvaliouProduto(id){
  return localStorage.getItem('avaliado_produto_' + id) === '1';
}

function abrirAvaliacaoProduto(id){
  const box = document.getElementById('review-produto-box-' + id);
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

let notaSelecionadaProduto = {};

function selecionarNotaProduto(id, nota){
  notaSelecionadaProduto[id] = nota;
  const stars = document.querySelectorAll('#review-produto-stars-' + id + ' span');
  stars.forEach((s, i) => { s.textContent = (i < nota) ? '★' : '☆'; });
}

async function enviarAvaliacaoProduto(id){
  const comentarioInput = document.getElementById('review-produto-comentario-' + id);
  const msg = document.getElementById('review-produto-msg-' + id);

  if(jaAvaliouProduto(id)){ msg.textContent = 'Você já avaliou este produto neste dispositivo.'; return; }

  const nota = notaSelecionadaProduto[id];
  const comentario = comentarioInput.value.trim();
  if(!nota){ msg.textContent = 'Escolha uma nota.'; return; }

  msg.textContent = 'enviando...';
  const { error } = await supabaseClientV.from('avaliacoes_produtos').insert({
    produto_id: id, nota, comentario: comentario || null
  });
  if(error){ console.error(error); msg.textContent = 'erro ao enviar avaliação'; return; }

  localStorage.setItem('avaliado_produto_' + id, '1');
  comentarioInput.value = '';
  delete notaSelecionadaProduto[id];
  msg.textContent = 'avaliação enviada, obrigado!';
  await loadAvaliacoesProdutos();
  renderProdutos();
}

function textoMedida(p){
  const qtd = p.quantidade || 1;
  if(p.unidade_medida === 'peso') return `${qtd} kg`;
  if(p.unidade_medida === 'litro') return `${qtd} L`;
  return qtd == 1 ? '1 unidade' : `${qtd} unidades`;
}

let visualizacoesProdutoContadas = new Set();

function contarVisualizacaoProduto(id, isDono){
  if(isDono) return;
  if(visualizacoesProdutoContadas.has(id)) return;
  visualizacoesProdutoContadas.add(id);
  supabaseClientV.rpc('incrementar_visualizacao_produto', { pid: id }).then(({ error }) => {
    if(error) console.error('erro ao contar visualização de produto', error);
  });
}

function popularFiltrosProduto(){
  const todasCategorias = produtos.flatMap(p => [p.categoria, ...(p.categorias_extra ? p.categorias_extra.split('\n') : [])]).filter(Boolean);
  const categorias = [...new Set(todasCategorias)].sort((a,b) => a.localeCompare(b, 'pt-BR'));

  const filtroSel = document.getElementById('v-filter-categoria');
  const prevValor = filtroSel.value;
  filtroSel.innerHTML = '<option value="">Categoria</option>' + categorias.map(c => `<option value="${escapeHtmlV(c)}">${escapeHtmlV(c)}</option>`).join('');
  filtroSel.value = prevValor;

  const datalist = document.getElementById('categorias-produto-list');
  if(datalist) datalist.innerHTML = categorias.map(c => `<option value="${escapeHtmlV(c)}">`).join('');
}

let modoGerenciarVitrineAtivo = false;

function verMeusProdutos(){
  if(!currentUserV){
    alert('Faça login na página inicial primeiro pra ver seus produtos.');
    return;
  }
  modoGerenciarVitrineAtivo = true;
  renderProdutos();
  document.getElementById('v-grid').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function verVitrineCompleta(){
  modoGerenciarVitrineAtivo = false;
  renderProdutos();
}

function renderProdutos(){
  const query = normalizarTextoV(document.getElementById('v-search').value);
  const categoriaFiltro = document.getElementById('v-filter-categoria').value;
  const precoFiltro = document.getElementById('v-filter-preco').value;
  const linkDireto = produtoFiltroId || empresaFiltroId;
  renderBarraCidadeV();
  const filtradosBase = produtosDaCidadeV()
    .filter(p => !empresaFiltroId || (p.profissionais && p.profissionais.id === empresaFiltroId))
    .filter(p => !modoGerenciarVitrineAtivo || (p.profissionais && p.profissionais.user_id === currentUserV.id))
    // Produto marcado como "só no gerenciamento" (visivel_guiazap: false) não
    // aparece na Vitrine pública — só quem é dono e está no modo "meus produtos"
    // consegue ver/editar esse item aqui.
    .filter(p => p.visivel_guiazap !== false || (modoGerenciarVitrineAtivo && p.profissionais && currentUserV && p.profissionais.user_id === currentUserV.id))
    .filter(p => !mostrandoSoFavoritosProdutos || favoritosProdutos.has(p.id))
    .filter(p => !categoriaFiltro || p.categoria === categoriaFiltro || (p.categorias_extra && p.categorias_extra.split('\n').includes(categoriaFiltro)))
    .filter(p => {
      if(!precoFiltro) return true;
      const precoNumerico = parseFloat((p.preco || '').replace(/[^\d,]/g, '').replace(',', '.'));
      if(isNaN(precoNumerico)) return false;
      const [min, max] = precoFiltro.split('-').map(Number);
      return precoNumerico >= min && precoNumerico <= max;
    })
    .filter(p =>
      (/^(oferta|ofertas|promocao|promocoes|em oferta)$/.test(query) && produtoEmOfertaV(p)) ||
      normalizarTextoV(p.nome).includes(query) ||
      normalizarTextoV(p.marca).includes(query) ||
      normalizarTextoV(p.descricao).includes(query) ||
      normalizarTextoV(p.codigo_barras).includes(query) ||
      normalizarTextoV(p.categoria).includes(query) ||
      normalizarTextoV(p.categorias_extra).includes(query) ||
      (p.profissionais && normalizarTextoV(p.profissionais.name).includes(query)) ||
      (p.profissionais && normalizarTextoV(p.profissionais.cidade).includes(query)) ||
      (p.profissionais && normalizarTextoV(p.profissionais.bairro).includes(query)) ||
      (p.profissionais && normalizarTextoV(p.profissionais.estado).includes(query)) ||
      (p.profissionais && normalizarTextoV(p.profissionais.cat).includes(query))
    );

  // Separa em grupos de prioridade, embaralha CADA grupo de forma independente
  // (embaralhamento de verdade, não só um empate na ordenação), e junta tudo:
  // 1) produto compartilhado por link direto sempre primeiro
  // 2) empresas que a pessoa segue
  // 3) empresas Premium (que não sejam seguidas)
  // 4) todo o resto
  // Dentro de cada grupo, produto em oferta vem primeiro
  const ordemComOfertaV = (a, b) => (produtoEmOfertaV(b) - produtoEmOfertaV(a)) || (a._ordemAleatoria - b._ordemAleatoria);
  const grupoLink = [];
  const grupoSeguindo = [];
  const grupoPremium = [];
  const grupoResto = [];

  filtradosBase.forEach(p => {
    if(produtoFiltroId && p.id === produtoFiltroId){ grupoLink.push(p); return; }
    if(p.profissionais && seguindoEmpresasV.has(p.profissionais.id)){ grupoSeguindo.push(p); return; }
    if(p.profissionais && (p.profissionais.plano === 'premium' || p.profissionais.plano === 'vendas')){ grupoPremium.push(p); return; }
    grupoResto.push(p);
  });

  const filtrados = [
    ...grupoLink.sort((a, b) => a._ordemAleatoria - b._ordemAleatoria),
    ...grupoSeguindo.sort(ordemComOfertaV),
    ...grupoPremium.sort(ordemComOfertaV),
    ...grupoResto.sort(ordemComOfertaV)
  ];

  document.getElementById('v-count').innerHTML = modoGerenciarVitrineAtivo
    ? `Seus produtos · <b>${filtrados.length}</b> <button type="button" class="link-voltar-busca" onclick="verVitrineCompleta()">← Ver vitrine completa</button>`
    : `${filtrados.length} produto${filtrados.length !== 1 ? 's' : ''}`;

  const grid = document.getElementById('v-grid');
  if(filtrados.length === 0){
    const cidadeV = _cidadeAtivaV();
    if(cidadeV && query && !modoGerenciarVitrineAtivo){
      const fora = _outrasCidadesComBuscaV(query);
      grid.innerHTML = `<div class="vazio-vitrine">Não achei "${escapeHtmlV(document.getElementById('v-search').value)}" em ${escapeHtmlV(cidadeV.cidade)}.${fora.length ? `<br>Tem em ${escapeHtmlV(fora.slice(0, 4).map(x => x.cidade).join(', '))}.<br><button type="button" class="btn-add-produto" style="margin-top:10px;" onclick="escolherCidadeV('__todas')">Ver em outras cidades</button>` : ''}</div>`;
      return;
    }
    const mensagem = (currentUserV && !linkDireto)
      ? 'Você ainda não tem produtos cadastrados. Clique em "+ Anunciar produto" para começar.'
      : 'Nenhum produto encontrado ainda.';
    grid.innerHTML = `<div class="vazio-vitrine">${mensagem}</div>`;
    return;
  }

  grid.innerHTML = filtrados.map(p => {
    const isDono = currentUserV && p.profissionais && p.profissionais.user_id === currentUserV.id;
    contarVisualizacaoProduto(p.id, isDono);
    const isCompartilhado = produtoFiltroId && p.id === produtoFiltroId;
    const precisaConfirmarIdade = p.produto_18_mais && !idadeConfirmada18;
    return `
    <div class="card-produto${isCompartilhado ? ' card-produto-destaque' : ''}${produtoEmOfertaV(p) ? ' card-produto-oferta' : ''}${precisaConfirmarIdade ? ' card-produto-18mais' : ''}">
      ${isCompartilhado ? '<div class="selo-compartilhado">⭐ Produto compartilhado</div>' : ''}
      ${precisaConfirmarIdade ? `
        <div class="overlay-18mais">
          <div class="overlay-18mais-conteudo">
            <div class="overlay-18mais-icone">🔞</div>
            <p>Esse produto é restrito por idade.</p>
            <button type="button" class="btn-confirmar-18mais" onclick="confirmarIdade18Mais()">Confirmo que tenho 18 anos ou mais</button>
          </div>
        </div>
      ` : ''}
      <div class="foto-produto-area" onclick="_abrirGaleriaDoCardV(this, '${p.id}')" style="cursor:pointer; position:relative;">
        ${_htmlFotosCardV(p)}
        ${produtoEmOfertaV(p) ? '<div class="faixa-oferta-foto">🔥 Oferta da semana</div>' : ''}
        <button class="icon-btn-favorito" title="Favoritar" onclick="toggleFavoritoProduto('${p.id}', event)">${favoritosProdutos.has(p.id) ? '❤️' : '🤍'}</button>
        ${isDono ? `<span class="owner-actions">
          <button class="icon-btn" title="Editar" onclick="event.stopPropagation(); editarProduto('${p.id}')">✎</button>
          <button class="icon-btn" title="Excluir" onclick="event.stopPropagation(); excluirProduto('${p.id}')">✕</button>
        </span>` : ''}
      </div>
      <div class="info">
        <div class="nome">${escapeHtmlV(p.nome)}${p.produto_18_mais ? ' <span class="selo-18mais">🔞 +18</span>' : ''}</div>
        ${p.marca ? `<div class="marca-produto">${escapeHtmlV(p.marca)}</div>` : ''}
        ${p.categoria ? `<div class="categoria-produto">${escapeHtmlV(p.categoria)}</div>` : ''}
        ${isDono ? `<div class="stat-visualizacoes">👁️ ${p.visualizacoes || 0} visualizaç${(p.visualizacoes || 0) === 1 ? 'ão' : 'ões'}</div>` : ''}
        <div class="medida-produto">${textoMedida(p)}</div>
        ${p.preco ? (precoAtualV(p) !== p.preco
          ? `<div class="preco"><s style="opacity:.55; font-weight:400; font-size:.8em;">R$ ${escapeHtmlV(p.preco)}</s> R$ ${escapeHtmlV(precoAtualV(p))}</div>${unidadesRestantesOfertaV(p) !== null ? `<div style="font-size:.75rem; color:#c2410c; font-weight:700;">Só ${unidadesRestantesOfertaV(p)} nesse preço</div>` : ''}`
          : `<div class="preco">R$ ${escapeHtmlV(p.preco)}</div>`) : ''}
        <div class="empresa">${p.profissionais ? escapeHtmlV(p.profissionais.name) : ''}${p.profissionais && (p.profissionais.plano === 'premium' || p.profissionais.plano === 'vendas') ? ' <span class="selo-premium">👑</span>' : ''}</div>
        <div class="stars-produto">
          ${mediaDeProduto(p.id).count > 0
            ? `${starStringV(mediaDeProduto(p.id).media)} <span class="num-produto">${mediaDeProduto(p.id).media.toFixed(1)}</span>`
            : '<span class="sem-avaliacao-produto">Sem avaliações</span>'}
          ${jaAvaliouProduto(p.id) ? '<span class="ja-avaliou-produto">Avaliado</span>' : `<button type="button" class="link-avaliar-produto" onclick="abrirAvaliacaoProduto('${p.id}')">Avaliar</button>`}
        </div>
        <div class="review-box-produto" id="review-produto-box-${p.id}" style="display:none;">
          <div class="review-stars" id="review-produto-stars-${p.id}">
            ${[1,2,3,4,5].map(n => `<span onclick="selecionarNotaProduto('${p.id}', ${n})">☆</span>`).join('')}
          </div>
          <textarea id="review-produto-comentario-${p.id}" placeholder="Comentário (opcional)" class="review-input" rows="2"></textarea>
          <div class="review-actions">
            <button type="button" class="btn-auth" onclick="enviarAvaliacaoProduto('${p.id}')">Enviar</button>
            <span class="review-msg" id="review-produto-msg-${p.id}"></span>
          </div>
        </div>
        <div class="acoes-produto-coluna">
          ${(p.estoque_quantidade !== null && p.estoque_quantidade !== undefined && p.estoque_quantidade > 0 && p.estoque_quantidade <= 5)
            ? `<span style="display:inline-block; background:#fff3cd; color:#7c4a03; font-size:0.72rem; font-weight:700; padding:4px 9px; border-radius:50px; margin-bottom:6px;">🔥 Últimas ${p.estoque_quantidade} unidade${p.estoque_quantidade > 1 ? 's' : ''}!</span>`
            : ''}
          ${p.visivel_guiazap === false
            ? `<span style="display:inline-block; background:#e0e7ff; color:#3730a3; font-size:0.72rem; font-weight:700; padding:4px 9px; border-radius:50px; margin-bottom:6px;">🏪 Só gerenciamento (não aparece no GuiaZap)</span>`
            : ''}
          ${p.disponivel_venda === false
            ? `<span style="display:inline-block; background:#eee; color:#666; font-size:0.75rem; font-weight:700; padding:5px 10px; border-radius:50px; margin-bottom:6px;">📷 Em exposição</span>`
            : p.link_externo
              ? `<button type="button" class="btn-comprar-externo" style="background:#0f766e; border:none; cursor:pointer; width:100%;" onclick="avisarSaidaLinkExterno('${escapeHtmlV(p.link_externo)}')">🔗 Comprar direto no site do vendedor</button>`
              : renderBotaoCarrinhoProduto(p)}
          ${p.profissionais && p.profissionais.whatsapp ? `<a class="btn-zap-mini" href="https://wa.me/55${(p.profissionais.whatsapp || '').replace(/\D/g,'')}?text=${encodeURIComponent('Olá! Vi o produto "' + p.nome + '" na Vitrine do GuiaZap e tenho interesse.')}" target="_blank">Chamar no WhatsApp</a>` : ''}
          <button type="button" class="link-compartilhar-produto" onclick="toggleMenuCompartilhar('${p.id}')">📤 Compartilhar</button>
          <button type="button" class="link-compartilhar-produto" style="background:#6b46c1;" onclick="compartilharProdutoNoChat('${p.id}', '${escapeHtmlV(p.nome).replace(/'/g, "\\'")}')">💬 Enviar no chat</button>
          <button type="button" class="link-compartilhar-produto" style="background:#e91e63;" onclick="colocarProdutoNoStory('${p.id}', '${p.profissional_id}')">📸 Colocar no Story</button>
        </div>
        <div class="menu-compartilhar" id="menu-compartilhar-${p.id}" style="display:none;"></div>
        ${!isDono ? `<button type="button" class="link-denunciar-produto" onclick="abrirDenunciaProduto('${p.id}')">Denunciar produto</button>
        <div class="denuncia-box" id="denuncia-produto-box-${p.id}" style="display:none;">
          <select id="denuncia-produto-motivo-${p.id}" class="review-input">
            <option value="">Selecione o motivo</option>
            <option value="Produto falso ou golpe">Produto falso ou golpe</option>
            <option value="Foto/descricao enganosa">Foto ou descrição enganosa</option>
            <option value="Preco incorreto">Preço incorreto</option>
            <option value="Conteudo ofensivo">Conteúdo ofensivo</option>
            <option value="Outro">Outro</option>
          </select>
          <textarea id="denuncia-produto-descricao-${p.id}" class="review-input" rows="2" placeholder="Descreva o problema (opcional)"></textarea>
          <div class="review-actions">
            <button type="button" class="btn-auth" onclick="enviarDenunciaProduto('${p.id}')">Enviar denúncia</button>
            <span class="review-msg" id="denuncia-produto-msg-${p.id}"></span>
          </div>
        </div>` : `<button type="button" class="link-ver-denuncias" onclick="toggleDenunciasProdutoRecebidas('${p.id}')">🚩 Ver denúncias recebidas</button>
        <div class="denuncias-recebidas-box" id="denuncias-produto-recebidas-${p.id}" style="display:none;"></div>`}
      </div>
    </div>
  `; }).join('');
}

function colocarProdutoNoStory(produtoId, profissionalId){
  // Sempre manda pra tela inicial "lembrando" desse produto — lá, a função
  // abrirStorySeVindoDoProduto() decide o que fazer: se não estiver logado,
  // mostra a área de login com a explicação; se for o dono, abre o formulário direto.
  localStorage.setItem('criarStoryProdutoId', produtoId);
  localStorage.setItem('criarStoryEmpresaId', profissionalId);
  window.location.href = 'index.html';
}

function compartilharProdutoNoChat(id, nome){
  const link = `${window.location.origin}/vitrine.html?produto=${id}`;
  const conteudo = { url: link, titulo: nome };
  window.location.href = `chat.html?compartilhar=${encodeURIComponent(JSON.stringify(conteudo))}`;
}

function toggleMenuCompartilhar(id){
  const p = produtos.find(x => x.id === id);
  if(!p) return;

  const menu = document.getElementById('menu-compartilhar-' + id);
  const jaAberto = menu.style.display === 'block';

  // Fecha qualquer outro menu de compartilhar que esteja aberto na tela
  document.querySelectorAll('.menu-compartilhar').forEach(m => { m.style.display = 'none'; });

  if(jaAberto) return;

  const link = `${window.location.origin}/vitrine.html?produto=${id}`;
  const texto = `Confira ${p.nome} na Vitrine GuiaZap!`;
  const linkCodificado = encodeURIComponent(link);
  const textoCodificado = encodeURIComponent(texto);

  menu.innerHTML = `
    <a href="https://wa.me/?text=${textoCodificado}%20${linkCodificado}" target="_blank" class="opcao-rede whatsapp">WhatsApp</a>
    <a href="https://www.facebook.com/sharer/sharer.php?u=${linkCodificado}" target="_blank" class="opcao-rede facebook">Facebook</a>
    <a href="https://twitter.com/intent/tweet?text=${textoCodificado}&url=${linkCodificado}" target="_blank" class="opcao-rede twitter">X (Twitter)</a>
    <a href="https://t.me/share/url?url=${linkCodificado}&text=${textoCodificado}" target="_blank" class="opcao-rede telegram">Telegram</a>
    <button type="button" class="opcao-rede copiar" onclick="copiarLinkProduto('${id}', event)">Copiar link</button>
  `;
  menu.style.display = 'block';
}

async function copiarLinkProduto(id, event){
  event.preventDefault();
  const link = `${window.location.origin}/vitrine.html?produto=${id}`;
  try{
    await navigator.clipboard.writeText(link);
    alert('Link copiado!');
  } catch(e){
    prompt('Copie o link abaixo:', link);
  }
  document.getElementById('menu-compartilhar-' + id).style.display = 'none';
}

let scannerAtivo = null;

function abrirScanner(){
  document.getElementById('scanner-area').style.display = 'block';
  document.getElementById('scanner-msg').textContent = 'Aponte a câmera para o código de barras, mantendo boa distância e luz';

  scannerAtivo = new Html5Qrcode('scanner-leitor', {
    formatsToSupport: [
      Html5QrcodeSupportedFormats.EAN_13,
      Html5QrcodeSupportedFormats.EAN_8,
      Html5QrcodeSupportedFormats.UPC_A,
      Html5QrcodeSupportedFormats.UPC_E,
      Html5QrcodeSupportedFormats.CODE_128,
      Html5QrcodeSupportedFormats.CODE_39
    ],
    verbose: false
  });

  scannerAtivo.start(
    { facingMode: 'environment' },
    {
      fps: 15,
      qrbox: { width: 280, height: 130 },
      aspectRatio: 1.6,
      videoConstraints: {
        facingMode: 'environment',
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        advanced: [{ focusMode: 'continuous' }]
      }
    },
    async (codigoLido) => {
      await fecharScanner();
      await buscarProdutoPorCodigoBarras(codigoLido);
    },
    () => {} // erro de leitura de cada frame, ignora silenciosamente
  ).then(() => {
    ativarBotaoLanterna();
  }).catch(err => {
    document.getElementById('scanner-msg').textContent = 'Não foi possível acessar a câmera: ' + err.message;
  });
}

function ativarBotaoLanterna(){
  const existente = document.getElementById('btn-lanterna');
  if(existente) existente.remove();

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'btn-lanterna';
  btn.className = 'btn-cancelar';
  btn.style.marginTop = '6px';
  btn.style.marginRight = '6px';
  btn.textContent = '🔦 Ligar lanterna';
  btn.onclick = toggleLanterna;

  const area = document.getElementById('scanner-area');
  area.insertBefore(btn, document.getElementById('scanner-leitor').nextSibling);
}

let lanternaLigada = false;
async function toggleLanterna(){
  if(!scannerAtivo) return;
  try{
    lanternaLigada = !lanternaLigada;
    await scannerAtivo.applyVideoConstraints({ advanced: [{ torch: lanternaLigada }] });
    document.getElementById('btn-lanterna').textContent = lanternaLigada ? '🔦 Desligar lanterna' : '🔦 Ligar lanterna';
  } catch(e){
    document.getElementById('scanner-msg').textContent = 'Este dispositivo não permite controlar a lanterna pelo navegador.';
  }
}

async function fecharScanner(){
  if(scannerAtivo){
    try{ await scannerAtivo.stop(); await scannerAtivo.clear(); } catch(e){}
    scannerAtivo = null;
  }
  const btnLanterna = document.getElementById('btn-lanterna');
  if(btnLanterna) btnLanterna.remove();
  lanternaLigada = false;
  document.getElementById('scanner-area').style.display = 'none';
}

function formatarValorProduto(event){
  const input = event.target;
  const valorAtual = input.value;

  // Se a pessoa digitou alguma letra (ex: "Sob consulta"), não mexe em nada, deixa livre
  if(/[a-zA-Z]/.test(valorAtual)) return;

  // Pega só os dígitos e formata como dinheiro (últimos 2 dígitos = centavos)
  const somenteDigitos = valorAtual.replace(/\D/g, '');
  if(!somenteDigitos){ input.value = ''; return; }

  const numero = (parseInt(somenteDigitos, 10) / 100).toFixed(2);
  input.value = numero.replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function onCodigoBarrasManualChange(){
  const valor = document.getElementById('p-codigo-barras-manual').value.trim();
  document.getElementById('p-codigo-barras').value = valor;
}

async function buscarInfoLinkExterno(){
  const url = document.getElementById('p-link-externo').value.trim();
  const msg = document.getElementById('p-link-externo-msg');
  if(!url){ msg.textContent = ''; return; }

  if(!/^https?:\/\//i.test(url)){
    msg.textContent = 'O link precisa começar com http:// ou https://';
    return;
  }

  msg.textContent = 'Tentando preencher automaticamente...';

  try{
    const { data: { session: sessaoLinkExterno } } = await supabaseClientV.auth.getSession();
    const resp = await fetch(`/.netlify/functions/buscar-info-link-externo?url=${encodeURIComponent(url)}`, {
      headers: { Authorization: `Bearer ${sessaoLinkExterno ? sessaoLinkExterno.access_token : ''}` }
    });
    const data = await resp.json();

    if(!data.encontrado){
      msg.textContent = 'Não conseguimos ler essa página automaticamente — preencha os campos manualmente.';
      return;
    }

    let preenchidos = [];

    if(data.nome && !document.getElementById('p-nome').value.trim()){
      document.getElementById('p-nome').value = data.nome;
      preenchidos.push('nome');
    }
    if(data.descricao && !document.getElementById('p-descricao').value.trim()){
      document.getElementById('p-descricao').value = data.descricao;
      preenchidos.push('descrição');
    }
    if(data.preco && !document.getElementById('p-preco').value.trim()){
      document.getElementById('p-preco').value = data.preco;
      preenchidos.push('preço');
    }
    if(data.foto && !document.getElementById('p-foto').value.trim()){
      document.getElementById('p-foto').value = data.foto;
      const preview = document.getElementById('p-foto-preview');
      preview.src = data.foto;
      preview.style.display = 'block';
      preenchidos.push('foto');
    }

    msg.textContent = preenchidos.length > 0
      ? `✓ Preenchemos automaticamente: ${preenchidos.join(', ')}. Confira se está certo!`
      : 'Achamos a página, mas os campos já estavam preenchidos — nada foi sobrescrito.';
  } catch(e){
    console.error(e);
    msg.textContent = 'Erro ao tentar ler essa página — preencha os campos manualmente.';
  }
}

async function buscarInfoCodigoManual(){
  const valor = document.getElementById('p-codigo-barras-manual').value.trim();
  if(!valor){ return; }
  await buscarProdutoPorCodigoBarras(valor);
}

async function buscarProdutoPorCodigoBarras(codigo){
  const msg = document.getElementById('scanner-msg');
  msg.textContent = `Código lido: ${codigo}. Buscando informações...`;
  document.getElementById('p-codigo-barras') && (document.getElementById('p-codigo-barras').value = codigo);

  // 1. Primeiro busca no NOSSO catálogo (cadastros anteriores de qualquer empresa do GuiaZap)
  try{
    const { data: doCatalogo } = await supabaseClientV
      .from('produtos_catalogo_barcode')
      .select('*')
      .eq('codigo_barras', codigo)
      .maybeSingle();

    if(doCatalogo){
      if(doCatalogo.nome) document.getElementById('p-nome').value = doCatalogo.nome;
      if(doCatalogo.marca) document.getElementById('p-marca').value = doCatalogo.marca;
      if(doCatalogo.foto){
        document.getElementById('p-foto').value = doCatalogo.foto;
        onFotoProdutoLinkChange();
      }
      if(doCatalogo.descricao) document.getElementById('p-descricao').value = doCatalogo.descricao;
      msg.textContent = 'Produto encontrado no catálogo do GuiaZap! Confira os dados antes de salvar.';
      return;
    }
  } catch(e){
    console.error('erro ao consultar catálogo do GuiaZap', e);
  }

  // 2. Se não achou no nosso catálogo, chama nossa função no servidor
  // (que tenta o Bluesoft Cosmos primeiro, e cai pro Open Food Facts se não achar)
  try{
    const { data: { session: sessaoCodigoBarras } } = await supabaseClientV.auth.getSession();
    const resp = await fetch(`/.netlify/functions/buscar-codigo-barras?codigo=${encodeURIComponent(codigo)}`, {
      headers: { Authorization: `Bearer ${sessaoCodigoBarras ? sessaoCodigoBarras.access_token : ''}` }
    });
    const data = await resp.json();

    if(data.encontrado){
      if(data.nome) document.getElementById('p-nome').value = data.nome;
      if(data.marca) document.getElementById('p-marca').value = data.marca;
      if(data.foto){
        document.getElementById('p-foto').value = data.foto;
        onFotoProdutoLinkChange();
      }
      if(data.descricao){
        document.getElementById('p-descricao').value = data.descricao;
      }
      const nomeFonte = data.fonte === 'cosmos' ? 'base Bluesoft Cosmos' : 'base pública internacional';
      msg.textContent = `Produto encontrado (${nomeFonte}) e preenchido automaticamente! Confira os dados antes de salvar.`;
    } else {
      msg.textContent = 'Código lido, mas o produto não foi encontrado em nenhuma base. Preencha manualmente — seu cadastro vai ajudar quem escanear esse código depois.';
    }
  } catch(e){
    msg.textContent = 'Código lido, mas houve erro ao buscar informações. Preencha manualmente.';
  }
}

async function contribuirCatalogoBarcode(codigo, nome, marca, foto, descricao){
  if(!codigo) return;
  try{
    const payload = {
      codigo_barras: codigo,
      nome: nome || null,
      marca: marca || null,
      foto: foto || null,
      descricao: descricao || null,
      updated_at: new Date().toISOString()
    };

    // Evita usar .upsert() direto (já tivemos problema com isso hoje em outro lugar do site) —
    // checa se já existe, e decide entre inserir ou atualizar manualmente.
    const { data: existente } = await supabaseClientV
      .from('produtos_catalogo_barcode')
      .select('codigo_barras')
      .eq('codigo_barras', codigo)
      .maybeSingle();

    if(existente){
      const { error } = await supabaseClientV.from('produtos_catalogo_barcode').update(payload).eq('codigo_barras', codigo);
      if(error) console.error('erro ao atualizar catálogo colaborativo', error);
    } else {
      const { error } = await supabaseClientV.from('produtos_catalogo_barcode').insert(payload);
      if(error) console.error('erro ao inserir no catálogo colaborativo', error);
    }
  } catch(e){
    console.error('erro ao contribuir com o catálogo', e);
  }
}

function abrirDenunciaProduto(id){
  const box = document.getElementById('denuncia-produto-box-' + id);
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

async function enviarDenunciaProduto(id){
  const motivo = document.getElementById('denuncia-produto-motivo-' + id).value;
  const descricao = document.getElementById('denuncia-produto-descricao-' + id).value.trim();
  const msg = document.getElementById('denuncia-produto-msg-' + id);

  if(!motivo){ msg.textContent = 'Selecione um motivo.'; return; }

  msg.textContent = 'enviando...';
  const { error } = await supabaseClientV.from('denuncias_produtos').insert({
    produto_id: id,
    motivo,
    descricao: descricao || null,
    denunciante_email: currentUserV ? currentUserV.email : null
  });
  if(error){ console.error(error); msg.textContent = 'erro ao enviar denúncia'; return; }

  msg.textContent = 'denúncia enviada, obrigado por ajudar a manter o GuiaZap seguro.';
  setTimeout(() => { document.getElementById('denuncia-produto-box-' + id).style.display = 'none'; }, 2500);
}

async function toggleDenunciasProdutoRecebidas(produtoId){
  const box = document.getElementById('denuncias-produto-recebidas-' + produtoId);
  if(box.style.display === 'block'){
    box.style.display = 'none';
    return;
  }

  box.style.display = 'block';
  box.innerHTML = '<div class="denuncia-carregando">carregando...</div>';

  const { data, error } = await supabaseClientV
    .from('denuncias_produtos')
    .select('motivo, descricao, created_at')
    .eq('produto_id', produtoId)
    .order('created_at', { ascending: false });

  if(error){ box.innerHTML = '<div class="denuncia-carregando">erro ao carregar denúncias</div>'; return; }

  if(!data || data.length === 0){
    box.innerHTML = '<div class="denuncia-carregando">Nenhuma denúncia recebida. 🎉</div>';
    return;
  }

  box.innerHTML = data.map(d => `
    <div class="denuncia-item">
      <div class="denuncia-motivo">${escapeHtmlV(d.motivo)}</div>
      ${d.descricao ? `<div class="denuncia-descricao">${escapeHtmlV(d.descricao)}</div>` : ''}
      <div class="denuncia-data">${new Date(d.created_at).toLocaleDateString('pt-BR')}</div>
    </div>
  `).join('');
}

function abrirFormProduto(){
  document.getElementById('produto-form').classList.add('open');
  document.getElementById('p-msg').textContent = '';
  document.getElementById('produto-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function fecharFormProduto(){
  document.getElementById('produto-form').classList.remove('open');
  document.getElementById('p-id').value = '';
  document.getElementById('p-codigo-barras').value = '';
  document.getElementById('p-codigo-barras-manual').value = '';
  document.getElementById('p-nome').value = '';
  document.getElementById('p-marca').value = '';
  if(document.getElementById('p-validade')) document.getElementById('p-validade').value = '';
  document.getElementById('p-codigo-fiscal').value = '';
  document.getElementById('p-cfop').value = '';
  document.getElementById('p-csosn-cst').value = '';
  document.getElementById('p-categoria').value = '';
  document.getElementById('p-descricao').value = '';
  document.getElementById('p-unidade-medida').value = 'unidade';
  document.getElementById('p-quantidade').value = '1';
  document.getElementById('p-estoque').value = '';
  document.getElementById('p-preco').value = '';
  document.getElementById('p-foto').value = '';
  document.getElementById('p-link-externo').value = '';
  document.getElementById('p-18mais').checked = false;
  document.getElementById('p-disponivel-venda').checked = true;
  document.getElementById('p-visivel-guiazap-ambos').checked = true;
  document.getElementById('p-cardapio-bot').checked = false;
  document.getElementById('p-foto-preview').style.display = 'none';
  document.getElementById('p-foto-msg').textContent = '';
  document.getElementById('variacoes-produto-list').innerHTML = '';
  document.getElementById('adicionais-produto-list').innerHTML = '';
  document.getElementById('produto-categorias-extra-list').innerHTML = '';
  _midiasExtraProduto = [];
  document.getElementById('produto-midias-extra-preview').innerHTML = '';
}

// ---------- VARIAÇÕES E ADICIONAIS (linhas dinâmicas no formulário) ----------

function adicionarLinhaCategoriaProduto(nome){
  const container = document.getElementById('produto-categorias-extra-list');
  const linha = document.createElement('div');
  linha.className = 'contato-extra-linha';
  linha.innerHTML = `
    <input type="text" class="cat-produto-extra-nome" placeholder="Ex: Perfume Masculino" value="${nome ? escapeHtmlV(nome) : ''}">
    <button type="button" class="ce-remover" onclick="this.parentElement.remove()">✕</button>
  `;
  container.appendChild(linha);
}

function carregarCategoriasExtraProduto(texto){
  document.getElementById('produto-categorias-extra-list').innerHTML = '';
  if(!texto) return;
  texto.split('\n').map(l => l.trim()).filter(Boolean).forEach(nome => adicionarLinhaCategoriaProduto(nome));
}

function coletarCategoriasExtraProduto(){
  const linhas = document.querySelectorAll('#produto-categorias-extra-list .contato-extra-linha');
  const partes = [];
  linhas.forEach(linha => {
    const nome = linha.querySelector('.cat-produto-extra-nome').value.trim();
    if(nome) partes.push(nome);
  });
  return partes.join('\n');
}

function adicionarLinhaVariacao(nome, preco){
  const container = document.getElementById('variacoes-produto-list');
  const linha = document.createElement('div');
  linha.className = 'contato-extra-linha';
  linha.innerHTML = `
    <input type="text" class="var-nome" placeholder="Ex: 500g" value="${nome ? escapeHtmlV(nome) : ''}">
    <input type="text" class="var-preco" placeholder="Ex: 23,00" value="${preco ? escapeHtmlV(preco) : ''}">
    <button type="button" class="ce-remover" onclick="this.parentElement.remove()">✕</button>
  `;
  container.appendChild(linha);
}

function adicionarLinhaAdicional(nome, preco){
  const container = document.getElementById('adicionais-produto-list');
  const linha = document.createElement('div');
  linha.className = 'contato-extra-linha';
  linha.innerHTML = `
    <input type="text" class="add-nome" placeholder="Ex: Bacon extra" value="${nome ? escapeHtmlV(nome) : ''}">
    <input type="text" class="add-preco" placeholder="Ex: 6,00" value="${preco ? escapeHtmlV(preco) : ''}">
    <button type="button" class="ce-remover" onclick="this.parentElement.remove()">✕</button>
  `;
  container.appendChild(linha);
}

function carregarVariacoesProduto(lista){
  document.getElementById('variacoes-produto-list').innerHTML = '';
  (lista || []).forEach(v => adicionarLinhaVariacao(v.nome, v.preco));
}

function carregarAdicionaisProduto(lista){
  document.getElementById('adicionais-produto-list').innerHTML = '';
  (lista || []).forEach(a => adicionarLinhaAdicional(a.nome, a.preco));
}

function coletarVariacoesProduto(){
  const linhas = document.querySelectorAll('#variacoes-produto-list .contato-extra-linha');
  const resultado = [];
  linhas.forEach(linha => {
    const nome = linha.querySelector('.var-nome').value.trim();
    const preco = linha.querySelector('.var-preco').value.trim();
    if(nome && preco) resultado.push({ nome, preco });
  });
  return resultado;
}

function coletarAdicionaisProduto(){
  const linhas = document.querySelectorAll('#adicionais-produto-list .contato-extra-linha');
  const resultado = [];
  linhas.forEach(linha => {
    const nome = linha.querySelector('.add-nome').value.trim();
    const preco = linha.querySelector('.add-preco').value.trim();
    if(nome && preco) resultado.push({ nome, preco });
  });
  return resultado;
}

function editarProduto(id){
  const p = produtos.find(x => x.id === id);
  if(!p) return;
  abrirFormProduto();
  document.getElementById('p-id').value = p.id;
  document.getElementById('p-codigo-barras').value = p.codigo_barras || '';
  document.getElementById('p-codigo-barras-manual').value = p.codigo_barras || '';
  document.getElementById('p-profissional').value = p.profissional_id;
  document.getElementById('p-nome').value = p.nome;
  document.getElementById('p-marca').value = p.marca || '';
  if(document.getElementById('p-validade')) document.getElementById('p-validade').value = p.data_validade ? String(p.data_validade).slice(0, 10) : '';
  document.getElementById('p-codigo-fiscal').value = p.codigo_fiscal || '';
  document.getElementById('p-cfop').value = p.cfop || '';
  document.getElementById('p-csosn-cst').value = p.csosn_cst || '';
  document.getElementById('p-categoria').value = p.categoria || '';
  document.getElementById('p-descricao').value = p.descricao || '';
  document.getElementById('p-unidade-medida').value = p.unidade_medida || 'unidade';
  document.getElementById('p-quantidade').value = p.quantidade || 1;
  document.getElementById('p-estoque').value = (p.estoque_quantidade === null || p.estoque_quantidade === undefined) ? '' : p.estoque_quantidade;
  document.getElementById('p-preco').value = p.preco || '';
  document.getElementById('p-foto').value = p.foto || '';
  document.getElementById('p-link-externo').value = p.link_externo || '';
  document.getElementById('p-18mais').checked = !!p.produto_18_mais;
  document.getElementById('p-disponivel-venda').checked = p.disponivel_venda !== false;
  if(p.visivel_guiazap === false){
    document.getElementById('p-visivel-guiazap-interno').checked = true;
  } else {
    document.getElementById('p-visivel-guiazap-ambos').checked = true;
  }
  document.getElementById('p-cardapio-bot').checked = !!p.no_cardapio_bot;
  carregarVariacoesProduto(p.variacoes);
  carregarAdicionaisProduto(p.adicionais);
  carregarCategoriasExtraProduto(p.categorias_extra);
  _midiasExtraProduto = p.midias_extra ? [...p.midias_extra] : [];
  renderMidiasExtraPreview();
  if(p.foto){
    const preview = document.getElementById('p-foto-preview');
    preview.src = p.foto;
    preview.style.display = 'block';
  }
}

async function excluirProduto(id){
  if(!confirm('Excluir este produto da Vitrine?')) return;
  const { error } = await supabaseClientV.from('produtos').delete().eq('id', id);
  if(error){ console.error(error); alert('Erro ao excluir.'); return; }
  await loadProdutos();
}

async function enviarFotoProduto(event){
  const file = event.target.files[0];
  const msg = document.getElementById('p-foto-msg');
  if(!file || !currentUserV) return;

  msg.textContent = 'enviando foto...';
  const nomeArquivo = `produtos/${currentUserV.id}/${Date.now()}.jpg`;

  const { error } = await supabaseClientV.storage.from('fotos').upload(nomeArquivo, file);
  if(error){
    console.error(error);
    msg.textContent = 'erro ao enviar foto: ' + error.message;
    return;
  }

  const { data } = supabaseClientV.storage.from('fotos').getPublicUrl(nomeArquivo);
  document.getElementById('p-foto').value = data.publicUrl;

  const preview = document.getElementById('p-foto-preview');
  preview.src = data.publicUrl;
  preview.style.display = 'block';
  msg.textContent = 'foto enviada!';
}

// ---------- FOTOS E VÍDEOS EXTRAS DO PRODUTO ----------

let _midiasExtraProduto = [];

function renderMidiasExtraPreview(){
  const container = document.getElementById('produto-midias-extra-preview');
  container.innerHTML = _midiasExtraProduto.map((m, i) => `
    <div style="position:relative; width:64px; height:64px;">
      ${m.tipo === 'video'
        ? `<video src="${escapeHtmlV(m.url)}" style="width:64px; height:64px; object-fit:cover; border-radius:8px; background:#000;"></video><span style="position:absolute; top:2px; left:2px; font-size:0.7rem;">🎥</span>`
        : `<img src="${escapeHtmlV(m.url)}" style="width:64px; height:64px; object-fit:cover; border-radius:8px;">`}
      <button type="button" onclick="_midiasExtraProduto.splice(${i},1); renderMidiasExtraPreview();" style="position:absolute; top:-6px; right:-6px; width:20px; height:20px; border-radius:50%; background:#a4402f; color:white; border:none; font-size:0.7rem; cursor:pointer;">✕</button>
    </div>
  `).join('');
}

async function enviarMidiaExtraProduto(event, tipo){
  const files = Array.from(event.target.files || []);
  const msg = document.getElementById('p-midia-extra-msg');
  if(files.length === 0 || !currentUserV) return;

  msg.textContent = `enviando ${files.length > 1 ? 'arquivos' : 'arquivo'}...`;

  for(const file of files){
    const extensao = tipo === 'video' ? 'mp4' : 'jpg';
    const nomeArquivo = `produtos/${currentUserV.id}/${Date.now()}-${Math.random().toString(36).slice(2,7)}.${extensao}`;

    const { error } = await supabaseClientV.storage.from('fotos').upload(nomeArquivo, file);
    if(error){
      console.error(error);
      msg.textContent = 'erro ao enviar: ' + error.message;
      continue;
    }

    const { data } = supabaseClientV.storage.from('fotos').getPublicUrl(nomeArquivo);
    _midiasExtraProduto.push({ tipo, url: data.publicUrl });
  }

  msg.textContent = '✓ enviado!';
  renderMidiasExtraPreview();
  event.target.value = '';
}

// Gera fotos EXTRAS com IA: o mesmo produto de outro ângulo, em close e em
// uso. Uma de cada vez (cada uma leva uns 20-30 s); dá pra apagar a que não
// gostar na miniatura. Cada uma conta no limite diário de fotos com IA.
async function gerarFotosExtrasComIA(){
  const nome = document.getElementById('p-nome').value.trim();
  const descricao = document.getElementById('p-descricao').value.trim();
  const categoria = document.getElementById('p-categoria').value.trim();
  const msg = document.getElementById('p-midia-extra-msg');
  if(!nome){ msg.textContent = 'Preencha o nome do produto primeiro.'; msg.style.color = '#a4402f'; return; }
  const angulos = [['lateral', 'outro ângulo'], ['detalhe', 'detalhe de perto'], ['uso', 'em uso']];
  let feitas = 0;
  for(let i = 0; i < angulos.length; i++){
    const [angulo, rotulo] = angulos[i];
    msg.style.color = '#6b46c1';
    msg.textContent = `🎨 Gerando foto ${i + 1} de ${angulos.length} (${rotulo})… pode levar até 30 segundos cada.`;
    try{
      const { data: { session } } = await supabaseClientV.auth.getSession();
      const resp = await fetch('/.netlify/functions/gerar-foto-produto-ia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ nomeProduto: nome, descricaoProduto: descricao, categoria, profissionalId: document.getElementById('p-profissional').value, angulo })
      });
      const data = await resp.json().catch(() => ({}));
      if(!resp.ok || data.error || !data.fotoUrl){
        msg.style.color = '#a4402f';
        msg.textContent = `⚠️ ${data.error || 'Erro ao gerar a foto'}${feitas ? ` — ${feitas} foto${feitas > 1 ? 's' : ''} já entrou` : ''}.`;
        break;
      }
      _midiasExtraProduto.push({ tipo: 'foto', url: data.fotoUrl });
      feitas++;
      renderMidiasExtraPreview();
    }catch(e){
      console.error(e);
      msg.style.color = '#a4402f';
      msg.textContent = '⚠️ Erro ao gerar a foto. Tenta de novo.';
      break;
    }
  }
  if(feitas === angulos.length){
    msg.style.color = 'var(--verde-escuro)';
    msg.textContent = `✓ ${feitas} fotos geradas! Confere nas miniaturas (dá pra apagar a que não gostar) e toca em Salvar.`;
  }
}

// ---------- GALERIA DO PRODUTO EM TELA CHEIA ----------

let _galeriaMidias = [];
let _galeriaIndiceAtual = 0;

// ---------- FOTOS DO CARD: ROLAR PRO LADO ----------
// Produto com mais de uma foto/vídeo: as fotos ficam lado a lado no próprio
// card, é só arrastar o dedo pro lado (com bolinhas mostrando qual é).
// Tocar ainda abre a foto grande, já na que estava aparecendo.
function _midiasDoProdutoV(p){
  const lista = [];
  if(p.foto) lista.push({ tipo: 'foto', url: p.foto });
  (p.midias_extra || []).forEach(m => { if(m && m.url) lista.push(m); });
  return lista;
}
function _htmlFotosCardV(p){
  const midias = _midiasDoProdutoV(p);
  const nome = escapeHtmlV(p.nome);
  if(midias.length <= 1){
    const url = midias[0] ? midias[0].url : 'https://api.dicebear.com/7.x/shapes/svg?seed=' + encodeURIComponent(p.nome);
    return `<img src="${escapeHtmlV(url)}" alt="${nome}" loading="lazy">`;
  }
  const slides = midias.map((m, i) => m.tipo === 'video'
    ? `<video src="${escapeHtmlV(m.url)}" muted playsinline preload="metadata" aria-label="Vídeo ${i + 1} de ${nome}"></video>`
    : `<img src="${escapeHtmlV(m.url)}" alt="${nome} — foto ${i + 1} de ${midias.length}" loading="lazy">`).join('');
  const pontos = midias.map((_, i) => `<span class="${i === 0 ? 'ativo' : ''}"></span>`).join('');
  return `<div class="foto-carrossel" onscroll="_atualizarPontosCarrosselV(this)">${slides}</div><div class="foto-pontos">${pontos}</div>`;
}
function _indiceCarrosselV(c){
  return c && c.clientWidth ? Math.round(c.scrollLeft / c.clientWidth) : 0;
}
function _atualizarPontosCarrosselV(c){
  const i = _indiceCarrosselV(c);
  const pontos = c.parentElement ? c.parentElement.querySelectorAll('.foto-pontos span') : [];
  pontos.forEach((el, n) => el.classList.toggle('ativo', n === i));
}
function _abrirGaleriaDoCardV(area, produtoId){
  const c = area.querySelector('.foto-carrossel');
  abrirGaleriaProduto(produtoId, c ? _indiceCarrosselV(c) : 0);
}

function abrirGaleriaProduto(produtoId, indiceInicial){
  const p = produtos.find(x => x.id === produtoId);
  if(!p) return;

  _galeriaMidias = [];
  if(p.foto) _galeriaMidias.push({ tipo: 'foto', url: p.foto });
  (p.midias_extra || []).forEach(m => _galeriaMidias.push(m));

  if(_galeriaMidias.length === 0){
    _galeriaMidias.push({ tipo: 'foto', url: 'https://api.dicebear.com/7.x/shapes/svg?seed=' + encodeURIComponent(p.nome) });
  }

  _galeriaIndiceAtual = (indiceInicial > 0 && indiceInicial < _galeriaMidias.length) ? indiceInicial : 0;
  document.getElementById('overlay-galeria-produto').style.display = 'flex';
  _prepararArrastarGaleriaV();
  renderGaleriaMiniaturas();
  mostrarMidiaGaleriaAtual();
}

// Na foto grande também: arrastar o dedo pro lado passa pra próxima/anterior
function _prepararArrastarGaleriaV(){
  const ov = document.getElementById('overlay-galeria-produto');
  if(!ov || ov._arrastarPronto) return;
  ov._arrastarPronto = true;
  let x0 = null, y0 = null;
  ov.addEventListener('touchstart', ev => {
    if(ev.target.closest('#galeria-miniaturas')) { x0 = null; return; }
    const t = ev.touches[0]; x0 = t.clientX; y0 = t.clientY;
  }, { passive: true });
  ov.addEventListener('touchend', ev => {
    if(x0 === null || _galeriaMidias.length < 2) return;
    const t = ev.changedTouches[0];
    const dx = t.clientX - x0, dy = t.clientY - y0;
    x0 = null;
    if(Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) navegarGaleriaProduto(dx < 0 ? 1 : -1);
  }, { passive: true });
}

function fecharGaleriaProduto(){
  document.getElementById('galeria-video').pause();
  document.getElementById('overlay-galeria-produto').style.display = 'none';
}

function navegarGaleriaProduto(direcao){
  _galeriaIndiceAtual = (_galeriaIndiceAtual + direcao + _galeriaMidias.length) % _galeriaMidias.length;
  mostrarMidiaGaleriaAtual();
}

function irParaMidiaGaleria(indice){
  _galeriaIndiceAtual = indice;
  mostrarMidiaGaleriaAtual();
}

function mostrarMidiaGaleriaAtual(){
  const midia = _galeriaMidias[_galeriaIndiceAtual];
  const imgEl = document.getElementById('galeria-imagem');
  const videoEl = document.getElementById('galeria-video');

  videoEl.pause();

  if(midia.tipo === 'video'){
    videoEl.src = midia.url;
    videoEl.style.display = 'block';
    imgEl.style.display = 'none';
  } else {
    imgEl.src = midia.url;
    imgEl.style.display = 'block';
    videoEl.style.display = 'none';
  }

  document.getElementById('galeria-contador').textContent = `${_galeriaIndiceAtual + 1} / ${_galeriaMidias.length}`;

  document.querySelectorAll('#galeria-miniaturas .miniatura-galeria').forEach((el, i) => {
    el.style.opacity = i === _galeriaIndiceAtual ? '1' : '0.4';
    el.style.border = i === _galeriaIndiceAtual ? '2px solid white' : '2px solid transparent';
  });
}

function renderGaleriaMiniaturas(){
  const container = document.getElementById('galeria-miniaturas');
  if(_galeriaMidias.length <= 1){ container.innerHTML = ''; return; }

  container.innerHTML = _galeriaMidias.map((m, i) => `
    <div class="miniatura-galeria" onclick="irParaMidiaGaleria(${i})" style="width:48px; height:48px; flex-shrink:0; border-radius:6px; overflow:hidden; cursor:pointer; opacity:0.4;">
      ${m.tipo === 'video'
        ? `<video src="${escapeHtmlV(m.url)}" style="width:100%; height:100%; object-fit:cover;"></video>`
        : `<img src="${escapeHtmlV(m.url)}" style="width:100%; height:100%; object-fit:cover;">`}
    </div>
  `).join('');
}

// Navegação por teclado (setas do teclado) quando a galeria está aberta
document.addEventListener('keydown', (e) => {
  const galeriaAberta = document.getElementById('overlay-galeria-produto') && document.getElementById('overlay-galeria-produto').style.display === 'flex';
  if(!galeriaAberta) return;
  if(e.key === 'ArrowLeft') navegarGaleriaProduto(-1);
  if(e.key === 'ArrowRight') navegarGaleriaProduto(1);
  if(e.key === 'Escape') fecharGaleriaProduto();
});

function onFotoProdutoLinkChange(){
  const url = document.getElementById('p-foto').value.trim();
  const preview = document.getElementById('p-foto-preview');
  if(url && !/^https?:\/\//i.test(url)){
    preview.style.display = 'none';
    return;
  }
  if(url){ preview.src = url; preview.style.display = 'block'; }
  else { preview.style.display = 'none'; }
}

async function gerarFotoProdutoComIA(){
  const nome = document.getElementById('p-nome').value.trim();
  const descricao = document.getElementById('p-descricao').value.trim();
  const categoria = document.getElementById('p-categoria').value.trim();
  const msg = document.getElementById('p-foto-ia-msg');

  if(!nome){ msg.textContent = 'Preencha o nome do produto primeiro.'; return; }

  msg.textContent = '🎨 Gerando foto, aguarde (pode levar até 30 segundos)...';
  msg.style.color = '#6b46c1';

  try{
    const { data: { session } } = await supabaseClientV.auth.getSession();
    const resp = await fetch('/.netlify/functions/gerar-foto-produto-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ nomeProduto: nome, descricaoProduto: descricao, categoria, profissionalId: document.getElementById('p-profissional').value })
    });
    const data = await resp.json();

    if(!resp.ok || data.error){
      msg.textContent = '⚠️ ' + (data.error || 'Erro ao gerar a foto');
      msg.style.color = '#a4402f';
      return;
    }

    document.getElementById('p-foto').value = data.fotoUrl;
    onFotoProdutoLinkChange();
    msg.textContent = '✓ Foto gerada! Confira se ficou boa antes de salvar.';
    msg.style.color = 'var(--verde-escuro)';
  } catch(e){
    console.error(e);
    msg.textContent = '⚠️ Erro ao gerar a foto. Tenta de novo.';
    msg.style.color = '#a4402f';
  }
}

// O formulário usa "novalidate": a validação do próprio navegador mostrava
// o aviso lá no topo do formulário (fora da tela no celular) e o botão
// "Salvar produto" parecia não fazer nada. Agora o aviso aparece do lado
// do botão e a tela rola até o campo com problema.
function avisarCampoProduto(campoId, texto){
  const msg = document.getElementById('p-msg');
  msg.textContent = texto;
  msg.style.color = '#a4402f';
  const campo = document.getElementById(campoId);
  if(campo){
    campo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { try{ campo.focus(); } catch(e){} }, 400);
  }
  return false;
}

// Quando o estoque zera, o produto vai sozinho pra "Em exposição" (sem
// botão de carrinho). Antes, ao repor o estoque, ele continuava em
// exposição até a pessoa achar e marcar de novo "Este produto está à
// venda". Agora: se o produto estava SEM estoque (0) e o dono colocou
// estoque maior que zero, volta a ficar à venda automaticamente.
function _disponivelVendaAoSalvarV(id){
  const marcado = document.getElementById('p-disponivel-venda').checked;
  if(marcado || !id) return marcado;
  const estoqueTexto = document.getElementById('p-estoque').value.trim();
  const estoqueNovo = estoqueTexto === '' ? null : parseInt(estoqueTexto, 10);
  const antes = (produtos || []).find(p => p.id === id);
  const estavaZerado = antes && antes.estoque_quantidade === 0;
  if(estavaZerado && estoqueNovo > 0) return true;
  return marcado;
}

async function salvarProduto(e){
  e.preventDefault();
  const msg = document.getElementById('p-msg');
  msg.style.color = '';
  try{
    return await salvarProdutoNucleo();
  } catch(err){
    // Antes, qualquer erro aqui dentro morria em silêncio e o botão
    // parecia travado — agora aparece a mensagem.
    console.error('erro ao salvar produto:', err);
    msg.style.color = '#a4402f';
    msg.textContent = 'Erro ao salvar: ' + (err && err.message ? err.message : 'tente de novo');
    return false;
  }
}

async function salvarProdutoNucleo(){
  const msg = document.getElementById('p-msg');
  const id = document.getElementById('p-id').value;

  if(!document.getElementById('p-profissional').value) return avisarCampoProduto('p-profissional', 'Escolha a empresa do produto (lá no topo do formulário).');
  if(!document.getElementById('p-nome').value.trim()) return avisarCampoProduto('p-nome', 'Preencha o nome do produto (lá no topo do formulário).');
  const qtdTexto = document.getElementById('p-quantidade').value.trim();
  if(document.getElementById('p-quantidade').validity.badInput || (qtdTexto !== '' && !(parseFloat(qtdTexto) >= 0))) return avisarCampoProduto('p-quantidade', 'A quantidade precisa ser um número (ex: 1 ou 0.5).');
  const estoqueCampo = document.getElementById('p-estoque');
  const estoqueTexto = estoqueCampo.value.trim();
  if(estoqueCampo.validity.badInput || (estoqueTexto !== '' && !/^\d+$/.test(estoqueTexto))) return avisarCampoProduto('p-estoque', 'O estoque precisa ser um número inteiro (ex: 20), sem vírgula — ou deixe vazio.');

  const payload = {
    profissional_id: document.getElementById('p-profissional').value,
    nome: document.getElementById('p-nome').value.trim(),
    marca: document.getElementById('p-marca').value.trim() || null,
    data_validade: (document.getElementById('p-validade') || {}).value || null,
    codigo_fiscal: document.getElementById('p-codigo-fiscal').value.trim() || null,
    cfop: document.getElementById('p-cfop').value.trim() || null,
    csosn_cst: document.getElementById('p-csosn-cst').value.trim() || null,
    descricao: document.getElementById('p-descricao').value.trim() || null,
    categoria: document.getElementById('p-categoria').value.trim() || null,
    unidade_medida: document.getElementById('p-unidade-medida').value,
    quantidade: parseFloat(document.getElementById('p-quantidade').value) || 1,
    estoque_quantidade: document.getElementById('p-estoque').value.trim() === '' ? null : parseInt(document.getElementById('p-estoque').value, 10),
    preco: document.getElementById('p-preco').value.trim() || null,
    foto: document.getElementById('p-foto').value.trim() || null,
    codigo_barras: document.getElementById('p-codigo-barras').value.trim() || null,
    link_externo: document.getElementById('p-link-externo').value.trim() || null,
    disponivel_venda: _disponivelVendaAoSalvarV(id),
    visivel_guiazap: document.getElementById('p-visivel-guiazap-interno').checked ? false : true,
    no_cardapio_bot: document.getElementById('p-cardapio-bot').checked,
    variacoes: coletarVariacoesProduto(),
    adicionais: coletarAdicionaisProduto(),
    categorias_extra: coletarCategoriasExtraProduto(),
    midias_extra: _midiasExtraProduto,
    produto_18_mais: document.getElementById('p-18mais').checked
  };

  if(!payload.nome || !payload.profissional_id){ msg.textContent = 'Preencha o nome do produto.'; return false; }
  if(payload.foto && !/^https?:\/\//i.test(payload.foto)){ msg.textContent = 'O link da foto precisa começar com http:// ou https://'; return false; }
  if(payload.link_externo && !/^https?:\/\//i.test(payload.link_externo)){ msg.textContent = 'O link externo de compra precisa começar com http:// ou https://'; return false; }
  if(payload.link_externo && payload.link_externo.includes('@')){ msg.textContent = 'Link inválido — não pode conter "@" (isso é usado em golpes de phishing pra esconder o destino real do link).'; return false; }

  msg.textContent = 'salvando...';
  let error;
  if(id){
    ({ error } = await supabaseClientV.from('produtos').update(payload).eq('id', id));
  } else {
    let novo;
    ({ data: novo, error } = await supabaseClientV.from('produtos').insert(payload).select('id').single());
    if(novo && novo.id) window._ultimoProdutoNovoIdV = novo.id;
  }
  if(error){
    console.error(error);
    window._cadastroProdutoVozFotoDepoisV = false;
    if(typeof _vozVitrineAtiva !== 'undefined' && _vozVitrineAtiva) falarVozVitrine('Não consegui salvar: ' + (error.message || 'tente de novo') + '.');
    msg.style.color = '#a4402f';
    msg.textContent = 'Erro ao salvar produto: ' + (error.message || error.details || error.code || 'tente de novo');
    return false;
  }

  // Contribui com o catálogo colaborativo de código de barras, pra ajudar outras empresas depois
  if(payload.codigo_barras){
    await contribuirCatalogoBarcode(payload.codigo_barras, payload.nome, payload.marca, payload.foto, payload.descricao);
  }

  msg.textContent = id ? 'produto atualizado!' : 'produto anunciado!';
  await loadProdutos();
  setTimeout(fecharFormProduto, 1200);

  // Veio do "anunciar produto" por voz: já pergunta da foto
  if(!id && window._cadastroProdutoVozFotoDepoisV){
    window._cadastroProdutoVozFotoDepoisV = false;
    const novoP = produtos.find(x => x.id === window._ultimoProdutoNovoIdV);
    if(novoP && !payload.foto){
      _estadoEdicaoProdutoVoz = { etapa: 'foto_jeito', produtoId: novoP.id, destino: 'principal' };
      falarVozVitrine('Produto anunciado! Agora a foto do ' + novoP.nome + ': fala "câmera" pra tirar agora, "galeria" pra escolher do celular, "gerar com IA", ou "sem foto".');
    } else {
      falarVozVitrine('Produto anunciado!');
    }
  }

  // Se for produto NOVO (não edição) numa empresa Premium, avisa quem segue por e-mail e push
  if(!id){
    const { data: { session: sessaoNotif } } = await supabaseClientV.auth.getSession();
    fetch('/.netlify/functions/notificar-seguidores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessaoNotif ? sessaoNotif.access_token : ''}` },
      body: JSON.stringify({
        profissionalId: payload.profissional_id,
        tipo: 'produto',
        titulo: payload.nome,
        foto: payload.foto
      })
    }).catch(e => console.error('erro ao notificar seguidores', e));

    fetch('/.netlify/functions/enviar-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessaoNotif ? sessaoNotif.access_token : ''}` },
      body: JSON.stringify({
        titulo: '🛍️ Novidade de quem você segue!',
        mensagem: payload.nome,
        url: '/vitrine.html',
        profissionalId: payload.profissional_id
      })
    }).catch(e => console.error('erro ao enviar push', e));
  }

  return false;
}

function normalizarTextoV(str){
  return (str || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function escapeHtmlV(str){
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

// ---------- CARRINHO DE COMPRAS ----------

let carrinhoV = [];

// Cada conta (ou visitante sem login) tem seu próprio carrinho — sem isso,
// trocar de conta no mesmo navegador mostrava o carrinho de outra pessoa
function chaveCarrinhoV(){
  return 'carrinho_vitrine_' + (currentUserV ? currentUserV.id : 'visitante');
}

function carregarCarrinhoDoUsuarioAtual(){
  carrinhoV = JSON.parse(localStorage.getItem(chaveCarrinhoV()) || '[]');
  atualizarBadgeCarrinho();
}

function salvarCarrinhoV(){
  localStorage.setItem(chaveCarrinhoV(), JSON.stringify(carrinhoV));
  atualizarBadgeCarrinho();
}

function precoTextoParaNumeroV(precoTexto){
  if(!precoTexto) return 0;
  let limpo = String(precoTexto).replace(/[^0-9,.]/g, '');
  if(limpo.includes(',')) limpo = limpo.replace(/\./g, '').replace(',', '.');
  return parseFloat(limpo) || 0;
}

// Decide se precisa abrir o modal de opções (variação/adicionais) antes de
// adicionar, ou se pode adicionar direto (produto sem nenhuma opção)
let _opcoesProdutoAtualId = null;

// Soma a quantidade de todas as combinações desse produto no carrinho
// (produtos com variação/adicional podem ter vários "chaveItem" diferentes
// pro mesmo produtoId — aqui soma tudo, só pra mostrar o total no card)
function quantidadeTotalNoCarrinho(produtoId){
  return carrinhoV.filter(i => i.produtoId === produtoId).reduce((soma, i) => soma + i.quantidade, 0);
}

function renderBotaoCarrinhoProduto(p){
  const temOpcoes = (p.variacoes && p.variacoes.length > 0) || (p.adicionais && p.adicionais.length > 0);
  const quantidade = quantidadeTotalNoCarrinho(p.id);

  // Produto com variação/adicional sempre abre a telinha de escolha (não dá
  // pra usar um +/- simples, já que cada combinação é um item diferente) —
  // mas mostra quantos já tem no carrinho, pra não precisar abrir pra checar
  if(temOpcoes){
    return `
      <button type="button" class="btn-comprar-externo" style="background:#0f766e; border:none; cursor:pointer; width:100%;" onclick="prepararAdicionarAoCarrinho('${p.id}')">🛒 Adicionar ao carrinho</button>
      ${quantidade > 0 ? `<div style="text-align:center; font-size:0.75rem; color:var(--verde-escuro); font-weight:700; margin-top:4px;">${quantidade} no carrinho</div>` : ''}
    `;
  }

  // Produto simples: assim que tiver pelo menos 1 no carrinho, troca o
  // botão por um contador direto no card — evita precisar abrir o carrinho
  // só pra ver/ajustar a quantidade
  if(quantidade === 0){
    return `<button type="button" class="btn-comprar-externo" style="background:#0f766e; border:none; cursor:pointer; width:100%;" onclick="prepararAdicionarAoCarrinho('${p.id}')">🛒 Adicionar ao carrinho</button>`;
  }

  return `
    <div style="display:flex; align-items:center; justify-content:center; gap:10px; background:#0f766e; border-radius:8px; padding:6px;">
      <button type="button" onclick="ajustarQuantidadeCardProduto('${p.id}', -1)" style="width:28px; height:28px; border-radius:50%; border:none; background:white; color:#0f766e; font-weight:800; font-size:1rem; cursor:pointer;">−</button>
      <span style="color:white; font-weight:800; min-width:20px; text-align:center;">${quantidade}</span>
      <button type="button" onclick="ajustarQuantidadeCardProduto('${p.id}', 1)" style="width:28px; height:28px; border-radius:50%; border:none; background:white; color:#0f766e; font-weight:800; font-size:1rem; cursor:pointer;">+</button>
    </div>
  `;
}

function ajustarQuantidadeCardProduto(produtoId, delta){
  const item = carrinhoV.find(i => i.produtoId === produtoId);
  if(delta > 0){
    if(item){
      item.quantidade++;
    } else {
      adicionarAoCarrinho(produtoId);
      return; // adicionarAoCarrinho já salva e re-renderiza sozinho
    }
  } else if(item){
    item.quantidade--;
    if(item.quantidade <= 0){
      carrinhoV = carrinhoV.filter(i => i.chaveItem !== item.chaveItem);
    }
  }
  salvarCarrinhoV();
  renderProdutos();
}

function prepararAdicionarAoCarrinho(produtoId){
  const p = produtos.find(x => x.id === produtoId);
  if(!p) return;

  const temVariacoes = p.variacoes && p.variacoes.length > 0;
  const temAdicionais = p.adicionais && p.adicionais.length > 0;

  if(!temVariacoes && !temAdicionais){
    adicionarAoCarrinho(produtoId);
    return;
  }

  _opcoesProdutoAtualId = produtoId;
  document.getElementById('opcoes-produto-nome').textContent = p.nome;

  let html = '';
  if(temVariacoes){
    html += `<div style="font-weight:700; font-size:0.85rem; margin-bottom:8px;">Escolha uma opção:</div>`;
    html += p.variacoes.map((v, i) => `
      <label style="display:flex; align-items:center; gap:10px; padding:10px; border:1.5px solid #ddd; border-radius:10px; margin-bottom:8px; cursor:pointer;">
        <input type="radio" name="opcao-variacao" value="${i}" ${i === 0 ? 'checked' : ''}>
        <span style="flex:1;">${escapeHtmlV(v.nome)}</span>
        <b>R$ ${escapeHtmlV(v.preco)}</b>
      </label>
    `).join('');
  }
  if(temAdicionais){
    html += `<div style="font-weight:700; font-size:0.85rem; margin:14px 0 8px;">Adicionais (opcional):</div>`;
    html += p.adicionais.map((a, i) => `
      <label style="display:flex; align-items:center; gap:10px; padding:10px; border:1.5px solid #ddd; border-radius:10px; margin-bottom:8px; cursor:pointer;">
        <input type="checkbox" class="opcao-adicional" value="${i}">
        <span style="flex:1;">${escapeHtmlV(a.nome)}</span>
        <b>+ R$ ${escapeHtmlV(a.preco)}</b>
      </label>
    `).join('');
  }

  document.getElementById('opcoes-produto-conteudo').innerHTML = html;
  document.getElementById('overlay-opcoes-produto').style.display = 'flex';
}

function fecharOpcoesProduto(){
  document.getElementById('overlay-opcoes-produto').style.display = 'none';
  _opcoesProdutoAtualId = null;
}

function confirmarAdicionarComOpcoes(){
  if(!_opcoesProdutoAtualId) return;
  const p = produtos.find(x => x.id === _opcoesProdutoAtualId);
  if(!p) return;

  const radioMarcado = document.querySelector('input[name="opcao-variacao"]:checked');
  const varianteEscolhida = (p.variacoes && p.variacoes.length > 0 && radioMarcado) ? p.variacoes[parseInt(radioMarcado.value)] : null;

  const checkboxesMarcados = document.querySelectorAll('.opcao-adicional:checked');
  const adicionaisEscolhidos = Array.from(checkboxesMarcados).map(cb => p.adicionais[parseInt(cb.value)]);

  adicionarAoCarrinho(_opcoesProdutoAtualId, varianteEscolhida, adicionaisEscolhidos);
  fecharOpcoesProduto();
}

function adicionarAoCarrinho(produtoId, varianteEscolhida, adicionaisEscolhidos){
  const p = produtos.find(x => x.id === produtoId);
  if(!p) return;

  adicionaisEscolhidos = adicionaisEscolhidos || [];

  // Preço final = preço da variação escolhida (ou o preço padrão do produto)
  // + soma dos adicionais escolhidos
  const precoBase = varianteEscolhida ? varianteEscolhida.preco : precoAtualV(p);
  const precoFinal = (precoTextoParaNumeroV(precoBase) + adicionaisEscolhidos.reduce((soma, a) => soma + precoTextoParaNumeroV(a.preco), 0)).toFixed(2).replace('.', ',');

  // Nome exibido inclui a variação e os adicionais escolhidos, pra diferenciar no carrinho
  const nomeExibido = p.nome + (varianteEscolhida ? ` (${varianteEscolhida.nome})` : '') + (adicionaisEscolhidos.length > 0 ? ' + ' + adicionaisEscolhidos.map(a => a.nome).join(' + ') : '');

  // Chave única pra diferenciar itens do mesmo produto com opções diferentes
  // (ex: X-Tudo sem adicional vs X-Tudo com bacon são itens separados no carrinho)
  const chaveItem = produtoId + '::' + (varianteEscolhida ? varianteEscolhida.nome : '') + '::' + adicionaisEscolhidos.map(a => a.nome).sort().join(',');

  const itemExistente = carrinhoV.find(i => i.chaveItem === chaveItem);
  if(itemExistente){
    itemExistente.quantidade++;
  } else {
    carrinhoV.push({
      chaveItem,
      produtoId: p.id,
      nome: nomeExibido,
      preco: precoFinal,
      foto: p.foto || '',
      profissionalId: p.profissional_id,
      empresaNome: p.profissionais ? p.profissionais.name : 'Empresa',
      // opções escolhidas, separadas — o servidor usa isso pra recalcular
      // o preço certo (o "preco" acima é só pra mostrar no carrinho)
      variacao: varianteEscolhida ? varianteEscolhida.nome : '',
      adicionais: adicionaisEscolhidos.map(a => a.nome),
      quantidade: 1
    });
  }
  salvarCarrinhoV();
  renderProdutos();

  // Pequeno feedback visual de confirmação
  const badge = document.getElementById('badge-carrinho');
  if(badge){
    badge.style.transform = 'scale(1.4)';
    setTimeout(() => { badge.style.transform = 'scale(1)'; }, 200);
  }

  sugerirComplementoCarrinho(p.profissional_id);
}

let _ultimaEmpresaSugerida = null;
async function sugerirComplementoCarrinho(profissionalId){
  // Não repete sugestão pra mesma empresa toda vez que adiciona mais um
  // item — só uma vez por "sessão" de compras naquela empresa
  if(_ultimaEmpresaSugerida === profissionalId) return;
  _ultimaEmpresaSugerida = profissionalId;

  try{
    const itensDessaEmpresa = carrinhoV.filter(i => i.profissionalId === profissionalId);

    const resp = await fetch('/.netlify/functions/sugerir-complemento-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profissionalId, itensNoCarrinho: itensDessaEmpresa })
    });
    if(!resp.ok) return;
    const resultado = await resp.json();
    if(resultado.sugestao){
      mostrarBannerSugestaoComplemento(resultado.sugestao);
    }
  } catch(e){ /* silencioso — é só uma sugestão a mais, não pode travar nada */ }
}

function mostrarBannerSugestaoComplemento(sugestao){
  let banner = document.getElementById('banner-sugestao-complemento');
  if(!banner){
    banner = document.createElement('div');
    banner.id = 'banner-sugestao-complemento';
    banner.style.cssText = 'position:fixed; bottom:80px; left:12px; right:12px; max-width:420px; margin:0 auto; background:#0f766e; color:white; border-radius:12px; padding:12px 14px; z-index:1600; box-shadow:0 4px 16px rgba(0,0,0,0.2); display:flex; align-items:center; gap:10px; font-size:0.85rem;';
    document.body.appendChild(banner);
  }
  banner.innerHTML = `
    <span style="flex:1;">🤖 ${escapeHtmlV(sugestao.frase || ('Que tal ' + sugestao.nome + '?'))}</span>
    <button type="button" onclick="adicionarAoCarrinho('${sugestao.id}'); document.getElementById('banner-sugestao-complemento').remove();" style="background:white; color:#0f766e; border:none; border-radius:8px; padding:6px 10px; font-weight:700; font-size:0.8rem; cursor:pointer; white-space:nowrap;">Adicionar</button>
    <button type="button" onclick="document.getElementById('banner-sugestao-complemento').remove();" style="background:transparent; border:none; color:white; font-size:1rem; cursor:pointer;">✕</button>
  `;
  setTimeout(() => { const b = document.getElementById('banner-sugestao-complemento'); if(b) b.remove(); }, 12000);
}

function removerDoCarrinho(chaveItem){
  carrinhoV = carrinhoV.filter(i => i.chaveItem !== chaveItem);
  salvarCarrinhoV();
  renderCarrinho();
}

function alterarQuantidadeCarrinho(chaveItem, delta){
  const item = carrinhoV.find(i => i.chaveItem === chaveItem);
  if(!item) return;
  item.quantidade += delta;
  if(item.quantidade <= 0){
    removerDoCarrinho(chaveItem);
    return;
  }
  salvarCarrinhoV();
  renderCarrinho();
}

function atualizarBadgeCarrinho(){
  const btn = document.getElementById('btn-carrinho-flutuante');
  const badge = document.getElementById('badge-carrinho');
  if(!btn || !badge) return;
  const total = carrinhoV.reduce((soma, i) => soma + i.quantidade, 0);
  badge.textContent = total > 99 ? '99+' : total;
  btn.style.display = total > 0 ? 'block' : 'none';
}

function abrirCarrinho(){
  renderCarrinho();
  document.getElementById('overlay-carrinho').style.display = 'flex';
  const btnPapo = document.querySelector('.btn-chat-flutuante');
  if(btnPapo) btnPapo.style.setProperty('display', 'none', 'important');
}

function fecharCarrinho(){
  document.getElementById('overlay-carrinho').style.display = 'none';
  const btnPapo = document.querySelector('.btn-chat-flutuante');
  if(btnPapo) btnPapo.style.removeProperty('display');
}

function renderCarrinho(){
  const container = document.getElementById('carrinho-conteudo');
  if(carrinhoV.length === 0){
    container.innerHTML = '<p style="text-align:center; color:#999; padding:30px 0;">Seu carrinho está vazio.</p>';
    return;
  }

  // Agrupa por empresa, já que cada pedido é fechado com um vendedor por vez
  const porEmpresa = {};
  carrinhoV.forEach(item => {
    if(!porEmpresa[item.profissionalId]) porEmpresa[item.profissionalId] = { empresaNome: item.empresaNome, itens: [] };
    porEmpresa[item.profissionalId].itens.push(item);
  });

  container.innerHTML = Object.entries(porEmpresa).map(([profissionalId, grupo]) => {
    const totalGrupo = grupo.itens.reduce((soma, i) => soma + precoTextoParaNumeroV(i.preco) * i.quantidade, 0);
    const linhasItens = grupo.itens.map(item => `
      <div style="display:flex; align-items:center; gap:10px; padding:8px 0; border-bottom:1px solid #f2f2f2;">
        <img src="${escapeHtmlV(item.foto || 'https://via.placeholder.com/50')}" style="width:46px; height:46px; border-radius:8px; object-fit:cover; flex-shrink:0;">
        <div style="flex:1; min-width:0;">
          <div style="font-size:0.85rem; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtmlV(item.nome)}</div>
          <div style="font-size:0.78rem; color:#888;">R$ ${escapeHtmlV(item.preco)} cada</div>
        </div>
        <div style="display:flex; align-items:center; gap:6px;">
          <button type="button" onclick="alterarQuantidadeCarrinho('${item.chaveItem}', -1)" style="width:26px; height:26px; border-radius:50%; border:1px solid #ddd; background:white; cursor:pointer;">−</button>
          <span style="min-width:18px; text-align:center; font-weight:700; font-size:0.85rem;">${item.quantidade}</span>
          <button type="button" onclick="alterarQuantidadeCarrinho('${item.chaveItem}', 1)" style="width:26px; height:26px; border-radius:50%; border:1px solid #ddd; background:white; cursor:pointer;">+</button>
        </div>
      </div>
    `).join('');

    return `
      <div style="margin-bottom:18px;">
        <div style="font-weight:800; font-size:0.9rem; color:var(--verde-escuro); margin-bottom:4px;">🏪 ${escapeHtmlV(grupo.empresaNome)}</div>
        ${linhasItens}
        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:10px;">
          <span style="font-weight:700; font-size:0.9rem;">Subtotal: R$ ${totalGrupo.toFixed(2).replace('.', ',')}</span>
          <button type="button" onclick="finalizarPedidoCarrinho('${profissionalId}')" style="background:var(--verde-whats); color:white; border:none; padding:9px 16px; border-radius:8px; font-weight:700; font-size:0.82rem; cursor:pointer;">Finalizar pedido</button>
        </div>
      </div>
    `;
  }).join('');
}

// ---------- MODAIS DE ENTREGA (substituem os popups feios do navegador) ----------

let _resolverEscolhaEntregaCallback = null;
function abrirModalEscolhaEntrega(){
  document.getElementById('overlay-escolha-entrega').style.display = 'flex';
  return new Promise(resolve => { _resolverEscolhaEntregaCallback = resolve; });
}
function resolverEscolhaEntrega(quer){
  document.getElementById('overlay-escolha-entrega').style.display = 'none';
  if(_resolverEscolhaEntregaCallback) _resolverEscolhaEntregaCallback(quer);
}

let _resolverEnderecoCallback = null;
let _latLngEntregaManual = null;
function abrirModalEndereco(){
  ['end-cep','end-rua','end-numero','end-complemento','end-bairro','end-cidade','end-estado','end-referencia'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('end-cep-msg').textContent = '';
  document.getElementById('end-localizacao-msg').textContent = '';
  _latLngEntregaManual = null;
  document.getElementById('overlay-endereco-entrega').style.display = 'flex';
  return new Promise(resolve => { _resolverEnderecoCallback = resolve; });
}
function resolverEndereco(resultado){
  document.getElementById('overlay-endereco-entrega').style.display = 'none';
  if(_resolverEnderecoCallback) _resolverEnderecoCallback(resultado);
}

// ---------- MAPA DE LOCALIZAÇÃO EXATA (endereço de entrega) ----------

let _mapaEntrega = null;
let _marcadorEntrega = null;

function abrirMapaLocalizacaoEntrega(){
  document.getElementById('overlay-mapa-entrega').style.display = 'flex';
  const latInicial = _latLngEntregaManual ? _latLngEntregaManual[0] : -14.235;
  const lngInicial = _latLngEntregaManual ? _latLngEntregaManual[1] : -51.9253;
  const zoomInicial = _latLngEntregaManual ? 17 : 4;

  setTimeout(() => {
    if(!_mapaEntrega){
      _mapaEntrega = L.map('mapa-entrega-area').setView([latInicial, lngInicial], zoomInicial);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(_mapaEntrega);
      _marcadorEntrega = L.marker([latInicial, lngInicial], { draggable: true }).addTo(_mapaEntrega);
      _mapaEntrega.on('click', (e) => { _marcadorEntrega.setLatLng(e.latlng); });
    } else {
      _mapaEntrega.invalidateSize();
      _mapaEntrega.setView([latInicial, lngInicial], zoomInicial);
      _marcadorEntrega.setLatLng([latInicial, lngInicial]);
    }
  }, 100);
}

function fecharMapaLocalizacaoEntrega(){
  document.getElementById('overlay-mapa-entrega').style.display = 'none';
}

function usarMinhaLocalizacaoEntrega(){
  if(!navigator.geolocation){ alert('Seu navegador não suporta GPS.'); return; }
  navigator.geolocation.getCurrentPosition((pos) => {
    const latlng = [pos.coords.latitude, pos.coords.longitude];
    _mapaEntrega.setView(latlng, 18);
    _marcadorEntrega.setLatLng(latlng);
  }, () => {
    alert('Não consegui pegar sua localização. Permite o acesso ao GPS, ou marca manualmente no mapa.');
  });
}

async function salvarEnderecoNaRedeConfirmadosV(rua, numero, cidade, estado, latitude, longitude){
  try{
    const partes = [rua, numero, cidade, estado].map(p => (p || '').toString().trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' '));
    const chave = partes.filter(Boolean).join('|');
    if(!chave) return;

    const enderecoOriginal = [rua, numero, cidade, estado].filter(Boolean).join(', ');

    await supabaseClientV.from('enderecos_confirmados_mapa').upsert({
      endereco_normalizado: chave,
      endereco_original: enderecoOriginal,
      latitude,
      longitude,
      cidade: cidade || null,
      estado: estado || null,
      atualizado_em: new Date().toISOString()
    }, { onConflict: 'endereco_normalizado' });
  } catch(e){
    console.error('erro ao salvar endereço na rede compartilhada', e);
  }
}

function confirmarLocalizacaoEntrega(){
  const pos = _marcadorEntrega.getLatLng();
  _latLngEntregaManual = [pos.lat, pos.lng];
  document.getElementById('end-localizacao-msg').textContent = `✓ Localização marcada (${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)})`;

  const rua = document.getElementById('end-rua').value.trim();
  const numero = document.getElementById('end-numero').value.trim();
  const cidade = document.getElementById('end-cidade').value.trim();
  const estado = document.getElementById('end-estado').value.trim();
  salvarEnderecoNaRedeConfirmadosV(rua, numero, cidade, estado, pos.lat, pos.lng);

  fecharMapaLocalizacaoEntrega();
}

function mascaraCepEndereco(event){
  let v = event.target.value.replace(/\D/g, '').slice(0, 8);
  if(v.length > 5) v = v.slice(0, 5) + '-' + v.slice(5);
  event.target.value = v;
}

async function buscarCepEndereco(){
  const cep = document.getElementById('end-cep').value.replace(/\D/g, '');
  const msg = document.getElementById('end-cep-msg');
  if(cep.length !== 8){ msg.textContent = cep.length > 0 ? 'CEP deve ter 8 números' : ''; return; }

  msg.textContent = 'buscando...';
  try{
    const resp = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    const data = await resp.json();
    if(data.erro){ msg.textContent = 'CEP não encontrado — preencha manualmente'; return; }

    document.getElementById('end-rua').value = data.logradouro || '';
    document.getElementById('end-bairro').value = data.bairro || '';
    document.getElementById('end-cidade').value = data.localidade || '';
    document.getElementById('end-estado').value = data.uf || '';
    msg.textContent = '✓ Endereço encontrado';
    document.getElementById('end-numero').focus();
  } catch(e){
    msg.textContent = 'erro ao buscar CEP, preencha manualmente';
  }
}

function confirmarEnderecoEntrega(){
  const rua = document.getElementById('end-rua').value.trim();
  const numero = document.getElementById('end-numero').value.trim();
  const complemento = document.getElementById('end-complemento').value.trim();
  const bairro = document.getElementById('end-bairro').value.trim();
  const cidade = document.getElementById('end-cidade').value.trim();
  const estado = document.getElementById('end-estado').value.trim();
  const referencia = document.getElementById('end-referencia').value.trim();

  if(!rua || !numero || !bairro || !cidade || !estado){
    alert('Preenche pelo menos rua, número, bairro, cidade e estado.');
    return;
  }

  const enderecoCompleto = `${rua}, ${numero}${complemento ? ' - ' + complemento : ''}, ${bairro}, ${cidade} - ${estado}${referencia ? ' (Referência: ' + referencia + ')' : ''}`;
  resolverEndereco({
    texto: enderecoCompleto,
    referencia: referencia || null,
    latitude: _latLngEntregaManual ? _latLngEntregaManual[0] : null,
    longitude: _latLngEntregaManual ? _latLngEntregaManual[1] : null
  });
}

async function finalizarPedidoCarrinho(profissionalId){
  if(!currentUserV){
    alert('Você precisa estar logado pra finalizar um pedido. Faça login no GuiaZap primeiro.');
    return;
  }

  const itensDaEmpresa = carrinhoV.filter(i => i.profissionalId === profissionalId);
  if(itensDaEmpresa.length === 0) return;

  const itensPayload = itensDaEmpresa.map(i => ({ id: i.produtoId, nome: i.nome, preco: i.preco, quantidade: i.quantidade || 1, variacao: (typeof i.variacao === 'string' ? i.variacao : undefined), adicionais: (Array.isArray(i.adicionais) ? i.adicionais : undefined), chave: i.chaveItem }));
  const subtotal = itensDaEmpresa.reduce((soma, i) => soma + precoTextoParaNumeroV(i.preco) * i.quantidade, 0);
  // Confere se essa empresa faz entrega — se fizer, pergunta retirada ou
  // entrega, e calcula o frete de verdade antes de criar o pedido
  const { data: config } = await supabaseClientV.from('atendimento_config').select('*').eq('profissional_id', profissionalId).maybeSingle();

  let taxaEntrega = 0;
  let enderecoEntrega = null;
  let latitudeEntrega = null;
  let longitudeEntrega = null;

  if(config && config.faz_entrega){
    const quer = await abrirModalEscolhaEntrega();
    if(quer){
      const resultadoEndereco = await abrirModalEndereco();
      if(!resultadoEndereco) return;
      const endereco = resultadoEndereco.texto;

      document.getElementById('overlay-calculando-frete').style.display = 'flex';

      try{
        const respFrete = await fetch('/.netlify/functions/calcular-frete-carrinho', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profissionalId, endereco, latitude: resultadoEndereco.latitude, longitude: resultadoEndereco.longitude })
        });
        const dadosFrete = await respFrete.json();
        document.getElementById('overlay-calculando-frete').style.display = 'none';

        if(!dadosFrete.encontrado){
          // Mostra o motivo que a function devolveu (ex: "empresa sem
          // localização cadastrada" ou "endereço não localizado") — antes
          // aparecia sempre a mesma mensagem e não dava pra saber o porquê.
          const motivoFrete = dadosFrete.motivo || dadosFrete.error || '';
          alert('⚠️ Não conseguimos calcular o frete pra esse endereço' + (motivoFrete ? ' (' + motivoFrete + ')' : '') + '. O pedido vai ser feito como retirada — combine a entrega direto com o vendedor pelo Papo.');
        } else {
          taxaEntrega = dadosFrete.valorFrete;
          enderecoEntrega = endereco;
          latitudeEntrega = dadosFrete.latitudeCliente;
          longitudeEntrega = dadosFrete.longitudeCliente;
          alert(`📏 Distância: ${dadosFrete.distanciaKm} km\n🛵 Frete: R$ ${taxaEntrega.toFixed(2).replace('.', ',')}`);
        }
      } catch(e){
        console.error(e);
        document.getElementById('overlay-calculando-frete').style.display = 'none';
        alert('⚠️ Erro ao calcular o frete. O pedido vai ser feito como retirada.');
      }
    }
  }

  const total = subtotal + taxaEntrega;

  // Escolhe a forma de pagamento (antes só tinha o link do Mercado Pago;
  // dinheiro/Pix/cartão na hora só existiam no modo voz)
  const forma = await abrirModalFormaPagamentoV({ cfg: config || {}, temEntrega: !!enderecoEntrega, total });
  if(!forma) return; // desistiu — o carrinho continua como estava

  // O pedido é criado no SERVIDOR (preço e frete recalculados lá; o
  // navegador só diz os produtos e as quantidades)
  document.getElementById('overlay-calculando-frete').style.display = 'flex';
  let data = {};
  let respOk = false;
  try{
    const session = await pegarSessaoVitrineValida();
    const resp = await fetch('/.netlify/functions/criar-pedido-vitrine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') },
      body: JSON.stringify({
        profissionalId,
        itens: itensPayload,
        formaPagamento: forma,
        enderecoEntrega,
        latitudeEntrega,
        longitudeEntrega
      })
    });
    data = await resp.json().catch(() => ({}));
    respOk = resp.ok && data.ok;
  } catch(e){
    console.error(e);
  }
  document.getElementById('overlay-calculando-frete').style.display = 'none';

  if(!respOk){
    alert('⚠️ Não consegui fechar o pedido: ' + (data.erro || data.error || 'erro de conexão') + '. Seu carrinho continua guardado, tente de novo.');
    return;
  }

  // Limpa esses itens do carrinho
  carrinhoV = carrinhoV.filter(i => i.profissionalId !== profissionalId);
  salvarCarrinhoV();
  fecharCarrinho();

  const totalTexto = Number(data.total || total).toFixed(2).replace('.', ',');
  if(forma === 'pix'){
    alert(`🎉 Pedido enviado! Total R$ ${totalTexto}.\nVocê vai receber o link de pagamento no Papo em instantes (dá pra pagar com Pix ou cartão).\n🔑 Seu código de confirmação: ${data.codigoConfirmacao}`);
  } else {
    alert(`🎉 Pedido enviado! Total R$ ${totalTexto}, pagamento ${enderecoEntrega ? 'na entrega' : 'na retirada'}.\nA loja vai confirmar pelo Papo.\n🔑 Seu código de confirmação: ${data.codigoConfirmacao}\nGuarde esse código pra informar quando receber.`);
  }
  window.location.href = `chat.html?empresa=${profissionalId}`;
}

// Tela de escolha da forma de pagamento (carrinho, pelo toque). Mostra só
// o que a loja aceita — mesma regra do modo voz e do servidor:
// na RETIRADA pagar na hora sempre vale; na ENTREGA depende da loja.
function abrirModalFormaPagamentoV({ cfg, temEntrega, total }){
  const naHoraPode = !temEntrega || !!cfg.aceita_pagamento_entrega;
  const quando = temEntrega ? 'na entrega' : 'na retirada';
  const opcoes = [{ forma: 'pix', icone: '💳', texto: 'Pagar agora (Pix ou cartão)', sub: 'link do Mercado Pago no Papo' }];
  if(naHoraPode && cfg.aceita_dinheiro !== false) opcoes.push({ forma: 'dinheiro', icone: '💵', texto: `Dinheiro ${quando}`, sub: 'leve o valor certo ou combine o troco no Papo' });
  if(naHoraPode && cfg.aceita_pix !== false) opcoes.push({ forma: 'pix_entrega', icone: '📲', texto: `Pix ${quando}`, sub: 'paga na hora de receber' });
  if(naHoraPode && cfg.aceita_cartao !== false) opcoes.push({ forma: 'cartao_entrega', icone: '🏧', texto: `Cartão ${quando}`, sub: 'na maquininha' });

  return new Promise(resolve => {
    const antigo = document.getElementById('overlay-forma-pagamento');
    if(antigo) antigo.remove();
    const overlay = document.createElement('div');
    overlay.id = 'overlay-forma-pagamento';
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.6); z-index:9998; display:flex; align-items:center; justify-content:center; padding:20px;';
    overlay.innerHTML = `
      <div style="background:white; border-radius:14px; padding:20px; max-width:360px; width:100%; box-shadow:0 10px 40px rgba(0,0,0,0.3);">
        <div style="font-weight:800; font-size:1.05rem; margin-bottom:4px;">Como você quer pagar?</div>
        <div style="font-size:0.85rem; color:#666; margin-bottom:14px;">Total: <strong>R$ ${Number(total).toFixed(2).replace('.', ',')}</strong></div>
        ${opcoes.map(o => `
          <button type="button" data-forma="${o.forma}" style="display:flex; align-items:center; gap:10px; width:100%; text-align:left; padding:12px; margin-bottom:8px; border-radius:10px; border:1px solid #ddd; background:white; cursor:pointer;">
            <span style="font-size:1.4rem;">${o.icone}</span>
            <span><span style="display:block; font-weight:700; font-size:0.95rem;">${o.texto}</span><span style="display:block; font-size:0.78rem; color:#777;">${o.sub}</span></span>
          </button>`).join('')}
        ${!naHoraPode ? '<div style="font-size:0.78rem; color:#7c4a03; background:#fff3cd; padding:8px; border-radius:8px; margin-bottom:8px;">Essa loja não aceita pagamento na entrega — só pagando agora.</div>' : ''}
        <button type="button" data-forma="" style="width:100%; padding:10px; border-radius:8px; border:none; background:#eee; font-weight:700; cursor:pointer;">Voltar</button>
      </div>
    `;
    overlay.addEventListener('click', (ev) => {
      const botao = ev.target.closest('button[data-forma]');
      if(!botao && ev.target !== overlay) return;
      const escolhida = botao ? botao.getAttribute('data-forma') : '';
      overlay.remove();
      resolve(escolhida || null);
    });
    document.body.appendChild(overlay);
  });
}

// Mostra uma tela de aviso antes de abrir um link externo cadastrado pelo
// vendedor — o GuiaZap não verifica esses links, então é importante a pessoa
// ver claramente pra onde vai antes de clicar de verdade, como proteção
// contra links maliciosos/phishing.
function avisarSaidaLinkExterno(url){
  let dominio = url;
  try{ dominio = new URL(url).hostname; } catch(e){ /* usa a url inteira se não conseguir extrair */ }

  if(document.getElementById('overlay-saida-link')) document.getElementById('overlay-saida-link').remove();

  const overlay = document.createElement('div');
  overlay.id = 'overlay-saida-link';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.75); z-index:9999; display:flex; align-items:center; justify-content:center; padding:20px;';
  overlay.innerHTML = `
    <div style="background:white; border-radius:14px; padding:24px 20px; max-width:340px; text-align:center; box-shadow:0 10px 40px rgba(0,0,0,0.3);">
      <div style="font-size:2.2rem; margin-bottom:10px;">⚠️</div>
      <div style="font-weight:800; font-size:1rem; margin-bottom:8px;">Você está saindo do GuiaZap</div>
      <div style="font-size:0.82rem; color:#666; margin-bottom:6px;">Esse link foi cadastrado pelo vendedor e não é verificado pelo GuiaZap:</div>
      <div style="font-size:0.85rem; font-weight:700; color:#0a4a3a; word-break:break-all; background:#f2f2f2; padding:8px; border-radius:8px; margin-bottom:16px;">${escapeHtmlV(dominio)}</div>
      <div style="display:flex; gap:8px;">
        <button type="button" onclick="document.getElementById('overlay-saida-link').remove()" style="flex:1; padding:10px; border-radius:8px; border:1px solid #ddd; background:white; font-weight:700; cursor:pointer;">Cancelar</button>
        <button type="button" onclick="window.open('${escapeHtmlV(url)}', '_blank', 'noopener,noreferrer'); document.getElementById('overlay-saida-link').remove();" style="flex:1; padding:10px; border-radius:8px; border:none; background:var(--verde-whats); color:white; font-weight:700; cursor:pointer;">Continuar</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
}

// ---------- AÇÃO EM MASSA: INCLUIR/REMOVER CATEGORIA DO ROBÔ ----------

function abrirAcaoEmMassaBot(){
  if(meusCadastros.length === 0){
    alert('Você precisa ter uma empresa no Pacote Vendas pra usar isso.');
    return;
  }
  document.getElementById('massa-bot-msg').textContent = '';
  document.getElementById('massa-bot-empresa').innerHTML = meusCadastros.map(c => `<option value="${c.id}">${escapeHtmlV(c.name)}</option>`).join('');
  document.getElementById('overlay-massa-bot').style.display = 'flex';
  carregarCategoriasParaMassa();
}

function fecharAcaoEmMassaBot(){
  document.getElementById('overlay-massa-bot').style.display = 'none';
}

async function carregarCategoriasParaMassa(){
  const profissionalId = document.getElementById('massa-bot-empresa').value;
  const select = document.getElementById('massa-bot-categoria');
  select.innerHTML = '<option value="">Carregando...</option>';

  const { data, error } = await supabaseClientV.from('produtos').select('categoria').eq('profissional_id', profissionalId);
  if(error){ select.innerHTML = '<option value="">Erro ao carregar</option>'; return; }

  const categorias = [...new Set((data || []).map(p => p.categoria || 'Outros'))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  select.innerHTML = categorias.map(c => `<option value="${escapeHtmlV(c)}">${escapeHtmlV(c)}</option>`).join('');
}

async function aplicarAcaoEmMassaBot(incluir){
  const profissionalId = document.getElementById('massa-bot-empresa').value;
  const categoria = document.getElementById('massa-bot-categoria').value;
  const msg = document.getElementById('massa-bot-msg');

  if(!categoria){ msg.textContent = 'Escolha uma categoria.'; return; }

  msg.textContent = 'aplicando...';

  // "Outros" na verdade representa produtos sem categoria (null) — trata os dois casos
  let query = supabaseClientV.from('produtos').update({ no_cardapio_bot: incluir }).eq('profissional_id', profissionalId);
  query = categoria === 'Outros' ? query.or('categoria.is.null,categoria.eq.Outros') : query.eq('categoria', categoria);

  const { error, count } = await query.select('id', { count: 'exact' });
  if(error){ console.error(error); msg.textContent = 'Erro ao aplicar: ' + error.message; return; }

  msg.textContent = `✅ ${incluir ? 'Incluídos' : 'Removidos'} ${count ?? ''} produto(s) da categoria "${categoria}" no robô.`;
  setTimeout(() => { fecharAcaoEmMassaBot(); loadProdutos(); }, 1800);
}

// ---------- IMPORTAR PLANILHA DE PRODUTOS ----------

let _produtosDaPlanilha = [];

function abrirImportarPlanilha(){
  if(meusCadastros.length === 0){
    alert('Você precisa ter uma empresa no Pacote Vendas pra usar isso.');
    return;
  }
  document.getElementById('planilha-empresa').innerHTML = meusCadastros.map(c => `<option value="${c.id}">${escapeHtmlV(c.name)}</option>`).join('');
  document.getElementById('planilha-resultado').innerHTML = '';
  document.getElementById('overlay-importar-planilha').style.display = 'flex';
}

function fecharImportarPlanilha(){
  document.getElementById('overlay-importar-planilha').style.display = 'none';
  _produtosDaPlanilha = [];
}

// Planilha gerada aqui mesmo (antes era um link pra um arquivo que não
// existia no site, e o celular baixava uma página em vez da planilha)
const _COLUNAS_PLANILHA_V = ['Nome', 'Preço', 'Categoria', 'Descrição', 'Foto (link, opcional)', 'Código Externo (opcional)'];
function _salvarPlanilhaV(linhas, nomeArquivo){
  if(typeof XLSX === 'undefined'){ alert('Não consegui montar a planilha agora (a internet bloqueou o leitor de planilhas). Recarrega a página e tenta de novo.'); return; }
  const ws = XLSX.utils.aoa_to_sheet([_COLUNAS_PLANILHA_V, ...linhas]);
  ws['!cols'] = [{ wch: 32 }, { wch: 10 }, { wch: 18 }, { wch: 40 }, { wch: 30 }, { wch: 20 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Produtos');
  XLSX.writeFile(wb, nomeArquivo);
}
function baixarModeloPlanilhaProdutos(){
  _salvarPlanilhaV([
    ['X-Tudo', '25,90', 'Lanches', 'Pão, 2 carnes, queijo, presunto, ovo, bacon e salada', '', ''],
    ['Coca-Cola 2L', '12,00', 'Bebidas', '', '', '7894900011517']
  ], 'modelo-produtos-guiazap.xlsx');
}
function baixarMeusProdutosPlanilha(){
  if(!currentUserV){ alert('Entra na sua conta pra baixar seus produtos.'); return; }
  const sel = document.getElementById('planilha-empresa');
  const empId = sel && sel.value;
  const meus = meusProdutosParaVoz().filter(p => !empId || (p.profissionais && p.profissionais.id === empId) || p.profissional_id === empId);
  if(!meus.length){ alert('Essa empresa ainda não tem produtos na Vitrine. Baixa a planilha modelo pra começar.'); return; }
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n.toFixed(2).replace('.', ',') : ''; };
  const foto = p => Array.isArray(p.fotos) && p.fotos[0] ? p.fotos[0] : (p.foto_url || p.foto || '');
  const nomeEmp = (sel && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : 'loja').replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-').toLowerCase() || 'loja';
  _salvarPlanilhaV(meus.map(p => [p.nome || '', num(p.preco), p.categoria || '', p.descricao || '', foto(p), p.codigo_externo || '']), 'produtos-' + nomeEmp + '.xlsx');
}

function processarPlanilhaProdutos(event){
  const file = event.target.files[0];
  if(!file) return;

  const resultado = document.getElementById('planilha-resultado');
  resultado.innerHTML = '<p style="text-align:center; padding:16px; color:#888;">Lendo a planilha...</p>';

  const reader = new FileReader();
  reader.onload = (e) => {
    try{
      const dados = new Uint8Array(e.target.result);
      const workbook = XLSX.read(dados, { type: 'array' });
      const primeiraAba = workbook.Sheets[workbook.SheetNames[0]];
      const linhas = XLSX.utils.sheet_to_json(primeiraAba, { defval: '' });

      if(linhas.length === 0){
        resultado.innerHTML = '<p style="color:#a4402f; text-align:center;">A planilha está vazia.</p>';
        return;
      }

      // Aceita variações comuns de nome de coluna (com/sem acento, maiúscula/minúscula)
      const acharColuna = (linha, opcoes) => {
        const chaves = Object.keys(linha);
        for(const opcao of opcoes){
          const achada = chaves.find(k => k.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === opcao);
          if(achada) return linha[achada];
        }
        return '';
      };

      _produtosDaPlanilha = linhas.map(linha => ({
        nome: String(acharColuna(linha, ['nome', 'produto']) || '').trim(),
        preco: String(acharColuna(linha, ['preco', 'valor']) || '').trim(),
        categoria: String(acharColuna(linha, ['categoria']) || '').trim(),
        descricao: String(acharColuna(linha, ['descricao', 'descrição']) || '').trim(),
        foto: String(acharColuna(linha, ['foto (link, opcional)', 'foto', 'imagem', 'link foto']) || '').trim(),
        codigo_externo: String(acharColuna(linha, ['codigo externo (opcional)', 'codigo externo', 'codigo', 'sku']) || '').trim(),
        selecionado: true
      })).filter(p => p.nome);

      if(_produtosDaPlanilha.length === 0){
        resultado.innerHTML = '<p style="color:#a4402f; text-align:center;">Não encontrei nenhum produto com nome preenchido. Confere se a coluna "Nome" está certa.</p>';
        return;
      }

      renderProdutosDaPlanilha();
    } catch(err){
      console.error(err);
      resultado.innerHTML = '<p style="color:#a4402f; text-align:center;">Erro ao ler a planilha. Confere se é um arquivo .xlsx ou .csv válido.</p>';
    }
  };
  reader.readAsArrayBuffer(file);
}

function renderProdutosDaPlanilha(){
  const resultado = document.getElementById('planilha-resultado');
  const selecionados = _produtosDaPlanilha.filter(p => p.selecionado).length;
  const semCategoria = _produtosDaPlanilha.filter(p => p.selecionado && !p.categoria).length;
  const semFoto = _produtosDaPlanilha.filter(p => p.selecionado && !p.foto).length;

  resultado.innerHTML = `
    <p style="font-size:0.85rem; font-weight:700; margin-bottom:10px;">Encontrei ${_produtosDaPlanilha.length} produto${_produtosDaPlanilha.length !== 1 ? 's' : ''}:</p>
    ${semCategoria > 0 || semFoto > 0 ? `
      <div style="background:#f3f0ff; border-radius:10px; padding:12px; margin-bottom:12px;">
        <b style="font-size:0.8rem;">✨ Completar com IA (opcional)</b>
        ${semCategoria > 0 ? `<button type="button" onclick="completarCategoriasComIA()" style="display:block; width:100%; margin-top:8px; padding:9px; border-radius:8px; border:1.5px solid #6b46c1; background:white; color:#6b46c1; font-weight:700; font-size:0.8rem; cursor:pointer;">🏷️ Sugerir categoria pros ${semCategoria} item(ns) sem categoria (rápido, barato)</button>` : ''}
        ${semFoto > 0 ? `<button type="button" onclick="gerarFotosPlanilhaComIA()" style="display:block; width:100%; margin-top:8px; padding:9px; border-radius:8px; border:1.5px solid #6b46c1; background:white; color:#6b46c1; font-weight:700; font-size:0.8rem; cursor:pointer;">🎨 Gerar foto pros ${semFoto} item(ns) sem foto</button>` : ''}
        ${semFoto > 50 ? `<p style="font-size:0.72rem; color:#a4402f; margin-top:6px;">⚠️ ${semFoto} fotos é bastante — cada uma tem um custo (na conta da OpenAI) e demora alguns segundos. Pra catálogos muito grandes, recomendo usar fotos reais (coluna "Foto" na planilha) em vez de gerar tudo por IA.</p>` : ''}
      </div>
    ` : ''}
    <div style="max-height:280px; overflow-y:auto;">
      ${_produtosDaPlanilha.map((p, i) => `
        <label style="display:flex; align-items:center; gap:8px; padding:6px 0; border-bottom:1px solid #f0f0f0; cursor:pointer;">
          <input type="checkbox" ${p.selecionado ? 'checked' : ''} onchange="_produtosDaPlanilha[${i}].selecionado = this.checked; renderProdutosDaPlanilha();">
          ${p.foto ? `<img src="${escapeHtmlV(p.foto)}" style="width:28px; height:28px; border-radius:5px; object-fit:cover; flex-shrink:0;">` : ''}
          <span style="flex:1; font-size:0.85rem;">${escapeHtmlV(p.nome)}${p.categoria ? ' — ' + escapeHtmlV(p.categoria) : ' — <i style="color:#a4402f;">sem categoria</i>'}</span>
          <b style="font-size:0.82rem;">R$ ${escapeHtmlV(p.preco || 'a combinar')}</b>
        </label>
      `).join('')}
    </div>
    <button type="button" onclick="salvarProdutosDaPlanilha()" style="width:100%; margin-top:12px; padding:12px; border-radius:10px; border:none; background:var(--verde-whats); color:white; font-weight:700; cursor:pointer;">✅ Publicar ${selecionados} produto${selecionados !== 1 ? 's' : ''}</button>
    <span id="planilha-msg" style="display:block; text-align:center; font-size:0.8rem; margin-top:8px;"></span>
  `;
}

async function completarCategoriasComIA(){
  const resultado = document.getElementById('planilha-resultado');
  const indicesSemCategoria = _produtosDaPlanilha.map((p, i) => ({ p, i })).filter(x => x.p.selecionado && !x.p.categoria);
  if(indicesSemCategoria.length === 0) return;

  const msgAntiga = resultado.innerHTML;
  resultado.innerHTML = `<p style="text-align:center; padding:16px; color:#6b46c1;">✨ Sugerindo categorias pra ${indicesSemCategoria.length} produto(s)...</p>`;

  try{
    const { data: { session } } = await supabaseClientV.auth.getSession();
    const resp = await fetch('/.netlify/functions/sugerir-categorias-produtos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ produtos: indicesSemCategoria.map(x => ({ nome: x.p.nome, descricao: x.p.descricao })), profissionalId: document.getElementById('planilha-empresa').value })
    });
    const data = await resp.json();

    if(resp.ok && Array.isArray(data.categorias)){
      indicesSemCategoria.forEach((x, idx) => {
        if(data.categorias[idx]) _produtosDaPlanilha[x.i].categoria = data.categorias[idx];
      });
    }
  } catch(e){
    console.error(e);
  }

  renderProdutosDaPlanilha();
}

async function gerarFotosPlanilhaComIA(){
  const indicesSemFoto = _produtosDaPlanilha.map((p, i) => ({ p, i })).filter(x => x.p.selecionado && !x.p.foto);
  if(indicesSemFoto.length === 0) return;

  if(indicesSemFoto.length > 30 && !confirm(`Isso vai gerar ${indicesSemFoto.length} fotos por IA, uma por vez — pode demorar vários minutos e tem custo por imagem na sua conta da OpenAI. Quer continuar mesmo assim?`)) return;

  const resultado = document.getElementById('planilha-resultado');
  const { data: { session } } = await supabaseClientV.auth.getSession();
  const profissionalIdPlanilha = document.getElementById('planilha-empresa').value;

  for(let idx = 0; idx < indicesSemFoto.length; idx++){
    const x = indicesSemFoto[idx];
    resultado.innerHTML = `<p style="text-align:center; padding:16px; color:#6b46c1;">🎨 Gerando foto ${idx+1} de ${indicesSemFoto.length}: ${escapeHtmlV(x.p.nome)}...</p>`;

    try{
      const resp = await fetch('/.netlify/functions/gerar-foto-produto-ia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ nomeProduto: x.p.nome, descricaoProduto: x.p.descricao, categoria: x.p.categoria, profissionalId: profissionalIdPlanilha })
      });
      const data = await resp.json();
      if(resp.ok && data.fotoUrl) _produtosDaPlanilha[x.i].foto = data.fotoUrl;
      if(!resp.ok && resp.status === 429){
        alert(data.error);
        break; // atingiu o limite diário, para o loop pra não continuar falhando
      }
    } catch(e){
      console.error('erro ao gerar foto pra ' + x.p.nome, e);
    }
  }

  renderProdutosDaPlanilha();
}

async function salvarProdutosDaPlanilha(){
  const profissionalId = document.getElementById('planilha-empresa').value;
  const msg = document.getElementById('planilha-msg');
  const selecionados = _produtosDaPlanilha.filter(p => p.selecionado);

  if(selecionados.length === 0){ msg.textContent = 'Selecione pelo menos um produto.'; return; }

  msg.textContent = 'publicando...';

  const payloads = selecionados.map(p => ({
    profissional_id: profissionalId,
    nome: p.nome,
    preco: p.preco || null,
    categoria: p.categoria || null,
    descricao: p.descricao || null,
    foto: p.foto || null,
    codigo_externo: p.codigo_externo || null,
    disponivel_venda: true,
    no_cardapio_bot: true
  }));

  const { error } = await supabaseClientV.from('produtos').insert(payloads);
  if(error){ console.error(error); msg.textContent = 'Erro ao publicar: ' + error.message; return; }

  msg.textContent = `✅ ${selecionados.length} produto(s) publicado(s) com sucesso!`;
  setTimeout(() => {
    fecharImportarPlanilha();
    loadProdutos();
  }, 1500);
}

// ---------- SINCRONIZAÇÃO AUTOMÁTICA POR API ----------

function abrirSincronizacaoAPI(){
  if(meusCadastros.length === 0){
    alert('Você precisa ter uma empresa no Pacote Vendas pra usar isso.');
    return;
  }
  document.getElementById('sync-empresa').innerHTML = meusCadastros.map(c => `<option value="${c.id}">${escapeHtmlV(c.name)}</option>`).join('');
  document.getElementById('overlay-sincronizacao-api').style.display = 'flex';
  carregarChaveSincronizacao();
}

function fecharSincronizacaoAPI(){
  document.getElementById('overlay-sincronizacao-api').style.display = 'none';
}

async function carregarChaveSincronizacao(){
  const profissionalId = document.getElementById('sync-empresa').value;
  const campo = document.getElementById('sync-chave');
  campo.value = 'carregando...';

  const { data } = await supabaseClientV.from('integracoes_produtos').select('chave').eq('profissional_id', profissionalId).maybeSingle();

  if(data && data.chave){
    campo.value = data.chave;
  } else {
    campo.value = '(nenhuma chave gerada ainda)';
  }
}

function gerarChaveAleatoria(){
  return 'gz_' + Array.from(crypto.getRandomValues(new Uint8Array(24))).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function gerarNovaChaveSincronizacao(){
  const profissionalId = document.getElementById('sync-empresa').value;
  if(!confirm('Gerar uma chave nova? A chave antiga vai parar de funcionar imediatamente.')) return;

  const novaChave = gerarChaveAleatoria();
  const { error } = await supabaseClientV.from('integracoes_produtos').upsert({ profissional_id: profissionalId, chave: novaChave, updated_at: new Date().toISOString() }, { onConflict: 'profissional_id' });

  if(error){ alert('Erro ao gerar chave: ' + error.message); return; }
  document.getElementById('sync-chave').value = novaChave;
}

function copiarChaveSincronizacao(){
  const campo = document.getElementById('sync-chave');
  if(!campo.value || campo.value.includes('nenhuma chave')){ alert('Gera uma chave primeiro.'); return; }
  navigator.clipboard.writeText(campo.value).then(() => alert('Chave copiada!')).catch(() => {});
}

// ---------- EDITAR CARDÁPIO POR VOZ/TEXTO ----------

let _reconhecimentoVozCardapio = null;
let _acoesPropostasCardapio = [];

function abrirComandoCardapio(){
  if(meusCadastros.length === 0){
    alert('Você precisa ter uma empresa no Pacote Vendas pra usar isso.');
    return;
  }
  document.getElementById('comando-cardapio-empresa').innerHTML = meusCadastros.map(c => `<option value="${c.id}">${escapeHtmlV(c.name)}</option>`).join('');
  document.getElementById('comando-cardapio-texto').value = '';
  document.getElementById('comando-cardapio-resultado').innerHTML = '';
  document.getElementById('overlay-comando-cardapio').style.display = 'flex';
  // Com o modo voz ligado, explica o que falar — antes só dizia "abrindo"
  // e ficava parado, sem a pessoa saber o próximo passo
  if(typeof _vozVitrineAtiva !== 'undefined' && _vozVitrineAtiva){
    _cardapioVozAguardandoV = false;
    const nomes = meusCadastros.map(c => c.name);
    setTimeout(() => falarVozVitrine('Editar cardápio' + (nomes.length > 1 ? ' de ' + nomes[0] + '. Pra trocar, fala "empresa" e o nome' : '') + '. Fala o que quer mudar, tipo "muda o preço do mel pra 35 reais", "remove o pastel doce" ou "adiciona coca 2 litros por 15 reais". Quando terminar, fala "fechar".'), 150);
  }
}

function fecharComandoCardapio(){
  if(_reconhecimentoVozCardapio){ _reconhecimentoVozCardapio.stop(); }
  document.getElementById('overlay-comando-cardapio').style.display = 'none';
}

function toggleGravacaoComandoCardapio(){
  const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SpeechRecognitionAPI){
    alert('Seu navegador não suporta reconhecimento de voz. Tenta digitar o comando, ou usa o Chrome no celular/computador.');
    return;
  }

  const btnMic = document.getElementById('comando-cardapio-mic');

  if(_reconhecimentoVozCardapio){
    _reconhecimentoVozCardapio.stop();
    _reconhecimentoVozCardapio = null;
    btnMic.style.background = '#e91e63';
    btnMic.textContent = '🎤';
    return;
  }

  _reconhecimentoVozCardapio = new SpeechRecognitionAPI();
  _reconhecimentoVozCardapio.lang = 'pt-BR';
  _reconhecimentoVozCardapio.interimResults = false;
  _reconhecimentoVozCardapio.maxAlternatives = 1;

  btnMic.style.background = '#a4402f';
  btnMic.textContent = '⏹️';

  _reconhecimentoVozCardapio.onresult = (event) => {
    const texto = event.results[0][0].transcript;
    const campo = document.getElementById('comando-cardapio-texto');
    campo.value = (campo.value ? campo.value + ' ' : '') + texto;
  };

  _reconhecimentoVozCardapio.onerror = (event) => {
    console.error('erro no reconhecimento de voz', event.error);
    if(event.error === 'not-allowed'){
      alert('Permite o acesso ao microfone pra usar o comando de voz.');
    }
  };

  _reconhecimentoVozCardapio.onend = () => {
    btnMic.style.background = '#e91e63';
    btnMic.textContent = '🎤';
    _reconhecimentoVozCardapio = null;
  };

  _reconhecimentoVozCardapio.start();
}

async function enviarComandoCardapio(){
  const profissionalId = document.getElementById('comando-cardapio-empresa').value;
  const comando = document.getElementById('comando-cardapio-texto').value.trim();
  const resultado = document.getElementById('comando-cardapio-resultado');

  if(!comando){ resultado.innerHTML = '<p style="color:#a4402f; font-size:0.85rem;">Digite ou fala um comando primeiro.</p>'; return; }

  resultado.innerHTML = `
    <div style="text-align:center; padding:20px;">
      <div style="font-size:1.8rem; margin-bottom:8px;">✨</div>
      <div style="font-weight:700; color:#e91e63;">Interpretando o comando...</div>
    </div>
  `;

  try{
    const { data: produtosDaEmpresa } = await supabaseClientV.from('produtos').select('id, nome, preco, categoria').eq('profissional_id', profissionalId);
    const { data: { session } } = await supabaseClientV.auth.getSession();

    const resp = await fetch('/.netlify/functions/editar-cardapio-por-comando', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ comando, produtosAtuais: produtosDaEmpresa || [], profissionalId })
    });
    const data = await resp.json();

    if(!resp.ok || data.error){
      resultado.innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">⚠️ ${escapeHtmlV(data.error || 'Erro ao interpretar')}</p>`;
      return;
    }

    _acoesPropostasCardapio = (data.acoes || []).map(a => ({ ...a, selecionado: true, produtoNomeAtual: (produtosDaEmpresa || []).find(p => p.id === a.produto_id)?.nome }));

    renderAcoesPropostasCardapio(data.resumo);
  } catch(e){
    console.error(e);
    resultado.innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">⚠️ Erro ao processar o comando. Tenta de novo.</p>`;
  }
}

function renderAcoesPropostasCardapio(resumo){
  const resultado = document.getElementById('comando-cardapio-resultado');

  if(_acoesPropostasCardapio.length === 0){
    resultado.innerHTML = `<p style="text-align:center; font-size:0.85rem; color:#888; padding:14px;">${escapeHtmlV(resumo || 'Não consegui entender esse comando. Tenta reformular.')}</p>`;
    return;
  }

  const iconePorTipo = { adicionar: '➕', editar: '✏️', remover: '🗑️' };
  const corPorTipo = { adicionar: '#0f766e', editar: '#1565c0', remover: '#a4402f' };

  resultado.innerHTML = `
    <p style="font-size:0.85rem; font-weight:700; margin-bottom:10px;">${escapeHtmlV(resumo || 'Confere as alterações propostas:')}</p>
    ${_acoesPropostasCardapio.map((a, i) => `
      <label style="display:flex; align-items:flex-start; gap:8px; padding:10px; border:1.5px solid ${corPorTipo[a.tipo] || '#ddd'}; border-radius:10px; margin-bottom:8px; cursor:pointer;">
        <input type="checkbox" ${a.selecionado ? 'checked' : ''} onchange="_acoesPropostasCardapio[${i}].selecionado = this.checked">
        <div style="flex:1; font-size:0.82rem;">
          <b>${iconePorTipo[a.tipo] || ''} ${a.tipo === 'adicionar' ? 'Adicionar' : a.tipo === 'remover' ? 'Remover' : 'Editar'}:</b>
          ${a.tipo === 'remover' ? escapeHtmlV(a.produtoNomeAtual || 'produto') : escapeHtmlV(a.nome || a.produtoNomeAtual || '')}
          ${a.preco ? ` — R$ ${escapeHtmlV(a.preco)}` : ''}
          ${a.categoria ? ` (${escapeHtmlV(a.categoria)})` : ''}
        </div>
      </label>
    `).join('')}
    <button type="button" onclick="confirmarAcoesCardapio()" style="width:100%; margin-top:8px; padding:12px; border-radius:10px; border:none; background:var(--verde-whats); color:white; font-weight:700; cursor:pointer;">✅ Aplicar alterações selecionadas</button>
    <span id="comando-cardapio-confirmar-msg" style="display:block; text-align:center; font-size:0.8rem; margin-top:8px;"></span>
  `;
}

// ---------- LOJA PELO NOME (voz) ----------
// "Som" da palavra, pra "bocozão" bater com "bocosão" (z/s/ç, acento, letra dobrada)
function _somV(w){
  return normalizarTextoV(w).replace(/[^a-z0-9 ]/g, ' ').replace(/ç/g, 's').replace(/z/g, 's').replace(/ss+/g, 's').replace(/(.)\1+/g, '$1').replace(/ph/g, 'f').replace(/y/g, 'i').replace(/w/g, 'v').trim();
}
// Acha a loja quando as palavras faladas são o nome dela (e não o nome de
// um produto). Devolve { id, name, produtos } ou null.
function _lojaPeloNomeFaladoV(palavrasBusca){
  const faladas = (palavrasBusca || []).map(_somV).filter(w => w.length >= 3);
  if(!faladas.length) return null;
  const lojas = {};
  produtosDaCidadeV().forEach(p => {
    const e = p.profissionais;
    if(!e || !e.name) return;
    if(!lojas[e.id]) lojas[e.id] = { id: e.id, name: e.name, produtos: [] };
    lojas[e.id].produtos.push(p);
  });
  const candidatas = Object.values(lojas).filter(l => {
    const nomeSom = ' ' + _somV(l.name) + ' ';
    return faladas.every(w => nomeSom.includes(' ' + w + ' ') || nomeSom.includes(w));
  });
  if(candidatas.length !== 1) return null;
  // Se as palavras também são nome de produto (ex: loja "Pastel do Zé" e
  // falou "pastel"), deixa a busca normal de produto
  const ehProduto = produtosDaCidadeV().some(p => { const n = ' ' + _somV(p.nome) + ' '; return faladas.every(w => n.includes(w)); });
  if(ehProduto) return null;
  return candidatas[0];
}

let _lojaVozEscolhaV = null;
function _abrirLojaPorVozV(loja){
  empresaFiltroId = loja.id;
  produtoFiltroId = null;
  const campo = document.getElementById('v-search');
  if(campo) campo.value = '';
  try{ history.replaceState({}, '', 'vitrine.html?empresa=' + encodeURIComponent(loja.id)); } catch(e){}
  renderProdutos();
  const card = document.querySelector('.card-produto');
  if(card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  _lojaVozEscolhaV = loja;
  const n = loja.produtos.length;
  falarVozVitrine(loja.name + ', com ' + n + (n === 1 ? ' produto' : ' produtos') + '. O que você quer: ouvir o cardápio, ouvir as categorias, procurar um produto dela, ou falar com a loja?');
}
function _listaProdutosLojaFalaV(lista, inicio){
  inicio = inicio || 0;
  const pedaco = lista.slice(inicio, inicio + 8).map((p, i) => (inicio + i + 1) + ': ' + descreverProdutoVoz(p).replace(/, na [^,]+$/, ''));
  const resto = lista.length - inicio - pedaco.length;
  return pedaco.join('; ') + (resto > 0 ? '. Tem mais ' + resto + ', fala "mais" pra continuar.' : '.') + ' Fala o número ou o nome do que você quer.';
}
async function tratarEscolhaLojaVozV(transcricao){
  const loja = _lojaVozEscolhaV;
  if(!loja) return false;
  const t = normalizarTextoV(transcricao).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const lista = loja.produtos;

  if(/^(mais|continua|continuar|proximos|outros)$/.test(t) && loja.lidos){
    const ini = loja.lidos;
    loja.lidos = ini + 8;
    _ultimosVariosProdutosV = null;
    falarVozVitrine(_listaProdutosLojaFalaV(lista, ini));
    loja.listaNum = lista;
    return true;
  }
  if(/\b(cardapio|menu|produtos|tudo|lista|ouvir|ver)\b/.test(t) && !/\b(categoria|meus|minhas|carrinho)/.test(t)){
    loja.lidos = 8;
    loja.listaNum = lista;
    falarVozVitrine(_listaProdutosLojaFalaV(lista, 0));
    return true;
  }
  if(/\bcategoria/.test(t)){
    const cats = [...new Set(lista.map(p => (p.categoria || '').trim()).filter(Boolean))];
    if(!cats.length){ loja.lidos = 8; loja.listaNum = lista; falarVozVitrine('Essa loja não separou por categoria. ' + _listaProdutosLojaFalaV(lista, 0)); return true; }
    loja.categorias = cats;
    falarVozVitrine('Categorias de ' + loja.name + ': ' + cats.join(', ') + '. Fala uma delas.');
    return true;
  }
  if(/\b(falar|contato|conversar|papo|chat|whats|whatsapp|zap|ligar|mensagem)\b/.test(t)){
    _lojaVozEscolhaV = null;
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    falarVozVitrine('Abrindo a conversa com ' + loja.name + ' no Papo...');
    setTimeout(() => { window.location.href = 'chat.html?empresa=' + encodeURIComponent(loja.id); }, 1400);
    return true;
  }
  if(/^(sair|cancelar|cancela|voltar|volta|todas as lojas|ver tudo|limpar)$/.test(t)){
    _lojaVozEscolhaV = null;
    empresaFiltroId = null;
    try{ history.replaceState({}, '', 'vitrine.html'); } catch(e){}
    renderProdutos();
    falarVozVitrine('Voltei pra Vitrine toda. O que você procura?');
    return true;
  }
  // Categoria falada
  if(loja.categorias){
    const cat = loja.categorias.find(c => { const n = normalizarTextoV(c); return n && (t.includes(n) || n.includes(t)); });
    if(cat){
      const daCat = lista.filter(p => (p.categoria || '').trim() === cat);
      loja.categorias = null;
      loja.lidos = 8; loja.listaNum = daCat;
      falarVozVitrine(cat + ': ' + _listaProdutosLojaFalaV(daCat, 0));
      return true;
    }
  }
  // Número da lista que foi lida
  const numMapa = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
  const mNum = t.match(/^(?:o |a |numero |opcao )?(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)$/);
  if(mNum && loja.listaNum){
    const n = /^\d+$/.test(mNum[1]) ? parseInt(mNum[1], 10) : numMapa[mNum[1]];
    const p = loja.listaNum[n - 1];
    if(p){
      _lojaVozEscolhaV = null;
      _focarProdutoVozV(p);
      falarVozVitrine(descreverProdutoVoz(p) + '. ' + _opcoesProdutoFalaV(p));
      return true;
    }
  }
  // Nome de um produto da loja
  const palavras = t.split(' ').filter(w => w.length > 2 && !/^(quero|comprar|compra|ver|tem|voces|voce|uma|uns|umas)$/.test(w));
  if(palavras.length){
    const achados = lista.filter(p => { const n = _somV(p.nome); return palavras.every(w => n.includes(_somV(w))); });
    if(achados.length === 1){
      _lojaVozEscolhaV = null;
      _focarProdutoVozV(achados[0]);
      const querComprar = /\b(quero|comprar|compra|coloca|adiciona)\b/.test(t);
      if(querComprar){ adicionarAoCarrinho(achados[0].id); falarVozVitrine(descreverProdutoVoz(achados[0]) + '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar"?'); }
      else falarVozVitrine(descreverProdutoVoz(achados[0]) + '. ' + _opcoesProdutoFalaV(achados[0]));
      return true;
    }
    if(achados.length > 1){
      loja.lidos = 8; loja.listaNum = achados;
      falarVozVitrine('Tem ' + achados.length + ': ' + _listaProdutosLojaFalaV(achados, 0));
      return true;
    }
  }
  // Não é com a loja: solta e deixa o resto do modo voz entender
  _lojaVozEscolhaV = null;
  return false;
}

let _cardapioVozAguardandoV = false;
async function tratarComandoCardapioPorVozV(transcricao){
  const overlay = document.getElementById('overlay-comando-cardapio');
  if(!overlay || overlay.style.display === 'none' || getComputedStyle(overlay).display === 'none'){ _cardapioVozAguardandoV = false; return false; }
  const t = normalizarTextoV(transcricao).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if(!t) return true;

  if(/^(fechar|fecha|sair|sai|cancelar tudo|terminei|pronto|acabou|voltar|volta)$/.test(t)){
    _cardapioVozAguardandoV = false;
    fecharComandoCardapio();
    falarVozVitrine('Fechei a edição do cardápio.');
    return true;
  }

  // Esperando "sim" pra aplicar o que a IA propôs
  if(_cardapioVozAguardandoV){
    if(pareceSimV(t) || /\b(aplicar|aplica|confirmar|confirma|pode|salvar|salva)\b/.test(t)){
      _cardapioVozAguardandoV = false;
      falarVozVitrine('Aplicando...');
      await confirmarAcoesCardapio();
      const m = (document.getElementById('comando-cardapio-confirmar-msg') || {}).textContent || '';
      falarVozVitrine(/sucesso/i.test(m) ? 'Pronto, alterei o cardápio.' : (m || 'Feito.'));
      return true;
    }
    if(/^(nao|cancela|cancelar|errado|esquece)\b/.test(t)){
      _cardapioVozAguardandoV = false;
      _acoesPropostasCardapio = [];
      document.getElementById('comando-cardapio-resultado').innerHTML = '';
      falarVozVitrine('Tudo bem, não mudei nada. Fala outro comando, ou "fechar".');
      return true;
    }
    // falou outra coisa: vale como comando novo
    _cardapioVozAguardandoV = false;
  }

  // "empresa X": troca a empresa do cardápio
  const sel = document.getElementById('comando-cardapio-empresa');
  if(sel && /^(empresa|na empresa|da empresa|trocar empresa|mudar empresa)\b/.test(t)){
    const resto = t.replace(/^(trocar |mudar )?(na |da )?empresa\s*/, '');
    const op = Array.from(sel.options).find(o => { const n = normalizarTextoV(o.text); return resto && (n.includes(resto) || resto.includes(n)); });
    if(op){ sel.value = op.value; sel.dispatchEvent(new Event('change', { bubbles: true })); falarVozVitrine('Cardápio de ' + op.text + '. Fala o que quer mudar.'); }
    else falarVozVitrine('Não achei essa empresa. As suas são: ' + Array.from(sel.options).map(o => o.text).join(', ') + '.');
    return true;
  }

  document.getElementById('comando-cardapio-texto').value = transcricao.trim();
  falarVozVitrine('Entendendo o comando...');
  await enviarComandoCardapio();
  const acoes = (_acoesPropostasCardapio || []);
  if(!acoes.length){
    const txt = (document.getElementById('comando-cardapio-resultado') || {}).innerText || '';
    falarVozVitrine((txt.trim() || 'Não entendi esse comando.') + ' Fala de outro jeito, tipo "muda o preço do mel pra 35 reais", ou "fechar".');
    return true;
  }
  const nomes = { adicionar: 'adicionar', editar: 'mudar', remover: 'remover' };
  const lista = acoes.slice(0, 6).map(a => (nomes[a.tipo] || a.tipo) + ' ' + (a.tipo === 'remover' ? (a.produtoNomeAtual || 'produto') : (a.nome || a.produtoNomeAtual || '')) + (a.preco ? ' por ' + String(a.preco).replace('.', ',') + ' reais' : ''));
  _cardapioVozAguardandoV = true;
  falarVozVitrine('Vou ' + lista.join('; ') + (acoes.length > 6 ? '; e mais ' + (acoes.length - 6) : '') + '. Posso aplicar? Fala "sim" ou "não".');
  return true;
}

async function confirmarAcoesCardapio(){
  const profissionalId = document.getElementById('comando-cardapio-empresa').value;
  const msg = document.getElementById('comando-cardapio-confirmar-msg');
  const selecionadas = _acoesPropostasCardapio.filter(a => a.selecionado);

  if(selecionadas.length === 0){ msg.textContent = 'Nenhuma alteração selecionada.'; return; }

  msg.textContent = 'aplicando...';

  for(const acao of selecionadas){
    if(acao.tipo === 'adicionar'){
      await supabaseClientV.from('produtos').insert({
        profissional_id: profissionalId,
        nome: acao.nome,
        preco: acao.preco || null,
        categoria: acao.categoria || null,
        descricao: acao.descricao || null,
        disponivel_venda: true,
        no_cardapio_bot: true
      });
    } else if(acao.tipo === 'editar' && acao.produto_id){
      const payload = {};
      if(acao.nome) payload.nome = acao.nome;
      if(acao.preco) payload.preco = acao.preco;
      if(acao.categoria) payload.categoria = acao.categoria;
      if(acao.descricao) payload.descricao = acao.descricao;
      await supabaseClientV.from('produtos').update(payload).eq('id', acao.produto_id);
    } else if(acao.tipo === 'remover' && acao.produto_id){
      await supabaseClientV.from('produtos').delete().eq('id', acao.produto_id);
    }
  }

  msg.textContent = `✅ ${selecionadas.length} alteração(ões) aplicada(s) com sucesso!`;
  setTimeout(() => {
    fecharComandoCardapio();
    loadProdutos();
  }, 1500);
}

// ---------- CADASTRO DE PRODUTOS POR FOTO (IA) ----------

let _produtosExtraidosIA = [];

function abrirFormCardapioIA(){
  if(meusCadastros.length === 0){
    alert('Você precisa ter uma empresa no Pacote Vendas pra usar isso.');
    return;
  }
  document.getElementById('cardapio-ia-resultado').innerHTML = '';
  document.getElementById('overlay-cardapio-ia').style.display = 'flex';
}

function fecharFormCardapioIA(){
  document.getElementById('overlay-cardapio-ia').style.display = 'none';
  _produtosExtraidosIA = [];
}

async function processarFotoCardapio(event){
  const file = event.target.files[0];
  if(!file) return;
  await enviarArquivoCardapioParaIA(file);
}

// ---------- ESCOLHER ARQUIVO JÁ ENVIADO NO PAPO ----------

async function abrirEscolherDoPapo(){
  document.getElementById('overlay-escolher-papo').style.display = 'flex';
  const container = document.getElementById('escolher-papo-conteudo');
  container.innerHTML = 'Carregando...';

  if(!currentUserV){
    container.innerHTML = '<p style="color:#a4402f; font-size:0.85rem;">Faça login primeiro.</p>';
    return;
  }

  const { data, error } = await supabaseClientV
    .from('mensagens_chat')
    .select('id, tipo, arquivo_url, arquivo_nome, created_at')
    .eq('remetente_user_id', currentUserV.id)
    .in('tipo', ['imagem', 'arquivo'])
    .order('created_at', { ascending: false })
    .limit(30);

  if(error){ container.innerHTML = '<p style="color:#a4402f; font-size:0.85rem;">Erro ao carregar.</p>'; return; }

  if(!data || data.length === 0){
    container.innerHTML = '<p style="font-size:0.85rem; color:#888; text-align:center; padding:20px;">Nenhuma foto ou arquivo encontrado nas suas conversas do Papo ainda.</p>';
    return;
  }

  container.innerHTML = data.map(m => `
    <div onclick="escolherArquivoDoPapo('${escapeHtmlV(m.arquivo_url)}', '${m.tipo}')" style="display:flex; align-items:center; gap:10px; padding:10px; border-bottom:1px solid #f0f0f0; cursor:pointer;">
      ${m.tipo === 'imagem'
        ? `<img src="${escapeHtmlV(m.arquivo_url)}" style="width:46px; height:46px; border-radius:8px; object-fit:cover; flex-shrink:0;">`
        : `<div style="width:46px; height:46px; border-radius:8px; background:#f2f2f2; display:flex; align-items:center; justify-content:center; font-size:1.3rem; flex-shrink:0;">📄</div>`}
      <div style="flex:1; min-width:0;">
        <div style="font-size:0.85rem; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtmlV(m.arquivo_nome || (m.tipo === 'imagem' ? 'Foto' : 'Arquivo'))}</div>
        <div style="font-size:0.72rem; color:#888;">${new Date(m.created_at).toLocaleDateString('pt-BR')}</div>
      </div>
    </div>
  `).join('');
}

function fecharEscolherDoPapo(){
  document.getElementById('overlay-escolher-papo').style.display = 'none';
}

async function escolherArquivoDoPapo(url, tipo){
  fecharEscolherDoPapo();
  try{
    const resp = await fetch(url);
    const blob = await resp.blob();
    const nomeArquivo = tipo === 'imagem' ? 'foto-papo.jpg' : 'arquivo-papo.pdf';
    const file = new File([blob], nomeArquivo, { type: blob.type });
    await enviarArquivoCardapioParaIA(file);
  } catch(e){
    console.error(e);
    document.getElementById('cardapio-ia-resultado').innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">⚠️ Erro ao carregar esse arquivo. Tenta outra opção.</p>`;
  }
}

function colarImagemCardapio(event){
  const items = event.clipboardData ? event.clipboardData.items : null;
  if(!items) return;

  for(const item of items){
    if(item.type.startsWith('image/')){
      event.preventDefault();
      const file = item.getAsFile();
      enviarArquivoCardapioParaIA(file);
      return;
    }
  }

  const resultado = document.getElementById('cardapio-ia-resultado');
  resultado.innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">O que você colou não é uma imagem. Copia a imagem do cardápio (não o arquivo/link) e tenta de novo.</p>`;
}

function _reduzirImagemCardapioV(file, max){
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth, h = img.naturalHeight;
      if(w > max || h > max){ const k = Math.min(max / w, max / h); w = Math.round(w * k); h = Math.round(h * k); }
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagem inválida')); };
    img.src = url;
  });
}

async function enviarArquivoCardapioParaIA(file){
  if(!file) return;

  const resultado = document.getElementById('cardapio-ia-resultado');
  resultado.innerHTML = `
    <div style="text-align:center; padding:24px;">
      <div style="font-size:2rem; margin-bottom:8px;">✨</div>
      <div style="font-weight:700; color:#6b46c1;">Lendo o cardápio, aguarde...</div>
      <div style="font-size:0.78rem; color:#888; margin-top:4px;">Isso pode levar alguns segundos</div>
    </div>
  `;

  try{
    const ehPdf = file.type === 'application/pdf';
    if(ehPdf && file.size > 4 * 1024 * 1024){
      resultado.innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">⚠️ Esse PDF é grande demais (máximo 4 MB). Tira uma foto de cada página do cardápio, que funciona melhor.</p>`;
      return;
    }
    // Foto de celular tem 3-8 MB — passava do limite do servidor e dava
    // "Erro ao processar a foto". Reduz pra 1600px (o texto continua
    // legível pra IA) antes de mandar.
    const base64 = ehPdf ? await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    }) : await _reduzirImagemCardapioV(file, 1600);

    const { data: { session } } = await supabaseClientV.auth.getSession();
    if(!session){
      resultado.innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">⚠️ Entra na sua conta pra usar a leitura do cardápio.</p>`;
      return;
    }
    const resp = await fetch('/.netlify/functions/analisar-cardapio-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ imagemBase64: base64, mediaType: ehPdf ? 'application/pdf' : 'image/jpeg', profissionalId: meusCadastros[0] ? meusCadastros[0].id : null })
    });
    let data;
    try{ data = await resp.json(); }
    catch(eJson){
      // O servidor não devolveu resposta válida: normalmente é porque a
      // leitura demorou além do tempo limite (cardápio muito grande)
      resultado.innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">⚠️ A leitura demorou demais${resp.status ? ' (código ' + resp.status + ')' : ''}. Tenta com uma foto de só uma parte do cardápio por vez.</p>`;
      return;
    }

    if(!resp.ok || data.error){
      resultado.innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">⚠️ ${escapeHtmlV(data.error || 'Erro ao processar a imagem')}. Tenta com uma foto mais nítida.</p>`;
      return;
    }

    _produtosExtraidosIA = (data.produtos || []).map(p => ({ ...p, selecionado: true }));

    if(_produtosExtraidosIA.length === 0){
      resultado.innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">Não consegui identificar nenhum produto nessa foto. Tenta outra imagem, com o cardápio bem legível.</p>`;
      return;
    }

    renderProdutosExtraidosIA();
  } catch(e){
    console.error(e);
    resultado.innerHTML = `<p style="color:#a4402f; text-align:center; font-size:0.85rem;">⚠️ Erro ao processar a foto. Tenta de novo.</p>`;
  }
}

function renderProdutosExtraidosIA(){
  const resultado = document.getElementById('cardapio-ia-resultado');
  const selecionados = _produtosExtraidosIA.filter(p => p.selecionado).length;

  resultado.innerHTML = `
    <p style="font-size:0.85rem; font-weight:700; margin-bottom:10px;">✅ Encontrei ${_produtosExtraidosIA.length} produto${_produtosExtraidosIA.length !== 1 ? 's' : ''}. Confere e desmarca o que não quiser cadastrar:</p>
    ${_produtosExtraidosIA.some(p => !p.preco && !(p.variacoes && p.variacoes.length)) ? `<p style="font-size:0.8rem; color:#a4402f; background:#fdecea; border-radius:8px; padding:8px 10px; margin-bottom:8px;">⚠️ Não consegui ler o preço de ${_produtosExtraidosIA.filter(p => !p.preco && !(p.variacoes && p.variacoes.length)).length === 1 ? 'um produto' : 'alguns produtos'} (marcado em vermelho). Escreve o preço antes de publicar.</p>` : ''}
    ${_produtosExtraidosIA.map((p, i) => `
      <div style="display:flex; gap:10px; align-items:flex-start; padding:10px 0; border-bottom:1px solid #f0f0f0;">
        <input type="checkbox" ${p.selecionado ? 'checked' : ''} onchange="toggleProdutoExtraidoIA(${i})" style="margin-top:4px;">
        <div style="flex:1;">
          <input type="text" value="${escapeHtmlV(p.nome)}" oninput="_produtosExtraidosIA[${i}].nome = this.value" style="width:100%; font-weight:700; font-size:0.85rem; border:none; border-bottom:1px solid #ddd; padding:2px 0;">
          <div style="display:flex; gap:8px; margin-top:4px;">
            <input type="text" inputmode="decimal" value="${escapeHtmlV(p.preco || '')}" placeholder="Preço?" oninput="_produtosExtraidosIA[${i}].preco = this.value; this.style.borderColor = this.value.trim() ? '#ddd' : '#a4402f'" style="width:80px; font-size:0.8rem; border:${p.preco || (p.variacoes && p.variacoes.length) ? '1px solid #ddd' : '2px solid #a4402f'}; border-radius:6px; padding:4px;">
            <input type="text" value="${escapeHtmlV(p.categoria || '')}" placeholder="Categoria" oninput="_produtosExtraidosIA[${i}].categoria = this.value" style="flex:1; font-size:0.8rem; border:1px solid #ddd; border-radius:6px; padding:4px;">
          </div>
          ${p.variacoes && p.variacoes.length > 0 ? `<div style="font-size:0.72rem; color:#888; margin-top:4px;">Variações: ${p.variacoes.map(v => `${v.nome} (R$${v.preco})`).join(', ')}</div>` : ''}
        </div>
      </div>
    `).join('')}
    <div style="margin-top:16px; display:flex; gap:8px;">
      <select id="cardapio-ia-empresa" style="flex:1; padding:9px; border:1px solid #ddd; border-radius:8px; font-size:0.85rem;">
        ${meusCadastros.map(c => `<option value="${c.id}">${escapeHtmlV(c.name)}</option>`).join('')}
      </select>
    </div>
    <label style="display:flex; align-items:center; gap:8px; margin-top:10px; font-size:0.82rem; cursor:pointer;">
      <input type="checkbox" id="cardapio-ia-gerar-fotos">
      <span>🎨 Gerar foto com IA pros produtos selecionados (demora mais, mas fica com imagem)</span>
    </label>
    <button type="button" onclick="salvarProdutosExtraidosIA()" style="width:100%; margin-top:10px; padding:13px; border-radius:10px; border:none; background:var(--verde-whats); color:white; font-weight:700; font-size:0.9rem; cursor:pointer;">✅ Publicar ${selecionados} produto${selecionados !== 1 ? 's' : ''} selecionado${selecionados !== 1 ? 's' : ''}</button>
    <span id="cardapio-ia-msg" style="display:block; text-align:center; font-size:0.8rem; margin-top:8px;"></span>
  `;
}

function toggleProdutoExtraidoIA(indice){
  _produtosExtraidosIA[indice].selecionado = !_produtosExtraidosIA[indice].selecionado;
  renderProdutosExtraidosIA();
}

async function salvarProdutosExtraidosIA(){
  const profissionalId = document.getElementById('cardapio-ia-empresa').value;
  const gerarFotos = document.getElementById('cardapio-ia-gerar-fotos').checked;
  const msg = document.getElementById('cardapio-ia-msg');
  const selecionados = _produtosExtraidosIA.filter(p => p.selecionado);

  if(selecionados.length === 0){ msg.textContent = 'Selecione pelo menos um produto.'; return; }
  // Não publica produto sem preço sem a pessoa perceber (antes a Batata
  // Frita saía publicada sem valor nenhum)
  const semPreco = selecionados.filter(p => !(p.preco || '').toString().trim() && !(p.variacoes && p.variacoes.length));
  if(semPreco.length){
    msg.style.color = '#a4402f';
    msg.textContent = 'Falta o preço de: ' + semPreco.map(p => p.nome).join(', ') + '. Escreve o preço (ou desmarca esse produto) antes de publicar.';
    return;
  }

  const payloads = [];
  for(let i = 0; i < selecionados.length; i++){
    const p = selecionados[i];
    let fotoUrl = null;

    if(gerarFotos){
      msg.textContent = `🎨 Gerando foto ${i+1} de ${selecionados.length}...`;
      try{
        const resp = await fetch('/.netlify/functions/gerar-foto-produto-ia', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nomeProduto: p.nome, descricaoProduto: p.descricao, categoria: p.categoria })
        });
        const data = await resp.json();
        if(resp.ok && data.fotoUrl) fotoUrl = data.fotoUrl;
      } catch(e){
        console.error('erro ao gerar foto pra ' + p.nome, e);
      }
    }

    payloads.push({
      profissional_id: profissionalId,
      nome: p.nome,
      preco: p.preco || null,
      categoria: p.categoria || null,
      descricao: p.descricao || null,
      variacoes: p.variacoes || [],
      adicionais: [],
      foto: fotoUrl,
      disponivel_venda: true,
      no_cardapio_bot: true
    });
  }

  msg.textContent = 'publicando...';

  const { error } = await supabaseClientV.from('produtos').insert(payloads);
  if(error){ console.error(error); msg.textContent = 'Erro ao publicar: ' + error.message; return; }

  msg.textContent = `✅ ${selecionados.length} produto(s) publicado(s) com sucesso!`;
  setTimeout(() => {
    fecharFormCardapioIA();
    loadProdutos();
  }, 1500);
}

// ---------- MODO VOZ (MÃOS LIVRES) NA VITRINE ----------
// Fluxo: usuário toca no botão (isso conta como "gesto do usuário", exigido
// pelo navegador pra liberar o microfone) -> escuta contínua ativa ->
// comandos simples são resolvidos na hora (local, sem IA); comandos mais
// complexos (tipo "adiciona dois X-Tudo") vão pro Claude interpretar e
// devolver uma ação, que o próprio navegador executa chamando as funções
// REAIS do carrinho — a IA nunca mexe direto no carrinho ou finaliza pedido
// sozinha, só decide QUAL ação chamar.

// ---------- CADASTRO DE CARTÃO (pra pagamento por voz) ----------
// Usa o SDK oficial do Mercado Pago — o número do cartão nunca passa pelo
// nosso servidor, só um token seguro gerado direto no navegador da pessoa.

const MP_PUBLIC_KEY_VITRINE = 'APP_USR-f76cdce7-5905-4f0f-9102-e664d5f6fa1c';
let _mpCardForm = null;
// Guarda se cada campo digitado dentro do iframe do Mercado Pago (número,
// validade, CVV) já foi preenchido com algo válido em algum momento — o
// SDK avisa isso sozinho pelo onValidityChange. Serve pra dar um aviso
// específico ("você não digitou o número ainda") em vez de deixar o
// cliente escutando "salvando..." por 10 segundos sem motivo nenhum
// quando ele esqueceu de preencher algum campo.
let _camposCartaoPreenchidos = { cardNumber: false, expirationDate: false, securityCode: false };

async function pegarSessaoVitrineValida(){
  if(!supabaseClientV) return null;
  let { data: { session } } = await supabaseClientV.auth.getSession();
  if(!session){
    const { data } = await supabaseClientV.auth.refreshSession();
    session = data && data.session;
  }
  return session || null;
}

function abrirCadastroCartaoVoz(){
  if(!currentUserV){ alert('Você precisa estar logado. Volta na página inicial, entra na conta e tenta de novo.'); return; }
  document.getElementById('overlay-cadastro-cartao').style.display = 'flex';
  document.getElementById('cadastro-cartao-msg').textContent = '';
  _camposCartaoPreenchidos = { cardNumber: false, expirationDate: false, securityCode: false };

  if(typeof MercadoPago === 'undefined'){
    document.getElementById('cadastro-cartao-msg').textContent = 'Não carregou o Mercado Pago. Atualiza a página e tenta de novo.';
    return;
  }

  // Se tentou montar antes e os campos ficaram vazios, monta de novo
  if(_mpCardForm){
    try{ if(typeof _mpCardForm.unmount === 'function') _mpCardForm.unmount(); } catch(e){}
    _mpCardForm = null;
  }

  let mp;
  try{
    mp = new MercadoPago(MP_PUBLIC_KEY_VITRINE);
  } catch(e){
    console.error('erro ao inicializar o SDK do Mercado Pago', e);
    document.getElementById('cadastro-cartao-msg').textContent = 'Não consegui iniciar o Mercado Pago. Atualiza a página e tenta de novo.';
    return;
  }

  try{
    _mpCardForm = mp.cardForm({
    amount: '1.00',
    iframe: true,
    form: {
      id: 'form-cadastro-cartao',
      cardNumber: { id: 'cardNumberContainer', placeholder: 'Número do cartão' },
      expirationDate: { id: 'expirationDateContainer', placeholder: 'MM/AA' },
      securityCode: { id: 'securityCodeContainer', placeholder: 'CVV' },
      cardholderName: { id: 'form-cartao-nome', placeholder: 'Nome no cartão' },
      identificationNumber: { id: 'form-cartao-cpf', placeholder: 'CPF' },
      installments: { id: 'form-cartao-parcelas' },
      issuer: { id: 'form-cartao-issuer' }
    },
    callbacks: {
      onFormMounted: (error) => { if(error) console.error('erro ao montar formulário de cartão', error); },
      onValidityChange: (error, field) => {
        // O Mercado Pago chama isso sempre que um campo do iframe passa a
        // ser válido ou inválido. Um campo nunca tocado nunca dispara isso
        // — por isso serve pra saber se a pessoa realmente digitou algo.
        if(field in _camposCartaoPreenchidos){
          _camposCartaoPreenchidos[field] = !error;
        }
      },
      onSubmit: async (event) => {
        event.preventDefault();
        const msg = document.getElementById('cadastro-cartao-msg');
        msg.textContent = 'salvando cartão...';

        const dados = _mpCardForm.getCardFormData();
        if(!dados.token){ msg.textContent = 'Não consegui gerar o token do cartão. Confere os dados.'; return; }

        try{
          const { data: { session } } = await supabaseClientV.auth.getSession();
          const resp = await fetch('/.netlify/functions/salvar-cartao', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ cardToken: dados.token })
          });
          const respData = await resp.json();

          if(!resp.ok){ msg.textContent = respData.error || 'Erro ao salvar o cartão.'; return; }

          msg.textContent = `✓ Cartão salvo! Terminando em ${respData.ultimosDigitos}.`;
          setTimeout(fecharCadastroCartaoVoz, 1800);
        } catch(e){
          console.error(e);
          msg.textContent = 'Erro ao salvar o cartão. Tenta de novo.';
        }
      }
    }
  });
  } catch(e){
    console.error('erro ao montar o formulário de cartão do Mercado Pago', e);
    document.getElementById('cadastro-cartao-msg').textContent = 'Não consegui abrir o formulário de cartão. Atualiza a página e tenta de novo.';
  }
}

function fecharCadastroCartaoVoz(){
  document.getElementById('overlay-cadastro-cartao').style.display = 'none';
}

// ---------- CADASTRO DE CARTÃO GUIADO POR VOZ ----------
// Nome e CPF a gente preenche sozinho, falando. Número, validade e CVV
// ficam dentro de "quadrinhos seguros" do Mercado Pago (iframes) que nem
// o código do GuiaZap consegue preencher — existem assim de propósito,
// pra proteger o cartão. Por isso, pra esses três campos, a gente GUIA a
// pessoa com calma, um de cada vez, esperando confirmação, pra ela usar o
// leitor de tela do próprio celular (TalkBack/VoiceOver) e digitar.

let _estadoCadastroCartaoVoz = null;

function iniciarCadastroCartaoPorVoz(){
  if(!currentUserV){
    falarVozVitrine('Você precisa estar logado pra cadastrar um cartão.');
    return;
  }

  limparEstadosConversaVoz();

  // Se o modo voz não estiver ativo ainda, liga ele — sem microfone
  // ouvindo, a pessoa não consegue responder as perguntas
  const jaEstavaAtivo = _vozVitrineAtiva;
  if(!jaEstavaAtivo){
    iniciarModoVozVitrine();
  }

  abrirCadastroCartaoVoz();
  _estadoCadastroCartaoVoz = { etapa: 'nome' };

  setTimeout(() => {
    falarVozVitrine('Vamos cadastrar seu cartão. Primeiro, o nome e o CPF eu preencho sozinho, falando com você. Depois eu te guio pra digitar o número, a validade e o código de segurança. Esses três campos são protegidos por lei, direto pelo Mercado Pago, e nem eu consigo preencher por voz — mas você não precisa de ajuda de ninguém pra isso. Se seu celular tiver o leitor de tela ativado, tipo TalkBack ou VoiceOver, você mesmo consegue achar e digitar nesses campos sozinho, do jeito que já faz no banco ou no WhatsApp. Qual o nome impresso no cartão?');
  }, jaEstavaAtivo ? 0 : 800);
}

function extrairNumerosDaFalaCartao(texto){
  const mapaNumeros = { zero:'0', um:'1', uma:'1', dois:'2', duas:'2', tres:'3', três:'3', quatro:'4', cinco:'5', seis:'6', sete:'7', oito:'8', nove:'9' };
  const normalizado = normalizarTextoV(texto);
  // Remove vírgulas, pontos e outras pontuações que o reconhecimento de
  // voz costuma inserir nas pausas entre os números (ex: "zero, cinco,
  // três" vira "zero cinco três" antes de separar em palavras)
  const semPontuacao = normalizado.replace(/[.,;!?\-]/g, ' ');
  const palavras = semPontuacao.split(/\s+/);
  let digitos = '';
  palavras.forEach(p => {
    if(/^\d+$/.test(p)) digitos += p;
    else if(mapaNumeros[p] !== undefined) digitos += mapaNumeros[p];
  });
  return digitos;
}

async function processarEtapaCadastroCartaoVoz(transcricao){
  const estado = _estadoCadastroCartaoVoz;
  if(!estado) return false;

  const t = normalizarTextoV(transcricao);

  if(t.includes('cancelar') || t.includes('sair') || t.includes('esquece') || t.includes('deixa pra la') || t.includes('deixa pra lá')){
    _estadoCadastroCartaoVoz = null;
    fecharCadastroCartaoVoz();
    falarVozVitrine('Cadastro de cartão cancelado.');
    return true;
  }

  if(t.includes('repetir') || t === 'oi' || t === 'como assim' || t.includes('nao entendi') || t.includes('não entendi')){
    falarInstrucaoEtapaCartao(estado.etapa, true);
    return true;
  }

  if(estado.etapa === 'nome'){
    if(transcricao.trim().length < 2){
      falarVozVitrine('Não entendi o nome. Fala de novo, o nome completo impresso no cartão.');
      return true;
    }
    estado.nomeCandidato = transcricao.trim();
    estado.etapa = 'confirmar_nome';
    falarVozVitrine('Entendi: ' + estado.nomeCandidato + '. Tá certo, ou quer corrigir? Fala "certo" ou "corrigir".');
    return true;
  }

  if(estado.etapa === 'confirmar_nome'){
    if(t.includes('corrig') || t === 'nao' || t === 'não' || t.includes('errado') || t.includes('de novo')){
      estado.etapa = 'nome';
      falarVozVitrine('Sem problema. Fala de novo o nome completo impresso no cartão.');
      return true;
    }
    document.getElementById('form-cartao-nome').value = estado.nomeCandidato;
    estado.etapa = 'cpf';
    falarVozVitrine('Nome guardado: ' + estado.nomeCandidato + '. Agora fala o CPF completo, os 11 números seguidos, sem parar no meio. Por exemplo: zero um dois três quatro cinco seis sete oito nove zero.');
    return true;
  }

  if(estado.etapa === 'cpf'){
    const digitosFalados = extrairNumerosDaFalaCartao(transcricao);
    // 🔧 log temporário de diagnóstico — mostra exatamente o que o
    // reconhecimento de voz captou (transcricao) e quantos dígitos a
    // função conseguiu tirar disso, pra ver se o problema é o
    // reconhecimento entendendo errado, ou a extração de números
    console.warn('CPF diagnóstico — texto bruto recebido:', JSON.stringify(transcricao), '| dígitos extraídos:', JSON.stringify(digitosFalados), '| quantidade:', digitosFalados.length);

    if(!digitosFalados || digitosFalados.length < 11){
      falarVozVitrine('Não peguei os 11 números direito. Fala o CPF completo de novo, os números seguidos, sem parar no meio.');
      return true;
    }

    estado.cpfCandidato = digitosFalados.slice(0, 11);
    estado.etapa = 'confirmar_cpf';
    falarVozVitrine('Entendi: ' + estado.cpfCandidato.split('').join(', ') + '. Tá certo, ou quer corrigir?');
    return true;
  }

  if(estado.etapa === 'confirmar_cpf'){
    if(t.includes('corrig') || t === 'nao' || t === 'não' || t.includes('errado') || t.includes('de novo')){
      estado.etapa = 'cpf';
      falarVozVitrine('Sem problema. Fala o CPF completo de novo, os 11 números seguidos.');
      return true;
    }
    document.getElementById('form-cartao-cpf').value = estado.cpfCandidato;
    estado.etapa = 'guiar_numero';
    falarInstrucaoEtapaCartao('guiar_numero', false);
    return true;
  }

  const ehProntoOuOk = t === 'pronto' || t === 'ok' || t === 'ja digitei' || t === 'já digitei' || t.includes('terminei') || t.includes('digitei');

  if(estado.etapa === 'guiar_numero' && ehProntoOuOk){
    estado.etapa = 'guiar_validade';
    falarInstrucaoEtapaCartao('guiar_validade', false);
    return true;
  }

  if(estado.etapa === 'guiar_validade' && ehProntoOuOk){
    estado.etapa = 'guiar_cvv';
    falarInstrucaoEtapaCartao('guiar_cvv', false);
    return true;
  }

  if(estado.etapa === 'guiar_cvv' && ehProntoOuOk){
    estado.etapa = 'enviando';
    falarVozVitrine('Perfeito. Vou tentar salvar o cartão agora. Espera um instante.');
    const form = document.getElementById('form-cadastro-cartao');
    // IMPORTANTE: usa dispatchEvent direto, NUNCA requestSubmit() aqui —
    // requestSubmit() roda a validação nativa do HTML5 antes de disparar o
    // evento, e os campos escondidos que o Mercado Pago exige (parcelas,
    // banco emissor) às vezes ainda não têm opção selecionada nesse ponto
    // do fluxo por voz. Como eles ficam com display:none, a validação
    // bloqueia o envio SEM avisar nada na tela — trava silenciosa. O
    // dispatchEvent pula essa validação (o onSubmit do Mercado Pago já
    // faz preventDefault, então é seguro).
    if(form) form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));

    // Fica de olho na mensagem de resultado (sucesso ou erro) que aparece
    // na tela depois do envio, pra ler ela em voz alta pra quem não vê
    aguardarResultadoCadastroCartaoVoz();
    return true;
  }

  if(['guiar_numero', 'guiar_validade', 'guiar_cvv'].includes(estado.etapa)){
    // Fala qualquer coisa que não seja "pronto" durante essas etapas —
    // repete a instrução da etapa atual, com calma, em vez de ignorar
    falarInstrucaoEtapaCartao(estado.etapa, true);
    return true;
  }

  return true;
}

function falarInstrucaoEtapaCartao(etapa, repetindo){
  const prefixo = repetindo ? 'De novo: ' : '';
  if(etapa === 'guiar_numero'){
    falarVozVitrine(prefixo + 'Agora preciso que você digite o número do cartão, 16 números. Esse campo é o primeiro do formulário na tela, logo no topo. Se você usa leitor de tela, deslize o dedo a partir do topo da tela até ouvir "número do cartão", toque duas vezes e digite. Quando terminar, fala "pronto".');
  } else if(etapa === 'guiar_validade'){
    falarVozVitrine(prefixo + 'Agora a validade do cartão, mês e ano. Esse campo vem logo depois do número, do lado esquerdo. Fala "pronto" quando terminar.');
  } else if(etapa === 'guiar_cvv'){
    falarVozVitrine(prefixo + 'Agora o código de segurança, o CVV, os 3 números que ficam atrás do cartão. Esse campo fica do lado direito, ao lado da validade. Fala "pronto" quando terminar.');
  }
}

function aguardarResultadoCadastroCartaoVoz(){
  const msgEl = document.getElementById('cadastro-cartao-msg');
  if(!msgEl) return;
  let tentativas = 0;
  const checar = setInterval(() => {
    tentativas++;
    const texto = (msgEl.textContent || '').trim();
    if(texto && !texto.includes('salvando')){
      clearInterval(checar);
      _estadoCadastroCartaoVoz = null;
      falarVozVitrine(texto.replace('✓', 'Sucesso!'));
      return;
    }
    if(tentativas > 20){ // ~10 segundos esperando, desiste de ficar escutando
      clearInterval(checar);
      _estadoCadastroCartaoVoz = null;
      falarVozVitrine('Não consegui confirmar se o cartão foi salvo. Confere a tela, ou tenta de novo falando cadastrar cartão.');
    }
  }, 500);
}

let _vozVitrineReconhecimento = null;
let _vozVitrineAtiva = false;
let _vozVitrineFalando = false;
const _vozVitrineSynth = window.speechSynthesis;

// O ✕ do painel SEMPRE fecha. Antes ele alternava: se o modo voz estava
// "em espera" (esperando falar "ativar"), o ✕ religava em vez de fechar.
function fecharModoVozVitrineX(){
  _aguardandoAtivacaoVitrine = false;
  try{ pararModoVozVitrine(); } catch(e){ console.warn(e); }
  const painel = document.getElementById('painel-modo-voz-vitrine');
  if(painel) painel.style.display = 'none';
  try{ _vozVitrineSynth.cancel(); } catch(e){}
}

function toggleModoVozVitrine(){
  if(_vozVitrineAtiva){
    pararModoVozVitrine();
  } else {
    iniciarModoVozVitrine();
  }
}

let _aguardandoAtivacaoVitrine = false;
let _aguardandoEscolhaPedidoOuCardapio = false;
let _ultimoTextoFaladoVitrine = '';
let _vozVitrineUltimoSinalDeVida = 0;
let _vozVitrineVigia = null;
let _vozVitrineTentativasReconexao = 0;

function iniciarModoVozVitrine(retomandoAutomaticamente){
  // Modo somente voz que a pessoa deixou ligado: volta o bloqueio junto
  if(typeof modoSomenteVozSalvo === 'function' && modoSomenteVozSalvo()){
    _modoSomenteVozAtivoVitrine = true;
    const ov = document.getElementById('overlay-modo-somente-voz-vitrine');
    if(ov) ov.style.display = 'block';
    retomandoAutomaticamente = false; // com toque bloqueado, nada de "fala ativar"
  }
  const SpeechRecognitionApi = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SpeechRecognitionApi){
    alert('Seu navegador não suporta comando de voz. Tenta pelo Chrome no Android.');
    return;
  }
  if(!currentUserV){
    alert('Você precisa estar logado pra usar o modo voz.');
    return;
  }

  _vozVitrineAtiva = true;
  if(typeof ativarModoVozPermanente === 'function') ativarModoVozPermanente();
  document.getElementById('btn-modo-voz-vitrine').style.background = '#a4402f';
  document.getElementById('btn-modo-voz-vitrine').setAttribute('aria-label', 'Desativar modo voz');
  document.getElementById('painel-modo-voz-vitrine').style.display = 'block';
  const vindoDireto = typeof consumirRetomarModoVozDireto === 'function' && consumirRetomarModoVozDireto();
  // A Vitrine só é aberta por voz vindo de um comando explícito (nunca é
  // a primeira tela que alguém abre do zero) — então não precisa da
  // pausa de segurança "fala ativar pra começar". Essa pausa continua
  // existindo só na Index, que pode ser a primeira tela carregada.
  _aguardandoAtivacaoVitrine = false;
  _vozVitrineTentativasReconexao = 0;

  _criarReconhecimentoVitrine(SpeechRecognitionApi);
  _iniciarVigiaVozVitrine(SpeechRecognitionApi);
  if(typeof iniciarBiometriaSeConfigurada === 'function') iniciarBiometriaSeConfigurada();

  if(_aguardandoAtivacaoVitrine){
    falarVozVitrine('Modo voz em espera. Fala "ativar" pra começar.');
  } else if(empresaFiltroId){
    // Chegou numa empresa específica (veio de um comando de voz que já
    // tinha decidido "quero comprar") — pergunta se quer fazer pedido de
    // verdade ou só ouvir o cardápio, em vez de já presumir
    const empresaAchada = (produtos || []).find(p => p.profissionais && p.profissionais.id === empresaFiltroId);
    const nomeEmpresa = empresaAchada ? empresaAchada.profissionais.name : '';
    _aguardandoEscolhaPedidoOuCardapio = true;
    falarVozVitrine((nomeEmpresa ? ('Você está no cardápio de ' + nomeEmpresa + '. ') : '') + 'Quer fazer um pedido, ou só ouvir o cardápio?');
  } else {
    falarVozVitrine('Modo voz ativado. Pode falar o que você procura, ou dizer "meu carrinho" pra ouvir o que já tem.');
  }
}

function _criarReconhecimentoVitrine(SpeechRecognitionApi){
  _vozVitrineReconhecimento = new SpeechRecognitionApi();
  _vozVitrineReconhecimento.lang = 'pt-BR';
  _vozVitrineReconhecimento.continuous = true;
  // Pede até 4 versões do que foi ouvido e escolhe a que mais combina com
  // os nomes dos produtos/empresas e os comandos (ver melhorTranscricaoVoz)
  _vozVitrineReconhecimento.maxAlternatives = 4;
  _vozVitrineReconhecimento.interimResults = false;

  _vozVitrineReconhecimento.onstart = () => {
    _vozVitrineUltimoSinalDeVida = Date.now();
    _vozVitrineTentativasReconexao = 0;
    const indicador = document.getElementById('voz-vitrine-indicador');
    if(indicador) indicador.style.background = '';
  };

  _vozVitrineReconhecimento.onresult = (event) => {
    _vozVitrineUltimoSinalDeVida = Date.now();
    // Blindagem: em alguns navegadores de computador, o reconhecimento não
    // para na hora exata do .stop() e pode disparar um resultado "atrasado"
    // — se o modo já foi desligado nesse meio tempo, ignora completamente
    if(!_vozVitrineAtiva) return;

    const _resultadoVitrine = event.results[event.results.length - 1];
    const _nomesVitrine = (produtos || []).map(p => p.nome)
      .concat((produtos || []).map(p => p.profissionais && p.profissionais.name).filter(Boolean))
      .concat(carrinhoV.map(i => i.nome));
    // Falando um PIN: usa o que veio do jeito que veio (sem "corrigir" pra
    // nome de produto, o que fazia os números se perderem) e esconde na tela
    const _falandoPinV = (typeof _aguardandoPinParaDestravarVitrine !== 'undefined' && _aguardandoPinParaDestravarVitrine)
      || (typeof _estadoFinalizacaoVoz !== 'undefined' && _estadoFinalizacaoVoz && /^(pin|cvv)$/.test(_estadoFinalizacaoVoz.etapa || ''));
    const transcricao = (!_falandoPinV && typeof melhorTranscricaoVoz === 'function')
      ? melhorTranscricaoVoz(_resultadoVitrine, _nomesVitrine)
      : _resultadoVitrine[0].transcript.trim();
    document.getElementById('voz-vitrine-transcricao').textContent = _falandoPinV ? '🔒 (número escondido)' : '🗣️ "' + transcricao + '"';

    if(_aguardandoAtivacaoVitrine){
      const textoNorm = normalizarTextoV(transcricao);
      if(textoNorm.includes('ativar') || textoNorm.includes('guiazap')){
        _aguardandoAtivacaoVitrine = false;
        falarVozVitrine('Modo voz ativado.');
      } else {
        falarVozVitrine('Fala "ativar" pra começar.');
      }
      return;
    }

    if(_aguardandoEscolhaPedidoOuCardapio){
      const textoNorm = normalizarTextoV(transcricao);
      _aguardandoEscolhaPedidoOuCardapio = false;
      if(textoNorm.includes('cardapio') || textoNorm.includes('cardápio') || textoNorm.includes('ouvir') || textoNorm.includes('ver tudo')){
        renderProdutos();
        falarVozVitrine(lerResultadosBuscaVitrine());
      } else {
        falarVozVitrine('Fala o nome do que você quer, ou "ver tudo" pra ouvir a lista.');
      }
      return;
    }

    processarComandoVozVitrine(transcricao);
  };

  _vozVitrineReconhecimento.onend = () => {
    _vozVitrineUltimoSinalDeVida = Date.now();
    // Reinicia sozinho pra manter a escuta contínua — só não reinicia se
    // o usuário desligou de propósito, ou se estamos no meio de uma fala
    // (nesse caso, quem reinicia é o próprio callback de "terminei de falar")
    if(_vozVitrineAtiva && !_vozVitrineFalando){
      try{
        _vozVitrineReconhecimento.start();
      } catch(e){
        // Se nem tentar reiniciar deu certo, o vigia (rodando a cada
        // poucos segundos) vai perceber que o microfone está "morto" e
        // recria tudo do zero sozinho
        console.warn('não deu pra reiniciar o reconhecimento de voz, o vigia vai tentar recriar', e);
      }
    }
  };

  _vozVitrineReconhecimento.onerror = (event) => {
    if(event.error === 'not-allowed'){
      falarVozVitrine('Preciso de permissão pra usar o microfone. Se você já permitiu antes e continua aparecendo, verifica as permissões do aplicativo nas configurações do celular.');
      pararModoVozVitrine();
      return;
    }
    // outros erros (ex: "no-speech") são normais e o onend() já reinicia sozinho
    _vozVitrineUltimoSinalDeVida = Date.now();
  };

  try{ _vozVitrineReconhecimento.start(); } catch(e){}
  _vozVitrineUltimoSinalDeVida = Date.now();
}

// Confere de tempos em tempos se o reconhecimento ainda está "vivo" — se
// ficar muito tempo sem nenhum sinal (nem começar, nem terminar, nem ouvir
// nada), o microfone travou silenciosamente e precisa ser recriado do zero
function _iniciarVigiaVozVitrine(SpeechRecognitionApi){
  clearInterval(_vozVitrineVigia);
  _vozVitrineVigia = setInterval(() => {
    if(!_vozVitrineAtiva){ clearInterval(_vozVitrineVigia); return; }
    if(_vozVitrineFalando) return; // durante a fala é normal não ter sinal de vida

    const semSinalHa = Date.now() - _vozVitrineUltimoSinalDeVida;
    if(semSinalHa > 8000){
      _vozVitrineTentativasReconexao++;
      console.warn('modo voz da Vitrine parece ter travado, recriando (tentativa ' + _vozVitrineTentativasReconexao + ')');
      try{ _vozVitrineReconhecimento.onend = null; _vozVitrineReconhecimento.onerror = null; _vozVitrineReconhecimento.stop(); } catch(e){}
      _criarReconhecimentoVitrine(SpeechRecognitionApi);

      if(_vozVitrineTentativasReconexao === 2){
        // Depois de duas tentativas automáticas, avisa a pessoa — pode ser
        // que o navegador tenha revogado a permissão do microfone
        falarVozVitrine('O microfone parou de responder. Reconectando...');
      }
    }
  }, 4000);
}

function pararModoVozVitrine(){
  _vozVitrineAtiva = false;
  if(typeof desativarModoVozPermanente === 'function') desativarModoVozPermanente();
  clearInterval(_vozVitrineVigia);
  if(typeof pararBiometriaSeAtiva === 'function') pararBiometriaSeAtiva();
  if(_vozVitrineReconhecimento){
    // Tira os "ouvidos" antes de parar — assim, mesmo se o navegador
    // disparar algum evento atrasado depois do stop/abort (comum em
    // computador), não sobra ninguém escutando pra processar aquilo
    _vozVitrineReconhecimento.onresult = null;
    _vozVitrineReconhecimento.onend = null;
    _vozVitrineReconhecimento.onerror = null;
    try{ _vozVitrineReconhecimento.abort(); } catch(e){}
    _vozVitrineReconhecimento = null;
  }
  _vozVitrineSynth.cancel();
  document.getElementById('btn-modo-voz-vitrine').style.background = '#6b46c1';
  document.getElementById('btn-modo-voz-vitrine').setAttribute('aria-label', 'Ativar modo voz, comprar sem tocar na tela');
  document.getElementById('painel-modo-voz-vitrine').style.display = 'none';

  // Segurança: se o modo somente voz estava ativo e a escuta parou (por
  // qualquer motivo), solta o bloqueio de toque sozinho — ficar travado
  // sem toque E sem voz funcionando seria pior do que soltar por segurança
  // (só solta NESSA tela: a escolha da pessoa continua salva, e o bloqueio
  // volta junto com a voz quando ela abrir o app de novo — antes, sair do
  // app desligava o modo somente voz de vez)
  if(_modoSomenteVozAtivoVitrine){
    _modoSomenteVozAtivoVitrine = false;
    _aguardandoPinParaDestravarVitrine = false;
    document.getElementById('overlay-modo-somente-voz-vitrine').style.display = 'none';
  }
}

// Cada fala ganha um número. Antes, quando uma fala era interrompida por
// outra (ex: "Pegando sua localização..." e logo depois o frete), o
// "terminei de falar" e o tempo-limite da fala ANTIGA disparavam no meio da
// NOVA e bagunçavam o microfone — às vezes ele parava de ouvir de vez e o
// pedido "travava" esperando resposta. Agora só a fala mais recente mexe
// no microfone.
let _idFalaVitrine = 0;

function _religarEscutaVitrine(){
  if(!_vozVitrineAtiva || !_vozVitrineReconhecimento) return;
  try{
    _vozVitrineReconhecimento.start();
  } catch(e){
    // Já estava ligado (normal) — ou travado: nesse caso o vigia recria
  }
  _vozVitrineUltimoSinalDeVida = Date.now();
}

function falarVozVitrine(texto){
  _ultimoTextoFaladoVitrine = texto;
  const idEstaFala = ++_idFalaVitrine;
  // Pausa a escuta enquanto fala — sem isso, o microfone "ouviria" a
  // própria voz do site e ficaria confuso (efeito eco)
  _vozVitrineFalando = true;
  _vozVitrineSynth.cancel();

  document.getElementById('voz-vitrine-status').textContent = '🔊 ' + texto;
  document.getElementById('voz-vitrine-indicador').style.background = '#4fc3a1';

  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  fala.rate = 1;

  const terminou = () => {
    if(idEstaFala !== _idFalaVitrine) return; // já tem outra fala mais nova
    if(!_vozVitrineFalando) return;          // já foi tratado
    document.getElementById('voz-vitrine-indicador').style.background = '#6b46c1';
    // Mantém o que foi perguntado na tela (ajuda a lembrar a pergunta)
    document.getElementById('voz-vitrine-status').textContent = '🎙️ Pode falar — ' + texto;
    _vozVitrineFalando = false;
    _religarEscutaVitrine();
  };
  fala.onend = terminou;
  fala.onerror = terminou;

  _vozVitrineSynth.speak(fala);
  // Garantia: alguns celulares não avisam quando terminam de falar (bem
  // comum em frase longa) — depois do tempo estimado, libera o microfone
  setTimeout(terminou, Math.max(5000, (texto || '').length * 75 + 1500));
}

let _estadoPessoaEmpresaVoz = null;
// { empresa, temProduto, etapa: 'compra_ou_conversar' | 'sabe_ou_lista' }

function extrairNomePessoaEmpresaDaFalaVitrine(textoNorm){
  let t = ' ' + String(textoNorm || '') + ' ';
  const prefixos = [
    'encontrar o contato de', 'achar o contato de', 'ver o contato de',
    'contato de', 'falar com', 'conversar com', 'chamar', 'menu de',
    'loja de', 'empresa de', 'quero o contato de', 'me passa o contato de'
  ];
  prefixos.forEach(p => { t = t.replace(new RegExp('\\s' + p + '\\s', 'g'), ' '); });
  t = t.replace(/\s(quero|queria|por favor|porfavor|por|pra|para|pro|o|a|os|as|de|do|da|dos|das)\s/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function falaParecePedidoDePessoaOuEmpresa(textoNorm){
  const pistas = ['falar com', 'conversar com', 'contato', 'papo', 'chamar', 'menu de', 'loja de'];
  return pistas.some(p => textoNorm.includes(p));
}

async function buscarEmpresaPorNomeVoz(nome){
  if(!nome || nome.length < 3) return [];
  const { data, error } = await supabaseClientV.from('profissionais')
    .select('id, name, user_id, whatsapp, cidade')
    .eq('status_pagamento', 'ativo')
    .ilike('name', '%' + nome + '%')
    .limit(8);
  if(error){
    console.warn(error);
    return [];
  }
  return data || [];
}

function empresaTemProdutoNaVitrine(empresaId){
  return (produtos || []).some(p => p.profissionais && p.profissionais.id === empresaId);
}

function irParaPapoDaEmpresaVoz(empresa){
  localStorage.setItem('retomarModoVozAoCarregar', '1');
  falarVozVitrine('Ela não tem produto à venda. Abrindo o Papo com ' + empresa.name + '.');
  setTimeout(() => { window.location.href = 'chat.html?empresa=' + empresa.id; }, 1200);
}

function irParaPapoDaEmpresaVozComProduto(empresa){
  localStorage.setItem('retomarModoVozAoCarregar', '1');
  falarVozVitrine('Abrindo o Papo com ' + empresa.name + '.');
  setTimeout(() => { window.location.href = 'chat.html?empresa=' + empresa.id; }, 1200);
}

function listarProdutosDaEmpresaEmVoz(empresa){
  empresaFiltroId = empresa.id;
  try{ history.replaceState({}, '', 'vitrine.html?empresa=' + empresa.id); } catch(e){}
  const h1 = document.querySelector('.vitrine-header h1');
  if(h1) h1.textContent = empresa.name;
  document.getElementById('v-search').value = '';
  renderProdutos();
  const lista = (produtos || []).filter(p => p.profissionais && p.profissionais.id === empresa.id);
  if(lista.length === 0){
    falarVozVitrine(empresa.name + ' não tem produto listado agora.');
    return;
  }
  const fala = lista.slice(0, 8).map(p => descreverProdutoVoz(p)).join('; ');
  falarVozVitrine('Produtos de ' + empresa.name + ': ' + fala + '. Fala o nome do que quiser comprar.');
}

async function tratarFalaPessoaOuEmpresaVitrine(transcricao){
  const t = normalizarTextoV(transcricao);

  if(_estadoPessoaEmpresaVoz && _estadoPessoaEmpresaVoz.etapa === 'compra_ou_conversar'){
    const querConversar = t.includes('conversar') || t.includes('papo') || t.includes('falar') || t.includes('contato') || t.includes('chat');
    const querComprar = t.includes('comprar') || t.includes('compra') || t.includes('produto') || t.includes('pedir');
    if(querConversar && !querComprar){
      const emp = _estadoPessoaEmpresaVoz.empresa;
      _estadoPessoaEmpresaVoz = null;
      irParaPapoDaEmpresaVozComProduto(emp);
      return true;
    }
    if(querComprar){
      _estadoPessoaEmpresaVoz.etapa = 'sabe_ou_lista';
      falarVozVitrine('Você já sabe o que quer comprar, ou quer saber quais produtos ' + _estadoPessoaEmpresaVoz.empresa.name + ' tem? Fala "já sei" ou "quais produtos".');
      return true;
    }
    falarVozVitrine('Não entendi. Fala "comprar" ou "conversar".');
    return true;
  }

  if(_estadoPessoaEmpresaVoz && _estadoPessoaEmpresaVoz.etapa === 'sabe_ou_lista'){
    const querLista = t.includes('quais') || t.includes('lista') || t.includes('produto') || t.includes('cardapio') || t.includes('cardápio') || t.includes('menu') || t.includes('saber');
    const jaSabe = t.includes('ja sei') || t.includes('já sei') || t.includes('sei o que') || t.includes('quero o');
    if(querLista && !jaSabe){
      const emp = _estadoPessoaEmpresaVoz.empresa;
      _estadoPessoaEmpresaVoz = null;
      listarProdutosDaEmpresaEmVoz(emp);
      return true;
    }
    if(jaSabe || (!querLista && t.length > 3)){
      _estadoPessoaEmpresaVoz = null;
      falarVozVitrine('Pode falar o que você quer comprar.');
      return true;
    }
    falarVozVitrine('Fala "já sei" se já sabe o produto, ou "quais produtos" pra eu listar.');
    return true;
  }

  if(!falaParecePedidoDePessoaOuEmpresa(t)) return false;

  const nome = extrairNomePessoaEmpresaDaFalaVitrine(t);
  if(!nome || nome.length < 3) return false;

  const empresas = await buscarEmpresaPorNomeVoz(nome);
  if(empresas.length === 0) return false;

  if(empresas.length > 1){
    falarVozVitrine('Achei mais de um: ' + empresas.map(e => e.name).join(', ') + '. Fala o nome certinho.');
    return true;
  }

  const empresa = empresas[0];
  const temProduto = empresaTemProdutoNaVitrine(empresa.id);

  if(!temProduto){
    irParaPapoDaEmpresaVoz(empresa);
    return true;
  }

  _estadoPessoaEmpresaVoz = { empresa, temProduto, etapa: 'compra_ou_conversar' };
  falarVozVitrine(empresa.name + ' tem produto à venda. Você quer comprar ou conversar?');
  return true;
}

// ---- Compartilhar produto por voz ----------------------------------
// "compartilhar produto", "compartilhar o X-Tudo no WhatsApp", "mandar o
// bolo no chat", "colocar o bolo no story". Antes não tinha esse comando
// e a fala caía no "não entendi".
let _estadoCompartilharVoz = null; // { etapa: 'produto'|'destino', destino, produtoId }

function _limparFalaV(x){
  return normalizarTextoV(x).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function _destinoCompartilharDaFalaV(t){
  if(/whats ?app|zap\b|zapzap/.test(t)) return 'whatsapp';
  if(/facebook|face\b/.test(t)) return 'facebook';
  if(/telegram/.test(t)) return 'telegram';
  if(/twitter|\bx\b/.test(t) && /twitter/.test(t)) return 'twitter';
  if(/\b(story|stories|storie|storys|estori|estoris|estory|estorie|estoria|estorias|historia|historias|istori|stor)\b|novidade/.test(t)) return 'story';
  if(/\bchat\b|papo/.test(t)) return 'chat';
  if(/copiar|copia|link/.test(t)) return 'link';
  return null;
}

// Desempate quando a fala bate com mais de um produto: se o nome de um
// deles é exatamente o que foi falado (ou todas as palavras do nome foram
// faladas), é esse — ex: "refrigerante de cola" escolhe "Refrigerante de
// cola" e não "Refrigerante Coca-Cola Original Garrafa 600ml". Também
// entende "o primeiro" / "o segundo" da última lista de "achei mais de um".
let _ultimosVariosProdutosV = null;

// A pessoa estava escolhendo um produto (pra excluir, compartilhar...) mas
// falou outro comando: larga a etapa em vez de insistir em "não achei"
function _pareceOutroComandoV(t){
  return /\b(story|stories|storys|estori|estoris|historias?|compartilh|editar|edita|comprar|carrinho|whats ?app|chat|papo|denunci|avali|favorit|filtr|voltar|volta|ir pra|ir para|vitrine|pedido|finalizar|anunciar|zeca|ver meus|meus produtos)\b/.test(t);
}
const _STOP_NOME_PRODUTO_V = /^(de|do|da|dos|das|o|a|os|as|um|uma|e|com|em|no|na)$/;

function _palavrasNomeProdutoV(nome){
  return _limparFalaV(nome).split(' ').filter(w => w.length > 1 && !_STOP_NOME_PRODUTO_V.test(w));
}

function _escolherPorOrdinalV(texto){
  const lista = _ultimosVariosProdutosV;
  if(!lista || !lista.length) return null;
  const t = _limparFalaV(texto);
  const ord = { primeiro: 1, primeira: 1, segundo: 2, segunda: 2, terceiro: 3, terceira: 3, quarto: 4, quarta: 4, quinto: 5, quinta: 5, ultimo: -1, ultima: -1 };
  let n = null;
  const d = t.match(/^(o |a |numero |opcao |o numero |a opcao )?(\d)$/);
  if(d) n = parseInt(d[2], 10);
  // número por extenso sozinho: "quatro", "o dois", "número três"
  const CARD = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5 };
  const c = t.match(/^(o |a |numero |opcao |o numero |a opcao )?(um|uma|dois|duas|tres|quatro|cinco)$/);
  if(!n && c) n = CARD[c[2]];
  if(!n) for(const w of t.split(' ')){ if(ord[w]){ n = ord[w]; break; } }
  if(n === -1) n = Math.min(lista.length, 5);
  return n && lista[n - 1] ? lista[n - 1] : null;
}

function _desempatarProdutosV(achados, texto){
  if(!achados || achados.length < 2) return achados;
  const falado = _palavrasNomeProdutoV(texto);
  const faladoJunto = falado.join(' ');
  const exatos = achados.filter(p => _palavrasNomeProdutoV(p.nome).join(' ') === faladoJunto);
  if(exatos.length === 1) return exatos;
  // Todas as palavras do nome foram faladas (e o nome não tem nada a mais)
  const completos = achados.filter(p => { const pn = _palavrasNomeProdutoV(p.nome); return pn.length && pn.every(w => falado.includes(w)); });
  if(completos.length === 1) return completos;
  return achados;
}

function _avisarVariosProdutosV(lista, final){
  _ultimosVariosProdutosV = lista.slice(0, 5);
  return 'Achei mais de um: ' + _ultimosVariosProdutosV.map((p, i) => (i + 1) + ': ' + p.nome + (p.preco ? ', ' + String(p.preco).replace('.', ',') + ' reais' : '')).join('; ') + '. ' + (final || 'Fala "o primeiro", "o segundo", ou o nome completo.');
}

// Acha um produto pelo que foi falado. Prefere os produtos que estão na
// tela (ex: "Seus produtos") e depois o resto.
function _acharProdutoPorFalaV(texto){
  const tirar = /\b(compartilhar|compartilha|compartilhe|mandar|manda|enviar|envia|colocar|coloca|postar|posta|publicar|publica|no|na|nos|nas|o|a|os|as|de|do|da|um|uma|produto|produtos|esse|este|isso|pra|para|pro|pros|pelo|pela|meu|minha|meus|minhas|em|whats ?app|zap|facebook|face|telegram|twitter|story|stories|storys|storie|estori|estoris|estory|estoria|estorias|historia|historias|chat|papo|link|copiar|e|com|quero|eu)\b/g;
  const palavras = _limparFalaV(texto).replace(tirar, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(w => w.length > 1);
  if(!palavras.length) return { produto: null, palavras: [] };
  const naTela = new Set(Array.from(document.querySelectorAll('[onclick^="toggleMenuCompartilhar"]')).map(b => (b.getAttribute('onclick').match(/toggleMenuCompartilhar\('([^']+)'/) || [])[1]).filter(Boolean));
  const lista = produtos.slice().sort((a, b) => (naTela.has(b.id) ? 1 : 0) - (naTela.has(a.id) ? 1 : 0));
  const porOrdem = _escolherPorOrdinalV(texto);
  if(porOrdem) return { produto: porOrdem, palavras, varios: null };
  const achados = _desempatarProdutosV(lista.filter(p => { const n = ' ' + _limparFalaV(p.nome) + ' '; return palavras.every(w => n.includes(w)); }), texto);
  return { produto: achados[0] || null, palavras, varios: achados.length > 1 ? achados : null };
}

function _cardDoProdutoV(id){
  const b = document.querySelector('[onclick^="toggleMenuCompartilhar"][onclick*="\'' + id + '\'"]');
  return b ? (b.closest('.card-produto') || b) : null;
}

let _estadoZapNumeroV = null;
function tratarNumeroZapV(transcricao){
  const est = _estadoZapNumeroV;
  if(!est) return false;
  const t = _limparFalaV(transcricao);
  if(/^(cancelar|cancela|deixa|esquece|nao)$/.test(t)){ _estadoZapNumeroV = null; falarVozVitrine('Ok, não mandei.'); return true; }
  const numero = numeroWhatsappFalado(transcricao);
  const escolherLa = /\b(escolher|lista|contatos|la no whats|no whatsapp|qualquer|nao sei|eu escolho)\b/.test(t);
  if(!numero && !escolherLa){
    if(/\d/.test(t)){ falarVozVitrine('Não entendi o número. Fala com DDD, tipo 4 6, 9 9 9 9 9, 1 2 3 4. Ou "escolher lá".'); return true; }
    _estadoZapNumeroV = null;
    return false; // falou outra coisa — deixa o resto entender
  }
  _estadoZapNumeroV = null;
  const url = urlWhatsappCompartilhar(est.mensagem, numero);
  falarVozVitrine(numero
    ? 'Abrindo a conversa com ' + numero.split('').join(' ') + ' no WhatsApp, com a mensagem já escrita. Lá é só tocar em enviar, no canto de baixo à direita.'
    : 'Abrindo a lista do WhatsApp. Escolhe o contato e toca em enviar.');
  setTimeout(() => { (typeof abrirWhatsappGuiaZap === 'function' ? abrirWhatsappGuiaZap : (u => { window.location.href = u; }))(url); }, numero ? 4500 : 2500);
  return true;
}

async function _executarCompartilharV(p, destino){
  _estadoCompartilharVoz = null;
  const card = _cardDoProdutoV(p.id);
  if(card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const link = window.location.origin + '/vitrine.html?produto=' + p.id;
  const texto = 'Confira ' + p.nome + ' na Vitrine GuiaZap!';
  const url = {
    whatsapp: 'https://wa.me/?text=' + encodeURIComponent(texto) + '%20' + encodeURIComponent(link),
    facebook: 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(link),
    telegram: 'https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(texto),
    twitter: 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(texto) + '&url=' + encodeURIComponent(link)
  }[destino];
  if(destino === 'whatsapp' && typeof urlWhatsappCompartilhar === 'function'){
    _estadoZapNumeroV = { produto: p, mensagem: texto + ' ' + link };
    falarVozVitrine('Mandar ' + p.nome + ' no WhatsApp pra quem? Fala o número com DDD, que eu já abro a conversa com a mensagem escrita. Ou fala "escolher lá" pra abrir a lista de contatos do WhatsApp.');
    return;
  }
  if(url){
    const nomes = { whatsapp: 'WhatsApp', facebook: 'Facebook', telegram: 'Telegram', twitter: 'X' };
    falarVozVitrine('Abrindo o ' + nomes[destino] + ' pra mandar ' + p.nome + '. Lá é só escolher pra quem.');
    setTimeout(() => { if(destino === 'whatsapp' && typeof abrirWhatsappGuiaZap === 'function') abrirWhatsappGuiaZap(url); else window.location.href = url; }, 2500);
    return;
  }
  if(destino === 'chat'){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    falarVozVitrine('Abrindo o Papo pra mandar ' + p.nome + '...');
    setTimeout(() => compartilharProdutoNoChat(p.id, p.nome), 1500);
    return;
  }
  if(destino === 'story'){
    // Story é da empresa: só dá pra postar produto que é seu (antes, com
    // produto de outra empresa, ia pra página inicial e não acontecia nada)
    if(!(currentUserV && p.profissionais && p.profissionais.user_id === currentUserV.id)){
      falarVozVitrine('O Story é pra divulgar os produtos da sua própria empresa. Esse é de ' + ((p.profissionais && p.profissionais.name) || 'outra empresa') + '. Pra divulgar ele, fala "compartilhar no WhatsApp".');
      return;
    }
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    localStorage.setItem('falarAoAbrirStoryVoz', p.nome);
    falarVozVitrine('Abrindo o Story com ' + p.nome + '...');
    setTimeout(() => colocarProdutoNoStory(p.id, p.profissional_id), 1500);
    return;
  }
  if(destino === 'link'){
    try{
      await navigator.clipboard.writeText(link);
      falarVozVitrine('Copiei o link de ' + p.nome + '. Agora é só colar onde quiser.');
    } catch(e){
      toggleMenuCompartilhar(p.id);
      falarVozVitrine('Não consegui copiar sozinho. Abri as opções de ' + p.nome + ', toca em Copiar link.');
    }
    return;
  }
  // Sem destino: abre o menu e pergunta
  const menu = document.getElementById('menu-compartilhar-' + p.id);
  if(menu && menu.style.display !== 'block') toggleMenuCompartilhar(p.id);
  _estadoCompartilharVoz = { etapa: 'destino', produtoId: p.id };
  falarVozVitrine('Compartilhar ' + p.nome + ' onde? WhatsApp, Facebook, Telegram, no chat do Papo, no story, ou copiar o link?');
}

// Devolve true se tratou a fala
async function tratarCompartilharPorVozV(transcricao){
  const t = _limparFalaV(transcricao);
  if(_estadoCompartilharVoz){
    if(/^(cancelar|cancela|sair|parar|esquece|deixa pra la|nao|nenhum|voltar)\b/.test(t) || _pareceReclamacaoOuDesistenciaV(t)){
      _estadoCompartilharVoz = null;
      falarVozVitrine('Ok, não compartilhei.');
      return true;
    }
    const est = _estadoCompartilharVoz;
    if(est.etapa === 'destino'){
      const destino = _destinoCompartilharDaFalaV(t);
      const p = produtos.find(x => x.id === est.produtoId);
      if(destino && p){ await _executarCompartilharV(p, destino); return true; }
      _estadoCompartilharVoz = null;
      return false; // falou outra coisa — deixa o resto entender
    }
    if(est.etapa === 'produto'){
      const r = _acharProdutoPorFalaV(transcricao);
      if(r.produto){ await _executarCompartilharV(r.produto, est.destino || _destinoCompartilharDaFalaV(t)); return true; }
      if(r.varios){ falarVozVitrine(_avisarVariosProdutosV(r.varios)); return true; }
      if(/^(cancelar|cancela|deixa|esquece)$/.test(t) || (_pareceOutroComandoV(t) && !_destinoCompartilharDaFalaV(t))){ _estadoCompartilharVoz = null; if(/^(cancelar|cancela|deixa|esquece)$/.test(t)){ falarVozVitrine('Ok, não compartilhei.'); return true; } return false; }
      est.erros = (est.erros || 0) + 1;
      if(est.erros >= 2){ _estadoCompartilharVoz = null; return false; }
      falarVozVitrine('Não achei esse produto. Fala o nome dele de novo, ou "cancelar".');
      return true;
    }
  }

  const pedeCompartilhar = /^(eu )?(quero |queria )?(compartilhar|compartilha|compartilhe|divulgar)\b/.test(t)
    || /^(mandar|manda|enviar|envia|colocar|coloca|postar|posta)\b.*\b(no|na|nos|nas|pelo|pela|pro|pros|em|meu|meus) (whats ?app|zap|facebook|telegram|chat|papo|story|stories|storie|storys|estori|estoris|estory|estoria|estorias|historia|historias)\b/.test(t);
  if(!pedeCompartilhar) return false;

  const destino = _destinoCompartilharDaFalaV(t);
  const r = _acharProdutoPorFalaV(transcricao);
  let produto = r.produto;
  if(!produto && !r.palavras.length){
    // "compartilhar produto" sem nome: usa o que está em destaque ou, se
    // só tem um produto na tela, esse
    const naTela = Array.from(document.querySelectorAll('[onclick^="toggleMenuCompartilhar"]')).map(b => (b.getAttribute('onclick').match(/toggleMenuCompartilhar\('([^']+)'/) || [])[1]).filter(Boolean);
    if(produtoFiltroId) produto = produtos.find(p => p.id === produtoFiltroId) || null;
    else if(naTela.length === 1) produto = produtos.find(p => p.id === naTela[0]) || null;
  }
  if(produto){ await _executarCompartilharV(produto, destino); return true; }

  // Story só pode ser de produto da própria pessoa: já diz quais são
  if(destino === 'story' && !r.palavras.length){
    const meus = typeof meusProdutosParaVoz === 'function' ? meusProdutosParaVoz() : [];
    if(!currentUserV || !meus.length){ falarVozVitrine('Pra colocar no story, o produto tem que ser seu. Você ainda não tem produtos na Vitrine.'); return true; }
    if(meus.length === 1){ await _executarCompartilharV(meus[0], 'story'); return true; }
    _estadoCompartilharVoz = { etapa: 'produto', destino };
    falarVozVitrine(_avisarVariosProdutosV(meus, 'Qual deles vai pro story? Fala "o primeiro", "o segundo", ou o nome.').replace('Achei mais de um', 'Seus produtos'));
    return true;
  }
  _estadoCompartilharVoz = { etapa: 'produto', destino };
  falarVozVitrine(r.palavras.length ? 'Não achei esse produto. Qual produto você quer compartilhar? Fala o nome dele.' : 'Qual produto você quer compartilhar? Fala o nome dele.');
  return true;
}

// ---- Excluir produto por voz (só os da própria pessoa) ---------------
// "excluir produto", "apagar o bolo de cenoura". Sempre pede "sim" antes
// de apagar — não tem como desfazer.
let _estadoExcluirProdutoVoz = null; // { etapa: 'produto'|'confirmar', produtoId }

function _acharMeuProdutoPorFalaV(texto){
  const tirar = /\b(excluir|exclui|exclua|apagar|apaga|apague|remover|remove|remova|deletar|deleta|tirar|tira|ver|abrir|mostrar|mostra|da vitrine|o|a|os|as|de|do|da|um|uma|produto|esse|este|isso|meu|minha|e|com|quero|eu)\b/g;
  const palavras = _limparFalaV(texto).replace(tirar, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(w => w.length > 1);
  const porOrdem = _escolherPorOrdinalV(texto);
  if(porOrdem && meusProdutosParaVoz().some(p => p.id === porOrdem.id)) return { produto: porOrdem, varios: null, palavras };
  if(!palavras.length) return { produto: null, palavras: [] };
  const achados = _desempatarProdutosV(meusProdutosParaVoz().filter(p => { const n = ' ' + _limparFalaV(p.nome) + ' '; return palavras.every(w => n.includes(w)); }), texto);
  return { produto: achados.length === 1 ? achados[0] : null, varios: achados.length > 1 ? achados : null, palavras };
}

function _pedirConfirmacaoExcluirV(p){
  _estadoExcluirProdutoVoz = { etapa: 'confirmar', produtoId: p.id };
  const card = document.querySelector('[onclick*="excluirProduto"][onclick*="\'' + p.id + '\'"]');
  if(card) (card.closest('.card-produto') || card).scrollIntoView({ behavior: 'smooth', block: 'center' });
  falarVozVitrine('Excluir ' + p.nome + ' da Vitrine? Isso não tem volta. Fala "sim, excluir" ou "não".');
}

async function tratarExcluirProdutoPorVozV(transcricao){
  const t = _limparFalaV(transcricao);
  if(_estadoExcluirProdutoVoz){
    const est = _estadoExcluirProdutoVoz;
    if(/^(nao|cancelar|cancela|sair|parar|esquece|deixa pra la|deixa|voltar|nenhum)\b/.test(t) || _pareceReclamacaoOuDesistenciaV(t)){
      _estadoExcluirProdutoVoz = null;
      falarVozVitrine('Ok, não excluí nada.');
      return true;
    }
    if(est.etapa === 'confirmar'){
      if(/^(sim|pode|confirmo|confirma|exclui|excluir|apaga|apagar|isso)\b/.test(t)){
        _estadoExcluirProdutoVoz = null;
        const p = produtos.find(x => x.id === est.produtoId);
        const { error } = await supabaseClientV.from('produtos').delete().eq('id', est.produtoId);
        if(error){ console.error(error); falarVozVitrine('Deu erro ao excluir. Tenta de novo daqui a pouco.'); return true; }
        await loadProdutos();
        falarVozVitrine((p ? p.nome : 'O produto') + ' foi excluído da Vitrine.');
        return true;
      }
      if(_pareceOutroComandoV(t)){ _estadoExcluirProdutoVoz = null; return false; }
      falarVozVitrine('Fala "sim, excluir" pra apagar, ou "não" pra deixar como está.');
      return true;
    }
    if(est.etapa === 'produto'){
      const r = _acharMeuProdutoPorFalaV(transcricao);
      if(r.produto){ _pedirConfirmacaoExcluirV(r.produto); return true; }
      if(r.varios){ falarVozVitrine(_avisarVariosProdutosV(r.varios)); return true; }
      if(_pareceOutroComandoV(t)){ _estadoExcluirProdutoVoz = null; return false; }
      est.erros = (est.erros || 0) + 1;
      if(est.erros >= 2){
        const meus = meusProdutosParaVoz();
        falarVozVitrine('Não achei. Seus produtos: ' + meus.slice(0, 6).map(p => p.nome).join(', ') + (meus.length > 6 ? ', e outros' : '') + '. Fala qual, ou "cancelar".');
      } else {
        falarVozVitrine('Não achei esse entre os seus produtos. Fala o nome de novo, ou "cancelar".');
      }
      return true;
    }
  }

  if(t.includes('carrinho') || t.includes('pedido')) return false; // isso é do carrinho
  const pede = /^(eu )?(quero |queria )?(excluir|exclui|exclua|apagar|apaga|apague|deletar|deleta|remover|remove|remova)\b/.test(t);
  if(!pede) return false;
  const r = _acharMeuProdutoPorFalaV(transcricao);
  // "remover o bolo" sem a palavra produto e sem achar nos meus produtos
  // pode ser do carrinho — deixa pro resto
  if(!r.produto && !r.varios && !/\bproduto/.test(t)) return false;
  if(!currentUserV){ falarVozVitrine('Pra excluir produto, entra na sua conta primeiro.'); return true; }
  const meus = meusProdutosParaVoz();
  if(!meus.length){ falarVozVitrine('Você não tem produtos cadastrados pra excluir.'); return true; }
  if(r.produto){ _pedirConfirmacaoExcluirV(r.produto); return true; }
  if(r.varios){ _estadoExcluirProdutoVoz = { etapa: 'produto' }; falarVozVitrine(_avisarVariosProdutosV(r.varios, 'Qual deles? Fala "o primeiro", "o segundo", ou o nome completo.')); return true; }
  if(meus.length === 1){ _pedirConfirmacaoExcluirV(meus[0]); return true; }
  _estadoExcluirProdutoVoz = { etapa: 'produto' };
  falarVozVitrine('Qual produto você quer excluir? Fala o nome dele, ou "cancelar".');
  return true;
}

// Avaliação de produto por voz (usa o fluxo genérico de comandos-navegacao-voz.js)
function _cfgAvaliacaoProdutoVozV(p){
  return {
    nome: p.nome,
    boxId: 'review-produto-box-' + p.id,
    comentarioId: 'review-produto-comentario-' + p.id,
    msgId: 'review-produto-msg-' + p.id,
    selecionarNota: n => selecionarNotaProduto(p.id, n),
    enviar: () => enviarAvaliacaoProduto(p.id),
    falar: falarVozVitrine
  };
}
window._acharAvaliacaoAbertaVoz = function(){
  const aberta = Array.from(document.querySelectorAll('[id^="review-produto-box-"]')).find(b => b.style.display !== 'none');
  if(!aberta) return null;
  const id = aberta.id.replace('review-produto-box-', '');
  const p = produtos.find(x => String(x.id) === id);
  return p ? _cfgAvaliacaoProdutoVozV(p) : null;
};

// ---- Denúncias por voz ---------------------------------------------
// Denunciar um produto TODO por voz (pra quem não enxerga a tela): lê os
// motivos numerados, pergunta se quer explicar, confirma e envia.
let _estadoDenunciaVozV = null;

function _motivosDenunciaV(produtoId){
  const sel = document.getElementById('denuncia-produto-motivo-' + produtoId);
  if(!sel) return [];
  return Array.from(sel.options).filter(o => o.value).map(o => ({ valor: o.value, texto: o.textContent.trim() }));
}

function iniciarDenunciaPorVozV(p){
  const box = document.getElementById('denuncia-produto-box-' + p.id);
  if(!box){ falarVozVitrine('Não achei a denúncia desse produto na tela. Busca ele primeiro e fala "denunciar" de novo.'); return; }
  box.style.display = 'block';
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const motivos = _motivosDenunciaV(p.id);
  _estadoDenunciaVozV = { produtoId: p.id, nome: p.nome, etapa: 'motivo' };
  falarVozVitrine('Denúncia de ' + p.nome + '. Qual o motivo? ' + motivos.map((m, i) => (i + 1) + ': ' + m.texto).join('. ') + '. Fala o número ou o motivo, ou "cancelar".');
}

function _acharMotivoDenunciaFaladoV(t, motivos){
  const ord = { um: 1, primeiro: 1, dois: 2, segundo: 2, tres: 3, terceiro: 3, quatro: 4, quarto: 4, cinco: 5, quinto: 5, seis: 6, sexto: 6 };
  const m = t.match(/\b(\d)\b/);
  let n = m ? parseInt(m[1], 10) : null;
  if(!n){ for(const w of t.split(' ')){ if(ord[w]){ n = ord[w]; break; } } }
  if(n && motivos[n - 1]) return motivos[n - 1];
  const chaves = [
    [/golpe|falso|falsificad|fraude|engan(ou|aram)/, /falso|golpe/],
    [/enganos|foto|descri|imagem|diferente/, /enganos/],
    [/preco|valor|caro|errado/, /preco/],
    [/ofensiv|palavrao|racis|preconceit|pornogra|nojent|violen/, /ofensiv/],
    [/outro|outra coisa|nenhum desses/, /outro/]
  ];
  for(const [fala, motivo] of chaves){
    if(fala.test(t)){
      const achado = motivos.find(x => motivo.test(_limparFalaV(x.texto)));
      if(achado) return achado;
    }
  }
  return motivos.find(x => t.includes(_limparFalaV(x.texto))) || null;
}

async function tratarEtapaDenunciaVozV(transcricao){
  const t = _limparFalaV(transcricao);

  // Sem estado, mas a caixinha de denúncia está aberta na tela (abriu
  // tocando) e a pessoa fala do motivo: começa o fluxo por voz por ela
  if(!_estadoDenunciaVozV){
    if(!/(motivo|denunci)/.test(t)) return false;
    const aberta = Array.from(document.querySelectorAll('[id^="denuncia-produto-box-"]')).find(b => b.style.display !== 'none');
    if(!aberta) return false;
    const id = aberta.id.replace('denuncia-produto-box-', '');
    const p = produtos.find(x => String(x.id) === id);
    if(!p) return false;
    iniciarDenunciaPorVozV(p);
    return true;
  }

  const est = _estadoDenunciaVozV;
  if(/^(cancelar|cancela|deixa|deixa pra la|desistir|nao quero mais|esquece)$/.test(t)){
    _estadoDenunciaVozV = null;
    const box = document.getElementById('denuncia-produto-box-' + est.produtoId);
    if(box) box.style.display = 'none';
    falarVozVitrine('Tudo bem, cancelei a denúncia.');
    return true;
  }

  if(est.etapa === 'motivo'){
    const motivos = _motivosDenunciaV(est.produtoId);
    if(/^(repete|repetir|quais|quais sao|de novo|nao entendi)/.test(t)){
      falarVozVitrine('Os motivos são: ' + motivos.map((m, i) => (i + 1) + ': ' + m.texto).join('. ') + '.');
      return true;
    }
    const escolhido = _acharMotivoDenunciaFaladoV(t, motivos);
    if(!escolhido){
      falarVozVitrine('Não entendi o motivo. Fala o número de 1 a ' + motivos.length + ', ou "repete" pra ouvir de novo.');
      return true;
    }
    document.getElementById('denuncia-produto-motivo-' + est.produtoId).value = escolhido.valor;
    est.motivo = escolhido.texto;
    est.etapa = 'descricao';
    falarVozVitrine('Motivo: ' + escolhido.texto + '. Quer explicar o que aconteceu? Fala agora, ou "pular".');
    return true;
  }

  if(est.etapa === 'descricao'){
    const campo = document.getElementById('denuncia-produto-descricao-' + est.produtoId);
    if(/^(pular|pula|nao|nao precisa|sem descricao|nada|so isso)$/.test(t)){
      if(campo) campo.value = '';
    } else if(campo){
      campo.value = transcricao.trim();
    }
    est.etapa = 'confirmar';
    falarVozVitrine('Vou denunciar ' + est.nome + ' por: ' + est.motivo + (campo && campo.value ? ', dizendo: ' + campo.value : '') + '. Posso enviar? Fala sim ou não.');
    return true;
  }

  if(est.etapa === 'confirmar'){
    if(/^(sim|pode|pode enviar|envia|enviar|manda|confirmo|isso|ok|beleza)\b/.test(t)){
      _estadoDenunciaVozV = null;
      await enviarDenunciaProduto(est.produtoId);
      const msg = document.getElementById('denuncia-produto-msg-' + est.produtoId);
      const texto = msg ? msg.textContent : '';
      falarVozVitrine(/erro/.test(texto) ? 'Não consegui enviar a denúncia agora. Tenta de novo daqui a pouco.' : 'Denúncia enviada. Obrigado por ajudar a manter o GuiaZap seguro.');
      return true;
    }
    if(/^(nao|não)\b/.test(t)){
      _estadoDenunciaVozV = null;
      const box = document.getElementById('denuncia-produto-box-' + est.produtoId);
      if(box) box.style.display = 'none';
      falarVozVitrine('Ok, não enviei a denúncia.');
      return true;
    }
    falarVozVitrine('Fala "sim" pra enviar a denúncia, ou "não" pra cancelar.');
    return true;
  }
  return false;
}

// Dono: "ver denúncias", "tenho denúncia?" → lê as denúncias recebidas
// nos seus produtos. Cliente: "denunciar o X" → abre a caixinha de
// denúncia do produto.
async function tratarDenunciasPorVozV(transcricao){
  const t = _limparFalaV(transcricao);
  if(!/denunci/.test(t)) return false;

  if(/^(eu )?(quero |queria )?(denunciar|denuncia|fazer (uma )?denuncia)\b/.test(t) && !/(recebi|recebid|minhas|meus|tenho)/.test(t)){
    const tirar = /\b(denunciar|denuncia|fazer|uma|quero|queria|eu|o|a|esse|este|produto|de|do|da)\b/g;
    const palavras = t.replace(tirar, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(w => w.length > 1);
    const alvo = palavras.length ? produtos.find(p => { const n = ' ' + _limparFalaV(p.nome) + ' '; return palavras.every(w => n.includes(w)); }) : null;
    if(!alvo){ falarVozVitrine('Qual produto você quer denunciar? Fala "denunciar" e o nome do produto.'); return true; }
    if(currentUserV && alvo.profissionais && alvo.profissionais.user_id === currentUserV.id){ falarVozVitrine('Esse produto é seu, não dá pra denunciar.'); return true; }
    iniciarDenunciaPorVozV(alvo);
    return true;
  }

  // Ver denúncias recebidas nos próprios produtos
  const meus = meusProdutosParaVoz();
  if(!currentUserV || !meus.length){
    falarVozVitrine('As denúncias recebidas aparecem pra quem tem produto na Vitrine. Você ainda não tem produtos.');
    return true;
  }
  const { data, error } = await supabaseClientV.from('denuncias_produtos').select('produto_id, motivo').in('produto_id', meus.map(p => p.id));
  if(error){ falarVozVitrine('Não consegui ver as denúncias agora. Tenta de novo daqui a pouco.'); return true; }
  if(!data || !data.length){ falarVozVitrine('Boa notícia: nenhum dos seus produtos tem denúncia.'); return true; }
  const porProduto = {};
  data.forEach(d => { (porProduto[d.produto_id] = porProduto[d.produto_id] || []).push(d.motivo); });
  const partes = Object.keys(porProduto).map(id => {
    const p = meus.find(x => x.id === id);
    const motivos = [...new Set(porProduto[id])].join(', ');
    return (p ? p.nome : 'um produto') + ': ' + porProduto[id].length + (porProduto[id].length === 1 ? ' denúncia' : ' denúncias') + ' (' + motivos + ')';
  });
  // Abre a caixinha de denúncias desses produtos na tela
  Object.keys(porProduto).forEach(id => {
    const box = document.getElementById('denuncias-produto-recebidas-' + id);
    if(box && box.style.display !== 'block') toggleDenunciasProdutoRecebidas(id);
  });
  const primeiro = document.getElementById('denuncias-produto-recebidas-' + Object.keys(porProduto)[0]);
  if(primeiro) primeiro.scrollIntoView({ behavior: 'smooth', block: 'center' });
  falarVozVitrine('Você tem ' + data.length + (data.length === 1 ? ' denúncia' : ' denúncias') + '. ' + partes.join('; ') + '.');
  return true;
}

// ---- Produto em foco: depois de achar UM produto por voz, fala o que
// dá pra fazer com ele e entende a escolha ("whatsapp", "compartilhar",
// "favoritar", "avaliar"...) sem precisar repetir o nome do produto
let _produtoEmFocoVozV = null;

function _ehDonoDoProdutoV(p){
  return !!(currentUserV && p && p.profissionais && p.profissionais.user_id === currentUserV.id);
}

function _opcoesProdutoFalaV(p){
  const op = [];
  const dono = _ehDonoDoProdutoV(p);
  if(dono) return 'Dá pra: editar, mudar a foto, excluir, compartilhar, enviar no chat, colocar no story, ou ver denúncias.';
  if(p.disponivel_venda !== false){
    if(p.link_externo) op.push('comprar no site do vendedor');
    else op.push('comprar');
  }
  if(p.profissionais && p.profissionais.whatsapp) op.push('chamar no WhatsApp');
  op.push('compartilhar', 'enviar no chat', 'favoritar', 'avaliar');
  if(_ehDonoDoProdutoV(p)) op.push('editar', 'excluir', 'ver denúncias');
  else op.push('denunciar');
  return 'Dá pra: ' + op.slice(0, -1).join(', ') + ', ou ' + op[op.length - 1] + '.';
}

function _focarProdutoVozV(p){
  _produtoEmFocoVozV = p || null;
  if(!p) return;
  const b = document.querySelector('[onclick^="toggleMenuCompartilhar"][onclick*="\'' + p.id + '\'"]');
  const card = b ? (b.closest('.card-produto') || b) : null;
  if(card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

let _escolhendoMeuProdutoV = false;

function _falarMeusProdutosV(){
  const meus = meusProdutosParaVoz();
  if(!meus.length){ falarVozVitrine('Você ainda não tem produtos. Fala "anunciar produto" pra cadastrar o primeiro.'); return; }
  const nomes = meus.slice(0, 8).map(p => p.nome + (p.preco ? ' por ' + String(p.preco).replace('.', ',') + ' reais' : ''));
  _escolhendoMeuProdutoV = true;
  falarVozVitrine('Você tem ' + meus.length + (meus.length === 1 ? ' produto: ' : ' produtos: ') + nomes.join('; ') + (meus.length > 8 ? ', e mais ' + (meus.length - 8) : '') + '. Qual você quer ver? Fala o nome, ou "anunciar produto" pra cadastrar outro.');
}

// Depois de listar os próprios produtos: a pessoa fala o nome de um e
// ele fica em foco, já com as opções (editar, excluir, compartilhar...)
function tratarEscolhaMeuProdutoV(transcricao){
  if(!_escolhendoMeuProdutoV) return false;
  const r = _acharMeuProdutoPorFalaV(transcricao);
  if(r.produto){
    _escolhendoMeuProdutoV = false;
    _focarProdutoVozV(r.produto);
    falarVozVitrine(r.produto.nome + (r.produto.preco ? ', ' + String(r.produto.preco).replace('.', ',') + ' reais' : '') + '. ' + _opcoesProdutoFalaV(r.produto));
    return true;
  }
  if(r.varios){
    falarVozVitrine(_avisarVariosProdutosV(r.varios));
    return true;
  }
  _escolhendoMeuProdutoV = false; // falou outra coisa — deixa o resto entender
  return false;
}

// Devolve true se a fala era uma ação pro produto em foco
async function tratarAcaoProdutoEmFocoV(transcricao){
  const p = _produtoEmFocoVozV;
  if(!p) return false;
  const t = _limparFalaV(transcricao);
  if(!t || t.split(' ').length > 6 || /codigo/.test(t)) return false;
  const dono = _ehDonoDoProdutoV(p);

  if(/^(quais|que|o que) (sao as )?(opcoes|da pra fazer|posso fazer)|^(opcoes|ver opcoes|repete|repetir)$/.test(t)){
    falarVozVitrine(p.nome + '. ' + _opcoesProdutoFalaV(p));
    return true;
  }
  if(/\b(no site|site do vendedor|comprar direto)\b/.test(t) && p.link_externo){
    falarVozVitrine('Abrindo o site do vendedor...');
    setTimeout(() => avisarSaidaLinkExterno(p.link_externo), 1500);
    return true;
  }
  if(/\b(chamar|falar|conversar|mandar mensagem)\b.*\b(whats ?app|zap|vendedor|loja)\b|^(whats ?app|no whats ?app|zap|no zap)$/.test(t)){
    const zap = p.profissionais && (p.profissionais.whatsapp || '').replace(/\D/g, '');
    if(!zap){ falarVozVitrine('Essa empresa não tem WhatsApp cadastrado. Dá pra falar pelo chat do Papo.'); return true; }
    falarVozVitrine('Abrindo o WhatsApp da ' + (p.profissionais.name || 'empresa') + '...');
    const _msgZap = 'Olá! Vi o produto "' + p.nome + '" na Vitrine do GuiaZap e tenho interesse.';
    const url = typeof urlWhatsappConversa === 'function' ? urlWhatsappConversa('55' + zap, _msgZap) : 'https://wa.me/55' + zap + '?text=' + encodeURIComponent(_msgZap);
    setTimeout(() => { (typeof abrirWhatsappGuiaZap === 'function' ? abrirWhatsappGuiaZap : (u => { window.location.href = u; }))(url); }, 2000);
    return true;
  }
  if(/^(compartilhar|compartilha|divulgar)\b/.test(t)){
    await _executarCompartilharV(p, _destinoCompartilharDaFalaV(t));
    return true;
  }
  if(/^(enviar|envia|mandar|manda)( no| pelo)? (chat|papo)$/.test(t)){ await _executarCompartilharV(p, 'chat'); return true; }
  if(/^(colocar|coloca|postar|posta|compartilhar|compartilha|mandar|manda|por|botar|bota)( no| nos| na| nas| pro| pra)? (meu |minha )?(story|stories|storie|storys|estori|estoris|estory|estorie|estoria|estorias|historia|historias|istori|stor)$/.test(t)){ await _executarCompartilharV(p, 'story'); return true; }
  if(/^(favoritar|favorita|salvar nos favoritos|adicionar aos favoritos|desfavoritar|tirar dos favoritos)$/.test(t)){
    const ja = favoritosProdutos.has(p.id);
    toggleFavoritoProduto(p.id);
    falarVozVitrine(ja ? 'Tirei ' + p.nome + ' dos favoritos.' : 'Coloquei ' + p.nome + ' nos favoritos.');
    return true;
  }
  if(/^(avaliar|avalia|dar nota|deixar avaliacao)$/.test(t)){
    if(dono){ falarVozVitrine('Esse produto é seu, não dá pra avaliar.'); return true; }
    if(jaAvaliouProduto(p.id)){ falarVozVitrine('Você já avaliou ' + p.nome + ' nesse aparelho.'); return true; }
    iniciarAvaliacaoVozGenerica(_cfgAvaliacaoProdutoVozV(p));
    return true;
  }
  if(/^(editar|edita|mudar|alterar)$/.test(t) && dono){
    _estadoEdicaoProdutoVoz = { etapa: 'campo', produtoId: p.id };
    falarVozVitrine('Editando ' + p.nome + '. O que você quer mudar? Fala "preço", "nome", "categoria", "foto", ou "disponibilidade".');
    return true;
  }
  if(/^(excluir|exclui|apagar|apaga|deletar|remover)$/.test(t) && dono){ _pedirConfirmacaoExcluirV(p); return true; }
  if(/^(ver )?denuncias?( recebidas)?$/.test(t) && dono){ await tratarDenunciasPorVozV('ver denúncias'); return true; }
  if(/^denunciar$/.test(t) && !dono){
    iniciarDenunciaPorVozV(p);
    return true;
  }
  // "adicionar foto", "trocar a foto", "tirar foto"... — antes o
  // "adicionar" caía no carrinho e a foto nunca era pedida
  if(/\b(foto|fotos|imagem|imagens|figura)\b/.test(t)){
    if(!dono){ falarVozVitrine('Só quem anunciou o ' + p.nome + ' pode mudar a foto dele.'); return true; }
    iniciarFotoProdutoPorVozV(p);
    return true;
  }
  if(/^(comprar|compra|quero|quero esse|adicionar|adiciona|coloca no carrinho|por no carrinho|adicionar ao carrinho)$/.test(t)){
    if(p.disponivel_venda === false){ falarVozVitrine(p.nome + ' está só em exposição, não dá pra comprar pela Vitrine.'); return true; }
    if(p.link_externo){ falarVozVitrine('Esse produto é vendido no site do vendedor. Fala "comprar no site" que eu abro.'); return true; }
    _ultimoVencedorClaroVozVitrine = null;
    adicionarAoCarrinho(p.id);
    falarVozVitrine(p.nome + (p.preco ? ' por ' + String(p.preco).replace('.', ',') + ' reais' : '') + '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?');
    return true;
  }
  return false;
}

// ---- Filtros da Vitrine por voz -------------------------------------
// "filtrar", "categoria bebidas", "até 20 reais", "entre 20 e 50",
// "acima de 100", "limpar filtros". Devolve true se tratou.
let _esperandoFiltroVozV = false;

function _numeroFaladoV(w){
  const m = { um:1, uma:1, dois:2, duas:2, tres:3, quatro:4, cinco:5, seis:6, sete:7, oito:8, nove:9, dez:10, onze:11, doze:12, treze:13, catorze:14, quatorze:14, quinze:15, dezesseis:16, dezasseis:16, dezessete:17, dezoito:18, dezenove:19, vinte:20, trinta:30, quarenta:40, cinquenta:50, sessenta:60, setenta:70, oitenta:80, noventa:90, cem:100, cento:100, duzentos:200, trezentos:300, quinhentos:500, mil:1000 };
  return /^\d+$/.test(w) ? parseInt(w, 10) : (m[w] || null);
}

function _aplicarFiltroPrecoV(t){
  const sel = document.getElementById('v-filter-preco');
  if(!sel) return null;
  const nums = t.split(' ').map(_numeroFaladoV).filter(n => n !== null);
  let valor = null;
  if(/(qualquer preco|sem filtro de preco|tirar (o )?(filtro de )?preco)/.test(t)) valor = '';
  else if(/\b(ate|menos de|abaixo de|no maximo|barato)\b/.test(t) && nums.length) valor = nums[0] <= 20 ? '0-20' : nums[0] <= 50 ? '20-50' : nums[0] <= 100 ? '50-100' : '100-9999999';
  else if(/\b(acima de|mais de|maior que|caro)\b/.test(t) && nums.length) valor = nums[0] >= 100 ? '100-9999999' : nums[0] >= 50 ? '50-100' : '20-50';
  else if(/\b(entre|de)\b/.test(t) && nums.length >= 2) valor = nums[1] <= 20 ? '0-20' : nums[1] <= 50 ? '20-50' : nums[1] <= 100 ? '50-100' : '100-9999999';
  if(valor === null) return null;
  sel.value = valor;
  renderProdutos();
  return valor === '' ? 'qualquer preço' : sel.options[sel.selectedIndex].text.replace(/R\$\s*/g, '').toLowerCase() + ' reais';
}

function _aplicarFiltroCategoriaV(t){
  const sel = document.getElementById('v-filter-categoria');
  if(!sel) return null;
  if(/(qualquer categoria|todas as categorias|tirar (o )?(filtro de )?categoria)/.test(t)){ sel.value = ''; renderProdutos(); return 'todas as categorias'; }
  const fala = t.replace(/\b(filtrar|filtra|filtro|mostrar|mostra|so|somente|apenas|por|pela|pelo|na|no|da|do|de|categoria|categorias|a|o)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if(!fala) return null;
  const opt = Array.from(sel.options).find(o => o.value && (_limparFalaV(o.text) === fala || _limparFalaV(o.text).includes(fala) || fala.includes(_limparFalaV(o.text))));
  if(!opt) return null;
  sel.value = opt.value;
  renderProdutos();
  return opt.text;
}

function _qtdProdutosNaTelaV(){
  return document.querySelectorAll('.card-produto').length;
}

function tratarFiltrosPorVozV(transcricao){
  const t = _limparFalaV(transcricao);
  const pedeFiltro = /\b(filtrar|filtra|filtro|filtros)\b/.test(t) || _esperandoFiltroVozV;
  const falaCategoria = /\bcategoria/.test(t);
  const falaPreco = /\b(reais|real|preco)\b/.test(t) && /\b(ate|menos de|abaixo de|acima de|mais de|entre|no maximo|qualquer)\b/.test(t);
  if(!pedeFiltro && !falaCategoria && !falaPreco) return false;
  // "pastel até 10 reais" é busca de produto com preço, não só filtro
  if(!pedeFiltro && !falaCategoria){
    const sobra = t.replace(/\b(ate|menos|abaixo|acima|mais|maior|que|de|entre|e|no|maximo|reais|real|preco|qualquer|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|trezentos|quinhentos|mil|\d+)\b/g, ' ').trim();
    if(sobra) return false;
  }

  if(/\b(limpar|tirar|remover|zerar)\b.*\bfiltros?\b|^sem filtros?$/.test(t)){
    _esperandoFiltroVozV = false;
    const c = document.getElementById('v-filter-categoria'), p = document.getElementById('v-filter-preco');
    if(c) c.value = ''; if(p) p.value = '';
    renderProdutos();
    falarVozVitrine('Tirei os filtros. Mostrando ' + _qtdProdutosNaTelaV() + ' produtos.');
    return true;
  }

  const partes = [];
  const rPreco = _aplicarFiltroPrecoV(t);
  if(rPreco) partes.push('preço ' + rPreco);
  const rCat = (falaCategoria || pedeFiltro) ? _aplicarFiltroCategoriaV(t.replace(/\b(ate|menos de|abaixo de|acima de|mais de|entre|e|reais|real|preco|\d+)\b/g, ' ')) : null;
  if(rCat) partes.push('categoria ' + rCat);

  if(partes.length){
    _esperandoFiltroVozV = false;
    const n = _qtdProdutosNaTelaV();
    falarVozVitrine('Filtrei por ' + partes.join(' e ') + '. ' + (n ? 'Apareceram ' + n + ' produtos. Fala "ler resultados" pra ouvir.' : 'Nenhum produto com esse filtro.'));
    return true;
  }

  if(/\bfavorit/.test(t)){
    _esperandoFiltroVozV = false;
    toggleFiltroFavoritosProdutos();
    falarVozVitrine('Pronto, mudei o filtro de favoritos. Fala "só favoritos" de novo pra desfazer.');
    return true;
  }
  // Estava esperando um filtro mas falou outra coisa: deixa o resto entender
  if(_esperandoFiltroVozV && !/\b(filtrar|filtra|filtro|filtros)\b/.test(t)){
    _esperandoFiltroVozV = false;
    return false;
  }

  // Só "filtrar" (ou não entendeu o filtro): fala as opções
  const cats = Array.from((document.getElementById('v-filter-categoria') || { options: [] }).options).filter(o => o.value).map(o => o.text);
  _esperandoFiltroVozV = true;
  falarVozVitrine('Dá pra filtrar por preço: até 20 reais, de 20 a 50, de 50 a 100, ou acima de 100. ' + (cats.length ? 'Ou por categoria: ' + cats.slice(0, 10).join(', ') + (cats.length > 10 ? ', e outras' : '') + '. ' : '') + 'Ou "só favoritos", ou "limpar filtros". Como quer filtrar?');
  return true;
}

// Fala de reclamação/desistência ("tudo errado", "não é isso", "esquece")
function _pareceReclamacaoOuDesistenciaV(t){
  t = String(t || '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if(!t) return false;
  return /^(ta |esta |deu |ficou |saiu )?(tudo )?errad[oa]( de novo| demais)?$/.test(t)
    || /^(nao )?(era|e) (nada )?(isso|esse|essa)( nao)?$/.test(t)
    || /^nao (foi|e|era) isso\b/.test(t)
    || /^(esquece|esqueca|deixa pra la|deixa quieto|nada a ver|nao entendeu|voce nao entendeu|entendeu errado|nao foi isso que eu (pedi|falei))( isso)?$/.test(t);
}

// Junta o texto de um botão/link pra comparar com a fala (sem emoji,
// acento, pontuação e o "+" do começo)
function _textoBotaoParaVozV(el){
  return normalizarTextoV(el.innerText || el.textContent || el.getAttribute('aria-label') || '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function _clicarBotaoDaTelaPorVozV(textoNormalizado){
  let fala = String(textoNormalizado || '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  // tira o verbo do começo: "abrir", "clicar em", "aperta o", "ir em"...
  fala = fala.replace(/^(por favor )?(me leva|me levar|leva|levar|me mostra|mostra|mostrar|abrir|abre|abra|clicar|clica|clique|apertar|aperta|aperte|tocar|toca|toque|entrar|entra|ir|vai|quero|eu quero)( (em|no|na|o|a|pra|para|pro))?( (o|a|no|na))? /, '').trim();
  const candidatos = Array.from(document.querySelectorAll('button, a, [role="button"]')).filter(el => {
    if(el.closest('[data-voz-ignorar]')) return false;
    if(el.disabled) return false;
    const r = el.getBoundingClientRect();
    if(!r.width || !r.height) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  });
  // Tira palavrinhas de ligação ("de", "no", "pra"...) dos dois lados, pra
  // "sincronização automática de API" bater com "Sincronização automática (API)"
  const _semLigacao = x => x.split(' ').filter(w => !/^(de|do|da|dos|das|no|na|nos|nas|o|a|os|as|e|em|por|pra|pro|para|um|uma)$/.test(w)).join(' ');
  fala = _semLigacao(fala);
  if(fala.split(' ').length < 2) return false; // uma palavra só é vago demais
  let melhor = null, melhorNota = 0;
  candidatos.forEach(el => {
    const rot = _semLigacao(_textoBotaoParaVozV(el));
    if(!rot) return;
    let nota = 0;
    if(rot === fala) nota = 1;
    else if(rot.startsWith(fala) || fala.startsWith(rot)){
      // ex: "configurar atendimento" pra "configurar atendimento automatico"
      const pr = rot.split(' '), pf = fala.split(' ');
      nota = Math.min(pr.length, pf.length) / Math.max(pr.length, pf.length);
    }
    else {
      // mesmas palavras em outra ordem ou com uma a mais/menos
      const pr = rot.split(' '), pf = fala.split(' ');
      const comuns = pr.filter(w => pf.includes(w)).length;
      if(comuns >= 2 && comuns >= pr.length - 1 && pf.length <= pr.length + 1) nota = comuns / Math.max(pr.length, pf.length);
    }
    if(nota > melhorNota){ melhorNota = nota; melhor = el; }
  });
  if(!melhor || melhorNota < 0.6) return false;
  // "Ver meus produtos": além de mostrar, fala quantos são, lista os
  // nomes e pergunta qual a pessoa quer ver
  if(/verMeusProdutos\(/.test(melhor.getAttribute('onclick') || '')){
    melhor.click();
    setTimeout(_falarMeusProdutosV, 700);
    return true;
  }
  // "Anunciar produto" abre o formulário — por voz, em vez de só abrir,
  // já começa a perguntar nome, preço e categoria e vai preenchendo
  if(/abrirFormProduto\(/.test(melhor.getAttribute('onclick') || '') && typeof iniciarCadastroProdutoPorVoz === 'function'){
    iniciarCadastroProdutoPorVoz();
    return true;
  }
  const nome = (melhor.innerText || melhor.textContent || '').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
  const href = melhor.tagName === 'A' ? melhor.getAttribute('href') : null;
  if(href && !href.startsWith('#') && !href.startsWith('javascript')){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    falarVozVitrine('Abrindo ' + nome + '...');
    setTimeout(() => { melhor.click(); }, 1200);
  } else {
    falarVozVitrine('Abrindo ' + nome + '.');
    melhor.click();
  }
  return true;
}

async function processarComandoVozVitrine(transcricao){
  // O microfone às vezes pega a própria voz da Vitrine junto com o pedido
  // (ex: "...dizer meu carrinho pra ouvir o que já tem, meu código guiazap"
  // e aí respondia o carrinho). Tira esse eco antes de entender o comando.
  if(typeof tirarEcoDaFalaComum === 'function'){
    transcricao = tirarEcoDaFalaComum(transcricao, _ultimoTextoFaladoVitrine);
    if(!String(transcricao).trim()) return;
    // A saudação do começo ("Modo voz ativado. Pode falar o que você
    // procura...") às vezes volta grudada mesmo depois de outra fala
    transcricao = tirarEcoDaFalaComum(transcricao, 'Modo voz ativado. Pode falar o que você procura, ou dizer meu carrinho pra ouvir o que já tem.');
    if(!String(transcricao).trim()) return;
  }
  // O microfone às vezes pega o fim do aviso "Modo voz ativado" (e ouve
  // "mando voz ativado", "modo voz ligado"...) grudado no pedido — tira
  {
    const _semAcento = String(transcricao).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const m = _semAcento.match(/^\s*(o )?(modo|mando|mudo|moto|mundo) (de )?voz (ativad[oa]|ligad[oa])[\s,.!—-]*(pode falar[\s,.!]*)?/i);
    if(m){
      transcricao = String(transcricao).slice(m[0].length).trim();
      if(!transcricao) return;
    }
  }
  // Blindagem geral: se qualquer erro inesperado acontecer em qualquer
  // ponto do processamento do comando, avisa em voz em vez de ficar mudo
  // silenciosamente (um erro sem tratamento antes travava sem nenhum aviso)
  try{
    await _processarComandoVozVitrineInterno(transcricao);
  } catch(e){
    console.error('erro inesperado ao processar comando de voz da Vitrine', e);
    falarVozVitrine('Desculpa, deu um erro aqui. Pode repetir o que você falou?');
  }
}

async function _processarComandoVozVitrineInterno(transcricao){
  if(_vozVitrineSynth) try{ _vozVitrineSynth.cancel(); } catch(e){}
  _vozVitrineFalando = false;

  // A biometria de voz nunca bloqueia o comando de desligar — travar
  // justamente a saída de emergência seria pior do que não ter proteção
  // nenhuma
  const _textoBiometriaV = normalizarTextoV(transcricao);
  const _ehPararV = /\b(fechar|fecha|desligar|desliga|desativar|desativa|sair d[oa]|encerrar|encerra|parar|para|terminar)( o| a)? (comando|modo|funcao|microfone) (de |por |do )?voz\b/.test(_textoBiometriaV) || _textoBiometriaV.includes('parar') || _textoBiometriaV.includes('desativar modo voz') || _textoBiometriaV.includes('desligar') || _textoBiometriaV === 'sair' || _textoBiometriaV.includes('cala boca') || _textoBiometriaV.includes('fica quieto') || _textoBiometriaV.includes('fique quieto');
  if(!_ehPararV && typeof comandoDeVozAutorizado === 'function' && !comandoDeVozAutorizado()){
    return; // a função de biometria já avisa em voz alta que não reconheceu
  }

  // Prioridade máxima: se está no meio do cadastro de cartão por voz, essa
  // fala é sobre isso — a não ser que não pareça nada relacionado
  if(_estadoCadastroCartaoVoz){
    const tratou = await processarEtapaCadastroCartaoVoz(transcricao);
    if(tratou) return;
  }

  // Tirar do carrinho vale até no meio do fechamento ("me arrependi, tira a coca")
  // Janela "Editar cardápio por voz ou texto" aberta: a fala é o comando
  // dela (ex: "preço do mel para 35") — antes ia pra busca da Vitrine e
  // virava "não achei a empresa mel para 35"
  if(await tratarComandoCardapioPorVozV(transcricao)) return;
  // Loja aberta pela voz: ouvir cardápio, categorias, número, nome do produto
  if(await tratarEscolhaLojaVozV(transcricao)) return;

  if(!_estadoCadastroProdutoVoz && !_estadoEdicaoProdutoVoz && !_estadoConfigurarPinVoz && tratarExcluirCarrinhoPorVozV(transcricao)) return;

  const _semEtapaAbertaV = !_estadoFinalizacaoVoz && !_estadoCadastroProdutoVoz && !_estadoEdicaoProdutoVoz && !_estadoConfigurarPinVoz && !_aguardandoPinParaDestravarVitrine;
  if(_semEtapaAbertaV){
    const _tV = normalizarTextoV(transcricao);
    // Cidade (qual cidade, trocar de cidade, viajou...)
    if(await tratarCidadePorVozV(transcricao)) return;
    // Número do WhatsApp pra mandar o produto
    if(tratarNumeroZapV(transcricao)) return;
    // Escolhendo qual loja do carrinho fechar primeiro
    if(tratarEscolhaEmpresaFinalizarV(transcricao)) return;
    // Denúncia de produto por voz (motivo → explicação → confirmar)
    if(await tratarEtapaDenunciaVozV(transcricao)) return;
    // Avaliação por voz (nota → comentário → confirmar)
    if(typeof tratarAvaliacaoVozGenerica === 'function' && await tratarAvaliacaoVozGenerica(transcricao)) return;
    // "Falar com o Zeca": pausa a voz da Vitrine e o Zeca assume a conversa
    const _pedidoZecaV = typeof pedeFalarComZeca === 'function' ? pedeFalarComZeca(_tV) : null;
    if(_pedidoZecaV && typeof entregarVozAoZeca === 'function'){
      falarVozVitrine('Chamando o Zeca...');
      entregarVozAoZeca(_pedidoZecaV, () => pararModoVozVitrine(), () => iniciarModoVozVitrine(false));
      return;
    }
    // "editar pêssego em calda", "alterar o bolo", "mudar o preço do mel":
    // edita o PRÓPRIO produto (antes virava uma busca na Vitrine inteira)
    if(await tratarEditarMeuProdutoPorFalaV(transcricao)) return;
    // "baixar a planilha dos meus produtos" / "baixar planilha modelo"
    if(/\b(baixar|baixa|exportar|exporta|gerar|gera|quero)\b.*\b(planilha|excel)\b/.test(_tV)){
      if(/\bmodelo\b/.test(_tV)){ baixarModeloPlanilhaProdutos(); falarVozVitrine('Baixei a planilha modelo. Ela fica nos downloads do celular.'); return; }
      if(!currentUserV || !meusProdutosParaVoz().length){ baixarModeloPlanilhaProdutos(); falarVozVitrine('Você ainda não tem produtos, então baixei a planilha modelo pra preencher.'); return; }
      baixarMeusProdutosPlanilha();
      falarVozVitrine('Baixei a planilha com os seus produtos. Ela fica nos downloads do celular.');
      return;
    }
    // Respondendo à lista de opções parecidas ("todos", "o segundo"...)
    if(tratarRespostaOpcoesBuscaV(transcricao)) return;
    if(/(buscar|busca|procurar|pesquisar|pesquisa|achar)\s+(por|pela|com|com uma|pela)?\s*(foto|imagem|camera|câmera)|tirar (uma )?foto pra (buscar|procurar|pesquisar)|(foto|imagem) (pra|para) (buscar|procurar|pesquisar)/.test(_tV) && typeof destacarBotaoBuscaPorImagem === 'function'){
      destacarBotaoBuscaPorImagem();
      falarVozVitrine('Abri a busca por foto. Toca em "Tirar foto agora" ou em "Escolher da galeria" — o celular só deixa abrir a câmera com um toque. Depois eu digo o que achei.');
      return;
    }
    // "Esqueci o PIN" / "não lembro meu PIN" — o PIN antigo não tem como
    // ser lido (só fica guardado embaralhado), então já cria um novo
    if(/(esqueci|esqueceu|esquecido|nao lembro|nao me lembro|perdi)/.test(_tV) && /(\bpin\b|senha de voz|senha da voz|codigo de voz)/.test(_tV)){
      await esqueciPinVozPorVoz();
      return;
    }
    // "Tudo errado", "não é isso", "esquece" — a pessoa está reclamando ou
    // desistindo, não buscando produto (antes "tudo errado" virava busca e
    // achava o X-Tudo). Esquece o que estava pendente e pede de novo.
    if(_pareceReclamacaoOuDesistenciaV(_tV)){
      _ultimaBuscaVozVitrineComOpcoes = null;
      _ultimoVencedorClaroVozVitrine = null;
      _opcoesEmpresasPedidoMultiplo = null;
      _estadoCompartilharVoz = null;
      _estadoExcluirProdutoVoz = null;
      falarVozVitrine('Desculpa, entendi errado. Fala de novo o que você quer, com outras palavras se puder.');
      return;
    }
    // Filtros da busca (categoria, preço, limpar)
    if(tratarFiltrosPorVozV(transcricao)) return;

    // Escolha de um dos próprios produtos depois de "ver meus produtos"
    if(tratarEscolhaMeuProdutoV(transcricao)) return;

    // Ação pro produto que acabou de ser achado ("whatsapp", "favoritar"...)
    if(await tratarAcaoProdutoEmFocoV(transcricao)) return;

    // Compartilhar produto ("compartilhar o bolo no WhatsApp")
    if(await tratarCompartilharPorVozV(transcricao)) return;
    // Denúncias (ver as recebidas, ou denunciar um produto)
    if(await tratarDenunciasPorVozV(transcricao)) return;

    // Excluir produto da própria pessoa (sempre confirma antes)
    if(await tratarExcluirProdutoPorVozV(transcricao)) return;

    // Se a pessoa falou o nome de um botão que está na tela (ex: "configurar
    // atendimento automático", "cadastrar por foto do cardápio"), aperta ele
    // antes de tudo — senão "do cardápio" virava nome de empresa e
    // "configurar atendimento" ia pra IA, que não sabe o que tem na tela
    if(_clicarBotaoDaTelaPorVozV(_tV)) return;

    // Pedido claro de ir pra outra página ("mudar meu pacote de
    // assinatura") vem antes de procurar empresa — senão "de assinatura"
    // virava nome de empresa
    if(typeof verificarNavegacaoUniversalPorVoz === 'function'){
      const _dest = verificarNavegacaoUniversalPorVoz(_tV, 'vitrine.html');
      if(_dest){
        localStorage.setItem('retomarModoVozAoCarregar', '1');
        falarVozVitrine(_dest.fala);
        setTimeout(() => { window.location.href = _dest.url; }, 1200);
        return;
      }
    }
  }

  // "Adicionar foto" / "trocar a foto do bolo" — antes o "adiciona" era
  // lido como "coloca no carrinho" e o produto ia pro carrinho
  {
    const _tF = _limparFalaV(transcricao);
    if(currentUserV && /\b(foto|fotos|imagem|figura)\b/.test(_tF) && /\b(adicionar|adiciona|colocar|coloca|por|poe|botar|bota|trocar|troca|mudar|muda|editar|edita|nova|tirar|tira|mandar|manda|subir|sobe)\b/.test(_tF) && !/\b(buscar|busca|procurar|pesquisar|achar)\b/.test(_tF)){
      const meus = meusProdutosParaVoz();
      if(meus.length){
        const candidato = [_produtoEmFocoVozV, _ultimoVencedorClaroVozVitrine].find(x => x && _ehDonoDoProdutoV(x));
        const nomeNaFala = _tF.replace(/\b(adicionar|adiciona|colocar|coloca|por|poe|botar|bota|trocar|troca|mudar|muda|editar|edita|nova|tirar|tira|mandar|manda|subir|sobe|uma|a|o|foto|fotos|imagem|figura|do|da|de|no|na|pro|pra|para|produto|quero|eu)\b/g, ' ').replace(/\s+/g, ' ').trim();
        const porNome = nomeNaFala ? meus.filter(x => _limparFalaV(x.nome).includes(nomeNaFala) || nomeNaFala.split(' ').every(w => _limparFalaV(x.nome).includes(w))) : [];
        _ultimoVencedorClaroVozVitrine = null;
        if(porNome.length === 1){ _focarProdutoVozV(porNome[0]); iniciarFotoProdutoPorVozV(porNome[0]); return; }
        if(!nomeNaFala && candidato){ iniciarFotoProdutoPorVozV(candidato); return; }
        if(!nomeNaFala && meus.length === 1){ _focarProdutoVozV(meus[0]); iniciarFotoProdutoPorVozV(meus[0]); return; }
        _estadoEdicaoProdutoVoz = { etapa: 'buscar', depois: 'foto' };
        falarVozVitrine('De qual produto é a foto? Fala o nome dele, ou "cancelar".');
        return;
      }
    }
  }

  if(await tratarFalaPessoaOuEmpresaVitrine(transcricao)) return;

  // Prioridade máxima: se acabamos de mostrar várias opções parecidas
  // (mais barato/mais caro) e a pessoa está respondendo qual quer
  // Prioridade máxima: se acabamos de achar um "vencedor claro" numa busca
  // simples (sem pedir compra ainda) e a pessoa fala "comprar" separado
  // depois, completa a compra desse item lembrado
  if(_ultimoVencedorClaroVozVitrine){
    const t = normalizarTextoV(transcricao);
    const pareceConfirmarCompra = !/\b(foto|fotos|imagem|video)\b/.test(t) && (t === 'comprar' || t === 'compra' || t === 'quero' || t === 'sim' || t.includes('quero esse') || t.includes('coloca no carrinho') || t.includes('adiciona'));
    if(pareceConfirmarCompra){
      const produto = _ultimoVencedorClaroVozVitrine;
      _ultimoVencedorClaroVozVitrine = null;
      adicionarAoCarrinho(produto.id);
      falarVozVitrine(descreverProdutoVoz(produto) + '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?');
      return;
    }
    if(t.includes('ver outras') || t.includes('outras opcoes') || t.includes('outras opções')){
      // Deixa cair pro processamento normal, que vai buscar de novo — o
      // termo ainda está no campo de busca da tela
      _ultimoVencedorClaroVozVitrine = null;
    } else if(t !== 'nao' && t !== 'não' && !t.includes('cancelar')){
      // Fala diferente — pode ser um assunto novo, então esquece o
      // vencedor guardado pra não confundir uma busca futura
      _ultimoVencedorClaroVozVitrine = null;
    } else {
      _ultimoVencedorClaroVozVitrine = null;
      falarVozVitrine('Tudo bem, não comprei nada.');
      return;
    }
  }

  if(/\b(mais barat|mais car|o mais em conta)/.test(normalizarTextoV(transcricao))) _recuperarOpcoesV();
  // Respondeu só o número depois de "Achei mais de um: 1..., 2..." e nenhum
  // fluxo pegou: antes caía na IA e ela respondia "não entendi"
  if(_ultimosVariosProdutosV && _ultimosVariosProdutosV.length && !_ultimaBuscaVozVitrineComOpcoes){
    const tOrd = _limparFalaV(transcricao);
    if(/^(o |a |numero |opcao |o numero |a opcao )?(\d|um|uma|dois|duas|tres|quatro|cinco|primeiro|primeira|segundo|segunda|terceiro|terceira|quarto|quarta|quinto|quinta|ultimo|ultima)$/.test(tOrd)){
      const p = _escolherPorOrdinalV(transcricao);
      if(p){
        _ultimosVariosProdutosV = null;
        _focarProdutoVozV(p);
        falarVozVitrine(descreverProdutoVozExterno(p) + '. ' + _opcoesProdutoFalaV(p));
        return;
      }
    }
  }

  if(_ultimaBuscaVozVitrineComOpcoes){
    const t = normalizarTextoV(transcricao);
    const opcoes = _ultimaBuscaVozVitrineComOpcoes;
    let escolhido = null;

    if(t.includes('mais barato') || t.includes('mais barata')){
      escolhido = opcoes.maisBarato;
    } else if(t.includes('mais caro') || t.includes('mais cara')){
      escolhido = opcoes.maisCaro;
    } else {
      // Tenta achar por VALOR falado (ex: "quero o de dez reais")
      const matchNumero = t.match(/(\d+)([.,](\d{1,2}))?/);
      if(matchNumero){
        const valorNum = parseFloat(matchNumero[1] + '.' + (matchNumero[3] || '00'));
        escolhido = (opcoes.ranqueados.find(x => Math.abs((parseFloat(x.p.preco) || 0) - valorNum) < 0.01) || {}).p || null;
      }
      // Tenta achar por NOME DA EMPRESA
      if(!escolhido){
        const achadaPorEmpresa = opcoes.ranqueados.find(x => {
          const nomeEmp = x.p.profissionais ? normalizarTextoV(x.p.profissionais.name) : '';
          return nomeEmp && (t.includes(nomeEmp) || nomeEmp.includes(t) || t.split(' ').some(w => w.length > 2 && nomeEmp.includes(w)));
        });
        if(achadaPorEmpresa) escolhido = achadaPorEmpresa.p;
      }
    }

    if(escolhido){
      _ultimaBuscaVozVitrineComOpcoes = null;
      _opcoesGuardadasV = null;
      _produtoEmFocoVozV = escolhido;
      adicionarAoCarrinho(escolhido.id);
      empresaFiltroId = escolhido.profissionais ? escolhido.profissionais.id : null;
      produtoFiltroId = escolhido.id;
      renderProdutos();
      const card = document.querySelector('.card-produto');
      if(card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      falarVozVitrine(descreverProdutoVoz(escolhido) + '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?');
      return;
    }
    // Não conseguiu identificar a escolha — deixa cair pro processamento
    // normal, sem travar (pode ser que a pessoa tenha mudado de assunto)
    // (mantém as opções: pode ter sido eco ou uma fala solta — "mais barato" ainda vale depois)
  }

  // Prioridade máxima: se acabamos de sugerir empresas pra um pedido com
  // vários itens e estamos esperando a pessoa escolher qual, essa fala é
  // sobre isso
  if(_opcoesEmpresasPedidoMultiplo && _opcoesEmpresasPedidoMultiplo.length > 0){
    const escolhida = _acharEmpresaEmOpcoesMultiplo(transcricao);
    if(escolhida){
      escolhida.itens.forEach(p => adicionarAoCarrinho(p.id));
      empresaFiltroId = escolhida.id;
      _opcoesEmpresasPedidoMultiplo = null;
      const nomesItens = escolhida.itens.map(p => p.nome).join(', ');
      falarVozVitrine('Beleza, ' + nomesItens + ' na ' + escolhida.nome + ', total de ' + escolhida.total.toFixed(2).replace('.', ',') + ' reais. Quer finalizar o pedido, ou mais alguma coisa?');
      return;
    }
    const t = normalizarTextoV(transcricao);
    if(t.includes('cancelar') || t.includes('nenhuma')){
      _opcoesEmpresasPedidoMultiplo = null;
      falarVozVitrine('Ok, cancelado.');
      return;
    }
    falarVozVitrine('Não entendi qual empresa. Fala o nome dela de novo, ou "cancelar".');
    return;
  }

  // Prioridade máxima: se está no meio do cadastro do PIN de voz, essa
  // fala é sobre isso — a não ser que a função devolva false, dizendo que
  // a fala não parecia nada relacionado a PIN (aí cai pro resto normal)
  if(_estadoConfigurarPinVoz){
    const tratouComoPin = await processarEtapaConfigurarPinVoz(transcricao);
    if(tratouComoPin) return;
  }

  // Prioridade máxima: se estamos esperando o PIN pra destravar o modo
  // somente voz, essa fala é sobre isso — nada mais é processado.
  // Proteção extra: se por algum motivo esse "esperando PIN" ficou ligado
  // sem o bloqueio de tela estar realmente ativo, desliga sozinho aqui —
  // sem isso, a pessoa ficava presa recebendo "PIN incorreto" pra sempre
  // por um estado que nem deveria estar ativo.
  if(_aguardandoPinParaDestravarVitrine && !_modoSomenteVozAtivoVitrine){
    _aguardandoPinParaDestravarVitrine = false;
  }
  if(_aguardandoPinParaDestravarVitrine){
    await processarComandoDesativarSomenteVoz(transcricao);
    return;
  }

  const textoNormalizadoDestravar = normalizarTextoV(transcricao);
  const pareceDesativarSomenteVoz = textoNormalizadoDestravar.includes('desativar') && textoNormalizadoDestravar.includes('voz');
  if(_modoSomenteVozAtivoVitrine && (pareceDesativarSomenteVoz || textoNormalizadoDestravar.includes('destravar'))){
    await processarComandoDesativarSomenteVoz(transcricao);
    return;
  }

  // Se estamos no meio do fluxo de finalizar pedido (retirada/entrega,
  // endereço, PIN ou CVV), essa fala pertence a essa etapa — não passa
  // pelos comandos normais nem pela IA
  if(_estadoFinalizacaoVoz){
    await processarEtapaFinalizacaoVoz(transcricao);
    return;
  }

  // Saída do cadastro/edição de produto por voz — antes não tinha jeito de
  // sair: qualquer fala virava resposta da etapa e parecia travado
  if(_estadoCadastroProdutoVoz || _estadoEdicaoProdutoVoz){
    const _tSair = normalizarTextoV(transcricao).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if(/^(cancelar|cancela|cancelado|sair|sai|parar|para|pare|esquece|esqueca|deixa pra la|deixa quieto|voltar|volta|desistir|desisto|nao quero mais|chega)\b/.test(_tSair) || _pareceReclamacaoOuDesistenciaV(_tSair)){
      _estadoCadastroProdutoVoz = null;
      _estadoEdicaoProdutoVoz = null;
      _fecharTelaFotoVozV();
      falarVozVitrine('Ok, parei. O que você quer fazer agora?');
      return;
    }
  }

  if(_estadoCadastroProdutoVoz){
    await processarEtapaCadastroProdutoVoz(transcricao);
    return;
  }

  if(_estadoEdicaoProdutoVoz){
    // false = a fala era outro comando: roda de novo, já sem a edição aberta
    if(await processarEtapaEdicaoProdutoVoz(transcricao) === false) return processarComandoVozVitrine(transcricao);
    return;
  }

  const textoNormalizado = normalizarTextoV(transcricao);

  if(textoNormalizado.includes('editar produto')){
    iniciarEdicaoProdutoPorVoz();
    return;
  }

  if(textoNormalizado.includes('ir para pedidos') || textoNormalizado.includes('ver meus pedidos') || textoNormalizado.includes('meus pedidos')){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    falarVozVitrine('Indo pra tela de pedidos...');
    setTimeout(() => { window.location.href = 'pedidos.html'; }, 1200);
    return;
  }

  if(textoNormalizado.includes('ir para pagina inicial') || textoNormalizado.includes('voltar pro guiazap') || textoNormalizado.includes('ir pro guiazap')){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    falarVozVitrine('Voltando pra página inicial...');
    setTimeout(() => { window.location.href = 'index.html'; }, 1200);
    return;
  }

  // Comando de navegação universal — funciona igual em todas as páginas
  // com modo voz (a lista fica em js/comandos-navegacao-voz.js)
  if(typeof verificarNavegacaoUniversalPorVoz === 'function'){
    const destinoUniversal = verificarNavegacaoUniversalPorVoz(textoNormalizado, 'vitrine.html');
    if(destinoUniversal){
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      falarVozVitrine(destinoUniversal.fala);
      setTimeout(() => { window.location.href = destinoUniversal.url; }, 1200);
      return;
    }
  }

  if(textoNormalizado.includes('cadastrar produto') || textoNormalizado.includes('novo produto') || textoNormalizado.includes('adicionar produto') || textoNormalizado.includes('anunciar produto') || textoNormalizado.includes('anunciar um produto')){
    iniciarCadastroProdutoPorVoz();
    return;
  }

  if((textoNormalizado.includes('cadastrar') || textoNormalizado.includes('salvar')) && textoNormalizado.includes('cartao')){
    iniciarCadastroCartaoPorVoz();
    return;
  }

  if((textoNormalizado.includes('somente') && textoNormalizado.includes('voz')) || textoNormalizado.includes('bloquear toque') || textoNormalizado.includes('travar tela')){
    ativarModoSomenteVozVitrine();
    return;
  }

  // Comandos locais instantâneos — resolvidos na hora, sem esperar a IA
  if(textoNormalizado.includes('ler resultados') || textoNormalizado.includes('quais sao') || textoNormalizado.includes('quais são') || textoNormalizado === 'resultados'){
    falarVozVitrine(lerResultadosBuscaVitrine());
    return;
  }

  if(textoNormalizado.includes('meu carrinho') || textoNormalizado.includes('ver carrinho') || (textoNormalizado.includes('carrinho') && textoNormalizado.length < 20)){
    lerCarrinhoEmVozAlta();
    return;
  }

  // Ajustar quantidade ("só um", "só um bolo", "tira um bolo"). Se a mesma
  // fala também pede pra finalizar ("só um, pode finalizar"), ajusta e já
  // segue pra finalização.
  const _ajusteQtd = ajustarQuantidadePorVozV(textoNormalizado);
  if(_ajusteQtd){
    if(_ajusteQtd.ok && (textoNormalizado.includes('finalizar') || textoNormalizado.includes('fechar pedido'))){
      falarVozVitrine(_ajusteQtd.fala);
      setTimeout(dispararFinalizarPorVoz, 2500);
    } else {
      falarVozVitrine(_ajusteQtd.fala + (_ajusteQtd.ok && carrinhoV.length ? ' Quer finalizar?' : ''));
    }
    return;
  }

  // Descartar tudo do carrinho, ou só os itens de uma empresa específica —
  // útil quando o carrinho tem produto de mais de uma empresa e a pessoa
  // quer manter só uma delas antes de finalizar.
  const _matchDescartarEmpresa = textoNormalizado.match(/(?:descartar|excluir|remover|tirar)\s+(?:o\s+)?(?:pedido\s+)?(?:da|do|de)\s+(.+)/);
  if(_matchDescartarEmpresa){
    const nomeAlvo = normalizarTextoV(_matchDescartarEmpresa[1].replace(/\bcarrinho\b/g, '').trim());
    const empresasNoCarrinho = [...new Set(carrinhoV.map(i => i.empresaNome))];
    const empresaEncontrada = empresasNoCarrinho.find(nome => normalizarTextoV(nome).includes(nomeAlvo) || nomeAlvo.includes(normalizarTextoV(nome)));

    if(!empresaEncontrada){
      falarVozVitrine('Não achei "' + _matchDescartarEmpresa[1].trim() + '" no seu carrinho. As empresas que estão lá são: ' + (empresasNoCarrinho.join(', ') || 'nenhuma') + '.');
      return;
    }

    carrinhoV = carrinhoV.filter(i => i.empresaNome !== empresaEncontrada);
    salvarCarrinhoV();
    renderProdutos();
    falarVozVitrine('Removi os itens de ' + empresaEncontrada + ' do carrinho. ' + (carrinhoV.length > 0 ? 'Ainda tem itens de outra empresa lá.' : 'Seu carrinho ficou vazio.'));
    return;
  }

  if(textoNormalizado.includes('esvaziar carrinho') || textoNormalizado.includes('limpar carrinho') || textoNormalizado.includes('descartar tudo') || textoNormalizado.includes('descartar o pedido') || textoNormalizado.includes('descartar pedido') || textoNormalizado === 'descartar'){
    if(carrinhoV.length === 0){
      falarVozVitrine('Seu carrinho já está vazio.');
      return;
    }
    carrinhoV = [];
    salvarCarrinhoV();
    renderProdutos();
    falarVozVitrine('Prontinho, carrinho esvaziado.');
    return;
  }

  if(textoNormalizado.includes('configurar pin') || textoNormalizado.includes('criar pin') || textoNormalizado.includes('cadastrar pin')){
    configurarPinVozPorVoz();
    return;
  }
  if(textoNormalizado.includes('finalizar') || textoNormalizado.includes('fechar pedido') || textoNormalizado.includes('fechar a conta') || ((textoNormalizado === 'continuar' || textoNormalizado.includes('continuar pedido') || textoNormalizado.includes('continuar o pedido')) && _finalizacaoGuardadaValidaV())){
    dispararFinalizarPorVoz();
    return;
  }
  if(/\b(fechar|fecha|desligar|desliga|desativar|desativa|sair d[oa]|encerrar|encerra|parar|para|terminar)( o| a)? (comando|modo|funcao|microfone) (de |por |do )?voz\b/.test(textoNormalizado) || textoNormalizado.includes('desativar modo voz') || textoNormalizado.includes('desligar') || textoNormalizado === 'sair' || textoNormalizado.includes('cala boca') || textoNormalizado.includes('fica quieto') || textoNormalizado.includes('fique quieto')){
    falarVozVitrine('Modo voz desativado.');
    setTimeout(pararModoVozVitrine, 1500);
    return;
  }
  if(textoNormalizado === 'parar'){
    falarVozVitrine('Ok. Modo voz continua ativo, pode pedir outra coisa.');
    return;
  }

  // Navegação curta
  if(textoNormalizado === 'pedidos' || textoNormalizado.includes('ir pra pedidos') || textoNormalizado.includes('ir para pedidos')){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    falarVozVitrine('Indo pra tela de pedidos...');
    setTimeout(() => { window.location.href = 'pedidos.html'; }, 1200);
    return;
  }
  if(textoNormalizado.includes('pagina inicial') || textoNormalizado.includes('página inicial') || textoNormalizado === 'inicio' || textoNormalizado === 'início' || textoNormalizado.includes('voltar pro guiazap')){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    falarVozVitrine('Voltando pra página inicial...');
    setTimeout(() => { window.location.href = 'index.html'; }, 1200);
    return;
  }

  const STOP_VOZ_VITRINE = ['comprar','compra','quero','queria','me','ve','ver','mostra','mostrar','busca','buscar','procurar','procura','pede','pedir','um','uma','uns','umas','o','a','os','as','de','do','da','dos','das','pra','para','pro','no','na','com','por','favor','ai','esse','essa','aquele','aquela','cardapio','cardápio','menu'];

  const querAdicionar = (
    textoNormalizado.includes('adicionar') ||
    textoNormalizado.includes('coloca') ||
    textoNormalizado.includes('colocar') ||
    textoNormalizado.includes('pro carrinho') ||
    textoNormalizado.includes('no carrinho') ||
    textoNormalizado.startsWith('comprar ') ||
    textoNormalizado.startsWith('compra ') ||
    textoNormalizado.startsWith('quero ') ||
    textoNormalizado.includes('quero comprar')
  );

  // "pastel do alex" / "comprar x da maria"
  let nomeEmpresaFalada = '';
  const matchEmpresa = textoNormalizado.match(/\b(?:do|da|de|no|na)\s+([a-z0-9][a-z0-9\s]{1,40})$/);
  if(matchEmpresa) nomeEmpresaFalada = matchEmpresa[1].trim();

  const textoSemEmpresa = nomeEmpresaFalada
    ? textoNormalizado.replace(new RegExp('\\b(?:do|da|de|no|na)\\s+' + nomeEmpresaFalada.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), '').trim()
    : textoNormalizado;

  const palavrasBusca = textoSemEmpresa
    .split(/\s+/)
    .map(w => w.replace(/[^\wáéíóúâêôãõç]/gi, ''))
    .filter(w => w.length > 1 && !STOP_VOZ_VITRINE.includes(w));

  const termoLimpo = palavrasBusca.join(' ');

  // "sim", "ok", "pode" sozinhos NÃO são busca (antes "sim" achava o
  // "Dog Simples"). Sem nada pendente: se tem carrinho, é pra fechar o
  // pedido; se não, pergunta o que a pessoa quer.
  if(/^(sim|ok|okay|pode|isso|claro|beleza|certo|uhum|aham|pode ser|quero sim|sim quero|nao|não)$/.test(textoNormalizado.replace(/[.,!?]/g, '').trim())){
    const ehNao = /^(nao|não)$/.test(textoNormalizado.replace(/[.,!?]/g, '').trim());
    if(!ehNao && carrinhoV.length){
      falarVozVitrine('Ainda tem produto no carrinho. Vou fechar o pedido.');
      setTimeout(dispararFinalizarPorVoz, 1800);
      return;
    }
    falarVozVitrine(ehNao ? 'Tudo bem. O que você quer fazer agora? Pode falar o nome de um produto, ou "carrinho".' : 'Sim pra quê? Fala o nome do produto que você procura, "carrinho" pra ouvir o que tem nele, ou "finalizar".');
    return;
  }

  function acharEmpresaPorNomeVoz(nome){
    const n = normalizarTextoV(nome);
    if(!n) return null;
    const nomes = {};
    (produtos || []).forEach(p => {
      if(p.profissionais && p.profissionais.name){
        nomes[p.profissionais.id] = p.profissionais.name;
      }
    });
    const lista = Object.entries(nomes).map(([id, name]) => ({ id, name, nn: normalizarTextoV(name) }));
    return lista.find(e => e.nn.includes(n) || n.includes(e.nn) || n.split(' ').some(w => w.length > 2 && e.nn.includes(w))) || null;
  }

  function abrirMenuEmpresaVoz(empresa, produtoAlvo){
    empresaFiltroId = empresa.id;
    produtoFiltroId = produtoAlvo ? produtoAlvo.id : null;
    const campo = document.getElementById('v-search');
    if(campo) campo.value = produtoAlvo ? (produtoAlvo.nome || termoLimpo) : '';
    renderProdutos();
    const url = produtoAlvo
      ? ('vitrine.html?empresa=' + encodeURIComponent(empresa.id) + '&produto=' + encodeURIComponent(produtoAlvo.id))
      : ('vitrine.html?empresa=' + encodeURIComponent(empresa.id));
    try{ history.replaceState({}, '', url); } catch(e){}
    const card = document.querySelector('.card-produto');
    if(card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function descreverProdutoVoz(p){
    const preco = p.preco ? (' por ' + String(precoAtualV(p)).replace('.', ',') + ' reais') : ' sem preço';
    const empresa = (p.profissionais && p.profissionais.name) ? (', na ' + p.profissionais.name) : '';
    return (p.nome || 'produto') + preco + empresa + (produtoEmOfertaV(p) ? ', em oferta' : '');
  }

  // Empresa citada: "comprar pastel do alex" → menu do Alex
  if(nomeEmpresaFalada){
    const empresa = acharEmpresaPorNomeVoz(nomeEmpresaFalada);
    if(!empresa){
      falarVozVitrine('Não achei a empresa ' + nomeEmpresaFalada + '. Tenta falar o nome de novo.');
      return;
    }
    const daEmpresa = (produtos || []).filter(p => p.profissionais && p.profissionais.id === empresa.id);
    let produtoAlvo = null;
    if(termoLimpo){
      produtoAlvo = daEmpresa.find(p => {
        const nome = normalizarTextoV(p.nome);
        return palavrasBusca.every(w => nome.includes(w)) || nome.includes(termoLimpo);
      }) || daEmpresa.find(p => palavrasBusca.some(w => normalizarTextoV(p.nome).includes(w))) || null;
    }
    abrirMenuEmpresaVoz(empresa, produtoAlvo);
    if(produtoAlvo){
      if(querAdicionar) adicionarAoCarrinho(produtoAlvo.id);
      falarVozVitrine('Menu de ' + empresa.name + '. ' + descreverProdutoVoz(produtoAlvo) + (querAdicionar ? '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?' : '. Você está no cardápio dele.'));
    } else {
      falarVozVitrine('Abrindo o menu de ' + empresa.name + '. ' + lerResultadosBuscaVitrine());
    }
    return;
  }

  const PROFISSOES_VOZ = ['dentista','dentistas','medico','medico','medica','barbeiro','cabeleireiro','cabelereiro','eletricista','encanador','pedreiro','advogado','advogada','psicologo','fisioterapeuta','veterinario','mecanico','funeraria','arquiteto','contador','fotografo','professor','motorista','diarista','faxineira','cuidador','enfermeiro','nutricionista','manicure','pedicure','esteticista','massagista','pintor','chaveiro','vidraceiro','pediatra','cardiologista','ortopedista'];
  const ehProfissao = (palavrasBusca.some(w => PROFISSOES_VOZ.includes(w)) || PROFISSOES_VOZ.includes(termoLimpo));
  if(ehProfissao){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    localStorage.setItem('guiazap_quer_voz', '1');
    falarVozVitrine('Isso fica nos contatos do GuiaZap. Levando você até ' + (termoLimpo || 'os profissionais') + '.');
    setTimeout(() => { window.location.href = 'index.html?q=' + encodeURIComponent(termoLimpo || textoNormalizado); }, 1100);
    return;
  }

  // ---------- PEDIDO COM VÁRIOS ITENS DE UMA VEZ ----------
  // Funciona pra qualquer tipo de produto (comida, casa, o que for) — se a
  // pessoa falar "quero X e Y", a gente busca cada pedaço separado em
  // TODAS as empresas, e vê se alguma empresa tem tudo junto (mais barato
  // primeiro). Se mais de uma empresa tiver tudo, pergunta qual escolher.
  function _palavrasDoSegmentoVoz(segmento){
    return segmento
      .split(/\s+/)
      .map(w => w.replace(/[^\wáéíóúâêôãõç]/gi, ''))
      .filter(w => w.length > 1 && !STOP_VOZ_VITRINE.includes(w));
  }

  const segmentosPedido = textoNormalizado.split(/\s+e\s+/).map(s => s.trim()).filter(Boolean);

  if(querAdicionar && segmentosPedido.length >= 2 && !nomeEmpresaFalada){
    const itensComCandidatos = segmentosPedido.map(segmento => {
      const palavras = _palavrasDoSegmentoVoz(segmento);
      const porEmpresa = {};
      if(palavras.length){
        produtosDaCidadeV().forEach(p => {
          if(!p.profissionais || !p.profissionais.id) return;
          const nome = normalizarTextoV(p.nome);
          if(!palavras.every(w => nome.includes(w))) return;
          const empId = p.profissionais.id;
          if(!porEmpresa[empId] || (parseFloat(p.preco) || 0) < (parseFloat(porEmpresa[empId].preco) || 0)){
            porEmpresa[empId] = p;
          }
        });
      }
      return { segmento, palavras, porEmpresa };
    });

    const todosComCandidato = itensComCandidatos.every(i => i.palavras.length && Object.keys(i.porEmpresa).length > 0);

    if(todosComCandidato){
      const empresasMapa = {};
      itensComCandidatos.forEach(item => {
        Object.values(item.porEmpresa).forEach(produto => {
          const empId = produto.profissionais.id;
          if(!empresasMapa[empId]) empresasMapa[empId] = { id: empId, nome: produto.profissionais.name, itens: [], total: 0 };
          // Evita contar o mesmo produto duas vezes se dois pedaços da
          // fala acabarem achando o mesmo item
          if(!empresasMapa[empId].itens.some(p => p.id === produto.id)){
            empresasMapa[empId].itens.push(produto);
            empresasMapa[empId].total += (parseFloat(produto.preco) || 0);
          }
        });
      });

      const empresasCompletas = Object.values(empresasMapa)
        .filter(info => info.itens.length === itensComCandidatos.length)
        .sort((a, b) => a.total - b.total);

      if(empresasCompletas.length === 1){
        const empresa = empresasCompletas[0];
        empresa.itens.forEach(p => adicionarAoCarrinho(p.id));
        empresaFiltroId = empresa.id;
        const nomesItens = empresa.itens.map(p => p.nome).join(', ');
        falarVozVitrine('Achei tudo na ' + empresa.nome + ': ' + nomesItens + ', total de ' + empresa.total.toFixed(2).replace('.', ',') + ' reais. Quer finalizar o pedido, ou mais alguma coisa?');
        return;
      }

      if(empresasCompletas.length > 1){
        _opcoesEmpresasPedidoMultiplo = empresasCompletas;
        const falado = empresasCompletas.slice(0, 4).map(e => e.nome + ' por ' + e.total.toFixed(2).replace('.', ',') + ' reais no total').join(', ou ');
        falarVozVitrine('Achei em mais de uma empresa: ' + falado + '. Qual você quer?');
        return;
      }

      // Nenhuma empresa tem TODOS os itens juntos — mostra a que tem mais
      const parciais = Object.values(empresasMapa).sort((a, b) => b.itens.length - a.itens.length);
      if(parciais.length > 0){
        const melhor = parciais[0];
        const nomesItens = melhor.itens.map(p => p.nome).join(', ');
        falarVozVitrine('Não achei uma empresa com tudo junto. A que mais tem é a ' + melhor.nome + ', com ' + nomesItens + ', por ' + melhor.total.toFixed(2).replace('.', ',') + ' reais. Quer que eu adicione esses, ou prefere buscar separado?');
        return;
      }
    }
  }

  function pontuarProdutoVoz(p){
    const nome = normalizarTextoV(p.nome);
    const marca = normalizarTextoV(p.marca);
    const cat = normalizarTextoV(p.categoria);
    const desc = normalizarTextoV(p.descricao);
    const emp = p.profissionais ? normalizarTextoV(p.profissionais.name) : '';
    const blob = (nome + ' ' + marca + ' ' + cat + ' ' + desc + ' ' + emp).trim();
    if(!palavrasBusca.length) return 0;
    let pts = 0, acertos = 0;
    palavrasBusca.forEach(w => {
      if(nome.includes(w)){ pts += 5; acertos++; }
      else if(emp.includes(w)){ pts += 4; acertos++; }
      else if(marca.includes(w) || cat.includes(w)){ pts += 3; acertos++; }
      else if(blob.includes(w)){ pts += 1; acertos++; }
    });
    if(acertos === 0) return 0;
    if(nome.includes(termoLimpo)) pts += 8;
    return pts;
  }

  if(termoLimpo.length >= 2 && _precisaPerguntarCidadeV()){
    _estadoCidadeVozV = { pendente: transcricao };
    const cs = cidadesComProdutosV().slice(0, 4).map(x => x.cidade).join(', ');
    falarVozVitrine('Antes, em qual cidade você está? Assim eu mostro o que tem perto. Tem lojas em ' + cs + '. Fala o nome da cidade, "localização" pra eu usar o GPS, ou "todas as cidades".');
    return;
  }

  // Falou o nome de uma LOJA ("irmãos bocozão"), não de um produto: antes
  // lia a lista inteira de produtos dela. Agora mostra só a loja e pergunta
  // o que a pessoa quer (ouvir o cardápio, procurar algo, falar com a loja)
  if(termoLimpo.length >= 3 && !querAdicionar){
    const loja = _lojaPeloNomeFaladoV(palavrasBusca);
    if(loja){ _abrirLojaPorVozV(loja); return; }
  }

  if(termoLimpo.length >= 2){
    const ranqueados = produtosDaCidadeV()
      .map(p => ({ p, pts: pontuarProdutoVoz(p) }))
      .filter(x => x.pts > 0)
      .sort((a, b) => b.pts - a.pts);

    if(ranqueados.length > 0){
      produtoFiltroId = null;
      empresaFiltroId = null;
      try{ history.replaceState({}, '', 'vitrine.html'); } catch(e){}
      const h1 = document.querySelector('.vitrine-header h1');
      if(h1) h1.textContent = 'GuiaZap Vitrine';
      document.getElementById('v-search').value = termoLimpo;
      renderProdutos();

      // Um "vencedor claro" é um produto cujo NOME bate com todas as
      // palavras faladas (não só a descrição ou categoria) — nesse caso,
      // adiciona ele direto em vez de ler a lista toda e confundir com
      // resultados fracos (tipo "Paçoca" quando a pessoa falou "pastel doce")
      const vencedorClaro = ranqueados.find(x => {
        const nome = normalizarTextoV(x.p.nome);
        return palavrasBusca.every(w => nome.includes(w));
      });

      if(vencedorClaro){
        // Guarda o vencedor claro mesmo quando a pessoa só buscou (sem
        // "comprar"/"quero") — assim, se ela falar "comprar" numa fala
        // separada depois, a gente lembra qual produto era
        _ultimoVencedorClaroVozVitrine = vencedorClaro.p;

        if(querAdicionar){
          adicionarAoCarrinho(vencedorClaro.p.id);
          _ultimoVencedorClaroVozVitrine = null;
          falarVozVitrine(descreverProdutoVoz(vencedorClaro.p) + '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?');
          return;
        }

        const outrosParecidos = ranqueados.length - 1;
        _focarProdutoVozV(vencedorClaro.p);
        falarVozVitrine('Achei: ' + descreverProdutoVoz(vencedorClaro.p) + '. ' + _opcoesProdutoFalaV(vencedorClaro.p) + (outrosParecidos > 0 ? ' Ou fala "ver outras opções" pra ouvir mais ' + outrosParecidos + ' parecidos.' : ''));
        return;
      }

      const lista = ranqueados.slice(0, 8).map(x => descreverProdutoVoz(x.p));
      const extra = ranqueados.length - lista.length;
      let fala = 'Encontrei ' + ranqueados.length + (ranqueados.length === 1 ? ' opção: ' : ' opções: ') + lista.join('; ');
      if(extra > 0) fala += ', e mais ' + extra;
      if(querAdicionar && ranqueados.length === 1){
        adicionarAoCarrinho(ranqueados[0].p.id);
        fala += '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?';
      } else if(ranqueados.length === 1){
        // Um produto só: já fala o que dá pra fazer com ele
        _focarProdutoVozV(ranqueados[0].p);
        fala += '. ' + _opcoesProdutoFalaV(ranqueados[0].p);
      } else if(querAdicionar){
        // Mais de um parecido, sem vencedor claro — ajuda a decidir
        // destacando o mais barato e o mais caro entre as opções
        const porPreco = ranqueados.slice().sort((a, b) => (parseFloat(a.p.preco) || 0) - (parseFloat(b.p.preco) || 0));
        const maisBarato = porPreco[0];
        const maisCaro = porPreco[porPreco.length - 1];
        _ultimaBuscaVozVitrineComOpcoes = _guardarOpcoesV({ maisBarato: maisBarato.p, maisCaro: maisCaro.p, ranqueados });
        if(maisBarato.p.id !== maisCaro.p.id){
          fala += '. O mais barato é ' + descreverProdutoVoz(maisBarato.p) + ', e o mais caro é ' + descreverProdutoVoz(maisCaro.p) + '. Fala "mais barato", "mais caro", "o primeiro", "o segundo", o valor (tipo "um de 10 reais" ou "só tenho 20"), o nome da loja, ou "todos".';
        } else {
          fala += '. Tem mais de um parecido. Fala "o primeiro", "o segundo", o nome da empresa, ou "todos".';
        }
      } else {
        // Nem "vencedor claro" nem pedido de compra — mesmo assim guarda
        // as opções, pra "mais barato"/"mais caro"/nome da empresa
        // funcionarem se a pessoa decidir depois
        const porPreco = ranqueados.slice().sort((a, b) => (parseFloat(a.p.preco) || 0) - (parseFloat(b.p.preco) || 0));
        _ultimaBuscaVozVitrineComOpcoes = _guardarOpcoesV({ maisBarato: porPreco[0].p, maisCaro: porPreco[porPreco.length - 1].p, ranqueados });
      }
      falarVozVitrine(fala);
      return;
    }
  }

  if(termoLimpo && termoLimpo.length >= 3){
    const empresasNome = await buscarEmpresaPorNomeVoz(termoLimpo);
    if(empresasNome.length === 1){
      const empresa = empresasNome[0];
      if(!empresaTemProdutoNaVitrine(empresa.id)){
        irParaPapoDaEmpresaVoz(empresa);
        return;
      }
      _estadoPessoaEmpresaVoz = { empresa, temProduto: true, etapa: 'compra_ou_conversar' };
      falarVozVitrine(empresa.name + ' tem produto à venda. Você quer comprar ou conversar?');
      return;
    }
  }

  // Comando mais complexo — tenta a IA; se falhar, busca o que foi falado
  document.getElementById('voz-vitrine-status').textContent = '🤔 Pensando...';
  document.getElementById('voz-vitrine-indicador').style.background = '#e91e63';

  try{
    const { data: { session } } = await supabaseClientV.auth.getSession();
    const produtosVisiveis = produtosDaCidadeV().slice(0, 40).map(p => ({
      id: p.id, nome: p.nome, marca: p.marca, preco: p.preco,
      temOpcoes: (p.variacoes && p.variacoes.length > 0) || (p.adicionais && p.adicionais.length > 0)
    }));
    const carrinhoResumo = carrinhoV.map(i => ({ nome: i.nome, quantidade: i.quantidade, precoUnitario: i.preco, empresaNome: i.empresaNome }));

    const resp = await fetch('/.netlify/functions/interpretar-comando-voz-vitrine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session && session.access_token ? session.access_token : ''}` },
      body: JSON.stringify({ texto: transcricao, produtosVisiveis, carrinhoAtual: carrinhoResumo })
    });
    const resultado = await resp.json();

    if(!resp.ok){
      // 401 = precisa estar logado pra essa IA mais esperta — avisa isso
      // em vez de simplesmente tratar a fala como busca, sem explicar nada
      if(resp.status === 401){
        document.getElementById('v-search').value = (typeof termoLimpo !== 'undefined' && termoLimpo) ? termoLimpo : transcricao.trim();
        renderProdutos();
        falarVozVitrine('Pra comandos mais espertos tipo carrinho e finalizar, entra na sua conta. Por enquanto, ' + lerResultadosBuscaVitrine());
        return;
      }
      document.getElementById('v-search').value = (typeof termoLimpo !== 'undefined' && termoLimpo) ? termoLimpo : transcricao.trim();
      renderProdutos();
      falarVozVitrine(lerResultadosBuscaVitrine());
      return;
    }

    if(resultado.action === 'NENHUMA'){
      // Antes de desistir e virar busca cega, tenta a navegação universal
      // com IA — pode ser que a pessoa só quisesse ir pra outra página
      if(typeof verificarNavegacaoUniversalPorVozComIA === 'function'){
        const destinoIA = await verificarNavegacaoUniversalPorVozComIA(textoNormalizado, transcricao, 'vitrine.html');
        if(destinoIA && destinoIA.url){
          localStorage.setItem('retomarModoVozAoCarregar', '1');
          falarVozVitrine(destinoIA.fala);
          setTimeout(() => { window.location.href = destinoIA.url; }, 1200);
          return;
        }
        if(destinoIA && destinoIA.fala){
          falarVozVitrine(destinoIA.fala);
          return;
        }
      }

      // Último recurso antes da busca cega: tenta o Zeca completo (acha
      // empresa de verdade, dica de currículo, dúvida de pacote etc.)
      try{
        const respZeca = await fetch('/.netlify/functions/zeca-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mensagem: transcricao })
        });
        const dadosZeca = await respZeca.json();
        if(respZeca.ok && dadosZeca.resposta){
          falarVozVitrine(dadosZeca.resposta);
          return;
        }
      } catch(eZeca){
        console.warn('Zeca não respondeu no modo voz, caindo pra busca local', eZeca);
      }

      document.getElementById('v-search').value = (typeof termoLimpo !== 'undefined' && termoLimpo) ? termoLimpo : transcricao.trim();
      renderProdutos();
      falarVozVitrine(lerResultadosBuscaVitrine());
      return;
    }

    executarAcaoVozVitrine(resultado);
  } catch(e){
    console.error(e);
    document.getElementById('v-search').value = (typeof termoLimpo !== 'undefined' && termoLimpo) ? termoLimpo : transcricao.trim();
    renderProdutos();
    falarVozVitrine(lerResultadosBuscaVitrine());
  }
}

// Em quais outras cidades tem o que a pessoa buscou
function _outrasCidadesComBuscaV(query){
  const q = normalizarTextoV(query);
  const c = GZCidade.get();
  const mapa = {};
  (produtos || []).forEach(p => {
    if(!p.profissionais || !p.profissionais.cidade || (c && GZCidade.mesma(p.profissionais.cidade, c.cidade))) return;
    const blob = normalizarTextoV([p.nome, p.marca, p.descricao, p.categoria, p.categorias_extra].join(' '));
    if(!q.split(' ').every(w => blob.includes(w))) return;
    const k = GZCidade.norm(p.profissionais.cidade);
    mapa[k] = mapa[k] || { cidade: p.profissionais.cidade, qtd: 0 };
    mapa[k].qtd++;
  });
  return Object.values(mapa).sort((a, b) => b.qtd - a.qtd);
}

function lerResultadosBuscaVitrine(){
  const todosCards = document.querySelectorAll('.card-produto');
  const cidadeLer = _cidadeAtivaV();
  if(!todosCards.length && cidadeLer){
    const termo = document.getElementById('v-search').value;
    const fora = termo ? _outrasCidadesComBuscaV(termo) : [];
    if(fora.length) return 'Não achei ' + termo + ' em ' + cidadeLer.cidade + '. Tem em ' + fora.slice(0, 3).map(x => x.cidade).join(', ') + '. Fala "procurar em ' + fora[0].cidade + '", ou "todas as cidades".';
    return 'Não achei ' + (termo || 'nada') + ' em ' + cidadeLer.cidade + ', nem em outras cidades.';
  }

  const itensFalados = Array.from(todosCards).slice(0, 5).map(card => {
    const nome = card.querySelector('.nome');
    const preco = card.querySelector('.preco');
    if(!nome) return '';
    const nomeTexto = nome.childNodes[0] ? nome.childNodes[0].textContent.trim() : '';
    return preco ? `${nomeTexto}, ${preco.textContent.trim()}` : nomeTexto;
  }).filter(Boolean);

  if(itensFalados.length === 0) return 'Nenhum produto encontrado.';

  const listaFalada = itensFalados.join('; ');
  const sobrando = todosCards.length - itensFalados.length;
  return sobrando > 0
    ? `Encontrei ${todosCards.length} produtos. Os primeiros são: ${listaFalada}, e mais ${sobrando}.`
    : `Encontrei ${todosCards.length} produto${todosCards.length !== 1 ? 's' : ''}: ${listaFalada}.`;
}

function executarAcaoVozVitrine(resultado){
  const { action, params, voice_response } = resultado;

  if(action === 'BUSCAR' && params && params.termo){
    document.getElementById('v-search').value = params.termo;
    renderProdutos();
    falarVozVitrine(lerResultadosBuscaVitrine());
    return;
  } else if(action === 'ADICIONAR_CARRINHO' && params && params.produto_id){
    const qtd = params.quantidade || 1;
    for(let i = 0; i < qtd; i++) adicionarAoCarrinho(params.produto_id);
    renderProdutos();
  } else if(action === 'VER_CARRINHO'){
    lerCarrinhoEmVozAlta();
    return; // lerCarrinhoEmVozAlta já fala sozinha
  } else if(action === 'REMOVER_ITEM' && params && params.nome_aproximado){
    const alvo = carrinhoV.find(i => normalizarTextoV(i.nome).includes(normalizarTextoV(params.nome_aproximado)));
    if(alvo) removerDoCarrinho(alvo.chaveItem);
  } else if(action === 'REMOVER_EMPRESA_CARRINHO' && params && params.empresaNome){
    const antesLen = carrinhoV.length;
    carrinhoV = carrinhoV.filter(i => normalizarTextoV(i.empresaNome) !== normalizarTextoV(params.empresaNome));
    if(carrinhoV.length !== antesLen){
      salvarCarrinhoV();
      renderProdutos();
    }
  } else if(action === 'ESVAZIAR_CARRINHO'){
    carrinhoV = [];
    salvarCarrinhoV();
    renderProdutos();
  } else if(action === 'FINALIZAR_PEDIDO'){
    falarVozVitrine(voice_response || 'Ok, vamos finalizar.');
    setTimeout(dispararFinalizarPorVoz, 1800);
    return;
  } else if(action === 'MAIS_BARATO' || action === 'MAIS_CARO'){
    const opcoes = _recuperarOpcoesV();
    const escolhido = opcoes ? (action === 'MAIS_BARATO' ? opcoes.maisBarato : opcoes.maisCaro) : null;
    if(escolhido){
      adicionarAoCarrinho(escolhido.id);
      falarVozVitrine(voice_response || (descreverProdutoVoz(escolhido) + '. Coloquei no carrinho.'));
    } else {
      falarVozVitrine('Não tenho uma lista de opções pra comparar agora. Fala o produto que você quer, tipo "refrigerante", que eu procuro e digo o mais barato.');
    }
    return;
  } else if(action === 'VOLTAR_INICIO'){
    falarVozVitrine(voice_response || 'Voltando ao GuiaZap...');
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    setTimeout(() => { window.location.href = 'index.html'; }, 1200);
    return;
  } else if(action === 'REPETIR'){
    falarVozVitrine(_ultimoTextoFaladoVitrine || voice_response || 'Não tenho nada pra repetir ainda.');
    return;
  }

  falarVozVitrine(voice_response || 'Feito.');
}

// ---------- AJUSTAR QUANTIDADE POR VOZ ----------
// "só um", "só uma", "quero só um bolo", "somente dois X", "tira um bolo".
// Antes não existia: com 2 bolos no carrinho, falar "só um" não mudava
// nada e a compra saía com os 2.
// (_numeroFaladoV fica lá em cima, junto dos filtros — tinha duas cópias
// e a de baixo, menor, apagava a de cima: "até vinte reais" não funcionava)

function _itensDoCarrinhoPorNomeV(nomeFalado){
  const ignorar = ['o','a','os','as','de','do','da','dos','das','no','na','carrinho','pedido','so','somente','apenas','quero','deixa','deixar','fica','ficar','e','pra','para','unidade','unidades','vezes'];
  const palavras = normalizarTextoV(nomeFalado || '').replace(/[.,!?]/g, ' ').split(/\s+/).filter(w => w.length > 1 && !ignorar.includes(w));
  if(palavras.length === 0) return null; // não falou nome nenhum
  const alvo = palavras.join(' ');
  let achados = carrinhoV.filter(i => normalizarTextoV(i.nome).includes(alvo));
  if(achados.length === 0) achados = carrinhoV.filter(i => palavras.some(w => normalizarTextoV(i.nome).includes(w.replace(/s$/, ''))));
  return achados;
}

function _totalCarrinhoTextoV(){
  const total = carrinhoV.reduce((soma, i) => soma + precoTextoParaNumeroV(i.preco) * i.quantidade, 0);
  return total.toFixed(2).replace('.', ',');
}

// Retorna null se a fala NÃO é um ajuste de quantidade; senão aplica e
// retorna { ok, fala } (fala = o que responder pra pessoa).
// profissionalId: fechando o pedido de UMA loja, só mexe nos itens dela
function ajustarQuantidadePorVozV(textoNormalizado, profissionalId){
  const t = textoNormalizado.replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();

  let modo = null; // 'definir' ou 'tirar'
  let n = null;
  let nomeFalado = '';

  const mDefinir = t.match(/\b(?:so|somente|apenas)\s+(\S+)(?:\s+(.*))?$/);
  const mTirar = t.match(/\b(?:tira|tirar|remove|remover)\s+(um|uma|1)\s+(?!da\b|do\b|de\b)(.+)$/);

  if(mDefinir && _numeroFaladoV(mDefinir[1])){
    modo = 'definir';
    n = _numeroFaladoV(mDefinir[1]);
    nomeFalado = mDefinir[2] || '';
  } else if(mTirar){
    modo = 'tirar';
    n = 1;
    nomeFalado = mTirar[2] || '';
  } else {
    return null;
  }

  if(carrinhoV.length === 0) return { ok: false, fala: 'Seu carrinho está vazio.' };

  let alvos = _itensDoCarrinhoPorNomeV(nomeFalado);
  if(alvos && profissionalId) alvos = alvos.filter(i => i.profissionalId === profissionalId);
  if(alvos === null){
    // Não falou o nome: só dá pra adivinhar se tiver UM produto só no
    // carrinho (ou na loja que está fechando), ou um só com mais de uma unidade
    const base = profissionalId ? carrinhoV.filter(i => i.profissionalId === profissionalId) : carrinhoV;
    if(base.length === 1) alvos = base.slice();
    else {
      const comMaisDeUm = base.filter(i => i.quantidade > 1);
      alvos = comMaisDeUm.length === 1 ? comMaisDeUm : [];
      if(alvos.length === 0){
        return { ok: false, fala: 'De qual produto? Fala, por exemplo: só um ' + normalizarTextoV((base[0] || carrinhoV[0]).nome).split(' ')[0] + '.' };
      }
    }
  }
  // Falou um nome que não está no carrinho ("quero só uma coca") — não é
  // ajuste de quantidade, deixa os outros comandos (ex: adicionar) tratarem
  if(alvos.length === 0) return null;
  if(alvos.length > 1){
    return { ok: false, fala: 'Tem mais de um item parecido no carrinho: ' + alvos.map(i => i.nome).join(', ') + '. Fala o nome completo de qual você quer mudar.' };
  }

  const item = alvos[0];
  if(modo === 'definir'){
    item.quantidade = n;
  } else {
    item.quantidade -= 1;
  }
  if(item.quantidade <= 0){
    carrinhoV = carrinhoV.filter(i => i.chaveItem !== item.chaveItem);
  }
  salvarCarrinhoV();
  renderProdutos();

  const fala = item.quantidade <= 0
    ? `Tirei ${item.nome} do carrinho.`
    : `Prontinho, ficou ${item.quantidade} ${item.nome}.`;
  return { ok: true, fala: fala + (carrinhoV.length ? ` Total agora: ${_totalCarrinhoTextoV()} reais.` : ' Seu carrinho ficou vazio.') };
}

function lerCarrinhoEmVozAlta(){
  if(carrinhoV.length === 0){
    falarVozVitrine('Seu carrinho está vazio.');
    return;
  }
  const total = carrinhoV.reduce((soma, i) => soma + (parseFloat(String(i.preco).replace(',', '.')) || 0) * i.quantidade, 0);
  const itensFalados = carrinhoV.map(i => `${i.quantidade} ${i.nome}`).join(', ');
  falarVozVitrine(`No seu carrinho: ${itensFalados}. Total de ${total.toFixed(2).replace('.', ',')} reais. Quer finalizar o pedido?`);
}

let _aguardandoPinVozParaFinalizar = null; // não usada mais — mantida só pra não quebrar nada que ainda referencie

// Converte fala tipo "um dois três quatro" ou "1234" num PIN só de dígitos —
// o reconhecimento de voz às vezes escreve os números por extenso
// Converte o que a pessoa falou em dígitos. Entende:
//  - números soltos ou juntos: "1234", "12 34", "1.234", "1-2-3-4"
//  - palavras: "um dois três quatro", "meia" (= 6, como se fala no Brasil)
//  - dezenas: "doze trinta e quatro" → 1234, "vinte e um" → 21
// Antes só entendia dígito por dígito ("um dois três quatro") — quem falava
// "doze trinta e quatro" ou "meia" tinha o PIN recusado.
const _UNIDADES_FALADAS_V = { zero:0, um:1, uma:1, dois:2, duas:2, tres:3, quatro:4, cinco:5, seis:6, meia:6, sete:7, oito:8, nove:9 };
const _DEZ_A_DEZENOVE_V = { dez:10, onze:11, doze:12, treze:13, quatorze:14, catorze:14, quinze:15, dezesseis:16, dezeseis:16, dezessete:17, dezesete:17, dezoito:18, dezenove:19 };
const _DEZENAS_V = { vinte:20, trinta:30, quarenta:40, cinquenta:50, sessenta:60, setenta:70, oitenta:80, noventa:90 };

function extrairDigitosDaFala(texto){
  const normalizado = normalizarTextoV(texto).replace(/[.,;!?\-\/]/g, ' ');
  const palavras = normalizado.split(/\s+/).filter(Boolean);
  let digitos = '';
  for(let k = 0; k < palavras.length; k++){
    const w = palavras[k];
    if(/^\d+$/.test(w)){ digitos += w; continue; }
    if(_DEZENAS_V[w] !== undefined){
      // "trinta e quatro" → 34; "trinta" sozinho → 30
      if(palavras[k + 1] === 'e' && _UNIDADES_FALADAS_V[palavras[k + 2]] !== undefined && _UNIDADES_FALADAS_V[palavras[k + 2]] > 0){
        digitos += String(_DEZENAS_V[w] + _UNIDADES_FALADAS_V[palavras[k + 2]]);
        k += 2;
      } else {
        digitos += String(_DEZENAS_V[w]);
      }
      continue;
    }
    if(_DEZ_A_DEZENOVE_V[w] !== undefined){ digitos += String(_DEZ_A_DEZENOVE_V[w]); continue; }
    if(_UNIDADES_FALADAS_V[w] !== undefined){ digitos += String(_UNIDADES_FALADAS_V[w]); continue; }
  }
  return digitos;
}

// O celular costuma "fechar" a frase numa pausa — quem fala o PIN devagar
// ("um... dois... três... quatro") chegava aqui em pedaços e cada pedaço
// era recusado. Agora os pedaços que chegam em sequência (até 6 segundos
// entre um e outro) são juntados até formar o tamanho mínimo.
let _digitosParciaisV = { digitos: '', quando: 0, contexto: null };

// Retorna os dígitos completos, ou null se ainda está esperando o resto
// (aí quem chamou não responde nada — só espera a próxima fala).
function juntarDigitosFaladosV(transcricao, contexto, minimo){
  const novos = extrairDigitosDaFala(transcricao);
  const agora = Date.now();
  let acumulado = novos;
  if(_digitosParciaisV.digitos && _digitosParciaisV.contexto === contexto && agora - _digitosParciaisV.quando < 6000 && novos){
    acumulado = _digitosParciaisV.digitos + novos;
  }
  if(acumulado && acumulado.length < minimo){
    _digitosParciaisV = { digitos: acumulado, quando: agora, contexto };
    return null;
  }
  _digitosParciaisV = { digitos: '', quando: 0, contexto: null };
  return acumulado;
}

// ---------- MODO SOMENTE VOZ (bloqueia toque na tela) ----------

let _opcoesEmpresasPedidoMultiplo = null;
let _ultimaBuscaVozVitrineComOpcoes = null;
// Cópia das últimas opções: se algo limpou a lista antes da pessoa
// responder (ex: o microfone ouviu a própria leitura da lista), "mais
// barato" / "mais caro" ainda funcionam por 10 minutos
let _opcoesGuardadasV = null;
function _guardarOpcoesV(o){ if(o) _opcoesGuardadasV = { o, em: Date.now() }; return o; }
function _recuperarOpcoesV(){
  if(!_ultimaBuscaVozVitrineComOpcoes && _opcoesGuardadasV && Date.now() - _opcoesGuardadasV.em < 10 * 60 * 1000) _ultimaBuscaVozVitrineComOpcoes = _opcoesGuardadasV.o;
  return _ultimaBuscaVozVitrineComOpcoes;
}

// Resposta à lista de opções parecidas ("Encontrei 4 opções... o mais barato
// é X, o mais caro é Y"): entende "todos", "os dois", "o primeiro",
// "o segundo e o terceiro", "nenhum". Devolve true se tratou a fala.
const _ORDINAIS_OPCOES_V = { primeiro: 1, primeira: 1, segundo: 2, segunda: 2, terceiro: 3, terceira: 3, quarto: 4, quarta: 4, quinto: 5, quinta: 5, sexto: 6, sexta: 6, setimo: 7, setima: 7, oitavo: 8, oitava: 8, ultimo: -1, ultima: -1 };
const _NUMEROS_OPCOES_V = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8 };

// Lê um valor em reais falado: "10", "10,50", "dez", "vinte e cinco",
// "doze e cinquenta"... Só considera quando a frase fala de dinheiro
// ("reais", "conto", "tenho", "até", "um de 10"), pra não confundir com
// "o segundo" / "opção 2".
const _UNIDADES_VALOR_V = { um:1, uma:1, dois:2, duas:2, tres:3, quatro:4, cinco:5, seis:6, sete:7, oito:8, nove:9, dez:10, onze:11, doze:12, treze:13, catorze:14, quatorze:14, quinze:15, dezesseis:16, dezessete:17, dezoito:18, dezenove:19 };
const _DEZENAS_VALOR_V = { vinte:20, trinta:30, quarenta:40, cinquenta:50, sessenta:60, setenta:70, oitenta:80, noventa:90, cem:100, cento:100, duzentos:200, trezentos:300, quatrocentos:400, quinhentos:500 };

function _valorFaladoOpcoesV(t){
  const falaDeDinheiro = /\b(reais|real|conto|contos|pila|pilas|r\$|tenho|so tenho|ate|maximo|menos de|no maximo|orcamento|dinheiro|um de|uma de|o de|a de|que custa|custa|por)\b/.test(t);
  if(!falaDeDinheiro) return null;
  const dig = t.match(/(\d+)(?:[.,](\d{1,2}))?/);
  if(dig) return parseFloat(dig[1] + '.' + (dig[2] ? dig[2].padEnd(2, '0') : '00'));
  // Por extenso: soma as partes ligadas por "e" ("vinte e cinco" = 25)
  const palavras = t.split(' ');
  let total = 0, achou = false, centavos = false, parteReais = 0;
  for(let i = 0; i < palavras.length; i++){
    const w = palavras[i];
    const v = _DEZENAS_VALOR_V[w] !== undefined ? _DEZENAS_VALOR_V[w] : _UNIDADES_VALOR_V[w];
    if(v !== undefined){
      // "o segundo"/"a primeira" não chegam aqui; "um" sozinho antes de "de" é artigo ("um de dez")
      if((w === 'um' || w === 'uma') && palavras[i + 1] === 'de') continue;
      // "quinze e cinquenta" = 15,50 (dezena depois de um número que não
      // termina em zero, ou menor que 20, são os centavos)
      if(!centavos && achou && v >= 20 && v < 100 && (total < 20 || total % 10 !== 0)){
        parteReais = total; total = v; centavos = true; continue;
      }
      total += v; achou = true;
    } else if(achou && (w === 'reais' || w === 'real' || w === 'conto' || w === 'contos') && palavras[i + 1] === 'e'){
      parteReais = total; total = 0; centavos = true;
    } else if(achou && w !== 'e' && !centavos && w !== 'reais' && w !== 'real' && w !== 'conto' && w !== 'contos' && w !== 'centavos'){
      // acabou o número
      if(total) break;
    }
  }
  if(!achou) return null;
  return centavos ? parteReais + total / 100 : total;
}

function tratarRespostaOpcoesBuscaV(transcricao){
  const opcoes = _ultimaBuscaVozVitrineComOpcoes;
  if(!opcoes || !opcoes.ranqueados || !opcoes.ranqueados.length) return false;
  const t = normalizarTextoV(transcricao).replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const listados = opcoes.ranqueados.slice(0, 8).map(x => x.p);

  if(/^(nenhum|nenhuma|nao|nao quero|cancelar|deixa|deixa pra la)$/.test(t)){
    _ultimaBuscaVozVitrineComOpcoes = null;
    falarVozVitrine('Tudo bem, não coloquei nada no carrinho.');
    return true;
  }

  // Número sozinho ("quatro", "o 4", "número dois"): é a posição na lista
  const soNumero = t.match(/^(?:o |a |opcao |numero |o numero |a opcao )?(\d|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito)$/);
  if(soNumero){
    const n = /^\d$/.test(soNumero[1]) ? parseInt(soNumero[1], 10) : _NUMEROS_OPCOES_V[soNumero[1]];
    if(n && listados[n - 1]){
      const p = listados[n - 1];
      _ultimaBuscaVozVitrineComOpcoes = null;
      _produtoEmFocoVozV = p;
      adicionarAoCarrinho(p.id);
      falarVozVitrine(descreverProdutoVozExterno(p) + '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?');
      return true;
    }
  }

  // Pelo VALOR: "um de 10", "o de vinte e cinco reais", "só tenho 10 reais"
  const valor = _valorFaladoOpcoesV(t);
  if(valor){
    const precoDe = p => precoTextoParaNumeroV(p.preco) || 0;
    const todasOpcoes = opcoes.ranqueados.map(x => x.p);
    const fmt = v => v.toFixed(2).replace('.', ',');
    const ehOrcamento = /\b(tenho|so tenho|ate|maximo|no maximo|menos de|orcamento|dinheiro|so da|da pra)\b/.test(t);
    const exatos = todasOpcoes.filter(p => Math.abs(precoDe(p) - valor) < 0.01);
    if(exatos.length === 1 && !ehOrcamento){
      _ultimaBuscaVozVitrineComOpcoes = null;
      _produtoEmFocoVozV = exatos[0];
      adicionarAoCarrinho(exatos[0].id);
      falarVozVitrine(descreverProdutoVozExterno(exatos[0]) + '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?');
      return true;
    }
    const cabem = (exatos.length > 1 && !ehOrcamento ? exatos : todasOpcoes.filter(p => precoDe(p) <= valor + 0.001))
      .sort((a, b) => precoDe(b) - precoDe(a));
    if(cabem.length === 1 && !ehOrcamento){
      // Pediu um valor que não tem: oferece o que cabe, sem colocar sozinho
      _ultimaBuscaVozVitrineComOpcoes = _guardarOpcoesV(Object.assign({}, opcoes, { ranqueados: [{ p: cabem[0] }] }));
      falarVozVitrine('De ' + fmt(valor) + ' reais exatamente não tem. O mais perto é ' + descreverProdutoVozExterno(cabem[0]) + '. Quer esse? Fala "sim" ou "não".');
      return true;
    }
    if(cabem.length === 1){
      _ultimaBuscaVozVitrineComOpcoes = null;
      _produtoEmFocoVozV = cabem[0];
      adicionarAoCarrinho(cabem[0].id);
      falarVozVitrine((ehOrcamento ? 'Com ' + fmt(valor) + ' reais dá esse: ' : 'De ' + fmt(valor) + ' exatamente não tem, mas cabe esse: ') + descreverProdutoVozExterno(cabem[0]) + '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar"?');
      return true;
    }
    if(cabem.length > 1){
      // Deixa só as que cabem como opções, pra a pessoa escolher entre elas
      _ultimaBuscaVozVitrineComOpcoes = _guardarOpcoesV(Object.assign({}, opcoes, { ranqueados: cabem.map(p => ({ p })) }));
      const lista = cabem.slice(0, 6).map((p, i) => (i + 1) + ': ' + descreverProdutoVozExterno(p));
      falarVozVitrine('Até ' + fmt(valor) + ' reais tem ' + cabem.length + ': ' + lista.join('; ') + '. Fala "o primeiro", "o segundo", ou "todos".');
      return true;
    }
    const maisBarato = todasOpcoes.slice().sort((a, b) => precoDe(a) - precoDe(b))[0];
    falarVozVitrine('Com ' + fmt(valor) + ' reais não dá nenhum desses. O mais barato é ' + descreverProdutoVozExterno(maisBarato) + '. Quer esse, ou procuro outra coisa?');
    return true;
  }

  let escolhidos = [];
  if(listados.length === 1 && /^(sim|quero|pode|pode ser|esse|essa|isso|beleza|ok|claro|manda)( esse| essa| sim| ser)?$/.test(t)){
    escolhidos = [listados[0]];
  } else if(/\b(todos|todas|tudo|ambos|ambas|os dois|as duas|os tres|as tres|quero todos|coloca todos|pode ser todos)\b/.test(t)){
    escolhidos = listados.slice();
  } else {
    const palavras = t.split(' ');
    palavras.forEach((w, i) => {
      let n = _ORDINAIS_OPCOES_V[w];
      if(n === undefined && /^(o|a|opcao|numero|n)$/.test(palavras[i - 1] || '')){
        n = /^\d+$/.test(w) ? parseInt(w, 10) : _NUMEROS_OPCOES_V[w];
      }
      if(n === -1) n = listados.length;
      if(n && listados[n - 1] && !escolhidos.includes(listados[n - 1])) escolhidos.push(listados[n - 1]);
    });
  }
  if(!escolhidos.length) return false;

  _ultimaBuscaVozVitrineComOpcoes = null;
  escolhidos.forEach(p => adicionarAoCarrinho(p.id));
  const total = escolhidos.reduce((soma, p) => soma + (precoTextoParaNumeroV(p.preco) || 0), 0);
  if(escolhidos.length === 1){
    _produtoEmFocoVozV = escolhidos[0];
    falarVozVitrine(descreverProdutoVozExterno(escolhidos[0]) + '. Coloquei no carrinho. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?');
  } else {
    falarVozVitrine('Coloquei ' + escolhidos.length + ' no carrinho: ' + escolhidos.map(p => p.nome).join(', ') + '. Dá ' + total.toFixed(2).replace('.', ',') + ' reais. Quer mais alguma coisa, ou fala "finalizar" pra fechar o pedido?');
  }
  return true;
}

function descreverProdutoVozExterno(p){
  const preco = precoTextoParaNumeroV(precoAtualV(p));
  const loja = p.profissionais && p.profissionais.name ? ', da ' + p.profissionais.name : '';
  return p.nome + (preco ? ', ' + preco.toFixed(2).replace('.', ',') + ' reais' : '') + loja + (produtoEmOfertaV(p) ? ', em oferta' : '');
}
let _ultimoVencedorClaroVozVitrine = null;

// Só pode existir UM fluxo de conversa "pendente" por vez (configurar PIN,
// cadastrar cartão, escolher entre opções de busca, etc) — se mais de um
// ficar ativo ao mesmo tempo (por exemplo, uma busca antiga esquecida),
// uma fala como "sim" pode ser interceptada pelo fluxo ERRADO, causando
// respostas estranhas ou travamentos silenciosos. Chama isso sempre que
// for iniciar um novo fluxo, pra garantir que só ele fique esperando resposta.
function limparEstadosConversaVoz(){
  _escolhendoMeuProdutoV = false;
  _esperandoFiltroVozV = false;
  _produtoEmFocoVozV = null;
  _estadoCompartilharVoz = null;
  _estadoExcluirProdutoVoz = null;
  _ultimoVencedorClaroVozVitrine = null;
  _ultimaBuscaVozVitrineComOpcoes = null;
  _opcoesEmpresasPedidoMultiplo = null;
}

function _acharEmpresaEmOpcoesMultiplo(fala){
  const n = normalizarTextoV(fala);
  if(!_opcoesEmpresasPedidoMultiplo) return null;
  return _opcoesEmpresasPedidoMultiplo.find(e => {
    const nn = normalizarTextoV(e.nome);
    return nn.includes(n) || n.includes(nn) || n.split(' ').some(w => w.length > 2 && nn.includes(w));
  }) || null;
}

let _modoSomenteVozAtivoVitrine = false;
let _aguardandoPinParaDestravarVitrine = false;

function usuarioTemPinCadastradoVitrine(){
  const uid = currentUserV && currentUserV.id;
  if(!uid) return false;
  return !!localStorage.getItem('guiazap_pin_hash_' + uid);
}

function ativarModoSomenteVozVitrine(){
  if(!currentUserV){
    falarVozVitrine('Entra na conta antes de ativar o modo somente voz. Sem login e sem PIN, não tem como destravar depois.');
    return;
  }
  if(!usuarioTemPinCadastradoVitrine()){
    falarVozVitrine('Antes de travar a tela, você precisa cadastrar um PIN de voz. Vamos criar agora.');
    configurarPinVozPorVoz();
    return;
  }
  _modoSomenteVozAtivoVitrine = true;
  if(typeof salvarModoSomenteVoz === 'function') salvarModoSomenteVoz(true); else localStorage.setItem('modo_somente_voz_ativo_vitrine', '1');
  document.getElementById('overlay-modo-somente-voz-vitrine').style.display = 'block';
  falarVozVitrine('Modo somente voz ativado. Agora só comandos de voz funcionam. Pra desativar, fala "desativar modo somente voz" e depois o seu PIN.');
}

async function processarComandoDesativarSomenteVoz(transcricao){
  const tCancelar = normalizarTextoV(transcricao);
  if(tCancelar.includes('cancelar') || tCancelar.includes('deixa pra la') || tCancelar.includes('deixa pra lá')){
    _aguardandoPinParaDestravarVitrine = false;
    falarVozVitrine('Ok, cancelado. O bloqueio continua ativo.');
    return;
  }

  if(!_aguardandoPinParaDestravarVitrine){
    falarVozVitrine('Pra desativar o bloqueio, fala seu PIN de voz.');
    _aguardandoPinParaDestravarVitrine = true;
    return;
  }

  const pinFalado = juntarDigitosFaladosV(transcricao, 'pin_destravar', 4);
  if(pinFalado === null){
    // veio só um pedaço — avisa quantos já ouviu, pra não parecer surdo
    const n = (typeof _digitosParciaisV !== 'undefined' && _digitosParciaisV.digitos) ? _digitosParciaisV.digitos.length : 0;
    falarVozVitrine(n ? 'Ouvi ' + n + (n === 1 ? ' número' : ' números') + '. Fala o resto.' : 'Fala o resto do PIN.');
    return;
  }
  if(!pinFalado || pinFalado.length < 4){
    falarVozVitrine('Não ouvi os números do PIN. Fala devagar, um número de cada vez, tipo "um, dois, três, quatro". Ou fala "cancelar".');
    return;
  }

  try{
    const session = await pegarSessaoVitrineValida();
    let data = {};
    if(session && session.access_token){
      const resp = await fetch('/.netlify/functions/verificar-pin-voz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ pin: pinFalado })
      });
      data = await resp.json().catch(() => ({}));
    }
    if((!session || data.error || data.motivo === 'sem_pin_cadastrado') && typeof pinLocalConfereVitrine === 'function'){
      const localOk = await pinLocalConfereVitrine(pinFalado);
      if(localOk) data = { valido: true };
    }

    if(!data.valido){
      falarVozVitrine(data.mensagem || 'PIN incorreto. Fala de novo.');
      return;
    }

    _modoSomenteVozAtivoVitrine = false;
    _aguardandoPinParaDestravarVitrine = false;
    if(typeof salvarModoSomenteVoz === 'function') salvarModoSomenteVoz(false); else localStorage.removeItem('modo_somente_voz_ativo_vitrine');
    document.getElementById('overlay-modo-somente-voz-vitrine').style.display = 'none';
    falarVozVitrine('Modo somente voz desativado. Você já pode tocar na tela de novo.');
  } catch(e){
    console.error(e);
    falarVozVitrine('Erro ao conferir o PIN. Tenta de novo.');
  }
}

// ---------- CADASTRO DE PRODUTO POR VOZ ----------

// ---------- EDITAR PRODUTO POR VOZ ----------

let _estadoEdicaoProdutoVoz = null;
// formato: { etapa: 'buscar' | 'campo' | 'valor' | 'confirmar', produtoId, campo, valorNovo }

async function tratarEditarMeuProdutoPorFalaV(transcricao){
  const t = normalizarTextoV(transcricao).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(?:eu )?(?:quero |queria |vou |pode )?(?:editar|edita|edite|alterar|altera|altere|mudar|muda|mude|modificar|modifica|corrigir|corrige|atualizar|atualiza)\s+(.+)$/);
  if(!m) return false;
  let resto = m[1];
  if(/\b(carrinho|pedido|pin|cartao|cidade|endereco|senha|foto|fotos|imagem|figura)\b/.test(resto)) return false;
  // "o preço do mel", "a categoria da batata": guarda qual campo foi falado
  let campo = null;
  const mc = resto.match(/^(?:o |a )?(preco|valor|nome|categoria|disponibilidade|estoque)\s+(?:do |da |de |dos |das )?(.+)$/);
  if(mc){ campo = mc[1] === 'valor' ? 'preco' : mc[1]; resto = mc[2]; }
  resto = resto.replace(/^(o |a |os |as |do |da |meu |minha |produto )+/, '').trim();
  if(!resto || resto === 'produto') return false;
  // Nome de botão/ferramenta da tela ("editar cardápio por voz", "alterar o
  // atendimento"...) não é produto: deixa o resto do modo voz cuidar
  if(/\b(cardapio|menu|atendimento|robo|categorias|perfil|empresa|loja|cadastro|conta|voz|texto|planilha|sincronizacao)\b/.test(resto)) return false;
  if(!currentUserV) return false;
  const meus = meusProdutosParaVoz();
  // Só assume que é edição se o que foi falado bate com um produto SEU;
  // senão segue o caminho normal (antes travava em "não achei esse produto")
  const limpa = x => normalizarTextoV(x).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const bate = (n, w) => n.includes(w) || (w.length > 3 && /s$/.test(w) && n.includes(w.slice(0, -1)));
  const palavras = limpa(resto).split(' ').filter(w => w.length > 1 && !/^(de|do|da|o|a|os|as|um|uma|e|com|em)$/.test(w));
  const algum = palavras.length && meus.some(p => { const n = ' ' + limpa(p.nome) + ' '; return palavras.every(w => bate(n, w)); });
  if(!algum) return false;
  _estadoEdicaoProdutoVoz = { etapa: 'buscar' };
  await processarEtapaEdicaoProdutoVoz(resto);
  // Já falou o campo junto: pula a pergunta "o que você quer mudar?"
  if(campo && _estadoEdicaoProdutoVoz && _estadoEdicaoProdutoVoz.etapa === 'campo'){
    const p = produtos.find(x => x.id === _estadoEdicaoProdutoVoz.produtoId);
    if(p) _focarProdutoVozV && _focarProdutoVozV(p);
    await processarEtapaEdicaoProdutoVoz(campo === 'preco' ? 'preço' : campo);
  } else if(_estadoEdicaoProdutoVoz && _estadoEdicaoProdutoVoz.etapa === 'campo'){
    const p = produtos.find(x => x.id === _estadoEdicaoProdutoVoz.produtoId);
    if(p && typeof _focarProdutoVozV === 'function') _focarProdutoVozV(p);
  }
  return true;
}

function meusProdutosParaVoz(){
  if(!currentUserV) return [];
  return produtos.filter(p => p.profissionais && p.profissionais.user_id === currentUserV.id);
}

function iniciarEdicaoProdutoPorVoz(){
  if(!currentUserV){ falarVozVitrine('Você precisa estar logado.'); return; }
  const meus = meusProdutosParaVoz();
  if(meus.length === 0){ falarVozVitrine('Você ainda não tem produtos cadastrados.'); return; }

  _estadoEdicaoProdutoVoz = { etapa: 'buscar' };
  falarVozVitrine('Qual produto você quer editar? Fala o nome dele, ou "cancelar" pra sair.');
}

async function processarEtapaEdicaoProdutoVoz(transcricao){
  const estado = _estadoEdicaoProdutoVoz;

  if(estado.etapa === 'buscar'){
    const meus = meusProdutosParaVoz();
    const termoBusca = normalizarTextoV(transcricao);
    const escolhidoPorOrdem = _escolherPorOrdinalV(transcricao);
    let encontrados = escolhidoPorOrdem && meus.some(p => p.id === escolhidoPorOrdem.id) ? [escolhidoPorOrdem] : meus.filter(p => normalizarTextoV(p.nome).includes(termoBusca) || termoBusca.includes(normalizarTextoV(p.nome)));
    if(encontrados.length === 0){
      // Busca por palavra: "x tudo" acha "X-Tudo", "bolo de cenoura" acha
      // "Bolo cenoura grande" (todas as palavras faladas estão no nome)
      const limpa = x => normalizarTextoV(x).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
      const palavras = limpa(transcricao).split(' ').filter(w => w.length > 1 && !/^(de|do|da|o|a|os|as|um|uma|e|com)$/.test(w));
      // plural/singular não atrapalha ("caldas" acha "Pêssego em calda")
      const bate = (n, w) => n.includes(w) || (w.length > 3 && /s$/.test(w) && n.includes(w.slice(0, -1))) || (w.length > 3 && n.includes(' ' + w + 's'));
      if(palavras.length) encontrados = meus.filter(p => { const n = ' ' + limpa(p.nome) + ' '; return palavras.filter(w => w !== 'em').every(w => bate(n, w)); });
    }

    if(encontrados.length === 0){
      // Não era nome de produto: cancelou ou pediu outra coisa ("editar
      // cardápio por voz", "vitrine", "carrinho"...). Sai da edição e deixa o
      // comando acontecer — antes ficava preso em "não achei esse produto".
      const tSai = termoBusca.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
      if(/^(cancelar|cancela|sair|deixa|esquece|parar|nao|nenhum|voltar)\b/.test(tSai)){ _estadoEdicaoProdutoVoz = null; falarVozVitrine('Ok, saí da edição.'); return; }
      let navega = false;
      try{ navega = typeof verificarNavegacaoUniversalPorVoz === 'function' && !!verificarNavegacaoUniversalPorVoz(tSai, 'vitrine.html'); }catch(e){}
      if(navega || _pareceOutroComandoV(tSai) || /\b(cardapio|atendimento|robo|planilha|sincroniz|cadastrar|buscar|procurar|categoria|preco|favoritos)\b/.test(tSai)){
        _estadoEdicaoProdutoVoz = null;
        return false;
      }
      estado.erros = (estado.erros || 0) + 1;
      if(estado.erros >= 2){
        const nomes = meus.slice(0, 6).map(p => p.nome).join(', ');
        falarVozVitrine('Não achei. Alguns dos seus produtos: ' + nomes + (meus.length > 6 ? ', e outros' : '') + '. Fala o nome de um deles, ou "cancelar".');
      } else {
        falarVozVitrine('Não achei esse produto entre os seus. Fala o nome de novo, ou "cancelar" pra sair.');
      }
      return;
    }
    if(encontrados.length > 1) encontrados = _desempatarProdutosV(encontrados, transcricao);
    if(encontrados.length > 1){
      falarVozVitrine(_avisarVariosProdutosV(encontrados));
      return;
    }

    if(estado.depois === 'foto'){ _focarProdutoVozV(encontrados[0]); iniciarFotoProdutoPorVozV(encontrados[0]); return; }
    estado.produtoId = encontrados[0].id;
    estado.etapa = 'campo';
    falarVozVitrine(`Achei "${encontrados[0].nome}". O que você quer mudar? Fala "preço", "nome", "categoria", "foto", ou "disponibilidade".`);
    return;
  }

  if(estado.etapa === 'foto_destino' || estado.etapa === 'foto_jeito' || estado.etapa === 'foto_ia_confirmar' || estado.etapa === 'foto_esperando'){
    await tratarFotoProdutoPorVozV(transcricao);
    return;
  }

  if(estado.etapa === 'campo'){
    const textoNorm = normalizarTextoV(transcricao);
    if(/\b(foto|fotos|imagem|figura)\b/.test(textoNorm)){
      const prod = produtos.find(x => x.id === estado.produtoId);
      if(prod){ iniciarFotoProdutoPorVozV(prod); return; }
    }
    if(textoNorm.includes('preco') || textoNorm.includes('preço') || textoNorm.includes('valor')){
      estado.campo = 'preco';
      estado.etapa = 'valor';
      falarVozVitrine('Qual o novo valor? Fala tipo "trinta reais".');
    } else if(textoNorm.includes('nome')){
      estado.campo = 'nome';
      estado.etapa = 'valor';
      falarVozVitrine('Qual o novo nome?');
    } else if(textoNorm.includes('categoria')){
      estado.campo = 'categoria';
      estado.etapa = 'valor';
      falarVozVitrine('Qual a nova categoria?');
    } else if(textoNorm.includes('disponibilidade') || textoNorm.includes('disponivel')){
      estado.campo = 'disponivel_venda';
      estado.etapa = 'valor';
      falarVozVitrine('Fica disponível pra venda, ou fica indisponível?');
    } else {
      falarVozVitrine('Não entendi. Fala "preço", "nome", "categoria", "foto", ou "disponibilidade".');
    }
    return;
  }

  if(estado.etapa === 'valor'){
    let valorFinal = transcricao.trim();

    if(estado.campo === 'preco'){
      const valor = extrairValorMonetarioDaFala(transcricao);
      if(valor === null){ falarVozVitrine('Não entendi o valor. Fala de novo, tipo "trinta reais".'); return; }
      valorFinal = valor.toFixed(2).replace('.', ',');
    }

    if(estado.campo === 'disponivel_venda'){
      const textoNorm = normalizarTextoV(transcricao);
      if(textoNorm.includes('indisponivel') || textoNorm.includes('nao') || textoNorm.includes('não')){
        valorFinal = false;
      } else {
        valorFinal = true;
      }
    }

    estado.valorNovo = valorFinal;
    estado.etapa = 'confirmar';

    const nomeCampoFalado = { preco: 'valor', nome: 'nome', categoria: 'categoria', disponivel_venda: 'disponibilidade' }[estado.campo];
    const valorFalado = estado.campo === 'disponivel_venda' ? (valorFinal ? 'disponível' : 'indisponível') : valorFinal;
    falarVozVitrine(`Vou mudar o ${nomeCampoFalado} pra "${valorFalado}". Confirma? Fala "sim" ou "não".`);
    return;
  }

  if(estado.etapa === 'confirmar'){
    const textoNorm = normalizarTextoV(transcricao);
    if(textoNorm.includes('sim') || textoNorm.includes('confirma')){
      const { error } = await supabaseClientV.from('produtos').update({ [estado.campo]: estado.valorNovo }).eq('id', estado.produtoId);
      _estadoEdicaoProdutoVoz = null;
      if(error){ console.error(error); falarVozVitrine('Erro ao salvar. Tenta de novo.'); return; }
      falarVozVitrine('Produto atualizado!');
      loadProdutos();
    } else {
      _estadoEdicaoProdutoVoz = null;
      falarVozVitrine('Edição cancelada.');
    }
    return;
  }
}

// ---------- FOTO DO PRODUTO POR VOZ ----------
// O navegador só abre a câmera ou a galeria depois de um toque na tela —
// a voz não consegue abrir sozinha. Então: "gerar com IA" é feito todo por
// voz; "câmera" e "galeria" cobrem a tela inteira com um botão gigante e
// basta tocar em QUALQUER lugar (dá pra fazer sem enxergar).

function iniciarFotoProdutoPorVozV(p){
  _estadoEdicaoProdutoVoz = { etapa: 'foto_destino', produtoId: p.id };
  const temFoto = !!(p.foto && !/dicebear/.test(p.foto));
  if(temFoto){
    falarVozVitrine(p.nome + ' já tem foto. Quer "trocar a foto principal", ou "adicionar mais uma foto"?');
  } else {
    _estadoEdicaoProdutoVoz.destino = 'principal';
    _perguntarJeitoFotoV(p);
  }
}

function _perguntarJeitoFotoV(p){
  _estadoEdicaoProdutoVoz.etapa = 'foto_jeito';
  falarVozVitrine('Como vai ser a foto do ' + p.nome + '? Fala "câmera" pra tirar uma foto agora, "galeria" pra escolher uma foto do celular, ou "gerar com IA" que eu crio uma foto pelo nome do produto.');
}

async function tratarFotoProdutoPorVozV(transcricao){
  const estado = _estadoEdicaoProdutoVoz;
  const p = produtos.find(x => x.id === estado.produtoId);
  if(!p){ _estadoEdicaoProdutoVoz = null; _fecharTelaFotoVozV(); falarVozVitrine('Não achei mais esse produto.'); return; }
  const t = _limparFalaV(transcricao);

  if(estado.etapa === 'foto_destino'){
    if(/\b(trocar|troca|mudar|muda|substituir|principal|nova foto|outra foto|capa)\b/.test(t)) estado.destino = 'principal';
    else if(/\b(adicionar|adiciona|mais|outra|extra|segunda|galeria do produto|acrescentar)\b/.test(t)) estado.destino = 'extra';
    else { falarVozVitrine('Fala "trocar a principal" ou "adicionar mais uma", ou "cancelar".'); return; }
    _perguntarJeitoFotoV(p);
    return;
  }

  if(estado.etapa === 'foto_jeito'){
    if(/\b(ia|inteligencia|gerar|gera|cria|criar|robo)\b/.test(t)){
      await _gerarFotoIAProdutoVozV(p);
      return;
    }
    if(/\b(camera|tirar|tira|bater|bate|fotografar)\b/.test(t)){ _abrirTelaFotoVozV(p, true); return; }
    if(/\b(galeria|arquivo|arquivos|celular|escolher|escolhe|album|minhas fotos)\b/.test(t)){ _abrirTelaFotoVozV(p, false); return; }
    if(/^(sem foto|pular|pula|depois|agora nao|nao|deixa sem|fica sem)\b/.test(t)){
      _estadoEdicaoProdutoVoz = null;
      falarVozVitrine('Tudo bem, ' + p.nome + ' fica sem foto por enquanto. Quando quiser, fala o nome do produto e depois "foto".');
      return;
    }
    falarVozVitrine('Não entendi. Fala "câmera", "galeria", "gerar com IA", "sem foto", ou "cancelar".');
    return;
  }

  if(estado.etapa === 'foto_ia_confirmar'){
    if(pareceSimV(normalizarTextoV(transcricao)) || /\b(usar|usa|pode|salva|salvar)\b/.test(t)){
      await _salvarFotoProdutoVozV(p, estado.urlIA);
      return;
    }
    if(/\b(outra|de novo|novamente|gerar outra)\b/.test(t)){ await _gerarFotoIAProdutoVozV(p); return; }
    if(/^(nao|nao quero|nao gostei)\b/.test(t)){ _perguntarJeitoFotoV(p); return; }
    falarVozVitrine('Fala "sim" pra usar essa foto, "outra" pra gerar de novo, ou "não" pra escolher outro jeito.');
    return;
  }

  if(estado.etapa === 'foto_esperando'){
    if(/\b(camera|tirar)\b/.test(t)){ _abrirTelaFotoVozV(p, true); return; }
    if(/\b(galeria|arquivo|escolher)\b/.test(t)){ _abrirTelaFotoVozV(p, false); return; }
    if(/\b(ia|gerar)\b/.test(t)){ _fecharTelaFotoVozV(); await _gerarFotoIAProdutoVozV(p); return; }
    falarVozVitrine('Toca em qualquer lugar da tela pra abrir ' + (estado.camera ? 'a câmera' : 'a galeria') + ', ou fala "cancelar".');
  }
}

async function _gerarFotoIAProdutoVozV(p){
  const estado = _estadoEdicaoProdutoVoz;
  falarVozVitrine('Gerando a foto do ' + p.nome + '. Pode levar até meio minuto, aguarda.');
  try{
    const session = await pegarSessaoVitrineValida();
    const resp = await fetch('/.netlify/functions/gerar-foto-produto-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') },
      body: JSON.stringify({ nomeProduto: p.nome, descricaoProduto: p.descricao || '', categoria: p.categoria || '', profissionalId: p.profissional_id })
    });
    const data = await resp.json().catch(() => ({}));
    if(!resp.ok || data.error || !data.fotoUrl){
      estado.etapa = 'foto_jeito';
      falarVozVitrine('Não consegui gerar: ' + (data.error || 'deu erro') + '. Fala "câmera", "galeria", ou "cancelar".');
      return;
    }
    estado.urlIA = data.fotoUrl;
    estado.etapa = 'foto_ia_confirmar';
    falarVozVitrine('Pronto, gerei uma foto de ' + p.nome + '. Quer usar ela? Fala "sim", "outra" pra gerar de novo, ou "não".');
  } catch(e){
    console.error(e);
    estado.etapa = 'foto_jeito';
    falarVozVitrine('Deu erro ao gerar a foto. Fala "câmera", "galeria", ou "cancelar".');
  }
}

function _fecharTelaFotoVozV(){
  const el = document.getElementById('tela-foto-voz-v');
  if(el) el.remove();
}

function _abrirTelaFotoVozV(p, camera){
  _fecharTelaFotoVozV();
  const estado = _estadoEdicaoProdutoVoz;
  estado.etapa = 'foto_esperando';
  estado.camera = camera;
  const tela = document.createElement('label');
  tela.id = 'tela-foto-voz-v';
  tela.setAttribute('role', 'button');
  tela.setAttribute('aria-label', camera ? 'Toque pra abrir a câmera' : 'Toque pra escolher uma foto');
  tela.style.cssText = 'position:fixed; inset:0; z-index:100000; background:rgba(16,80,48,0.96); color:#fff; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:24px; font-size:1.6rem; font-weight:800; cursor:pointer;';
  tela.innerHTML = '<div style="font-size:5rem;">' + (camera ? '📷' : '🖼️') + '</div><div>Toque em qualquer lugar<br>pra ' + (camera ? 'abrir a câmera' : 'escolher a foto') + '</div><div style="font-size:1rem; font-weight:500; margin-top:18px; opacity:.85;">' + escapeHtmlV(p.nome) + ' — fale "cancelar" pra sair</div>';
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  if(camera) input.setAttribute('capture', 'environment');
  input.style.display = 'none';
  input.addEventListener('change', async ev => {
    const file = ev.target.files && ev.target.files[0];
    _fecharTelaFotoVozV();
    if(!file){ falarVozVitrine('Não veio foto nenhuma. Fala "câmera", "galeria", ou "cancelar".'); estado.etapa = 'foto_jeito'; return; }
    await _enviarArquivoFotoVozV(p, file);
  });
  tela.appendChild(input);
  document.body.appendChild(tela);
  falarVozVitrine('Toca em qualquer lugar da tela que ' + (camera ? 'a câmera abre. Depois de tirar, confirma a foto.' : 'a galeria abre. Depois escolhe a foto.'));
}

async function _enviarArquivoFotoVozV(p, file){
  if(!currentUserV){ falarVozVitrine('Você precisa estar logado.'); return; }
  falarVozVitrine('Enviando a foto...');
  try{
    const arquivo = file;
    const nomeArquivo = `produtos/${currentUserV.id}/${Date.now()}.jpg`;
    const { error } = await supabaseClientV.storage.from('fotos').upload(nomeArquivo, arquivo);
    if(error){ console.error(error); falarVozVitrine('Não consegui enviar a foto: ' + error.message + '. Fala "câmera" ou "galeria" pra tentar de novo, ou "cancelar".'); _estadoEdicaoProdutoVoz.etapa = 'foto_jeito'; return; }
    const { data } = supabaseClientV.storage.from('fotos').getPublicUrl(nomeArquivo);
    await _salvarFotoProdutoVozV(p, data.publicUrl);
  } catch(e){
    console.error(e);
    falarVozVitrine('Deu erro ao enviar a foto. Fala "câmera" ou "galeria" pra tentar de novo, ou "cancelar".');
    if(_estadoEdicaoProdutoVoz) _estadoEdicaoProdutoVoz.etapa = 'foto_jeito';
  }
}

async function _salvarFotoProdutoVozV(p, url){
  const destino = (_estadoEdicaoProdutoVoz && _estadoEdicaoProdutoVoz.destino) || 'principal';
  const mudanca = destino === 'extra'
    ? { midias_extra: [...(p.midias_extra || []), { tipo: 'foto', url }] }
    : { foto: url };
  const { error } = await supabaseClientV.from('produtos').update(mudanca).eq('id', p.id);
  _estadoEdicaoProdutoVoz = null;
  if(error){ console.error(error); falarVozVitrine('Não consegui salvar a foto. Tenta de novo.'); return; }
  falarVozVitrine(destino === 'extra' ? 'Pronto, adicionei mais uma foto no ' + p.nome + '.' : 'Pronto, a foto do ' + p.nome + ' foi trocada.');
  loadProdutos();
}

let _estadoCadastroProdutoVoz = null;
// formato: { etapa: 'empresa' | 'nome' | 'preco' | 'categoria' | 'confirmar' }

function extrairValorMonetarioDaFala(texto){
  // O Chrome geralmente já transcreve número falado como dígito (ex: "vinte
  // e cinco reais" vira "25 reais" no texto reconhecido) — procura primeiro
  // um número com casas decimais, depois um número inteiro
  const comDecimal = texto.match(/(\d+)[.,](\d{1,2})/);
  if(comDecimal) return parseFloat(`${comDecimal[1]}.${comDecimal[2]}`);

  const inteiro = texto.match(/\d+/);
  if(inteiro) return parseFloat(inteiro[0]);

  return null;
}

function iniciarCadastroProdutoPorVoz(){
  if(!currentUserV){ falarVozVitrine('Você precisa estar logado.'); return; }

  fecharFormProduto(); // garante um formulário limpo, sem dados de edição anterior
  const selectEmpresa = document.getElementById('p-profissional');
  abrirFormProduto();

  if(selectEmpresa.options.length === 1){
    _estadoCadastroProdutoVoz = { etapa: 'nome' };
    falarVozVitrine(`Vamos cadastrar um produto pra ${selectEmpresa.options[0].text}. Qual o nome do produto?`);
  } else if(selectEmpresa.options.length > 1){
    _estadoCadastroProdutoVoz = { etapa: 'empresa' };
    const nomes = Array.from(selectEmpresa.options).map(o => o.text).join(', ');
    falarVozVitrine(`Você tem mais de uma empresa: ${nomes}. Pra qual delas é o produto?`);
  } else {
    falarVozVitrine('Você ainda não tem uma empresa com Pacote Vendas cadastrada.');
  }
}

async function processarEtapaCadastroProdutoVoz(transcricao){
  const estado = _estadoCadastroProdutoVoz;
  const selectEmpresa = document.getElementById('p-profissional');
  // Corrigindo um campo só: responde aquela pergunta e volta pro resumo
  if(estado.corrigindo && estado.etapa !== 'confirmar' && !estado._voltandoResumo){
    const etapaAntes = estado.etapa;
    const falarOriginal = falarVozVitrine;
    let perguntaSeguinte = null;
    estado._voltandoResumo = true;
    try{
      falarVozVitrine = (txt) => { perguntaSeguinte = txt; }; // segura a próxima pergunta
      await processarEtapaCadastroProdutoVoz(transcricao);
    } finally {
      falarVozVitrine = falarOriginal;
      estado._voltandoResumo = false;
    }
    // Ainda na mesma etapa (resposta não entendida) ou escolheu a medida
    // (precisa do tamanho): fala a pergunta normal
    if(estado.etapa === etapaAntes || etapaAntes === 'medida'){ falarVozVitrine(perguntaSeguinte || 'Pode repetir?'); return; }
    estado.corrigindo = false;
    estado.etapa = 'confirmar';
    falarVozVitrine(_resumoCadastroProdutoVozV() + ' Agora tá certo? Fala "sim" pra salvar, ou "corrigir" e o campo.');
    return;
  }

  if(estado.etapa === 'empresa'){
    const opcaoEncontrada = Array.from(selectEmpresa.options).find(o => normalizarTextoV(o.text).includes(normalizarTextoV(transcricao)) || normalizarTextoV(transcricao).includes(normalizarTextoV(o.text)));
    if(!opcaoEncontrada){
      falarVozVitrine('Não achei essa empresa na sua lista. Fala o nome de novo.');
      return;
    }
    selectEmpresa.value = opcaoEncontrada.value;
    estado.etapa = 'nome';
    falarVozVitrine('Certo. Qual o nome do produto?');
    return;
  }

  if(estado.etapa === 'nome'){
    document.getElementById('p-nome').value = transcricao.trim();
    estado.etapa = 'preco';
    falarVozVitrine('Qual o valor? Fala tipo "vinte e cinco reais".');
    return;
  }

  if(estado.etapa === 'preco'){
    const textoNorm = normalizarTextoV(transcricao);
    if(textoNorm.includes('sem preco') || textoNorm.includes('nao tem preco') || textoNorm.includes('pular')){
      estado.etapa = 'categoria';
      falarVozVitrine('Sem problema. Qual a categoria? Tipo bebidas, alimentos... ou fala "pular".');
      return;
    }

    const valor = extrairValorMonetarioDaFala(transcricao);
    if(valor === null){
      falarVozVitrine('Não entendi o valor. Fala de novo, tipo "vinte e cinco reais", ou "sem preço" pra pular.');
      return;
    }

    document.getElementById('p-preco').value = valor.toFixed(2).replace('.', ',');
    estado.etapa = 'categoria';
    falarVozVitrine(`Valor de ${valor.toFixed(2).replace('.', ',')} reais. Qual a categoria? Tipo bebidas, alimentos... ou fala "pular".`);
    return;
  }

  if(estado.etapa === 'categoria'){
    if(!_pulouCampoV(transcricao)) document.getElementById('p-categoria').value = transcricao.trim();
    estado.etapa = 'descricao';
    falarVozVitrine('Agora uma descrição curta do produto, tipo "bolo de chocolate com cobertura", ou fala "pular".');
    return;
  }

  if(estado.etapa === 'descricao'){
    if(!_pulouCampoV(transcricao)){
      let d = transcricao.trim();
      d = d.charAt(0).toUpperCase() + d.slice(1);
      document.getElementById('p-descricao').value = d;
    }
    estado.etapa = 'marca';
    falarVozVitrine('Tem marca? Fala a marca, "marca própria", ou "pular".');
    return;
  }

  if(estado.etapa === 'marca'){
    if(!_pulouCampoV(transcricao)) document.getElementById('p-marca').value = transcricao.trim().replace(/^(a marca e|a marca é|marca|e|é)\s+/i, '');
    estado.etapa = 'medida';
    falarVozVitrine('Vende por unidade, por quilo, ou por litro?');
    return;
  }

  if(estado.etapa === 'medida'){
    const t = normalizarTextoV(transcricao);
    let medida = null;
    if(/\b(quilo|quilos|kilo|kilos|kg|peso|grama|gramas)\b/.test(t)) medida = 'peso';
    else if(/\b(litro|litros|ml|mililitro|mililitros)\b/.test(t)) medida = 'litro';
    else if(/\b(unidade|unidades|unitario|peca|pecas|cada|pacote|caixa|pular)\b/.test(t) || _pulouCampoV(transcricao)) medida = 'unidade';
    if(!medida){ falarVozVitrine('Fala "unidade", "quilo" ou "litro".'); return; }
    document.getElementById('p-unidade-medida').value = medida;
    try{ document.getElementById('p-unidade-medida').dispatchEvent(new Event('change', { bubbles: true })); } catch(e){}
    estado.etapa = 'tamanho';
    falarVozVitrine(medida === 'peso' ? 'Quantos quilos vem em cada um? Tipo "1", "meio" ou "2 e meio". Ou "pular" se é 1.'
      : medida === 'litro' ? 'Quantos litros vem em cada um? Tipo "2" ou "meio". Ou "pular" se é 1.'
      : 'Quantas unidades vem em cada um que você vende? Tipo um pacote com 12. Fala "1" ou "pular" se é uma só.');
    return;
  }

  if(estado.etapa === 'tamanho'){
    if(!_pulouCampoV(transcricao)){
      const n = _numeroFaladoQtdV(transcricao);
      if(n === null || !(n > 0)){ falarVozVitrine('Não entendi o número. Fala tipo "2", "meio", ou "pular".'); return; }
      // "500 gramas" / "350 ml": converte pra quilo/litro
      const t = normalizarTextoV(transcricao);
      const valor = /\b(grama|gramas|g|ml|mililitro|mililitros)\b/.test(t) && n >= 10 ? n / 1000 : n;
      document.getElementById('p-quantidade').value = String(Math.round(valor * 1000) / 1000);
    } else {
      document.getElementById('p-quantidade').value = '1';
    }
    estado.etapa = 'estoque';
    falarVozVitrine('Quantos você tem em estoque agora? Fala o número, ou "pular" pra não controlar estoque.');
    return;
  }

  if(estado.etapa === 'estoque'){
    if(!_pulouCampoV(transcricao)){
      const n = _numeroFaladoQtdV(transcricao);
      if(n === null || n < 0){ falarVozVitrine('Não entendi. Fala só o número, tipo "20", ou "pular".'); return; }
      document.getElementById('p-estoque').value = String(Math.round(n));
    }
    estado.etapa = 'confirmar';
    falarVozVitrine(_resumoCadastroProdutoVozV() + ' Tá certo? Fala "sim" pra salvar, "corrigir" e o campo pra mudar, tipo "corrigir preço", ou "cancelar".');
    return;
  }

  if(estado.etapa === 'confirmar'){
    const textoNorm = normalizarTextoV(transcricao);
    // "corrigir preço" / "mudar a descrição" — volta só naquela pergunta
    const mCorrigir = textoNorm.match(/\b(corrigir|corrige|mudar|muda|trocar|troca|alterar|arrumar)\b.*\b(nome|preco|valor|categoria|descricao|marca|medida|unidade|quilo|litro|tamanho|embalagem|estoque)\b/);
    if(mCorrigir){
      const campo = { nome: 'nome', preco: 'preco', valor: 'preco', categoria: 'categoria', descricao: 'descricao', marca: 'marca', medida: 'medida', unidade: 'medida', quilo: 'medida', litro: 'medida', tamanho: 'tamanho', embalagem: 'tamanho', estoque: 'estoque' }[mCorrigir[2]];
      estado.etapa = campo;
      estado.corrigindo = true;
      const perguntas = { nome: 'Qual o nome do produto?', preco: 'Qual o valor?', categoria: 'Qual a categoria?', descricao: 'Qual a descrição?', marca: 'Qual a marca?', medida: 'Vende por unidade, por quilo, ou por litro?', tamanho: 'Quanto vem em cada um?', estoque: 'Quantos tem em estoque?' };
      falarVozVitrine(perguntas[campo]);
      return;
    }
    if(pareceSimV(textoNorm) || textoNorm.includes('confirma') || textoNorm.includes('salvar') || textoNorm.includes('pode')){
      _estadoCadastroProdutoVoz = null;
      window._cadastroProdutoVozFotoDepoisV = true; // depois de salvar, pergunta da foto
      falarVozVitrine('Salvando produto...');
      document.getElementById('produto-form').requestSubmit();
    } else if(/\b(nao|cancelar|cancela)\b/.test(textoNorm)){
      _estadoCadastroProdutoVoz = null;
      falarVozVitrine('Cadastro cancelado.');
      fecharFormProduto();
    } else {
      falarVozVitrine('Fala "sim" pra salvar, "corrigir" e o campo, tipo "corrigir preço", ou "cancelar".');
    }
    return;
  }
}

// Respondeu "pular", "não tem", "sem"... (campo opcional fica em branco)
function _pulouCampoV(transcricao){
  const t = normalizarTextoV(transcricao).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(pular|pula|pulo|proximo|nao tem|nao|nenhum|nenhuma|sem|sem marca|sem descricao|deixa em branco|em branco|nada|tanto faz)$/.test(t) || /^pul/.test(t);
}

// Número falado pra quantidade: "20", "2,5", "dois", "meio", "2 e meio"
function _numeroFaladoQtdV(transcricao){
  const t = normalizarTextoV(transcricao).replace(/[^a-z0-9,. ]/g, ' ').replace(/\s+/g, ' ').trim();
  const PAL = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cem: 100, duzentos: 200, trezentos: 300, quinhentos: 500, mil: 1000 };
  const meio = /\be meio\b|\be meia\b/.test(t) ? 0.5 : 0;
  const dec = t.match(/(\d+)[.,](\d+)/);
  if(dec) return parseFloat(dec[1] + '.' + dec[2]) + meio;
  const int = t.match(/\d+/);
  if(int) return parseFloat(int[0]) + meio;
  if(/^(meio|meia)\b/.test(t)) return 0.5;
  let soma = 0, achou = false;
  t.split(' ').forEach(w => { if(PAL[w] !== undefined){ soma += PAL[w]; achou = true; } });
  return achou ? soma + meio : null;
}

function _resumoCadastroProdutoVozV(){
  const v = id => (document.getElementById(id) || {}).value || '';
  const medida = v('p-unidade-medida');
  const qtd = v('p-quantidade') || '1';
  const tamanho = medida === 'peso' ? qtd.replace('.', ',') + ' quilo' + (parseFloat(qtd) === 1 ? '' : 's')
    : medida === 'litro' ? qtd.replace('.', ',') + ' litro' + (parseFloat(qtd) === 1 ? '' : 's')
    : (parseFloat(qtd) > 1 ? 'pacote com ' + qtd : 'por unidade');
  return 'Produto: ' + v('p-nome') + '.'
    + (v('p-preco') ? ' Valor: ' + v('p-preco') + ' reais.' : ' Sem valor.')
    + (v('p-categoria') ? ' Categoria: ' + v('p-categoria') + '.' : '')
    + (v('p-descricao') ? ' Descrição: ' + v('p-descricao') + '.' : '')
    + (v('p-marca') ? ' Marca: ' + v('p-marca') + '.' : '')
    + ' Vende ' + tamanho + '.'
    + (v('p-estoque') ? ' Estoque: ' + v('p-estoque') + '.' : ' Sem controle de estoque.');
}

let _estadoFinalizacaoVoz = null;
// formato: { etapa: 'retirada_entrega' | 'endereco' | 'pin' | 'cvv', profissionalId, itensPayload, subtotal, taxaEntrega, enderecoEntrega, latitudeEntrega, longitudeEntrega }

// ---------- RETOMAR A FINALIZAÇÃO DE ONDE PAROU ----------
// Antes, qualquer erro (ou um "sim" mal entendido) jogava o pedido fora e
// falar "finalizar" de novo recomeçava tudo (itens, entrega, endereço,
// pagamento). Agora o andamento fica guardado no aparelho por 20 minutos:
// falar "finalizar" (ou "continuar") volta pra etapa onde parou, desde que
// o carrinho daquela loja não tenha mudado.
const _CHAVE_FINALIZACAO_GUARDADA_V = 'guiazap_finalizacao_voz';

function _assinaturaCarrinhoV(profissionalId){
  return carrinhoV.filter(i => i.profissionalId === profissionalId)
    .map(i => i.chaveItem + 'x' + i.quantidade).sort().join('|');
}

function guardarFinalizacaoV(){
  if(!_estadoFinalizacaoVoz) return;
  try{
    localStorage.setItem(_CHAVE_FINALIZACAO_GUARDADA_V, JSON.stringify({
      estado: _estadoFinalizacaoVoz,
      quando: Date.now(),
      assinatura: _assinaturaCarrinhoV(_estadoFinalizacaoVoz.profissionalId)
    }));
  } catch(e){}
}

function esquecerFinalizacaoV(){
  try{ localStorage.removeItem(_CHAVE_FINALIZACAO_GUARDADA_V); } catch(e){}
}

function _finalizacaoGuardadaValidaV(){
  try{
    const salvo = JSON.parse(localStorage.getItem(_CHAVE_FINALIZACAO_GUARDADA_V) || 'null');
    if(!salvo || !salvo.estado || !salvo.estado.etapa) return null;
    if(Date.now() - salvo.quando > 20 * 60 * 1000) return null;
    if(_assinaturaCarrinhoV(salvo.estado.profissionalId) !== salvo.assinatura) return null;
    return salvo.estado;
  } catch(e){ return null; }
}

// Repete a pergunta da etapa atual (usado ao retomar)
function perguntarEtapaAtualV(prefixo){
  const estado = _estadoFinalizacaoVoz;
  const p = prefixo ? prefixo + ' ' : '';
  const total = ((estado.subtotal || 0) + (estado.taxaEntrega || 0)).toFixed(2).replace('.', ',');
  switch(estado.etapa){
    case 'confirmar_itens': {
      const itens = (estado.itensPayload || []).map(i => `${i.quantidade || 1} ${i.nome}`).join(', ');
      falarVozVitrine(`${p}Vou fechar: ${itens}. Tá certo? Fala "sim", ou a quantidade certa.`); break;
    }
    case 'retirada_entrega': falarVozVitrine(`${p}Você quer retirar no local, ou receber em casa?`); break;
    case 'como_endereco': falarVozVitrine(`${p}Pra onde entrega? Fala "localização atual", "endereço salvo" ou "outro endereço".`); break;
    case 'endereco': falarVozVitrine(`${p}Fala o endereço completo de entrega: rua, número, bairro e cidade.`); break;
    case 'forma_pagamento': perguntarFormaPagamentoV(p.trim()); break;
    case 'confirmar_sem_cartao': falarVozVitrine(`${p}Total de ${total} reais. Confirma o pedido? Fala "sim" ou "cancelar".`); break;
    case 'pin': falarVozVitrine(`${p}Fala seu PIN de voz pra confirmar.`); break;
    case 'cvv': falarVozVitrine(`${p}Fala o código de segurança, o CVV do cartão salvo.`); break;
    default: falarVozVitrine(`${p}Fala "finalizar" pra continuar.`);
  }
}

// "sim" é muito confundido pelo reconhecimento de voz ("sem", "assim",
// "si"...) — aceita vários jeitos de concordar. "não" sempre vence.
function pareceSimV(t){
  const texto = ' ' + (t || '').replace(/[.,!?]/g, ' ') + ' ';
  if(/\s(nao|não|cancelar|cancela)\s/.test(texto)) return false;
  return /\s(sim|sem|si|assim|isso|claro|confirmo|confirma|confirmar|pode|quero|ok|okay|beleza|certo|correto|positivo|fechado|fecha|manda|bora|finaliza|finalizar|uhum|aham|ta|tá|exato|perfeito)\s/.test(texto);
}

// Carrinho com produtos de mais de uma loja: pergunta qual fechar primeiro
// (antes mandava finalizar tocando na tela — sem saída pra quem não enxerga)
let _escolhendoEmpresaFinalizarV = null;
function _empresasDoCarrinhoV(){
  const mapa = {};
  carrinhoV.forEach(i => {
    const m = mapa[i.profissionalId] = mapa[i.profissionalId] || { id: i.profissionalId, nome: i.empresaNome || 'Empresa', itens: 0, total: 0 };
    m.itens += (i.quantidade || 1);
    m.total += precoTextoParaNumeroV(i.preco) * (i.quantidade || 1);
  });
  return Object.values(mapa);
}
// ---------- TIRAR DO CARRINHO POR VOZ ----------
// "tira o bolo", "não quero mais a coca", "tira tudo da Irmãos Bocozão",
// "limpar o carrinho", "excluir produtos do carrinho" (aí ele lista e pergunta)
let _estadoExcluirCarrinhoV = null;
function _parecidoV(a, b){
  const som = w => w.replace(/h/g, '').replace(/[sz]/g, 's').replace(/(.)\1+/g, '$1').replace(/e/g, 'i').replace(/o/g, 'u');
  a = som(a.replace(/ /g, '')); b = som(b.replace(/ /g, ''));
  if(!a || !b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for(let j = 1; j <= b.length; j++) d[0][j] = j;
  for(let i = 1; i <= a.length; i++) for(let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}
function _lojaDoCarrinhoNaFalaV(t){
  const lojas = _empresasDoCarrinhoV();
  const m = t.match(/\b(?:da|do|de) (?:loja |empresa )?(.+)$/);
  const trecho = m ? m[1] : t;
  let melhor = null, nota = 0;
  lojas.forEach(l => {
    const n = _limparFalaV(l.nome);
    const p = trecho.includes(n) ? 1 : _parecidoV(trecho, n);
    if(p > nota){ nota = p; melhor = l; }
  });
  return nota >= 0.72 ? melhor : null;
}
function _resumoCarrinhoFaladoV(){
  if(!carrinhoV.length) return 'O carrinho ficou vazio.';
  const lojas = _empresasDoCarrinhoV();
  return 'Ficou no carrinho: ' + carrinhoV.map(i => i.quantidade + ' ' + i.nome).join(', ') + (lojas.length > 1 ? ', de ' + lojas.length + ' lojas' : '') + '. Total ' + _totalCarrinhoTextoV() + ' reais.';
}
function _depoisDeTirarDoCarrinhoV(fala){
  salvarCarrinhoV();
  renderCarrinho();
  if(typeof atualizarBadgeCarrinho === 'function') atualizarBadgeCarrinho();
  // Estava fechando o pedido de uma loja que mudou: recomeça o fechamento
  let extra = '';
  if(_estadoFinalizacaoVoz){
    const loja = _estadoFinalizacaoVoz.profissionalId;
    _estadoFinalizacaoVoz = null;
    extra = carrinhoV.some(i => i.profissionalId === loja) ? ' Pra fechar o pedido de novo, fala "finalizar".' : '';
  }
  _escolhendoEmpresaFinalizarV = null;
  falarVozVitrine(fala + ' ' + _resumoCarrinhoFaladoV() + extra);
}
function tratarExcluirCarrinhoPorVozV(transcricao){
  const t = _limparFalaV(transcricao);
  const est = _estadoExcluirCarrinhoV;
  if(est){
    if(/^(nao|cancelar|cancela|deixa|deixa pra la|esquece)\b/.test(t)){ _estadoExcluirCarrinhoV = null; falarVozVitrine('Tá bom, não tirei nada.'); return true; }
    if(est.tipo === 'tudo' && /^(sim|pode|isso|ok|confirmo|tira|quero)\b/.test(t)){
      _estadoExcluirCarrinhoV = null;
      const n = carrinhoV.length;
      carrinhoV = [];
      _depoisDeTirarDoCarrinhoV('Pronto, tirei os ' + n + ' produtos.');
      return true;
    }
    if(est.tipo === 'loja' && /^(sim|pode|isso|ok|confirmo|tira|quero)\b/.test(t)){
      _estadoExcluirCarrinhoV = null;
      carrinhoV = carrinhoV.filter(i => i.profissionalId !== est.loja.id);
      _depoisDeTirarDoCarrinhoV('Pronto, tirei tudo da ' + est.loja.nome + '.');
      return true;
    }
    if(est.tipo === 'escolher'){
      const ord = { um: 1, uma: 1, primeiro: 1, primeira: 1, dois: 2, duas: 2, segundo: 2, segunda: 2, tres: 3, terceiro: 3, terceira: 3, quatro: 4, quarto: 4, quarta: 4, cinco: 5, quinto: 5, quinta: 5, seis: 6, sexto: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
      const mNum = t.match(/^(?:o |a |numero |item )?(\d{1,2}|\w+)$/);
      const n = mNum ? (/^\d+$/.test(mNum[1]) ? Number(mNum[1]) : ord[mNum[1]]) : null;
      if(n && est.itens[n - 1]){
        _estadoExcluirCarrinhoV = null;
        const alvo = est.itens[n - 1];
        carrinhoV = carrinhoV.filter(i => i.chaveItem !== alvo.chaveItem);
        _depoisDeTirarDoCarrinhoV('Tirei ' + alvo.nome + '.');
        return true;
      }
      if(/^(tudo|todos|tira tudo|limpar|esvaziar)/.test(t)){
        _estadoExcluirCarrinhoV = { tipo: 'tudo' };
        falarVozVitrine('Tirar todos os ' + carrinhoV.length + ' produtos do carrinho? Fala "sim" ou "não".');
        return true;
      }
      _estadoExcluirCarrinhoV = null; // falou um nome: segue abaixo como pedido novo
      return tratarExcluirCarrinhoPorVozV('tirar ' + t);
    }
    _estadoExcluirCarrinhoV = null;
  }

  const pedeTirar = /\b(excluir|exclui|exclua|remover|remove|remova|tirar|tira|tire|apagar|apaga|retirar|retira|deletar|cancelar o|cancela o|cancela a|cancelar a)\b/.test(t)
    || /\b(nao quero mais|me arrependi|arrependi|desisti d)/.test(t)
    || /\b(limpar|limpa|esvaziar|esvazia|zerar|zera) (o |meu )?carrinho\b/.test(t);
  if(!pedeTirar) return false;
  // "tira um bolo" = diminuir uma unidade (já tratado no ajuste de quantidade)
  if(/\b(tira|tirar|tire|remove|remover) (um|uma|1) (?!da\b|do\b|de\b)/.test(t) && !/\b(todo|tudo|carrinho)\b/.test(t)) return false;
  const falaCarrinho = /\bcarrinho\b/.test(t);
  if(!carrinhoV.length){
    if(falaCarrinho){ falarVozVitrine('Seu carrinho já está vazio.'); return true; }
    return false;
  }
  // Tudo
  if(/\b(limpar|limpa|esvaziar|esvazia|zerar|zera)\b/.test(t) || /\b(tudo|todos os produtos|todo o carrinho|todas as coisas)\b/.test(t) && !/\b(da|do|de) (loja|empresa)\b/.test(t) && !_lojaDoCarrinhoNaFalaV(t)){
    _estadoExcluirCarrinhoV = { tipo: 'tudo' };
    falarVozVitrine('Tirar todos os ' + carrinhoV.length + ' produtos do carrinho' + (_empresasDoCarrinhoV().length > 1 ? ', de ' + _empresasDoCarrinhoV().length + ' lojas' : '') + '? Fala "sim" ou "não".');
    return true;
  }
  // Tudo de uma loja
  const loja = _lojaDoCarrinhoNaFalaV(t);
  if(loja && (/\b(tudo|todos|os produtos|as coisas|pedido)\b/.test(t) || /\b(da|do|de) (loja|empresa)\b/.test(t))){
    _estadoExcluirCarrinhoV = { tipo: 'loja', loja };
    falarVozVitrine('Tirar ' + (loja.itens === 1 ? 'o item' : 'os ' + loja.itens + ' itens') + ' da ' + loja.nome + ', de ' + loja.total.toFixed(2).replace('.', ',') + ' reais? Fala "sim" ou "não".');
    return true;
  }
  // Um produto pelo nome
  const resto = t.replace(/\b(excluir|exclui|exclua|remover|remove|remova|tirar|tira|tire|apagar|apaga|retirar|retira|deletar|cancelar|cancela|nao quero mais|me arrependi|arrependi|desisti|quero|eu|o|a|os|as|do|da|dos|das|de|carrinho|meu|produto|produtos|esse|essa|isso|por favor|todo|toda)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const achados = resto ? (_itensDoCarrinhoPorNomeV(resto) || []) : [];
  if(achados.length === 1){
    carrinhoV = carrinhoV.filter(i => i.chaveItem !== achados[0].chaveItem);
    _depoisDeTirarDoCarrinhoV('Tirei ' + achados[0].nome + (achados[0].empresaNome ? ', da ' + achados[0].empresaNome : '') + '.');
    return true;
  }
  if(achados.length > 1 || (!resto && falaCarrinho) || (resto && !achados.length && falaCarrinho)){
    const itens = achados.length > 1 ? achados : carrinhoV.slice();
    _estadoExcluirCarrinhoV = { tipo: 'escolher', itens };
    falarVozVitrine((achados.length > 1 ? 'Tem mais de um: ' : 'O que você quer tirar? No carrinho tem: ') + itens.slice(0, 8).map((i, n) => (n + 1) + ', ' + i.quantidade + ' ' + i.nome + (i.empresaNome && _empresasDoCarrinhoV().length > 1 ? ' da ' + i.empresaNome : '')).join('; ') + '. Fala o número, o nome' + (_empresasDoCarrinhoV().length > 1 ? ', "tudo da" e o nome da loja,' : '') + ' ou "tudo".');
    return true;
  }
  return false; // "tirar foto", "tira a dúvida"... não é do carrinho
}

function tratarEscolhaEmpresaFinalizarV(transcricao){
  const lista = _escolhendoEmpresaFinalizarV;
  if(!lista) return false;
  const t = _limparFalaV(transcricao);
  if(/^(cancelar|cancela|deixa|depois|nao)$/.test(t)){ _escolhendoEmpresaFinalizarV = null; falarVozVitrine('Tudo bem, o carrinho continua do jeito que está.'); return true; }
  const ord = { um: 1, uma: 1, primeiro: 1, primeira: 1, dois: 2, duas: 2, segundo: 2, segunda: 2, tres: 3, terceiro: 3, terceira: 3, quatro: 4, quarto: 4 };
  const d = t.match(/\b(\d)\b/);
  let n = d ? parseInt(d[1], 10) : null;
  if(!n) for(const w of t.split(' ')){ if(ord[w]){ n = ord[w]; break; } }
  const emp = (n && lista[n - 1]) || lista.find(e => { const nome = _limparFalaV(e.nome); return t.includes(nome) || nome.split(' ').filter(w => w.length > 3).some(w => t.includes(w)); });
  if(!emp){
    if(/finaliz|fechar|pagar/.test(t)) return false;
    _escolhendoEmpresaFinalizarV = null;
    return false; // falou outra coisa — deixa o resto entender
  }
  _escolhendoEmpresaFinalizarV = null;
  dispararFinalizarPorVoz(emp.id);
  return true;
}

async function dispararFinalizarPorVoz(profissionalEscolhido){
  // Tinha um pedido pela metade (carrinho igual)? Volta de onde parou
  if(!_estadoFinalizacaoVoz){
    const guardado = _finalizacaoGuardadaValidaV();
    if(guardado){
      _estadoFinalizacaoVoz = guardado;
      perguntarEtapaAtualV('Voltando pro seu pedido de onde parou.');
      return;
    }
  } else {
    perguntarEtapaAtualV('Seu pedido já está em andamento.');
    return;
  }
  if(carrinhoV.length === 0){
    falarVozVitrine('Seu carrinho está vazio, não tem o que finalizar.');
    return;
  }

  const profissionaisNoCarrinho = [...new Set(carrinhoV.map(i => i.profissionalId))];
  if(profissionaisNoCarrinho.length > 1 && !(profissionalEscolhido && profissionaisNoCarrinho.includes(profissionalEscolhido))){
    abrirCarrinho();
    const empresas = _empresasDoCarrinhoV();
    _escolhendoEmpresaFinalizarV = empresas;
    falarVozVitrine('Seu carrinho tem produtos de ' + empresas.length + ' lojas, e cada loja é um pedido separado. ' + empresas.map((e, i) => (i + 1) + ': ' + e.nome + ', ' + e.itens + (e.itens === 1 ? ' item' : ' itens') + ', ' + e.total.toFixed(2).replace('.', ',') + ' reais').join('. ') + '. Qual você quer fechar primeiro? Fala o número ou o nome da loja.');
    return;
  }

  const profissionalId = profissionalEscolhido && profissionaisNoCarrinho.includes(profissionalEscolhido) ? profissionalEscolhido : profissionaisNoCarrinho[0];
  const itensDaEmpresa = carrinhoV.filter(i => i.profissionalId === profissionalId);
  const itensPayload = itensDaEmpresa.map(i => ({ id: i.produtoId, nome: i.nome, preco: i.preco, quantidade: i.quantidade || 1, variacao: (typeof i.variacao === 'string' ? i.variacao : undefined), adicionais: (Array.isArray(i.adicionais) ? i.adicionais : undefined), chave: i.chaveItem }));
  const subtotal = itensDaEmpresa.reduce((soma, i) => soma + precoTextoParaNumeroV(i.preco) * i.quantidade, 0);

  _estadoFinalizacaoVoz = { etapa: null, profissionalId, itensPayload, subtotal, taxaEntrega: 0, enderecoEntrega: null, latitudeEntrega: null, longitudeEntrega: null };

  const { data: config } = await supabaseClientV.from('atendimento_config').select('*').eq('profissional_id', profissionalId).maybeSingle();
  _estadoFinalizacaoVoz.fazEntrega = !!(config && config.faz_entrega);
  _estadoFinalizacaoVoz.config = config || {};

  // Antes de qualquer coisa, CONFIRMA o que vai ser comprado (quantidade
  // de cada item) — dá chance de corrigir ("só um bolo") antes de pagar
  const itensFalados = itensDaEmpresa.map(i => `${i.quantidade} ${i.nome}`).join(', ');
  _estadoFinalizacaoVoz.etapa = 'confirmar_itens';
  falarVozVitrine(`Vou fechar: ${itensFalados}. Total dos produtos: ${subtotal.toFixed(2).replace('.', ',')} reais. Tá certo? Fala "sim", ou diga a quantidade certa, por exemplo "só um".`);
}

// Continua a finalização depois que a pessoa confirmou os itens
async function seguirFinalizacaoDepoisDeConfirmarItensV(){
  const estado = _estadoFinalizacaoVoz;
  const subtotal = estado.subtotal;
  if(estado.fazEntrega){
    _estadoFinalizacaoVoz.etapa = 'retirada_entrega';
    falarVozVitrine('Você quer retirar no local, ou receber em casa?');
  } else {
    perguntarFormaPagamentoV(`Seu pedido é de ${subtotal.toFixed(2).replace('.', ',')} reais, retirada no local.`);
  }
}

// ---------- FORMA DE PAGAMENTO (voz) ----------
// Antes, pelo modo voz só dava pra pagar com cartão salvo. Agora:
//   Pix agora (link do Mercado Pago no Papo) — sempre disponível
//   Dinheiro / Pix / cartão na entrega ou na retirada — se a loja aceitar
//   Cartão salvo — se a pessoa tiver um
function _opcoesPagamentoV(){
  const estado = _estadoFinalizacaoVoz;
  const cfg = estado.config || {};
  const naHoraPode = !estado.enderecoEntrega || !!cfg.aceita_pagamento_entrega; // retirada: sempre pode pagar na hora
  return {
    pix: true,
    dinheiro: naHoraPode && cfg.aceita_dinheiro !== false,
    pix_entrega: naHoraPode && cfg.aceita_pix !== false,
    cartao_entrega: naHoraPode && cfg.aceita_cartao !== false,
    cartao_salvo: true
  };
}

function perguntarFormaPagamentoV(prefixo){
  const estado = _estadoFinalizacaoVoz;
  estado.etapa = 'forma_pagamento';
  const op = _opcoesPagamentoV();
  const quando = estado.enderecoEntrega ? 'na entrega' : 'na retirada';
  const partes = ['Pix'];
  if(op.dinheiro) partes.push('dinheiro');
  if(op.cartao_entrega) partes.push(`cartão ${quando}`);
  partes.push('ou cartão salvo');
  falarVozVitrine(`${prefixo ? prefixo + ' ' : ''}Como quer pagar? ${partes.join(', ')}?`);
}

function _lerFormaPagamentoV(t){
  const naHora = t.includes('entrega') || t.includes('retirada') || t.includes('retirar') || t.includes('na hora') || t.includes('maquininha') || t.includes('chegar');
  if(t.includes('dinheiro') || t.includes('especie') || t.includes('nota')) return 'dinheiro';
  if(t.includes('pix') || t.includes('pics') || t.includes('piques') || t.includes('picks')) return naHora ? 'pix_entrega' : 'pix';
  if(t.includes('cartao') || t.includes('credito') || t.includes('debito')){
    if(naHora) return 'cartao_entrega';
    return 'cartao_salvo';
  }
  return null;
}

async function processarFormaPagamentoV(transcricao){
  const estado = _estadoFinalizacaoVoz;
  const t = normalizarTextoV(transcricao);
  if(t.includes('cancelar')){
    _estadoFinalizacaoVoz = null;
    falarVozVitrine('Tudo bem, não finalizei o pedido.');
    return;
  }
  const forma = _lerFormaPagamentoV(t);
  const op = _opcoesPagamentoV();
  if(!forma){
    perguntarFormaPagamentoV('Não entendi.');
    return;
  }
  if(!op[forma]){
    perguntarFormaPagamentoV('Essa loja não aceita essa forma de pagamento.');
    return;
  }
  estado.formaPagamento = forma;
  const total = (estado.subtotal + (estado.taxaEntrega || 0)).toFixed(2).replace('.', ',');
  const nomes = { pix: 'Pix, pelo link', dinheiro: 'dinheiro', pix_entrega: 'Pix na hora', cartao_entrega: 'cartão na hora', cartao_salvo: 'cartão salvo' };
  if(forma === 'cartao_salvo'){
    // Cartão salvo cobra na hora — exige o PIN de voz
    estado.etapa = 'pin';
    falarVozVitrine(`Pagamento com cartão salvo, total de ${total} reais. Fala seu PIN de voz pra confirmar.`);
  } else {
    // Pix pelo link ou pagar na hora: nada é cobrado agora, então basta
    // confirmar com "sim" (não precisa de PIN nem de cartão)
    estado.etapa = 'confirmar_sem_cartao';
    falarVozVitrine(`Pagamento com ${nomes[forma]}, total de ${total} reais. Confirma o pedido? Fala "sim" ou "cancelar".`);
  }
}

// Depois do PIN certo, pra tudo que NÃO é cartão salvo
async function fecharPedidoSemCartaoV(){
  const estado = _estadoFinalizacaoVoz;
  document.getElementById('voz-vitrine-status').textContent = '🛒 Fechando o pedido...';
  try{
    const session = await pegarSessaoVitrineValida();
    const resp = await fetch('/.netlify/functions/criar-pedido-vitrine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') },
      body: JSON.stringify({
        profissionalId: estado.profissionalId,
        itens: estado.itensPayload,
        formaPagamento: estado.formaPagamento,
        enderecoEntrega: estado.enderecoEntrega,
        latitudeEntrega: estado.latitudeEntrega,
        longitudeEntrega: estado.longitudeEntrega
      })
    });
    const data = await resp.json().catch(() => ({}));
    if(!resp.ok || !data.ok){
      const motivoErro = data.erro || data.error || 'deu um erro no servidor';
      if(data.erro && data.erro.includes('pagamento na entrega')){
        perguntarFormaPagamentoV('Não deu: ' + motivoErro + '.');
      } else {
        // Mantém o pedido onde está — falar "sim" tenta de novo
        estado.etapa = 'confirmar_sem_cartao';
        falarVozVitrine('Não consegui fechar o pedido agora: ' + motivoErro + '. Seu pedido continua guardado. Fala "sim" pra tentar de novo, ou "cancelar".');
      }
      return;
    }

    // Tira do carrinho os itens dessa loja
    carrinhoV = carrinhoV.filter(i => i.profissionalId !== estado.profissionalId);
    salvarCarrinhoV();
    renderProdutos();
    const forma = estado.formaPagamento;
    _estadoFinalizacaoVoz = null;

    const totalTexto = Number(data.total || 0).toFixed(2).replace('.', ',');
    const codigo = String(data.codigoConfirmacao || '').split('').join(' ');
    // Ainda sobrou produto de outra loja no carrinho? Avisa pra fechar também
    const restantes = _empresasDoCarrinhoV();
    const avisoResto = restantes.length ? ' Ainda tem no carrinho: ' + restantes.map(e => e.nome + ', ' + e.total.toFixed(2).replace('.', ',') + ' reais').join('; ') + '. Fala "finalizar" pra fechar ' + (restantes.length === 1 ? 'esse também.' : 'os outros.') : '';
    if(forma === 'pix'){
      falarVozVitrine(`Pedido feito! Total de ${totalTexto} reais. Mandei o link de pagamento no Papo, a conversa com a loja. Abre ele e escolhe Pix. Fala "abrir papo" pra ir pra lá. Seu código de confirmação é ${codigo}.` + avisoResto);
    } else {
      falarVozVitrine(`Pedido feito! Total de ${totalTexto} reais, pagamento na hora. A loja vai confirmar pelo Papo. Seu código de confirmação é ${codigo}. Guarda ele pra informar quando receber.` + avisoResto);
    }
  } catch(e){
    console.error(e);
    estado.etapa = 'confirmar_sem_cartao';
    falarVozVitrine('Deu erro ao fechar o pedido. Seu pedido continua guardado. Fala "sim" pra tentar de novo, ou "cancelar".');
  }
}

async function processarEtapaFinalizacaoVoz(transcricao){
  await _processarEtapaFinalizacaoVozInterno(transcricao);
  // Depois de cada resposta: se o pedido continua em andamento, guarda o
  // ponto onde está; se terminou ou foi cancelado, esquece
  if(_estadoFinalizacaoVoz) guardarFinalizacaoV();
  else esquecerFinalizacaoV();
}

async function _processarEtapaFinalizacaoVozInterno(transcricao){
  const estado = _estadoFinalizacaoVoz;
  const textoNorm = normalizarTextoV(transcricao);

  if(estado.etapa === 'confirmar_itens'){
    // Continua na MESMA loja depois de mudar a quantidade — antes voltava pra
    // pergunta "qual loja?", e o "dois" da quantidade escolhia a loja 2
    const lojaAtualV = estado.profissionalId;
    const voltarMesmaLojaV = () => { if(carrinhoV.some(i => i.profissionalId === lojaAtualV)) setTimeout(() => dispararFinalizarPorVoz(lojaAtualV), 2500); };
    const ajuste = ajustarQuantidadePorVozV(textoNorm, lojaAtualV);
    if(ajuste){
      if(!ajuste.ok){ falarVozVitrine(ajuste.fala); return; }
      _estadoFinalizacaoVoz = null;
      if(carrinhoV.length === 0){ falarVozVitrine(ajuste.fala); return; }
      falarVozVitrine(ajuste.fala);
      voltarMesmaLojaV(); // confirma de novo, já com a quantidade nova
      return;
    }
    if(textoNorm.includes('cancelar') || textoNorm === 'nao' || textoNorm.includes('deixa pra la') || textoNorm.includes('esquece')){
      _estadoFinalizacaoVoz = null;
      falarVozVitrine('Tudo bem, não finalizei. Pode ajustar o carrinho falando, por exemplo, "só um bolo", e depois "finalizar".');
      return;
    }
    if(pareceSimV(textoNorm)){
      await seguirFinalizacaoDepoisDeConfirmarItensV();
      return;
    }
    // Falou só o número ("cinco", "5", "quero cinco", "são cinco bolos",
    // "coloca 3 unidades"): é a quantidade certa, igual a "só cinco"
    const tNum = textoNorm.replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^(?:(?:eu|quero|queria|vou querer|coloca|colocar|bota|botar|poe|pode ser|manda|mandar|sao|e|fica|ficar|deixa|deixar|com|na verdade|nao)\s+)+/, '');
    const mNum = tNum.match(/^(\S+)(?:\s+(.*))?$/);
    if(mNum && _numeroFaladoV(mNum[1])){
      const ajusteNum = ajustarQuantidadePorVozV('so ' + tNum, lojaAtualV);
      if(ajusteNum){
        if(!ajusteNum.ok){ falarVozVitrine(ajusteNum.fala); return; }
        _estadoFinalizacaoVoz = null;
        falarVozVitrine(ajusteNum.fala);
        voltarMesmaLojaV();
        return;
      }
    }
    falarVozVitrine('Não entendi. Fala "sim" pra continuar, a quantidade certa, por exemplo "cinco" ou "só um", ou "cancelar".');
    return;
  }

  if(estado.etapa === 'retirada_entrega'){
    const querEntrega = textoNorm.includes('entrega') || textoNorm.includes('casa') || textoNorm.includes('receber');
    const querRetirar = textoNorm.includes('retirar') || textoNorm.includes('retirada') || textoNorm.includes('local') || textoNorm.includes('buscar');

    if(querEntrega && !querRetirar){
      estado.etapa = 'como_endereco';
      const { data: { user } } = await supabaseClientV.auth.getUser();
      const { data: perfil } = await supabaseClientV.from('perfis_usuario').select('endereco_padrao_texto').eq('user_id', user.id).maybeSingle();
      estado.temEnderecoSalvo = !!(perfil && perfil.endereco_padrao_texto);
      if(estado.temEnderecoSalvo){
        falarVozVitrine('Pra onde entrega? Fala "localização atual" pra usar onde você está agora, "endereço salvo" pra mandar no endereço que já está cadastrado, ou "outro endereço" se estiver em um lugar e quiser mandar em outro. Aí você dita rua, número, bairro e cidade.');
      } else {
        falarVozVitrine('Pra onde entrega? Fala "localização atual" pra usar onde você está agora, ou "outro endereço" e dita rua, número, bairro e cidade. Assim dá pra estar num lugar e mandar a entrega em outro.');
      }
      return;
    }

    if(querRetirar && !querEntrega){
      perguntarFormaPagamentoV(`Beleza, retirada no local. Seu pedido é de ${estado.subtotal.toFixed(2).replace('.', ',')} reais.`);
      return;
    }

    falarVozVitrine('Não entendi. Fala "retirar" ou "entrega".');
    return;
  }

  if(estado.etapa === 'como_endereco'){
    const querGps = textoNorm.includes('localizacao') || textoNorm.includes('localização') || textoNorm.includes('gps') || textoNorm.includes('onde eu estou') || textoNorm.includes('onde estou') || (textoNorm.includes('atual') && (textoNorm.includes('local') || textoNorm.includes('aqui')));
    const querSalvo = textoNorm.includes('salvo') || textoNorm.includes('cadastrado') || textoNorm.includes('o de sempre') || textoNorm.includes('padrao') || textoNorm.includes('padrão');
    const querOutro = textoNorm.includes('outro') || textoNorm.includes('diferente') || textoNorm.includes('ditar') || textoNorm.includes('falar endereco') || textoNorm.includes('falar endereço');

    if(querGps && !querOutro){
      await usarLocalizacaoAtualNoFreteVoz();
      return;
    }
    if(querSalvo && !querOutro){
      const { data: { user } } = await supabaseClientV.auth.getUser();
      const { data: perfil } = await supabaseClientV.from('perfis_usuario').select('endereco_padrao_texto, endereco_padrao_latitude, endereco_padrao_longitude').eq('user_id', user.id).maybeSingle();
      if(perfil && perfil.endereco_padrao_texto){
        await calcularFreteEAvancarParaPin(perfil.endereco_padrao_texto, perfil.endereco_padrao_latitude, perfil.endereco_padrao_longitude);
      } else {
        estado.etapa = 'endereco';
        falarVozVitrine('Não achei endereço salvo. Fala o endereço completo: rua, número, bairro e cidade.');
      }
      return;
    }
    if(querOutro || (!querGps && !querSalvo && textoNorm.length > 12)){
      if(!querOutro && textoNorm.length > 12){
        document.getElementById('voz-vitrine-status').textContent = '📍 Calculando frete...';
        await calcularFreteEAvancarParaPin(transcricao, null, null);
        return;
      }
      estado.etapa = 'endereco';
      falarVozVitrine('Fala o endereço completo de entrega: rua, número, bairro e cidade.');
      return;
    }
    falarVozVitrine('Não entendi. Fala "localização atual", "endereço salvo" ou "outro endereço".');
    return;
  }

  if(estado.etapa === 'endereco'){
    document.getElementById('voz-vitrine-status').textContent = '📍 Calculando frete...';
    await calcularFreteEAvancarParaPin(transcricao, null, null);
    return;
  }

  if(estado.etapa === 'forma_pagamento'){
    await processarFormaPagamentoV(transcricao);
    return;
  }

  if(estado.etapa === 'confirmar_sem_cartao'){
    if(textoNorm.includes('cancelar') || textoNorm === 'nao'){
      _estadoFinalizacaoVoz = null;
      falarVozVitrine('Tudo bem, não finalizei o pedido.');
      return;
    }
    if(pareceSimV(textoNorm)){
      await fecharPedidoSemCartaoV();
      return;
    }
    const outraForma = _lerFormaPagamentoV(textoNorm);
    if(outraForma){ await processarFormaPagamentoV(transcricao); return; }
    falarVozVitrine('Fala "sim" pra confirmar o pedido, ou "cancelar".');
    return;
  }

  if(estado.etapa === 'pin'){
    await processarConfirmacaoPinVoz(transcricao);
    return;
  }

  if(estado.etapa === 'cvv'){
    await processarConfirmacaoCvvVoz(transcricao);
    return;
  }
}

function usarLocalizacaoAtualNoFreteVoz(){
  const estado = _estadoFinalizacaoVoz;
  if(!navigator.geolocation){
    estado.etapa = 'endereco';
    falarVozVitrine('Seu aparelho não tem GPS. Fala o endereço completo: rua, número, bairro e cidade.');
    return Promise.resolve();
  }
  falarVozVitrine('Pegando sua localização atual...');
  document.getElementById('voz-vitrine-status').textContent = '📍 Localização atual...';
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(async (pos) => {
      await calcularFreteEAvancarParaPin('localização atual', pos.coords.latitude, pos.coords.longitude);
      resolve();
    }, () => {
      estado.etapa = 'endereco';
      falarVozVitrine('Não consegui sua localização. Fala o endereço completo: rua, número, bairro e cidade.');
      resolve();
    }, { enableHighAccuracy: true, timeout: 12000 });
  });
}

async function calcularFreteEAvancarParaPin(endereco, latitude, longitude){
  const estado = _estadoFinalizacaoVoz;
  try{
    const resp = await fetch('/.netlify/functions/calcular-frete-carrinho', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profissionalId: estado.profissionalId, endereco, latitude, longitude })
    });
    const dados = await resp.json();

    if(!dados.encontrado){
      falarVozVitrine('Não consegui localizar esse endereço. Fala de novo, com rua, número, bairro e cidade.');
      estado.etapa = 'endereco';
      return;
    }

    estado.taxaEntrega = dados.valorFrete;
    estado.enderecoEntrega = endereco;
    estado.latitudeEntrega = dados.latitudeCliente;
    estado.longitudeEntrega = dados.longitudeCliente;

    const total = estado.subtotal + estado.taxaEntrega;
    perguntarFormaPagamentoV(`Frete de ${estado.taxaEntrega.toFixed(2).replace('.', ',')} reais. Total do pedido: ${total.toFixed(2).replace('.', ',')} reais.`);
  } catch(e){
    console.error(e);
    falarVozVitrine('Deu erro ao calcular o frete. Tenta de novo.');
    estado.etapa = 'endereco';
  }
}

async function processarConfirmacaoPinVoz(transcricao){
  const estado = _estadoFinalizacaoVoz;
  if(normalizarTextoV(transcricao).includes('cancelar')){
    _digitosParciaisV = { digitos: '', quando: 0, contexto: null };
  }
  const pinFalado = juntarDigitosFaladosV(transcricao, 'pin_pagamento', 4);
  if(pinFalado === null){
    // Veio só um pedaço (ex: "um dois") — espera o resto sem interromper
    document.getElementById('voz-vitrine-status').textContent = '🔐 Ouvindo o PIN... continua falando';
    return;
  }

  if(!pinFalado || pinFalado.length < 4){
    falarVozVitrine('Não entendi o PIN direito. Fala os números de novo, um por um.');
    return;
  }

  document.getElementById('voz-vitrine-status').textContent = '🔐 Conferindo PIN...';

  try{
    const { data: { session } } = await supabaseClientV.auth.getSession();
    const resp = await fetch('/.netlify/functions/verificar-pin-voz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ pin: pinFalado })
    });
    const data = await resp.json();

    if(data.motivo === 'sem_pin_cadastrado'){
      _estadoFinalizacaoVoz = null;
      falarVozVitrine('Você ainda não configurou um PIN de voz. Toca no botão de configurar PIN no painel de voz pra criar um, e depois tenta finalizar de novo.');
      return;
    }

    if(!data.valido){
      falarVozVitrine(data.mensagem || 'PIN incorreto. Fala de novo, com calma.');
      return;
    }

    // Pix ou pagar na hora: não precisa de cartão nem CVV
    if(estado.formaPagamento && estado.formaPagamento !== 'cartao_salvo'){
      await fecharPedidoSemCartaoV();
      return;
    }

    const { data: cartoes } = await supabaseClientV.from('cartoes_salvos_usuario').select('id').eq('user_id', currentUserV.id).limit(1);
    if(!cartoes || cartoes.length === 0){
      // Sem cartão salvo: em vez de desistir, oferece as outras formas
      estado.formaPagamento = null;
      perguntarFormaPagamentoV('PIN confirmado, mas você ainda não tem cartão salvo.');
      return;
    }

    estado.pin = pinFalado;
    estado.etapa = 'cvv';
    falarVozVitrine('PIN confirmado! Agora fala o código de segurança, o CVV, os 3 números de trás do cartão salvo.');
  } catch(e){
    console.error(e);
    falarVozVitrine('Deu um erro ao conferir o PIN. Tenta de novo.');
  }
}

async function processarConfirmacaoCvvVoz(transcricao){
  const estado = _estadoFinalizacaoVoz;
  const cvvFalado = juntarDigitosFaladosV(transcricao, 'cvv', 3);
  if(cvvFalado === null){
    document.getElementById('voz-vitrine-status').textContent = '💳 Ouvindo o CVV... continua falando';
    return;
  }

  if(!cvvFalado || cvvFalado.length < 3){
    falarVozVitrine('Não entendi o código de segurança. Fala os números do CVV de novo.');
    return;
  }

  document.getElementById('voz-vitrine-status').textContent = '💳 Processando pagamento...';
  falarVozVitrine('Processando seu pagamento, aguarde um instante.');

  try{
    const { data: { session } } = await supabaseClientV.auth.getSession();
    const resp = await fetch('/.netlify/functions/cobrar-cartao-salvo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({
        pin: estado.pin,
        cvv: cvvFalado,
        profissionalId: estado.profissionalId,
        itens: estado.itensPayload,
        subtotal: estado.subtotal,
        taxaEntrega: estado.taxaEntrega,
        enderecoEntrega: estado.enderecoEntrega,
        latitudeEntrega: estado.latitudeEntrega,
        longitudeEntrega: estado.longitudeEntrega
      })
    });
    const data = await resp.json();

    if(!resp.ok){
      if(data.semCartao){
        falarVozVitrine('Você ainda não tem um cartão salvo. Toca no botão de cadastrar cartão no painel de voz.');
      } else {
        // Cartão recusado ou erro: não perde o pedido — oferece as outras
        // formas de pagamento (Pix, dinheiro...)
        estado.formaPagamento = null;
        perguntarFormaPagamentoV(data.error || 'Não consegui processar o pagamento no cartão.');
        return;
      }
      _estadoFinalizacaoVoz = null;
      return;
    }

    // Sucesso! Limpa o carrinho dessa empresa
    carrinhoV = carrinhoV.filter(i => i.profissionalId !== estado.profissionalId);
    salvarCarrinhoV();
    renderProdutos();
    _estadoFinalizacaoVoz = null;

    falarVozVitrine(`Pagamento aprovado! Seu código de confirmação é ${data.codigoConfirmacao}. O pedido já foi enviado.`);
  } catch(e){
    console.error(e);
    estado.formaPagamento = null;
    perguntarFormaPagamentoV('Deu um erro ao processar o pagamento no cartão.');
  }
}

async function hashPinLocalVitrine(pin, userId){
  const data = new TextEncoder().encode(String(pin) + ':' + String(userId));
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function salvarPinLocalVitrine(pin){
  const uid = currentUserV && currentUserV.id;
  if(!uid) return false;
  const hash = await hashPinLocalVitrine(pin, uid);
  localStorage.setItem('guiazap_pin_hash_' + uid, hash);
  return true;
}

async function pinLocalConfereVitrine(pin){
  const uid = currentUserV && currentUserV.id;
  if(!uid) return false;
  const salvo = localStorage.getItem('guiazap_pin_hash_' + uid);
  if(!salvo) return false;
  const hash = await hashPinLocalVitrine(pin, uid);
  return hash === salvo;
}

function extrairDigitosDaFalaVitrine(texto){
  return extrairDigitosDaFala(texto);
}

function obterDeviceTokenPinV(){
  let token = localStorage.getItem('device_token_pin');
  if(!token){
    token = 'dev_' + Array.from(crypto.getRandomValues(new Uint8Array(20))).map(b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('device_token_pin', token);
  }
  return token;
}

async function salvarPinVozConfirmado(pin){
  await salvarPinLocalVitrine(pin);

  const session = await pegarSessaoVitrineValida();
  if(session && session.access_token){
    // Salva nos DOIS lugares com o mesmo PIN — assim funciona tanto pra
    // confirmar pagamento por voz quanto pra entrar rápido nesse aparelho
    const resultados = await Promise.allSettled([
      fetch('/.netlify/functions/definir-pin-voz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ pin, access_token: session.access_token })
      }),
      fetch('/.netlify/functions/definir-pin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ pin, deviceToken: obterDeviceTokenPinV() })
      })
    ]);

    const vozOk = resultados[0].status === 'fulfilled' && resultados[0].value.ok;
    const loginOk = resultados[1].status === 'fulfilled' && resultados[1].value.ok;

    if(vozOk){
      localStorage.setItem('pin_login_configurado_neste_aparelho', '1');
      falarVozVitrine(loginOk
        ? 'PIN configurado. Serve tanto pra pagar por voz quanto pra entrar mais rápido nesse aparelho.'
        : 'PIN de voz configurado. O PIN de login rápido não deu certo agora, mas o de voz já funciona.');
      return;
    }

    // Lê o TEXTO real do erro que veio do servidor, não só o objeto
    // Response cru (que sozinho não mostra a mensagem no console)
    let textoErroVoz = 'motivo desconhecido';
    if(resultados[0].status === 'fulfilled'){
      try{ textoErroVoz = await resultados[0].value.clone().text(); } catch(e){}
    } else {
      textoErroVoz = String(resultados[0].reason);
    }
    console.warn('PIN servidor — erro de definir-pin-voz:', textoErroVoz);
    // O salvamento no servidor falhou de verdade — avisa isso claramente
    // em vez de dizer só "salvo neste aparelho", que parece sucesso mas
    // esconde que o PIN não vai funcionar em outro lugar nem sobreviver
    // se o navegador limpar os dados salvos
    falarVozVitrine('Atenção: não consegui salvar o PIN no servidor agora. Ele está funcionando só neste aparelho por enquanto, mas pode ser perdido. Tenta cadastrar de novo daqui a pouco, ou me avisa se continuar acontecendo.');
    return;
  }
  falarVozVitrine('PIN salvo neste aparelho. Não consegui confirmar login pra checar a conexão com o servidor — se puder, tenta de novo mais tarde pra garantir que ficou salvo com segurança.');
}

let _estadoConfigurarPinVoz = null;

// A pessoa esqueceu o PIN de voz: não tem como mostrar o antigo (ele só
// fica guardado embaralhado), então começa direto a criação de um novo,
// sem perguntar "quer trocar?" — só dá pra fazer logado na própria conta
async function esqueciPinVozPorVoz(){
  if(!currentUserV){
    falarVozVitrine('Pra criar um PIN novo, primeiro entra na sua conta na página inicial. Depois fala "configurar PIN".');
    return;
  }
  limparEstadosConversaVoz();
  _estadoConfigurarPinVoz = { etapa: 'pedir_pin', primeiroPin: null };
  falarVozVitrine('Sem problema. O PIN antigo não dá pra ver, porque ele fica guardado embaralhado, mas vamos criar um novo agora. Fale de 4 a 6 números, por exemplo: um dois três quatro. Ou fala "cancelar".');
}

async function configurarPinVozPorVoz(){
  if(!currentUserV){
    alert('Entra na conta na página inicial antes de criar o PIN.');
    return;
  }

  limparEstadosConversaVoz();

  // Se o modo voz não estiver ativo ainda, liga ele — sem microfone
  // ouvindo, não tem como a pessoa FALAR o PIN
  if(!_vozVitrineAtiva){
    iniciarModoVozVitrine();
    await new Promise(r => setTimeout(r, 300));
  }

  const jaTemPin = !!localStorage.getItem('guiazap_pin_hash_' + currentUserV.id);

  if(jaTemPin){
    _estadoConfigurarPinVoz = { etapa: 'confirmar_trocar', primeiroPin: null };
    falarVozVitrine('Você já tem um PIN configurado. Quer trocar por um novo? Fala sim ou não.');
    return;
  }

  _estadoConfigurarPinVoz = { etapa: 'pedir_pin', primeiroPin: null };
  falarVozVitrine('Vamos configurar seu PIN de voz. Fale de 4 a 6 números, um de cada vez ou seguidos. Por exemplo: um dois três quatro.');
}

// Chamado pelo roteador principal de comandos de voz quando existe um
// cadastro de PIN em andamento — tem prioridade sobre os outros comandos
async function processarEtapaConfigurarPinVoz(transcricao){
  const estado = _estadoConfigurarPinVoz;
  if(!estado) return false;

  const textoNormCancelar = normalizarTextoV(transcricao);
  if(textoNormCancelar.includes('cancelar') || textoNormCancelar.includes('sair') || textoNormCancelar.includes('deixa pra la') || textoNormCancelar.includes('deixa pra lá') || textoNormCancelar.includes('esquece')){
    _estadoConfigurarPinVoz = null;
    falarVozVitrine('Ok, cancelado.');
    return true;
  }

  if(estado.etapa === 'confirmar_trocar'){
    const t = normalizarTextoV(transcricao);
    // "sem" entra aqui de propósito — o reconhecimento de voz confunde
    // "sim" com "sem" com bastante frequência (soam parecido), então
    // trata os dois como confirmação. Só "não"/"nao" de verdade recusa.
    const pareceNao = t === 'nao' || t === 'não' || t.includes('mantem') || t.includes('deixa como esta') || t.includes('deixa como está');
    if(!pareceNao){
      estado.etapa = 'pedir_pin';
      falarVozVitrine('Fale de 4 a 6 números pro novo PIN. Por exemplo: um dois três quatro.');
    } else {
      _estadoConfigurarPinVoz = null;
      falarVozVitrine('Tudo bem, mantendo o PIN atual.');
    }
    return true;
  }

  const _soPedacoPin = extrairDigitosDaFalaVitrine(transcricao);
  const digitos = _soPedacoPin ? juntarDigitosFaladosV(transcricao, 'configurar_pin_' + estado.etapa, 4) : '';
  if(digitos === null) return true; // veio só um pedaço — espera o resto

  if(!digitos){
    // Não achou NENHUM número na fala — provavelmente a pessoa mudou de
    // ideia e falou outro comando (tipo "cadastrar cartão"). Sai do fluxo
    // de PIN sozinho, sem travar esperando um número que não vai vir, e
    // deixa o roteador principal de comandos cuidar do que foi dito.
    _estadoConfigurarPinVoz = null;
    return false;
  }

  if(digitos.length < 4 || digitos.length > 6){
    falarVozVitrine('Não entendi um PIN válido. Fala de 4 a 6 números, tipo um dois três quatro.');
    return true;
  }

  if(estado.etapa === 'pedir_pin'){
    estado.primeiroPin = digitos;
    estado.etapa = 'confirmar_pin';
    falarVozVitrine('Repete o PIN de novo, pra confirmar.');
    return true;
  }

  if(estado.etapa === 'confirmar_pin'){
    if(digitos !== estado.primeiroPin){
      falarVozVitrine('Os números não bateram. Vamos começar de novo. Fala o PIN.');
      estado.etapa = 'pedir_pin';
      estado.primeiroPin = null;
      return true;
    }
    _estadoConfigurarPinVoz = null;
    await salvarPinVozConfirmado(digitos);
    return true;
  }

  return true;
}


atualizarBadgeCarrinho();

if(initSupabaseV()){
  initAuthV().then(loadProdutos);
}

if(localStorage.getItem('retomarModoVozAoCarregar') === '1' || (typeof modoVozPermanenteAtivo === 'function' && modoVozPermanenteAtivo())){
  localStorage.removeItem('retomarModoVozAoCarregar');
  setTimeout(() => iniciarModoVozVitrine(true), 800);
}

// Se a pessoa tinha ativado o modo somente voz (bloqueia toque) antes de
// recarregar a página ou fechar o navegador, o bloqueio PRECISA continuar
// valendo — senão, bastaria recarregar a página pra escapar da trava, o
// que anularia a própria ideia de segurança dela.
if(typeof modoSomenteVozSalvo === 'function' ? modoSomenteVozSalvo() : localStorage.getItem('modo_somente_voz_ativo_vitrine') === '1'){
  _modoSomenteVozAtivoVitrine = true;
  document.getElementById('overlay-modo-somente-voz-vitrine').style.display = 'block';
  if(!_vozVitrineAtiva){
    setTimeout(() => { if(!_vozVitrineAtiva) iniciarModoVozVitrine(false); }, 800);
  }
}

window.addEventListener('pagehide', function(){
  if(_vozVitrineAtiva){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
  }
});

// Mesma proteção contra "cache de voltar" (bfcache) do navegador que
// aplicamos no GuiaZap — evita o botão de voz ficar sem responder depois
// de usar o botão "voltar" do celular/navegador
window.addEventListener('pageshow', function(event){
  if(event.persisted){
    if(_vozVitrineReconhecimento){
      try{
        _vozVitrineReconhecimento.onresult = null;
        _vozVitrineReconhecimento.onend = null;
        _vozVitrineReconhecimento.onerror = null;
        _vozVitrineReconhecimento.abort();
      } catch(e){}
      _vozVitrineReconhecimento = null;
    }
    clearInterval(_vozVitrineVigia);
    _vozVitrineAtiva = false;
    const btn = document.getElementById('btn-modo-voz-vitrine');
    if(btn){
      btn.style.background = '#6b46c1';
      btn.setAttribute('aria-label', 'Ativar modo voz, comprar sem tocar na tela');
    }
    const painel = document.getElementById('painel-modo-voz-vitrine');
    if(painel) painel.style.display = 'none';
    // Voltou pro app com o modo somente voz ligado: religa a voz (e o bloqueio)
    if(typeof modoSomenteVozSalvo === 'function' && modoSomenteVozSalvo()) setTimeout(() => iniciarModoVozVitrine(false), 800);
  }
});