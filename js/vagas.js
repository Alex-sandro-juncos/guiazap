let supabaseClientVagas;
let vagas = [];
let filtroHomeOfficeAtivo = false;
let filtroSemExperienciaAtivo = false;

function toggleFiltroHomeOffice(){
  filtroHomeOfficeAtivo = !filtroHomeOfficeAtivo;
  document.getElementById('chip-home-office-vaga').classList.toggle('ativo', filtroHomeOfficeAtivo);
  renderVagas();
}

function toggleFiltroSemExperiencia(){
  filtroSemExperienciaAtivo = !filtroSemExperienciaAtivo;
  document.getElementById('chip-sem-experiencia-vaga').classList.toggle('ativo', filtroSemExperienciaAtivo);
  renderVagas();
}
let meusCadastrosVagas = [];
let currentUserVagas = null;
let vagaFiltroId = null;

function initSupabaseVagas(){
  if(!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  supabaseClientVagas = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return true;
}

async function initAuthVagas(){
  const { data: { session } } = await supabaseClientVagas.auth.getSession();
  currentUserVagas = session ? session.user : null;
  document.getElementById('v-add-vaga-btn').style.display = currentUserVagas ? 'inline-block' : 'none';

  if(currentUserVagas){
    const { data } = await supabaseClientVagas
      .from('profissionais')
      .select('id, name')
      .eq('user_id', currentUserVagas.id)
      .eq('status_pagamento', 'ativo');
    meusCadastrosVagas = data || [];

    const sel = document.getElementById('vg-profissional');
    sel.innerHTML = meusCadastrosVagas.map(c => `<option value="${c.id}">${escapeHtmlVagas(c.name)}</option>`).join('');

    if(meusCadastrosVagas.length === 0){
      document.getElementById('v-add-vaga-btn').style.display = 'none';
    }
  }
}

function normalizarTextoVagas(str){
  return (str || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

async function loadVagas(){
  const { data, error } = await supabaseClientVagas
    .from('vagas')
    .select('*, profissionais(name, status_pagamento, plano)')
    .eq('ativa', true)
    .order('created_at', { ascending: false });

  if(error){ console.error(error); return; }

  vagas = (data || []).filter(v => v.profissionais && v.profissionais.status_pagamento === 'ativo');

  vagas.sort((a, b) => {
    const premiumA = a.profissionais && (a.profissionais.plano === 'premium' || a.profissionais.plano === 'vendas') ? 1 : 0;
    const premiumB = b.profissionais && (b.profissionais.plano === 'premium' || b.profissionais.plano === 'vendas') ? 1 : 0;
    return premiumB - premiumA;
  });

  popularFiltrosVaga();

  const params = new URLSearchParams(window.location.search);
  vagaFiltroId = params.get('id');

  renderVagas();
}

function popularFiltrosVaga(){
  // mantém filtros se existirem no HTML
}

// Preenche "Todas as empresas" e "Todos os tipos" com o que existe nas
// vagas abertas (antes ficavam vazios), mostrando quantas vagas tem cada
function popularFiltrosSelectVagas(){
  const empSel = document.getElementById('v-filter-empresa-vaga');
  const tipoSel = document.getElementById('v-filter-tipo-vaga');
  const chave = vagas.map(v => v.id).join(',');
  if(!empSel || !tipoSel || empSel.dataset.chave === chave) return;
  empSel.dataset.chave = chave;
  const empresas = {}, tipos = {};
  vagas.forEach(v => {
    if(v.profissionais){ const id = String(v.profissional_id); empresas[id] = empresas[id] || { nome: v.profissionais.name, n: 0 }; empresas[id].n++; }
    if(v.tipo){ tipos[v.tipo] = (tipos[v.tipo] || 0) + 1; }
  });
  const empAtual = empSel.value, tipoAtual = tipoSel.value;
  empSel.innerHTML = '<option value="">Todas as empresas</option>' + Object.keys(empresas).sort((a, b) => empresas[a].nome.localeCompare(empresas[b].nome, 'pt-BR')).map(id => `<option value="${escapeHtmlVagas(id)}">${escapeHtmlVagas(empresas[id].nome)} (${empresas[id].n})</option>`).join('');
  tipoSel.innerHTML = '<option value="">Todos os tipos</option>' + Object.keys(tipos).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(t => `<option value="${escapeHtmlVagas(t)}">${escapeHtmlVagas(t)} (${tipos[t]})</option>`).join('');
  empSel.value = empAtual; tipoSel.value = tipoAtual;
}

function renderVagas(){
  const grid = document.getElementById('v-grid-vaga');
  if(!grid) return;

  let lista = vagas.slice();

  if(filtroHomeOfficeAtivo) lista = lista.filter(v => v.home_office);
  if(filtroSemExperienciaAtivo) lista = lista.filter(v => v.sem_experiencia);

  const buscaEl = (document.getElementById('v-search-vaga') || document.getElementById('v-busca-vaga'));
  if(buscaEl && buscaEl.value.trim()){
    const q = normalizarTextoVagas(buscaEl.value);
    lista = lista.filter(v =>
      normalizarTextoVagas(v.titulo).includes(q) ||
      normalizarTextoVagas(v.descricao).includes(q) ||
      normalizarTextoVagas(v.profissionais && v.profissionais.name).includes(q)
    );
  }

  popularFiltrosSelectVagas();
  const empSel = document.getElementById('v-filter-empresa-vaga');
  const tipoSel = document.getElementById('v-filter-tipo-vaga');
  if(empSel && empSel.value) lista = lista.filter(v => String(v.profissional_id) === empSel.value);
  if(tipoSel && tipoSel.value) lista = lista.filter(v => (v.tipo || '') === tipoSel.value);

  if(vagaFiltroId){
    lista = lista.filter(v => v.id === vagaFiltroId);
  }

  if(lista.length === 0){
    grid.innerHTML = '<div class="vazio-vitrine">Nenhuma vaga encontrada no momento.</div>';
    return;
  }

  grid.innerHTML = lista.map(v => {
    const empresa = v.profissionais ? escapeHtmlVagas(v.profissionais.name) : '';
    // Contato das vagas é só pelo Papo (o WhatsApp da empresa não aparece aqui)
    const premium = v.profissionais && (v.profissionais.plano === 'premium' || v.profissionais.plano === 'vendas');
    const podeExcluir = currentUserVagas && meusCadastrosVagas.some(c => c.id === v.profissional_id);
    const podeVerCandidatos = podeExcluir && v.profissionais && ['completo', 'premium', 'vendas'].includes(v.profissionais.plano);

    return `
      <div class="card-vaga${premium ? ' card-premium' : ''}">
        <div class="card-vaga-titulo">${escapeHtmlVagas(v.titulo)}</div>
        <div class="card-vaga-meta">${empresa}${v.tipo ? ' · ' + escapeHtmlVagas(v.tipo) : ''}</div>
        ${v.salario ? `<div class="card-vaga-salario">💰 ${escapeHtmlVagas(v.salario)}</div>` : ''}
        <div class="card-vaga-tags">
          ${v.home_office ? '<span class="tag-vaga">🏠 Home office</span>' : ''}
          ${v.sem_experiencia ? '<span class="tag-vaga">🔰 Sem experiência</span>' : ''}
        </div>
        ${v.descricao ? `<div class="card-vaga-desc">${escapeHtmlVagas(v.descricao)}</div>` : ''}
        ${v.requisitos ? `<div class="card-vaga-req"><b>Requisitos:</b> ${escapeHtmlVagas(v.requisitos)}</div>` : ''}
        ${podeVerCandidatos ? `<button type="button" class="btn-whats" style="background:#6b46c1; border:none; cursor:pointer; margin-top:6px;" onclick="toggleCandidatosCompativeis('${v.id}')">🎯 Ver candidatos compatíveis</button>
        <div class="candidatos-compativeis-box" id="candidatos-compativeis-${v.id}" style="display:none; margin-top:8px;"></div>` : ''}
        <div class="card-vaga-acoes">
          ${!podeExcluir && v.profissional_id ? `<a class="btn-papo-vaga" href="chat.html?empresa=${encodeURIComponent(v.profissional_id)}&msg=${encodeURIComponent('Olá! Vi a vaga de ' + v.titulo + ' no GuiaZap e tenho interesse.')}">🗨️ Conversar no Papo</a>` : ''}
          ${podeExcluir ? `<button type="button" class="btn-cancelar" onclick="excluirVaga('${v.id}')">Excluir</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function formatarValorVaga(event){
  let v = event.target.value.replace(/\D/g, '');
  if(!v){ event.target.value = ''; return; }
  v = (parseInt(v, 10) / 100).toFixed(2) + '';
  v = v.replace('.', ',');
  v = v.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  event.target.value = v;
}

function abrirFormVaga(){
  document.getElementById('vaga-form').classList.add('open');
  document.getElementById('vg-msg').textContent = '';
}

function fecharFormVaga(){
  document.getElementById('vaga-form').classList.remove('open');
  document.getElementById('vg-id').value = '';
  document.getElementById('vg-titulo').value = '';
  document.getElementById('vg-descricao').value = '';
  document.getElementById('vg-requisitos').value = '';
  document.getElementById('vg-salario').value = '';
  const ho = document.getElementById('vg-home-office');
  const se = document.getElementById('vg-sem-experiencia');
  if(ho) ho.checked = false;
  if(se) se.checked = false;
  const msg = document.getElementById('vg-msg');
  if(msg) msg.textContent = '';
}

async function salvarVaga(e){
  if(e && e.preventDefault) e.preventDefault();
  const msg = document.getElementById('vg-msg');

  const payload = {
    profissional_id: document.getElementById('vg-profissional').value,
    titulo: document.getElementById('vg-titulo').value.trim(),
    tipo: document.getElementById('vg-tipo').value,
    descricao: document.getElementById('vg-descricao').value.trim() || null,
    requisitos: document.getElementById('vg-requisitos').value.trim() || null,
    salario: document.getElementById('vg-salario').value.trim() || null,
    home_office: document.getElementById('vg-home-office').checked,
    sem_experiencia: document.getElementById('vg-sem-experiencia').checked
  };

  if(!payload.titulo || !payload.profissional_id){ msg.textContent = 'Preencha o cargo da vaga.'; return false; }

  msg.textContent = 'publicando...';
  const { error } = await supabaseClientVagas.from('vagas').insert(payload);
  if(error){ console.error(error); msg.textContent = 'erro ao publicar vaga'; return false; }

  msg.textContent = 'vaga publicada!';
  await loadVagas();
  setTimeout(fecharFormVaga, 1200);

  {
    const { data: { session: sessaoNotifVaga } } = await supabaseClientVagas.auth.getSession();
    fetch('/.netlify/functions/enviar-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessaoNotifVaga ? sessaoNotifVaga.access_token : ''}` },
      body: JSON.stringify({
        titulo: '💼 Nova vaga no GuiaZap!',
        mensagem: payload.titulo,
        url: '/vagas.html',
        userIds: 'todos'
      })
    }).catch(err => console.error('erro ao enviar push', err));
  }

  return false;
}

function normalizarTextoVagas(str){
  return (str || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

async function toggleCandidatosCompativeis(vagaId){
  const box = document.getElementById('candidatos-compativeis-' + vagaId);
  if(!box) return;

  if(box.style.display === 'block'){
    box.style.display = 'none';
    return;
  }

  box.style.display = 'block';
  box.innerHTML = '<p style="font-size:0.8rem; color:#888;">Buscando candidatos...</p>';

  const vaga = vagas.find(v => v.id === vagaId);
  if(!vaga){ box.innerHTML = ''; return; }

  const { data: curriculos } = await supabaseClientVagas.from('banco_curriculos').select('*');

  if(!curriculos || curriculos.length === 0){
    box.innerHTML = '<p style="font-size:0.8rem; color:#888;">Nenhum currículo no banco ainda.</p>';
    return;
  }

  // Mesma lógica de "sacola de palavras" usada em curriculo.html, só que
  // invertida: aqui é a vaga procurando currículo, lá é o currículo
  // procurando vaga — pra não ter dois sistemas de pontuação diferentes
  const textoVaga = normalizarTextoVagas([vaga.titulo, vaga.descricao, vaga.requisitos].filter(Boolean).join(' '));
  const palavrasVaga = new Set(textoVaga.split(/\s+/).filter(p => p.length > 3));

  const candidatosComPontuacao = curriculos.map(c => {
    const textoCv = normalizarTextoVagas([c.objetivo, c.experiencia, c.formacao, c.habilidades, c.cidade].filter(Boolean).join(' '));
    const palavrasCv = textoCv.split(/\s+/).filter(p => p.length > 3);
    const pontuacao = palavrasCv.filter(p => palavrasVaga.has(p)).length;
    return { curriculo: c, pontuacao };
  }).filter(item => item.pontuacao > 0)
    .sort((a, b) => b.pontuacao - a.pontuacao)
    .slice(0, 5);

  if(candidatosComPontuacao.length === 0){
    box.innerHTML = '<p style="font-size:0.8rem; color:#888;">Nenhum currículo bateu com essa vaga ainda.</p>';
    return;
  }

  box.innerHTML = '<p style="font-size:0.78rem; color:#666; margin-bottom:6px;">🎯 Candidatos que combinam com essa vaga:</p>' +
    candidatosComPontuacao.map(item => `
      <div style="background:var(--cinza-card); border-radius:10px; padding:10px; margin-bottom:6px;">
        <b style="font-size:0.85rem;">${escapeHtmlVagas(item.curriculo.nome)}</b>
        ${item.curriculo.cidade ? `<span style="font-size:0.78rem; color:#888;"> — ${escapeHtmlVagas(item.curriculo.cidade)}</span>` : ''}
        ${item.curriculo.objetivo ? `<div style="font-size:0.8rem; color:#555; margin-top:4px;">${escapeHtmlVagas(item.curriculo.objetivo.slice(0, 120))}${item.curriculo.objetivo.length > 120 ? '...' : ''}</div>` : ''}
        <a href="talentos.html" style="font-size:0.78rem; color:#6b46c1; font-weight:700;">Ver no Banco de Talentos →</a>
      </div>
    `).join('');
}

async function excluirVaga(id){
  if(!confirm('Excluir esta vaga?')) return;
  const { error } = await supabaseClientVagas.from('vagas').delete().eq('id', id);
  if(error){ console.error(error); alert('Erro ao excluir.'); return; }
  await loadVagas();
}

function escapeHtmlVagas(str){
  const d = document.createElement('div');
  d.textContent = str || '';
  return d.innerHTML;
}

if(initSupabaseVagas()){
  initAuthVagas().then(loadVagas);
}

// ---------- MODO VOZ: PUBLICAR VAGA POR VOZ (fluxo guiado) ----------
let _vozVagasReconhecimento = null;
let _vozVagasAtiva = false;
let _vozVagasFalando = false;
const _vozVagasSynth = window.speechSynthesis;
let _estadoVozVagas = null;

function normalizarVozVagas(str){
  return (str || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function toggleModoVozVagas(){
  if(_vozVagasAtiva) pararModoVozVagas();
  else iniciarModoVozVagas();
}

let _aguardandoAtivacaoVagas = false;
let _vozVagasUltimoSinalDeVida = 0;
let _vozVagasVigia = null;
let _vozVagasTentativasReconexao = 0;

function iniciarModoVozVagas(retomandoAutomaticamente){
  const SpeechRecognitionApi = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SpeechRecognitionApi){
    alert('Seu navegador não suporta reconhecimento de voz. Tenta pelo Chrome no celular ou computador.');
    return;
  }
  // Login/cadastro só são exigidos na hora de PUBLICAR vaga — pra ouvir as
  // vagas ou ir montar currículo, qualquer pessoa pode usar a voz
  _vozVagasAtiva = true;
  if(typeof ativarModoVozPermanente === 'function') ativarModoVozPermanente();
  document.getElementById('btn-modo-voz-vagas').style.background = '#a4402f';
  document.getElementById('btn-modo-voz-vagas').setAttribute('aria-label', 'Desativar modo voz');
  document.getElementById('painel-modo-voz-vagas').style.display = 'block';
  document.getElementById('voz-vagas-transcricao').textContent = '';
  _aguardandoAtivacaoVagas = !!retomandoAutomaticamente;
  _vozVagasTentativasReconexao = 0;

  if(_aguardandoAtivacaoVagas){
    // Não abre o formulário nem começa a perguntar nada até ouvir a
    // palavra de ativação — só entra no fluxo de publicar vaga de propósito
    document.getElementById('voz-vagas-status').textContent = '🎙️ Modo voz em espera';
  } else {
    _estadoVozVagas = { etapa: 'menu' };
    document.getElementById('voz-vagas-status').textContent = '🎙️ Modo voz ativado';
  }

  _criarReconhecimentoVagas(SpeechRecognitionApi);
  _iniciarVigiaVozVagas(SpeechRecognitionApi);
  if(typeof iniciarBiometriaSeConfigurada === 'function') iniciarBiometriaSeConfigurada();
  if(_aguardandoAtivacaoVagas){
    falarVozVagas('Modo voz em espera. Fala "ativar" pra começar.');
  } else {
    setTimeout(falarMenuVozVagas, 600);
  }
}

function _criarReconhecimentoVagas(SpeechRecognitionApi){
  _vozVagasReconhecimento = new SpeechRecognitionApi();
  _vozVagasReconhecimento.lang = 'pt-BR';
  _vozVagasReconhecimento.continuous = true;
  _vozVagasReconhecimento.interimResults = false;

  _vozVagasReconhecimento.onstart = () => {
    _vozVagasUltimoSinalDeVida = Date.now();
    _vozVagasTentativasReconexao = 0;
  };

  _vozVagasReconhecimento.onresult = (event) => {
    _vozVagasUltimoSinalDeVida = Date.now();
    if(!_vozVagasAtiva) return;
    const ultimo = event.results[event.results.length - 1];
    if(!ultimo || !ultimo.isFinal) return;
    const transcricao = (ultimo[0] && ultimo[0].transcript || '').trim();
    if(!transcricao) return;
    document.getElementById('voz-vagas-transcricao').textContent = '🗣️ "' + transcricao + '"';

    if(_aguardandoAtivacaoVagas){
      const t = normalizarTextoVagas(transcricao);
      if(t.includes('ativar') || t.includes('guiazap')){
        _aguardandoAtivacaoVagas = false;
        _estadoVozVagas = { etapa: 'menu' };
        falarMenuVozVagas();
      } else {
        falarVozVagas('Fala "ativar" pra começar.');
      }
      return;
    }

    processarComandoVozVagas(transcricao);
  };

  _vozVagasReconhecimento.onend = () => {
    _vozVagasUltimoSinalDeVida = Date.now();
    if(_vozVagasAtiva && !_vozVagasFalando){
      try{ _vozVagasReconhecimento.start(); } catch(e){}
    }
  };

  _vozVagasReconhecimento.onerror = (event) => {
    if(event.error === 'not-allowed'){
      falarVozVagas('Preciso de permissão pra usar o microfone. Se você já permitiu antes e continua aparecendo, verifica as permissões do aplicativo nas configurações do celular.');
      pararModoVozVagas();
      return;
    }
    _vozVagasUltimoSinalDeVida = Date.now();
  };

  try{ _vozVagasReconhecimento.start(); } catch(e){}
  _vozVagasUltimoSinalDeVida = Date.now();
}

function _iniciarVigiaVozVagas(SpeechRecognitionApi){
  clearInterval(_vozVagasVigia);
  _vozVagasVigia = setInterval(() => {
    if(!_vozVagasAtiva){ clearInterval(_vozVagasVigia); return; }
    if(_vozVagasFalando) return;

    const semSinalHa = Date.now() - _vozVagasUltimoSinalDeVida;
    if(semSinalHa > 8000){
      _vozVagasTentativasReconexao++;
      console.warn('modo voz de Vagas parece ter travado, recriando (tentativa ' + _vozVagasTentativasReconexao + ')');
      try{ _vozVagasReconhecimento.onend = null; _vozVagasReconhecimento.onerror = null; _vozVagasReconhecimento.stop(); } catch(e){}
      _criarReconhecimentoVagas(SpeechRecognitionApi);

      if(_vozVagasTentativasReconexao === 2){
        falarVozVagas('O microfone parou de responder. Reconectando...');
      }
    }
  }, 4000);
}

function pararModoVozVagas(){
  _vozVagasAtiva = false;
  if(typeof desativarModoVozPermanente === 'function') desativarModoVozPermanente();
  _estadoVozVagas = null;
  clearInterval(_vozVagasVigia);
  if(typeof pararBiometriaSeAtiva === 'function') pararBiometriaSeAtiva();
  if(_vozVagasReconhecimento){
    _vozVagasReconhecimento.onresult = null;
    _vozVagasReconhecimento.onend = null;
    _vozVagasReconhecimento.onerror = null;
    try{ _vozVagasReconhecimento.abort(); } catch(e){}
    _vozVagasReconhecimento = null;
  }
  if(_vozVagasSynth) _vozVagasSynth.cancel();
  const btn = document.getElementById('btn-modo-voz-vagas');
  if(btn){
    btn.style.background = '#6b46c1';
    btn.setAttribute('aria-label', 'Publicar vaga por voz, sem tocar na tela');
  }
  const painel = document.getElementById('painel-modo-voz-vagas');
  if(painel) painel.style.display = 'none';
  const ind = document.getElementById('voz-vagas-indicador');
  if(ind) ind.style.background = '#6b46c1';
}

function falarVozVagas(texto){
  if(!_vozVagasSynth) return;
  _vozVagasFalando = true;
  const ind = document.getElementById('voz-vagas-indicador');
  if(ind) ind.style.background = '#e05d5d';
  const status = document.getElementById('voz-vagas-status');
  if(status) status.textContent = '🔊 ' + texto;

  _vozVagasSynth.cancel();
  // Enquanto fala, o microfone fica parado (senão ele ouve a própria voz)
  try{ if(_vozVagasReconhecimento){ _vozVagasReconhecimento.onend = null; _vozVagasReconhecimento.abort(); } } catch(e){}
  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  fala.rate = 1.0;
  let terminou = false;
  // Depois de falar, cria um microfone NOVO. Antes ele tentava religar o
  // antigo e, depois de uma fala longa (a lista de vagas), o celular às
  // vezes deixava o microfone morto: a pessoa falava o número da vaga e
  // nada acontecia.
  const fim = () => {
    if(terminou) return;
    terminou = true;
    _vozVagasFalando = false;
    _vozVagasUltimoSinalDeVida = Date.now();
    if(ind) ind.style.background = '#22c55e';
    if(status) status.textContent = '🎙️ Pode falar...';
    if(_vozVagasAtiva){
      const Api = window.SpeechRecognition || window.webkitSpeechRecognition;
      setTimeout(() => { if(_vozVagasAtiva && !_vozVagasFalando && Api) _criarReconhecimentoVagas(Api); }, 250);
    }
  };
  fala.onend = fim;
  fala.onerror = fim;
  _vozVagasSynth.speak(fala);
  // Se o celular não avisar que terminou de falar, libera mesmo assim
  setTimeout(() => { if(!terminou && !_vozVagasSynth.speaking) fim(); }, Math.max(4000, texto.length * 75));
  const checar = setInterval(() => { if(terminou){ clearInterval(checar); return; } if(!_vozVagasSynth.speaking && !_vozVagasSynth.pending){ clearInterval(checar); fim(); } }, 1000);
}

function ehSimVagas(t){
  return t === 'sim' || t === 'isso' || t === 'certo' || t === 'confirma' || t === 'confirmar' || t === 'ok' || t === 'pode' || t.includes('esta certo') || t.includes('está certo');
}
function ehNaoVagas(t){
  return t === 'nao' || t === 'não' || t === 'errado' || t === 'corrigir' || t === 'de novo' || t === 'repetir';
}

// ---------- MENU DE VOZ DO CONTRATA-SE ----------
// Antes o modo voz daqui já abria direto "publicar vaga". Agora pergunta o
// que a pessoa quer: ouvir as vagas, publicar uma vaga ou montar currículo.
function _vagasVisiveisVoz(){
  let lista = vagas.slice();
  if(filtroHomeOfficeAtivo) lista = lista.filter(v => v.home_office);
  if(filtroSemExperienciaAtivo) lista = lista.filter(v => v.sem_experiencia);
  const buscaEl = (document.getElementById('v-search-vaga') || document.getElementById('v-busca-vaga'));
  if(buscaEl && buscaEl.value.trim()){
    const q = normalizarTextoVagas(buscaEl.value);
    lista = lista.filter(v => normalizarTextoVagas(v.titulo).includes(q) || normalizarTextoVagas(v.descricao).includes(q) || normalizarTextoVagas(v.profissionais && v.profissionais.name).includes(q));
  }
  const empSel = document.getElementById('v-filter-empresa-vaga');
  const tipoSel = document.getElementById('v-filter-tipo-vaga');
  if(empSel && empSel.value) lista = lista.filter(v => String(v.profissional_id) === empSel.value);
  if(tipoSel && tipoSel.value) lista = lista.filter(v => (v.tipo || '') === tipoSel.value);
  return lista;
}
function falarMenuVozVagas(){
  _estadoVozVagas = { etapa: 'menu' };
  const n = vagas.length;
  falarVozVagas('Contrata-se. ' + (n ? 'Tem ' + n + (n === 1 ? ' vaga aberta' : ' vagas abertas') + '. ' : 'Ainda não tem vaga aberta. ') + 'O que você quer: ouvir as vagas, ouvir os tipos de vaga, publicar uma vaga, ou montar seu currículo?');
}
function _resumoVagaVoz(v){
  return v.titulo + (v.profissionais ? ', na ' + v.profissionais.name : '') + (v.tipo ? ', ' + v.tipo : '') + (v.salario ? ', salário ' + v.salario : '');
}
function lerVagasVoz(prefixo){
  const lista = _vagasVisiveisVoz();
  _estadoVozVagas = { etapa: 'vagas', lista: lista.slice(0, 8) };
  if(!lista.length){
    _estadoVozVagas = { etapa: 'menu' };
    falarVozVagas((prefixo || '') + 'Nenhuma vaga encontrada agora. Quer montar seu currículo pra ficar no banco de talentos? Fala "currículo".');
    return;
  }
  const itens = lista.slice(0, 8).map((v, i) => (i + 1) + ': ' + _resumoVagaVoz(v));
  falarVozVagas((prefixo || '') + lista.length + (lista.length === 1 ? ' vaga. ' : ' vagas. ') + itens.join('. ') + (lista.length > 8 ? '. E mais ' + (lista.length - 8) : '') + '. Fala o número pra saber mais da vaga.');
}
function _focarVagaVoz(v){
  _estadoVozVagas = { etapa: 'vaga', vaga: v, lista: (_estadoVozVagas && _estadoVozVagas.lista) || [v] };
  vagaFiltroId = null;
  const cards = Array.from(document.querySelectorAll('#v-grid-vaga .card-vaga'));
  const idx = _vagasVisiveisVoz().indexOf(v);
  if(cards[idx]) cards[idx].scrollIntoView({ behavior: 'smooth', block: 'center' });
  let fala = 'Vaga de ' + _resumoVagaVoz(v) + '.';
  if(v.home_office) fala += ' É home office.';
  if(v.sem_experiencia) fala += ' Não precisa de experiência.';
  if(v.descricao) fala += ' O que faz: ' + v.descricao + '.';
  if(v.requisitos) fala += ' Requisitos: ' + v.requisitos + '.';
  const minha = currentUserVagas && meusCadastrosVagas.some(c => c.id === v.profissional_id);
  fala += minha
    ? ' Essa vaga é sua. Fala "excluir" pra tirar ela do ar, "próxima", ou "voltar" pra lista.'
    : ' Fala "Papo" ou "tenho interesse" pra conversar com a empresa aqui no GuiaZap, "próxima", ou "voltar" pra lista.';
  falarVozVagas(fala);
}
function _numeroFaladoVagas(t){
  const ord = { um: 1, primeiro: 1, primeira: 1, dois: 2, segundo: 2, segunda: 2, tres: 3, terceiro: 3, terceira: 3, quatro: 4, quarto: 4, quarta: 4, cinco: 5, quinto: 5, quinta: 5, seis: 6, sexta: 6, sete: 7, setima: 7, oito: 8, oitava: 8, ultima: -1, ultimo: -1 };
  t = String(t).replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const d = t.match(/^(quero |ver |abrir |abre |saber da |a |o |da |vaga |numero |n )*(\d{1,2})( vaga)?$/);
  if(d) return parseInt(d[2], 10);
  if(t.split(' ').length <= 4){ for(const w of t.split(' ')){ if(ord[w]) return ord[w]; } }
  return null;
}
function _comecarPublicarVagaVoz(){
  if(!currentUserVagas){ falarVozVagas('Pra publicar vaga, primeiro entra na sua conta na página inicial. Fala "menu" que eu te levo.'); return; }
  if(!meusCadastrosVagas.length){ falarVozVagas('Pra publicar vaga, você precisa ter uma empresa ou cadastro ativo no GuiaZap. Fala "cadastrar empresa" que eu te levo.'); return; }
  abrirFormVaga();
  const sel = document.getElementById('vg-profissional');
  const opcoes = sel ? Array.from(sel.options).filter(o => o.value) : [];
  if(opcoes.length > 1){
    // Tem mais de uma empresa: pergunta de qual é a vaga (antes ficava a
    // primeira da lista sem a pessoa saber)
    _estadoVozVagas = { etapa: 'empresa_vaga', opcoes };
    falarVozVagas('Vamos publicar uma vaga. De qual empresa é a vaga? ' + opcoes.map((o, i) => (i + 1) + ': ' + o.textContent.trim()).join('. ') + '. Fala o número ou o nome.');
    return;
  }
  _estadoVozVagas = { etapa: 'titulo', rascunho: '', dados: {} };
  falarVozVagas('Vamos publicar uma vaga' + (opcoes[0] ? ' da ' + opcoes[0].textContent.trim() : '') + '. Qual o cargo ou título da vaga?');
}
function tratarMenuVozVagas(t, transcricao){
  const est = _estadoVozVagas;
  if(est && est.etapa === 'empresa_vaga'){
    let escolhida = null;
    const n = _numeroFaladoVagas(t);
    if(n && n > 0 && est.opcoes[n - 1]) escolhida = est.opcoes[n - 1];
    if(!escolhida) escolhida = est.opcoes.find(o => { const nome = normalizarVozVagas(o.textContent); return t.includes(nome) || nome.split(' ').filter(w => w.length > 3).some(w => t.includes(w)); }) || null;
    if(!escolhida){ falarVozVagas('Não entendi qual empresa. Fala o número de 1 a ' + est.opcoes.length + '.'); return true; }
    document.getElementById('vg-profissional').value = escolhida.value;
    _estadoVozVagas = { etapa: 'titulo', rascunho: '', dados: {} };
    falarVozVagas('Vaga da ' + escolhida.textContent.trim() + '. Qual o cargo ou título da vaga?');
    return true;
  }
  if(!est || !['menu', 'vagas', 'vaga'].includes(est.etapa)) return false;

  if(/\b(publicar|anunciar|divulgar|cadastrar|criar|postar|colocar)\b.*\bvaga|\bpublicar\b|\banunciar\b/.test(t)){ _comecarPublicarVagaVoz(); return true; }
  if(/curriculo|curriculum/.test(t)){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    falarVozVagas('Indo montar seu currículo...');
    setTimeout(() => { window.location.href = 'curriculo.html'; }, 1200);
    return true;
  }
  if(est.etapa === 'vaga'){
    const v = est.vaga;
    const minha = currentUserVagas && meusCadastrosVagas.some(c => c.id === v.profissional_id);
    if(minha && /\b(excluir|apagar|tirar do ar|remover|deletar)\b/.test(t)){
      _estadoVozVagas = Object.assign({}, est, { etapa: 'vaga', confirmarExcluir: true });
      falarVozVagas('Tem certeza que quer excluir a vaga de ' + v.titulo + '? Fala "sim" ou "não".');
      return true;
    }
    if(minha && est.confirmarExcluir){
      est.confirmarExcluir = false;
      if(ehSimVagas(t)){
        const _confirmOriginal = window.confirm;
        window.confirm = () => true; // a confirmação já foi por voz
        try{ Promise.resolve(excluirVaga(v.id)).finally(() => { window.confirm = _confirmOriginal; }); } catch(e){ window.confirm = _confirmOriginal; }
        falarVozVagas('Vaga excluída. Fala "ouvir as vagas" ou "publicar vaga".');
        _estadoVozVagas = { etapa: 'menu' };
      } else {
        falarVozVagas('Tudo bem, a vaga continua. Fala "próxima" ou "voltar".');
      }
      return true;
    }
    // Contato com a empresa é SÓ pelo Papo (inclusive quem fala "WhatsApp")
    if(!minha && /\b(papo|chat|conversar|interesse|candidatar|candidato|quero essa|quero a vaga|falar com|mandar mensagem|contato|whats|zap)\b/.test(t)){
      const msg = 'Olá! Vi a vaga de ' + v.titulo + ' no GuiaZap e tenho interesse.';
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
      falarVozVagas((/\b(whats|zap)\b/.test(t) ? 'O contato das vagas é pelo Papo, o chat do GuiaZap. ' : '') + 'Abrindo o Papo com a ' + ((v.profissionais && v.profissionais.name) || 'empresa') + ', já com a mensagem: ' + msg);
      setTimeout(() => { window.location.href = 'chat.html?empresa=' + encodeURIComponent(v.profissional_id) + '&msg=' + encodeURIComponent(msg); }, 4500);
      return true;
    }
    if(/^(proxima|proximo|seguinte|outra)\b/.test(t)){
      const lista = est.lista || [];
      const i = lista.indexOf(v);
      if(lista[i + 1]){ _focarVagaVoz(lista[i + 1]); } else { falarVozVagas('Essa era a última vaga. Fala "voltar" pra ouvir a lista de novo.'); }
      return true;
    }
    if(/^(voltar|volta|lista|outras)$/.test(t)){ lerVagasVoz(''); return true; }
    if(/^(repete|repetir|de novo)$/.test(t)){ _focarVagaVoz(v); return true; }
  }
  if(est.etapa === 'vagas' || est.etapa === 'vaga'){
    let n = _numeroFaladoVagas(t);
    if(n === -1) n = (est.lista || []).length;
    if(n && est.lista && est.lista[n - 1]){ _focarVagaVoz(est.lista[n - 1]); return true; }
  }
  // Tipos de vaga e empresas: fala quais existem, e escolhe falando o nome
  const _tiposOpc = Array.from((document.getElementById('v-filter-tipo-vaga') || { options: [] }).options).filter(o => o.value);
  const _empOpc = Array.from((document.getElementById('v-filter-empresa-vaga') || { options: [] }).options).filter(o => o.value);
  if(/\b(tipos?|modalidades?)\b/.test(t) && !/\b(todos os tipos|qualquer tipo)\b/.test(t)){
    _estadoVozVagas = Object.assign({}, est, { etapa: est.etapa, escolhendo: 'tipo' });
    falarVozVagas(_tiposOpc.length ? 'Tipos de vaga: ' + _tiposOpc.map(o => o.textContent.replace(/\s*\((\d+)\)/, (m, n) => ', ' + n + (n === '1' ? ' vaga' : ' vagas'))).join('; ') + '. Fala o tipo que você quer, ou "todos os tipos".' : 'Ainda não tem tipos de vaga cadastrados.');
    return true;
  }
  if(/\b(empresas|quais empresas|que empresas)\b/.test(t) && !/todas as empresas/.test(t)){
    falarVozVagas(_empOpc.length ? 'Empresas com vaga: ' + _empOpc.map(o => o.textContent.replace(/\s*\((\d+)\)/, (m, n) => ', ' + n + (n === '1' ? ' vaga' : ' vagas'))).join('; ') + '. Fala "vagas da" e o nome da empresa, ou "todas as empresas".' : 'Nenhuma empresa com vaga aberta agora.');
    return true;
  }
  if(/\b(todos os tipos|qualquer tipo)\b/.test(t)){ document.getElementById('v-filter-tipo-vaga').value = ''; renderVagas(); lerVagasVoz('Todos os tipos: '); return true; }
  if(/\btodas as empresas\b/.test(t)){ document.getElementById('v-filter-empresa-vaga').value = ''; renderVagas(); lerVagasVoz('Todas as empresas: '); return true; }
  const _tipoFalado = _tiposOpc.find(o => t.includes(normalizarVozVagas(o.value)));
  if(_tipoFalado){ document.getElementById('v-filter-tipo-vaga').value = _tipoFalado.value; renderVagas(); lerVagasVoz('Vagas ' + _tipoFalado.value + ': '); return true; }
  const _empFalada = _empOpc.find(o => { const nome = normalizarVozVagas(o.textContent.replace(/\(\d+\)/, '')).trim(); return nome && (t.includes(nome) || nome.split(' ').filter(w => w.length > 3).some(w => t.includes(w))); });
  if(_empFalada){ document.getElementById('v-filter-empresa-vaga').value = _empFalada.value; renderVagas(); lerVagasVoz('Vagas da ' + _empFalada.textContent.replace(/\s*\(\d+\)/, '') + ': '); return true; }

  if(/\b(home office|de casa)\b/.test(t)){ filtroHomeOfficeAtivo = true; renderVagas(); lerVagasVoz('Só home office: '); return true; }
  if(/\bsem experiencia\b/.test(t)){ filtroSemExperienciaAtivo = true; renderVagas(); lerVagasVoz('Sem experiência: '); return true; }
  // "vagas de atendente", "procurar vaga de motorista"
  const busca = t.match(/\b(?:vagas?|emprego|trabalho)\s+(?:de|pra|para)\s+(.+)$/);
  if(busca){
    const el = (document.getElementById('v-search-vaga') || document.getElementById('v-busca-vaga'));
    if(el){ el.value = busca[1]; renderVagas(); }
    lerVagasVoz('Procurando "' + busca[1] + '": ');
    return true;
  }
  if(/\b(ouvir|ver|quais|ler|lista|procurar|procuro|emprego|vagas|todas)\b/.test(t)){
    const el = (document.getElementById('v-search-vaga') || document.getElementById('v-busca-vaga'));
    if(el && /todas/.test(t)){ el.value = ''; filtroHomeOfficeAtivo = false; filtroSemExperienciaAtivo = false; renderVagas(); }
    lerVagasVoz('');
    return true;
  }
  if(/^(o que (da|posso)|ajuda|opcoes|menu de vagas)/.test(t)){ falarMenuVozVagas(); return true; }
  if(est.etapa === 'menu'){
    falarVozVagas('Não entendi. Fala "ouvir as vagas", "publicar vaga", ou "montar currículo".');
    return true;
  }
  return false;
}

async function processarComandoVozVagas(transcricao){
  if(!_estadoVozVagas || _vozVagasFalando) return;
  const t = normalizarVozVagas(transcricao);
  const estado = _estadoVozVagas;

  const _ehPararVg = t === 'cancelar' || t === 'parar' || t === 'sair' || t === 'desligar' || t.includes('cala boca') || t.includes('fica quieto') || t.includes('fique quieto');
  if(!_ehPararVg && typeof comandoDeVozAutorizado === 'function' && !comandoDeVozAutorizado()){
    return;
  }

  if(t === 'cancelar' || t === 'parar' || t === 'sair' || t === 'desligar' || t.includes('cala boca') || t.includes('fica quieto') || t.includes('fique quieto')){
    falarVozVagas('Modo voz desligado.');
    setTimeout(pararModoVozVagas, 1500);
    return;
  }

  // Comando de navegação universal — funciona igual em todas as páginas
  // com modo voz. Só checa fora das etapas onde a fala é DADO sendo
  // ditado (título, descrição, requisitos, salário) — senão uma vaga que
  // mencione "vitrine" ou "pedidos" na descrição ia disparar navegação.
  const _etapasDeDadosVg = ['titulo', 'descricao', 'requisitos', 'salario'];
  // Mesmo nessas etapas, se a fala COMEÇA com um pedido de ir pra outro
  // lugar ("montar currículo grátis", "ir pra vitrine", "me leva no
  // menu"), é navegação — antes "montar currículo grátis" virava o cargo
  // da vaga.
  const _pareceIrPraOutroLugarVg = /^(eu )?(quero |queria |gostaria de )?(ir|vai|vamos|voltar|volta|abrir|abre|abra|montar|monta|monte|fazer meu|fazer um|me leva|leva|levar|entrar|ver meus|ver minhas)\b/.test(t);
  // Ouvindo uma vaga: "voltar" volta pra lista de vagas, não sai da página
  if(estado.etapa === 'vaga' && /^(voltar|volta|lista|outras)$/.test(t)){ lerVagasVoz(''); return; }
  // Falar com a empresa da vaga não é "ir pro Papo" vazio: trata abaixo
  const _ehContatoVaga = /\b(conversar|interesse|candidatar|quero essa|quero a vaga|mandar mensagem)\b/.test(t) && !/^(ir|vai|abre|abrir|me leva)\b/.test(t);
  if(!_ehContatoVaga && (!_etapasDeDadosVg.includes(estado.etapa) || _pareceIrPraOutroLugarVg) && typeof verificarNavegacaoUniversalPorVoz === 'function'){
    const destinoUniversal = verificarNavegacaoUniversalPorVoz(t, 'vagas.html');
    if(destinoUniversal){
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      falarVozVagas(destinoUniversal.fala);
      setTimeout(() => { window.location.href = destinoUniversal.url; }, 1200);
      return;
    }
  }

  // "Conversar no Papo" / "tenho interesse" sem ter escolhido uma vaga
  // antes (ex: filtrou e só ficou uma vaga na tela): antes não fazia nada,
  // porque só valia depois de ouvir a vaga pelo número
  if(estado.etapa !== 'vaga' && !_etapasDeDadosVg.includes(estado.etapa)
    && /\b(papo|chat|conversar|interesse|candidatar|quero essa|quero a vaga|mandar mensagem)\b/.test(t)){
    const visiveis = _vagasVisiveisVoz();
    // Falou o nome da empresa ou o cargo junto? Usa pra escolher
    const citada = visiveis.filter(v => {
      const nomes = [v.titulo, v.profissionais && v.profissionais.name].map(x => normalizarVozVagas(x || '')).filter(x => x.length > 2);
      return nomes.some(n => t.includes(n));
    });
    const escolhida = visiveis.length === 1 ? visiveis[0] : (citada.length === 1 ? citada[0] : null);
    if(escolhida){
      _estadoVozVagas = { etapa: 'vaga', vaga: escolhida, lista: visiveis.slice(0, 8) };
      const minhaVaga = currentUserVagas && meusCadastrosVagas.some(c => c.id === escolhida.profissional_id);
      if(minhaVaga){ falarVozVagas('Essa vaga de ' + escolhida.titulo + ' é sua, então não tem com quem conversar. Fala "próxima" ou "voltar".'); return; }
      tratarMenuVozVagas(t, transcricao);
      return;
    }
    if(visiveis.length > 1){
      _estadoVozVagas = { etapa: 'vagas', lista: visiveis.slice(0, 8) };
      const itens = visiveis.slice(0, 8).map((v, i) => (i + 1) + ': ' + _resumoVagaVoz(v));
      falarVozVagas('Com qual empresa? ' + itens.join('. ') + '. Fala o número da vaga, e depois "conversar no Papo".');
      return;
    }
    falarVozVagas('Não tem nenhuma vaga na tela agora. Fala "ouvir as vagas".');
    return;
  }

  if(tratarMenuVozVagas(t, transcricao)) return;

  if(estado.etapa === 'titulo'){
    estado.rascunho = transcricao.trim();
    estado.etapa = 'confirmar_titulo';
    falarVozVagas('Entendi o cargo: ' + estado.rascunho + '. Está certo? Fala sim ou não.');
    return;
  }
  if(estado.etapa === 'confirmar_titulo'){
    if(ehSimVagas(t)){
      estado.dados.titulo = estado.rascunho;
      document.getElementById('vg-titulo').value = estado.rascunho;
      estado.rascunho = '';
      estado.etapa = 'tipo';
      falarVozVagas('Cargo salvo. Qual o tipo de contrato? Fala: CLT, PJ, meio período, temporário, freelancer, estágio ou diarista.');
    } else if(ehNaoVagas(t)){
      estado.etapa = 'titulo';
      estado.rascunho = '';
      falarVozVagas('Tudo bem. Fala o cargo de novo.');
    } else {
      falarVozVagas('Não entendi. Fala sim se o cargo está certo, ou não para repetir.');
    }
    return;
  }

  if(estado.etapa === 'tipo'){
    let tipoLabel = null;
    if(t.includes('clt')) tipoLabel = 'CLT';
    else if(t.includes('pj') || t.includes('pessoa juridica') || t.includes('pessoa jurídica')) tipoLabel = 'PJ';
    else if(t.includes('meio') || t.includes('parcial')) tipoLabel = 'Meio período';
    else if(t.includes('tempor')) tipoLabel = 'Temporário';
    else if(t.includes('freelancer') || t.includes('free lancer') || t.includes('autonom')) tipoLabel = 'Freelancer';
    else if(t.includes('estagio') || t.includes('estágio')) tipoLabel = 'Estágio';
    else if(t.includes('diarista') || t.includes('diaria') || t.includes('diária')) tipoLabel = 'Diarista';

    if(!tipoLabel && typeof chamarIAGenericaVoz === 'function'){
      // Não bateu com nenhuma palavra-chave direta — em vez de "chutar"
      // CLT sem avisar, pergunta pra IA qual das opções reais é mais
      // parecida com o que a pessoa quis dizer (ex: "bico" -> Freelancer)
      const resultadoIA = await chamarIAGenericaVoz(transcricao, 'vagas-tipo-contrato', [
        { nome: 'CLT', descricao: 'contrato CLT, carteira assinada' },
        { nome: 'PJ', descricao: 'contrato PJ, pessoa jurídica' },
        { nome: 'MEIO_PERIODO', descricao: 'meio período, meio turno, parcial' },
        { nome: 'TEMPORARIO', descricao: 'temporário, contrato por tempo determinado' },
        { nome: 'FREELANCER', descricao: 'freelancer, autônomo, bico, trabalho avulso' },
        { nome: 'ESTAGIO', descricao: 'estágio' },
        { nome: 'DIARISTA', descricao: 'diarista, diária' }
      ], {});
      const mapaAcaoParaLabel = { CLT: 'CLT', PJ: 'PJ', MEIO_PERIODO: 'Meio período', TEMPORARIO: 'Temporário', FREELANCER: 'Freelancer', ESTAGIO: 'Estágio', DIARISTA: 'Diarista' };
      if(resultadoIA && mapaAcaoParaLabel[resultadoIA.action]) tipoLabel = mapaAcaoParaLabel[resultadoIA.action];
    }

    if(!tipoLabel) tipoLabel = 'CLT'; // segurança final, se nem a IA conseguir decidir

    estado.dados.tipo = tipoLabel;
    const sel = document.getElementById('vg-tipo');
    if(sel){
      for(const opt of sel.options){
        if(opt.value === tipoLabel || normalizarVozVagas(opt.value) === normalizarVozVagas(tipoLabel)){
          sel.value = opt.value;
          break;
        }
      }
    }
    estado.etapa = 'descricao';
    falarVozVagas('Tipo ' + tipoLabel + ' anotado. Agora descreva a vaga: o que a pessoa vai fazer no dia a dia. Quando terminar, fala pronto.');
    document.getElementById('vg-descricao').value = '';
    return;
  }

  if(estado.etapa === 'descricao'){
    if(t === 'pronto' || t === 'terminei' || t === 'finalizei' || t === 'pular'){
      const desc = document.getElementById('vg-descricao').value.trim();
      estado.dados.descricao = desc || null;
      estado.etapa = 'requisitos';
      document.getElementById('vg-requisitos').value = '';
      falarVozVagas('Descrição salva. Agora fala os requisitos, o que vocês procuram. Ou fala pular. Quando terminar, fala pronto.');
      return;
    }
    const campo = document.getElementById('vg-descricao');
    campo.value = (campo.value.trim() ? campo.value.trim() + ' ' : '') + transcricao.trim();
    falarVozVagas('Anotado. Continue ou fala pronto.');
    return;
  }

  if(estado.etapa === 'requisitos'){
    if(t === 'pronto' || t === 'terminei' || t === 'finalizei' || t === 'pular'){
      const req = document.getElementById('vg-requisitos').value.trim();
      estado.dados.requisitos = req || null;
      estado.etapa = 'salario';
      falarVozVagas('Requisitos salvos. Qual o salário? Fala o valor, ou fala a combinar, ou pular.');
      return;
    }
    const campo = document.getElementById('vg-requisitos');
    campo.value = (campo.value.trim() ? campo.value.trim() + ' ' : '') + transcricao.trim();
    falarVozVagas('Anotado. Continue ou fala pronto.');
    return;
  }

  if(estado.etapa === 'salario'){
    if(t === 'pular' || t === 'nao' || t === 'não'){
      estado.dados.salario = null;
      document.getElementById('vg-salario').value = '';
    } else if(t.includes('combinar')){
      estado.dados.salario = 'A combinar';
      document.getElementById('vg-salario').value = 'A combinar';
    } else {
      estado.dados.salario = transcricao.trim();
      document.getElementById('vg-salario').value = transcricao.trim();
    }
    estado.etapa = 'home_office';
    falarVozVagas('Salário anotado. A vaga é home office? Fala sim ou não.');
    return;
  }

  if(estado.etapa === 'home_office'){
    const sim = ehSimVagas(t);
    estado.dados.home_office = sim;
    document.getElementById('vg-home-office').checked = sim;
    estado.etapa = 'sem_experiencia';
    falarVozVagas((sim ? 'Home office sim. ' : 'Home office não. ') + 'Aceita candidato sem experiência? Fala sim ou não.');
    return;
  }

  if(estado.etapa === 'sem_experiencia'){
    const sim = ehSimVagas(t);
    estado.dados.sem_experiencia = sim;
    document.getElementById('vg-sem-experiencia').checked = sim;
    estado.etapa = 'confirmar_envio';
    const resumo = 'Vaga: ' + (estado.dados.titulo || '') +
      '. Tipo: ' + (estado.dados.tipo || '') +
      '. Home office: ' + (estado.dados.home_office ? 'sim' : 'não') +
      '. Sem experiência: ' + (sim ? 'sim' : 'não') +
      '. Quer publicar agora? Fala sim ou não.';
    falarVozVagas(resumo);
    return;
  }

  if(estado.etapa === 'confirmar_envio'){
    if(ehSimVagas(t) || t.includes('publicar') || t.includes('enviar')){
      falarVozVagas('Publicando a vaga. Um momento.');
      const sel = document.getElementById('vg-profissional');
      if(sel && !sel.value && meusCadastrosVagas.length > 0){
        sel.value = meusCadastrosVagas[0].id;
      }
      const fakeEvent = { preventDefault: function(){} };
      await salvarVaga(fakeEvent);
      const msgTxt = (document.getElementById('vg-msg').textContent || '');
      if(msgTxt.includes('publicada')){
        falarVozVagas('Vaga publicada com sucesso. Modo voz desligado.');
      } else {
        falarVozVagas('Houve um problema ao publicar. Os dados ficaram no formulário. Modo voz desligado.');
      }
      setTimeout(pararModoVozVagas, 3000);
    } else if(ehNaoVagas(t) || t.includes('cancelar')){
      falarVozVagas('Tudo bem. Os dados ficaram preenchidos no formulário. Você pode revisar e publicar quando quiser. Modo voz desligado.');
      setTimeout(pararModoVozVagas, 3000);
    } else {
      falarVozVagas('Não entendi. Fala sim pra publicar, ou não pra só deixar no formulário.');
    }
    return;
  }
}

window.addEventListener('pagehide', function(){
  if(_vozVagasAtiva){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
  }
});

window.addEventListener('pageshow', function(event){
  if(event.persisted){
    if(_vozVagasReconhecimento){
      try{
        _vozVagasReconhecimento.onresult = null;
        _vozVagasReconhecimento.onend = null;
        _vozVagasReconhecimento.onerror = null;
        _vozVagasReconhecimento.abort();
      } catch(e){}
      _vozVagasReconhecimento = null;
    }
    clearInterval(_vozVagasVigia);
    _vozVagasAtiva = false;
    const btn = document.getElementById('btn-modo-voz-vagas');
    if(btn) btn.style.background = '#6b46c1';
    const painel = document.getElementById('painel-modo-voz-vagas');
    if(painel) painel.style.display = 'none';
  }
});