let _vozPapoReconhecimento = null;
let _vozPapoAtiva = false;
let _vozPapoFalando = false;
const _vozPapoSynth = window.speechSynthesis;
let _estadoVozPapo = { etapa: 'lista' }; // lista | conversa | ditando

// ---------- MODO INTÉRPRETE (surdo escreve/lê, cego fala/ouve) ----------
// Liga duas coisas que já existem separadamente e deixa PERMANENTE (até
// desativar com o PIN): mensagem de voz sempre mostra a transcrição em
// texto (isso já é automático, sempre), e mensagem de texto sempre é lida
// em voz alta (isso é o \"ler automático\", que passa a ficar travado
// ligado). Protegido por PIN pra desativar — assim ninguém desliga sem
// querer no meio de uma conversa importante.
let _aguardandoPinParaDesativarInterpretePapo = false;
let _lerAutomaticoAntesDoModoVozPapo = null; // guarda o valor de antes do modo voz ligar, pra devolver ao desligar
let _capturouLerAutomaticoAntesDoModoVozPapo = false; // true só quando o modo voz de fato guardou o valor de antes

function modoInterpretePapoAtivo(){
  return localStorage.getItem('papo_modo_interprete_ativo') === '1';
}

function usuarioTemPinCadastradoPapo(){
  const uid = currentUserChat && currentUserChat.id;
  if(!uid) return false;
  return !!localStorage.getItem('guiazap_pin_hash_' + uid);
}

function ativarModoInterpretePapo(){
  if(!currentUserChat){
    falarVozPapo('Entra na conta antes de ativar o modo intérprete. Sem login e sem PIN, não tem como desativar depois.');
    return;
  }
  if(!usuarioTemPinCadastradoPapo()){
    falarVozPapo('Antes de ativar o modo intérprete, cadastra um PIN de voz na Vitrine. Fala lá "cadastrar pin". Sem PIN, você ficaria preso neste modo.');
    return;
  }
  localStorage.setItem('papo_modo_interprete_ativo', '1');
  localStorage.setItem('papo_ler_automatico', '1'); // trava a leitura automática ligada
  if(typeof atualizarBotaoLerAutomaticoPapo === 'function') atualizarBotaoLerAutomaticoPapo();
  atualizarBotaoModoInterpretePapo();
  falarVozPapo('Modo intérprete ativado. Toda mensagem de voz que chegar vai mostrar o texto na tela, e toda mensagem de texto vai ser lida em voz alta, sempre — mesmo depois de fechar e abrir o app de novo. Pra desativar, fala "modo normal" e depois o seu PIN.');
}

// Versão por toque do mesmo botão — não precisava de comando de voz, e sem
// um botão visível esse recurso ficava impossível de achar sem lembrar da
// frase exata. Pra ATIVAR não precisa de PIN nenhum (só desativar exige,
// por segurança). Pra DESATIVAR pede o PIN digitado, em vez de falado.
function toggleModoInterpretePapoPorToque(){
  if(modoInterpretePapoAtivo()){
    desativarModoInterpretePapoPorToque();
  } else {
    ativarModoInterpretePapo();
  }
}

async function desativarModoInterpretePapoPorToque(){
  if(!usuarioTemPinCadastradoPapo()){
    // Sem PIN cadastrado, não tem como ter ativado — mas por segurança,
    // se de alguma forma estiver ativo, deixa desativar direto
    localStorage.removeItem('papo_modo_interprete_ativo');
    atualizarBotaoModoInterpretePapo();
    return;
  }

  const pin = prompt('Digite seu PIN pra desativar o modo intérprete:');
  if(!pin) return;

  try{
    let data = {};
    const { data: { session } } = await supabaseClientChat.auth.getSession();
    if(session && session.access_token){
      const resp = await fetch('/.netlify/functions/verificar-pin-voz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ pin })
      });
      data = await resp.json().catch(() => ({}));
    }
    if((!session || data.error || data.motivo === 'sem_pin_cadastrado')){
      const localOk = await _pinLocalConferePapo(pin);
      if(localOk) data = { valido: true };
    }

    if(!data.valido){
      alert(data.mensagem || 'PIN incorreto.');
      return;
    }

    localStorage.removeItem('papo_modo_interprete_ativo');
    atualizarBotaoModoInterpretePapo();
    alert('Modo intérprete desativado. Voltou ao normal.');
  } catch(e){
    console.error(e);
    alert('Erro ao conferir o PIN. Tenta de novo.');
  }
}

function atualizarBotaoModoInterpretePapo(){
  const btn = document.getElementById('btn-modo-interprete-papo');
  if(!btn) return;
  const ativo = modoInterpretePapoAtivo();
  btn.textContent = ativo ? '🧏 Intérprete: LIGADO' : '🧏 Modo Intérprete (surdo-cego)';
  btn.style.color = ativo ? '#e91e63' : '';
}

async function _extrairDigitosDaFalaPapo(texto){
  if(typeof extrairDigitosFaladosComum === 'function') return extrairDigitosFaladosComum(texto);
  const mapaNumeros = { zero:'0', um:'1', uma:'1', dois:'2', duas:'2', tres:'3', três:'3', quatro:'4', cinco:'5', seis:'6', sete:'7', oito:'8', nove:'9' };
  const normalizado = normalizarVozPapo(texto).replace(/[.,;!?\-]/g, ' ');
  const palavras = normalizado.split(/\s+/);
  let digitos = '';
  palavras.forEach(palavra => {
    if(/^\d+$/.test(palavra)) digitos += palavra;
    else if(mapaNumeros[palavra] !== undefined) digitos += mapaNumeros[palavra];
  });
  return digitos;
}

async function _hashPinLocalPapo(pin, userId){
  const data = new TextEncoder().encode(String(pin) + ':' + String(userId));
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function _pinLocalConferePapo(pin){
  const uid = currentUserChat && currentUserChat.id;
  if(!uid) return false;
  const salvo = localStorage.getItem('guiazap_pin_hash_' + uid);
  if(!salvo) return false;
  const hash = await _hashPinLocalPapo(pin, uid);
  return hash === salvo;
}

async function processarComandoDesativarInterpretePapo(transcricao){
  const tCancelar = normalizarVozPapo(transcricao);
  if(tCancelar.includes('cancelar') || tCancelar.includes('deixa pra la') || tCancelar.includes('deixa pra lá')){
    _aguardandoPinParaDesativarInterpretePapo = false;
    falarVozPapo('Ok, cancelado. O modo intérprete continua ativo.');
    return;
  }

  if(!_aguardandoPinParaDesativarInterpretePapo){
    falarVozPapo('Pra desativar o modo intérprete, fala seu PIN de voz.');
    _aguardandoPinParaDesativarInterpretePapo = true;
    return;
  }

  const pinFalado = (typeof juntarDigitosFaladosComum === 'function')
    ? juntarDigitosFaladosComum(transcricao, 'pin_papo', 4)
    : await _extrairDigitosDaFalaPapo(transcricao);
  if(pinFalado === null) return; // falou só um pedaço — espera o resto
  if(!pinFalado || pinFalado.length < 4){
    falarVozPapo('Não entendi o PIN. Fala os números de novo, ou fala "cancelar".');
    return;
  }

  try{
    let data = {};
    const { data: { session } } = await supabaseClientChat.auth.getSession();
    if(session && session.access_token){
      const resp = await fetch('/.netlify/functions/verificar-pin-voz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ pin: pinFalado })
      });
      data = await resp.json().catch(() => ({}));
    }
    if((!session || data.error || data.motivo === 'sem_pin_cadastrado')){
      const localOk = await _pinLocalConferePapo(pinFalado);
      if(localOk) data = { valido: true };
    }

    if(!data.valido){
      falarVozPapo(data.mensagem || 'PIN incorreto. Fala de novo.');
      return;
    }

    _aguardandoPinParaDesativarInterpretePapo = false;
    localStorage.removeItem('papo_modo_interprete_ativo');
    if(typeof atualizarBotaoModoInterpretePapo === 'function') atualizarBotaoModoInterpretePapo();
    falarVozPapo('Modo intérprete desativado. Voltou ao normal.');
  } catch(e){
    console.error(e);
    falarVozPapo('Erro ao conferir o PIN. Tenta de novo.');
  }
}

function normalizarVozPapo(str){
  return (str || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function toggleModoVozPapo(){
  if(_vozPapoAtiva) pararModoVozPapo();
  else iniciarModoVozPapo();
}

let _aguardandoAtivacaoPapo = false;
let _vozPapoUltimoSinalDeVida = 0;
let _vozPapoVigia = null;
let _vozPapoTentativasReconexao = 0;

function iniciarModoVozPapo(retomandoAutomaticamente){
  const Api = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!Api){
    alert('Use o Chrome para o modo voz.');
    return;
  }
  _vozPapoAtiva = true;
  window._vozPapoAtiva = true;
  if(typeof ativarModoVozPermanente === 'function') ativarModoVozPermanente();

  // Quem liga o modo voz claramente precisa ouvir tudo — liga a leitura
  // automática sozinha enquanto o modo voz estiver ativo, sem precisar
  // mexer em outro botão separado. Guarda o valor de antes pra devolver
  // certinho quando desligar (não força a preferência de quem usa por toque).
  if(!modoInterpretePapoAtivo()){
    _lerAutomaticoAntesDoModoVozPapo = localStorage.getItem('papo_ler_automatico');
    _capturouLerAutomaticoAntesDoModoVozPapo = true;
    localStorage.setItem('papo_ler_automatico', '1');
    if(typeof atualizarBotaoLerAutomaticoPapo === 'function') atualizarBotaoLerAutomaticoPapo();
  }

  _estadoVozPapo = { etapa: conversaAtual ? 'conversa' : 'lista' };
  const vindoDiretoPapo = typeof consumirRetomarModoVozDireto === 'function' && consumirRetomarModoVozDireto();
  _aguardandoAtivacaoPapo = !!retomandoAutomaticamente && !vindoDiretoPapo;
  _vozPapoTentativasReconexao = 0;
  const painel = document.getElementById('painel-modo-voz-papo');
  if(painel) painel.style.display = 'block';
  const btn = document.getElementById('btn-modo-voz-papo');
  if(btn) btn.style.background = '#a4402f';

  _criarReconhecimentoPapo(Api);
  _iniciarVigiaVozPapo(Api);
  if(typeof iniciarBiometriaSeConfigurada === 'function') iniciarBiometriaSeConfigurada();

  if(_aguardandoAtivacaoPapo){
    falarVozPapo('Modo voz em espera. Fala "ativar" pra começar.');
    return;
  }

  // Espera o carregamento inicial da página terminar de verdade (inclusive
  // abrir uma conversa específica vinda da URL, se for o caso) antes de
  // decidir o que falar — sem isso, corria o risco de dizer "zero
  // conversas" bem no instante em que uma conversa estava sendo aberta.
  const _falarSaudacaoPapo = () => {
    // Veio pra mandar um produto/contato ("enviar no chat"): pergunta pra quem
    if(_overlayCompartilharAbertoPapo()){ _falarOpcoesCompartilharPapo(); return; }
    _estadoVozPapo.etapa = conversaAtual ? 'conversa' : 'lista';
    if(conversaAtual){
      falarVozPapo('Papo. Conversa aberta com ' + (outroLadoNomeAtual || 'contato') + '. Diga atendimento por voz pra fazer um pedido falando naturalmente, ou falar, ouvir, ligar, voltar.');
    } else {
      const n = (typeof conversasCarregadasCache !== 'undefined' && conversasCarregadasCache) ? conversasCarregadasCache.length : 0;
      falarVozPapo('Papo. Você tem ' + n + ' conversas. Diga listar, ou o nome da pessoa para abrir. Fala "guiazap" ou qualquer outro comando de navegação pra sair.');
    }
  };

  if(typeof _prontoParaVozPapo !== 'undefined' && _prontoParaVozPapo){
    _prontoParaVozPapo.then(_falarSaudacaoPapo);
  } else {
    _falarSaudacaoPapo();
  }
}

function _criarReconhecimentoPapo(Api){
  _vozPapoReconhecimento = new Api();
  _vozPapoReconhecimento.lang = 'pt-BR';
  _vozPapoReconhecimento.continuous = true;
  _vozPapoReconhecimento.interimResults = false;

  _vozPapoReconhecimento.onstart = () => {
    _vozPapoUltimoSinalDeVida = Date.now();
    _vozPapoTentativasReconexao = 0;
  };

  _vozPapoReconhecimento.onresult = (event) => {
    _vozPapoUltimoSinalDeVida = Date.now();
    if(!_vozPapoAtiva) return;
    const ultimo = event.results[event.results.length - 1];
    if(!ultimo || !ultimo.isFinal) return;
    const texto = (ultimo[0] && ultimo[0].transcript || '').trim();
    if(!texto) return;
    const trans = document.getElementById('voz-papo-transcricao');
    if(trans) trans.textContent = '"' + texto + '"';

    if(_aguardandoAtivacaoPapo){
      const t = normalizarVozPapo(texto);
      if(t.includes('ativar') || t.includes('guiazap')){
        _aguardandoAtivacaoPapo = false;
        falarVozPapo('Modo voz ativado.');
      } else {
        falarVozPapo('Fala "ativar" pra começar.');
      }
      return;
    }

    processarComandoVozPapo(texto);
  };
  _vozPapoReconhecimento.onend = () => {
    _vozPapoUltimoSinalDeVida = Date.now();
    if(_vozPapoAtiva && !_vozPapoFalando){
      try{ _vozPapoReconhecimento.start(); } catch(e){}
    }
  };
  _vozPapoReconhecimento.onerror = (event) => {
    if(event.error === 'not-allowed'){
      falarVozPapo('Preciso de permissão pra usar o microfone. Se você já permitiu antes e continua aparecendo, verifica as permissões do aplicativo nas configurações do celular.');
      pararModoVozPapo();
      return;
    }
    _vozPapoUltimoSinalDeVida = Date.now();
    if(_vozPapoAtiva && (event.error === 'no-speech' || event.error === 'aborted' || event.error === 'network')){
      setTimeout(() => { try{ _vozPapoReconhecimento.start(); } catch(e){} }, 400);
    }
  };
  try{ _vozPapoReconhecimento.start(); } catch(e){}
  _vozPapoUltimoSinalDeVida = Date.now();
}

function _iniciarVigiaVozPapo(Api){
  clearInterval(_vozPapoVigia);
  _vozPapoVigia = setInterval(() => {
    if(!_vozPapoAtiva){ clearInterval(_vozPapoVigia); return; }
    if(_vozPapoFalando) return;

    const semSinalHa = Date.now() - _vozPapoUltimoSinalDeVida;
    if(semSinalHa > 8000){
      _vozPapoTentativasReconexao++;
      console.warn('modo voz do Papo parece ter travado, recriando (tentativa ' + _vozPapoTentativasReconexao + ')');
      try{ _vozPapoReconhecimento.onend = null; _vozPapoReconhecimento.onerror = null; _vozPapoReconhecimento.stop(); } catch(e){}
      _criarReconhecimentoPapo(Api);

      if(_vozPapoTentativasReconexao === 2){
        falarVozPapo('O microfone parou de responder. Reconectando...');
      }
    }
  }, 4000);
}

function pararModoVozPapo(){
  _vozPapoAtiva = false;
  window._vozPapoAtiva = false;
  if(typeof desativarModoVozPermanente === 'function') desativarModoVozPermanente();

  // Devolve a leitura automática pro que estava antes de ligar o modo voz
  // (a não ser que o modo intérprete esteja travando ligado, que continua valendo)
  if(!modoInterpretePapoAtivo() && _capturouLerAutomaticoAntesDoModoVozPapo){
    if(_lerAutomaticoAntesDoModoVozPapo === null){
      localStorage.removeItem('papo_ler_automatico');
    } else {
      localStorage.setItem('papo_ler_automatico', _lerAutomaticoAntesDoModoVozPapo);
    }
    if(typeof atualizarBotaoLerAutomaticoPapo === 'function') atualizarBotaoLerAutomaticoPapo();
  }
  _lerAutomaticoAntesDoModoVozPapo = null;
  _capturouLerAutomaticoAntesDoModoVozPapo = false;

  clearInterval(_vozPapoVigia);
  if(typeof pararBiometriaSeAtiva === 'function') pararBiometriaSeAtiva();
  if(_vozPapoReconhecimento){
    _vozPapoReconhecimento.onresult = null;
    _vozPapoReconhecimento.onend = null;
    _vozPapoReconhecimento.onerror = null;
    try{ _vozPapoReconhecimento.abort(); } catch(e){}
    _vozPapoReconhecimento = null;
  }
  if(_vozPapoSynth) _vozPapoSynth.cancel();
  const painel = document.getElementById('painel-modo-voz-papo');
  if(painel) painel.style.display = 'none';
  const btn = document.getElementById('btn-modo-voz-papo');
  if(btn) btn.style.background = '#6b46c1';
}

function falarVozPapo(texto, aoTerminar){
  if(!_vozPapoSynth) return;
  _vozPapoFalando = true;
  const status = document.getElementById('voz-papo-status');
  if(status) status.textContent = texto;
  _vozPapoSynth.cancel();
  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  fala.rate = 1;
  fala.onend = () => {
    _vozPapoFalando = false;
    if(status) status.textContent = 'Pode falar...';
    if(_vozPapoAtiva && _vozPapoReconhecimento){
      try{ _vozPapoReconhecimento.start(); } catch(e){}
    }
    if(typeof aoTerminar === 'function') aoTerminar();
  };
  fala.onerror = () => { _vozPapoFalando = false; };
  _vozPapoSynth.speak(fala);
  // Rede de segurança caso o "onend" da fala não dispare (acontece às
  // vezes) — calculado pelo tamanho do texto, senão falas longas (tipo
  // listar várias conversas) religavam o microfone ainda no meio da fala,
  // fazendo o site "ouvir" a própria voz e confundir tudo.
  setTimeout(() => {
    _vozPapoFalando = false;
    if(_vozPapoAtiva && _vozPapoReconhecimento){
      try{ _vozPapoReconhecimento.start(); } catch(e){}
    }
  }, Math.max(6000, (texto || '').length * 90));
}

function listarConversasEmVoz(){
  const lista = (typeof conversasCarregadasCache !== 'undefined' && conversasCarregadasCache) ? conversasCarregadasCache : [];
  if(!lista.length) return 'Nenhuma conversa ainda. Diga adicionar contato e fale o código.';
  const nomes = lista.slice(0, 8).map(c => c.nomeExibido).filter(Boolean);
  const extra = lista.length - nomes.length;
  return extra > 0
    ? 'Conversas: ' + nomes.join(', ') + ', e mais ' + extra + '.'
    : 'Conversas: ' + nomes.join(', ') + '. Diga o nome para abrir.';
}

function acharConversaPorNome(fala){
  const t = normalizarVozPapo(fala);
  const lista = conversasCarregadasCache || [];

  // 1) Match exato ou uma string contida na outra — o caso mais confiável
  const exata = lista.find(c => {
    const n = normalizarVozPapo(c.nomeExibido || '');
    return n && (n === t || n.includes(t) || t.includes(n));
  });
  if(exata) return exata;

  // 2) Nenhum bateu perfeito — tenta por palavras, mas exige que TODAS as
  // palavras relevantes da fala apareçam no nome (não só uma). Isso evita
  // pegar o contato errado só porque uma palavra genérica (tipo
  // "mercearia") aparece em vários nomes diferentes.
  const palavrasFala = t.split(' ').filter(p => p.length > 2);
  if(palavrasFala.length === 0) return null;

  const candidatos = lista.filter(c => {
    const n = normalizarVozPapo(c.nomeExibido || '');
    return n && palavrasFala.every(p => n.includes(p));
  });
  if(candidatos.length === 1) return candidatos[0];

  // 3) Pelo som: "irmãos bocozão" x "Irmãos bocosao", "mercearia peixes
  // bar" x "Merceariapexesbar" — só se uma ficar bem na frente das outras
  if(typeof _similaridadeNomePapo === 'function'){
    const notas = lista.map(c => ({ c, p: _similaridadeNomePapo(t.replace(/[^a-z0-9 ]/g, ' ').trim(), normalizarVozPapo(c.nomeExibido || '').replace(/[^a-z0-9 ]/g, ' ').trim()) }))
      .sort((a, b) => b.p - a.p);
    if(notas.length && notas[0].p >= 0.75 && (notas.length === 1 || notas[0].p - notas[1].p >= 0.08 || normalizarVozPapo(notas[0].c.nomeExibido) === normalizarVozPapo(notas[1].c.nomeExibido))) return notas[0].c;
  }

  // Ainda ambíguo (nenhum bateu todas as palavras, ou bateu mais de um) —
  // melhor não adivinhar errado do que abrir a conversa errada
  return null;
}

// ---- "Enviar pra quem?" por voz -------------------------------------
// Quando chega no Papo pra mandar um produto ou contato, a janela de
// escolher a conversa abre. Antes não dava pra escolher falando e o modo
// voz ficava parado; agora ele fala os nomes e entende a escolha.
function _overlayCompartilharAbertoPapo(){
  const o = document.getElementById('overlay-compartilhar');
  return !!(o && o.classList.contains('aberto'));
}

function _itensCompartilharPapo(){
  return Array.from(document.querySelectorAll('#compartilhar-lista-conversas .item-conversa')).map(el => {
    const n = el.querySelector('.nome-conversa');
    return { el, nome: (n ? n.textContent : el.textContent).trim() };
  }).filter(x => x.nome);
}

function _falarOpcoesCompartilharPapo(tentativa){
  tentativa = tentativa || 0;
  const itens = _itensCompartilharPapo();
  const titulo = (document.getElementById('compartilhar-preview') || {}).textContent || 'isso';
  if(!itens.length && tentativa < 10){ setTimeout(() => _falarOpcoesCompartilharPapo(tentativa + 1), 500); return; }
  if(!itens.length){ falarVozPapo('Você ainda não tem conversas pra mandar ' + titulo + '. Toca em adicionar novo contato por código.'); return; }
  const nomes = [...new Set(itens.map(i => i.nome))];
  const lista = nomes.slice(0, 12).map((n, i) => (i + 1) + ', ' + n).join('; ');
  falarVozPapo('Pra quem você quer mandar ' + titulo + '? ' + lista + (nomes.length > 12 ? '; e mais ' + (nomes.length - 12) : '') + '. Fala o nome ou o número, ou "cancelar".');
}

// Devolve true se tratou a fala (só quando a janela está aberta)
function tratarFalaCompartilharPapo(transcricao){
  if(!_overlayCompartilharAbertoPapo()) return false;
  const t = normalizarVozPapo(transcricao).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if(/^(cancelar|cancela|sair|nao|esquece|deixa pra la|voltar)\b/.test(t)){
    if(typeof fecharOverlayCompartilhar === 'function') fecharOverlayCompartilhar();
    falarVozPapo('Ok, não mandei.');
    return true;
  }
  if(/^(quem|lista|listar|repete|repetir|opcoes|quais)/.test(t)){ _falarOpcoesCompartilharPapo(); return true; }
  const fala = t.replace(/\b(pra|para|pro|o|a|mandar|manda|enviar|envia|pro|com|no|na)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if(!fala) return true;
  const itens = _itensCompartilharPapo();
  const norm = x => normalizarVozPapo(x).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  // Escolha pelo número da lista ("3", "número três", "o terceiro")
  const nomesLista = [...new Set(itens.map(i => i.nome))];
  const numero = _numeroEscolhaPapo(fala);
  if(numero && numero <= nomesLista.length){
    const alvo = itens.find(i => i.nome === nomesLista[numero - 1]);
    falarVozPapo('Mandando pra ' + alvo.nome + '...');
    alvo.el.click();
    return true;
  }
  let achados = itens.filter(i => norm(i.nome) === fala);
  if(!achados.length) achados = itens.filter(i => norm(i.nome).includes(fala) || fala.includes(norm(i.nome)));
  if(!achados.length){
    const palavras = fala.split(' ').filter(w => w.length > 2);
    achados = itens.filter(i => palavras.length && palavras.every(w => norm(i.nome).includes(w)));
  }
  // Parecido no som: o reconhecimento escreve "Gladstone" pra "Gladistone",
  // "Cláudio" pra "Claudir", "Antônio" sem acento... compara pelo som
  if(!achados.length){
    const pont = itens.map(i => ({ i, p: _similaridadeNomePapo(fala, norm(i.nome)) })).sort((a, b) => b.p - a.p);
    if(pont.length && pont[0].p >= 0.7){
      const melhorNome = norm(pont[0].i.nome);
      achados = pont.filter(x => x.p >= pont[0].p - 0.06 || norm(x.i.nome) === melhorNome).map(x => x.i);
    }
  }
  // nomes repetidos (ex: duas conversas com a mesma pessoa) contam como um
  const nomesUnicos = [...new Set(achados.map(a => norm(a.nome)))];
  if(nomesUnicos.length === 1){
    falarVozPapo('Mandando pra ' + achados[0].nome + '...');
    achados[0].el.click();
    return true;
  }
  if(nomesUnicos.length > 1){
    falarVozPapo('Tem mais de um: ' + [...new Set(achados.map(a => a.nome))].join(', ') + '. Fala o nome completo.');
    return true;
  }
  falarVozPapo('Não achei ' + fala + ' nas suas conversas. Fala o número da pessoa na lista, ou "quem" pra eu repetir os nomes, ou "cancelar".');
  return true;
}

function _numeroEscolhaPapo(t){
  const m = t.match(/^(?:numero |opcao |o |a )?(\d{1,2})(?:o|a)?$/);
  if(m) return parseInt(m[1], 10);
  const palavras = { um: 1, uma: 1, primeiro: 1, primeira: 1, dois: 2, duas: 2, segundo: 2, segunda: 2, tres: 3, terceiro: 3, terceira: 3, quatro: 4, quarto: 4, quarta: 4, cinco: 5, quinto: 5, quinta: 5, seis: 6, sexto: 6, sexta: 6, sete: 7, setimo: 7, setima: 7, oito: 8, oitavo: 8, oitava: 8, nove: 9, nono: 9, nona: 9, dez: 10, decimo: 10, decima: 10, onze: 11, doze: 12 };
  const w = t.replace(/^(numero|opcao|o|a) /, '').trim();
  return palavras[w] || null;
}
function _somNomePapo(w){
  return w.replace(/ph/g, 'f').replace(/ch/g, 'x').replace(/lh/g, 'li').replace(/nh/g, 'ni').replace(/h/g, '')
    .replace(/y/g, 'i').replace(/w/g, 'v').replace(/k/g, 'c').replace(/qu/g, 'c').replace(/[sz]/g, 's')
    .replace(/(.)\1+/g, '$1').replace(/e/g, 'i').replace(/o/g, 'u');
}
function _distanciaPapo(a, b){
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for(let j = 1; j <= b.length; j++) d[0][j] = j;
  for(let i = 1; i <= a.length; i++) for(let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function _similaridadeNomePapo(fala, nome){
  const fw = fala.split(' ').filter(w => w.length > 1).map(_somNomePapo);
  const nw = nome.split(' ').filter(w => w.length > 1).map(_somNomePapo);
  if(!fw.length || !nw.length) return 0;
  const notas = fw.map(f => Math.max(...nw.map(n => 1 - _distanciaPapo(f, n) / Math.max(f.length, n.length))));
  const porPalavra = notas.reduce((s, x) => s + x, 0) / notas.length;
  // nome grudado ("Merceariapexesbar") x falado separado ("mercearia pexes bar")
  const fj = fw.join(''), nj = nw.join('');
  const junto = 1 - _distanciaPapo(fj, nj) / Math.max(fj.length, nj.length);
  return Math.max(porPalavra, junto);
}

async function processarComandoVozPapo(transcricao){
  if(_vozPapoSynth) try{ _vozPapoSynth.cancel(); } catch(e){}
  _vozPapoFalando = false;
  const t = normalizarVozPapo(transcricao);

  if(tratarFalaCompartilharPapo(transcricao)) return;

  // Prioridade MÁXIMA: se estamos esperando o PIN pra desativar o modo
  // intérprete, essa fala é o PIN — nada mais é processado. Proteção
  // extra: se por algum motivo isso ficou ligado sem o modo intérprete
  // estar realmente ativo, desliga sozinho aqui.
  if(_aguardandoPinParaDesativarInterpretePapo && !modoInterpretePapoAtivo()){
    _aguardandoPinParaDesativarInterpretePapo = false;
  }
  if(_aguardandoPinParaDesativarInterpretePapo){
    await processarComandoDesativarInterpretePapo(transcricao);
    return;
  }

  // Tela de ligação aberta — inclusive enquanto ainda está chamando
  // ("Ligando..."), quando a conexão ainda não existe. Antes só contava a
  // conexão pronta, e "desligar" chamando não fazia nada.
  const _overlayChamadaP = document.getElementById('overlay-chamada');
  const _telaLigacaoAberta = !!(_overlayChamadaP && _overlayChamadaP.classList.contains('aberto'));
  const _ativaVisivel = _telaLigacaoAberta && (document.getElementById('chamada-ativa-view') || {}).style && document.getElementById('chamada-ativa-view').style.display !== 'none';
  const _recebendoLigacao = _telaLigacaoAberta && !_ativaVisivel;
  const _emChamadaAtiva = (typeof peerConnectionAtual !== 'undefined' && peerConnectionAtual !== null) || _ativaVisivel;
  const _pedeDesligarP = /^(desliga|desligar|desligue|desligo|encerra|encerrar|encerre|cancela|cancelar|cancele|para de ligar|parar a ligacao|tchau|finalizar|finaliza|corta|cortar|nao quero mais)\b|\b(desligar|encerrar|cancelar|finalizar|cortar) a (ligacao|chamada)\b|\bdesliga (a )?(ligacao|chamada)\b/.test(t);

  // Ligação chegando: atender ou recusar falando
  if(_recebendoLigacao){
    if(/^(atender|atende|atendo|aceitar|aceita|sim|pode|alo|oi)\b/.test(t)){
      if(typeof aceitarChamada === 'function') aceitarChamada();
      return;
    }
    if(_pedeDesligarP || /^(recusar|recusa|nao|nao atender|agora nao)\b/.test(t)){
      falarVozPapo('Recusei a ligação.');
      if(typeof recusarChamada === 'function') recusarChamada();
      return;
    }
  }

  // Se tem uma ligação rolando agora, "desligar"/"encerrar" tem que
  // encerrar a CHAMADA, não desligar o modo voz — são dois sentidos
  // diferentes da mesma palavra, e a ligação sempre tem prioridade aqui.
  if(_emChamadaAtiva && _pedeDesligarP){
    falarVozPapo('Encerrando a ligação.');
    if(typeof encerrarChamada === 'function') encerrarChamada(true);
    return;
  }
  // O reconhecimento às vezes ouve só "ligar" quando a pessoa falou
  // "desligar" — numa ligação que já está acontecendo, "ligar" não faz sentido
  if(_emChamadaAtiva && /^(ligar|liga|ligue)$/.test(t)){
    falarVozPapo('A ligação já está acontecendo. Pra encerrar, fala "encerrar".');
    return;
  }
  if(_emChamadaAtiva && /^(mudo|mutar|ficar mudo|desligar (o )?microfone|ligar (o )?microfone|tirar (o )?mudo)\b/.test(t)){
    if(typeof alternarMudo === 'function') alternarMudo();
    return;
  }
  if(_emChamadaAtiva && /^(viva voz|alto falante|auto falante)\b/.test(t)){
    if(typeof toggleVivaVoz === 'function') toggleVivaVoz();
    return;
  }

  // "Ligar"/"vídeo" tem prioridade ALTA, mesmo no meio de outra coisa (tipo
  // ditando uma mensagem ou fazendo um pedido natural) — SE for dito como
  // frase curta e clara (não uma sentença longa que só contém a palavra no
  // meio, que aí é conteúdo mesmo, não comando). Sem isso, pedir "liga pro
  // Zé" enquanto está no meio de ditar um endereço virava texto do
  // endereço, em vez de realmente iniciar a ligação.
  //
  // Exceção: se a pessoa está DITANDO uma mensagem livre (onde ela pode
  // genuinamente querer ESCREVER a palavra "ligar", tipo "pode ligar pra
  // mim depois"), uma palavra sozinha e ambígua não decide sozinha — pergunta.
  if(!_emChamadaAtiva && transcricao.trim().split(/\s+/).length <= 4){
    const _ehSoAPalavraAmbigua = t === 'ligar' || t === 'liga';
    const _precisaConfirmar = _ehSoAPalavraAmbigua && _estadoVozPapo.etapa === 'ditando';

    if(_precisaConfirmar){
      _estadoVozPapo.etapaAnterior = _estadoVozPapo.etapa;
      _estadoVozPapo.etapa = 'confirmar_ligar_ou_texto';
      falarVozPapo('Você quer que eu ligue agora, ou é pra escrever "ligar" na mensagem?');
      return;
    }

    if(t === 'ligar' || t === 'liga' || t === 'me liga' || t === 'faz uma ligacao' || t === 'faz a ligacao' || t === 'chamada de voz' || t === 'quero ligar'){
      if(!conversaAtual){
        falarVozPapo('Abra uma conversa primeiro.');
      } else if(typeof iniciarChamada === 'function'){
        _estadoVozPapo.etapa = 'conversa';
        falarVozPapo('Ligando.');
        iniciarChamada(false);
      }
      return;
    }
    if(t === 'video' || t === 'vídeo' || t === 'chamada de video' || t === 'chamada de vídeo' || t === 'liga com video' || t === 'liga com vídeo'){
      if(!conversaAtual){
        falarVozPapo('Abra uma conversa primeiro.');
      } else if(typeof iniciarChamada === 'function'){
        _estadoVozPapo.etapa = 'conversa';
        falarVozPapo('Iniciando chamada de vídeo.');
        iniciarChamada(true);
      }
      return;
    }

    // "Cancelar"/"esquece isso"/"deixa pra lá", curtos, também interrompem
    // QUALQUER etapa (ditando, endereço, cardápio, atendimento) — igual
    // duas pessoas conversando de verdade: dá pra mudar de assunto no meio
    // sem o que foi dito virar "dado" gravado por engano.
    if(t === 'cancelar' || t === 'esquece isso' || t === 'deixa pra la' || t === 'deixa pra lá' || t === 'muda de assunto'){
      _estadoVozPapo.etapa = conversaAtual ? 'conversa' : 'lista';
      falarVozPapo('Ok, cancelado. Pode pedir outra coisa.');
      return;
    }

    // Pedido claro de navegar pra outra página — mesma prioridade, mesmo
    // no meio de preencher algo. Sem isso, falar "abre a vitrine" no meio
    // de ditar o endereço virava o nome da rua.
    if(typeof verificarNavegacaoUniversalPorVoz === 'function'){
      const destinoInterrupt = verificarNavegacaoUniversalPorVoz(t, 'chat.html');
      if(destinoInterrupt){
        _estadoVozPapo.etapa = conversaAtual ? 'conversa' : 'lista';
        localStorage.setItem('retomarModoVozAoCarregar', '1');
        falarVozPapo(destinoInterrupt.fala);
        setTimeout(() => { window.location.href = destinoInterrupt.url; }, 1200);
        return;
      }
    }
  }

  const _ehPararP = /\b(fechar|fecha|desligar|desliga|desativar|desativa|sair d[oa]|encerrar|encerra|parar|para|terminar)( o| a)? (comando|modo|funcao|microfone) (de |por |do )?voz\b/.test(t) || t === 'parar' || (!_emChamadaAtiva && t === 'desligar') || t === 'sair do modo voz' || t === 'desativar' || t.includes('desativar modo voz') || t.includes('desativar o modo voz') || t.includes('cala boca') || t.includes('fica quieto') || t.includes('fique quieto');
  if(!_ehPararP && typeof comandoDeVozAutorizado === 'function' && !comandoDeVozAutorizado()){
    return;
  }

  if(/\b(fechar|fecha|desligar|desliga|desativar|desativa|sair d[oa]|encerrar|encerra|parar|para|terminar)( o| a)? (comando|modo|funcao|microfone) (de |por |do )?voz\b/.test(t) || (!_emChamadaAtiva && t === 'desligar') || t === 'sair do modo voz' || t === 'desativar' || t.includes('desativar modo voz') || t.includes('desativar o modo voz') || t.includes('cala boca') || t.includes('fica quieto') || t.includes('fique quieto')){
    falarVozPapo('Modo voz desligado.');
    setTimeout(pararModoVozPapo, 1200);
    return;
  }
  if(t === 'parar'){
    _estadoVozPapo.etapa = 'conversa';
    falarVozPapo('Ok. Modo voz continua ativo, pode pedir outra coisa.');
    return;
  }

  // Modo intérprete: liga a leitura automática de texto e a transcrição
  // de áudio de forma permanente, pensado pra uma conversa entre uma
  // pessoa surda e uma pessoa cega. Desativar exige o PIN de propósito.
  if(t.includes('modo interprete') || t.includes('modo intérprete') || t.includes('modo tradutor')){
    if(modoInterpretePapoAtivo()){
      falarVozPapo('O modo intérprete já está ativado.');
    } else {
      ativarModoInterpretePapo();
    }
    return;
  }
  if(t === 'modo normal' || t.includes('desativar modo interprete') || t.includes('desativar modo intérprete')){
    if(!modoInterpretePapoAtivo()){
      falarVozPapo('O modo intérprete já está desativado. Já está no modo normal.');
    } else {
      await processarComandoDesativarInterpretePapo(transcricao);
    }
    return;
  }

  // Comando de navegação universal — funciona igual em todas as páginas
  // com modo voz (a lista fica em js/comandos-navegacao-voz.js). Só checa
  // fora das etapas de ditado/pedido (atendimento, ditando, endereço,
  // cardápio) — senão um pedido que mencione "blog" ou "vagas" ia
  // disparar navegação sem querer.
  const _etapasDeDadosPapo = ['atendimento', 'ditando', 'endereco_rua', 'endereco_numero', 'endereco_bairro', 'endereco_cidade', 'endereco_estado', 'endereco_referencia', 'escolhendo_direto_cardapio', 'navegando_cardapio'];
  if(!_etapasDeDadosPapo.includes(_estadoVozPapo.etapa) && typeof verificarNavegacaoUniversalPorVoz === 'function'){
    const destinoUniversal = verificarNavegacaoUniversalPorVoz(t, 'chat.html');
    if(destinoUniversal){
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      falarVozPapo(destinoUniversal.fala);
      setTimeout(() => { window.location.href = destinoUniversal.url; }, 1200);
      return;
    }
  }

  if(_estadoVozPapo.etapa === 'escolhendo_direto_cardapio'){
    if(t === 'sair do atendimento' || t === 'sair' || t === 'parar' || t === 'parar aqui'){
      _estadoVozPapo.etapa = 'atendimento';
      falarVozPapo('Saindo do cardápio. Fala atendimento por voz pra ver de novo, ou finalizar pra fechar o pedido.');
      return;
    }

    if(t === 'finalizar'){
      _estadoVozPapo.etapa = 'atendimento';
      if(typeof enviarQualquerMensagem === 'function') await enviarQualquerMensagem({ tipo: 'texto', texto: 'finalizar' });
      return;
    }

    // Escolheu ouvir o cardápio item por item
    if(t.includes('ler') || t.includes('ouvir') || t === 'ler cardapio' || t === 'ouvir cardapio'){
      _estadoVozPapo.etapa = 'navegando_cardapio';
      _estadoVozPapo.indiceCardapio = 0;
      falarVozPapo('Vou falar um item de cada vez.', () => falarItemCardapioAtualPorVoz());
      return;
    }

    // Respondendo à sugestão de bebida com "não"
    if(t === 'nao' || t === 'não' || t === 'nao quero' || t === 'não quero'){
      falarVozPapo('Combinado. Mais alguma coisa? Fala outro item, ou finalizar.');
      return;
    }
    if(t === 'sim'){
      // "Sim" sozinho, sem dizer qual bebida — pede pra especificar
      const bebidas = _estadoVozPapo.itensCardapio.filter(_itemPareceBebida);
      if(bebidas.length === 1){
        const indiceBebida = _estadoVozPapo.itensCardapio.indexOf(bebidas[0]);
        await _adicionarItemCardapioPorVoz(indiceBebida, _estadoVozPapo.itensCardapio);
        return;
      }
      _listarOpcoesCardapioPorVoz(bebidas.map((item, i) => ({ item, indice: _estadoVozPapo.itensCardapio.indexOf(item) })));
      return;
    }

    // Tenta achar o que a pessoa falou no cardápio — por nome exato de um
    // produto, ou por categoria (pizza, lanche, bebida, etc)
    const busca = _buscarNoCardapioPorVoz(_estadoVozPapo.itensCardapio, transcricao);

    if(busca.tipo === 'produto'){
      const { indice } = busca.resultados[0];
      await _adicionarItemCardapioPorVoz(indice, _estadoVozPapo.itensCardapio);
      return;
    }

    if(busca.tipo === 'categoria'){
      _listarOpcoesCardapioPorVoz(busca.resultados);
      return;
    }

    falarVozPapo('Não achei isso no cardápio. Fala o nome do prato, o tipo (tipo "pizza"), ou "ler cardápio" pra eu ler tudo.');
    return;
  }

  if(_estadoVozPapo.etapa === 'escolhendo_forma_endereco'){
    if(t.includes('localizacao') || t.includes('gps') || t.includes('atual')){
      await _usarLocalizacaoAtualPorVoz();
      return;
    }
    if(t.includes('falar') || t.includes('endereco') || t.includes('digitar') || t.includes('escrever')){
      _iniciarEnderecoPassoAPasso();
      return;
    }
    falarVozPapo('Não entendi. Fala "localização atual" pra eu usar o GPS, ou "falar endereço" pra dizer parte por parte.');
    return;
  }

  if(_estadoVozPapo.etapa === 'endereco_rua'){
    if(transcricao.trim().length < 2){ falarVozPapo('Não entendi. Qual o nome da rua?'); return; }
    _estadoVozPapo.enderecoPartes.rua = transcricao.trim();
    _estadoVozPapo.etapa = 'endereco_numero';
    falarVozPapo('Ok, ' + transcricao.trim() + '. Qual o número?');
    return;
  }

  if(_estadoVozPapo.etapa === 'endereco_numero'){
    const numero = converterEscolhaFaladaEmNumeros(transcricao) || transcricao.trim();
    _estadoVozPapo.enderecoPartes.numero = numero;
    _estadoVozPapo.etapa = 'endereco_bairro';
    falarVozPapo('Ok, número ' + numero + '. Qual o bairro?');
    return;
  }

  if(_estadoVozPapo.etapa === 'endereco_bairro'){
    if(transcricao.trim().length < 2){ falarVozPapo('Não entendi. Qual o bairro?'); return; }
    _estadoVozPapo.enderecoPartes.bairro = transcricao.trim();
    _estadoVozPapo.etapa = 'endereco_cidade';
    falarVozPapo('Ok, bairro ' + transcricao.trim() + '. Qual a cidade?');
    return;
  }

  if(_estadoVozPapo.etapa === 'endereco_cidade'){
    if(transcricao.trim().length < 2){ falarVozPapo('Não entendi. Qual a cidade?'); return; }
    _estadoVozPapo.enderecoPartes.cidade = transcricao.trim();
    _estadoVozPapo.etapa = 'endereco_estado';
    falarVozPapo('Ok, ' + transcricao.trim() + '. Qual o estado? Fala a sigla, tipo Paraná ou PR.');
    return;
  }

  if(_estadoVozPapo.etapa === 'endereco_estado'){
    if(transcricao.trim().length < 2){ falarVozPapo('Não entendi. Qual o estado?'); return; }
    _estadoVozPapo.enderecoPartes.estado = transcricao.trim();
    _estadoVozPapo.etapa = 'endereco_referencia';
    falarVozPapo('Ok. Tem algum ponto de referência? Fala qual é, ou fala "não" se não tiver.');
    return;
  }

  if(_estadoVozPapo.etapa === 'endereco_referencia'){
    if(!(t === 'nao' || t === 'não' || t.includes('sem referencia'))){
      _estadoVozPapo.enderecoPartes.referencia = transcricao.trim();
    }
    falarVozPapo('Ok, endereço completo. Enviando.');
    await _finalizarEnderecoPassoAPasso();
    return;
  }

  if(_estadoVozPapo.etapa === 'navegando_cardapio'){
    clearTimeout(_estadoVozPapo.timeoutAvancoCardapio);

    if(t === 'sair do atendimento' || t === 'sair' || t === 'parar' || t === 'parar aqui'){
      _estadoVozPapo.etapa = 'atendimento';
      falarVozPapo('Saindo da navegação do cardápio. Fala atendimento por voz pra ver de novo, ou finalizar pra fechar o pedido.');
      return;
    }

    if(t === 'finalizar'){
      _estadoVozPapo.etapa = 'atendimento';
      if(typeof enviarQualquerMensagem === 'function') await enviarQualquerMensagem({ tipo: 'texto', texto: 'finalizar' });
      return;
    }

    if(t === 'proximo' || t === 'próximo' || t === 'pular' || t === 'nao' || t === 'não'){
      avancarNavegacaoCardapio();
      return;
    }

    if(t === 'quero' || t === 'sim' || t === 'esse' || t.includes('quero esse') || t.includes('adiciona') || t.includes('coloca')){
      await _adicionarItemCardapioPorVoz(_estadoVozPapo.indiceCardapio, _estadoVozPapo.itensCardapio);
      const indiceNoMomento = _estadoVozPapo.indiceCardapio;
      setTimeout(() => {
        if(_estadoVozPapo && _estadoVozPapo.etapa === 'navegando_cardapio' && _estadoVozPapo.indiceCardapio === indiceNoMomento){
          avancarNavegacaoCardapio();
        }
      }, 3500);
      return;
    }

    // Fala não reconhecida durante a navegação — avança mesmo assim, pra
    // não travar esperando algo que não vai vir
    avancarNavegacaoCardapio();
    return;
  }

  if(_estadoVozPapo.etapa === 'atendimento'){
    if(t === 'sair do atendimento' || t === 'sair' || t === 'parar atendimento' || t === 'voltar'){
      _estadoVozPapo.etapa = 'conversa';
      falarVozPapo('Saindo do atendimento por voz. Diga falar, ouvir, ligar, ou voltar.');
      return;
    }
    if(typeof enviarQualquerMensagem === 'function' && conversaAtual){
      const textoParaEnviar = converterEscolhaFaladaEmNumeros(transcricao) || _escolhaDoMenuRoboPapo(transcricao) || transcricao.trim();
      await enviarQualquerMensagem({ tipo: 'texto', texto: textoParaEnviar });
      window._ultimaMensagemFoiDitadaLivre = true;
      // Não fala nada aqui de propósito — a resposta da empresa (bot ou
      // pessoa) chega pelo tempo real e já é lida sozinha, porque a
      // leitura automática vem ligada por padrão. Falar aqui também
      // ia duplicar e atrapalhar.
    } else {
      falarVozPapo('Não consegui enviar. Tente de novo.');
    }
    return;
  }

  if(_estadoVozPapo.etapa === 'confirmar_ligar_ou_texto'){
    if(t.includes('ligue') || t.includes('liga') || t.includes('ligar') || t.includes('chamada') || t.includes('agora')){
      _estadoVozPapo.etapa = 'conversa';
      if(!conversaAtual){
        falarVozPapo('Abra uma conversa primeiro.');
      } else if(typeof iniciarChamada === 'function'){
        falarVozPapo('Ligando.');
        iniciarChamada(false);
      }
      return;
    }
    if(t.includes('escrev') || t.includes('texto') || t.includes('mensagem') || t.includes('nao') || t.includes('não')){
      _estadoVozPapo.etapa = _estadoVozPapo.etapaAnterior || 'ditando';
      falarVozPapo('Entendido. Pode continuar ditando a mensagem — a palavra "ligar" vai entrar no texto.');
      return;
    }
    falarVozPapo('Não entendi. Fala "ligar" pra eu ligar agora, ou "é texto" pra escrever a palavra na mensagem.');
    return;
  }

  if(_estadoVozPapo.etapa === 'ditando'){
    if(t === 'cancelar' || t === 'voltar'){
      _estadoVozPapo.etapa = 'conversa';
      falarVozPapo('Cancelado. Diga falar de novo quando quiser.');
      return;
    }
    if(typeof enviarQualquerMensagem === 'function' && conversaAtual){
      await enviarQualquerMensagem({ tipo: 'texto', texto: transcricao.trim() });
      window._ultimaMensagemFoiDitadaLivre = true;
      _estadoVozPapo.etapa = 'conversa';
      falarVozPapo('Mensagem enviada: ' + transcricao.trim());
    } else {
      falarVozPapo('Não consegui enviar. Tente de novo.');
    }
    return;
  }

  if(t.includes('atendimento por voz') || t.includes('fazer pedido por voz') || t.includes('modo atendimento') || t === 'atendimento'){
    if(!conversaAtual){
      falarVozPapo('Abra uma conversa primeiro. Diga o nome da empresa.');
      return;
    }
    if(typeof lerAutomaticoPapoAtivo === 'function' && !lerAutomaticoPapoAtivo() && typeof toggleLerAutomaticoPapo === 'function'){
      toggleLerAutomaticoPapo();
    }
    _estadoVozPapo.etapa = 'atendimento';
    falarVozPapo('Modo atendimento ativado. Agora é só falar seu pedido naturalmente, tipo "quero um pastel doce" ou "quero retirar no local". Pra sair, diga sair do atendimento.');
    return;
  }

  if(t.includes('listar') || t === 'conversas' || t.includes('quais conversas')){
    if(typeof fecharConversa === 'function' && conversaAtual) fecharConversa();
    _estadoVozPapo.etapa = 'lista';
    falarVozPapo(listarConversasEmVoz());
    return;
  }

  if(t.includes('adicionar contato') || t.includes('codigo') || t.includes('código')){
    if(typeof adicionarContatoPorCodigo === 'function'){
      falarVozPapo('Abrindo adicionar contato por código.');
      adicionarContatoPorCodigo();
    }
    return;
  }

  if(t === 'voltar' || t === 'lista' || t === 'papo'){
    if(conversaAtual && typeof fecharConversa === 'function'){
      fecharConversa();
      _estadoVozPapo.etapa = 'lista';
      falarVozPapo('Lista de conversas. ' + listarConversasEmVoz());
    } else if(typeof destinoVoltarPaginaVoz === 'function'){
      const d = destinoVoltarPaginaVoz();
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
      falarVozPapo('Saindo do Papo, voltando...');
      setTimeout(() => { window.location.href = d.url; }, 1200);
    } else {
      falarVozPapo('Você já está na lista de conversas. Fala "guiazap" ou qualquer outro comando de navegação pra sair.');
    }
    return;
  }

  if(t === 'falar' || t === 'mensagem' || t.includes('mandar mensagem') || t.includes('enviar mensagem')){
    if(!conversaAtual){
      falarVozPapo('Abra uma conversa primeiro. Diga o nome da pessoa.');
      return;
    }
    _estadoVozPapo.etapa = 'ditando';
    falarVozPapo('Pode falar a mensagem. Eu envio em texto, para quem não ouve conseguir ler.');
    return;
  }

  if(t === 'ouvir' || t.includes('ler mensagens') || t.includes('ler conversa')){
    if(!conversaAtual){
      falarVozPapo('Abra uma conversa primeiro.');
      return;
    }
    const bolhas = document.querySelectorAll('#chat-mensagens .bolha-msg');
    const ultimas = Array.from(bolhas).slice(-4).map(b => (b.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    falarVozPapo(ultimas.length ? ('Últimas mensagens: ' + ultimas.join('. ')) : 'Nenhuma mensagem ainda.');
    return;
  }

  if(t === 'ligar' || t.includes('chamada') || t.includes('telefon')){
    if(!conversaAtual){
      falarVozPapo('Abra uma conversa primeiro.');
      return;
    }
    if(typeof iniciarChamada === 'function'){
      falarVozPapo('Ligando.');
      iniciarChamada(false);
    }
    return;
  }

  if(t.includes('video') || t.includes('vídeo')){
    if(conversaAtual && typeof iniciarChamada === 'function'){
      falarVozPapo('Iniciando chamada de vídeo.');
      iniciarChamada(true);
    }
    return;
  }

  if(t === 'menu' || t.includes('fazer pedido') || t.includes('fazer o pedido') || t.includes('quero pedir')){
    // Já está dentro da conversa de uma empresa: pede o menu DELA, sem
    // perguntar de novo "qual empresa"
    if(conversaAtual && typeof enviarQualquerMensagem === 'function'){
      _estadoVozPapo.etapa = 'atendimento';
      const op = window._ultimoMenuRoboPapo;
      const opPedido = op && op.find(o => /pedido/i.test(o.rotulo) && /fazer/i.test(o.rotulo));
      await enviarQualquerMensagem({ tipo: 'texto', texto: (t !== 'menu' && opPedido) ? opPedido.numero : 'menu' });
      window._ultimaMensagemFoiDitadaLivre = false;
      return;
    }
    _estadoVozPapo.etapa = 'aguardando_empresa_para_pedido';
    falarVozPapo('Qual empresa você quer fazer pedido?');
    return;
  }

  if(_estadoVozPapo.etapa === 'aguardando_empresa_para_pedido'){
    if(t === 'cancelar' || t === 'sair'){
      _estadoVozPapo.etapa = 'lista';
      falarVozPapo('Ok, cancelado.');
      return;
    }
    const achadaEmpresa = acharConversaPorNome(t.replace(/^(na |no |a |o |com |pra |para )/, ''));
    if(!achadaEmpresa){
      falarVozPapo('Não achei essa empresa nas suas conversas. Fala o nome de novo, ou "cancelar".');
      return;
    }
    await abrirConversa(achadaEmpresa.id);
    _estadoVozPapo.etapa = 'atendimento';
    if(typeof iniciarBiometriaSeConfigurada === 'function') iniciarBiometriaSeConfigurada();
    falarVozPapo('Conversa com ' + (achadaEmpresa.nomeExibido || 'contato') + '. Modo atendimento ativado — fala o que você quer, tipo "quero uma pizza calabresa".');
    return;
  }

  const nomeLimpo = t.replace(/^(abrir|conversa com|falar com|chamar)\s+/, '').trim();
  const achada = acharConversaPorNome(nomeLimpo);
  if(achada && typeof abrirConversa === 'function'){
    await abrirConversa(achada.id);
    _estadoVozPapo.etapa = 'conversa';
    falarVozPapo('Conversa com ' + (achada.nomeExibido || 'contato') + '. Diga falar, ouvir, ligar ou voltar.');
    return;
  }

  // Último recurso antes de desistir: pode ser um pedido pra ir pra outra
  // página do site, dito de um jeito que a lista de palavras-chave não
  // cobre (ex: "mudei de ideia, quero ver vagas"). Primeiro tenta a lista
  // local (grátis), e só se não bater com nada manda pra IA interpretar.
  if(typeof verificarNavegacaoUniversalPorVozComIA === 'function'){
    const destino = await verificarNavegacaoUniversalPorVozComIA(t, transcricao, 'chat.html');
    if(destino && destino.url){
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      falarVozPapo(destino.fala);
      setTimeout(() => { window.location.href = destino.url; }, 1200);
      return;
    }
    if(destino && destino.fala){
      falarVozPapo(destino.fala);
      return;
    }
  }

  // Última rede de segurança: tenta a IA genérica antes de desistir de vez —
  // cobre frases soltas que nenhum padrão fixo previu (ex: variações de
  // "abre a conversa com fulano", "manda mensagem pra sicrano").
  if(typeof chamarIAGenericaVoz === 'function'){
    const listaConversasContexto = (typeof conversasCarregadasCache !== 'undefined' ? conversasCarregadasCache : [])
      .slice(0, 30).map(c => ({ id: c.id, nome: c.nomeExibido }));

    const resultadoIA = await chamarIAGenericaVoz(transcricao, 'papo', [
      { nome: 'ABRIR_CONVERSA', descricao: 'abrir uma conversa existente pelo nome da pessoa/empresa', params: '{ "id": "id da conversa da lista" }' },
      { nome: 'MEU_CODIGO', descricao: 'ouvir/repetir o próprio código GuiaZap', params: '{}' },
      { nome: 'ADICIONAR_CONTATO', descricao: 'adicionar um novo contato usando um código GuiaZap', params: '{}' },
      { nome: 'ENCERRAR_CHAMADA', descricao: 'encerrar/desligar/cortar/finalizar a ligação que está rolando AGORA (só faz sentido se "emChamadaAtiva" no contexto for true)', params: '{}' }
    ], { conversas: listaConversasContexto, emChamadaAtiva: typeof peerConnectionAtual !== 'undefined' && peerConnectionAtual !== null });

    if(resultadoIA){
      if(resultadoIA.action === 'ENCERRAR_CHAMADA' && typeof encerrarChamada === 'function'){
        falarVozPapo(resultadoIA.voice_response || 'Encerrando a ligação.');
        encerrarChamada(true);
        return;
      }
      if(resultadoIA.action === 'ABRIR_CONVERSA' && resultadoIA.params && resultadoIA.params.id && typeof abrirConversa === 'function'){
        await abrirConversa(resultadoIA.params.id);
        _estadoVozPapo.etapa = 'conversa';
        falarVozPapo(resultadoIA.voice_response || 'Abrindo a conversa.');
        return;
      }
      if(resultadoIA.action === 'MEU_CODIGO' && typeof copiarMeuCodigoPapo === 'function'){
        falarVozPapo('Seu código é ' + (meuCodigoPapoAtual || 'ainda não gerado') + '.');
        return;
      }
      if(resultadoIA.action === 'ADICIONAR_CONTATO' && typeof adicionarContatoPorCodigo === 'function'){
        falarVozPapo(resultadoIA.voice_response || 'Vamos adicionar um contato — digite o código na tela, essa parte ainda precisa de toque.');
        return;
      }
      if(resultadoIA.voice_response){
        falarVozPapo(resultadoIA.voice_response);
        return;
      }
    }
  }

  falarVozPapo('Não achei esse comando. Diga listar, o nome da pessoa, falar, ouvir, ligar ou voltar.');
}

// Converte fala tipo "quero o número dois", "escolho o três e o cinco",
// "dois, quatro" em "2,4" — o formato que o robô de atendimento entende
// pra marcar itens do cardápio. Só converte quando a fala PARECE mesmo uma
// escolha de número (senão devolve null e manda o texto original, pra não
// atrapalhar respostas de texto livre como "quero pagar com pix").
// "fazer o pedido", "opção um", "a primeira", "falar com atendente" →
// número da opção do último menu do robô
function _escolhaDoMenuRoboPapo(transcricao){
  const op = window._ultimoMenuRoboPapo;
  if(!op || !op.length) return null;
  const t = normalizarVozPapo(transcricao).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const ordinais = { primeira: 1, primeiro: 1, segunda: 2, segundo: 2, terceira: 3, terceiro: 3, quarta: 4, quarto: 4, quinta: 5, quinto: 5, sexta: 6, sexto: 6 };
  const nums = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9 };
  const m = t.match(/^(?:a |o )?(?:opcao|numero|item)? ?(?:a |o )?(\d|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|primeira|primeiro|segunda|segundo|terceira|terceiro|quarta|quarto|quinta|quinto|sexta|sexto)(?: opcao)?$/);
  if(m){
    const n = /^\d$/.test(m[1]) ? Number(m[1]) : (ordinais[m[1]] || nums[m[1]]);
    if(op.some(o => Number(o.numero) === n)) return String(n);
  }
  const ignorar = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'meu', 'minha', 'quero', 'queria', 'pra', 'para', 'com', 'e', 'eu', 'por', 'favor', 'gostaria']);
  const palavras = t.split(' ').filter(w => w.length > 2 && !ignorar.has(w));
  if(!palavras.length || palavras.length > 6) return null;
  let melhor = null, melhorNota = 0;
  op.forEach(o => {
    const r = normalizarVozPapo(o.rotulo).replace(/[^a-z0-9 ]/g, ' ');
    const acertos = palavras.filter(w => r.includes(w.slice(0, Math.max(4, w.length - 2)))).length;
    const nota = acertos / palavras.length + (acertos ? 0.01 * (10 - Number(o.numero)) : 0);
    if(nota > melhorNota){ melhorNota = nota; melhor = o; }
  });
  return melhor && melhorNota >= 0.5 ? melhor.numero : null;
}

function converterEscolhaFaladaEmNumeros(transcricao){
  const mapaNumeros = { zero:'0', um:'1', uma:'1', dois:'2', duas:'2', tres:'3', três:'3', quatro:'4', cinco:'5', seis:'6', sete:'7', oito:'8', nove:'9', dez:'10' };
  const t = normalizarVozPapo(transcricao).replace(/[.,;!?]/g, ' ');

  // Remove palavras de "enfeite" pra sobrar só os números — se sobrar
  // qualquer outra palavra que não seja número, não é uma escolha simples
  const palavras = t.split(/\s+/).filter(p => p && !['quero','o','a','os','as','numero','número','item','escolho','e','ou','por','favor','também','tambem'].includes(p));

  if(palavras.length === 0) return null;

  const numeros = [];
  for(const p of palavras){
    if(/^\d+$/.test(p)) numeros.push(p);
    else if(mapaNumeros[p] !== undefined) numeros.push(mapaNumeros[p]);
    else return null; // achou uma palavra que não é número — não é uma escolha simples, manda o texto original
  }

  return numeros.length ? numeros.join(',') : null;
}

// ---------- NAVEGAÇÃO DO CARDÁPIO ITEM POR ITEM (pausa de ~2,5s pra "quero") ----------

// Chamada pelo listener de mensagens em tempo real do chat.html quando
// chega um cardápio interativo — só assume a leitura se o atendimento por
// voz estiver ativo (senão, deixa a leitura normal de mensagem cuidar disso)
function iniciarNavegacaoCardapioPorVoz(mensagem){
  if(!_vozPapoAtiva) return false;
  if(!_estadoVozPapo || (_estadoVozPapo.etapa !== 'atendimento' && _estadoVozPapo.etapa !== 'navegando_cardapio' && _estadoVozPapo.etapa !== 'escolhendo_direto_cardapio')) return false;

  let itens;
  try{ itens = JSON.parse(mensagem.texto); } catch(e){ return false; }
  if(!Array.isArray(itens) || itens.length === 0) return false;

  _estadoVozPapo.etapa = 'escolhendo_direto_cardapio';
  _estadoVozPapo.itensCardapio = itens;
  _estadoVozPapo.indiceCardapio = 0;
  _estadoVozPapo.jaSugeriuBebida = false;
  falarVozPapo('Cardápio com ' + itens.length + ' itens. Quer que eu leia um por um, ou já sabe o que quer? Pode falar o nome do prato, ou o tipo, tipo "pizza" ou "refrigerante".');
  return true;
}

// Acha itens do cardápio cujo nome ou categoria batam com o que a pessoa
// falou — usado tanto pra achar um produto específico (ex: "pizza
// calabresa") quanto uma categoria inteira (ex: só "pizza")
function _normalizarPapoCardapio(str){
  return (str || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function _buscarNoCardapioPorVoz(itens, falado){
  const termo = _normalizarPapoCardapio(falado);
  if(!termo) return { tipo: 'nada', resultados: [] };

  // 1) Tenta achar um produto específico cujo NOME bate com tudo que foi
  // falado — esse é o caso "quero pizza calabresa"
  const palavras = termo.split(/\s+/).filter(Boolean);
  const porNomeExato = itens.map((item, indice) => ({ item, indice })).filter(({ item }) => {
    const nome = _normalizarPapoCardapio(item.nome);
    return palavras.every(p => nome.includes(p));
  });
  if(porNomeExato.length === 1){
    return { tipo: 'produto', resultados: porNomeExato };
  }

  // 2) Senão, tenta como CATEGORIA — bate com a categoria do produto, ou
  // com o começo do nome (ex: "pizza" acha "Pizza Calabresa", "Pizza Marguerita")
  const porCategoria = itens.map((item, indice) => ({ item, indice })).filter(({ item }) => {
    const categoria = _normalizarPapoCardapio(item.categoria || '');
    const nome = _normalizarPapoCardapio(item.nome);
    return (categoria && categoria.includes(termo)) || nome.startsWith(termo) || nome.includes(' ' + termo);
  });
  if(porCategoria.length > 0){
    return { tipo: 'categoria', resultados: porCategoria };
  }

  // 3) Se achou mais de um por nome exato (ex: "pizza" bateu em vários
  // nomes parecidos), trata igual categoria — lista as opções
  if(porNomeExato.length > 1){
    return { tipo: 'categoria', resultados: porNomeExato };
  }

  return { tipo: 'nada', resultados: [] };
}

// Categorias de bebida "conhecidas", pra decidir quando vale a pena
// sugerir uma bebida junto do pedido
const _CATEGORIAS_BEBIDA_PAPO = ['bebida', 'bebidas', 'refrigerante', 'suco', 'refri', 'agua', 'água', 'cerveja'];

function _itemPareceComida(item){
  const cat = _normalizarPapoCardapio(item.categoria || '');
  return !_CATEGORIAS_BEBIDA_PAPO.some(b => cat.includes(_normalizarPapoCardapio(b)));
}

function _itemPareceBebida(item){
  const cat = _normalizarPapoCardapio(item.categoria || '');
  return _CATEGORIAS_BEBIDA_PAPO.some(b => cat.includes(_normalizarPapoCardapio(b)));
}

async function _adicionarItemCardapioPorVoz(indice, itens){
  const item = itens[indice];
  const numero = String(indice + 1);
  if(typeof enviarQualquerMensagem === 'function' && conversaAtual){
    await enviarQualquerMensagem({ tipo: 'texto', texto: numero });
  }
  // Não fala a confirmação aqui de propósito — a resposta de verdade do
  // robô ("✅ item adicionado!") já chega pelo tempo real e é lida sozinha

  // Depois de adicionar algo que parece comida, sugere uma bebida — só uma
  // vez por pedido, pra não ficar repetitivo
  if(_itemPareceComida(item) && !_estadoVozPapo.jaSugeriuBebida){
    const bebidas = itens.filter(_itemPareceBebida);
    if(bebidas.length > 0){
      _estadoVozPapo.jaSugeriuBebida = true;
      setTimeout(() => {
        if(_estadoVozPapo && (_estadoVozPapo.etapa === 'escolhendo_direto_cardapio' || _estadoVozPapo.etapa === 'navegando_cardapio')){
          falarVozPapo('Quer uma bebida também? Fala sim, ou o nome da bebida, ou não.');
        }
      }, 3500);
      return;
    }
  }
}

function _listarOpcoesCardapioPorVoz(resultados){
  const falados = resultados.slice(0, 6).map(({ item }) => (item.nome || 'produto') + ' por ' + (item.preco ? String(item.preco).replace('.', ',') + ' reais' : 'preço a combinar'));
  const extra = resultados.length - falados.length;
  let fala = 'Temos: ' + falados.join(', ') + (extra > 0 ? ', e mais ' + extra : '') + '. Fala o nome do que você quer.';
  falarVozPapo(fala);
}

function falarItemCardapioAtualPorVoz(){
  const estado = _estadoVozPapo;
  const itens = estado.itensCardapio || [];

  if(estado.indiceCardapio >= itens.length){
    estado.etapa = 'atendimento';
    falarVozPapo('Isso é tudo do cardápio. Fala finalizar pra fechar o pedido, ou atendimento por voz pra ouvir de novo.');
    return;
  }

  const item = itens[estado.indiceCardapio];
  const preco = item.preco ? (String(item.preco).replace('.', ',') + ' reais') : 'preço a combinar';
  const texto = (estado.indiceCardapio + 1) + ': ' + (item.nome || 'produto') + ', ' + preco + '. Diga quero, ou espera pra pular.';

  falarVozPapo(texto, () => {
    clearTimeout(estado.timeoutAvancoCardapio);
    const indiceNoMomento = estado.indiceCardapio;
    estado.timeoutAvancoCardapio = setTimeout(() => {
      if(_estadoVozPapo && _estadoVozPapo.etapa === 'navegando_cardapio' && _estadoVozPapo.indiceCardapio === indiceNoMomento){
        avancarNavegacaoCardapio();
      }
    }, 2500);
  });
}

function avancarNavegacaoCardapio(){
  clearTimeout(_estadoVozPapo.timeoutAvancoCardapio);
  _estadoVozPapo.indiceCardapio++;
  falarItemCardapioAtualPorVoz();
}

// ---------- ENDEREÇO DE ENTREGA POR VOZ ----------
// Quando chega o formulário de endereço do robô de atendimento, pergunta
// se a pessoa quer usar a localização atual do GPS (mais rápido) ou
// prefere falar o endereço com calma, campo por campo, com "ok" a cada um
// — assim evita tentar entender uma frase inteira de uma vez só, que é
// onde as coisas mais dão errado (número junto com nome de rua, etc).

function iniciarEnderecoPorVoz(mensagem){
  if(!_vozPapoAtiva) return false;
  if(!_estadoVozPapo || (_estadoVozPapo.etapa !== 'atendimento' && _estadoVozPapo.etapa !== 'navegando_cardapio' && _estadoVozPapo.etapa !== 'escolhendo_direto_cardapio')) return false;

  _estadoVozPapo.etapa = 'escolhendo_forma_endereco';
  falarVozPapo('Chegou a hora do endereço. Quer usar sua localização atual, ou prefere falar o endereço com calma, parte por parte? Fala "localização atual" ou "falar endereço".');
  return true;
}

function _iniciarEnderecoPassoAPasso(){
  _estadoVozPapo.etapa = 'endereco_rua';
  _estadoVozPapo.enderecoPartes = {};
  falarVozPapo('Qual o nome da rua?');
}

async function _usarLocalizacaoAtualPorVoz(){
  if(!navigator.geolocation){
    falarVozPapo('Seu navegador não tem GPS disponível. Vamos falar o endereço então. Qual o nome da rua?');
    _iniciarEnderecoPassoAPasso();
    return;
  }
  falarVozPapo('Buscando sua localização, espera um instante.');
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const lat = pos.coords.latitude, lng = pos.coords.longitude;
    // Reaproveita a mesma variável que o chat.html já usa quando alguém
    // marca a localização no mapa — assim o cálculo de frete usa essas
    // coordenadas certinhas, sem precisar geocodificar um endereço falado.
    // Importante: sem "window." na frente, pra acessar a MESMA variável
    // que já existe no script do chat.html (os dois arquivos compartilham
    // o mesmo escopo global da página, mas "let" não vira propriedade de
    // window sozinho)
    if(typeof _ultimaLocalizacaoManualChat !== 'undefined'){
      _ultimaLocalizacaoManualChat = { latitude: lat, longitude: lng };
    }
    _estadoVozPapo.etapa = 'atendimento';

    // Tenta transformar as coordenadas num endereço legível só pra
    // aparecer bonito no histórico da conversa — se falhar, manda um
    // texto genérico mesmo, já que quem importa pro frete é o lat/lng
    let enderecoTexto = 'Localização atual (GPS)';
    try{
      const resp = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`);
      const data = await resp.json();
      if(data && data.display_name) enderecoTexto = data.display_name;
    } catch(e){ console.warn('erro ao converter localização em endereço', e); }

    if(typeof enviarQualquerMensagem === 'function' && conversaAtual){
      await enviarQualquerMensagem({ tipo: 'texto', texto: enderecoTexto });
    }
  }, (erro) => {
    console.warn('erro ao pegar localização', erro);
    falarVozPapo('Não consegui pegar sua localização. Precisa permitir o acesso ao GPS. Vamos falar o endereço então. Qual o nome da rua?');
    _iniciarEnderecoPassoAPasso();
  }, { enableHighAccuracy: true, timeout: 10000 });
}

async function _finalizarEnderecoPassoAPasso(){
  const p = _estadoVozPapo.enderecoPartes;
  const enderecoTexto = p.rua + ', ' + p.numero + ', ' + p.bairro + ', ' + p.cidade + ' - ' + p.estado + (p.referencia ? ' (Referência: ' + p.referencia + ')' : '');
  _estadoVozPapo.etapa = 'atendimento';
  _estadoVozPapo.enderecoPartes = null;
  if(typeof _ultimoEnderecoEstruturadoChat !== 'undefined'){
    _ultimoEnderecoEstruturadoChat = { rua: p.rua, numero: p.numero, cidade: p.cidade, estado: p.estado };
  }
  if(typeof enviarQualquerMensagem === 'function' && conversaAtual){
    await enviarQualquerMensagem({ tipo: 'texto', texto: enderecoTexto });
  }
}

window.iniciarEnderecoPorVoz = iniciarEnderecoPorVoz;
window.iniciarNavegacaoCardapioPorVoz = iniciarNavegacaoCardapioPorVoz;
window.iniciarModoVozPapo = iniciarModoVozPapo;
window.toggleModoVozPapo = toggleModoVozPapo;
window.pararModoVozPapo = pararModoVozPapo;

window.addEventListener('pagehide', function(){
  if(_vozPapoAtiva){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
  }
});

window.addEventListener('pageshow', function(event){
  if(event.persisted){
    if(_vozPapoReconhecimento){
      try{
        _vozPapoReconhecimento.onresult = null;
        _vozPapoReconhecimento.onend = null;
        _vozPapoReconhecimento.onerror = null;
        _vozPapoReconhecimento.abort();
      } catch(e){}
      _vozPapoReconhecimento = null;
    }
    clearInterval(_vozPapoVigia);
    _vozPapoAtiva = false;
    window._vozPapoAtiva = false;
    const btn = document.getElementById('btn-modo-voz-papo');
    if(btn) btn.style.background = '#6b46c1';
    const painel = document.getElementById('painel-modo-voz-papo');
    if(painel) painel.style.display = 'none';
  }
});