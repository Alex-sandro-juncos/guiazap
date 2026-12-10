let supabaseClient;
let entries = [];
let produtosParaBuscaPrincipal = [];
let loaded = false;
let currentUser = null;
let avaliacoesMap = {};

function initSupabase(){
  if(!SUPABASE_URL || !SUPABASE_ANON_KEY || SUPABASE_URL.includes('SUA-URL') || SUPABASE_ANON_KEY.includes('SUA-CHAVE')){
    document.getElementById('config-warning').style.display = 'block';
    document.getElementById('loading').style.display = 'none';
    return false;
  }
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return true;
}

// ---------- AUTENTICAÇÃO ----------

async function initAuth(){
  const { data: { session } } = await supabaseClient.auth.getSession();
  currentUser = session ? session.user : null;
  updateAuthUI();

  supabaseClient.auth.onAuthStateChange((event, session) => {
    currentUser = session ? session.user : null;
    updateAuthUI();
    render();
  });
}

function toggleVerSenha(inputId, botao){
  const campo = document.getElementById(inputId);
  if(!campo) return;
  const escondida = campo.type === 'password';
  campo.type = escondida ? 'text' : 'password';
  botao.textContent = escondida ? '🙈' : '👁️';
  botao.setAttribute('aria-label', escondida ? 'Ocultar senha' : 'Mostrar senha');
}

function toggleAuthForm(){
  const box = document.getElementById('auth-form-fields');

  if(box.style.display === 'none'){
    box.innerHTML = `
      <form autocomplete="on" onsubmit="return false;">
        <div class="auth-row">
          <input id="auth-nome" type="text" placeholder="Seu nome (só pra criar conta nova)" aria-label="Seu nome, só pra criar conta nova" autocomplete="name">
        </div>
        <div class="auth-row">
          <input id="auth-email" type="email" placeholder="Seu e-mail" aria-label="Seu e-mail" autocomplete="email">
          <div class="campo-com-olho">
            <input id="auth-password" type="password" placeholder="Senha" aria-label="Senha" autocomplete="current-password">
            <button type="button" class="btn-ver-senha" aria-label="Mostrar senha" onclick="toggleVerSenha('auth-password', this)">👁️</button>
          </div>
        </div>
        <label class="termos-check">
          <input type="checkbox" id="aceite-termos">
          <span>Li e aceito os <a href="termos.html" target="_blank">Termos de Uso</a> e a <a href="privacidade.html" target="_blank">Política de Privacidade</a></span>
        </label>
        <div class="auth-actions">
          <button type="button" class="btn-auth" onclick="signIn()">Entrar</button>
          <button type="button" class="btn-auth-outline" onclick="signUp()">Criar conta</button>
          <span class="auth-msg" id="auth-msg"></span>
        </div>
        ${localStorage.getItem('pin_login_configurado_neste_aparelho') ? `<button type="button" class="btn-auth-outline" style="width:100%; margin-top:8px;" onclick="entrarComPin()">🔢 Entrar com PIN</button>` : ''}
        <a href="#" class="forgot-link" onclick="forgotPassword(); return false;">Esqueci minha senha</a>
      </form>
    `;
    box.style.display = 'block';
  } else {
    box.style.display = 'none';
    box.innerHTML = '';
  }
}

async function toggleStatusDisponibilidade(profissionalId){
  const cadastro = entries.find(e => e.id === profissionalId);
  if(!cadastro) return;

  const novoStatus = cadastro.status_disponibilidade === 'atendimento' ? 'disponivel' : 'atendimento';
  const { error } = await supabaseClient.from('profissionais').update({ status_disponibilidade: novoStatus }).eq('id', profissionalId);
  if(error){ console.error(error); alert('Erro ao trocar o status. Tente de novo.'); return; }

  cadastro.status_disponibilidade = novoStatus;
  render();
}

function gerarCodigoGuiaZapAleatorio(){
  let codigo = 'GZ';
  for(let i = 0; i < 8; i++){ codigo += Math.floor(Math.random() * 10); }
  return codigo;
}

let meuCodigoGuiaZapAtual = null;

async function descobrirNomeParaExibicao(user){
  if(user.user_metadata?.nome) return user.user_metadata.nome;

  // Sem nome salvo no cadastro — tenta usar o nome da empresa dela, se for dona de alguma
  const { data: minhaEmpresa } = await supabaseClient.from('profissionais').select('name').eq('user_id', user.id).limit(1).maybeSingle();
  if(minhaEmpresa) return minhaEmpresa.name;

  return user.email.split('@')[0];
}

async function garantirCodigoGuiaZap(){
  if(!currentUser) return null;
  if(meuCodigoGuiaZapAtual) return meuCodigoGuiaZapAtual;

  const { data: perfilExistente } = await supabaseClient.from('perfis_usuario').select('codigo_guiazap, nome_exibicao').eq('user_id', currentUser.id).maybeSingle();
  if(perfilExistente){
    meuCodigoGuiaZapAtual = perfilExistente.codigo_guiazap;
    // Se por algum motivo o perfil existe mas ainda não tem nome salvo, completa agora
    if(!perfilExistente.nome_exibicao){
      const nomeDoCadastro = await descobrirNomeParaExibicao(currentUser);
      supabaseClient.from('perfis_usuario').update({ nome_exibicao: nomeDoCadastro }).eq('user_id', currentUser.id).then(() => {});
    }
    return meuCodigoGuiaZapAtual;
  }

  const nomeDoCadastro = await descobrirNomeParaExibicao(currentUser);

  // Primeira vez — gera um código novo e tenta salvar (tenta de novo se, por
  // pouquíssima chance, o código sortido já existir em outra pessoa)
  let codigoNovo = gerarCodigoGuiaZapAleatorio();
  let tentativas = 0;
  let salvo = false;

  while(!salvo && tentativas < 5){
    const { error } = await supabaseClient.from('perfis_usuario').insert({ user_id: currentUser.id, codigo_guiazap: codigoNovo, nome_exibicao: nomeDoCadastro });
    if(!error){ salvo = true; } else { codigoNovo = gerarCodigoGuiaZapAleatorio(); tentativas++; }
  }

  meuCodigoGuiaZapAtual = salvo ? codigoNovo : null;
  return meuCodigoGuiaZapAtual;
}

async function exibirBadgeMeuCodigoGuiaZap(){
  const codigo = await garantirCodigoGuiaZap();
  const badge = document.getElementById('meu-codigo-inline-box');
  const valor = document.getElementById('meu-codigo-inline-valor');
  if(!badge || !valor) return;
  if(codigo){
    valor.textContent = codigo;
    badge.style.display = 'block';
  }
}

function _pedeMeuCodigoGuiaZap(t){
  if(t.includes('barra')) return false; // "código de barras" é outra coisa
  return /\b(meu|o meu|qual (e|o) (o )?meu)\s+codigo\b/.test(t)
    || /codigo (do |da |de )?(guia ?zapp?|papo|whats ?app|via ?zap)/.test(t)
    || t === 'codigo';
}

// Fala o código GuiaZap da pessoa, letra por letra, e mostra na tela
// ---- "Indique e ganhe" por voz --------------------------------------
let _indicacaoVozAbertaIndex = false;

function _pedeIndicacaoIndex(t){
  return /\b(indique|indica|indicar|indicacao)\b/.test(String(t || ''));
}

function indicacaoPorVozIndex(){
  if(!currentUser){ falarVozIndex('Pra ter seu link de indicação, primeiro entra na sua conta.'); return; }
  const box = document.getElementById('indicacao-box');
  if(box && box.style.display !== 'block') mostrarLinkIndicacao();
  if(box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  _indicacaoVozAbertaIndex = true;
  falarVozIndex('Indique e ganhe: quando uma empresa se cadastra pelo seu link e vira pagante, você ganha um mês grátis, automático. Abri seu link. Fala "mandar no WhatsApp", "enviar no Papo", ou "copiar".');
}

// Depois de abrir o indique e ganhe: o que fazer com o link
function tratarFalaIndicacaoIndex(t){
  if(!_indicacaoVozAbertaIndex) return false;
  const input = document.getElementById('indicacao-link-input');
  const link = input ? input.value : '';
  const texto = 'Cadastra tua empresa no GuiaZap, o guia da nossa região: ';
  if(/\b(whats ?app|zap)\b/.test(t)){
    _indicacaoVozAbertaIndex = false;
    falarVozIndex('Abrindo o WhatsApp com seu link. Lá é só escolher pra quem mandar.');
    setTimeout(() => { (typeof abrirWhatsappGuiaZap === 'function' ? abrirWhatsappGuiaZap : (u => { window.location.href = u; }))(typeof urlWhatsappCompartilhar === 'function' ? urlWhatsappCompartilhar(texto + link) : 'https://wa.me/?text=' + encodeURIComponent(texto + link)); }, 2200);
    return true;
  }
  if(/\b(papo|chat)\b/.test(t)){
    _indicacaoVozAbertaIndex = false;
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    falarVozIndex('Abrindo o Papo pra mandar seu link...');
    setTimeout(() => compartilharNoChat(link, 'Indicação GuiaZap'), 1500);
    return true;
  }
  if(/\b(copiar|copia|copie)\b/.test(t)){
    _indicacaoVozAbertaIndex = false;
    navigator.clipboard.writeText(link).then(
      () => falarVozIndex('Copiei seu link. Agora é só colar onde quiser.'),
      () => falarVozIndex('Não consegui copiar sozinho. Toca em Copiar link.')
    );
    return true;
  }
  _indicacaoVozAbertaIndex = false; // falou outra coisa
  return false;
}

(function(){
  try{
    if(new URLSearchParams(location.search).get('voz') !== 'indique') return;
    let tentativas = 0;
    const esperar = setInterval(() => {
      tentativas++;
      if(typeof currentUser !== 'undefined' && currentUser){
        clearInterval(esperar);
        setTimeout(indicacaoPorVozIndex, 2000);
      } else if(tentativas > 20){
        clearInterval(esperar);
        if(typeof falarVozIndex === 'function') falarVozIndex('Pra ter seu link de indicação, primeiro entra na sua conta.');
      }
    }, 500);
  } catch(e){}
})();

// "Trocar senha" por voz: abre a caixinha e deixa trocar falando (com aviso
// de que quem estiver perto ouve) ou digitando.
function _pedeTrocarSenhaIndex(t){
  return /\b(trocar|mudar|alterar|redefinir)( a| minha)? senha\b|\bnova senha\b/.test(String(t || '')) && !/pin/.test(String(t || ''));
}

function abrirTrocarSenhaPorVozIndex(){
  if(!currentUser){
    falarVozIndex('Pra trocar a senha, primeiro entra na sua conta. Se esqueceu a senha, toca em "esqueci a senha" na tela de entrar.');
    return;
  }
  const box = document.getElementById('trocar-senha-box');
  if(box && box.style.display === 'none') toggleTrocarSenha();
  if(box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const campo = document.getElementById('nova-senha');
  if(campo) setTimeout(() => { try{ campo.focus(); } catch(e){} }, 400);
  // Quem é cego não tem como digitar fácil: dá pra trocar falando
  _estadoSenhaVozIndex = { etapa: 'primeira' };
  falarVozIndex('Abri a troca de senha, e dá pra fazer falando. Atenção: quem estiver perto vai ouvir. Fala a nova senha, com pelo menos 6 letras ou números. Uma palavra e um número é fácil de lembrar, tipo "cavalo 2024". Eu junto tudo, sem espaço, sem acento e em letra minúscula. Se preferir digitar, fala "vou digitar". Pra desistir, fala "cancelar". Pode falar a nova senha.');
}

// ---------- ENTRAR NA CONTA FALANDO ----------
// "entrar" / "fazer login": com PIN (se o aparelho tem) ou e-mail e senha
// falados. O e-mail falado vira texto: "alex arroba gmail ponto com".
let _estadoLoginVozIndex = null;
function _pedeEntrarContaIndex(t){
  return /^(quero |pode |me )?(entrar|logar|login|fazer (o )?login|fazer o login|me logar|acessar (a |minha )?conta|entrar na (minha )?conta|entrar na conta|entrar com (o |meu )?(pin|senha|email|e mail|e-mail))( por favor)?$/.test(t);
}
function _emailFalado(t){
  let e = ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') + ' ';
  e = e.replace(/\s(arroba|aroba)\s/g, '@').replace(/\s(ponto|pontos)\s/g, '.').replace(/\s(underline|underscore|sublinhado|under)\s/g, '_')
       .replace(/\s(traco|hifen|menos|tracinho)\s/g, '-');
  e = e.replace(/\s+/g, '').replace(/[^a-z0-9@._+-]/g, '').replace(/\.+$/, '');
  return e;
}
function _emailParaFala(e){
  return String(e).replace(/@/g, ' arroba ').replace(/\./g, ' ponto ').replace(/_/g, ' sublinhado ').replace(/-/g, ' traço ');
}
function _pinFalado(t){
  const nums = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, meia: 6, sete: 7, oito: 8, nove: 9 };
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).map(w => /^\d+$/.test(w) ? w : (w in nums ? String(nums[w]) : '')).join('');
}
function _perguntarEmailLoginIndex(){
  const ultimo = (() => { try{ return localStorage.getItem('ultimo_email_login'); } catch(e){ return null; } })();
  if(ultimo){
    _estadoLoginVozIndex = { etapa: 'confirmar_email', email: ultimo, tentativas: 0 };
    falarVozIndex('Entrar como ' + _emailParaFala(ultimo) + '? Fala "sim", ou fala outro e-mail.');
  } else {
    _estadoLoginVozIndex = { etapa: 'email', tentativas: 0 };
    falarVozIndex('Fala o seu e-mail. Por exemplo: alex arroba gmail ponto com.');
  }
}
function iniciarLoginPorVozIndex(t){
  if(currentUser){
    falarVozIndex('Você já está na conta ' + _emailParaFala(currentUser.email || '') + '. Se quiser outra, fala "trocar de conta".');
    return;
  }
  const temPin = !!localStorage.getItem('device_token_pin') && !!localStorage.getItem('pin_login_configurado_neste_aparelho');
  if(temPin && !/senha|e ?mail/.test(t)){
    _estadoLoginVozIndex = { etapa: 'pin', tentativas: 0 };
    falarVozIndex('Fala o seu PIN de login, os números. Ou fala "senha" pra entrar com e-mail e senha.');
    return;
  }
  _perguntarEmailLoginIndex();
}
async function tratarLoginPorVozIndex(transcricao){
  const t = normalizarTexto(transcricao).replace(/[.,!?]/g, '').trim();
  const est = _estadoLoginVozIndex;
  if(!est){
    if(!currentUser && _pedeEntrarContaIndex(t)){ iniciarLoginPorVozIndex(t); return true; }
    return false;
  }
  if(/^(cancelar|cancela|desistir|deixa pra la|parar)$/.test(t)){
    _estadoLoginVozIndex = null;
    falarVozIndex('Ok, não entrei.');
    return true;
  }
  if(est.etapa === 'pin'){
    if(/^(senha|e ?mail|email e senha|com senha)$/.test(t)){ _perguntarEmailLoginIndex(); return true; }
    const pin = _pinFalado(transcricao);
    if(pin.length < 4 || pin.length > 6){ falarVozIndex('Não entendi os números. Fala o PIN de novo, um número de cada vez.'); return true; }
    falarVozIndex('Entrando...');
    const r = await _loginComPinCore(pin);
    if(r.ok){ _estadoLoginVozIndex = null; falarVozIndex('Pronto, você entrou na sua conta.'); return true; }
    est.tentativas++;
    if(est.tentativas >= 3){ _perguntarEmailLoginIndex(); falarVozIndex('O PIN não conferiu. Vamos com e-mail e senha. ' + (localStorage.getItem('ultimo_email_login') ? 'Entrar como ' + _emailParaFala(localStorage.getItem('ultimo_email_login')) + '? Fala "sim", ou outro e-mail.' : 'Fala o seu e-mail.')); return true; }
    falarVozIndex(r.erro + ' Fala o PIN de novo, ou "senha" pra entrar com e-mail e senha.');
    return true;
  }
  if(est.etapa === 'confirmar_email' && /^(sim|isso|pode|ok|certo|esse mesmo|e esse|isso mesmo)\b/.test(t)){
    _estadoLoginVozIndex = { etapa: 'senha', email: est.email, tentativas: 0 };
    falarVozIndex('Agora fala a sua senha. Quem estiver perto vai ouvir.');
    return true;
  }
  if(est.etapa === 'confirmar_email' && /^(nao|errado|outro)$/.test(t)){
    _estadoLoginVozIndex = { etapa: 'email', tentativas: 0 };
    falarVozIndex('Então fala o seu e-mail. Por exemplo: alex arroba gmail ponto com.');
    return true;
  }
  if(est.etapa === 'email' || est.etapa === 'confirmar_email'){
    const email = _emailFalado(transcricao);
    if(!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email)){
      falarVozIndex('Não entendi o e-mail. Fala de novo, falando "arroba" e "ponto". Por exemplo: maria arroba gmail ponto com.');
      return true;
    }
    _estadoLoginVozIndex = { etapa: 'confirmar_email', email, tentativas: 0 };
    falarVozIndex('Entendi: ' + _emailParaFala(email) + '. Tá certo? Fala "sim", ou fala o e-mail de novo.');
    return true;
  }
  if(est.etapa === 'senha'){
    if(/^(esqueci|esqueci a senha|esqueci minha senha|nao lembro)$/.test(t)){
      const { error } = await supabaseClient.auth.resetPasswordForEmail(est.email, { redirectTo: window.location.origin + '/reset-password.html' });
      _estadoLoginVozIndex = null;
      falarVozIndex(error ? 'Não consegui mandar o e-mail agora: ' + error.message : 'Mandei um link pro seu e-mail ' + _emailParaFala(est.email) + ' pra criar uma senha nova. Abre o e-mail e toca no link.');
      return true;
    }
    const bruto = String(transcricao || '').trim();
    const tentativasSenha = Array.from(new Set([_senhaFaladaNormalizada(bruto), bruto.replace(/\s+/g, ''), bruto, bruto.toLowerCase().replace(/\s+/g, '')])).filter(x => x.length >= 6);
    falarVozIndex('Entrando...');
    let entrou = false, ultimoErro = null;
    for(const senha of tentativasSenha){
      const { error } = await supabaseClient.auth.signInWithPassword({ email: est.email, password: senha });
      if(!error){ entrou = true; break; }
      ultimoErro = error;
      if(/rate|too many/i.test(error.message)) break;
    }
    if(entrou){
      try{ localStorage.setItem('ultimo_email_login', est.email); } catch(e){}
      _estadoLoginVozIndex = null;
      falarVozIndex('Pronto, você entrou na sua conta.' + (localStorage.getItem('device_token_pin') ? '' : ' Dica: no menu dá pra criar um PIN de números, pra entrar mais rápido nesse aparelho.'));
      return true;
    }
    est.tentativas++;
    if(ultimoErro && /confirm/i.test(ultimoErro.message)){
      _estadoLoginVozIndex = null;
      falarVozIndex('Esse e-mail ainda não foi confirmado. Abre o seu e-mail e toca no link de confirmação que o GuiaZap mandou.');
      return true;
    }
    if(est.tentativas >= 3){
      _estadoLoginVozIndex = null;
      falarVozIndex('Não consegui entrar com essa senha. Se esqueceu, fala "entrar" de novo e depois "esqueci a senha", que eu mando um link pro seu e-mail.');
      return true;
    }
    falarVozIndex('E-mail ou senha não conferem. Fala a senha de novo, devagar. Ou fala "esqueci a senha".');
    return true;
  }
  return false;
}

// ---------- TROCAR SENHA FALANDO ----------
let _estadoSenhaVozIndex = null;
function _senhaFaladaNormalizada(t){
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}
async function tratarSenhaPorVozIndex(transcricao){
  const est = _estadoSenhaVozIndex;
  if(!est) return false;
  const t = normalizarTexto(transcricao).replace(/[.,!?]/g, '').trim();
  if(/^(cancelar|cancela|desistir|deixa pra la|parar|sair)$/.test(t)){
    _estadoSenhaVozIndex = null;
    falarVozIndex('Ok, cancelei. A senha continua a mesma.');
    return true;
  }
  if(est.etapa !== 'soletrar' && /^(vou digitar|digitar|quero digitar|prefiro digitar)$/.test(t)){
    _estadoSenhaVozIndex = null;
    const campo = document.getElementById('nova-senha');
    if(campo) try{ campo.focus(); } catch(e){}
    falarVozIndex('Ok. O campo "Nova senha" está selecionado. Digita a senha nos dois campos e toca em "Salvar nova senha".');
    return true;
  }
  if(est.etapa === 'primeira'){
    const senha = _senhaFaladaNormalizada(transcricao);
    if(senha.length < 6){
      falarVozIndex('Ficou curta, com ' + senha.length + ' letras. Precisa de pelo menos 6. Fala de novo, por exemplo uma palavra e um número.');
      return true;
    }
    _estadoSenhaVozIndex = { etapa: 'segunda', senha };
    falarVozIndex('Entendi. Agora fala a mesma senha de novo, pra conferir.');
    return true;
  }
  if(est.etapa === 'segunda'){
    const senha = _senhaFaladaNormalizada(transcricao);
    if(senha !== est.senha){
      _estadoSenhaVozIndex = { etapa: 'primeira' };
      falarVozIndex('As duas vezes não ficaram iguais, então não troquei. Vamos de novo: fala a nova senha.');
      return true;
    }
    document.getElementById('nova-senha').value = senha;
    document.getElementById('confirmar-nova-senha').value = senha;
    const { error } = await supabaseClient.auth.updateUser({ password: senha });
    document.getElementById('nova-senha').value = '';
    document.getElementById('confirmar-nova-senha').value = '';
    if(error){
      _estadoSenhaVozIndex = null;
      const fraca = /weak|pwned|leaked|common/i.test(error.message);
      falarVozIndex(fraca ? 'Essa senha é muito comum e o sistema não aceitou. Fala "trocar senha" de novo e escolhe outra, misturando palavra e número.' : 'Deu um erro e a senha não foi trocada: ' + error.message);
      return true;
    }
    const msg = document.getElementById('trocar-senha-msg');
    if(msg) msg.textContent = 'senha alterada com sucesso!';
    _estadoSenhaVozIndex = { etapa: 'soletrar', senha };
    falarVozIndex('Pronto, senha trocada! Ela ficou com ' + senha.length + ' letras e números, tudo junto. Quer que eu soletre pra você conferir? Fala "sim" ou "não".');
    return true;
  }
  if(est.etapa === 'soletrar'){
    _estadoSenhaVozIndex = null;
    if(/^(sim|pode|quero|soletra|ok|isso)\b/.test(t)){
      falarVozIndex('A senha é: ' + est.senha.split('').join(', ') + '. Pra entrar, digita assim, tudo junto.');
    } else {
      falarVozIndex('Tá bom. Guarda bem a sua senha.');
    }
    setTimeout(() => { const box = document.getElementById('trocar-senha-box'); if(box && box.style.display !== 'none') toggleTrocarSenha(); }, 1500);
    return true;
  }
  return false;
}

(function(){
  try{
    if(new URLSearchParams(location.search).get('voz') !== 'senha') return;
    let tentativas = 0;
    const esperar = setInterval(() => {
      tentativas++;
      if(typeof currentUser !== 'undefined' && currentUser){
        clearInterval(esperar);
        setTimeout(abrirTrocarSenhaPorVozIndex, 2000);
      } else if(tentativas > 20){
        clearInterval(esperar);
        if(typeof falarVozIndex === 'function') falarVozIndex('Pra trocar a senha, primeiro entra na sua conta.');
      }
    }, 500);
  } catch(e){}
})();

// ---------- SAIR / TROCAR DE CONTA POR VOZ ----------
// "sair da minha conta", "trocar de conta" (daqui ou de outra página, via
// ?voz=sairconta): confirma, sai, e no "trocar" já abre o login.
let _estadoSairContaVozIndex = null;

function _pedeSairContaIndex(t){
  return /\b(sair d[ao] (minha |essa |dessa )?conta|sair do (meu )?login|deslogar|logout|desconectar da conta)\b/.test(t)
    || /\b(trocar|mudar) (de|a) conta|\b(entrar|logar) (em|com) outra conta|\busar outra conta\b/.test(t);
}

function iniciarSairContaPorVozIndex(t){
  if(!currentUser){
    falarVozIndex('Você não está em nenhuma conta agora. Se quiser entrar, fala "entrar".');
    return;
  }
  const trocar = /\b(trocar|mudar|outra conta)\b/.test(t || '');
  _estadoSairContaVozIndex = { trocar };
  falarVozIndex((trocar ? 'Pra trocar de conta, primeiro eu saio da conta ' : 'Quer mesmo sair da conta ') + (currentUser.email || '') + '? Fala "sim" ou "não".');
}

async function tratarSairContaPorVozIndex(transcricao){
  const t = normalizarTexto(transcricao).replace(/[.,!?]/g, '').trim();
  const est = _estadoSairContaVozIndex;
  if(!est){
    if(_pedeSairContaIndex(t)){ iniciarSairContaPorVozIndex(t); return true; }
    return false;
  }
  _estadoSairContaVozIndex = null;
  if(/^(sim|pode|pode sair|sair|confirmo|isso|ok|quero)\b/.test(t)){
    await signOut();
    if(est.trocar){
      const box = document.getElementById('auth-form-fields');
      if(box && box.style.display === 'none') toggleAuthForm();
      const area = document.getElementById('auth-logged-out');
      if(area) area.scrollIntoView({ behavior: 'smooth', block: 'center' });
      _estadoLoginVozIndex = { etapa: 'email', tentativas: 0 };
      falarVozIndex('Pronto, saí da conta. Agora vamos entrar na outra: fala o e-mail dela. Por exemplo: maria arroba gmail ponto com.');
    } else {
      falarVozIndex('Pronto, você saiu da conta.');
    }
    return true;
  }
  falarVozIndex('Ok, continuei na sua conta.');
  return true;
}

// Veio de outra página pedindo pra sair/trocar de conta
(function(){
  try{
    const pedidoConta = new URLSearchParams(location.search).get('voz');
    if(pedidoConta !== 'sairconta' && pedidoConta !== 'trocarconta') return;
    let tentativas = 0;
    const esperar = setInterval(() => {
      tentativas++;
      if((typeof currentUser !== 'undefined' && currentUser) || tentativas > 12){
        clearInterval(esperar);
        setTimeout(() => iniciarSairContaPorVozIndex(pedidoConta === 'trocarconta' ? 'trocar de conta' : 'sair da conta'), 1500);
      }
    }, 500);
  } catch(e){}
})();

// ---------- POSTAR VÍDEO POR VOZ ----------
// "postar vídeo" (daqui ou de outra página, via ?voz=video): abre o
// formulário de vídeo da empresa da pessoa e guia: gravar/escolher (com um
// toque, o celular exige), título falado, e publicar.
let _estadoVideoFormVozIndex = null;

function _empresasQuePostamVideoIndex(){
  if(!currentUser) return [];
  return (entries || []).filter(e => e.user_id === currentUser.id && (e.plano === 'completo' || ehPremiumOuVendas(e.plano)));
}

function iniciarPostarVideoPorVozIndex(empresaEscolhida){
  if(!currentUser){ falarVozIndex('Pra postar vídeo, entra na sua conta primeiro.'); return; }
  const empresas = _empresasQuePostamVideoIndex();
  if(!empresas.length){ falarVozIndex('Postar vídeo é pra empresas do Pacote Completo, Premium ou Vendas. Você ainda não tem empresa com um desses pacotes. Fala "pacotes" pra ver.'); return; }
  if(!empresaEscolhida && empresas.length > 1){
    _estadoVideoFormVozIndex = { etapa: 'empresa', empresas };
    falarVozIndex('De qual empresa é o vídeo? ' + empresas.map((e, i) => (i + 1) + ': ' + e.name).join('. ') + '. Fala o número ou o nome.');
    return;
  }
  const emp = empresaEscolhida || empresas[0];
  abrirFormVideo(emp.id, emp.plano);
  setTimeout(() => { const f = document.getElementById('video-form'); if(f) f.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 400);
  _estadoVideoFormVozIndex = { etapa: 'arquivo', empresa: emp };
  falarVozIndex('Vídeo da ' + emp.name + '. Toca em "Gravar agora" pra filmar, ou em "Escolher da galeria". O celular só abre a câmera com um toque. Depois fala "pronto". Pra desistir, fala "cancelar".');
}

async function tratarVideoFormPorVozIndex(transcricao){
  const est = _estadoVideoFormVozIndex;
  const t = normalizarTexto(transcricao).replace(/[.,!?]/g, '').trim();
  if(!est){
    if(/\b(postar|publicar|gravar|colocar|enviar|subir)\b.*\bvideo\b/.test(t)){ iniciarPostarVideoPorVozIndex(); return true; }
    return false;
  }
  const form = document.getElementById('video-form');
  if(/^(cancelar|cancela|desistir|deixa|esquece)$/.test(t)){
    _estadoVideoFormVozIndex = null;
    if(form) form.style.display = 'none';
    falarVozIndex('Tudo bem, não postei o vídeo.');
    return true;
  }
  if(est.etapa === 'empresa'){
    const d = t.match(/\b(\d)\b/); const ord = { um: 1, primeiro: 1, primeira: 1, dois: 2, segundo: 2, segunda: 2, tres: 3, terceiro: 3, terceira: 3, quatro: 4, quarto: 4 };
    let n = d ? parseInt(d[1], 10) : null; if(!n) for(const w of t.split(' ')){ if(ord[w]){ n = ord[w]; break; } }
    const emp = (n && est.empresas[n - 1]) || est.empresas.find(e => { const nome = normalizarTexto(e.name); return t.includes(nome) || nome.split(' ').filter(w => w.length > 3).some(w => t.includes(w)); });
    if(!emp){ falarVozIndex('Não entendi qual empresa. Fala o número de 1 a ' + est.empresas.length + '.'); return true; }
    iniciarPostarVideoPorVozIndex(emp);
    return true;
  }
  if(est.etapa === 'arquivo'){
    if(typeof arquivoVideoSelecionado !== 'undefined' && arquivoVideoSelecionado){
      est.etapa = 'titulo';
      falarVozIndex('Vídeo escolhido. Qual o título do vídeo? Tipo "como faço a instalação".');
    } else {
      falarVozIndex('Ainda não tem vídeo. Toca em "Gravar agora" ou "Escolher da galeria", e depois fala "pronto".');
    }
    return true;
  }
  if(est.etapa === 'titulo'){
    const campo = document.getElementById('video-titulo-input');
    if(campo) campo.value = transcricao.trim().slice(0, 80);
    est.etapa = 'confirmar';
    falarVozIndex('Título: ' + (campo ? campo.value : transcricao) + '. Posso publicar o vídeo? Fala sim ou não.');
    return true;
  }
  if(est.etapa === 'confirmar'){
    if(/^(sim|pode|publica|publicar|manda|isso|ok|beleza)\b/.test(t)){
      _estadoVideoFormVozIndex = null;
      const botao = form ? form.querySelector('button[type="submit"]') : null;
      if(botao) botao.click();
      falarVozIndex('Enviando o vídeo, pode demorar um pouco...');
      let tent = 0;
      const vigiar = setInterval(() => {
        const msg = (document.getElementById('video-msg') || {}).textContent || '';
        if(/publicado|erro|limite|escolhe|escreve/i.test(msg) || ++tent > 60){
          clearInterval(vigiar);
          falarVozIndex(/publicado/i.test(msg) ? 'Vídeo publicado! Ele já aparece na seção de vídeos.' : (msg ? 'Não deu pra publicar: ' + msg : 'Ainda está enviando. Confere daqui a pouco na seção de vídeos.'));
        }
      }, 1000);
      return true;
    }
    if(/^nao\b/.test(t)){ _estadoVideoFormVozIndex = null; falarVozIndex('Ok, não publiquei. O formulário ficou aberto na tela.'); return true; }
    falarVozIndex('Fala "sim" pra publicar, ou "não".');
    return true;
  }
  return false;
}

// Veio de outra página pedindo "postar vídeo" (index.html?voz=video)
(function(){
  try{
    if(new URLSearchParams(location.search).get('voz') !== 'video') return;
    let tentativas = 0;
    const esperar = setInterval(() => {
      tentativas++;
      const pronto = typeof currentUser !== 'undefined' && currentUser && typeof entries !== 'undefined' && entries.length;
      if(pronto || tentativas > 20){
        clearInterval(esperar);
        setTimeout(() => iniciarPostarVideoPorVozIndex(), 1800);
      }
    }, 500);
  } catch(e){}
})();

// ---------- STORIES (NOVIDADES) POR VOZ ----------
// "ver stories" / "novidades" / "estoris": diz quem postou e pergunta de
// quem quer ver; com o modo voz ligado, cada foto é lida em voz alta e
// espera o comando ("próximo", "voltar", "comprar", "ver produto", "fechar")
// em vez de passar sozinha a cada 5 segundos.
let _estadoStoriesVozIndex = null;

function _pedeVerStoriesIndex(t){
  if(/\b(postar|publicar|colocar|criar|fazer|adicionar|que sigo|feed)\b/.test(t)) return false;
  return /\b(stories|story|storys|storie|estori|estoris|estorias|estoria|status|historias|historia)\b/.test(t);
}

function _nomeGrupoStoryIndex(grupo){
  return grupo.tipo === 'empresa' ? grupo.empresa.name : grupo.nome;
}

// Manda a novidade aberta pro lugar falado. Devolve false se não disse onde.
function _compartilharStoryPorVozIndex(t, soOnde){
  if(/^(cancelar|cancela|deixa|nao|nada)\b/.test(t)){ falarVozIndex('Ok, não compartilhei.'); return true; }
  const slide = storyEmpresaAtual && storyEmpresaAtual.slidesFlat ? storyEmpresaAtual.slidesFlat[storySlideAtual] : null;
  if(!slide){ falarVozIndex('Não achei a novidade aberta.'); return true; }
  const link = slide.foto;
  const texto = `Vi essa novidade de ${slide.nome} no GuiaZap!`;
  const L = encodeURIComponent(link), T = encodeURIComponent(texto);
  let url = null, fala = '';
  if(/\b(whatsapp|whats|zap|wats|uats)\b/.test(t)){ url = `https://wa.me/?text=${T}%20${L}`; fala = 'Abrindo o WhatsApp pra você escolher pra quem mandar.'; }
  else if(/\b(facebook|face)\b/.test(t)){ url = `https://www.facebook.com/sharer/sharer.php?u=${L}`; fala = 'Abrindo o Facebook.'; }
  else if(/\b(telegram|telegran)\b/.test(t)){ url = `https://t.me/share/url?url=${L}&text=${T}`; fala = 'Abrindo o Telegram.'; }
  else if(/\b(twitter|x)\b/.test(t)){ url = `https://twitter.com/intent/tweet?text=${T}&url=${L}`; fala = 'Abrindo o X.'; }
  else if(/\b(papo|chat|guiazap|conversa)\b/.test(t)){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    falarVozIndex('Abrindo o Papo pra você escolher pra quem mandar.');
    setTimeout(() => compartilharNoChat(link, '📸 ' + texto), 1200);
    return true;
  }
  else if(/\b(copiar|copia|link)\b/.test(t)){
    (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(
      () => falarVozIndex('Link copiado. É só colar onde quiser.'),
      () => falarVozIndex('Não consegui copiar o link nesse celular.'));
    return true;
  }
  if(!url) return false;
  falarVozIndex(fala);
  // Sem toque na tela o navegador bloqueia janela nova: abre na mesma aba
  localStorage.setItem('retomarModoVozAoCarregar', '1');
  setTimeout(() => { window.location.href = url; }, 900);
  return true;
}

function _storyViewerAbertoIndex(){
  const v = document.getElementById('story-viewer');
  return !!(v && v.style.display !== 'none' && v.style.display !== '');
}

function listarStoriesPorVozIndex(){
  const chaves = (storiesOrdemChaves || []).filter(c => storiesAgrupadas[c]);
  if(!chaves.length){
    _estadoStoriesVozIndex = null;
    falarVozIndex('Ninguém postou novidade agora. Se quiser postar a sua, fala "postar story".');
    return;
  }
  if(chaves.length === 1){
    _estadoStoriesVozIndex = null;
    abrirStoryViewer(chaves[0]);
    return;
  }
  const nomes = chaves.slice(0, 10).map((c, i) => (i + 1) + ': ' + _nomeGrupoStoryIndex(storiesAgrupadas[c]));
  _estadoStoriesVozIndex = { etapa: 'escolher', chaves };
  falarVozIndex('Tem novidades de ' + chaves.length + ': ' + nomes.join('. ') + (chaves.length > 10 ? ', e mais ' + (chaves.length - 10) : '') + '. De quem você quer ver? Fala o nome, o número, ou "todos" pra ver em sequência.');
}

function _descreverSlideStoryVozIndex(){
  if(!storyEmpresaAtual || !storyEmpresaAtual.slidesFlat) return '';
  const total = storyEmpresaAtual.slidesFlat.length;
  const slide = storyEmpresaAtual.slidesFlat[storySlideAtual];
  if(!slide) return '';
  let fala = 'Novidade de ' + slide.nome + (total > 1 ? ', foto ' + (storySlideAtual + 1) + ' de ' + total : '') + '. ';
  if(slide.produto_nome) fala += 'Produto: ' + slide.produto_nome + (slide.produto_preco ? ', ' + slide.produto_preco + ' reais' : '') + '. ';
  if(slide.texto) fala += slide.texto + '. ';
  if(!slide.produto_nome && !slide.texto) fala += 'Só a foto, sem texto. ';
  if(_souDonoDoSlideStory(slide)) fala += 'Essa novidade é sua. Fala "próximo", "voltar", "compartilhar", "excluir"' + (slide.produto_id ? ', "ver produto"' : '') + ', ou "fechar".';
  else fala += 'Fala "próximo", "voltar", "compartilhar", ' + (slide.tipo === 'pessoa' ? '"conversar"' : '"comprar"') + (slide.produto_id ? ', "ver produto"' : '') + ', ou "fechar".';
  return fala;
}

// Com o modo voz ligado, a foto não passa sozinha: lê e espera o comando
(function(){
  const renderOriginal = renderStorySlideAtual;
  renderStorySlideAtual = function(){
    renderOriginal.apply(this, arguments);
    if(typeof _vozIndexAtiva !== 'undefined' && _vozIndexAtiva && _storyViewerAbertoIndex()){
      clearTimeout(storyTimer);
      const fala = _descreverSlideStoryVozIndex();
      if(fala) falarVozIndex(fala);
    }
  };
})();

function tratarStoriesPorVozIndex(t){
  // Com o story aberto na tela, os comandos são pra ele
  if(_storyViewerAbertoIndex()){
    if(/^(proximo|proxima|passa|passar|avanca|avancar|seguinte|pula|pular|outra|outro|mais)\b/.test(t)){ avancarStorySlide(); if(!_storyViewerAbertoIndex()) falarVozIndex('Acabaram as novidades.'); return true; }
    if(/^(voltar|volta|anterior|antes|de volta)\b/.test(t)){ voltarStorySlide(); return true; }
    if(/^(repete|repetir|de novo|o que tem|ler)\b/.test(t)){ falarVozIndex(_descreverSlideStoryVozIndex()); return true; }
    if(/^(fechar|fecha|sair|sai|parar|chega|pronto)\b/.test(t)){ fecharStoryViewer(); falarVozIndex('Fechei as novidades.'); return true; }
    if(_estadoStoriesVozIndex && _estadoStoriesVozIndex.etapa === 'confirmar_excluir'){
      if(/^(sim|pode|exclui|excluir|apaga|apagar|confirmo|isso)\b/.test(t)){
        _estadoStoriesVozIndex = null;
        excluirStoryDoViewer(true).then(ok => falarVozIndex(ok ? 'Novidade excluída. Ela não aparece mais pra ninguém.' : 'Não consegui excluir agora. Tenta de novo daqui a pouco.'));
        return true;
      }
      _estadoStoriesVozIndex = null;
      if(/^nao\b|cancelar|deixa/.test(t)){ falarVozIndex('Ok, não excluí.'); return true; }
    }
    // Compartilhar (antes "compartilhar o produto" caía no "ver produto" e ia pra Vitrine)
    const esperandoOnde = _estadoStoriesVozIndex && _estadoStoriesVozIndex.etapa === 'compartilhar';
    if(esperandoOnde || /\b(compartilhar|compartilha|compartilhe|enviar|envia|manda|mandar|divulgar|repassar|encaminhar)\b/.test(t)){
      if(esperandoOnde) _estadoStoriesVozIndex = null;
      if(_compartilharStoryPorVozIndex(t, esperandoOnde)) return true;
      if(esperandoOnde){ falarVozIndex('Não entendi onde. Fala "WhatsApp", "Papo", "Facebook", "Telegram" ou "copiar link". Ou "cancelar".'); _estadoStoriesVozIndex = { etapa: 'compartilhar' }; return true; }
      clearTimeout(storyTimer);
      _estadoStoriesVozIndex = { etapa: 'compartilhar' };
      falarVozIndex('Compartilhar onde? WhatsApp, Papo, Facebook, Telegram, ou copiar o link?');
      return true;
    }
    if(/\b(excluir|exclui|apagar|apaga|deletar|remover|tirar)\b/.test(t)){
      const slide = storyEmpresaAtual && storyEmpresaAtual.slidesFlat ? storyEmpresaAtual.slidesFlat[storySlideAtual] : null;
      if(!_souDonoDoSlideStory(slide)){ falarVozIndex('Essa novidade não é sua, então não dá pra excluir.'); return true; }
      clearTimeout(storyTimer);
      _estadoStoriesVozIndex = { etapa: 'confirmar_excluir' };
      falarVozIndex('Excluir essa novidade agora? Ela some pra todo mundo. Fala "sim" ou "não".');
      return true;
    }
    if(/\b(ver produto|abrir produto|produto)\b/.test(t)){
      const link = document.querySelector('#story-acoes .story-btn-produto');
      if(!link){ falarVozIndex('Essa novidade não tem produto ligado.'); return true; }
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
      falarVozIndex('Abrindo o produto na Vitrine...');
      setTimeout(() => { window.location.href = link.getAttribute('href'); }, 1200);
      return true;
    }
    if(/\b(comprar|compra|quero|whatsapp|zap|conversar|falar|chamar|papo|mensagem)\b/.test(t)){
      const link = document.querySelector('#story-acoes .story-btn-comprar');
      if(!link){ falarVozIndex('Não tem contato nessa novidade.'); return true; }
      const href = link.getAttribute('href');
      const ehZap = /wa\.me/.test(href);
      if(!ehZap){ localStorage.setItem('retomarModoVozAoCarregar', '1'); if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto(); }
      falarVozIndex(ehZap ? 'Abrindo o WhatsApp com a mensagem pronta...' : 'Abrindo a conversa no Papo...');
      setTimeout(() => { window.location.href = href; }, 1200);
      return true;
    }
  }

  // Escolhendo de quem ver
  if(_estadoStoriesVozIndex && _estadoStoriesVozIndex.etapa === 'escolher'){
    const chaves = _estadoStoriesVozIndex.chaves;
    if(/^(cancelar|nenhum|nenhuma|deixa|nao)$/.test(t)){ _estadoStoriesVozIndex = null; falarVozIndex('Tudo bem.'); return true; }
    let escolhida = null;
    if(/\b(todos|todas|tudo|sequencia|comecar|comeca|o primeiro|a primeira)\b/.test(t)) escolhida = chaves[0];
    if(!escolhida){
      const ord = { um: 1, primeiro: 1, dois: 2, segundo: 2, tres: 3, terceiro: 3, quatro: 4, quarto: 4, cinco: 5, quinto: 5, seis: 6, sexto: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
      const d = t.match(/\b(\d{1,2})\b/);
      let n = d ? parseInt(d[1], 10) : null;
      if(!n) for(const w of t.split(' ')){ if(ord[w]){ n = ord[w]; break; } }
      if(n && chaves[n - 1]) escolhida = chaves[n - 1];
    }
    if(!escolhida){
      const palavras = t.split(' ').filter(w => w.length > 2 && !/^(ver|quero|das|dos|da|do|de|novidade|novidades|story|stories)$/.test(w));
      escolhida = chaves.find(c => {
        const nome = normalizarTexto(_nomeGrupoStoryIndex(storiesAgrupadas[c]));
        return palavras.length && palavras.some(w => nome.includes(w));
      }) || null;
    }
    if(escolhida){ _estadoStoriesVozIndex = null; abrirStoryViewer(escolhida); return true; }
    if(!_pedeVerStoriesIndex(t)){ _estadoStoriesVozIndex = null; return false; }
  }

  if(_pedeVerStoriesIndex(t)){ listarStoriesPorVozIndex(); return true; }
  return false;
}

// Veio de outra página pedindo "ver stories" (index.html?voz=stories)
(function(){
  try{
    if(new URLSearchParams(location.search).get('voz') !== 'stories') return;
    let tentativas = 0;
    const esperar = setInterval(() => {
      tentativas++;
      const carregou = typeof storiesOrdemChaves !== 'undefined' && document.getElementById('stories-linha') && document.getElementById('stories-linha').innerHTML.trim();
      if(carregou || tentativas > 20){
        clearInterval(esperar);
        setTimeout(listarStoriesPorVozIndex, 1500);
      }
    }, 500);
  } catch(e){}
})();

async function falarMeuCodigoGuiaZapIndex(){
  if(!currentUser){
    falarVozIndex('Pra ver seu código, entra na sua conta primeiro.');
    return;
  }
  const codigo = await garantirCodigoGuiaZap();
  if(!codigo){
    falarVozIndex('Não consegui pegar seu código agora. Tenta de novo daqui a pouco.');
    return;
  }
  const box = document.getElementById('codigo-guiazap-box');
  const input = document.getElementById('codigo-guiazap-input');
  if(box && input){ box.style.display = 'block'; input.value = codigo; box.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  const soletrado = String(codigo).split('').map(c => /[a-z]/i.test(c) ? c.toUpperCase() + ',' : c).join(' ');
  falarVozIndex('Seu código GuiaZap é: ' + soletrado + '. Passa ele pra quem quiser te achar no Papo.');
}

// Veio de outra página pedindo o código ("meu código guiazap" lá na
// Vitrine, por exemplo): fala assim que a página e o login carregarem
(function(){
  try{
    if(new URLSearchParams(location.search).get('voz') !== 'codigo') return;
    let tentativas = 0;
    const esperar = setInterval(() => {
      tentativas++;
      if(typeof currentUser !== 'undefined' && currentUser){
        clearInterval(esperar);
        setTimeout(falarMeuCodigoGuiaZapIndex, 1500);
      } else if(tentativas > 20){
        clearInterval(esperar);
      }
    }, 500);
  } catch(e){}
})();

// "Conectar ao Mercado Pago" por voz: acha a empresa da pessoa no plano
// Vendas e abre o login do Mercado Pago (igual tocar no botão do card)
function _pedeConectarMercadoPago(t){
  return /(conectar|ligar|configurar|vincular|cadastrar)( (ao|o|com o|com|meu|minha conta do|a conta do|conta do))? mercado ?pago/.test(String(t || ''));
}

async function conectarMercadoPagoPorVozIndex(){
  if(!currentUser){
    falarVozIndex('Pra conectar o Mercado Pago, entra na sua conta primeiro.');
    return;
  }
  const minhas = entries.filter(e => e.user_id === currentUser.id && e.plano === 'vendas');
  if(minhas.length === 0){
    falarVozIndex('A conexão com o Mercado Pago é pra empresa no plano Vendas, que vende pela Vitrine. Você ainda não tem empresa nesse plano.');
    return;
  }
  const faltam = minhas.filter(e => !e.mpConectado);
  if(faltam.length === 0){
    falarVozIndex(minhas.length === 1 ? 'Seu Mercado Pago já está conectado. Os pagamentos já caem direto na sua conta.' : 'O Mercado Pago já está conectado em todas as suas empresas.');
    return;
  }
  if(faltam.length > 1){
    const btn = document.getElementById('btn-mp-conectar-' + faltam[0].id);
    if(btn) btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
    falarVozIndex('Você tem ' + faltam.length + ' empresas sem Mercado Pago: ' + faltam.map(e => e.name).join(', ') + '. Toca no botão Conectar Mercado Pago da que você quer.');
    return;
  }
  const emp = faltam[0];
  const btn = document.getElementById('btn-mp-conectar-' + emp.id);
  if(btn) btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
  falarVozIndex('Vou abrir o Mercado Pago pra conectar a ' + emp.name + '. Lá você entra na sua conta e toca em autorizar.');
  setTimeout(() => conectarMercadoPago(emp.id), 5000);
}

// Veio de outra página pedindo pra conectar o Mercado Pago
(function(){
  try{
    if(new URLSearchParams(location.search).get('voz') !== 'mercadopago') return;
    let tentativas = 0;
    const esperar = setInterval(() => {
      tentativas++;
      if(typeof currentUser !== 'undefined' && currentUser && entries.length){
        clearInterval(esperar);
        // espera um pouco a mais pro status do Mercado Pago carregar
        setTimeout(conectarMercadoPagoPorVozIndex, 2500);
      } else if(tentativas > 30){
        clearInterval(esperar);
      }
    }, 500);
  } catch(e){}
})();

async function mostrarMeuCodigoGuiaZap(){
  if(!currentUser) return;
  const box = document.getElementById('codigo-guiazap-box');
  const jaAberto = box.style.display === 'block';
  box.style.display = jaAberto ? 'none' : 'block';
  if(jaAberto) return;

  const input = document.getElementById('codigo-guiazap-input');
  input.value = 'carregando...';
  const codigo = await garantirCodigoGuiaZap();
  input.value = codigo || 'erro ao gerar, tente de novo';
}

function copiarCodigoGuiaZap(){
  const input = document.getElementById('codigo-guiazap-input');
  navigator.clipboard.writeText(input.value).then(() => {
    alert('Código copiado! Compartilhe com quem você quer que te encontre no chat.');
  }).catch(() => {
    input.select();
    alert('Selecione e copie manualmente (Ctrl+C).');
  });
}

function mostrarLinkIndicacao(){
  if(!currentUser) return;
  const box = document.getElementById('indicacao-box');
  const jaAberto = box.style.display === 'block';
  box.style.display = jaAberto ? 'none' : 'block';
  if(!jaAberto){
    const link = `${window.location.origin}/index.html?ref=${currentUser.id}`;
    document.getElementById('indicacao-link-input').value = link;
  }
}

async function copiarLinkIndicacao(){
  const input = document.getElementById('indicacao-link-input');
  try{
    await navigator.clipboard.writeText(input.value);
    alert('Link copiado! Compartilhe com outras empresas.');
  } catch(e){
    input.select();
    alert('Selecione e copie manualmente (Ctrl+C).');
  }
}

async function atualizarUltimoLogin(){
  if(!currentUser) return;
  const { error } = await supabaseClient.from('profissionais').update({ ultimo_login: new Date().toISOString() }).eq('user_id', currentUser.id);
  if(error){ console.error(error); return; }

  entries.forEach(e => { if(e.user_id === currentUser.id) e.ultimo_login = new Date().toISOString(); });
}

let _notifJaIniciado = false;

function tentarIniciarNotificacoes(){
  if(!currentUser){ _notifJaIniciado = false; return; }
  if(_notifJaIniciado || !loaded) return;
  _notifJaIniciado = true;
  const meusIds = entries.filter(e => e.user_id === currentUser.id).map(e => e.id);
  if(typeof initNotificacoes === 'function'){
    initNotificacoes({ supabaseClient, userId: currentUser.id, empresaIds: meusIds, escutarChamadas: true });
  }
}

async function updateAuthUI(){
  const loggedOutBox = document.getElementById('auth-logged-out');
  const loggedInBox = document.getElementById('auth-logged-in');
  const addBtn = document.getElementById('add-btn');

  await loadSeguindo();
  await loadContagemSeguidores();
  await carregarAgendaContatos();

  if(currentUser){
    loggedOutBox.style.display = 'none';
    loggedInBox.style.display = 'flex';
    document.getElementById('auth-email-display').textContent = currentUser.email;
    addBtn.style.display = 'block';
    abrirCadastroSePendente();
    abrirStorySeVindoDoProduto();
    abrirLoginSeVeioDoPapo();
    abrirFormVideoSePendente();
    atualizarUltimoLogin();
    atualizarVisibilidadeBotaoPush();
    exibirBadgeMeuCodigoGuiaZap();
    const btnChatFlutuante = document.getElementById('btn-chat-flutuante');
    if(btnChatFlutuante) btnChatFlutuante.style.display = 'flex';
  } else {
    loggedOutBox.style.display = 'block';
    loggedInBox.style.display = 'none';
    addBtn.style.display = 'none';
    document.getElementById('trocar-senha-box').style.display = 'none';
    closeForm();
    abrirStorySeVindoDoProduto();
    const btnChatFlutuante = document.getElementById('btn-chat-flutuante');
    if(btnChatFlutuante) btnChatFlutuante.style.display = 'none';
    abrirLoginSeVeioDoPapo();
    const btnPush = document.getElementById('btn-ativar-push');
    if(btnPush) btnPush.style.display = 'none';
  }
  render();
  renderStoriesLinha();
  tentarIniciarNotificacoes();
  atualizarVisibilidadeBotaoPush();
}

async function signUp(){
  const nome = document.getElementById('auth-nome').value.trim();
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  const msg = document.getElementById('auth-msg');
  const aceitou = document.getElementById('aceite-termos').checked;

  if(!nome || !email || !password){ msg.textContent = 'preencha nome, e-mail e senha'; return; }
  if(!aceitou){ msg.textContent = 'você precisa aceitar os Termos de Uso e a Política de Privacidade'; return; }

  msg.textContent = 'criando conta...';
  const { error } = await supabaseClient.auth.signUp({
    email, password,
    options: { data: { nome, termos_aceitos_em: new Date().toISOString() } }
  });
  if(error){ msg.textContent = error.message; return; }
  msg.textContent = 'conta criada! verifique seu e-mail se for solicitado, ou já pode entrar.';
  localStorage.setItem('abrirCadastroAposLogin', '1');
}

function obterDeviceTokenPin(){
  let token = localStorage.getItem('device_token_pin');
  if(!token){
    token = 'dev_' + Array.from(crypto.getRandomValues(new Uint8Array(20))).map(b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('device_token_pin', token);
  }
  return token;
}

async function signIn(){
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  const msg = document.getElementById('auth-msg');
  if(!email || !password){ msg.textContent = 'preencha e-mail e senha'; return; }

  msg.textContent = 'entrando...';
  const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if(error){ msg.textContent = error.message; return; }
  msg.textContent = '';
  try{ localStorage.setItem('ultimo_email_login', email); } catch(e){}

  // Se esse aparelho ainda não tem um PIN de login rápido configurado,
  // oferece a opção — útil especialmente pra quem usa leitor de tela, já
  // que digitar e-mail/senha toda vez é mais trabalhoso
  if(!localStorage.getItem('pin_login_configurado_neste_aparelho')){
    setTimeout(oferecerConfigurarPinLogin, 800);
  }
}

async function oferecerConfigurarPinLogin(){
  // Marca que já perguntou nesse aparelho ANTES de qualquer coisa — assim,
  // mesmo que a pessoa cancele ou feche sem completar, não fica perguntando
  // de novo toda vez que ela entra
  localStorage.setItem('pin_login_configurado_neste_aparelho', '1');

  if(!confirm('Quer configurar um PIN de 4 números pra entrar mais rápido nesse mesmo aparelho da próxima vez (sem digitar e-mail/senha de novo)?')) return;

  const pin = prompt('Escolhe um PIN de 4 números:');
  if(!pin || !/^\d{4,6}$/.test(pin)){ alert('PIN precisa ter de 4 a 6 números. Você pode configurar depois, se quiser.'); return; }

  const { data: { session } } = await supabaseClient.auth.getSession();
  const deviceToken = obterDeviceTokenPin();

  try{
    const resp = await fetch('/.netlify/functions/definir-pin-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ pin, deviceToken })
    });
    const data = await resp.json();
    if(!resp.ok){ alert('Erro ao configurar PIN: ' + (data.error || 'tenta de novo')); return; }

    // Salva o mesmo PIN também como PIN de voz — assim um cadastro só serve
    // pra entrar rápido nesse aparelho E pra confirmar pagamento por voz
    try{
      await fetch('/.netlify/functions/definir-pin-voz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ pin, access_token: session.access_token })
      });
    } catch(e){ console.warn('erro ao salvar PIN de voz junto', e); }

    alert('✓ PIN configurado! Da próxima vez, é só usar o botão "Entrar com PIN" nesse mesmo aparelho — e o mesmo PIN também confirma pagamentos por voz.');
  } catch(e){
    console.error(e);
  }
}

// "Esqueci / trocar PIN" — o PIN nunca fica guardado de um jeito que dê
// pra "ler de volta" (só a versão embaralhada), então não tem como
// RECUPERAR o PIN antigo. O que dá pra fazer é criar um NOVO: quem está
// logado na própria conta (e-mail e senha, ou pelo "Esqueci minha senha")
// já provou que é o dono, então pode trocar sem saber o PIN antigo.
// Troca nos dois lugares de uma vez: PIN de voz (pagar por voz) e PIN de
// login rápido deste aparelho — são o mesmo PIN.
async function hashPinLocalIndex(pin, userId){
  const data = new TextEncoder().encode(String(pin) + ':' + String(userId));
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function trocarPinEsquecido(){
  const { data: { session } } = await supabaseClient.auth.getSession();
  if(!session || !session.user){
    alert('Pra criar um PIN novo, entra primeiro na sua conta com e-mail e senha. Se não lembrar a senha, usa o "Esqueci minha senha".');
    return;
  }

  const pin = prompt('Digite o NOVO PIN (de 4 a 6 números):');
  if(pin === null) return;
  if(!/^\d{4,6}$/.test(pin.trim())){ alert('O PIN precisa ter de 4 a 6 números.'); return; }
  const pin2 = prompt('Digite o novo PIN de novo, pra confirmar:');
  if(pin2 === null) return;
  if(pin2.trim() !== pin.trim()){ alert('Os dois PINs ficaram diferentes. Tenta de novo.'); return; }
  const pinFinal = pin.trim();

  try{
    const resultados = await Promise.allSettled([
      fetch('/.netlify/functions/definir-pin-voz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ pin: pinFinal, access_token: session.access_token })
      }),
      fetch('/.netlify/functions/definir-pin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ pin: pinFinal, deviceToken: obterDeviceTokenPin() })
      })
    ]);
    const vozOk = resultados[0].status === 'fulfilled' && resultados[0].value.ok;
    const loginOk = resultados[1].status === 'fulfilled' && resultados[1].value.ok;

    if(!vozOk && !loginOk){
      alert('Não consegui salvar o PIN novo agora. Confere a internet e tenta de novo.');
      return;
    }

    // Atualiza também a cópia que fica neste aparelho (usada pra destravar
    // o modo somente voz e conferir o PIN no Papo)
    localStorage.setItem('guiazap_pin_hash_' + session.user.id, await hashPinLocalIndex(pinFinal, session.user.id));
    if(loginOk) localStorage.setItem('pin_login_configurado_neste_aparelho', '1');

    alert(vozOk && loginOk
      ? '✓ PIN novo salvo! Ele já vale pra pagar por voz e pra entrar com PIN neste aparelho.'
      : (vozOk ? '✓ PIN de voz trocado. O login rápido com PIN neste aparelho não foi atualizado agora — tenta de novo mais tarde.'
               : '✓ PIN de login rápido trocado. O PIN de voz não foi atualizado agora — tenta de novo mais tarde.'));
  } catch(e){
    console.error(e);
    alert('Erro ao trocar o PIN. Tenta de novo.');
  }
}

// Entra com o PIN sem janelinha nenhuma (usado pela voz). Devolve { ok, erro }.
async function _loginComPinCore(pin){
  const deviceToken = localStorage.getItem('device_token_pin');
  if(!deviceToken) return { ok: false, erro: 'Esse aparelho ainda não tem PIN configurado.' };
  try{
    const resp = await fetch('/.netlify/functions/login-com-pin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin, deviceToken })
    });
    const data = await resp.json();
    if(!resp.ok) return { ok: false, erro: data.error || 'PIN não conferiu.' };
    let { error } = await supabaseClient.auth.verifyOtp({ token_hash: data.hashedToken, type: 'magiclink' });
    if(error) ({ error } = await supabaseClient.auth.verifyOtp({ token_hash: data.hashedToken, type: 'email' }));
    if(error) return { ok: false, erro: 'O PIN está certo, mas não consegui completar a entrada agora.' };
    return { ok: true };
  } catch(e){
    return { ok: false, erro: 'Sem conexão pra entrar agora.' };
  }
}

async function entrarComPin(){
  const pin = prompt('Digite seu PIN de login:');
  if(!pin) return;

  const deviceToken = localStorage.getItem('device_token_pin');
  if(!deviceToken){ alert('Esse aparelho ainda não tem PIN configurado. Faz login normal primeiro.'); return; }

  try{
    const resp = await fetch('/.netlify/functions/login-com-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin, deviceToken })
    });
    const data = await resp.json();

    if(!resp.ok){ alert((data.error || 'Erro ao entrar com PIN.') + '\n\nEsqueceu o PIN? Entra com e-mail e senha e toca em "🔢 Esqueci / trocar PIN" pra criar um novo.'); return; }

    // O servidor devolve o "hashed_token" do link de acesso. Ele tem que ir
    // como token_hash — mandando como "token" junto com o e-mail, o Supabase
    // acha que é o código de 6 números e responde "Token has expired or is
    // invalid", mesmo com o PIN certo
    let { error } = await supabaseClient.auth.verifyOtp({ token_hash: data.hashedToken, type: 'magiclink' });
    if(error) ({ error } = await supabaseClient.auth.verifyOtp({ token_hash: data.hashedToken, type: 'email' }));
    if(error){
      console.error('verifyOtp PIN:', error);
      const msg = 'O PIN está certo, mas não consegui completar a entrada agora. Tenta de novo, ou entra com e-mail e senha.';
      alert(msg);
      return;
    }

    window.location.reload();
  } catch(e){
    console.error(e);
    alert('Erro ao entrar com PIN.');
  }
}

async function signOut(){
  modoGerenciarAtivo = false;
  meuCodigoGuiaZapAtual = null;
  await supabaseClient.auth.signOut();
  document.getElementById('auth-email').value = '';
  document.getElementById('auth-password').value = '';
  document.getElementById('auth-msg').textContent = '';
}

async function forgotPassword(){
  const email = document.getElementById('auth-email').value.trim();
  const msg = document.getElementById('auth-msg');
  if(!email){ msg.textContent = 'digite seu e-mail no campo acima primeiro'; return; }

  msg.textContent = 'enviando e-mail...';
  const redirectTo = window.location.origin + '/reset-password.html';
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo });
  if(error){ msg.textContent = error.message; return; }
  msg.textContent = 'e-mail enviado! verifique sua caixa de entrada.';
}

function toggleTrocarSenha(){
  const box = document.getElementById('trocar-senha-box');
  const abrir = box.style.display === 'none';
  box.style.display = abrir ? 'block' : 'none';
  document.getElementById('trocar-senha-msg').textContent = '';
  if(abrir){
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { try{ document.getElementById('nova-senha').focus(); }catch(e){} }, 350);
  }
}

async function trocarSenha(){
  const pass1 = document.getElementById('nova-senha').value;
  const pass2 = document.getElementById('confirmar-nova-senha').value;
  const msg = document.getElementById('trocar-senha-msg');

  if(!pass1 || pass1.length < 6){ msg.textContent = 'a senha precisa ter pelo menos 6 caracteres'; return; }
  if(pass1 !== pass2){ msg.textContent = 'as senhas não coincidem'; return; }

  msg.textContent = 'salvando...';
  const { error } = await supabaseClient.auth.updateUser({ password: pass1 });
  if(error){ msg.textContent = error.message; return; }

  msg.textContent = 'senha alterada com sucesso!';
  document.getElementById('nova-senha').value = '';
  document.getElementById('confirmar-nova-senha').value = '';
  setTimeout(() => { toggleTrocarSenha(); }, 1500);
}

// ---------- DADOS ----------

let denunciasPorEmpresa = {};

async function loadDenunciasPorEmpresa(){
  const { data, error } = await supabaseClient.rpc('empresas_com_denuncia');
  if(error){ console.error(error); return; }
  denunciasPorEmpresa = {};
  (data || []).forEach(d => { denunciasPorEmpresa[d.profissional_id] = true; });
  render();
}

async function loadContadorPlataforma(){
  const container = document.getElementById('contador-plataforma');
  if(!container) return;

  const [{ count: totalCadastros }, { count: totalProdutos }] = await Promise.all([
    supabaseClient.from('profissionais').select('id', { count: 'exact', head: true }).eq('status_pagamento', 'ativo'),
    supabaseClient.from('produtos').select('id', { count: 'exact', head: true })
  ]);

  if(totalCadastros === null && totalProdutos === null) return;

  container.textContent = `${totalCadastros ?? 0} profissionais e empresas cadastradas 🤝 ${totalProdutos ?? 0} produtos na Vitrine`;
}

async function loadEntries(){
  const { data, error } = await supabaseClient
    .from('profissionais')
    .select('id, name, cat, categorias_extra, estado, cidade, bairro, whatsapp, contatos_extra, foto, status_pagamento, plano, verificado, visualizacoes, created_at, user_id, notificar_seguidores, verificacao_pago, verificacao_status, verificacao_documento_caminho, verificacao_email_confirmado, verificacao_whatsapp_confirmado, latitude, longitude, horario_dias, horario_abre, horario_fecha, ultimo_login, status_disponibilidade, impulsionado_ate, veiculo_modelo, veiculo_placa, veiculo_modelo_carro, veiculo_placa_carro, veiculo_tipos, entregador_equipamentos, entregador_tipos_carga, localizacao_confirmada_manualmente, rua, numero')
    .order('name', { ascending: true });
  if(error){
    console.error(error);
    document.getElementById('loading').textContent = 'Erro ao carregar. Confira o config.js e as políticas do Supabase.';
    return;
  }
  entries = data;
  loaded = true;
  document.getElementById('loading').style.display = 'none';
  populateEstados();

  // Carrega uma versão bem leve dos produtos (só o necessário pra busca),
  // pra permitir encontrar uma empresa pela marca/categoria dos produtos
  // dela, mesmo sem abrir a Vitrine
  supabaseClient.from('produtos').select('id, profissional_id, nome, marca, categoria, categorias_extra, preco').neq('visivel_guiazap', false).then(({ data: produtosLeves }) => {
    produtosParaBuscaPrincipal = produtosLeves || [];
    render();
  });

  // Carrega o status de conexão do Mercado Pago só pras empresas do
  // próprio usuário (é uma tabela separada e protegida por segurança)
  if(currentUser){
    const { data: conexoes } = await supabaseClient.from('mp_conexoes').select('profissional_id, conectado');
    if(conexoes){
      conexoes.forEach(c => {
        const entry = entries.find(e => e.id === c.profissional_id);
        if(entry) entry.mpConectado = c.conectado;
      });
    }
  }

  // As avaliações (estrelinhas) e produtos em destaque são só um "acabamento"
  // visual — não precisam travar a lista principal aparecendo. Rodam em
  // paralelo, e a tela atualiza sozinha assim que cada uma terminar.
  loadAvaliacoes().then(render);
  loadProdutosDestaque();

  const params = new URLSearchParams(window.location.search);
  cadastroCompartilhadoId = params.get('p');

  const mpConectadoStatus = params.get('mp_conectado');
  if(mpConectadoStatus === 'sucesso'){
    alert('✅ Mercado Pago conectado com sucesso! Os pagamentos dos pedidos dessa empresa agora vão direto pra sua conta.');
    window.history.replaceState({}, '', window.location.pathname);
  } else if(mpConectadoStatus === 'erro'){
    alert('⚠️ Não foi possível conectar sua conta do Mercado Pago. Tenta de novo, ou fala com a gente se continuar dando erro.');
    window.history.replaceState({}, '', window.location.pathname);
  }

  // Salva quem indicou (se veio de um link de indicação), pra usar quando a
  // pessoa cadastrar uma empresa nova. Nunca sobrescreve um "ref" já salvo
  // antes, senão o último link clicado sempre "roubaria" a indicação.
  const refParam = params.get('ref');
  if(refParam && !localStorage.getItem('indicado_por')){
    localStorage.setItem('indicado_por', refParam);
  }

  const planoParam = params.get('plano');
  if(planoParam === 'basico' || planoParam === 'completo' || planoParam === 'premium' || planoParam === 'vendas' || planoParam === 'entregador'){
    planoEscolhido = planoParam;
    localStorage.setItem('planoEscolhido', planoEscolhido);
    localStorage.setItem('abrirCadastroAposLogin', '1');
    // Limpa o "?plano=..." da URL, senão ele fica sendo lido de novo a cada recarregamento
    // e reabre o formulário sozinho toda vez (inclusive depois de já ter salvo).
    window.history.replaceState({}, '', window.location.pathname);
  }

  abrirCadastroSePendente();
  abrirStorySeVindoDoProduto();
  loadContagemSeguidores().then(render);
  render();

  const abrirParam = params.get('abrir');
  if(abrirParam === 'configAtendimento'){
    window.history.replaceState({}, '', window.location.pathname);
    // Veio pelo modo voz (ex: "configurar atendimento automático" na
    // Vitrine): segue por voz, perguntando qual empresa. Antes abria uma
    // caixinha de digitar número que travava o modo voz.
    if(window._vozRetomadaAoCarregarIndex && typeof iniciarConfigAtendimentoPorVoz === 'function'){
      setTimeout(() => iniciarConfigAtendimentoPorVoz(), 2500);
    } else {
      setTimeout(() => { if(typeof abrirConfigAtendimentoDireto === 'function') abrirConfigAtendimentoDireto(); }, 600);
    }
  }

  const buscaVoz = params.get('q') || params.get('busca');
  if(buscaVoz){
    const campo = document.getElementById('search');
    if(campo) campo.value = buscaVoz;
    render();
    if(typeof falarVozIndex === 'function' && localStorage.getItem('retomarModoVozAoCarregar') === '1'){
      setTimeout(() => {
        if(typeof lerResultadosBuscaIndex === 'function') falarVozIndex(lerResultadosBuscaIndex());
      }, 1800);
    }
  }

  tentarIniciarNotificacoes();
  atualizarVisibilidadeBotaoPush();

  const btnPedidos = document.getElementById('btn-meus-pedidos');
  if(btnPedidos){
    const temEmpresaVendas = currentUser && entries.some(e => e.user_id === currentUser.id && e.plano === 'vendas');
    btnPedidos.style.display = temEmpresaVendas ? 'block' : 'none';
  }

  const btnMinhasCompras = document.getElementById('btn-minhas-compras');
  if(btnMinhasCompras){
    btnMinhasCompras.style.display = currentUser ? 'block' : 'none';
  }
}

function abrirCadastroSePendente(){
  if(currentUser && localStorage.getItem('abrirCadastroAposLogin') === '1'){
    localStorage.removeItem('abrirCadastroAposLogin');
    setTimeout(() => openForm(), 300);
  }
}

function abrirFormVideoSePendente(){
  if(!currentUser) return;
  const pendente = localStorage.getItem('abrirFormVideoAoCarregar');
  if(!pendente) return;
  localStorage.removeItem('abrirFormVideoAoCarregar');

  try{
    const { profissionalId, plano } = JSON.parse(pendente);
    if(profissionalId) setTimeout(() => abrirFormVideo(profissionalId, plano), 400);
  } catch(e){ console.error(e); }
}

function abrirLoginSeVeioDoPapo(){
  if(localStorage.getItem('abrirCadastroPapoAoCarregar') !== '1') return;

  if(currentUser){
    localStorage.removeItem('abrirCadastroPapoAoCarregar');
    window.location.href = 'chat.html';
    return;
  }

  const authBox = document.getElementById('auth-form-fields');
  if(authBox.style.display === 'none') toggleAuthForm();

  const msg = document.getElementById('auth-msg');
  if(msg) msg.textContent = '🔒 Crie uma conta (ou entre na sua) pra poder usar o Papo';

  setTimeout(() => {
    document.getElementById('auth-logged-out').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 300);
}

// Coloca o produto no formulário do Story: escolhe no "Vincular a um
// produto" (cria a opção se ainda não estiver na lista) e usa a foto dele
async function aplicarProdutoNoStoryIndex(produtoId, nome){
  const sel = document.getElementById('story-produto-id');
  if(sel){
    if(!Array.from(sel.options).some(o => o.value === String(produtoId))){
      const op = document.createElement('option');
      op.value = produtoId; op.textContent = nome || 'Produto';
      sel.appendChild(op);
    }
    sel.value = produtoId;
  }
  try{ await onProdutoStoryChange(); } catch(e){ console.warn('produto do story', e); }
}

// ---------- PUBLICAR STORY POR VOZ ----------
// Depois de abrir o Story com o produto: pergunta o texto, confirma e publica
let _estadoStoryFormVozIndex = null;

function iniciarStoryFormPorVozIndex(nomeProduto){
  const form = document.getElementById('story-form');
  if(!form || form.style.display === 'none') return;
  const temFoto = typeof storyFotosSelecionadas !== 'undefined' && storyFotosSelecionadas.length > 0;
  _estadoStoryFormVozIndex = { etapa: temFoto ? 'texto' : 'foto', nome: nomeProduto };
  if(typeof _vozIndexAtiva !== 'undefined' && !_vozIndexAtiva) return;
  if(temFoto){
    falarVozIndex('Abri o Story com ' + nomeProduto + ', já com a foto do produto. Quer escrever um texto? Fala o texto, tipo "chegou produto novo", ou "pular". Pra desistir, fala "cancelar".');
  } else {
    falarVozIndex('Abri o Story com ' + nomeProduto + ', mas esse produto não tem foto. Toca em "Tirar foto" ou "Escolher da galeria" e depois fala "pronto". Ou "cancelar".');
  }
}

async function tratarStoryFormPorVozIndex(transcricao){
  const est = _estadoStoryFormVozIndex;
  if(!est) return false;
  const form = document.getElementById('story-form');
  if(!form || form.style.display === 'none'){ _estadoStoryFormVozIndex = null; return false; }
  const t = normalizarTexto(transcricao).replace(/[.,!?]/g, '').trim();

  if(/^(cancelar|cancela|desistir|deixa|esquece|nao quero mais)$/.test(t)){
    _estadoStoryFormVozIndex = null;
    fecharFormStory();
    falarVozIndex('Tudo bem, não publiquei o Story.');
    return true;
  }
  if(est.etapa === 'foto'){
    if(typeof storyFotosSelecionadas !== 'undefined' && storyFotosSelecionadas.length){
      est.etapa = 'texto';
      falarVozIndex('Foto pronta. Quer escrever um texto? Fala o texto, ou "pular".');
    } else {
      falarVozIndex('Ainda não tem foto. Toca em "Tirar foto" ou "Escolher da galeria", e depois fala "pronto".');
    }
    return true;
  }
  if(est.etapa === 'texto'){
    const campo = document.getElementById('story-texto-input');
    if(campo) campo.value = /^(pular|pula|nao|sem texto|nada|nenhum)$/.test(t) ? '' : transcricao.trim().slice(0, 200);
    est.etapa = 'confirmar';
    const papo = document.getElementById('story-publicar-no-papo');
    falarVozIndex('Vou publicar o Story de ' + est.nome + (campo && campo.value ? ', com o texto: ' + campo.value : ', sem texto') + '. Seus seguidores vão ser avisados. Posso publicar? Fala "sim", "não", ou "também no Papo" pra publicar no Papo junto.' + (papo && papo.checked ? '' : ''));
    return true;
  }
  if(est.etapa === 'confirmar'){
    const papo = document.getElementById('story-publicar-no-papo');
    if(/papo/.test(t) && papo){ papo.checked = true; }
    if(/^(sim|pode|publica|publicar|manda|confirmo|isso|ok|beleza)\b/.test(t) || /papo/.test(t)){
      _estadoStoryFormVozIndex = null;
      const botao = form.querySelector('button[type="submit"]');
      if(botao) botao.click(); else form.requestSubmit();
      falarVozIndex('Publicando...');
      setTimeout(() => {
        const msg = (document.getElementById('story-msg') || {}).textContent || '';
        const visivel = form.style.display !== 'none';
        if(/erro|adicione|limite/i.test(msg)){
          falarVozIndex('Não deu pra publicar: ' + msg);
        } else if(/publicando/i.test(msg) && visivel){
          falarVozIndex('Ainda está enviando, a internet está lenta. Espera um pouquinho.');
        } else {
          falarVozIndex('Story publicado' + (papo && papo.checked ? ' e enviado no Papo' : '') + '! Quer mais alguma coisa?');
        }
      }, 3500);
      return true;
    }
    if(/^nao\b/.test(t)){
      _estadoStoryFormVozIndex = null;
      falarVozIndex('Ok, não publiquei. O formulário ficou aberto na tela, se quiser mexer.');
      return true;
    }
    falarVozIndex('Fala "sim" pra publicar, ou "não" pra deixar sem publicar.');
    return true;
  }
  return false;
}

function abrirStorySeVindoDoProduto(){
  const produtoId = localStorage.getItem('criarStoryProdutoId');
  const empresaId = localStorage.getItem('criarStoryEmpresaId');
  if(!produtoId || !empresaId) return;

  if(!currentUser){
    // Ainda não logado: mostra a área de login com uma mensagem clara, sem apagar
    // os dados salvos — assim que a pessoa logar, a gente continua de onde parou.
    const authBox = document.getElementById('auth-form-fields');
    if(authBox.style.display === 'none') toggleAuthForm();
    const msg = document.getElementById('auth-msg');
    if(msg) msg.textContent = '📸 Faça login pra colocar esse produto no seu Story';
    document.getElementById('auth-logged-out').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const minhaEmpresa = entries.find(e => e.id === empresaId && e.user_id === currentUser.id);
  if(!minhaEmpresa) return; // ainda não carregou a lista de cadastros — tenta de novo na próxima chamada

  // Só apaga o "lembrete" DEPOIS de confirmar que vai conseguir abrir de verdade
  localStorage.removeItem('criarStoryProdutoId');
  localStorage.removeItem('criarStoryEmpresaId');

  const nomeFalado = localStorage.getItem('falarAoAbrirStoryVoz');
  localStorage.removeItem('falarAoAbrirStoryVoz');
  (async () => {
    // Espera a lista de produtos do formulário carregar ANTES de escolher
    // o produto (antes era um tempo fixo, e às vezes ficava "Nenhum")
    await abrirFormStory(minhaEmpresa.id, minhaEmpresa.plano);
    await aplicarProdutoNoStoryIndex(produtoId, nomeFalado);
    // Veio da Vitrine por voz: continua guiando pelo Story
    if(nomeFalado) setTimeout(() => iniciarStoryFormPorVozIndex(nomeFalado), 1500);
  })();
}

let avaliacoesDetalhadas = {};

async function loadAvaliacoes(){
  const { data, error } = await supabaseClient.from('avaliacoes').select('id, profissional_id, nota, comentario, resposta_empresa, created_at').order('created_at', { ascending: false });
  if(error){ console.error(error); return; }

  avaliacoesMap = {};
  avaliacoesDetalhadas = {};
  data.forEach(a => {
    if(!avaliacoesMap[a.profissional_id]) avaliacoesMap[a.profissional_id] = { soma: 0, count: 0 };
    avaliacoesMap[a.profissional_id].soma += a.nota;
    avaliacoesMap[a.profissional_id].count += 1;

    if(!avaliacoesDetalhadas[a.profissional_id]) avaliacoesDetalhadas[a.profissional_id] = [];
    avaliacoesDetalhadas[a.profissional_id].push(a);
  });
}

function mediaDe(id){
  const dados = avaliacoesMap[id];
  if(!dados || dados.count === 0) return { media: 0, count: 0 };
  return { media: dados.soma / dados.count, count: dados.count };
}

function abrirAvaliacao(id){
  const box = document.getElementById('review-box-' + id);
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

let notaSelecionada = {};

function selecionarNota(id, nota){
  notaSelecionada[id] = nota;
  const stars = document.querySelectorAll('#review-stars-' + id + ' span');
  stars.forEach((s, i) => { s.textContent = (i < nota) ? '★' : '☆'; });
}

function jaAvaliou(id){
  return localStorage.getItem('avaliado_' + id) === '1';
}

function toggleVerAvaliacoes(profissionalId){
  const box = document.getElementById('lista-avaliacoes-' + profissionalId);
  if(box.style.display === 'block'){
    box.style.display = 'none';
    return;
  }

  const isOwnerDesse = currentUser && entries.find(e => e.id === profissionalId)?.user_id === currentUser.id;
  const lista = avaliacoesDetalhadas[profissionalId] || [];
  const comComentario = lista.filter(a => a.comentario && a.comentario.trim().length > 0);

  box.innerHTML = (comComentario.length >= 3 ? `<div class="avaliacao-item" id="resumo-ia-avaliacoes-${profissionalId}" style="background:#eef2ff; color:#3730a3;">🤖 Resumindo as avaliações...</div>` : '') + lista.map(a => `
    <div class="avaliacao-item">
      <div class="avaliacao-estrelas">${starString(a.nota)}</div>
      ${a.comentario ? `<div class="avaliacao-comentario">${escapeHtml(a.comentario)}</div>` : ''}
      <div class="avaliacao-data">${new Date(a.created_at).toLocaleDateString('pt-BR')}</div>
      ${a.resposta_empresa
        ? `<div class="resposta-empresa"><b>Resposta da empresa:</b> ${escapeHtml(a.resposta_empresa)}</div>`
        : isOwnerDesse
          ? `<button type="button" class="link-avaliar" onclick="abrirResponderAvaliacao('${a.id}')">Responder</button>
             <div class="responder-box" id="responder-box-${a.id}" style="display:none;">
               <textarea id="responder-texto-${a.id}" class="review-input" rows="2" placeholder="Escreva sua resposta pública"></textarea>
               <div class="review-actions">
                 <button type="button" class="btn-auth" onclick="responderAvaliacao('${a.id}', '${profissionalId}')">Enviar resposta</button>
                 <span class="review-msg" id="responder-msg-${a.id}"></span>
               </div>
             </div>`
          : ''}
    </div>
  `).join('') || '<div class="avaliacao-item">Nenhuma avaliação com detalhes ainda.</div>';

  box.style.display = 'block';

  if(comComentario.length >= 3){
    fetch('/.netlify/functions/resumir-avaliacoes-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profissionalId })
    })
      .then(r => r.json())
      .then(resultado => {
        const el = document.getElementById('resumo-ia-avaliacoes-' + profissionalId);
        if(!el) return;
        if(resultado.resumo){
          el.innerHTML = '🤖 <b>Resumo das avaliações:</b> ' + escapeHtml(resultado.resumo);
        } else {
          el.style.display = 'none';
        }
      })
      .catch(() => {
        const el = document.getElementById('resumo-ia-avaliacoes-' + profissionalId);
        if(el) el.style.display = 'none';
      });
  }
}

function abrirResponderAvaliacao(avaliacaoId){
  const box = document.getElementById('responder-box-' + avaliacaoId);
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

async function responderAvaliacao(avaliacaoId, profissionalId){
  const texto = document.getElementById('responder-texto-' + avaliacaoId).value.trim();
  const msg = document.getElementById('responder-msg-' + avaliacaoId);

  if(!texto){ msg.textContent = 'Escreva uma resposta.'; return; }

  msg.textContent = 'enviando...';
  const { error } = await supabaseClient.from('avaliacoes').update({ resposta_empresa: texto }).eq('id', avaliacaoId);
  if(error){ console.error(error); msg.textContent = 'erro ao responder'; return; }

  msg.textContent = 'resposta publicada!';
  await loadAvaliacoes();
  toggleVerAvaliacoes(profissionalId);
  toggleVerAvaliacoes(profissionalId);
}

async function enviarAvaliacao(id){
  const comentarioInput = document.getElementById('review-comentario-' + id);
  const msg = document.getElementById('review-msg-' + id);

  if(jaAvaliou(id)){ msg.textContent = 'Você já avaliou este cadastro neste dispositivo.'; return; }

  const nota = notaSelecionada[id];
  const comentario = comentarioInput.value.trim();

  if(!nota){ msg.textContent = 'Escolha uma nota.'; return; }

  msg.textContent = 'enviando...';
  const { error } = await supabaseClient.from('avaliacoes').insert({
    profissional_id: id, nota, comentario: comentario || null
  });
  if(error){ console.error(error); msg.textContent = 'erro ao enviar avaliação'; return; }

  localStorage.setItem('avaliado_' + id, '1');
  comentarioInput.value = '';
  delete notaSelecionada[id];
  msg.textContent = 'avaliação enviada, obrigado!';
  await loadAvaliacoes();
  render();
}

const UFS = [
  {sigla:'AC',nome:'Acre'},{sigla:'AL',nome:'Alagoas'},{sigla:'AP',nome:'Amapá'},{sigla:'AM',nome:'Amazonas'},
  {sigla:'BA',nome:'Bahia'},{sigla:'CE',nome:'Ceará'},{sigla:'DF',nome:'Distrito Federal'},{sigla:'ES',nome:'Espírito Santo'},
  {sigla:'GO',nome:'Goiás'},{sigla:'MA',nome:'Maranhão'},{sigla:'MT',nome:'Mato Grosso'},{sigla:'MS',nome:'Mato Grosso do Sul'},
  {sigla:'MG',nome:'Minas Gerais'},{sigla:'PA',nome:'Pará'},{sigla:'PB',nome:'Paraíba'},{sigla:'PR',nome:'Paraná'},
  {sigla:'PE',nome:'Pernambuco'},{sigla:'PI',nome:'Piauí'},{sigla:'RJ',nome:'Rio de Janeiro'},{sigla:'RN',nome:'Rio Grande do Norte'},
  {sigla:'RS',nome:'Rio Grande do Sul'},{sigla:'RO',nome:'Rondônia'},{sigla:'RR',nome:'Roraima'},{sigla:'SC',nome:'Santa Catarina'},
  {sigla:'SP',nome:'São Paulo'},{sigla:'SE',nome:'Sergipe'},{sigla:'TO',nome:'Tocantins'}
];

function preencherSelectUF(selectEl){
  selectEl.innerHTML = '<option value="">Selecione</option>' +
    UFS.map(u => `<option value="${u.sigla}">${u.sigla} - ${u.nome}</option>`).join('');
}

async function buscarCidadesIBGE(uf, datalistEl){
  datalistEl.innerHTML = '';
  if(!uf) return;
  try{
    const resp = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`);
    const cidades = await resp.json();
    datalistEl.innerHTML = cidades.map(c => `<option value="${escapeHtml(c.nome)}">${escapeHtml(c.nome)}</option>`).join('');
  } catch(e){
    console.error('erro ao buscar cidades do IBGE', e);
  }
}

function onEstadoCadastroChange(){
  const uf = document.getElementById('f-estado').value;
  buscarCidadesIBGE(uf, document.getElementById('cidades-cadastro-list'));
}

async function popularSelectCidadesFiltro(uf){
  const sel = document.getElementById('gz-localidade-busca');
  sel.innerHTML = '<option value="">Cidade</option>';
  if(!uf) return;
  try{
    const resp = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`);
    const cidades = await resp.json();
    sel.innerHTML += cidades.map(c => `<option value="${escapeHtml(c.nome)}">${escapeHtml(c.nome)}</option>`).join('');
  } catch(e){
    console.error('erro ao buscar cidades do IBGE', e);
  }
}

async function buscarCepFiltro(){
  const cepInput = document.getElementById('filter-cep');
  const msg = document.getElementById('filter-cep-msg');
  const cep = cepInput.value.replace(/\D/g,'');
  if(cep.length !== 8){ msg.textContent = cep.length > 0 ? 'CEP deve ter 8 números' : ''; return; }

  msg.textContent = 'buscando...';
  try{
    const resp = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    const data = await resp.json();
    if(data.erro){ msg.textContent = 'CEP não encontrado'; return; }

    document.getElementById('filter-estado').value = data.uf || '';
    await popularSelectCidadesFiltro(data.uf);
    document.getElementById('gz-localidade-busca').value = data.localidade || '';
    populateBairrosFiltro();
    document.getElementById('filter-bairro').value = data.bairro || '';
    msg.textContent = 'filtro aplicado';
    render();
    atualizarBotoesLimpar();
  } catch(e){
    msg.textContent = 'erro ao buscar CEP';
  }
}

function onEstadoFiltroChange(){
  const uf = document.getElementById('filter-estado').value;
  popularSelectCidadesFiltro(uf);
  onCidadeFiltroChange();
}

function onCidadeFiltroChange(){
  populateBairrosFiltro();
  render();
}

function populateBairrosFiltro(){
  const estado = document.getElementById('filter-estado').value;
  const cidade = document.getElementById('gz-localidade-busca').value;
  const bairroSel = document.getElementById('filter-bairro');
  const cidadeNorm = normalizarTexto(cidade);
  const bairros = [...new Set(entries.filter(e => (!estado || e.estado === estado) && (!cidadeNorm || normalizarTexto(e.cidade).includes(cidadeNorm))).map(e => e.bairro))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  bairroSel.innerHTML = '<option value="">Bairro</option>' + bairros.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
}

function populateEstados(){
  preencherSelectUF(document.getElementById('filter-estado'));
  preencherSelectUF(document.getElementById('f-estado'));
  populateBairrosFiltro();
}

const LINK_ASSINATURA_BASICO = "https://mpago.la/1Ddksty"; // hoje sem uso: Pacote 1 é grátis e ativa sozinho
const LINK_ASSINATURA_COMPLETO = "https://mpago.la/1Ddksty"; // mesmo plano do Mercado Pago, editado para cobrar R$10 (Pacote Completo)
const LINK_ASSINATURA_PREMIUM = "https://mpago.la/2JLXkQM"; // Plano Premium (R$25/mês) criado no Mercado Pago
const LINK_ASSINATURA_VENDAS = "https://mpago.la/1HiQNoL"; // Plano Vendas (R$40/mês, 30 dias de teste grátis) criado no Mercado Pago
const LINK_ASSINATURA_ENTREGADOR = "https://mpago.la/2wYvctj"; // Pacote Entregador (R$10/mês) criado no Mercado Pago

// O Pacote Vendas inclui tudo do Premium — então em qualquer lugar que
// diferencia "tem Premium", o Vendas também deve contar.
function ehPremiumOuVendas(plano){
  return plano === 'premium' || plano === 'vendas';
}
const LINK_SELO_VERIFICADO = "https://mpago.la/13aLx8F"; // Selo Verificado (R$15, pagamento único) criado no Mercado Pago
const LINK_IMPULSIONAR = "https://mpago.la/2rGLFyJ"; // Impulsionamento avulso (R$5, pagamento único) criado no Mercado Pago
const WHATSAPP_ADMIN_GUIAZAP = "5546999209402"; // número do WhatsApp do GuiaZap que recebe a confirmação
const LINK_ASSINATURA = LINK_ASSINATURA_COMPLETO; // mantém compatibilidade com o código já existente

let planoEscolhido = localStorage.getItem('planoEscolhido') || 'basico';

function linkDoPlano(plano){
  if(plano === 'entregador') return LINK_ASSINATURA_ENTREGADOR;
  if(plano === 'vendas') return LINK_ASSINATURA_VENDAS;
  if(plano === 'premium') return LINK_ASSINATURA_PREMIUM;
  return plano === 'completo' ? LINK_ASSINATURA_COMPLETO : LINK_ASSINATURA_BASICO;
}

function atualizarCamposVeiculoEntregador(){
  const temMoto = document.getElementById('f-veiculo-tipo-moto').checked;
  const temCarro = document.getElementById('f-veiculo-tipo-carro').checked;
  document.getElementById('campo-veiculo-moto-separado').style.display = temMoto ? 'block' : 'none';
  document.getElementById('campo-veiculo-carro-separado').style.display = temCarro ? 'block' : 'none';
}

async function openForm(entry){
  if(!currentUser) return;
  const form = document.getElementById('cadastro-form');
  form.classList.add('open');
  // O formulário fica lá em cima da página, longe de onde o card fica
  // depois de rolar/buscar — sem isso, clicar em "Editar" (✎) abre o
  // formulário fora da tela e parece que o botão não fez nada.
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.getElementById('form-msg').textContent = '';
  // Modo voz já ligado e a pessoa abriu um cadastro NOVO pelo toque: o
  // modo voz passa a perguntar os dados (nome, CPF/CNPJ, categoria...)
  if(!entry && typeof _vozIndexAtiva !== 'undefined' && _vozIndexAtiva && !_aguardandoAtivacaoIndex && !_estadoCadastroVoz){
    setTimeout(() => { if(_cadastroNovoAbertoSemVozIndex()) _comecarCadastroVozNoFormularioAbertoIndex(); }, 300);
  }
  document.getElementById('edit-id').value = entry ? entry.id : '';
  document.getElementById('f-name').value = entry ? entry.name : '';
  document.getElementById('f-documento').value = '';
  document.getElementById('f-latitude-manual').value = (entry && entry.localizacao_confirmada_manualmente) ? entry.latitude : '';
  document.getElementById('f-longitude-manual').value = (entry && entry.localizacao_confirmada_manualmente) ? entry.longitude : '';
  document.getElementById('localizacao-confirmada-msg').textContent = (entry && entry.localizacao_confirmada_manualmente) ? '✓ Localização já marcada anteriormente' : '';
  if(entry){
    // O documento não vem mais junto do cadastro por segurança — busca separado, só o dono consegue
    const { data: doc } = await supabaseClient.rpc('obter_meu_documento', { pid: entry.id });
    document.getElementById('f-documento').value = doc || '';
  }
  document.getElementById('f-cat').value = entry ? entry.cat : '';
  document.getElementById('f-estado').value = entry ? entry.estado : '';
  if(entry && entry.estado) buscarCidadesIBGE(entry.estado, document.getElementById('cidades-cadastro-list'));
  document.getElementById('f-cidade').value = entry ? entry.cidade : '';
  document.getElementById('f-bairro').value = entry ? entry.bairro : '';
  document.getElementById('f-rua').value = entry ? (entry.rua || '') : '';
  document.getElementById('f-numero').value = entry ? (entry.numero || '') : '';
  document.getElementById('f-whatsapp').value = entry ? entry.whatsapp : '';
  const planoDoFormulario = entry ? entry.plano : planoEscolhido;
  document.getElementById('campo-veiculo-entregador').style.display = planoDoFormulario === 'entregador' ? 'block' : 'none';
  document.getElementById('f-veiculo-modelo').value = entry ? (entry.veiculo_modelo || '') : '';
  document.getElementById('f-veiculo-placa').value = entry ? (entry.veiculo_placa || '') : '';
  document.getElementById('f-veiculo-modelo-carro').value = entry ? (entry.veiculo_modelo_carro || '') : '';
  document.getElementById('f-veiculo-placa-carro').value = entry ? (entry.veiculo_placa_carro || '') : '';
  const tiposSalvos = entry && entry.veiculo_tipos ? entry.veiculo_tipos.split(',') : [];
  document.getElementById('f-veiculo-tipo-moto').checked = tiposSalvos.includes('moto');
  document.getElementById('f-veiculo-tipo-carro').checked = tiposSalvos.includes('carro');
  atualizarCamposVeiculoEntregador();
  const equipSalvos = entry && entry.entregador_equipamentos ? entry.entregador_equipamentos.split(',') : [];
  document.getElementById('f-equip-bau').checked = equipSalvos.includes('bau');
  document.getElementById('f-equip-refrigerado').checked = equipSalvos.includes('refrigerado');
  document.getElementById('f-equip-espaco-grande').checked = equipSalvos.includes('espaco_grande');
  document.getElementById('f-equip-fragil').checked = equipSalvos.includes('fragil');
  document.getElementById('f-equip-carroceria-aberta').checked = equipSalvos.includes('carroceria_aberta');
  document.getElementById('f-equip-pesado').checked = equipSalvos.includes('pesado');
  const cargaSalva = entry && entry.entregador_tipos_carga ? entry.entregador_tipos_carga.split(',') : [];
  document.getElementById('f-carga-comida').checked = cargaSalva.includes('comida');
  document.getElementById('f-carga-documentos').checked = cargaSalva.includes('documentos');
  document.getElementById('f-carga-moveis').checked = cargaSalva.includes('moveis');
  document.getElementById('f-carga-construcao').checked = cargaSalva.includes('construcao');
  document.getElementById('f-carga-eletronicos').checked = cargaSalva.includes('eletronicos');
  document.getElementById('f-carga-geral').checked = cargaSalva.includes('geral');
  document.getElementById('f-foto').value = entry ? (entry.foto || '') : '';
  document.getElementById('foto-msg').textContent = '';
  const preview = document.getElementById('foto-preview');
  if(entry && entry.foto){ preview.src = entry.foto; preview.style.display = 'block'; }
  else { preview.style.display = 'none'; }
  carregarContatosExtra(entry ? (entry.contatos_extra || '') : '');
  carregarCategoriasExtra(entry ? (entry.categorias_extra || '') : '');

  const diasSalvos = entry && entry.horario_dias ? entry.horario_dias.split(',') : [];
  document.querySelectorAll('.f-horario-dia').forEach(el => { el.checked = diasSalvos.includes(el.value); });
  document.getElementById('f-horario-abre').value = entry ? (entry.horario_abre || '') : '';
  document.getElementById('f-horario-fecha').value = entry ? (entry.horario_fecha || '') : '';

  document.getElementById('add-btn').style.display = 'none';
}

function adicionarLinhaCategoria(nome){
  const container = document.getElementById('categorias-extra-list');
  const linha = document.createElement('div');
  linha.className = 'contato-extra-linha';
  linha.innerHTML = `
    <input type="text" class="cat-extra-nome" placeholder="Ex: Manicure" value="${nome ? escapeHtml(nome) : ''}">
    <button type="button" class="ce-remover" onclick="this.parentElement.remove()">✕</button>
  `;
  container.appendChild(linha);
}

function carregarCategoriasExtra(texto){
  document.getElementById('categorias-extra-list').innerHTML = '';
  if(!texto) return;
  texto.split('\n').map(l => l.trim()).filter(Boolean).forEach(nome => adicionarLinhaCategoria(nome));
}

function coletarCategoriasExtra(){
  const linhas = document.querySelectorAll('#categorias-extra-list .contato-extra-linha');
  const partes = [];
  linhas.forEach(linha => {
    const nome = linha.querySelector('.cat-extra-nome').value.trim();
    if(nome) partes.push(nome);
  });
  return partes.join('\n');
}

function adicionarLinhaContato(rotulo, numero){
  const container = document.getElementById('contatos-extra-list');
  const linha = document.createElement('div');
  linha.className = 'contato-extra-linha';
  linha.innerHTML = `
    <input type="text" class="ce-rotulo" placeholder="Ex: Vendas" value="${rotulo ? escapeHtml(rotulo) : ''}">
    <input type="text" class="ce-numero" placeholder="Ex: 11912345678" value="${numero ? escapeHtml(numero) : ''}">
    <button type="button" class="ce-remover" onclick="this.parentElement.remove()">✕</button>
  `;
  container.appendChild(linha);
}

function limparLinhasContato(){
  document.getElementById('contatos-extra-list').innerHTML = '';
}

function carregarContatosExtra(texto){
  limparLinhasContato();
  if(!texto) return;
  texto.split('\n').map(l => l.trim()).filter(Boolean).forEach(linha => {
    const [rotulo, numero] = linha.split(':');
    if(rotulo && numero) adicionarLinhaContato(rotulo.trim(), numero.trim());
  });
}

function coletarContatosExtra(){
  const linhas = document.querySelectorAll('#contatos-extra-list .contato-extra-linha');
  const partes = [];
  linhas.forEach(linha => {
    const rotulo = linha.querySelector('.ce-rotulo').value.trim();
    const numero = linha.querySelector('.ce-numero').value.replace(/\D/g,'');
    if(rotulo && numero) partes.push(`${rotulo}: ${numero}`);
  });
  return partes.join('\n');
}

async function enviarFoto(event){
  const file = event.target.files[0];
  const msg = document.getElementById('foto-msg');
  if(!file) return;

  msg.textContent = 'enviando foto...';
  const nomeArquivo = `${currentUser.id}/${Date.now()}.jpg`;

  const { error } = await supabaseClient.storage.from('fotos').upload(nomeArquivo, file);
  if(error){
    console.error(error);
    msg.textContent = 'erro ao enviar foto: ' + error.message;
    return;
  }

  const { data } = supabaseClient.storage.from('fotos').getPublicUrl(nomeArquivo);
  document.getElementById('f-foto').value = data.publicUrl;

  const preview = document.getElementById('foto-preview');
  preview.src = data.publicUrl;
  preview.style.display = 'block';
  msg.textContent = 'foto enviada!';
}

function onFotoLinkChange(){
  const url = document.getElementById('f-foto').value.trim();
  const preview = document.getElementById('foto-preview');
  if(url && !/^https?:\/\//i.test(url)){
    preview.style.display = 'none';
    return;
  }
  if(url){ preview.src = url; preview.style.display = 'block'; }
  else { preview.style.display = 'none'; }
}

async function buscarCep(){
  const cepInput = document.getElementById('f-cep');
  const msg = document.getElementById('cep-msg');
  const cep = cepInput.value.replace(/\D/g,'');

  if(cep.length !== 8){
    msg.textContent = cep.length > 0 ? 'CEP deve ter 8 números' : '';
    return;
  }

  msg.textContent = 'buscando...';
  try{
    const resp = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    const data = await resp.json();
    if(data.erro){
      msg.textContent = 'CEP não encontrado';
      return;
    }
    document.getElementById('f-estado').value = data.uf || '';
    document.getElementById('f-cidade').value = data.localidade || '';
    document.getElementById('f-bairro').value = data.bairro || '';
    document.getElementById('f-rua').value = data.logradouro || '';
    msg.textContent = 'endereço preenchido';
  } catch(e){
    msg.textContent = 'erro ao buscar CEP, preencha manualmente';
  }
}

function closeForm(){
  document.getElementById('cadastro-form').classList.remove('open');
  if(currentUser) document.getElementById('add-btn').style.display = 'block';
}

async function geocodificarCadastro(profissionalId, cidade, bairro, estado, rua, numero){
  try{
    const resp = await fetch(`/.netlify/functions/geocodificar-endereco?cidade=${encodeURIComponent(cidade)}&bairro=${encodeURIComponent(bairro)}&estado=${encodeURIComponent(estado)}&rua=${encodeURIComponent(rua || '')}&numero=${encodeURIComponent(numero || '')}`);
    const data = await resp.json();
    if(!data.encontrado) return;

    await supabaseClient.from('profissionais').update({ latitude: data.latitude, longitude: data.longitude }).eq('id', profissionalId);

    const cadastro = entries.find(e => e.id === profissionalId);
    if(cadastro){ cadastro.latitude = data.latitude; cadastro.longitude = data.longitude; }
  } catch(e){
    console.error('erro ao estimar localização', e);
  }
}

// ---------- MAPA DE LOCALIZAÇÃO EXATA (cadastro de empresa) ----------

let _mapaLocalizacaoCadastro = null;
let _marcadorLocalizacaoCadastro = null;

function abrirMapaLocalizacao(){
  document.getElementById('overlay-mapa-localizacao').style.display = 'flex';

  // Ponto de partida: usa a lat/lng já marcada antes (se estiver editando),
  // senão tenta pela cidade digitada, senão cai num centro genérico do Brasil
  // (ou a localização ESTIMADA pelo endereço, quando veio do aviso
  // "marcar a localização certa" — já abre perto, em vez do Brasil inteiro)
  const estimada = window._pontoInicialMapaEmpresa || null;
  const latAtual = parseFloat(document.getElementById('f-latitude-manual').value) || (estimada && estimada.lat) || -14.235;
  const lngAtual = parseFloat(document.getElementById('f-longitude-manual').value) || (estimada && estimada.lng) || -51.9253;
  const zoomInicial = document.getElementById('f-latitude-manual').value ? 17 : (estimada ? 15 : 4);

  setTimeout(() => {
    if(!_mapaLocalizacaoCadastro){
      _mapaLocalizacaoCadastro = L.map('mapa-localizacao-area').setView([latAtual, lngAtual], zoomInicial);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(_mapaLocalizacaoCadastro);

      _marcadorLocalizacaoCadastro = L.marker([latAtual, lngAtual], { draggable: true }).addTo(_mapaLocalizacaoCadastro);

      _mapaLocalizacaoCadastro.on('click', (e) => {
        _marcadorLocalizacaoCadastro.setLatLng(e.latlng);
      });
    } else {
      _mapaLocalizacaoCadastro.invalidateSize();
      _mapaLocalizacaoCadastro.setView([latAtual, lngAtual], zoomInicial);
      _marcadorLocalizacaoCadastro.setLatLng([latAtual, lngAtual]);
    }
  }, 100);
}

function fecharMapaLocalizacao(){
  document.getElementById('overlay-mapa-localizacao').style.display = 'none';
}

function usarMinhaLocalizacaoAtual(){
  if(!navigator.geolocation){ alert('Seu navegador não suporta GPS.'); return; }
  navigator.geolocation.getCurrentPosition((pos) => {
    const latlng = [pos.coords.latitude, pos.coords.longitude];
    _mapaLocalizacaoCadastro.setView(latlng, 18);
    _marcadorLocalizacaoCadastro.setLatLng(latlng);
  }, () => {
    alert('Não consegui pegar sua localização. Permite o acesso ao GPS, ou marca manualmente no mapa.');
  });
}

function normalizarEnderecoChaveApp(rua, numero, cidade, estado){
  const partes = [rua, numero, cidade, estado].map(p => (p || '').toString().trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' '));
  return partes.filter(Boolean).join('|');
}

async function salvarEnderecoNaRedeConfirmadosApp(rua, numero, cidade, estado, latitude, longitude){
  try{
    const chave = normalizarEnderecoChaveApp(rua, numero, cidade, estado);
    if(!chave) return;

    const enderecoOriginal = [rua, numero, cidade, estado].filter(Boolean).join(', ');

    await supabaseClient.from('enderecos_confirmados_mapa').upsert({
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

function confirmarLocalizacaoMapa(){
  const pos = _marcadorLocalizacaoCadastro.getLatLng();
  document.getElementById('f-latitude-manual').value = pos.lat;
  document.getElementById('f-longitude-manual').value = pos.lng;
  document.getElementById('localizacao-confirmada-msg').textContent = `✓ Localização marcada (${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)})`;

  // Guarda esse endereço na rede compartilhada de localizações confirmadas
  const rua = document.getElementById('f-rua').value.trim();
  const numero = document.getElementById('f-numero').value.trim();
  const cidade = document.getElementById('f-cidade').value.trim();
  const estado = document.getElementById('f-estado').value.trim();
  salvarEnderecoNaRedeConfirmadosApp(rua, numero, cidade, estado, pos.lat, pos.lng);

  fecharMapaLocalizacao();
}

async function saveEntry(e){
  e.preventDefault();
  if(!currentUser){ alert('Você precisa entrar na sua conta para cadastrar.'); return false; }

  const documentoDigitos = document.getElementById('f-documento').value.replace(/\D/g, '');
  const msgDocumento = document.getElementById('f-documento-msg');

  if(documentoDigitos.length === 11 && !validarCPF(documentoDigitos)){
    if(msgDocumento){ msgDocumento.textContent = '⚠️ Esse CPF não é válido — corrija antes de salvar'; msgDocumento.style.color = '#a4402f'; }
    document.getElementById('f-documento').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  }

  if(documentoDigitos.length === 14 && !validarCNPJ(documentoDigitos)){
    if(msgDocumento){ msgDocumento.textContent = '⚠️ Esse CNPJ não é válido — corrija antes de salvar'; msgDocumento.style.color = '#a4402f'; }
    document.getElementById('f-documento').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  }

  if(documentoDigitos.length !== 11 && documentoDigitos.length !== 14){
    if(msgDocumento){ msgDocumento.textContent = '⚠️ Digite um CPF (11 números) ou CNPJ (14 números) válido'; msgDocumento.style.color = '#a4402f'; }
    document.getElementById('f-documento').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  }

  const id = document.getElementById('edit-id').value;
  const cadastroExistente = id ? entries.find(e => e.id === id) : null;
  const planoAtualDoCadastro = cadastroExistente ? cadastroExistente.plano : planoEscolhido;

  const payload = {
    name: document.getElementById('f-name').value.trim(),
    documento: document.getElementById('f-documento').value.replace(/\D/g,''),
    cat: document.getElementById('f-cat').value.trim(),
    estado: document.getElementById('f-estado').value.trim().toUpperCase(),
    cidade: document.getElementById('f-cidade').value.trim(),
    bairro: document.getElementById('f-bairro').value.trim(),
    rua: document.getElementById('f-rua').value.trim(),
    numero: document.getElementById('f-numero').value.trim(),
    whatsapp: document.getElementById('f-whatsapp').value.replace(/\D/g,''),
    foto: document.getElementById('f-foto').value.trim(),
    contatos_extra: coletarContatosExtra(),
    categorias_extra: coletarCategoriasExtra(),
    horario_dias: Array.from(document.querySelectorAll('.f-horario-dia:checked')).map(el => el.value).join(',') || null,
    horario_abre: document.getElementById('f-horario-abre').value || null,
    horario_fecha: document.getElementById('f-horario-fecha').value || null,
    veiculo_modelo: (planoAtualDoCadastro === 'entregador' && document.getElementById('f-veiculo-tipo-moto').checked) ? document.getElementById('f-veiculo-modelo').value.trim() : null,
    veiculo_placa: (planoAtualDoCadastro === 'entregador' && document.getElementById('f-veiculo-tipo-moto').checked) ? document.getElementById('f-veiculo-placa').value.trim().toUpperCase() : null,
    veiculo_modelo_carro: (planoAtualDoCadastro === 'entregador' && document.getElementById('f-veiculo-tipo-carro').checked) ? document.getElementById('f-veiculo-modelo-carro').value.trim() : null,
    veiculo_placa_carro: (planoAtualDoCadastro === 'entregador' && document.getElementById('f-veiculo-tipo-carro').checked) ? document.getElementById('f-veiculo-placa-carro').value.trim().toUpperCase() : null,
    veiculo_tipos: planoAtualDoCadastro === 'entregador' ? [
      document.getElementById('f-veiculo-tipo-moto').checked ? 'moto' : null,
      document.getElementById('f-veiculo-tipo-carro').checked ? 'carro' : null
    ].filter(Boolean).join(',') : null,
    entregador_equipamentos: planoAtualDoCadastro === 'entregador' ? [
      document.getElementById('f-equip-bau').checked ? 'bau' : null,
      document.getElementById('f-equip-refrigerado').checked ? 'refrigerado' : null,
      document.getElementById('f-equip-espaco-grande').checked ? 'espaco_grande' : null,
      document.getElementById('f-equip-fragil').checked ? 'fragil' : null,
      document.getElementById('f-equip-carroceria-aberta').checked ? 'carroceria_aberta' : null,
      document.getElementById('f-equip-pesado').checked ? 'pesado' : null
    ].filter(Boolean).join(',') : null,
    entregador_tipos_carga: planoAtualDoCadastro === 'entregador' ? [
      document.getElementById('f-carga-comida').checked ? 'comida' : null,
      document.getElementById('f-carga-documentos').checked ? 'documentos' : null,
      document.getElementById('f-carga-moveis').checked ? 'moveis' : null,
      document.getElementById('f-carga-construcao').checked ? 'construcao' : null,
      document.getElementById('f-carga-eletronicos').checked ? 'eletronicos' : null,
      document.getElementById('f-carga-geral').checked ? 'geral' : null
    ].filter(Boolean).join(',') : null
  };
  // Se a empresa marcou a localização exata no mapa, usa esses valores em
  // vez de deixar a geocodificação automática (por cidade/bairro) sobrescrever
  const latManual = document.getElementById('f-latitude-manual').value;
  const lngManual = document.getElementById('f-longitude-manual').value;
  if(latManual && lngManual){
    payload.latitude = parseFloat(latManual);
    payload.longitude = parseFloat(lngManual);
    payload.localizacao_confirmada_manualmente = true;
  }
  if(!payload.name || !payload.documento || !payload.cat || !payload.estado || !payload.cidade || !payload.bairro){ document.getElementById("form-msg").textContent = "Preencha nome, CPF/CNPJ, categoria, estado, cidade e bairro."; return false; }
  if(planoAtualDoCadastro === 'entregador'){
    const temMoto = document.getElementById('f-veiculo-tipo-moto').checked;
    const temCarro = document.getElementById('f-veiculo-tipo-carro').checked;
    if(!temMoto && !temCarro){
      document.getElementById('form-msg').textContent = 'Marca se você tem moto, carro, ou os dois.';
      return false;
    }
    if(temMoto && (!payload.veiculo_modelo || !payload.veiculo_placa)){
      document.getElementById('form-msg').textContent = 'Preencha o modelo e a placa da moto — obrigatório pro Pacote Corridas e Fretes (segurança pra quem vai te contratar).';
      return false;
    }
    if(temCarro && (!payload.veiculo_modelo_carro || !payload.veiculo_placa_carro)){
      document.getElementById('form-msg').textContent = 'Preencha o modelo e a placa do carro — obrigatório pro Pacote Corridas e Fretes (segurança pra quem vai te contratar).';
      return false;
    }
  }
  if(payload.foto && !/^https?:\/\//i.test(payload.foto)){
    document.getElementById('form-msg').textContent = 'O link da foto precisa começar com http:// ou https://';
    return false;
  }

  const msg = document.getElementById('form-msg');
  msg.textContent = 'salvando...';
  let error;
  let novoCadastroId = null;
  if(id){
    ({ error } = await supabaseClient.from('profissionais').update(payload).eq('id', id));
  } else {

    payload.user_id = currentUser.id;
    payload.user_email = currentUser.email;
    payload.status_pagamento = 'pendente';
    payload.plano = planoEscolhido;

    // Se a pessoa veio de um link de indicação (e não está se auto-indicando), guarda quem indicou
    const indicadoPor = localStorage.getItem('indicado_por');
    if(indicadoPor && indicadoPor !== currentUser.id){
      payload.indicado_por = indicadoPor;
    }

    const { data: inserido, error: errInsert } = await supabaseClient.from('profissionais').insert(payload).select('id').single();
    error = errInsert;
    novoCadastroId = inserido ? inserido.id : null;
  }
  if(error){
    console.error(error);
    // Mensagem que vem do próprio banco (ex: CPF/CNPJ já usado por outra conta)
    const textoErro = String(error.message || '');
    msg.textContent = textoErro.includes('CPF/CNPJ') ? textoErro : 'erro ao salvar';
    return false;
  }
  closeForm();
  await loadEntries();
  populateBairrosFiltro();

  // Estima a localização (latitude/longitude) a partir da cidade/bairro, em segundo
  // plano — não trava a tela esperando isso, já que não é essencial pro cadastro salvar.
  // Pula essa etapa se a empresa já marcou a localização exata no mapa.
  const idParaGeocodificar = id || novoCadastroId;
  if(idParaGeocodificar && !payload.localizacao_confirmada_manualmente){
    geocodificarCadastro(idParaGeocodificar, payload.cidade, payload.bairro, payload.estado, payload.rua, payload.numero);
  }

  if(!id){
    if(planoEscolhido === 'basico'){
      msg.textContent = 'ativando seu cadastro gratuito...';
      try{
        const { data: { session } } = await supabaseClient.auth.getSession();
        const respAtivar = await fetch('/.netlify/functions/ativar-basico', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ profissionalId: novoCadastroId })
        });
        if(respAtivar.ok){
          alert("Cadastro gratuito ativado! Já está visível para todos.");
        } else {
          alert("Cadastro salvo, mas houve um problema na ativação automática. Fale com o suporte.");
        }
      } catch(e){
        alert("Cadastro salvo, mas houve um problema na ativação automática. Fale com o suporte.");
      }
      await loadEntries();
    } else {
      alert("Cadastro salvo! Ele fica visível só para você até o pagamento ser confirmado (ou até você aplicar um cupom, se tiver um). Role para baixo para ver seu cadastro.");
    }
  }
  return false;
}

async function cancelarAssinatura(){
  if(!confirm('Tem certeza que deseja desativar este cadastro? Ele deixará de aparecer na busca pública até ser reativado.')) return;

  const { data: { session } } = await supabaseClient.auth.getSession();
  if(!session){ alert('Sessão expirada, faça login novamente.'); return; }

  try{
    const resp = await fetch('/.netlify/functions/cancelar-assinatura', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` }
    });
    const data = await resp.json();
    if(!resp.ok){
      alert('Erro ao desativar: ' + (data.error || 'tente novamente'));
      return;
    }
    alert('Cadastro desativado. Você pode reativar (grátis ou pago) quando quiser.');
    await loadEntries();
  } catch(e){
    alert('Erro ao desativar cadastro. Tente novamente.');
  }
}

function verTodos(){
  cadastroCompartilhadoId = null;
  window.history.replaceState({}, '', window.location.pathname);
  render();
}

// Função reutilizável — leva pro chat com o conteúdo pronto pra escolher pra
// quem enviar. Funciona em qualquer página que incluir esse arquivo (app.js).
function compartilharNoChat(url, titulo){
  const conteudo = { url, titulo };
  window.location.href = `chat.html?compartilhar=${encodeURIComponent(JSON.stringify(conteudo))}`;
}

function mostrarQrCode(id){
  const box = document.getElementById('qrcode-box-' + id);
  if(!box) return;

  const jaAberto = box.style.display === 'block';
  document.querySelectorAll('.qrcode-box').forEach(b => { b.style.display = 'none'; });
  if(jaAberto) return;

  const link = `${window.location.origin}/index.html?p=${id}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(link)}`;

  box.innerHTML = `
    <img src="${qrUrl}" alt="QR Code do seu perfil" style="width:100%; max-width:220px; display:block; margin:8px auto;">
    <p style="text-align:center; font-size:0.75rem; color:#666;">Imprime e cola na sua loja — quem escanear vai direto pro seu perfil no GuiaZap</p>
    <a href="${qrUrl}" download="qrcode-guiazap.png" class="link-compartilhar" style="display:block; text-align:center; text-decoration:none;">⬇ Baixar imagem</a>
  `;
  box.style.display = 'block';
}

function fecharTodosMenusFlutuantes(){
  document.querySelectorAll('.card-acoes-extra, .menu-compartilhar, .orcamento-opcoes').forEach(el => { el.style.display = 'none'; });
  const painelFiltros = document.getElementById('filtros-avancados');
  if(painelFiltros) painelFiltros.style.display = 'none';
  const btnFiltros = document.getElementById('btn-abrir-filtros');
  if(btnFiltros) btnFiltros.classList.remove('aberto');
}

function toggleOrcamentoOpcoes(id){
  const box = document.getElementById('orcamento-opcoes-' + id);
  if(!box) return;
  const jaAberto = box.style.display === 'flex';
  fecharTodosMenusFlutuantes();
  box.style.display = jaAberto ? 'none' : 'flex';
}

function toggleFiltrosAvancados(){
  const painel = document.getElementById('filtros-avancados');
  const btn = document.getElementById('btn-abrir-filtros');
  if(!painel) return;
  const abrindo = painel.style.display === 'none';
  fecharTodosMenusFlutuantes();
  painel.style.display = abrindo ? 'block' : 'none';
  if(btn) btn.classList.toggle('aberto', abrindo);
}

function atualizarBadgeFiltrosAtivos(){
  const badge = document.getElementById('badge-filtros-ativos');
  if(!badge) return;

  let contador = 0;
  if(document.getElementById('filter-cep')?.value) contador++;
  if(document.getElementById('filter-estado')?.value) contador++;
  if(document.getElementById('gz-localidade-busca')?.value) contador++;
  if(document.getElementById('filter-bairro')?.value) contador++;
  if(mostrandoSoFavoritos) contador++;
  if(mostrandoSoSeguindo) contador++;
  if(filtroMaisProximosAtivo) contador++;
  if(filtroMelhorAvaliadosAtivo) contador++;
  if(filtroPremiumRapidoAtivo) contador++;
  if(filtroAbertoAgoraAtivo) contador++;

  if(contador > 0){
    badge.textContent = contador;
    badge.style.display = 'inline-flex';
  } else {
    badge.style.display = 'none';
  }
}

function toggleOpcoesExtra(id){
  const box = document.getElementById('opcoes-extra-' + id);
  if(!box) return;
  const jaAberto = box.style.display === 'flex';
  fecharTodosMenusFlutuantes();
  box.style.display = jaAberto ? 'none' : 'flex';
}

function toggleMenuCompartilharCadastro(id, nome){
  const menu = document.getElementById('menu-compartilhar-cad-' + id);
  const jaAberto = menu.style.display === 'block';
  fecharTodosMenusFlutuantes();
  if(jaAberto) return;

  const link = `${window.location.origin}/index.html?p=${id}`;
  const texto = `Confira ${nome} no GuiaZap!`;
  const linkCodificado = encodeURIComponent(link);
  const textoCodificado = encodeURIComponent(texto);

  menu.innerHTML = `
    <a href="https://wa.me/?text=${textoCodificado}%20${linkCodificado}" target="_blank" class="opcao-rede whatsapp">WhatsApp</a>
    <a href="https://www.facebook.com/sharer/sharer.php?u=${linkCodificado}" target="_blank" class="opcao-rede facebook">Facebook</a>
    <a href="https://twitter.com/intent/tweet?text=${textoCodificado}&url=${linkCodificado}" target="_blank" class="opcao-rede twitter">X (Twitter)</a>
    <a href="https://t.me/share/url?url=${linkCodificado}&text=${textoCodificado}" target="_blank" class="opcao-rede telegram">Telegram</a>
    <button type="button" class="opcao-rede copiar" onclick="copiarLinkCadastro('${id}', event)">Copiar link</button>
  `;
  menu.style.display = 'block';
}

async function copiarLinkCadastro(id, event){
  event.preventDefault();
  const link = `${window.location.origin}/index.html?p=${id}`;
  try{
    await navigator.clipboard.writeText(link);
    alert('Link copiado!');
  } catch(e){
    prompt('Copie o link abaixo:', link);
  }
  document.getElementById('menu-compartilhar-cad-' + id).style.display = 'none';
}

let cadastroCompartilhadoId = null;

// ---------- FAVORITOS (salvos no navegador, sem precisar de login) ----------

let favoritosEmpresas = new Set(JSON.parse(localStorage.getItem('favoritos_empresas') || '[]'));

let seguindoEmpresas = new Set();

async function loadSeguindo(){
  if(!currentUser){ seguindoEmpresas = new Set(); return; }
  const { data, error } = await supabaseClient.from('seguidores').select('profissional_id').eq('user_id', currentUser.id);
  if(error){ console.error(error); return; }
  seguindoEmpresas = new Set((data || []).map(s => s.profissional_id));
}

let contagemSeguidoresPorEmpresa = {};
let listaSeguidoresPorEmpresa = {};

async function loadContagemSeguidores(){
  contagemSeguidoresPorEmpresa = {};
  listaSeguidoresPorEmpresa = {};
  if(!currentUser) return;

  const minhasEmpresasPremium = entries.filter(e => e.user_id === currentUser.id && ehPremiumOuVendas(e.plano));
  if(minhasEmpresasPremium.length === 0) return;

  for(const empresa of minhasEmpresasPremium){
    const { data, error } = await supabaseClient
      .from('seguidores')
      .select('user_email, user_nome, created_at')
      .eq('profissional_id', empresa.id)
      .order('created_at', { ascending: false });
    if(!error){
      listaSeguidoresPorEmpresa[empresa.id] = data || [];
      contagemSeguidoresPorEmpresa[empresa.id] = (data || []).length;
    }
  }
}

async function carregarAgendaContatos(){
  contatosSalvosUserIds = new Set();
  contatosSalvosProfissionalIds = new Set();
  if(!currentUser) return;

  const { data, error } = await supabaseClient.from('agenda_contatos').select('contato_user_id, profissional_id').eq('dono_user_id', currentUser.id);
  if(error){ console.error(error); return; }

  (data || []).forEach(c => {
    if(c.contato_user_id) contatosSalvosUserIds.add(c.contato_user_id);
    if(c.profissional_id) contatosSalvosProfissionalIds.add(c.profissional_id);
  });
}

function toggleListaSeguidores(profissionalId){
  const box = document.getElementById('lista-seguidores-' + profissionalId);
  if(!box) return;
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

async function toggleSeguir(profissionalId, event){
  event.stopPropagation();

  if(!currentUser){
    const authBox = document.getElementById('auth-form-fields');
    if(authBox.style.display === 'none') toggleAuthForm();
    const msg = document.getElementById('auth-msg');
    if(msg) msg.textContent = '👥 Faça login (ou crie uma conta) pra seguir empresas';
    document.getElementById('auth-logged-out').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  if(seguindoEmpresas.has(profissionalId)){
    const { error } = await supabaseClient.from('seguidores').delete().eq('user_id', currentUser.id).eq('profissional_id', profissionalId);
    if(!error) seguindoEmpresas.delete(profissionalId);
  } else {
    const { error } = await supabaseClient.from('seguidores').insert({ user_id: currentUser.id, profissional_id: profissionalId, user_email: currentUser.email, user_nome: currentUser.user_metadata?.nome || null });
    if(!error) seguindoEmpresas.add(profissionalId);
  }
  render();
}
let mostrandoSoFavoritos = false;

function toggleFavorito(id, event){
  if(event) event.stopPropagation();
  if(favoritosEmpresas.has(id)) favoritosEmpresas.delete(id);
  else favoritosEmpresas.add(id);
  localStorage.setItem('favoritos_empresas', JSON.stringify([...favoritosEmpresas]));
  render();
}

const CAMPOS_COM_LIMPAR = ['search', 'filter-cep', 'filter-estado', 'gz-localidade-busca', 'filter-bairro'];

function atualizarBotoesLimpar(){
  CAMPOS_COM_LIMPAR.forEach(id => {
    const campo = document.getElementById(id);
    const botao = document.getElementById('limpar-' + id);
    if(!campo || !botao) return;
    botao.style.display = campo.value ? 'block' : 'none';
  });
}

function limparCampoFiltro(id){
  const campo = document.getElementById(id);
  if(!campo) return;
  campo.value = '';

  if(id === 'filter-estado'){ onEstadoFiltroChange(); }
  else if(id === 'gz-localidade-busca'){ onCidadeFiltroChange(); }
  else { render(); }

  atualizarBotoesLimpar();
}

function toggleFiltroFavoritos(){
  mostrandoSoFavoritos = !mostrandoSoFavoritos;
  const btn = document.getElementById('btn-favoritos');
  if(btn) btn.classList.toggle('ativo', mostrandoSoFavoritos);
  render();
}

let mostrandoSoSeguindo = false;

function toggleFiltroSeguindo(){
  mostrandoSoSeguindo = !mostrandoSoSeguindo;
  const btn = document.getElementById('btn-seguindo-filtro');
  if(btn) btn.classList.toggle('ativo', mostrandoSoSeguindo);
  render();
}

// ---------- FILTROS RÁPIDOS ----------

function estaAbertoAgora(entry){
  if(!entry.horario_dias || !entry.horario_abre || !entry.horario_fecha) return false;

  const diasSemana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
  const agora = new Date();
  const diaAtual = diasSemana[agora.getDay()];
  const dias = entry.horario_dias.split(',');
  if(!dias.includes(diaAtual)) return false;

  const horaAtual = agora.getHours() * 60 + agora.getMinutes();
  const [horaAbre, minAbre] = entry.horario_abre.split(':').map(Number);
  const [horaFecha, minFecha] = entry.horario_fecha.split(':').map(Number);
  const minutosAbre = horaAbre * 60 + minAbre;
  const minutosFecha = horaFecha * 60 + minFecha;

  return horaAtual >= minutosAbre && horaAtual <= minutosFecha;
}

function calcularDistanciaKm(lat1, lon1, lat2, lon2){
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

let filtroMaisProximosAtivo = false;
let filtroMelhorAvaliadosAtivo = false;
let filtroPremiumRapidoAtivo = false;
let filtroAbertoAgoraAtivo = false;
let minhaLatitude = null;
let minhaLongitude = null;

function toggleFiltroMaisProximos(){
  if(!filtroMaisProximosAtivo && !minhaLatitude){
    if(!navigator.geolocation){
      alert('Seu navegador não suporta localização. Tente por outro filtro.');
      return;
    }
    document.getElementById('chip-proximos').textContent = '📍 Buscando sua localização...';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        minhaLatitude = pos.coords.latitude;
        minhaLongitude = pos.coords.longitude;
        filtroMaisProximosAtivo = true;
        document.getElementById('chip-proximos').textContent = '📍 Mais próximos';
        document.getElementById('chip-proximos').classList.add('ativo');
        render();
      },
      () => {
        document.getElementById('chip-proximos').textContent = '📍 Mais próximos';
        alert('Não conseguimos acessar sua localização. Verifique as permissões do navegador.');
      }
    );
    return;
  }

  filtroMaisProximosAtivo = !filtroMaisProximosAtivo;
  document.getElementById('chip-proximos').classList.toggle('ativo', filtroMaisProximosAtivo);
  render();
}

function toggleFiltroMelhorAvaliados(){
  filtroMelhorAvaliadosAtivo = !filtroMelhorAvaliadosAtivo;
  document.getElementById('chip-avaliados').classList.toggle('ativo', filtroMelhorAvaliadosAtivo);
  render();
}

function toggleFiltroPremiumRapido(){
  filtroPremiumRapidoAtivo = !filtroPremiumRapidoAtivo;
  document.getElementById('chip-premium-rapido').classList.toggle('ativo', filtroPremiumRapidoAtivo);
  render();
}

function toggleFiltroAbertoAgora(){
  filtroAbertoAgoraAtivo = !filtroAbertoAgoraAtivo;
  document.getElementById('chip-aberto-agora').classList.toggle('ativo', filtroAbertoAgoraAtivo);
  render();
}

function abrirDenuncia(id){
  const box = document.getElementById('denuncia-box-' + id);
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

function abrirMensagemEmpresa(id){
  const box = document.getElementById('mensagem-box-' + id);
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

async function enviarMensagemEmpresa(id){
  const tipo = document.getElementById('mensagem-tipo-' + id).value;
  const mensagem = document.getElementById('mensagem-texto-' + id).value.trim();
  const msg = document.getElementById('mensagem-msg-' + id);

  if(!mensagem){ msg.textContent = 'Escreva sua mensagem.'; return; }

  msg.textContent = 'enviando...';
  const { error } = await supabaseClient.from('mensagens_empresa').insert({
    profissional_id: id,
    tipo,
    mensagem,
    remetente_email: currentUser ? currentUser.email : null
  });
  if(error){ console.error(error); msg.textContent = 'erro ao enviar mensagem'; return; }

  msg.textContent = 'mensagem enviada!';
  document.getElementById('mensagem-texto-' + id).value = '';
  setTimeout(() => { document.getElementById('mensagem-box-' + id).style.display = 'none'; }, 2000);
}

async function toggleMensagensRecebidas(profissionalId){
  const box = document.getElementById('mensagens-recebidas-' + profissionalId);
  if(box.style.display === 'block'){
    box.style.display = 'none';
    return;
  }

  box.style.display = 'block';
  box.innerHTML = '<div class="denuncia-carregando">carregando...</div>';

  const { data, error } = await supabaseClient
    .from('mensagens_empresa')
    .select('tipo, mensagem, created_at')
    .eq('profissional_id', profissionalId)
    .order('created_at', { ascending: false });

  if(error){ box.innerHTML = '<div class="denuncia-carregando">erro ao carregar mensagens</div>'; return; }

  if(!data || data.length === 0){
    box.innerHTML = '<div class="denuncia-carregando">Nenhuma mensagem recebida ainda.</div>';
    return;
  }

  box.innerHTML = data.map(m => `
    <div class="denuncia-item">
      <div class="denuncia-motivo">${m.tipo === 'reclamacao' ? '⚠️ Reclamação' : '💡 Sugestão'}</div>
      <div class="denuncia-descricao">${escapeHtml(m.mensagem)}</div>
      <div class="denuncia-data">${new Date(m.created_at).toLocaleDateString('pt-BR')}</div>
    </div>
  `).join('');
}

async function toggleDenunciasRecebidas(profissionalId){
  const box = document.getElementById('denuncias-recebidas-' + profissionalId);
  if(box.style.display === 'block'){
    box.style.display = 'none';
    return;
  }

  box.style.display = 'block';
  box.innerHTML = '<div class="denuncia-carregando">carregando...</div>';

  const { data, error } = await supabaseClient
    .from('denuncias')
    .select('motivo, descricao, created_at')
    .eq('profissional_id', profissionalId)
    .order('created_at', { ascending: false });

  if(error){ box.innerHTML = '<div class="denuncia-carregando">erro ao carregar denúncias</div>'; return; }

  if(!data || data.length === 0){
    box.innerHTML = '<div class="denuncia-carregando">Nenhuma denúncia recebida. 🎉</div>';
    return;
  }

  box.innerHTML = data.map(d => `
    <div class="denuncia-item">
      <div class="denuncia-motivo">${escapeHtml(d.motivo)}</div>
      ${d.descricao ? `<div class="denuncia-descricao">${escapeHtml(d.descricao)}</div>` : ''}
      <div class="denuncia-data">${new Date(d.created_at).toLocaleDateString('pt-BR')}</div>
    </div>
  `).join('');
}

async function enviarDenuncia(id){
  const motivo = document.getElementById('denuncia-motivo-' + id).value;
  const descricao = document.getElementById('denuncia-descricao-' + id).value.trim();
  const msg = document.getElementById('denuncia-msg-' + id);

  if(!motivo){ msg.textContent = 'Selecione um motivo.'; return; }

  msg.textContent = 'enviando...';
  const { error } = await supabaseClient.from('denuncias').insert({
    profissional_id: id,
    motivo,
    descricao: descricao || null,
    denunciante_email: currentUser ? currentUser.email : null
  });
  if(error){ console.error(error); msg.textContent = 'erro ao enviar denúncia'; return; }

  msg.textContent = 'denúncia enviada, obrigado por ajudar a manter o GuiaZap seguro.';
  setTimeout(() => { document.getElementById('denuncia-box-' + id).style.display = 'none'; }, 2500);

  // Verifica se essa empresa bateu o limite de denúncias (sem travar a tela esperando)
  fetch('/.netlify/functions/verificar-limite-denuncias', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profissionalId: id })
  }).catch(e => console.error('erro ao verificar limite de denúncias', e));
}

async function reativarGratis(profissionalId){
  const msg = document.getElementById('reativar-msg-' + profissionalId);
  msg.textContent = 'reativando...';

  const { data: { session } } = await supabaseClient.auth.getSession();
  if(!session){ msg.textContent = 'Sessão expirada, faça login novamente.'; return; }

  try{
    const resp = await fetch('/.netlify/functions/ativar-basico', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ profissionalId })
    });
    if(!resp.ok){
      const data = await resp.json();
      msg.textContent = data.error || 'erro ao reativar';
      return;
    }
    msg.textContent = 'Reativado! Já está visível pra todos.';
    await loadEntries();
  } catch(e){
    msg.textContent = 'erro ao reativar, tente novamente';
  }
}

async function aplicarCupom(profissionalId){
  const codigo = document.getElementById('cupom-input-' + profissionalId).value.trim();
  const msg = document.getElementById('cupom-msg-' + profissionalId);

  if(!codigo){ msg.textContent = 'Digite um código de cupom.'; return; }

  const { data: { session } } = await supabaseClient.auth.getSession();
  if(!session){ msg.textContent = 'Sessão expirada, faça login novamente.'; return; }

  msg.textContent = 'aplicando cupom...';
  try{
    const resp = await fetch('/.netlify/functions/resgatar-cupom', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify({ codigo, profissionalId })
    });
    const data = await resp.json();
    if(!resp.ok){
      msg.textContent = data.error || 'cupom inválido';
      return;
    }
    msg.textContent = 'Cupom aplicado! Seu cadastro já está ativo.';
    await loadEntries();
  } catch(e){
    msg.textContent = 'erro ao aplicar cupom, tente novamente';
  }
}

let produtosDestaqueTodos = [];

// ---------- VÍDEOS EM DESTAQUE (com visualizador tela cheia, estilo Story) ----------

let videosDestaqueTodos = [];
let videoViewerIndiceAtual = 0;
let videoViewerJaContabilizadas = new Set();

async function loadVideosDestaque(){
  const secao = document.getElementById('destaque-videos-section');
  const container = document.getElementById('destaque-videos-lista');
  if(!secao || !container) return;

  const { data, error } = await supabaseClient
    .from('videos_empresa')
    .select('*, profissionais(name, cat, whatsapp, plano, verificado, status_pagamento)')
    .order('created_at', { ascending: false })
    .limit(20);

  if(error || !data){ secao.style.display = 'none'; return; }

  videosDestaqueTodos = data.filter(v => v.profissionais && v.profissionais.status_pagamento === 'ativo');

  if(videosDestaqueTodos.length === 0){ secao.style.display = 'none'; return; }

  // Mostra vídeos de todo mundo, mas dá prioridade pros de quem a pessoa segue/salvou
  const meusIdsEmpresaVideos = currentUser ? new Set(entries.filter(e => e.user_id === currentUser.id).map(e => e.id)) : new Set();
  videosDestaqueTodos.sort((a, b) => {
    const prioridadeA = calcularPrioridadeStory({ tipo: 'empresa', id: a.profissional_id, empresa: a.profissionais }, meusIdsEmpresaVideos);
    const prioridadeB = calcularPrioridadeStory({ tipo: 'empresa', id: b.profissional_id, empresa: b.profissionais }, meusIdsEmpresaVideos);
    if(prioridadeA !== prioridadeB) return prioridadeB - prioridadeA;
    return new Date(b.created_at) - new Date(a.created_at);
  });

  secao.style.display = 'block';
  container.innerHTML = videosDestaqueTodos.map((v, i) => `
    <div class="destaque-card video-thumb-card" onclick="abrirVideoViewer(${i})">
      <video src="${escapeHtml(v.video_url)}" muted preload="metadata" playsinline></video>
      <div class="video-thumb-play">▶️</div>
      <div class="destaque-info">
        <div class="destaque-nome">${escapeHtml(v.titulo)}</div>
        <div class="destaque-empresa">${escapeHtml(v.profissionais.name)}</div>
      </div>
    </div>
  `).join('');
}

function abrirVideoViewer(indice){
  videoViewerIndiceAtual = indice;
  document.getElementById('video-viewer').classList.add('aberto');
  tocarVideoViewerAtual();
}

function renderVideoViewerSegmentos(){
  const container = document.getElementById('video-viewer-segmentos');
  container.innerHTML = videosDestaqueTodos.map((v, i) => `<div class="video-viewer-segmento${i <= videoViewerIndiceAtual ? ' preenchido' : ''}"></div>`).join('');
}

function tocarVideoViewerAtual(){
  const v = videosDestaqueTodos[videoViewerIndiceAtual];
  if(!v){ fecharVideoViewer(); return; }

  document.getElementById('video-viewer-nome').textContent = v.profissionais.name;
  document.getElementById('video-viewer-titulo').textContent = v.titulo;
  document.getElementById('video-viewer-meta').textContent = `${v.profissionais.cat || ''} · 👁️ ${v.visualizacoes || 0} visualizações`;

  const player = document.getElementById('video-viewer-player');
  player.pause();
  player.src = v.video_url;
  player.currentTime = 0;
  player.muted = false;
  player.onended = () => avancarVideoViewer();
  player.play().catch(() => {});

  const acoes = document.getElementById('video-viewer-acoes');
  const msgZap = encodeURIComponent(`Olá! Vi seu vídeo "${v.titulo}" no GuiaZap e tenho interesse.`);
  acoes.innerHTML = v.profissionais.whatsapp
    ? `<a href="https://wa.me/55${(v.profissionais.whatsapp || '').replace(/\D/g,'')}?text=${msgZap}" target="_blank" class="story-btn-comprar">💬 Falar no WhatsApp</a>`
    : `<a href="chat.html?empresa=${v.profissionais.id}" class="story-btn-comprar" style="background:#6b46c1;">💬 Falar pelo Papo</a>`;

  renderVideoViewerSegmentos();

  if(!videoViewerJaContabilizadas.has(v.id)){
    videoViewerJaContabilizadas.add(v.id);
    supabaseClient.rpc('incrementar_visualizacao_video', { vid: v.id }).catch(e => console.error(e));
  }
}

function avancarVideoViewer(){
  videoViewerIndiceAtual++;
  if(videoViewerIndiceAtual >= videosDestaqueTodos.length){ fecharVideoViewer(); return; }
  tocarVideoViewerAtual();
}

function voltarVideoViewer(){
  videoViewerIndiceAtual--;
  if(videoViewerIndiceAtual < 0) videoViewerIndiceAtual = 0;
  tocarVideoViewerAtual();
}

function fecharVideoViewer(){
  const player = document.getElementById('video-viewer-player');
  if(player) player.pause();
  document.getElementById('video-viewer').classList.remove('aberto');
}

async function loadProdutosDestaque(){
  const container = document.getElementById('destaque-produtos-lista');
  if(!container) return;

  const { data, error } = await supabaseClient
    .from('produtos')
    .select('*, profissionais(id, name, whatsapp, status_pagamento, plano, user_id)')
    .neq('visivel_guiazap', false)
    .order('created_at', { ascending: false })
    .limit(50);

  if(error || !data){
    container.innerHTML = '';
    document.getElementById('destaque-produtos-section').style.display = 'none';
    return;
  }

  produtosDestaqueTodos = data
    .filter(p => p.profissionais && p.profissionais.status_pagamento === 'ativo');

  renderProdutosDestaque();
}

function renderProdutosDestaque(){
  const container = document.getElementById('destaque-produtos-lista');
  const secao = document.getElementById('destaque-produtos-section');
  if(!container || !secao) return;

  const query = normalizarTexto(document.getElementById('search').value);

  const filtrados = produtosDestaqueTodos
    .filter(p => !mostrandoSoSeguindo || (p.profissionais && seguindoEmpresas.has(p.profissionais.id)))
    .filter(p =>
      normalizarTexto(p.nome).includes(query) ||
      normalizarTexto(p.marca).includes(query) ||
      normalizarTexto(p.descricao).includes(query) ||
      normalizarTexto(p.codigo_barras).includes(query) ||
      (p.profissionais && normalizarTexto(p.profissionais.name).includes(query))
    );

  if(produtosDestaqueTodos.length === 0){
    secao.style.display = 'none';
    return;
  }
  if(filtrados.length === 0){
    secao.style.display = query ? 'block' : 'none';
    container.innerHTML = query ? '<div class="destaque-carregando">Nenhum produto encontrado para essa busca.</div>' : '';
    return;
  }

  secao.style.display = 'block';

  const cardHtml = p => `
    <div class="destaque-card">
      <img src="${p.foto ? escapeHtml(p.foto) : 'https://api.dicebear.com/7.x/shapes/svg?seed=' + encodeURIComponent(p.nome)}" alt="${escapeHtml(p.nome)}" loading="lazy">
      <div class="destaque-info">
        <div class="destaque-nome">${escapeHtml(p.nome)}</div>
        ${p.preco ? `<div class="destaque-preco">R$ ${escapeHtml(p.preco)}</div>` : ''}
        <div class="destaque-empresa">${p.profissionais ? escapeHtml(p.profissionais.name) : ''}</div>
        <a href="vitrine.html?produto=${p.id}" class="destaque-btn">Ver produto</a>
      </div>
    </div>
  `;

  if(query){
    // Com busca ativa: mostra todos os resultados numa fileira só, sem embaralhar
    container.innerHTML = `<div class="destaque-scroll">${filtrados.map(cardHtml).join('')}</div>`;
    return;
  }

  // Sem busca: embaralha e divide em até 3 fileiras (uma embaixo da outra), pra dar mais destaque à Vitrine
  const embaralhados = [...filtrados].sort(() => Math.random() - 0.5).slice(0, 15);
  const fileiras = [];
  for(let i = 0; i < embaralhados.length; i += 5){
    fileiras.push(embaralhados.slice(i, i + 5));
  }

  container.innerHTML = fileiras.map(fileira => `<div class="destaque-scroll">${fileira.map(cardHtml).join('')}</div>`).join('');
}

// Abre o cadastro da empresa já com o mapa de localização aberto
function confirmarLocalizacaoEmpresa(id){
  const en = entries.find(x => x.id === id);
  window._pontoInicialMapaEmpresa = (en && en.latitude != null && en.longitude != null) ? { lat: en.latitude, lng: en.longitude } : null;
  editEntry(id);
  setTimeout(() => { try{ abrirMapaLocalizacao(); } catch(e){ console.warn(e); } }, 400);
}

function editEntry(id){
  const en = entries.find(x => x.id === id);
  if(en) openForm(en);
}

// ---------- NOVIDADES / STORIES (24h) ----------

let storyFotosSelecionadas = [];
let storyLimiteFotos = 1;

let arquivoVideoSelecionado = null;

async function abrirConfigAtendimento(profissionalId){
  document.getElementById('atendimento-profissional-id').value = profissionalId;
  document.getElementById('atendimento-msg').textContent = 'carregando...';

  const { data: config } = await supabaseClient.from('atendimento_config').select('*').eq('profissional_id', profissionalId).maybeSingle();

  document.getElementById('atendimento-ativo').checked = config ? config.ativo : false;
  document.getElementById('atendimento-boas-vindas').value = config ? (config.mensagem_boas_vindas || '') : '';
  document.getElementById('atendimento-pix').checked = config ? config.aceita_pix : true;
  document.getElementById('atendimento-dinheiro').checked = config ? config.aceita_dinheiro : true;
  document.getElementById('atendimento-cartao').checked = config ? config.aceita_cartao : true;
  document.getElementById('atendimento-pagamento-entrega').checked = config ? config.aceita_pagamento_entrega : true;
  document.getElementById('atendimento-faz-entrega').checked = config ? config.faz_entrega : false;
  document.getElementById('atendimento-taxa-base').value = config ? config.taxa_base_entrega : 6.5;
  document.getElementById('atendimento-valor-km').value = config ? config.valor_por_km : 1.5;
  document.getElementById('atendimento-taxa-campo').style.display = (config && config.faz_entrega) ? 'block' : 'none';
  document.getElementById('atendimento-msg').textContent = '';

  document.getElementById('atendimento-form').style.display = 'block';
  document.getElementById('atendimento-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function fecharConfigAtendimento(){
  document.getElementById('atendimento-form').style.display = 'none';
}

// ---------- GERENCIAR MOTOBOYS ----------

async function conectarMercadoPago(profissionalId){
  try{
    const { data: { session } } = await supabaseClient.auth.getSession();
    const resp = await fetch('/.netlify/functions/mp-oauth-iniciar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ profissionalId })
    });
    const data = await resp.json();

    if(!resp.ok || !data.url){
      alert('Erro ao conectar: ' + (data.error || 'tenta de novo'));
      return;
    }

    window.location.href = data.url;
  } catch(e){
    console.error(e);
    alert('Erro ao conectar com o Mercado Pago. Tenta de novo.');
  }
}

async function abrirConfigFidelidade(profissionalId){
  const { data: configAtual } = await supabaseClient.from('fidelidade_config').select('*').eq('profissional_id', profissionalId).maybeSingle();

  const resumoAtual = configAtual
    ? `Hoje está configurado: a cada ${configAtual.meta} ${configAtual.tipo === 'valor' ? 'reais gastos' : 'pedidos'}, o cliente ganha "${configAtual.recompensa}".`
    : 'Você ainda não tem um programa de fidelidade configurado.';

  const tipoEscolhido = prompt(`${resumoAtual}\n\nQuer que a meta seja por QUANTIDADE de pedidos, ou por VALOR total gasto?\n\nDigite "pedidos" ou "valor" (ou deixe vazio pra desativar o programa):`, configAtual ? configAtual.tipo : 'pedidos');

  if(tipoEscolhido === null) return;

  if(tipoEscolhido.trim() === ''){
    if(configAtual){
      await supabaseClient.from('fidelidade_config').update({ ativo: false }).eq('profissional_id', profissionalId);
      alert('Programa de fidelidade desativado.');
    }
    return;
  }

  const tipo = tipoEscolhido.trim().toLowerCase().includes('valor') ? 'valor' : 'pedidos';
  const metaTexto = prompt(tipo === 'valor' ? 'Depois de quantos reais gastos (somados) o cliente ganha a recompensa?' : 'A cada quantos pedidos o cliente ganha a recompensa?', configAtual ? configAtual.meta : (tipo === 'valor' ? '200' : '10'));
  if(metaTexto === null) return;
  const meta = parseFloat(metaTexto.replace(',', '.'));
  if(isNaN(meta) || meta <= 0){ alert('Número inválido.'); return; }

  const recompensa = prompt('Qual é a recompensa? (ex: "10% de desconto no próximo pedido", "1 refrigerante grátis")', configAtual ? configAtual.recompensa : '10% de desconto no próximo pedido');
  if(!recompensa || !recompensa.trim()) return;

  const { error } = await supabaseClient.from('fidelidade_config').upsert({
    profissional_id: profissionalId, tipo, meta, recompensa: recompensa.trim(), ativo: true, updated_at: new Date().toISOString()
  });

  if(error){ console.error(error); alert('Erro ao salvar o programa de fidelidade.'); return; }
  alert(`✅ Programa de fidelidade ativado! A cada ${meta} ${tipo === 'valor' ? 'reais gastos' : 'pedidos'}, o cliente ganha: ${recompensa.trim()}`);
}

async function abrirMensagemMassa(profissionalId, nomeEmpresa){
  const mensagem = prompt(`Escreva o aviso que vai pra TODOS os contatos que já falaram com "${nomeEmpresa}" no Papo (máximo 500 caracteres). Cada mensagem já vem com um link pra pessoa parar de receber, caso não queira mais:`);
  if(!mensagem || !mensagem.trim()) return;

  if(!confirm(`Vai mandar essa mensagem pra todos os contatos de "${nomeEmpresa}":\n\n"${mensagem.trim()}"\n\nSó dá pra mandar de novo depois de 24h. Confirma o envio?`)) return;

  const { data: { session } } = await supabaseClient.auth.getSession();
  try{
    const resp = await fetch('/.netlify/functions/enviar-mensagem-massa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ profissionalId, mensagem: mensagem.trim() })
    });
    const resultado = await resp.json();
    if(!resp.ok){
      alert(resultado.error || 'Erro ao enviar mensagem em massa.');
      return;
    }
    alert(`✅ Mensagem enviada pra ${resultado.total} contato${resultado.total === 1 ? '' : 's'}!`);
  } catch(e){
    console.error(e);
    alert('Erro ao enviar mensagem em massa. Tenta de novo.');
  }
}

async function abrirGerenciarMotoboys(profissionalId){
  document.getElementById('motoboys-profissional-id').value = profissionalId;
  document.getElementById('motoboy-codigo-input').value = '';
  document.getElementById('motoboy-add-msg').textContent = '';
  document.getElementById('motoboys-form').style.display = 'block';
  document.getElementById('motoboys-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  await carregarListaMotoboys(profissionalId);
  await carregarRepassesPendentes(profissionalId);
}

function fecharGerenciarMotoboys(){
  document.getElementById('motoboys-form').style.display = 'none';
}

async function carregarListaMotoboys(profissionalId){
  const container = document.getElementById('lista-motoboys');
  container.innerHTML = 'Carregando...';

  const { data, error } = await supabaseClient.from('motoboys').select('id, nome_exibicao, ativo, preferido, cidade').eq('profissional_id', profissionalId).order('preferido', { ascending: false }).order('created_at', { ascending: false });
  if(error){ container.innerHTML = 'Erro ao carregar motoboys.'; return; }

  if(!data || data.length === 0){
    container.innerHTML = '<p style="font-size:0.82rem; color:#888;">Nenhum motoboy cadastrado ainda.</p>';
    return;
  }

  container.innerHTML = data.map(m => `
    <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #f0f0f0; gap:8px;">
      <div style="flex:1;">
        <div style="font-size:0.85rem;">
          ${m.preferido ? '⭐ ' : ''}${escapeHtml(m.nome_exibicao || 'Motoboy')} ${!m.ativo ? '<span style="color:#a4402f; font-size:0.72rem;">(inativo)</span>' : ''}
        </div>
        <div style="font-size:0.72rem; color:#888;">📍 ${escapeHtml(m.cidade || 'sem cidade cadastrada')}</div>
      </div>
      <button type="button" class="link-cancelar" style="color:${m.preferido ? '#a4402f' : 'var(--verde-escuro)'};" onclick="toggleMotoboyPreferido('${m.id}', ${!m.preferido}, '${profissionalId}')">${m.preferido ? 'Desmarcar ⭐' : 'Marcar ⭐'}</button>
      <button type="button" class="link-cancelar" onclick="removerMotoboy('${m.id}', '${profissionalId}')">Remover</button>
    </div>
  `).join('');
}

async function toggleMotoboyPreferido(motoboyId, novoValor, profissionalId){
  const { error } = await supabaseClient.from('motoboys').update({ preferido: novoValor }).eq('id', motoboyId);
  if(error){ alert('Erro ao atualizar.'); return; }
  await carregarListaMotoboys(profissionalId);
}

async function adicionarMotoboy(){
  const profissionalId = document.getElementById('motoboys-profissional-id').value;
  const codigo = document.getElementById('motoboy-codigo-input').value.trim();
  const cidade = document.getElementById('motoboy-cidade-input').value.trim();
  const msg = document.getElementById('motoboy-add-msg');

  if(!codigo){ msg.textContent = 'Digite o código GuiaZap do motoboy.'; return; }

  msg.textContent = 'buscando...';
  try{
    const resp = await fetch('/.netlify/functions/buscar-codigo-guiazap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo })
    });
    const data = await resp.json();

    if(!data.encontrado){
      msg.textContent = 'Código não encontrado. Confira se digitou certo.';
      return;
    }

    const { error } = await supabaseClient.from('motoboys').insert({
      profissional_id: profissionalId,
      user_id: data.userId,
      nome_exibicao: data.nome,
      cidade: cidade || null
    });

    if(error){
      msg.textContent = error.message.includes('duplicate') ? 'Esse motoboy já está cadastrado.' : 'Erro ao adicionar.';
      return;
    }

    msg.textContent = '✓ Motoboy adicionado!';
    document.getElementById('motoboy-codigo-input').value = '';
    document.getElementById('motoboy-cidade-input').value = '';
    await carregarListaMotoboys(profissionalId);
  } catch(e){
    console.error(e);
    msg.textContent = 'Erro ao adicionar motoboy.';
  }
}

async function removerMotoboy(motoboyId, profissionalId){
  if(!confirm('Remover esse motoboy?')) return;
  const { error } = await supabaseClient.from('motoboys').delete().eq('id', motoboyId);
  if(error){ alert('Erro ao remover.'); return; }
  await carregarListaMotoboys(profissionalId);
}

// Versão pro modo voz — sem confirm(). O "fala remover" já é a confirmação.
async function removerMotoboyPorVoz(motoboyId, profissionalId){
  const { error } = await supabaseClient.from('motoboys').delete().eq('id', motoboyId);
  if(error) return { ok: false };
  await carregarListaMotoboys(profissionalId);
  return { ok: true };
}

async function carregarRepassesPendentes(profissionalId){
  const container = document.getElementById('lista-repasses');
  container.innerHTML = 'Carregando...';

  const { data, error } = await supabaseClient
    .from('repasses_motoboy')
    .select('id, valor, status, created_at, motoboy_user_id')
    .eq('profissional_id', profissionalId)
    .order('created_at', { ascending: false });

  if(error){ container.innerHTML = 'Erro ao carregar repasses.'; return; }

  if(!data || data.length === 0){
    container.innerHTML = '<p style="font-size:0.82rem; color:#888;">Nenhum repasse registrado ainda.</p>';
    return;
  }

  // Busca nome e chave Pix de cada motoboy envolvido, pra facilitar o pagamento
  const { data: motoboysDaEmpresa } = await supabaseClient.from('motoboys').select('user_id, nome_exibicao, chave_pix').eq('profissional_id', profissionalId);
  const mapaMotoboys = {};
  (motoboysDaEmpresa || []).forEach(m => { mapaMotoboys[m.user_id] = m; });

  const pendentes = data.filter(r => r.status === 'pendente');
  const totalPendente = pendentes.reduce((soma, r) => soma + Number(r.valor), 0);

  container.innerHTML = `
    ${pendentes.length > 0 ? `<div style="background:#fff3cd; color:#7c4a03; padding:10px; border-radius:8px; margin-bottom:10px; font-weight:700; text-align:center;">Total pendente: R$ ${totalPendente.toFixed(2).replace('.', ',')}</div>` : ''}
    ${data.map(r => {
      const motoboy = mapaMotoboys[r.motoboy_user_id];
      const nome = motoboy ? (motoboy.nome_exibicao || 'Motoboy') : 'Motoboy';
      const pix = motoboy ? motoboy.chave_pix : null;
      return `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #f0f0f0;">
          <div>
            <div style="font-size:0.85rem; font-weight:700;">${escapeHtml(nome)} — R$ ${Number(r.valor).toFixed(2).replace('.', ',')}</div>
            <div style="font-size:0.72rem; color:#888;">${new Date(r.created_at).toLocaleDateString('pt-BR')} ${pix ? '· Pix: ' + escapeHtml(pix) : '· sem chave Pix cadastrada'}</div>
          </div>
          ${r.status === 'pago'
            ? '<span style="font-size:0.75rem; font-weight:700; color:#1a7a3c;">✅ Pago</span>'
            : `<button type="button" class="link-cancelar" style="color:#0f766e;" onclick="marcarRepasseComoPago('${r.id}', '${profissionalId}')">Marcar como pago</button>`}
        </div>
      `;
    }).join('')}
  `;
}

async function marcarRepasseComoPago(repasseId, profissionalId){
  if(!confirm('Confirma que você já pagou esse valor pro motoboy por fora (Pix, dinheiro, etc)?')) return;
  const { error } = await supabaseClient.from('repasses_motoboy').update({ status: 'pago', pago_em: new Date().toISOString() }).eq('id', repasseId);
  if(error){ alert('Erro ao atualizar.'); return; }
  await carregarRepassesPendentes(profissionalId);
}

async function salvarConfigAtendimento(e){
  e.preventDefault();
  const msg = document.getElementById('atendimento-msg');
  const profissionalId = document.getElementById('atendimento-profissional-id').value;

  const payload = {
    profissional_id: profissionalId,
    ativo: document.getElementById('atendimento-ativo').checked,
    mensagem_boas_vindas: document.getElementById('atendimento-boas-vindas').value.trim() || null,
    aceita_pix: document.getElementById('atendimento-pix').checked,
    aceita_dinheiro: document.getElementById('atendimento-dinheiro').checked,
    aceita_cartao: document.getElementById('atendimento-cartao').checked,
    aceita_pagamento_entrega: document.getElementById('atendimento-pagamento-entrega').checked,
    faz_entrega: document.getElementById('atendimento-faz-entrega').checked,
    taxa_base_entrega: parseFloat(document.getElementById('atendimento-taxa-base').value) || 0,
    valor_por_km: parseFloat(document.getElementById('atendimento-valor-km').value) || 0,
    updated_at: new Date().toISOString()
  };

  msg.textContent = 'salvando...';
  const { error } = await supabaseClient.from('atendimento_config').upsert(payload, { onConflict: 'profissional_id' });

  if(error){ console.error(error); msg.textContent = 'erro ao salvar: ' + error.message; return false; }

  msg.textContent = 'configuração salva!';
  setTimeout(fecharConfigAtendimento, 1200);
  return false;
}

async function abrirFormVideo(profissionalId, plano){
  document.getElementById('video-profissional-id').value = profissionalId;
  document.getElementById('video-plano').value = plano;
  document.getElementById('video-titulo-input').value = '';
  document.getElementById('video-arquivo-msg').textContent = '';
  arquivoVideoSelecionado = null;

  const limiteTexto = ehPremiumOuVendas(plano)
    ? 'Seu plano permite vídeos de até 60 segundos e 100MB, sem limite de quantidade'
    : 'Seu plano permite vídeos de até 30 segundos e 50MB, até 3 vídeos ativos';
  document.getElementById('video-limite-texto').textContent = limiteTexto;

  document.getElementById('video-form').style.display = 'block';
  document.getElementById('video-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function fecharFormVideo(){
  document.getElementById('video-form').style.display = 'none';
  arquivoVideoSelecionado = null;
}

function selecionarArquivoVideo(event){
  const file = event.target.files[0];
  const msg = document.getElementById('video-arquivo-msg');
  if(!file) return;

  const plano = document.getElementById('video-plano').value;
  const limiteDuracao = ehPremiumOuVendas(plano) ? 60 : 30;
  const limiteTamanho = ehPremiumOuVendas(plano) ? 100 * 1024 * 1024 : 50 * 1024 * 1024;

  if(file.size > limiteTamanho){
    msg.textContent = `Esse arquivo é grande demais (máximo ${ehPremiumOuVendas(plano) ? '100MB' : '50MB'} no seu plano).`;
    msg.style.color = '#a4402f';
    event.target.value = '';
    arquivoVideoSelecionado = null;
    return;
  }

  const videoTeste = document.createElement('video');
  videoTeste.preload = 'metadata';
  videoTeste.onloadedmetadata = () => {
    URL.revokeObjectURL(videoTeste.src);
    const duracao = Math.round(videoTeste.duration);

    if(duracao > limiteDuracao){
      msg.textContent = `Esse vídeo tem ${duracao}s — o máximo no seu plano é ${limiteDuracao}s.`;
      msg.style.color = '#a4402f';
      event.target.value = '';
      arquivoVideoSelecionado = null;
      return;
    }

    arquivoVideoSelecionado = { file, duracao, tamanho: file.size };
    msg.textContent = `✓ Vídeo de ${duracao}s pronto pra enviar.`;
    msg.style.color = 'var(--verde-escuro)';
  };
  videoTeste.src = URL.createObjectURL(file);
}

async function salvarVideoEmpresa(e){
  e.preventDefault();
  const msg = document.getElementById('video-msg');
  const titulo = document.getElementById('video-titulo-input').value.trim();
  const profissionalId = document.getElementById('video-profissional-id').value;

  if(!titulo){ msg.textContent = 'Escreve um título pro vídeo.'; msg.style.color = '#a4402f'; return false; }
  if(!arquivoVideoSelecionado){ msg.textContent = 'Escolhe um vídeo primeiro.'; msg.style.color = '#a4402f'; return false; }

  msg.textContent = 'enviando vídeo, isso pode demorar um pouco...';
  msg.style.color = '#555';

  const nomeArquivo = `videos/${currentUser.id}/${Date.now()}-${arquivoVideoSelecionado.file.name}`;
  const { error: erroUpload } = await supabaseClient.storage.from('fotos').upload(nomeArquivo, arquivoVideoSelecionado.file);
  if(erroUpload){ console.error(erroUpload); msg.textContent = 'erro ao enviar o vídeo'; msg.style.color = '#a4402f'; return false; }

  const { data: urlData } = supabaseClient.storage.from('fotos').getPublicUrl(nomeArquivo);

  const { error: erroInsert } = await supabaseClient.from('videos_empresa').insert({
    profissional_id: profissionalId,
    titulo,
    video_url: urlData.publicUrl,
    duracao_segundos: arquivoVideoSelecionado.duracao,
    tamanho_bytes: arquivoVideoSelecionado.tamanho
  });

  if(erroInsert){
    console.error(erroInsert);
    msg.textContent = erroInsert.message.includes('row-level security') ? 'Você atingiu o limite de vídeos do seu plano.' : 'erro ao publicar vídeo';
    msg.style.color = '#a4402f';
    return false;
  }

  msg.textContent = '✓ Vídeo publicado! Confira na Seção de Vídeos.';
  msg.style.color = 'var(--verde-escuro)';
  setTimeout(fecharFormVideo, 1500);
  return false;
}

async function abrirFormStory(profissionalId, plano){
  document.getElementById('story-profissional-id').value = profissionalId;
  document.getElementById('story-plano').value = plano;
  document.getElementById('story-form').style.display = 'block';
  document.getElementById('story-texto-input').value = '';
  document.getElementById('story-msg').textContent = '';
  storyFotosSelecionadas = [];
  renderStoryFotosPreview();

  storyLimiteFotos = ehPremiumOuVendas(plano) ? 10 : (plano === 'completo' ? 5 : 1);
  document.getElementById('story-limite-texto').textContent = ehPremiumOuVendas(plano)
    ? 'até 10 fotos ou vídeos de 5s — ' + (plano === 'vendas' ? 'Pacote Vendas' : 'Pacote Premium')
    : plano === 'completo'
      ? 'até 5 fotos ou vídeos de 5s — Pacote Completo'
      : '1 foto ou vídeo de 5s — Pacote Básico';

  const campoProduto = document.getElementById('story-produto-campo');
  if(plano === 'vendas'){
    campoProduto.style.display = 'block';
    const { data: produtos } = await supabaseClient.from('produtos').select('id, nome').eq('profissional_id', profissionalId);
    const sel = document.getElementById('story-produto-id');
    sel.innerHTML = '<option value="">Nenhum</option>' + (produtos || []).map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.nome)}</option>`).join('');
  } else {
    campoProduto.style.display = 'none';
  }

  const campoNotificar = document.getElementById('story-notificar-campo');
  campoNotificar.style.display = ehPremiumOuVendas(plano) ? 'block' : 'none';
  document.getElementById('story-notificar-seguidores').checked = true;

  document.getElementById('story-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function fecharFormStory(){
  document.getElementById('story-form').style.display = 'none';
}

// ---------- STORY PESSOAL (visitante sem empresa — igual Pacote Básico grátis) ----------

let storyPessoalFotosSelecionadas = [];

function abrirFormStoryPessoal(){
  document.getElementById('story-pessoal-form').style.display = 'block';
  document.getElementById('story-pessoal-texto-input').value = '';
  document.getElementById('story-pessoal-msg').textContent = '';
  storyPessoalFotosSelecionadas = [];
  renderStoryPessoalFotosPreview();
  renderMinhaNovidadePessoal();
  document.getElementById('story-pessoal-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function fecharFormStoryPessoal(){
  document.getElementById('story-pessoal-form').style.display = 'none';
}

async function adicionarFotoStoryPessoal(event){
  const file = event.target.files[0];
  const msg = document.getElementById('story-pessoal-foto-msg');
  if(!file) return;

  if(storyPessoalFotosSelecionadas.length >= 1){
    msg.textContent = 'Você já escolheu sua foto — remova ela pra trocar.';
    event.target.value = '';
    return;
  }

  msg.textContent = 'enviando foto...';
  const nomeArquivo = `stories/${currentUser.id}/${Date.now()}.jpg`;
  const { error } = await supabaseClient.storage.from('fotos').upload(nomeArquivo, file);
  event.target.value = '';

  if(error){ console.error(error); msg.textContent = 'erro ao enviar foto: ' + error.message; return; }

  const { data } = supabaseClient.storage.from('fotos').getPublicUrl(nomeArquivo);
  storyPessoalFotosSelecionadas.push(data.publicUrl);
  msg.textContent = '';
  renderStoryPessoalFotosPreview();
}

async function adicionarVideoStoryPessoal(event){
  const file = event.target.files[0];
  event.target.value = '';
  const msg = document.getElementById('story-pessoal-foto-msg');
  if(!file) return;
  if(storyPessoalFotosSelecionadas.length >= 1){ msg.textContent = 'Você já escolheu sua foto ou vídeo — remova pra trocar.'; return; }
  if(typeof prepararVideoStory !== 'function'){ msg.textContent = 'Recarrega a página e tenta de novo.'; return; }
  const url = await prepararVideoStory(file, { supabase: supabaseClient, userId: currentUser.id, msgEl: msg });
  if(!url) return;
  storyPessoalFotosSelecionadas.push(url);
  renderStoryPessoalFotosPreview();
}

function removerFotoStoryPessoal(index){
  storyPessoalFotosSelecionadas.splice(index, 1);
  renderStoryPessoalFotosPreview();
}

function renderStoryPessoalFotosPreview(){
  const container = document.getElementById('story-pessoal-fotos-preview');
  container.innerHTML = storyPessoalFotosSelecionadas.map((url, i) => `
    <div class="story-foto-mini">
      <img src="${url}">
      <button type="button" onclick="removerFotoStoryPessoal(${i})">✕</button>
    </div>
  `).join('');
}

async function salvarStoryPessoal(e){
  e.preventDefault();
  const msg = document.getElementById('story-pessoal-msg');

  if(storyPessoalFotosSelecionadas.length === 0){ msg.textContent = 'Adicione uma foto.'; return false; }

  const grupoAtual = storiesAgrupadas['p_' + currentUser.id];
  if(grupoAtual && grupoAtual.stories.length >= 1){
    msg.textContent = 'Você já tem uma novidade ativa. Espere ela expirar (24h) ou exclua ela antes de postar outra.';
    msg.style.color = '#a4402f';
    return false;
  }

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const payload = {
    usuario_id: currentUser.id,
    fotos: storyPessoalFotosSelecionadas,
    texto: document.getElementById('story-pessoal-texto-input').value.trim() || null,
    expires_at: expiresAt,
    visivel_guiazap: true,
    visivel_papo: document.getElementById('story-pessoal-publicar-no-papo').checked
  };

  msg.textContent = 'publicando...';
  const { error } = await supabaseClient.from('stories').insert(payload);
  if(error){ console.error(error); msg.textContent = 'erro ao publicar: ' + error.message; return false; }

  msg.textContent = 'novidade publicada! fica no ar por 24 horas.';
  setTimeout(fecharFormStoryPessoal, 1500);
  loadStories();
  return false;
}

function renderMinhaNovidadePessoal(){
  const container = document.getElementById('minha-novidade-pessoal');
  if(!container || !currentUser) return;

  const grupo = storiesAgrupadas['p_' + currentUser.id];
  if(!grupo || grupo.stories.length === 0){ container.innerHTML = ''; return; }

  container.innerHTML = `
    <div class="minhas-novidades-label">📸 Sua novidade ativa (some em até 24h):</div>
    <div class="minhas-novidades-lista">
      ${grupo.stories.map(s => `
        <div class="minha-novidade-item">
          <img src="${s.fotos[0]}">
          <button type="button" class="minha-novidade-btn-excluir" title="Excluir agora" onclick="excluirStory('${s.id}')">✕</button>
        </div>
      `).join('')}
    </div>
  `;
}

async function onProdutoStoryChange(){
  const produtoId = document.getElementById('story-produto-id').value;
  if(!produtoId) return;

  const { data: produto } = await supabaseClient.from('produtos').select('nome, foto, preco').eq('id', produtoId).single();
  if(!produto) return;

  // Já usa a foto do próprio produto — não precisa tirar foto nem escolher da galeria de novo
  if(produto.foto){
    storyFotosSelecionadas = [produto.foto];
    renderStoryFotosPreview();
    document.getElementById('story-foto-msg').textContent = 'Foto do produto usada automaticamente.';
  } else {
    document.getElementById('story-foto-msg').textContent = 'Esse produto não tem foto cadastrada na Vitrine — envie uma foto manualmente abaixo.';
  }

  const campoTexto = document.getElementById('story-texto-input');
  if(!campoTexto.value.trim()){
    campoTexto.value = `${produto.nome}${produto.preco ? ' - R$ ' + produto.preco : ''}`;
  }
}

async function adicionarFotoStory(event){
  const file = event.target.files[0];
  const msg = document.getElementById('story-foto-msg');
  if(!file) return;

  if(storyFotosSelecionadas.length >= storyLimiteFotos){
    msg.textContent = `Seu plano permite no máximo ${storyLimiteFotos} foto${storyLimiteFotos > 1 ? 's' : ''} por novidade.`;
    event.target.value = '';
    return;
  }

  msg.textContent = 'enviando foto...';
  const nomeArquivo = `stories/${currentUser.id}/${Date.now()}.jpg`;
  const { error } = await supabaseClient.storage.from('fotos').upload(nomeArquivo, file);
  event.target.value = '';

  if(error){ console.error(error); msg.textContent = 'erro ao enviar foto: ' + error.message; return; }

  const { data } = supabaseClient.storage.from('fotos').getPublicUrl(nomeArquivo);
  storyFotosSelecionadas.push(data.publicUrl);
  msg.textContent = '';
  renderStoryFotosPreview();
}

// Vídeo curto na novidade da empresa: se passar de 5s, abre a tela pra
// escolher o trecho antes de enviar (ver js/story-video.js)
async function adicionarVideoStory(event){
  const file = event.target.files[0];
  event.target.value = '';
  const msg = document.getElementById('story-foto-msg');
  if(!file) return;
  if(storyFotosSelecionadas.length >= storyLimiteFotos){
    msg.textContent = `Seu plano permite no máximo ${storyLimiteFotos} foto${storyLimiteFotos > 1 ? 's' : ''} ou vídeo${storyLimiteFotos > 1 ? 's' : ''} por novidade.`;
    return;
  }
  if(typeof prepararVideoStory !== 'function'){ msg.textContent = 'Recarrega a página e tenta de novo.'; return; }
  const url = await prepararVideoStory(file, { supabase: supabaseClient, userId: currentUser.id, msgEl: msg });
  if(!url) return;
  storyFotosSelecionadas.push(url);
  renderStoryFotosPreview();
}

function removerFotoStory(index){
  storyFotosSelecionadas.splice(index, 1);
  renderStoryFotosPreview();
}

function renderStoryFotosPreview(){
  const container = document.getElementById('story-fotos-preview');
  container.innerHTML = storyFotosSelecionadas.map((url, i) => `
    <div class="story-foto-mini">
      <img src="${url}">
      <button type="button" onclick="removerFotoStory(${i})">✕</button>
    </div>
  `).join('');
}

async function salvarStory(e){
  e.preventDefault();
  const msg = document.getElementById('story-msg');

  if(storyFotosSelecionadas.length === 0){ msg.textContent = 'Adicione pelo menos 1 foto.'; return false; }

  const produtoId = document.getElementById('story-produto-id') ? (document.getElementById('story-produto-id').value || null) : null;
  const plano = document.getElementById('story-plano').value;
  const profissionalIdAtual = document.getElementById('story-profissional-id').value;

  // Checa o limite de NOVIDADES simultâneas só agora, na hora de publicar de verdade
  const grupoAtual = storiesAgrupadas['e_' + profissionalIdAtual];
  const novidadesAtivas = grupoAtual ? grupoAtual.stories.length : 0;
  const limiteNovidades = ehPremiumOuVendas(plano) ? Infinity : (plano === 'completo' ? 3 : 1);
  if(novidadesAtivas >= limiteNovidades){
    const textoAviso = plano === 'basico'
      ? 'Seu plano permite só 1 novidade ativa por vez. Espere a atual expirar (ou exclua ela) pra publicar outra.'
      : `Seu plano permite até ${limiteNovidades} novidades ativas ao mesmo tempo — você já atingiu esse limite.`;
    const nomeProximoPlano = plano === 'basico' ? 'Completo ou Premium' : 'Premium';
    msg.innerHTML = `${textoAviso} <a href="pacotes.html" style="color:#a4402f; font-weight:700; text-decoration:underline;">Quer publicar mais? Conheça o Pacote ${nomeProximoPlano} →</a>`;
    msg.style.color = '#a4402f';
    return false;
  }

  const horasDuracao = ehPremiumOuVendas(plano) ? (24 * 7) : 24;
  const expiresAt = new Date(Date.now() + horasDuracao * 60 * 60 * 1000).toISOString();

  const payload = {
    profissional_id: profissionalIdAtual,
    fotos: storyFotosSelecionadas,
    texto: document.getElementById('story-texto-input').value.trim() || null,
    produto_id: produtoId,
    produto_nome: null,
    produto_preco: null,
    expires_at: expiresAt,
    visivel_guiazap: true,
    visivel_papo: document.getElementById('story-publicar-no-papo').checked
  };

  // Guarda o nome/preço do produto no momento da publicação, pra mostrar na visualização
  if(produtoId){
    const { data: produto } = await supabaseClient.from('produtos').select('nome, preco').eq('id', produtoId).single();
    if(produto){
      payload.produto_nome = produto.nome;
      payload.produto_preco = produto.preco;
    }
  }

  msg.textContent = 'publicando...';
  const { error } = await supabaseClient.from('stories').insert(payload);
  if(error){ console.error(error); msg.textContent = 'erro ao publicar: ' + error.message; return false; }

  msg.textContent = `novidade publicada! fica no ar por ${horasDuracao} horas.`;
  setTimeout(fecharFormStory, 1500);
  loadStories();

  // Se a empresa for Premium, e a pessoa deixou marcado, avisa quem segue por
  // e-mail e por notificação push (não trava a tela esperando)
  const quiseNotificar = document.getElementById('story-notificar-seguidores').checked;
  if(quiseNotificar){
    const { data: { session: sessaoNotif } } = await supabaseClient.auth.getSession();
    fetch('/.netlify/functions/notificar-seguidores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessaoNotif ? sessaoNotif.access_token : ''}` },
      body: JSON.stringify({
        profissionalId: payload.profissional_id,
        tipo: 'story',
        titulo: payload.texto || payload.produto_nome || null,
        foto: payload.fotos[0]
      })
    }).catch(e => console.error('erro ao notificar seguidores', e));

    fetch('/.netlify/functions/enviar-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessaoNotif ? sessaoNotif.access_token : ''}` },
      body: JSON.stringify({
        titulo: '📸 Novidade de quem você segue!',
        mensagem: payload.texto || payload.produto_nome || 'Confira a novidade nova',
        url: '/index.html',
        profissionalId: payload.profissional_id
      })
    }).catch(e => console.error('erro ao enviar push', e));
  }

  return false;
}

let storiesAgrupadas = {};
let storySlideAtual = 0;
let storyEmpresaAtual = null;
let storyChaveAtual = null;
let storyTimer = null;
let contatosSalvosUserIds = new Set();
let contatosSalvosProfissionalIds = new Set();

// A consulta de CNPJ na Receita só funciona pra quem está logado (pra
// ninguém usar o site como consulta grátis). Manda o login junto.
async function cabecalhoLoginCnpj(){
  try{
    const { data: { session } } = await supabaseClient.auth.getSession();
    return session ? { Authorization: `Bearer ${session.access_token}` } : {};
  }catch(e){ return {}; }
}

async function renderPainelVerificacao(profissionalId){
  const container = document.getElementById('painel-verificacao-' + profissionalId);
  if(!container) return;
  const cadastro = entries.find(e => e.id === profissionalId);
  if(!cadastro) return;

  if(!cadastro.verificacao_pago){
    container.innerHTML = `<a href="${LINK_SELO_VERIFICADO}" class="link-migrar" style="background:#e3f2fd; border:1.5px solid #1565c0; color:#0d47a1;">🔵 Solicitar Selo Verificado (R$15)</a>`;
    return;
  }

  // Confere o CPF/CNPJ automaticamente (usa a mesma consulta segura que já existe)
  const { data: documento } = await supabaseClient.rpc('obter_meu_documento', { pid: profissionalId });
  const digitos = (documento || '').replace(/\D/g, '');
  let statusDocumento = '⚠️ Não foi possível conferir';
  if(digitos.length === 11) statusDocumento = validarCPF(digitos) ? '✓ CPF válido' : '⚠️ CPF inválido';
  if(digitos.length === 14){
    statusDocumento = validarCNPJ(digitos) ? '✓ CNPJ válido (conferindo na Receita...)' : '⚠️ CNPJ inválido';
    if(validarCNPJ(digitos)){
      cabecalhoLoginCnpj().then(h => fetch(`/.netlify/functions/verificar-cnpj-real?cnpj=${digitos}`, { headers: h })).then(r => r.json()).then(data => {
        const el = document.querySelector(`#painel-verificacao-${profissionalId} .status-documento-real`);
        if(!el) return;
        if(data.encontrado === false) el.textContent = ' — ⚠️ não encontrado na Receita Federal';
        else if(data.encontrado === true) el.textContent = data.ativo ? ` — ✓ ativo na Receita (${data.razaoSocial || ''})` : ` — ⚠️ situação "${data.situacao}" na Receita`;
        else el.textContent = '';
      }).catch(() => {});
    }
  }

  container.innerHTML = `
    <div class="painel-verificacao">
      <div class="painel-verificacao-titulo">🔵 Verificação em andamento</div>
      <div class="verificacao-item">📋 Documento (CPF/CNPJ): ${statusDocumento}<span class="status-documento-real"></span></div>
      <div class="verificacao-item">
        📄 Foto do documento:
        ${cadastro.verificacao_documento_url
          ? '✓ Enviada'
          : `<label class="btn-verificacao-mini">Enviar foto<input type="file" accept="image/*" style="display:none;" onchange="enviarDocumentoVerificacao(event, '${profissionalId}')"></label>`}
      </div>
      <div class="verificacao-item">
        📧 E-mail confirmado:
        ${cadastro.verificacao_email_confirmado
          ? '✓ Confirmado'
          : `<button type="button" class="btn-verificacao-mini" onclick="enviarCodigoEmailVerificacao('${profissionalId}')">Enviar código por e-mail</button>`}
      </div>
      <div id="verificacao-email-confirmar-${profissionalId}"></div>
      <div class="verificacao-item">
        💬 WhatsApp confirmado:
        ${cadastro.verificacao_whatsapp_confirmado
          ? '✓ Confirmado'
          : `<button type="button" class="btn-verificacao-mini" onclick="confirmarWhatsappVerificacao('${profissionalId}')">Confirmar via WhatsApp</button>`}
      </div>
      <p class="verificacao-rodape">Depois das 4 etapas, o GuiaZap confere tudo e libera o selo — pode levar até 2 dias úteis.</p>
    </div>
  `;
}

async function enviarDocumentoVerificacao(event, profissionalId){
  const file = event.target.files[0];
  if(!file) return;

  const nomeArquivo = `${currentUser.id}/${Date.now()}.jpg`;
  const { error: erroUpload } = await supabaseClient.storage.from('documentos-verificacao').upload(nomeArquivo, file);
  if(erroUpload){ alert('Erro ao enviar o documento. Tente de novo.'); console.error(erroUpload); return; }

  // Guarda só o CAMINHO do arquivo — nunca uma URL pública. O link de
  // verdade é gerado na hora, temporário, só quando alguém autorizado pedir
  const { error } = await supabaseClient.from('profissionais').update({ verificacao_documento_caminho: nomeArquivo }).eq('id', profissionalId);
  if(error){ alert('Erro ao salvar. Tente de novo.'); console.error(error); return; }

  const cadastro = entries.find(e => e.id === profissionalId);
  if(cadastro) cadastro.verificacao_documento_caminho = nomeArquivo;
  alert('✓ Documento enviado! Fica guardado com segurança, só você e o GuiaZap conseguem ver.');
  renderPainelVerificacao(profissionalId);
}

async function enviarCodigoEmailVerificacao(profissionalId){
  const { data: { session } } = await supabaseClient.auth.getSession();
  const resp = await fetch('/.netlify/functions/enviar-codigo-verificacao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profissionalId, userToken: session.access_token })
  });
  const data = await resp.json();

  const box = document.getElementById('verificacao-email-confirmar-' + profissionalId);
  if(!data.enviado){ box.innerHTML = '<span style="color:#a4402f; font-size:0.75rem;">Erro ao enviar o código, tente de novo.</span>'; return; }

  box.innerHTML = `
    <div class="auth-row" style="margin-top:6px;">
      <input type="text" id="codigo-email-${profissionalId}" placeholder="Cole o código de 6 dígitos" maxlength="6">
      <button type="button" class="btn-verificacao-mini" onclick="confirmarCodigoEmailVerificacao('${profissionalId}')">Confirmar</button>
    </div>
    <span id="codigo-email-msg-${profissionalId}" style="font-size:0.72rem;"></span>
  `;
}

async function confirmarCodigoEmailVerificacao(profissionalId){
  const codigoDigitado = document.getElementById('codigo-email-' + profissionalId).value.trim();
  const msg = document.getElementById('codigo-email-msg-' + profissionalId);

  const { data, error } = await supabaseClient.from('profissionais').select('verificacao_codigo_email').eq('id', profissionalId).single();
  if(error || !data){ msg.textContent = 'erro ao conferir o código'; return; }

  if(data.verificacao_codigo_email !== codigoDigitado){
    msg.textContent = '❌ Código incorreto, confira e tente de novo.';
    msg.style.color = '#a4402f';
    return;
  }

  const { error: erroUpdate } = await supabaseClient.from('profissionais').update({ verificacao_email_confirmado: true }).eq('id', profissionalId);
  if(erroUpdate){ msg.textContent = 'erro ao salvar'; return; }

  const cadastro = entries.find(e => e.id === profissionalId);
  if(cadastro) cadastro.verificacao_email_confirmado = true;
  renderPainelVerificacao(profissionalId);
}

async function confirmarWhatsappVerificacao(profissionalId){
  const cadastro = entries.find(e => e.id === profissionalId);
  if(!cadastro) return;

  const codigo = String(Math.floor(100000 + Math.random() * 900000));
  await supabaseClient.from('profissionais').update({ verificacao_codigo_whatsapp: codigo }).eq('id', profissionalId);

  const mensagem = encodeURIComponent(`Meu código de verificação GuiaZap é: ${codigo} (empresa: ${cadastro.name})`);
  window.open(`https://wa.me/${WHATSAPP_ADMIN_GUIAZAP}?text=${mensagem}`, '_blank');

  alert('Depois de enviar a mensagem no WhatsApp, aguarde a confirmação — o GuiaZap aprova manualmente em até 2 dias úteis.');
}

function renderMinhasNovidades(profissionalId){
  const container = document.getElementById('minhas-novidades-' + profissionalId);
  if(!container) return;

  const grupo = storiesAgrupadas['e_' + profissionalId];
  if(!grupo || grupo.stories.length === 0){ container.innerHTML = ''; return; }

  const cadastro = entries.find(e => e.id === profissionalId);
  const textoValidade = cadastro && ehPremiumOuVendas(cadastro.plano) ? 'somem em até 7 dias' : 'somem em até 24h';

  container.innerHTML = `
    <div class="minhas-novidades-label">📸 Suas novidades ativas (${textoValidade}):</div>
    <div class="minhas-novidades-lista">
      ${grupo.stories.map(s => `
        <div class="minha-novidade-item">
          <img src="${s.fotos[0]}">
          <button type="button" class="minha-novidade-btn-excluir" title="Excluir agora" onclick="excluirStory('${s.id}', '${profissionalId}')">✕</button>
        </div>
      `).join('')}
    </div>
  `;
}


async function excluirStory(storyId, profissionalId){
  if(!confirm('Excluir essa novidade antes do prazo de 24h?')) return;
  const { error } = await supabaseClient.from('stories').delete().eq('id', storyId);
  if(error){ console.error(error); alert('erro ao excluir'); return; }
  await loadStories();
}

async function loadStories(){
  const { data, error } = await supabaseClient
    .from('stories')
    .select('*, profissionais(id, name, foto, whatsapp, plano)')
    .eq('visivel_guiazap', true)
    .order('created_at', { ascending: true });

  if(error){ console.error(error); return; }

  // Stories de pessoa física (usuario_id preenchido) não vêm com o nome já
  // embutido — busca em lote o nome de exibição de quem postou
  const idsPessoais = [...new Set((data || []).filter(s => s.usuario_id).map(s => s.usuario_id))];
  let nomesPessoais = {};
  if(idsPessoais.length > 0){
    const { data: perfis } = await supabaseClient.from('perfis_usuario').select('user_id, nome_exibicao').in('user_id', idsPessoais);
    (perfis || []).forEach(p => { nomesPessoais[p.user_id] = p.nome_exibicao; });
  }

  storiesAgrupadas = {};
  (data || []).forEach(s => {
    if(s.profissional_id && s.profissionais){
      const chave = 'e_' + s.profissional_id;
      if(!storiesAgrupadas[chave]) storiesAgrupadas[chave] = { tipo: 'empresa', id: s.profissional_id, empresa: s.profissionais, stories: [] };
      storiesAgrupadas[chave].stories.push(s);
    } else if(s.usuario_id){
      const chave = 'p_' + s.usuario_id;
      if(!storiesAgrupadas[chave]) storiesAgrupadas[chave] = { tipo: 'pessoa', id: s.usuario_id, nome: nomesPessoais[s.usuario_id] || 'Alguém do GuiaZap', stories: [] };
      storiesAgrupadas[chave].stories.push(s);
    }
  });

  renderStoriesLinha();

  if(currentUser){
    entries.filter(e => e.user_id === currentUser.id).forEach(e => renderMinhasNovidades(e.id));
    renderMinhaNovidadePessoal();
  }
}

let storiesOrdemChaves = [];

function calcularPrioridadeStory(grupo, meusIdsEmpresa){
  if(grupo.tipo === 'empresa'){
    if(meusIdsEmpresa.has(grupo.id)) return 3; // minha própria empresa
    if(seguindoEmpresas.has(grupo.id) || contatosSalvosProfissionalIds.has(grupo.id)) return 2; // sigo ou salvei
    return 0;
  }
  if(currentUser && grupo.id === currentUser.id) return 3;
  if(contatosSalvosUserIds.has(grupo.id)) return 2;
  return 0;
}

function renderStoriesLinha(){
  const container = document.getElementById('stories-linha');
  if(!container) return;

  // Mostra os Stories de todo mundo (não só quem você segue/salvou), mas
  // dá prioridade na fileira pra quem você segue/tem salvo/é sua empresa
  const meusIdsEmpresa = currentUser ? new Set(entries.filter(e => e.user_id === currentUser.id).map(e => e.id)) : new Set();
  let grupos = Object.entries(storiesAgrupadas);

  grupos = grupos.sort((a, b) => {
    const prioridadeA = calcularPrioridadeStory(a[1], meusIdsEmpresa);
    const prioridadeB = calcularPrioridadeStory(b[1], meusIdsEmpresa);
    if(prioridadeA !== prioridadeB) return prioridadeB - prioridadeA;

    // Empate: empresas do Pacote Premium aparecem primeiro
    const premiumA = a[1].tipo === 'empresa' && ehPremiumOuVendas(a[1].empresa.plano) ? 1 : 0;
    const premiumB = b[1].tipo === 'empresa' && ehPremiumOuVendas(b[1].empresa.plano) ? 1 : 0;
    return premiumB - premiumA;
  });

  storiesOrdemChaves = grupos.map(([chave]) => chave);

  // A fileira sempre aparece agora (mesmo sem nenhuma novidade), por causa do botão "+"
  container.style.display = 'flex';

  const bolinhaAdicionar = `
    <div class="story-bolinha story-bolinha-add" onclick="irParaLoginOuPostar()">
      <div class="story-add-circulo">+</div>
      <span>Postar</span>
    </div>
  `;

  const bolinhasContatos = grupos.map(([chave, grupo]) => {
    const primeiraFoto = grupo.stories[0] && grupo.stories[0].fotos && grupo.stories[0].fotos[0];
    const nomeExibido = grupo.tipo === 'empresa' ? grupo.empresa.name : grupo.nome;
    const fotoFallback = grupo.tipo === 'empresa' && grupo.empresa.foto
      ? escapeHtml(grupo.empresa.foto)
      : 'https://api.dicebear.com/7.x/initials/svg?seed=' + encodeURIComponent(nomeExibido);
    return `
      <div class="story-bolinha" onclick="abrirStoryViewer('${chave}')">
        <img src="${primeiraFoto ? escapeHtml(primeiraFoto) : fotoFallback}">
        <span>${escapeHtml(nomeExibido.split(' ')[0])}</span>
      </div>
    `;
  }).join('');

  container.innerHTML = bolinhaAdicionar + bolinhasContatos;
}

function irParaLoginOuPostar(){
  if(currentUser){
    // Já logado com empresa: rola até o próprio card e abre o formulário de postar novidade direto
    const meuCadastro = entries.find(e => e.user_id === currentUser.id);
    if(meuCadastro){
      abrirFormStory(meuCadastro.id, meuCadastro.plano);
      return;
    }
    // Já logado sem empresa (visitante): abre o formulário de Story pessoal (1 foto, 24h — igual Pacote Básico grátis)
    abrirFormStoryPessoal();
    return;
  }

  // Não logado ainda: abre a área de login, com uma mensagem explicando o motivo
  const authBox = document.getElementById('auth-form-fields');
  if(authBox.style.display === 'none') toggleAuthForm();

  const msg = document.getElementById('auth-msg');
  if(msg) msg.textContent = '📸 Faça login (ou crie uma conta) pra poder postar uma novidade';
  document.getElementById('auth-logged-out').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function abrirStoryViewer(chave){
  const grupo = storiesAgrupadas[chave];
  if(!grupo) return;

  storyEmpresaAtual = grupo;
  storyChaveAtual = chave;
  storySlideAtual = 0;

  // Monta a lista completa de fotos (juntando todas as stories dessa empresa/pessoa, em ordem)
  storyEmpresaAtual.slidesFlat = [];
  grupo.stories.forEach(s => {
    s.fotos.forEach(foto => {
      storyEmpresaAtual.slidesFlat.push({
        foto,
        texto: s.texto,
        produto_id: s.produto_id,
        produto_nome: s.produto_nome,
        produto_preco: s.produto_preco,
        whatsapp: grupo.tipo === 'empresa' ? grupo.empresa.whatsapp : null,
        nome: grupo.tipo === 'empresa' ? grupo.empresa.name : grupo.nome,
        tipo: grupo.tipo,
        pessoaUserId: grupo.tipo === 'pessoa' ? grupo.id : null,
        storyId: s.id,
        profissionalId: grupo.tipo === 'empresa' ? grupo.id : null
      });
    });
  });

  document.getElementById('story-viewer').style.display = 'flex';
  renderStorySlideAtual();
}

function renderStorySlideAtual(){
  const slides = storyEmpresaAtual.slidesFlat;
  const slide = slides[storySlideAtual];
  if(!slide){ fecharStoryViewer(); return; }

  document.getElementById('story-empresa-nome').textContent = slide.nome;
  const ehVideoSlide = typeof mostrarMidiaStory === 'function'
    ? mostrarMidiaStory(document.getElementById('story-foto'), slide.foto)
    : (document.getElementById('story-foto').src = slide.foto, false);

  const textoCompleto = [
    slide.produto_nome ? `🏷️ ${slide.produto_nome}${slide.produto_preco ? ' — R$ ' + slide.produto_preco : ''}` : '',
    slide.texto || ''
  ].filter(Boolean).join('\n');
  document.getElementById('story-texto').textContent = textoCompleto;

  const barra = document.getElementById('story-progresso-barra');
  barra.style.width = `${((storySlideAtual + 1) / slides.length) * 100}%`;

  const acoes = document.getElementById('story-acoes');
  const infoProduto = slide.produto_nome ? ` (${slide.produto_nome}${slide.produto_preco ? ' - R$ ' + slide.produto_preco : ''})` : '';

  const botaoContato = slide.tipo === 'pessoa'
    ? `<a href="chat.html?pessoa=${slide.pessoaUserId}" class="story-btn-comprar">💬 Falar pelo Papo</a>`
    : (() => {
        if(!slide.whatsapp){
          return `<a href="chat.html?empresa=${slide.profissionalId || slide.profissional_id || ''}" class="story-btn-comprar" style="background:#6b46c1;">💬 Falar pelo Papo</a>`;
        }
        const msgZap = encodeURIComponent(`Olá! Vi sua novidade no GuiaZap${infoProduto} e tenho interesse. Foto que vi: ${slide.foto}`);
        return `<a href="https://wa.me/55${(slide.whatsapp || '').replace(/\D/g,'')}?text=${msgZap}" target="_blank" class="story-btn-comprar">💬 Comprar / Falar no WhatsApp</a>`;
      })();

  const souDono = _souDonoDoSlideStory(slide);
  acoes.innerHTML = `
    ${souDono ? `<button type="button" class="story-btn-excluir" onclick="excluirStoryDoViewer()" style="display:block; width:100%; background:#a4402f; color:white; border:none; border-radius:10px; padding:12px; font-weight:700; font-size:0.95rem; margin-bottom:8px; cursor:pointer;">🗑️ Excluir essa novidade</button>` : botaoContato}
    ${slide.produto_id ? `<a href="vitrine.html?produto=${slide.produto_id}" class="story-btn-produto">Ver produto na Vitrine</a>` : ''}
    <button type="button" class="story-btn-compartilhar" onclick="toggleMenuCompartilharStory(event)">📤 Compartilhar</button>
    <div class="menu-compartilhar" id="menu-compartilhar-story" style="display:none;"></div>
  `;

  clearTimeout(storyTimer);
  storyTimer = setTimeout(() => avancarStorySlide(), ehVideoSlide ? 6500 : 5000);
}

// A novidade é de quem está logado? (da própria pessoa ou de uma empresa dela)
function _souDonoDoSlideStory(slide){
  if(!slide || typeof currentUser === 'undefined' || !currentUser) return false;
  if(slide.tipo === 'pessoa') return slide.pessoaUserId === currentUser.id;
  const emp = (typeof entries !== 'undefined' ? entries : []).find(e => e.id === slide.profissionalId);
  return !!(emp && emp.user_id === currentUser.id);
}

// Exclui a novidade que está aberta no visualizador (só quem postou).
// Pela tela pede confirmação; pela voz a confirmação já foi o "sim".
async function excluirStoryDoViewer(jaConfirmado){
  if(!storyEmpresaAtual || !storyEmpresaAtual.slidesFlat) return false;
  const slide = storyEmpresaAtual.slidesFlat[storySlideAtual];
  if(!slide || !_souDonoDoSlideStory(slide)) return false;
  if(!jaConfirmado){
    clearTimeout(storyTimer);
    if(!confirm('Excluir essa novidade agora? Ela some pra todo mundo.')){ storyTimer = setTimeout(() => avancarStorySlide(), 5000); return false; }
  }
  const { error } = await supabaseClient.from('stories').delete().eq('id', slide.storyId);
  if(error){ console.error(error); if(!jaConfirmado) alert('Erro ao excluir. Tenta de novo.'); return false; }
  fecharStoryViewer();
  await loadStories();
  if(slide.profissionalId && typeof renderMinhasNovidades === 'function') renderMinhasNovidades(slide.profissionalId);
  if(typeof renderMinhaNovidadePessoal === 'function') renderMinhaNovidadePessoal();
  return true;
}

function avancarStorySlide(){
  storySlideAtual++;
  if(storySlideAtual >= storyEmpresaAtual.slidesFlat.length){
    // Acabaram as fotos dessa empresa/pessoa — pula pra próxima da fileira automaticamente
    const indiceAtual = storiesOrdemChaves.indexOf(storyChaveAtual);
    const proximaChave = storiesOrdemChaves[indiceAtual + 1];

    if(proximaChave){
      abrirStoryViewer(proximaChave);
    } else {
      fecharStoryViewer();
    }
    return;
  }
  renderStorySlideAtual();
}

function voltarStorySlide(){
  storySlideAtual--;
  if(storySlideAtual < 0){
    // Já está no primeiro slide dessa empresa/pessoa — volta pra anterior da fileira
    const indiceAtual = storiesOrdemChaves.indexOf(storyChaveAtual);
    const chaveAnterior = storiesOrdemChaves[indiceAtual - 1];

    if(chaveAnterior){
      abrirStoryViewer(chaveAnterior);
      storySlideAtual = storyEmpresaAtual.slidesFlat.length - 1;
      renderStorySlideAtual();
    } else {
      storySlideAtual = 0;
      renderStorySlideAtual();
    }
    return;
  }
  renderStorySlideAtual();
}

function toggleMenuCompartilharStory(event){
  event.stopPropagation();
  const menu = document.getElementById('menu-compartilhar-story');
  const jaAberto = menu.style.display === 'block';

  document.querySelectorAll('.menu-compartilhar').forEach(m => { m.style.display = 'none'; });
  clearTimeout(storyTimer);

  if(jaAberto) return;

  const slide = storyEmpresaAtual.slidesFlat[storySlideAtual];
  const link = slide.foto;
  const texto = `Vi essa novidade de ${slide.nome} no GuiaZap!`;
  const linkCodificado = encodeURIComponent(link);
  const textoCodificado = encodeURIComponent(texto);

  menu.innerHTML = `
    <a href="https://wa.me/?text=${textoCodificado}%20${linkCodificado}" target="_blank" class="opcao-rede whatsapp">WhatsApp</a>
    <a href="https://www.facebook.com/sharer/sharer.php?u=${linkCodificado}" target="_blank" class="opcao-rede facebook">Facebook</a>
    <a href="https://twitter.com/intent/tweet?text=${textoCodificado}&url=${linkCodificado}" target="_blank" class="opcao-rede twitter">X (Twitter)</a>
    <a href="https://t.me/share/url?url=${linkCodificado}&text=${textoCodificado}" target="_blank" class="opcao-rede telegram">Telegram</a>
    <button type="button" class="opcao-rede copiar" onclick="copiarLinkStory(event)">Copiar link</button>
  `;
  menu.style.display = 'block';
}

async function copiarLinkStory(event){
  event.stopPropagation();
  const slide = storyEmpresaAtual.slidesFlat[storySlideAtual];
  try{
    await navigator.clipboard.writeText(slide.foto);
    alert('Link copiado!');
  } catch(e){
    prompt('Copie o link abaixo:', slide.foto);
  }
  document.getElementById('menu-compartilhar-story').style.display = 'none';
}

function fecharStoryViewer(){
  if(typeof pararVideosStory === 'function') pararVideosStory();
  clearTimeout(storyTimer);
  document.getElementById('story-viewer').style.display = 'none';
}

async function deleteEntry(id){
  if(!confirm('Excluir este cadastro?')) return;
  const { error } = await supabaseClient.from('profissionais').delete().eq('id', id);
  if(error){ console.error(error); alert('Erro ao excluir.'); return; }
  await loadEntries();
}

function renderContatosExtra(texto){
  if(!texto) return '';
  const linhas = texto.split('\n').map(l => l.trim()).filter(Boolean);
  return linhas.map(linha => {
    const [label, numeroRaw] = linha.split(':');
    if(!numeroRaw) return '';
    const numero = numeroRaw.replace(/\D/g,'');
    if(!numero) return '';
    return `<a class="btn-zap btn-zap-extra" href="https://wa.me/55${numero}?text=${encodeURIComponent('Olá! Vi seu contato no GuiaZap e gostaria de falar com você.')}" target="_blank">${escapeHtml(label.trim())}</a>`;
  }).join('');
}

function starString(rating){
  const full = Math.round(rating);
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}

let visualizacoesContadas = new Set();

function contarVisualizacao(id, isOwner){
  if(isOwner) return; // não conta o dono vendo o próprio cadastro
  if(visualizacoesContadas.has(id)) return; // já contou nessa sessão, não conta de novo
  visualizacoesContadas.add(id);
  supabaseClient.rpc('incrementar_visualizacao', { pid: id }).then(({ error }) => {
    if(error) console.error('erro ao contar visualização', error);
  });
  supabaseClient.from('eventos_analytics').insert({ profissional_id: id, tipo: 'visualizacao' }).then(({ error }) => {
    if(error) console.error('erro ao registrar evento de visualização', error);
  });
}

function registrarCliqueWhatsapp(id){
  supabaseClient.from('eventos_analytics').insert({ profissional_id: id, tipo: 'whatsapp_click' }).catch(e => console.error('erro ao registrar clique whatsapp', e));
}

function usuarioTemCadastroProprio(){
  return !!(currentUser && entries.some(en => en.user_id === currentUser.id));
}

let modoGerenciarAtivo = false;

function verMinhaEmpresa(){
  if(!currentUser){
    const authBox = document.getElementById('auth-form-fields');
    if(authBox.style.display === 'none') toggleAuthForm();
    const msg = document.getElementById('auth-msg');
    if(msg) msg.textContent = '🔑 Faça login pra ver sua empresa';
    return;
  }
  modoGerenciarAtivo = true;
  render();
  document.getElementById('list').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function verBuscaCompleta(){
  modoGerenciarAtivo = false;
  render();
}

// Produtos (versão leve, carregada junto com as empresas) que batem com a
// busca da página inicial — usados pra achar a empresa que vende e pra
// oferecer "ver na Vitrine"
let _cacheBuscaProdutoIndex = { q: null, produtos: [], empresas: new Set() };
function _produtosQueBatemIndex(query){
  if(!query) return [];
  if(_cacheBuscaProdutoIndex.q === query && _cacheBuscaProdutoIndex.n === (produtosParaBuscaPrincipal || []).length) return _cacheBuscaProdutoIndex.produtos;
  const palavras = query.split(/\s+/).filter(w => w.length > 1);
  const produtos = (produtosParaBuscaPrincipal || []).filter(p => {
    const texto = normalizarTexto([p.nome, p.marca, p.categoria, p.categorias_extra].filter(Boolean).join(' '));
    return palavras.length && palavras.every(w => texto.includes(w));
  });
  _cacheBuscaProdutoIndex = { q: query, n: (produtosParaBuscaPrincipal || []).length, produtos, empresas: new Set(produtos.map(p => p.profissional_id)) };
  return produtos;
}
function _empresasComProdutoQueBateIndex(query){
  _produtosQueBatemIndex(query);
  return _cacheBuscaProdutoIndex.q === query ? _cacheBuscaProdutoIndex.empresas : new Set();
}
function _avisoFiltrosLigadosIndex(){
  const ligados = [];
  if(mostrandoSoFavoritos) ligados.push('"Ver só favoritos"');
  if(mostrandoSoSeguindo) ligados.push('"Ver só quem eu sigo"');
  if(typeof filtroPremiumRapidoAtivo !== 'undefined' && filtroPremiumRapidoAtivo) ligados.push('"Premium"');
  if(typeof filtroAbertoAgoraAtivo !== 'undefined' && filtroAbertoAgoraAtivo) ligados.push('"Aberto agora"');
  return ligados;
}
function desligarFiltrosRapidosIndex(){
  if(mostrandoSoFavoritos) toggleFiltroFavoritos();
  if(mostrandoSoSeguindo) toggleFiltroSeguindo();
  render();
}

function render(){
  atualizarBadgeFiltrosAtivos();

  const btnVerMinhaEmpresa = document.getElementById('btn-ver-minha-empresa');
  if(btnVerMinhaEmpresa) btnVerMinhaEmpresa.style.display = usuarioTemCadastroProprio() ? 'inline-block' : 'none';

  const btnSeguindoFiltro = document.getElementById('btn-seguindo-filtro');
  if(btnSeguindoFiltro) btnSeguindoFiltro.style.display = currentUser ? 'block' : 'none';

  renderProdutosDestaque();
  const list = document.getElementById('list');
  const query = normalizarTexto(document.getElementById('search').value);
  const estado = document.getElementById('filter-estado').value;
  const cidade = document.getElementById('gz-localidade-busca').value;
  const bairro = document.getElementById('filter-bairro').value;

  const cidadeBusca = normalizarTexto(cidade);
  const filtered = cadastroCompartilhadoId
    ? entries.filter(e => e.id === cadastroCompartilhadoId && e.status_pagamento === 'ativo')
    : entries
    .filter(e => {
      // "Modo gerenciar" (ver só o próprio cadastro) só liga quando a pessoa
      // clica no botão "Ver minha empresa" — nunca troca sozinho ao logar,
      // pra ela continuar podendo buscar outras empresas/produtos à vontade.
      // No modo normal (não "Ver minha empresa"), mostra os ativos pra
      // todo mundo — MAS também mostra os PRÓPRIOS cadastros da pessoa,
      // mesmo pendentes, senão ela nunca vê o que acabou de cadastrar
      // (a mensagem de "role pra baixo" ficava mentindo, sem aparecer nada).
      return modoGerenciarAtivo ? e.user_id === currentUser.id : (e.status_pagamento === 'ativo' || (currentUser && e.user_id === currentUser.id));
    })
    .filter(e => !mostrandoSoFavoritos || favoritosEmpresas.has(e.id))
    .filter(e => !mostrandoSoSeguindo || seguindoEmpresas.has(e.id))
    .filter(e => !filtroPremiumRapidoAtivo || ehPremiumOuVendas(e.plano))
    .filter(e => !filtroAbertoAgoraAtivo || estaAbertoAgora(e))
    .filter(e => {
      if(!query) return true;
      if(normalizarTexto(e.name).includes(query)) return true;
      if(normalizarTexto(e.cat).includes(query)) return true;
      if(normalizarTexto(e.categorias_extra).includes(query)) return true;
      if(normalizarTexto(e.whatsapp).includes(query)) return true;
      if(normalizarTexto(e.contatos_extra).includes(query)) return true;
      if(normalizarTexto(e.cidade).includes(query)) return true;
      if(normalizarTexto(e.bairro).includes(query)) return true;
      if(normalizarTexto(e.estado).includes(query)) return true;
      // Vende um produto com esse nome/marca/categoria (ex: "bolo" acha a
      // padaria que tem "Bolo de chocolate" na Vitrine)
      if(_empresasComProdutoQueBateIndex(query).has(e.id)) return true;
      return false;
    })
    .filter(e => !estado || e.estado === estado)
    .filter(e => !cidadeBusca || normalizarTexto(e.cidade).includes(cidadeBusca))
    .filter(e => !bairro || e.bairro === bairro)
    .sort((a,b) => {
      // Impulsionamento avulso tem prioridade máxima — acima até do Premium
      const impulsionadoA = a.impulsionado_ate && new Date(a.impulsionado_ate) > new Date() ? 1 : 0;
      const impulsionadoB = b.impulsionado_ate && new Date(b.impulsionado_ate) > new Date() ? 1 : 0;
      if(impulsionadoA !== impulsionadoB) return impulsionadoB - impulsionadoA;

      if(filtroMaisProximosAtivo && minhaLatitude){
        const temDistA = a.latitude != null && a.longitude != null;
        const temDistB = b.latitude != null && b.longitude != null;
        if(temDistA && !temDistB) return -1;
        if(!temDistA && temDistB) return 1;
        if(temDistA && temDistB){
          const distA = calcularDistanciaKm(minhaLatitude, minhaLongitude, a.latitude, a.longitude);
          const distB = calcularDistanciaKm(minhaLatitude, minhaLongitude, b.latitude, b.longitude);
          if(distA !== distB) return distA - distB;
        }
      }
      if(filtroMelhorAvaliadosAtivo){
        const mediaA = mediaDe(a.id).media;
        const mediaB = mediaDe(b.id).media;
        if(mediaA !== mediaB) return mediaB - mediaA;
      }
      const premiumA = ehPremiumOuVendas(a.plano) ? 1 : 0;
      const premiumB = ehPremiumOuVendas(b.plano) ? 1 : 0;
      if(premiumA !== premiumB) return premiumB - premiumA;
      return a.name.localeCompare(b.name, 'pt-BR');
    });

  document.getElementById('count').innerHTML = loaded
    ? (cadastroCompartilhadoId
        ? `Cadastro compartilhado <button type="button" class="link-voltar-busca" onclick="verTodos()">Ver busca completa</button>`
        : modoGerenciarAtivo
          ? `Seus cadastros · <b>${filtered.length} resultado${filtered.length !== 1 ? 's' : ''}</b> <button type="button" class="link-voltar-busca" onclick="verBuscaCompleta()">← Ver busca completa</button>`
          : `Profissionais próximos a você · <b>${filtered.length} resultados</b>`)
    : '';

  if(!loaded){ list.innerHTML = ''; return; }

  const _buscaTxt = document.getElementById('search').value.trim();
  const _prodsBusca = query ? _produtosQueBatemIndex(query) : [];
  const _faixaProdutos = _prodsBusca.length
    ? `<a href="vitrine.html?busca=${encodeURIComponent(_buscaTxt)}" class="faixa-produtos-busca" style="display:block; background:#e6f7ee; color:#0b5e3a; border-radius:12px; padding:12px 14px; margin:8px 0 12px; font-weight:700; text-decoration:none;">🛍️ ${_prodsBusca.length} produto${_prodsBusca.length !== 1 ? 's' : ''} com "${escapeHtml(_buscaTxt)}" na Vitrine — ver →</a>`
    : '';
  const _filtrosLigados = _avisoFiltrosLigadosIndex();
  const _faixaFiltros = _filtrosLigados.length && query
    ? `<div style="background:#fff3cd; color:#7c4a03; border-radius:12px; padding:10px 14px; margin:8px 0; font-size:0.85rem;">⚠️ Filtro ligado: ${_filtrosLigados.join(', ')} — pode estar escondendo resultados. <button type="button" onclick="desligarFiltrosRapidosIndex()" style="background:#7c4a03; color:white; border:none; border-radius:8px; padding:4px 10px; font-weight:700; cursor:pointer; margin-left:4px;">Desligar</button></div>`
    : '';

  if(filtered.length === 0){
    const buscaAtual = document.getElementById('search').value.trim();
    list.innerHTML = _faixaFiltros + _faixaProdutos + (entries.length === 0
      ? '<div class="empty">Ainda não há profissionais cadastrados.<br>Seja o primeiro a cadastrar!</div>'
      : `
        <div class="empty empty-com-cta">
          <div class="empty-icone">🔍</div>
          <p>Nenhum resultado ${buscaAtual ? `pra "<b>${escapeHtml(buscaAtual)}</b>"` : 'com esses filtros'} por aqui ainda.</p>
          <p class="empty-sugestao">Tenta ampliar a busca, trocar o filtro de cidade, ou:</p>
          <a href="pacotes.html" class="btn-cadastro-empty">+ Seja o primeiro a se cadastrar nessa categoria</a>
        </div>
      `);
    return;
  }

  list.innerHTML = _faixaFiltros + _faixaProdutos + filtered.map(e => {
    const isOwner = currentUser && e.user_id === currentUser.id;
    const pendente = e.status_pagamento !== 'ativo';
    const { media, count } = mediaDe(e.id);
    contarVisualizacao(e.id, isOwner);
    return `
    <div class="card-profissional${pendente ? ' card-pendente' : ''}">
      ${isOwner && pendente ? (() => {
        const nomesPlano = { completo: '💳 Pagar Pacote Completo (R$10/mês)', premium: '👑 Pagar Pacote Premium (R$25/mês)', vendas: '💼 Pagar Pacote Vendas (R$40/mês)', entregador: '🛵 Pagar Pacote Corridas e Fretes (R$10/mês)' };
        const corDoPlano = e.plano === 'premium' ? 'background:linear-gradient(90deg, #d4af37, #f4d570, #d4af37); color:#4a3800;' : e.plano === 'vendas' ? 'background:#0f766e; color:white;' : e.plano === 'entregador' ? 'background:#1c1c1c; color:white;' : '';
        const linkDoPlanoEscolhido = e.plano !== 'basico' ? `<a href="${linkDoPlano(e.plano)}" class="link-pagar" style="${corDoPlano}">${nomesPlano[e.plano] || '💳 Pagar assinatura'}</a>` : '';
        return `<div class="badge-pendente">Cadastro inativo — só você vê este cadastro
        ${e.plano !== 'entregador' ? `<button type="button" class="link-pagar" onclick="reativarGratis('${e.id}')">🎁 Ativar Pacote Grátis agora</button>` : ''}
        ${linkDoPlanoEscolhido}
        <div class="cupom-row">
          <input type="text" id="cupom-input-${e.id}" placeholder="Tem um cupom?" class="cupom-input">
          <button type="button" class="btn-cupom" onclick="aplicarCupom('${e.id}')">Aplicar</button>
        </div>
        <span class="cupom-msg" id="cupom-msg-${e.id}"></span>
        <span class="cupom-msg" id="reativar-msg-${e.id}"></span>
        <div class="aviso-espera">⏳ Já pagou? Pode levar até 15 minutos pra ativar sozinho. Não precisa pagar de novo nem criar outro cadastro — só aguardar.</div>
      </div>`;
      })() : ''}
      <img class="avatar" src="${e.foto ? escapeHtml(e.foto) : 'https://api.dicebear.com/7.x/initials/svg?seed=' + encodeURIComponent(e.name)}" alt="${escapeHtml(e.name)}">
      <div class="info">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:6px;">
          <h3>${escapeHtml(e.name)}${e.verificado && ehPremiumOuVendas(e.plano) ? ' <a href="criterios-selo-verificado.html" target="_blank" title="Empresa Verificada e Premium — clique pra entender o que isso significa" class="selo-verificado-premium" style="text-decoration:none;">✅👑 Verificada Premium</a>' : e.verificado ? ' <a href="criterios-selo-verificado.html" target="_blank" title="Empresa verificada pelo GuiaZap — clique pra entender o que isso significa" class="selo-verificado" style="text-decoration:none;">✅ Empresa verificada</a>' : ''}${ehPremiumOuVendas(e.plano) && !e.verificado ? ' <span title="Empresa Premium" class="selo-premium">👑 Premium</span>' : ''}</h3>
          ${e.impulsionado_ate && new Date(e.impulsionado_ate) > new Date() ? '<div class="selo-impulsionado">🚀 Impulsionado — no topo agora</div>' : ''}
          <div class="selo-disponibilidade ${e.status_disponibilidade === 'atendimento' ? 'atendimento' : 'disponivel'}" ${isOwner ? `onclick="toggleStatusDisponibilidade('${e.id}')" style="cursor:pointer;"` : ''}>
            ${e.status_disponibilidade === 'atendimento' ? '🟡 Em atendimento' : '🟢 Disponível agora'}
            ${isOwner ? ' <span class="link-trocar-status">(trocar)</span>' : ''}
          </div>
          ${e.ultimo_login && (Date.now() - new Date(e.ultimo_login).getTime()) < (30 * 24 * 60 * 60 * 1000) ? '<div class="selo-ativo">🟢 Profissional ativo</div>' : ''}
          ${!denunciasPorEmpresa[e.id] ? '<div class="selo-sem-denuncia">✓ Sem denúncias pendentes</div>' : ''}
          ${filtroMaisProximosAtivo && minhaLatitude && e.latitude != null && e.longitude != null ? `<div class="distancia-km">📍 ${calcularDistanciaKm(minhaLatitude, minhaLongitude, e.latitude, e.longitude).toFixed(1)} km de você</div>` : ''}
          ${e.horario_dias && e.horario_abre && e.horario_fecha ? `<div class="selo-horario ${estaAbertoAgora(e) ? 'aberto' : 'fechado'}">${estaAbertoAgora(e) ? '🟢 Aberto agora' : '🔴 Fechado agora'}</div>` : ''}
          ${isOwner && ehPremiumOuVendas(e.plano) ? `
            <div class="contagem-seguidores" onclick="toggleListaSeguidores('${e.id}')">
              👥 ${contagemSeguidoresPorEmpresa[e.id] ?? '...'} seguidor${contagemSeguidoresPorEmpresa[e.id] === 1 ? '' : 'es'}
              <span class="link-ver-lista">(ver lista)</span>
            </div>
            <div class="lista-seguidores" id="lista-seguidores-${e.id}" style="display:none;">
              ${(listaSeguidoresPorEmpresa[e.id] || []).length === 0
                ? '<div class="lista-seguidores-vazio">Nenhum seguidor ainda.</div>'
                : (listaSeguidoresPorEmpresa[e.id] || []).map(s => `
                    <div class="lista-seguidores-item">
                      ${escapeHtml(s.user_nome || s.user_email)}
                      <span class="lista-seguidores-data">desde ${new Date(s.created_at).toLocaleDateString('pt-BR')}</span>
                    </div>
                  `).join('')}
            </div>
          ` : ''}
          <div style="display:flex; align-items:center; gap:4px;">
            <button class="icon-btn-favorito" title="Favoritar" onclick="toggleFavorito('${e.id}', event)">${favoritosEmpresas.has(e.id) ? '❤️' : '🤍'}</button>
            ${!isOwner && ehPremiumOuVendas(e.plano) ? `<button class="btn-seguir${seguindoEmpresas.has(e.id) ? ' seguindo' : ''}" onclick="toggleSeguir('${e.id}', event)">${seguindoEmpresas.has(e.id) ? 'Deixar de seguir' : '+ Seguir'}</button>` : ''}
            ${isOwner ? `<span class="owner-actions">
              <button class="icon-btn" title="Editar" onclick="editEntry('${e.id}')">✎</button>
              <button class="icon-btn" title="Excluir" onclick="deleteEntry('${e.id}')">✕</button>
            </span>` : ''}
          </div>
        </div>
        <div class="categoria">${escapeHtml(e.cat)}${e.categorias_extra ? ' · ' + e.categorias_extra.split('\n').map(c=>escapeHtml(c.trim())).filter(Boolean).join(', ') : ''}</div>
        <div class="local">${escapeHtml(e.cidade)} · ${escapeHtml(e.bairro)}</div>
        <div class="stars">
          ${count > 0 ? `${starString(media)} <span class="num">${media.toFixed(1)}</span> <span class="review-count">(${count} avaliação${count > 1 ? 'ões' : ''})</span>` : '<span class="sem-avaliacao">Ainda sem avaliações</span>'}
          ${jaAvaliou(e.id) ? '<span class="ja-avaliou">Você já avaliou</span>' : `<button type="button" class="link-avaliar" onclick="abrirAvaliacao('${e.id}')">Avaliar</button>`}
          ${count > 0 ? `<button type="button" class="link-avaliar" onclick="toggleVerAvaliacoes('${e.id}')">Ver avaliações</button>` : ''}
        </div>
        <div class="lista-avaliacoes" id="lista-avaliacoes-${e.id}" style="display:none;"></div>
        ${isOwner ? `<div class="stat-visualizacoes">👁️ ${e.visualizacoes || 0} visualizaç${(e.visualizacoes || 0) === 1 ? 'ão' : 'ões'} no total <span id="vistas-hoje-${e.id}" style="color:#888;"></span></div>
        <div class="stat-visualizacoes" id="cliques-whatsapp-${e.id}" style="display:none;"></div>` : ''}
        ${isOwner && !e.localizacao_confirmada_manualmente ? `<div style="background:#fff3cd; border:1px solid #f0c36d; color:#7c4a03; border-radius:8px; padding:8px 10px; margin:8px 0; font-size:0.8rem;">
          📍 ${e.latitude == null ? '<b>Sua empresa está sem localização no mapa.</b> Sem ela o frete das entregas não calcula.' : '<b>A localização da sua empresa foi estimada pelo endereço</b> e pode estar alguns quarteirões (ou até no centro da cidade) longe do lugar certo — o frete usa ela.'}
          <button type="button" class="btn-auth-outline" style="display:block; width:100%; margin-top:6px;" onclick="confirmarLocalizacaoEmpresa('${e.id}')">📍 Marcar a localização certa no mapa</button>
        </div>` : ''}
        ${isOwner ? `<div class="acoes-conta-owner">
          ${!pendente ? `<button type="button" class="link-cancelar" onclick="cancelarAssinatura()">Desativar cadastro</button>` : ''}
          <a href="excluir-conta.html" class="link-cancelar">Excluir conta e dados</a>
        </div>` : ''}
        ${isOwner ? `<button type="button" class="link-ver-denuncias" onclick="toggleDenunciasRecebidas('${e.id}')">🚩 Ver denúncias recebidas</button>
        <div class="denuncias-recebidas-box" id="denuncias-recebidas-${e.id}" style="display:none;"></div>` : ''}
        ${isOwner && !pendente && e.plano !== 'completo' && !ehPremiumOuVendas(e.plano) ? `<a href="${LINK_ASSINATURA_COMPLETO}" class="link-migrar">✨ Migrar para o Pacote Completo (R$10/mês)</a>` : ''}
        ${isOwner && !pendente && !ehPremiumOuVendas(e.plano) ? `<a href="${LINK_ASSINATURA_PREMIUM}" class="link-migrar" style="background:linear-gradient(90deg, #fdf6e3, #f9e9b8); border:1.5px solid #d4af37; color:#4a3800;">👑 Migrar para o Pacote Premium (R$25/mês) — seguidores, mais Stories e prioridade</a>` : ''}
        ${isOwner && !pendente && e.plano !== 'vendas' ? `<a href="${LINK_ASSINATURA_VENDAS}" class="link-migrar" style="background:#0f766e; color:white; border:none;">💼 Migrar para o Pacote Vendas (R$40/mês) — Vitrine, pedidos e atendimento automático</a>` : ''}
        ${isOwner && !pendente && !(e.impulsionado_ate && new Date(e.impulsionado_ate) > new Date()) ? `<a href="${LINK_IMPULSIONAR}" class="link-migrar" style="background:#1c1c1c; color:white; border:none;">🚀 Impulsionar por 24h no topo (R$5,00)</a>` : ''}
        <button type="button" class="btn-opcoes-card" onclick="toggleOpcoesExtra('${e.id}')">⋮ Opções</button>
        <div class="card-acoes-extra" id="opcoes-extra-${e.id}" style="display:none;">
          <button type="button" class="link-compartilhar" onclick="toggleMenuCompartilharCadastro('${e.id}', '${escapeHtml(e.name).replace(/'/g, "\\'")}')">Compartilhar</button>
          <button type="button" class="link-compartilhar" onclick="compartilharNoChat('${window.location.origin}/index.html?p=${e.id}', '${escapeHtml(e.name).replace(/'/g, "\\'")}')">💬 Enviar no chat</button>
          <div class="menu-compartilhar" id="menu-compartilhar-cad-${e.id}" style="display:none;"></div>
          ${isOwner ? `<button type="button" class="link-compartilhar" onclick="mostrarQrCode('${e.id}')">📱 QR Code pra imprimir</button>` : ''}
          <div class="qrcode-box" id="qrcode-box-${e.id}" style="display:none;"></div>
          ${!isOwner ? `<button type="button" class="link-denunciar" onclick="abrirDenuncia('${e.id}')">Denunciar</button>` : ''}
          ${!isOwner ? `<button type="button" class="link-mensagem" onclick="abrirMensagemEmpresa('${e.id}')">💬 Reclamar/Sugerir pra empresa</button>` : ''}
          ${isOwner ? `<button type="button" class="link-ver-denuncias" onclick="toggleMensagensRecebidas('${e.id}')">💬 Ver mensagens recebidas</button>` : ''}
          ${isOwner ? `<a href="chat.html" class="link-ver-denuncias" style="text-decoration:none;">💬 Ver conversas do chat</a>` : ''}
        </div>
        ${isOwner ? `<div class="mensagens-recebidas-box" id="mensagens-recebidas-${e.id}" style="display:none;"></div>` : ''}
        <div class="mensagem-box" id="mensagem-box-${e.id}" style="display:none;">
          <select id="mensagem-tipo-${e.id}" class="review-input">
            <option value="reclamacao">Reclamação</option>
            <option value="sugestao">Sugestão</option>
          </select>
          <textarea id="mensagem-texto-${e.id}" class="review-input" rows="3" placeholder="Escreva sua mensagem para a empresa"></textarea>
          <div class="review-actions">
            <button type="button" class="btn-auth" onclick="enviarMensagemEmpresa('${e.id}')">Enviar</button>
            <span class="review-msg" id="mensagem-msg-${e.id}"></span>
          </div>
        </div>
        <div class="denuncia-box" id="denuncia-box-${e.id}" style="display:none;">
          <select id="denuncia-motivo-${e.id}" class="review-input">
            <option value="">Selecione o motivo</option>
            <option value="Golpe ou fraude suspeita">Golpe ou fraude suspeita</option>
            <option value="Cadastro falso">Cadastro falso</option>
            <option value="Conteudo ofensivo">Conteúdo ofensivo</option>
            <option value="Categoria incorreta">Categoria incorreta</option>
            <option value="Outro">Outro</option>
          </select>
          <textarea id="denuncia-descricao-${e.id}" class="review-input" rows="2" placeholder="Descreva o problema (opcional)"></textarea>
          <div class="review-actions">
            <button type="button" class="btn-auth" onclick="enviarDenuncia('${e.id}')">Enviar denúncia</button>
            <span class="review-msg" id="denuncia-msg-${e.id}"></span>
          </div>
        </div>
        <div class="review-box" id="review-box-${e.id}" style="display:none;">
          <div class="review-stars" id="review-stars-${e.id}">
            ${[1,2,3,4,5].map(n => `<span onclick="selecionarNota('${e.id}', ${n})">☆</span>`).join('')}
          </div>
          <textarea id="review-comentario-${e.id}" placeholder="Comentário (opcional)" class="review-input" rows="2"></textarea>
          <div class="review-actions">
            <button type="button" class="btn-auth" onclick="enviarAvaliacao('${e.id}')">Enviar avaliação</button>
            <span class="review-msg" id="review-msg-${e.id}"></span>
          </div>
        </div>
        <div class="acoes-empresa-coluna">
          <div class="contatos-row">
            ${e.whatsapp ? `<a class="btn-zap" href="https://wa.me/55${escapeHtml((e.whatsapp || '').replace(/\D/g,''))}?text=${encodeURIComponent('Olá! Vi seu contato no GuiaZap e gostaria de falar com você.')}" target="_blank" onclick="registrarCliqueWhatsapp('${e.id}')">Chamar no WhatsApp</a>` : ''}
            ${!isOwner ? `<a href="chat.html?empresa=${e.id}" class="btn-zap" style="background:#6b46c1;">💬 Chat pelo Papo</a>` : ''}
            ${renderContatosExtra(e.contatos_extra)}
          </div>
          <div class="orcamento-bloco">
            <button type="button" class="btn-zap btn-orcamento" onclick="toggleOrcamentoOpcoes('${e.id}')">💰 Pedir orçamento</button>
            <div class="orcamento-opcoes" id="orcamento-opcoes-${e.id}" style="display:none;">
              ${e.whatsapp ? `<a class="btn-zap" href="https://wa.me/55${escapeHtml((e.whatsapp || '').replace(/\D/g,''))}?text=${encodeURIComponent('Olá! Vi seu contato no GuiaZap e gostaria de pedir um orçamento.')}" target="_blank" onclick="registrarCliqueWhatsapp('${e.id}')">📱 Pelo WhatsApp</a>` : ''}
              <a class="btn-zap" style="background:#6b46c1;" href="chat.html?empresa=${e.id}">💬 Pelo Papo</a>
            </div>
          </div>
          ${e.plano === 'vendas' ? `<a href="vitrine.html?empresa=${e.id}" class="link-ver-produtos">🛍️ Ver produtos desta empresa</a>` : ''}
          ${isOwner && (e.plano === 'completo' || ehPremiumOuVendas(e.plano)) ? `<a href="talentos.html" class="link-ver-produtos" style="background:#6b46c1;">🎯 Consultar Banco de Talentos</a>` : ''}
          ${isOwner ? `<button type="button" class="link-ver-produtos" style="background:#e91e63; border:none; cursor:pointer;" onclick="abrirFormStory('${e.id}', '${e.plano}')">📸 Postar novidade (24h)</button>` : ''}
          ${isOwner && (e.plano === 'completo' || ehPremiumOuVendas(e.plano)) ? `<button type="button" class="link-ver-produtos" style="background:#6b46c1; border:none; cursor:pointer;" onclick="abrirFormVideo('${e.id}', '${e.plano}')">🎥 Postar vídeo</button>` : ''}
          ${isOwner && (e.plano === 'completo' || ehPremiumOuVendas(e.plano)) ? `<a href="talentos.html" class="link-ver-produtos" style="background:#6b46c1; text-decoration:none; display:inline-block;">🎯 Banco de Talentos</a>` : ''}
          ${isOwner && e.plano === 'vendas' ? `<button type="button" class="link-ver-produtos" style="background:#0f766e; border:none; cursor:pointer;" onclick="abrirConfigAtendimento('${e.id}')">🤖 Atendimento automático</button>` : ''}
          ${isOwner && e.plano === 'vendas' ? `<button type="button" class="link-ver-produtos" style="background:#1c1c1c; border:none; cursor:pointer;" onclick="abrirGerenciarMotoboys('${e.id}')">🛵 Gerenciar motoboys</button>` : ''}
          ${isOwner && !pendente ? `<button type="button" class="link-ver-produtos" style="background:#a4402f; border:none; cursor:pointer;" onclick="abrirMensagemMassa('${e.id}', '${e.name.replace(/'/g,"\\'")}')">📢 Avisar todos os contatos</button>` : ''}
          ${isOwner && !pendente ? `<button type="button" class="link-ver-produtos" style="background:#b8860b; border:none; cursor:pointer;" onclick="abrirConfigFidelidade('${e.id}')">🎁 Programa de fidelidade</button>` : ''}
          ${isOwner && e.plano === 'entregador' ? `<a href="corridas.html" class="link-ver-produtos" style="background:#1c1c1c; text-decoration:none; display:inline-block;">🛵 Ver minhas corridas (GuiaCorridas)</a>` : ''}
          ${isOwner && e.plano === 'entregador' ? `<a href="corridas.html?instalarApp=1" class="link-ver-produtos" style="background:#0f766e; text-decoration:none; display:inline-block;">📲 Instalar o GuiaCorridas</a>` : ''}
          ${isOwner && e.plano === 'vendas' ? `<button type="button" class="link-ver-produtos" id="btn-mp-conectar-${e.id}" style="background:${e.mpConectado ? '#1a7a3c' : '#0f766e'}; border:none; cursor:pointer;" onclick="conectarMercadoPago('${e.id}')">${e.mpConectado ? '✅ Mercado Pago conectado' : '💳 Conectar Mercado Pago (receber direto)'}</button>` : ''}
          ${isOwner && e.plano === 'vendas' && !e.mpConectado ? `<a href="ajuda-mercadopago.html" class="link-ver-produtos" style="background:none; color:#0f766e; border:1px solid #0f766e; text-decoration:none; display:inline-block;">❓ Como funciona?</a>` : ''}
          ${isOwner && (e.plano === 'completo' || ehPremiumOuVendas(e.plano)) ? `<a href="videos.html" class="link-ver-produtos" style="background:#6b46c1; text-decoration:none;">🎬 Ver seção de Vídeos</a>` : ''}
          ${isOwner && ehPremiumOuVendas(e.plano) ? `<a href="relatorio.html" class="link-ver-produtos" style="background:#0a4a6b;">📊 Ver relatório visual</a>` : ''}
        </div>
        ${isOwner ? `<div class="minhas-novidades" id="minhas-novidades-${e.id}"></div>` : ''}
        ${isOwner && !e.verificado ? `<div id="painel-verificacao-${e.id}"></div>` : ''}
      </div>
    </div>
  `; }).join('');

  entries.filter(e => e.user_id === (currentUser && currentUser.id)).forEach(e => renderMinhasNovidades(e.id));
  entries.filter(e => e.user_id === (currentUser && currentUser.id) && !e.verificado).forEach(e => renderPainelVerificacao(e.id));
  renderStoriesLinha();
  carregarVisualizacoesHoje();
}

async function carregarVisualizacoesHoje(){
  const meusCadastros = entries.filter(e => currentUser && e.user_id === currentUser.id);
  if(meusCadastros.length === 0) return;

  const inicioHoje = new Date();
  inicioHoje.setHours(0, 0, 0, 0);
  const trintaDiasAtras = new Date();
  trintaDiasAtras.setDate(trintaDiasAtras.getDate() - 30);

  for(const e of meusCadastros){
    const el = document.getElementById('vistas-hoje-' + e.id);
    if(el){
      try{
        const { count } = await supabaseClient
          .from('eventos_analytics')
          .select('id', { count: 'exact', head: true })
          .eq('profissional_id', e.id)
          .eq('tipo', 'visualizacao')
          .gte('created_at', inicioHoje.toISOString());
        if(count > 0) el.textContent = `— 👀 ${count} hoje`;
      } catch(err){ /* silencioso, é só um detalhe a mais */ }
    }

    // Visão básica de cliques no WhatsApp (últimos 30 dias) — pra TODO
    // mundo ter alguma noção de interesse, não só quem tem Premium (que
    // tem o relatório visual completo com gráfico e taxa de conversão)
    const elCliques = document.getElementById('cliques-whatsapp-' + e.id);
    if(elCliques){
      try{
        const { count: totalViews } = await supabaseClient.from('eventos_analytics').select('id', { count: 'exact', head: true }).eq('profissional_id', e.id).eq('tipo', 'visualizacao').gte('created_at', trintaDiasAtras.toISOString());
        const { count: totalCliques } = await supabaseClient.from('eventos_analytics').select('id', { count: 'exact', head: true }).eq('profissional_id', e.id).eq('tipo', 'whatsapp_click').gte('created_at', trintaDiasAtras.toISOString());
        if((totalViews || 0) > 0 || (totalCliques || 0) > 0){
          elCliques.textContent = `💬 ${totalCliques || 0} clique${(totalCliques || 0) === 1 ? '' : 's'} no WhatsApp nos últimos 30 dias`;
          elCliques.style.display = 'block';
        }
      } catch(err){ /* silencioso */ }
    }
  }
}

function validarCPF(cpf){
  cpf = (cpf || '').replace(/\D/g, '');
  if(cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  let soma = 0;
  for(let i = 0; i < 9; i++) soma += parseInt(cpf[i]) * (10 - i);
  let resto = (soma * 10) % 11;
  if(resto === 10 || resto === 11) resto = 0;
  if(resto !== parseInt(cpf[9])) return false;

  soma = 0;
  for(let i = 0; i < 10; i++) soma += parseInt(cpf[i]) * (11 - i);
  resto = (soma * 10) % 11;
  if(resto === 10 || resto === 11) resto = 0;
  if(resto !== parseInt(cpf[10])) return false;

  return true;
}

function validarCNPJ(cnpj){
  cnpj = (cnpj || '').replace(/\D/g, '');
  if(cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;

  let tamanho = cnpj.length - 2;
  let numeros = cnpj.substring(0, tamanho);
  const digitos = cnpj.substring(tamanho);
  let soma = 0;
  let pos = tamanho - 7;
  for(let i = tamanho; i >= 1; i--){
    soma += numeros.charAt(tamanho - i) * pos--;
    if(pos < 2) pos = 9;
  }
  let resultado = soma % 11 < 2 ? 0 : 11 - (soma % 11);
  if(resultado !== parseInt(digitos.charAt(0))) return false;

  tamanho = tamanho + 1;
  numeros = cnpj.substring(0, tamanho);
  soma = 0;
  pos = tamanho - 7;
  for(let i = tamanho; i >= 1; i--){
    soma += numeros.charAt(tamanho - i) * pos--;
    if(pos < 2) pos = 9;
  }
  resultado = soma % 11 < 2 ? 0 : 11 - (soma % 11);
  if(resultado !== parseInt(digitos.charAt(1))) return false;

  return true;
}

function mascaraCep(event){
  let v = event.target.value.replace(/\D/g, '').slice(0, 8);
  if(v.length > 5) v = v.slice(0, 5) + '-' + v.slice(5);
  event.target.value = v;
}

function mascaraDocumento(event){
  let v = event.target.value.replace(/\D/g, '').slice(0, 14);
  if(v.length <= 11){
    // CPF: 000.000.000-00
    v = v.replace(/(\d{3})(\d)/, '$1.$2')
         .replace(/(\d{3})(\d)/, '$1.$2')
         .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  } else {
    // CNPJ: 00.000.000/0000-00
    v = v.replace(/(\d{2})(\d)/, '$1.$2')
         .replace(/(\d{3})(\d)/, '$1.$2')
         .replace(/(\d{3})(\d)/, '$1/$2')
         .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
  }
  event.target.value = v;
}

async function conferirDocumentoAoSair(){
  const digitos = document.getElementById('f-documento').value.replace(/\D/g, '');
  const msg = document.getElementById('f-documento-msg');
  if(!digitos) { msg.textContent = ''; return; }

  if(digitos.length === 11){
    msg.textContent = validarCPF(digitos) ? '✓ CPF válido' : '⚠️ Esse CPF não é válido';
    msg.style.color = validarCPF(digitos) ? 'var(--verde-escuro)' : '#a4402f';
    return;
  }

  if(digitos.length === 14){
    if(!validarCNPJ(digitos)){
      msg.textContent = '⚠️ Esse CNPJ não é válido';
      msg.style.color = '#a4402f';
      return;
    }

    // Válido matematicamente — confere agora se existe DE VERDADE na
    // Receita Federal (consulta gratuita e pública)
    msg.textContent = '🔍 Conferindo na Receita Federal...';
    msg.style.color = '#888';
    try{
      const resp = await fetch(`/.netlify/functions/verificar-cnpj-real?cnpj=${digitos}`, { headers: await cabecalhoLoginCnpj() });
      const data = await resp.json();

      if(data.encontrado === false){
        msg.textContent = '⚠️ Esse CNPJ não foi encontrado na Receita Federal — confira se digitou certo';
        msg.style.color = '#a4402f';
      } else if(data.encontrado === true){
        if(data.ativo){
          msg.textContent = `✓ CNPJ ativo na Receita Federal — ${data.razaoSocial || ''}`;
          msg.style.color = 'var(--verde-escuro)';
        } else {
          msg.textContent = `⚠️ CNPJ encontrado, mas está com situação "${data.situacao}" (não ativo)`;
          msg.style.color = '#a4402f';
        }
      } else {
        // Consulta indisponível no momento — não bloqueia o cadastro, só avisa
        msg.textContent = '✓ CNPJ válido (não foi possível confirmar na Receita agora, mas o cadastro pode continuar)';
        msg.style.color = 'var(--verde-escuro)';
      }
    } catch(e){
      msg.textContent = '✓ CNPJ válido';
      msg.style.color = 'var(--verde-escuro)';
    }
    return;
  }

  msg.textContent = '⚠️ Digite um CPF (11 números) ou CNPJ (14 números)';
  msg.style.color = '#a4402f';
}

function normalizarTexto(str){
  return (str || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function escapeHtml(str){
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

// Truque contra o Chrome insistir em sugerir contas Google no campo de busca:
// deixa "somente leitura" até a pessoa clicar, só então libera pra digitar.
(function(){
  const campoBusca = document.getElementById('search');
  if(campoBusca){
    campoBusca.setAttribute('readonly', 'readonly');
    campoBusca.addEventListener('focus', function(){
      this.removeAttribute('readonly');
    });
  }
})();

function mostrarWelcomeGateSeNecessario(){
  if(localStorage.getItem('jaVisitouGuiaZap') === '1'){
    // Pessoa que já visitou antes (não vê o aviso de boas-vindas de novo)
    // ainda pode nunca ter visto o tutorial — mostra pra ela também,
    // só que sem a pausa de precisar fechar o aviso primeiro.
    mostrarTutorialSeNecessario();
    return;
  }
  if(localStorage.getItem('abrirCadastroPapoAoCarregar') === '1') return;
  document.getElementById('welcome-gate').style.display = 'flex';
}

function fecharWelcomeGate(){
  localStorage.setItem('jaVisitouGuiaZap', '1');
  document.getElementById('welcome-gate').style.display = 'none';
  mostrarTutorialSeNecessario();
}

function pularWelcomeGate(){
  fecharWelcomeGate();
}

// ---------- TUTORIAL DE PRIMEIRO ACESSO ----------

const _SLIDES_TUTORIAL = [
  { icone: '🔍', titulo: 'Busque qualquer coisa', texto: 'Digite o que você precisa (tipo "dentista" ou "eletricista") e veja quem está perto de você — ou use o 🎙️ pra buscar falando.' },
  { icone: '🛍️', titulo: 'Compre na Vitrine', texto: 'Empresas cadastradas vendem produtos direto pelo site. Adicione ao carrinho e finalize o pedido pelo Papo, sem sair do GuiaZap.' },
  { icone: '💬', titulo: 'Converse pelo Papo', texto: 'Fale com qualquer empresa direto pelo chat do GuiaZap — com áudio, chamada de vídeo, e tudo sem precisar de número de telefone.' },
  { icone: '🎙️', titulo: 'Use a voz o tempo todo', texto: 'Quase todo o site funciona de mãos livres — busque, compre e navegue só falando. Ótimo pra quem não pode digitar ou tocar na tela.' },
  { icone: '🏪', titulo: 'Tem uma empresa?', texto: 'Cadastre grátis e apareça pras pessoas da sua região. Toque em "Cadastrar minha empresa" quando quiser começar.' }
];
let _slideTutorialAtual = 0;

function mostrarTutorialSeNecessario(){
  if(localStorage.getItem('jaViuTutorialGuiaZap') === '1') return;
  _slideTutorialAtual = 0;
  _renderSlideTutorial();
  document.getElementById('tutorial-primeiro-acesso').style.display = 'flex';
}

function _renderSlideTutorial(){
  const slide = _SLIDES_TUTORIAL[_slideTutorialAtual];
  document.getElementById('tutorial-icone').textContent = slide.icone;
  document.getElementById('tutorial-titulo').textContent = slide.titulo;
  document.getElementById('tutorial-texto').textContent = slide.texto;
  document.getElementById('tutorial-pontos').innerHTML = _SLIDES_TUTORIAL.map((s, i) =>
    `<span style="width:8px; height:8px; border-radius:50%; display:inline-block; margin:0 3px; background:${i === _slideTutorialAtual ? 'var(--verde-escuro)' : '#ddd'};"></span>`
  ).join('');
  document.getElementById('tutorial-btn-proximo').textContent = _slideTutorialAtual === _SLIDES_TUTORIAL.length - 1 ? 'Vamos lá!' : 'Próximo';
}

function tutorialProximo(){
  if(_slideTutorialAtual < _SLIDES_TUTORIAL.length - 1){
    _slideTutorialAtual++;
    _renderSlideTutorial();
  } else {
    fecharTutorial();
  }
}

function fecharTutorial(){
  localStorage.setItem('jaViuTutorialGuiaZap', '1');
  document.getElementById('tutorial-primeiro-acesso').style.display = 'none';
}

async function welcomeSignIn(){
  const email = document.getElementById('welcome-email').value.trim();
  const senha = document.getElementById('welcome-password').value;
  const msg = document.getElementById('welcome-msg');
  if(!email || !senha){ msg.textContent = 'preencha e-mail e senha'; return; }

  msg.textContent = 'entrando...';
  const { error } = await supabaseClient.auth.signInWithPassword({ email, password: senha });
  if(error){ msg.textContent = error.message; return; }

  fecharWelcomeGate();
}

async function welcomeSignUp(){
  const nome = document.getElementById('welcome-nome').value.trim();
  const email = document.getElementById('welcome-email').value.trim();
  const senha = document.getElementById('welcome-password').value;
  const msg = document.getElementById('welcome-msg');
  if(!nome || !email || !senha){ msg.textContent = 'preencha nome, e-mail e senha'; return; }
  if(!document.getElementById('welcome-aceite-termos').checked){ msg.textContent = 'você precisa aceitar os Termos de Uso pra continuar'; return; }

  msg.textContent = 'criando conta...';
  const { error } = await supabaseClient.auth.signUp({ email, password: senha, options: { data: { nome } } });
  if(error){ msg.textContent = error.message; return; }

  msg.textContent = 'conta criada! verifique seu e-mail se for solicitado.';
  msg.style.color = 'var(--verde-escuro)';
  setTimeout(fecharWelcomeGate, 2000);
}

if(initSupabase()){
  initAuth();
  loadEntries();
  loadStories();
  loadVideosDestaque();
  loadContadorPlataforma();
  loadDenunciasPorEmpresa();
  mostrarWelcomeGateSeNecessario();

  // Garantia extra: se por algum motivo de timing o sino de notificações
  // não tiver iniciado logo de cara, tenta de novo depois de alguns segundos
  setTimeout(tentarIniciarNotificacoes, 3000);
}

if(localStorage.getItem('retomarModoVozAoCarregar') === '1' || (typeof modoVozPermanenteAtivo === 'function' && modoVozPermanenteAtivo())){
  window._vozRetomadaAoCarregarIndex = true;
  localStorage.removeItem('retomarModoVozAoCarregar');
  setTimeout(() => iniciarModoVozIndex(true), 1500); // espera um pouco mais, pra dar tempo de carregar a lista de empresas
}

// Igual na Vitrine: se o modo somente voz estava ativo antes de recarregar,
// o bloqueio precisa continuar valendo — senão bastaria recarregar a
// página pra escapar da trava
// (roda num setTimeout de 0 pra esperar o script inteiro terminar de
// carregar antes — as variáveis usadas aqui só são declaradas mais adiante
// no arquivo, e ler elas cedo demais quebrava a página inteira quando essa
// condição batia "modo_somente_voz_ativo_index" === '1')
setTimeout(() => {
  if(typeof modoSomenteVozSalvo === 'function' ? modoSomenteVozSalvo() : localStorage.getItem('modo_somente_voz_ativo_index') === '1'){
    _modoSomenteVozAtivoIndex = true;
    document.getElementById('overlay-modo-somente-voz-index').style.display = 'block';
    if(!_vozIndexAtiva){
      // Ativa DIRETO, sem esperar a pessoa falar "ativar" primeiro — no
      // modo somente voz o toque já está bloqueado, então ficar esperando
      // por uma palavra que a pessoa não sabe que precisa dizer a deixaria
      // travada sem nenhum jeito de interagir.
      setTimeout(() => iniciarModoVozIndex(false), 1500);
    }
  }
}, 0);

localStorage.removeItem('historico_busca'); // remove o histórico de buscas antigo, já que a funcionalidade foi retirada

if('serviceWorker' in navigator){
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(err => console.error('erro ao registrar service worker', err));
  });
}

// ---------- INSTALAÇÃO DO APP (PWA) ----------

let promptInstalacaoPWA = null;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  promptInstalacaoPWA = event;
  const btn = document.getElementById('btn-instalar-pwa');
  if(btn) btn.style.display = 'block';
});

async function instalarPWA(){
  if(!promptInstalacaoPWA) return;
  promptInstalacaoPWA.prompt();
  const { outcome } = await promptInstalacaoPWA.userChoice;
  if(outcome === 'accepted'){
    document.getElementById('btn-instalar-pwa').style.display = 'none';
  }
  promptInstalacaoPWA = null;
}

window.addEventListener('appinstalled', () => {
  const btn = document.getElementById('btn-instalar-pwa');
  if(btn) btn.style.display = 'none';
});

// ---------- NOTIFICAÇÕES PUSH ----------

const VAPID_PUBLIC_KEY = 'BGuNuGRR8zQZL0ZUeJo4y-zeiGItjWzLelApvMPh-F5Sj2wkcmZWcjHKF3RO6fkLCrh1Pmt0HIu4oPzFLz_41fg';

function urlBase64ToUint8Array(base64String){
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for(let i = 0; i < rawData.length; ++i){
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function atualizarVisibilidadeBotaoPush(){
  const btn = document.getElementById('btn-ativar-push');
  if(!btn) return;
  const suportado = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  // Agora fica dentro do painel do sino (um sino só) — o botão separado some
  window.notifPushConfig = {
    suportado: () => suportado && !!currentUser,
    ativo: () => typeof Notification !== 'undefined' && Notification.permission === 'granted',
    ativar: ativarNotificacoesPush
  };
  btn.style.display = 'none';
  return;
  btn.textContent = Notification.permission === 'granted' ? '🔔' : '🛎️';
  btn.title = Notification.permission === 'granted'
    ? 'Notificações ativadas (toque pra verificar/reativar)'
    : 'Ativar notificações (essencial pra receber chamadas e mensagens do Papo)';

  // Move o botão pro topo, do lado do sino amarelo, assim que essa linha existir
  const linhaTopo = document.getElementById('notif-linha-topo');
  if(linhaTopo && btn.parentElement !== linhaTopo){
    linhaTopo.insertBefore(btn, linhaTopo.firstChild);
  }
}

async function ativarNotificacoesPush(){
  if(!('serviceWorker' in navigator) || !('PushManager' in window)){
    alert('Seu navegador não suporta notificações push.');
    return;
  }
  if(!currentUser){
    alert('Faça login pra ativar notificações.');
    return;
  }

  const permissao = await Notification.requestPermission();
  if(permissao !== 'granted'){
    alert('Você precisa permitir notificações pra ativar esse recurso.');
    return;
  }

  try{
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if(!subscription){
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
    }

    const subJson = subscription.toJSON();

    const { data: existente } = await supabaseClient.from('push_subscriptions').select('id').eq('endpoint', subJson.endpoint).maybeSingle();
    if(existente){
      await supabaseClient.from('push_subscriptions').update({ user_id: currentUser.id, p256dh: subJson.keys.p256dh, auth: subJson.keys.auth }).eq('endpoint', subJson.endpoint);
    } else {
      await supabaseClient.from('push_subscriptions').insert({ user_id: currentUser.id, endpoint: subJson.endpoint, p256dh: subJson.keys.p256dh, auth: subJson.keys.auth });
    }

    alert('🔔 Notificações ativadas! Agora você vai receber avisos de chamadas e mensagens do Papo, vagas novas e novidades de quem você segue — mesmo com o site fechado.');
    atualizarVisibilidadeBotaoPush();
  } catch(e){
    console.error(e);
    alert('Erro ao ativar notificações. Tente de novo.');
  }
}

// ---------- MODO VOZ (MÃOS LIVRES) NA PÁGINA PRINCIPAL ----------
// Igual ao motor de voz da Vitrine, adaptado pra busca de empresas — não
// exige login, já que buscar é uma ação pública.

let _vozIndexReconhecimento = null;
let _vozIndexAtiva = false;
let _ultimoTextoFaladoIndex = '';
  window._vozIndexAtiva = false;
let _vozIndexFalando = false;
const _vozIndexSynth = window.speechSynthesis;

function toggleModoVozIndex(){
  if(_vozIndexAtiva){
    pararModoVozIndex();
  } else {
    iniciarModoVozIndex();
  }
}

let _vozIndexUltimoSinalDeVida = 0;
let _vozIndexVigia = null;
let _vozIndexTentativasReconexao = 0;

function iniciarModoVozIndex(retomandoAutomaticamente){
  if(typeof modoSomenteVozSalvo === 'function' && modoSomenteVozSalvo()){
    _modoSomenteVozAtivoIndex = true;
    const ov = document.getElementById('overlay-modo-somente-voz-index');
    if(ov) ov.style.display = 'block';
    retomandoAutomaticamente = false;
  }
  const SpeechRecognitionApi = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SpeechRecognitionApi){
    alert('Seu navegador não suporta comando de voz. Tenta pelo Chrome no Android.');
    return;
  }

  _vozIndexAtiva = true;
  window._vozIndexAtiva = true;
  if(typeof ativarModoVozPermanente === 'function') ativarModoVozPermanente();

  // Fecha o aviso de boas-vindas se estiver aberto — ele cobre a tela
  // inteira e travaria qualquer clique depois, mesmo com o modo voz já
  // ativado (importante pra quem é cego: sem isso ficaria preso mesmo
  // conseguindo ligar a voz, porque o resto da tela continuaria bloqueada)
  const welcomeGateAberto = document.getElementById('welcome-gate');
  if(welcomeGateAberto && welcomeGateAberto.style.display !== 'none' && typeof fecharWelcomeGate === 'function'){
    fecharWelcomeGate();
  }

  // Sempre começa do zero — sem isso, o resultado de uma busca por nome de
  // uma ativação anterior podia "vazar" pra próxima e confundir o que a
  // pessoa acabou de pedir agora
  _estadoPessoaIndexVoz = null;
  _estadoDesambiguacaoIndex = null;
  document.getElementById('btn-modo-voz-index').style.background = '#a4402f';
  document.getElementById('btn-modo-voz-index').setAttribute('aria-label', 'Desativar modo voz');
  document.getElementById('painel-modo-voz-index').style.display = 'block';
  _aguardandoAtivacaoIndex = !!retomandoAutomaticamente;
  _vozIndexTentativasReconexao = 0;

  _criarReconhecimentoIndex(SpeechRecognitionApi);
  _iniciarVigiaVozIndex(SpeechRecognitionApi);
  if(typeof iniciarBiometriaSeConfigurada === 'function') iniciarBiometriaSeConfigurada();

  if(_aguardandoAtivacaoIndex){
    falarVozIndex('Modo voz em espera. Fala "ativar" pra começar.');
  } else {
    if(_cadastroNovoAbertoSemVozIndex()) _comecarCadastroVozNoFormularioAbertoIndex();
    else falarVozIndex('Modo voz ativado. Fala o que você procura, tipo "dentista" ou "barbeiro perto de mim".');
  }
}

function _criarReconhecimentoIndex(SpeechRecognitionApi){
  _vozIndexReconhecimento = new SpeechRecognitionApi();
  _vozIndexReconhecimento.lang = 'pt-BR';
  _vozIndexReconhecimento.continuous = true;
  _vozIndexReconhecimento.interimResults = false;
  // Pede até 4 versões do que foi ouvido e escolhe a que mais combina com
  // os nomes das empresas e os comandos (ver melhorTranscricaoVoz)
  _vozIndexReconhecimento.maxAlternatives = 4;

  _vozIndexReconhecimento.onstart = () => {
    _vozIndexUltimoSinalDeVida = Date.now();
    _vozIndexTentativasReconexao = 0;
  };

  _vozIndexReconhecimento.onresult = (event) => {
    _vozIndexUltimoSinalDeVida = Date.now();
    if(!_vozIndexAtiva) return;
    const _resultadoIndex = event.results[event.results.length - 1];
    // Falando a senha: usa o que foi ouvido do jeito que veio (sem "corrigir"
    // pra nome de empresa) e não mostra na tela
    // Falando o PIN pra destravar o modo somente voz também: usa o que veio
    // do jeito que veio (antes era "corrigido" pra nome de empresa e os
    // números se perdiam) e esconde na tela
    const falandoSenha = (typeof _aguardandoPinParaDestravarIndex !== 'undefined' && _aguardandoPinParaDestravarIndex)
      || (typeof _estadoSenhaVozIndex !== 'undefined' && _estadoSenhaVozIndex && _estadoSenhaVozIndex.etapa !== 'soletrar')
      || (typeof _estadoLoginVozIndex !== 'undefined' && _estadoLoginVozIndex && (_estadoLoginVozIndex.etapa === 'senha' || _estadoLoginVozIndex.etapa === 'pin'));
    const falandoEmail = typeof _estadoLoginVozIndex !== 'undefined' && _estadoLoginVozIndex && /email/.test(_estadoLoginVozIndex.etapa);
    const transcricao = (falandoSenha || falandoEmail) ? _resultadoIndex[0].transcript.trim() : (typeof melhorTranscricaoVoz === 'function')
      ? melhorTranscricaoVoz(_resultadoIndex, (entries || []).map(e => e.name).concat((produtosParaBuscaPrincipal || []).map(p => p && p.nome).filter(Boolean)))
      : _resultadoIndex[0].transcript.trim();
    document.getElementById('voz-index-transcricao').textContent = falandoSenha ? '🔒 (senha escondida)' : '🗣️ "' + transcricao + '"';

    if(_aguardandoAtivacaoIndex){
      const textoNorm = normalizarTexto(transcricao);
      if(textoNorm.includes('ativar') || textoNorm.includes('guiazap')){
        _aguardandoAtivacaoIndex = false;
        if(_cadastroNovoAbertoSemVozIndex()) _comecarCadastroVozNoFormularioAbertoIndex();
        else falarVozIndex('Modo voz ativado. Fala o que você procura.');
      } else {
        falarVozIndex('Fala "ativar" pra começar.');
      }
      return; // ignora qualquer outra fala enquanto está em espera
    }

    processarComandoVozIndex(transcricao);
  };

  _vozIndexReconhecimento.onend = () => {
    _vozIndexUltimoSinalDeVida = Date.now();
    if(_vozIndexAtiva){
      setTimeout(() => { try{ _vozIndexReconhecimento.start(); } catch(e){
        console.warn('não deu pra reiniciar o reconhecimento de voz do Index, o vigia vai tentar recriar', e);
      } }, 250);
    }
  };

  _vozIndexReconhecimento.onerror = (event) => {
    if(event.error === 'not-allowed'){
      falarVozIndex('Preciso de permissão pra usar o microfone. Se você já permitiu antes e continua aparecendo, verifica as permissões do aplicativo nas configurações do celular.');
      pararModoVozIndex();
      return;
    }
    _vozIndexUltimoSinalDeVida = Date.now();
    if(_vozIndexAtiva){
      setTimeout(() => { try{ _vozIndexReconhecimento.start(); } catch(e){} }, 300);
    }
  };

  try{ _vozIndexReconhecimento.start(); } catch(e){}
  _vozIndexUltimoSinalDeVida = Date.now();
}

// Confere de tempos em tempos se o reconhecimento ainda está "vivo" — se
// ficar muito tempo sem nenhum sinal, o microfone travou silenciosamente e
// precisa ser recriado do zero
function _iniciarVigiaVozIndex(SpeechRecognitionApi){
  clearInterval(_vozIndexVigia);
  _vozIndexVigia = setInterval(() => {
    if(!_vozIndexAtiva){ clearInterval(_vozIndexVigia); return; }
    if(_vozIndexFalando) return; // durante a fala é normal não ter sinal de vida

    const semSinalHa = Date.now() - _vozIndexUltimoSinalDeVida;
    if(semSinalHa > 8000){
      _vozIndexTentativasReconexao++;
      console.warn('modo voz do Index parece ter travado, recriando (tentativa ' + _vozIndexTentativasReconexao + ')');
      try{ _vozIndexReconhecimento.onend = null; _vozIndexReconhecimento.onerror = null; _vozIndexReconhecimento.stop(); } catch(e){}
      _criarReconhecimentoIndex(SpeechRecognitionApi);

      if(_vozIndexTentativasReconexao === 2){
        falarVozIndex('O microfone parou de responder. Reconectando...');
      }
    }
  }, 4000);
}

let _aguardandoAtivacaoIndex = false;

function pararModoVozIndex(){
  _vozIndexAtiva = false;
  if(typeof desativarModoVozPermanente === 'function') desativarModoVozPermanente();
  clearInterval(_vozIndexVigia);
  if(typeof pararBiometriaSeAtiva === 'function') pararBiometriaSeAtiva();
  if(_vozIndexReconhecimento){
    _vozIndexReconhecimento.onresult = null;
    _vozIndexReconhecimento.onend = null;
    _vozIndexReconhecimento.onerror = null;
    try{ _vozIndexReconhecimento.abort(); } catch(e){}
    _vozIndexReconhecimento = null;
  }
  _vozIndexSynth.cancel();
  document.getElementById('btn-modo-voz-index').style.background = '#6b46c1';
  document.getElementById('btn-modo-voz-index').setAttribute('aria-label', 'Ativar modo voz, buscar empresas sem tocar na tela');
  document.getElementById('painel-modo-voz-index').style.display = 'none';

  // Segurança: solta o bloqueio de toque sozinho se a escuta parar, pra
  // nunca deixar a pessoa travada sem toque E sem voz funcionando
  // (só solta nessa tela; a escolha continua salva e volta com a voz)
  if(_modoSomenteVozAtivoIndex){
    _modoSomenteVozAtivoIndex = false;
    _aguardandoPinParaDestravarIndex = false;
    document.getElementById('overlay-modo-somente-voz-index').style.display = 'none';
  }
}

function falarVozIndex(texto){
  _ultimoTextoFaladoIndex = texto;
  _vozIndexFalando = true;
  _vozIndexSynth.cancel();

  document.getElementById('voz-index-status').textContent = '🔊 ' + texto;
  document.getElementById('voz-index-indicador').style.background = '#4fc3a1';

  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  fala.rate = 1;

  fala.onend = () => {
    document.getElementById('voz-index-indicador').style.background = '#6b46c1';
    document.getElementById('voz-index-status').textContent = '🎙️ Pode falar';
    _vozIndexFalando = false;
    if(_vozIndexAtiva){
      try{ _vozIndexReconhecimento.start(); } catch(e){}
    }
  };

  _vozIndexSynth.speak(fala)
  setTimeout(() => {
    _vozIndexFalando = false;
    if(typeof _vozIndexReconhecimento !== 'undefined' && _vozIndexReconhecimento){
      try{ _vozIndexReconhecimento.start(); } catch(e){}
    }
  }, Math.max(6000, (texto || '').length * 90));;
}

let _modoSomenteVozAtivoIndex = false;
let _aguardandoPinParaDestravarIndex = false;

// ---------- CADASTRO DE EMPRESA POR VOZ ----------

let _estadoCadastroVoz = null;
// formato: { etapa: 'nome' | 'documento' | 'categoria' | 'cep' | 'estado' | 'cidade' | 'bairro' | 'whatsapp' | 'confirmar' }

// Formulário de cadastro de empresa NOVA aberto na tela (pelo toque) e o
// cadastro por voz ainda não começou? Então a fala é pra preencher ele,
// não pra buscar — antes o modo voz dizia "fala o que você procura" e
// ignorava o formulário aberto.
function _cadastroNovoAbertoSemVozIndex(){
  const form = document.getElementById('cadastro-form');
  if(!form || !form.classList.contains('open')) return false;
  if(_estadoCadastroVoz) return false;
  const editId = document.getElementById('edit-id');
  return !(editId && editId.value);
}
function _comecarCadastroVozNoFormularioAbertoIndex(){
  _estadoCadastroVoz = { etapa: 'nome' };
  falarVozIndex('Vi que o cadastro de empresa está aberto. Vamos preencher por voz. Qual o nome da empresa? Se preferir digitar, fala "parar".');
}

function iniciarCadastroPorVoz(){
  if(!currentUser){
    falarVozIndex('Você precisa estar logado pra cadastrar uma empresa. Faz login primeiro, com a tela normal.');
    return;
  }
  openForm();
  _estadoCadastroVoz = { etapa: 'nome' };
  falarVozIndex('Vamos cadastrar sua empresa por voz. Qual o nome dela?');
}

// Números ditados em pedaços: o celular corta a fala a cada pausa ("6 0 9
// 0 6" ... "4 5 1..."), e antes cada pedaço era conferido sozinho ("Entendi
// 5 números, mas CPF tem 11") — e enquanto o app falava isso, o microfone
// parava e perdia o resto. Agora os pedaços vão se JUNTANDO em silêncio;
// só fala alguma coisa quando completa, ou depois de uma pausa longa.
function _acumularDigitosIndex(estado, chave, transcricao){
  const tn = normalizarTexto(transcricao);
  if(/\b(apagar|apaga|errei|errado|comecar de novo|limpar|limpa)\b/.test(tn)){ estado[chave] = ''; return { apagou: true, digitos: '' }; }
  const novos = extrairDigitosDaFalaIndex(transcricao);
  estado[chave] = (estado[chave] || '') + novos;
  return { digitos: estado[chave], novos };
}

function _esperarMaisDigitosIndex(estado, etapa, chave, aoParar){
  clearTimeout(estado.timerDigitos);
  estado.timerDigitos = setTimeout(() => {
    if(_estadoCadastroVoz !== estado || estado.etapa !== etapa) return;
    const x = estado[chave] || '';
    if(x) aoParar(x);
  }, 4500);
}

async function processarEtapaCadastroVoz(transcricao){
  const estado = _estadoCadastroVoz;

  // Sair do cadastro por voz a qualquer momento (o que já foi preenchido
  // fica na tela, dá pra terminar digitando)
  const _tSair = normalizarTexto(transcricao).trim();
  if(['parar', 'cancelar', 'sair', 'vou digitar', 'prefiro digitar', 'quero digitar'].includes(_tSair)
     || _tSair.includes('parar o cadastro') || _tSair.includes('cancelar o cadastro') || _tSair.includes('nao quero mais')){
    _estadoCadastroVoz = null;
    falarVozIndex('Tudo bem, parei o cadastro por voz. O que já foi preenchido ficou na tela, pode terminar digitando.');
    return;
  }

  // Pedido de ir pra outra página no meio do cadastro ("meu lar", "ir pra
  // vitrine"): antes virava resposta da etapa ("Entendi 0 números, mas CPF
  // tem 11..."). Nas etapas de números (sem nenhum dígito na fala) ou com
  // um verbo claro de ir, sai do cadastro e vai — o que foi preenchido fica.
  if(!String(transcricao).startsWith('__') && typeof verificarNavegacaoUniversalPorVoz === 'function'){
    const _tn = normalizarTexto(transcricao).replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
    const _etapaNumeros = ['documento', 'cep', 'whatsapp', 'confirmar'].includes(estado.etapa);
    const _semDigitos = !extrairDigitosDaFalaIndex(transcricao);
    const _verboIr = /^(ir|vai|vamos|abrir|abre|abra|me leva|leva|quero ir|entrar|voltar|volta)\b/.test(_tn);
    if((_etapaNumeros && _semDigitos) || _verboIr){
      const _dest = verificarNavegacaoUniversalPorVoz(_tn, 'index.html');
      if(_dest && _dest.url){
        clearTimeout(estado.timerDigitos);
        _estadoCadastroVoz = null;
        localStorage.setItem('retomarModoVozAoCarregar', '1');
        if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
        falarVozIndex('Parei o cadastro, o que você já falou ficou na tela. ' + (_dest.fala || 'Indo...'));
        setTimeout(() => { window.location.href = _dest.url; }, 1800);
        return;
      }
    }
  }

  if(estado.etapa === 'nome'){
    document.getElementById('f-name').value = transcricao.trim();
    estado.etapa = 'documento';
    falarVozIndex('Certo. Agora fala seu CPF ou CNPJ, número por número.');
    return;
  }

  if(estado.etapa === 'documento' && String(transcricao).startsWith('__conferir_documento__')){
    const d = String(transcricao).replace('__conferir_documento__', '');
    document.getElementById('f-documento').value = d;
    if(validarCPF(d)){ estado.etapa = 'categoria'; falarVozIndex('Documento certo. Qual a categoria principal? Tipo dentista, padaria, oficina...'); return; }
    document.getElementById('f-documento').value = '';
    falarVozIndex('Entendi ' + d.split('').join(' ') + ', mas esse CPF não parece válido. Fala de novo, com calma.');
    return;
  }

  if(estado.etapa === 'documento'){
    const r = _acumularDigitosIndex(estado, 'docParcial', transcricao);
    if(r.apagou){ falarVozIndex('Apaguei. Fala o CPF ou CNPJ de novo, pode ser em partes.'); return; }
    if(!r.novos && !r.digitos){ falarVozIndex('Fala os números do CPF ou do CNPJ. Pode falar em partes, eu vou juntando.'); return; }
    const digitosAte = r.digitos;
    document.getElementById('f-documento').value = digitosAte;
    if(digitosAte.length > 14){
      estado.docParcial = '';
      document.getElementById('f-documento').value = '';
      falarVozIndex('Ficou com números demais. Vamos de novo: fala o CPF ou CNPJ.');
      return;
    }
    const completo = digitosAte.length === 14 || (digitosAte.length === 11 && validarCPF(digitosAte));
    if(!completo){
      // Ainda faltando: espera o resto em silêncio
      _esperarMaisDigitosIndex(estado, 'documento', 'docParcial', x => {
        if(x.length === 11){ estado.docParcial = ''; return processarEtapaCadastroVoz('__conferir_documento__' + x); }
        falarVozIndex('Até agora entendi ' + x.length + ' números: ' + x.split('').join(' ') + '. Continua falando o resto, ou fala "apagar" pra começar de novo.');
      });
      return;
    }
    clearTimeout(estado.timerDigitos);
    estado.docParcial = '';
    const digitos = digitosAte;
    document.getElementById('f-documento').value = digitos;
    const valido = digitos.length === 11 ? validarCPF(digitos) : validarCNPJ(digitos);
    if(!valido){
      falarVozIndex('Esse número não parece válido. Fala de novo, com calma.');
      document.getElementById('f-documento').value = '';
      return;
    }
    estado.etapa = 'categoria';
    falarVozIndex('Documento certo. Qual a categoria principal? Tipo dentista, padaria, oficina...');
    return;
  }

  if(estado.etapa === 'categoria'){
    document.getElementById('f-cat').value = transcricao.trim();
    estado.etapa = 'cep';
    falarVozIndex('Você sabe o CEP do endereço? Se souber, fala os números. Se não souber, fala "não sei".');
    return;
  }

  if(estado.etapa === 'cep'){
    const textoNorm = normalizarTexto(transcricao);
    if(textoNorm.includes('nao sei') || textoNorm.includes('nao tenho')){
      estado.etapa = 'estado';
      falarVozIndex('Sem problema. Qual o estado? Fala a sigla, tipo Paraná ou PR.');
      return;
    }

    const rc = _acumularDigitosIndex(estado, 'cepParcial', transcricao);
    if(rc.apagou){ falarVozIndex('Apaguei. Fala o CEP de novo.'); return; }
    if(rc.digitos.length > 8){ estado.cepParcial = ''; falarVozIndex('Ficou com números demais. Fala o CEP de novo, são 8 números.'); return; }
    if(rc.digitos.length < 8){
      if(!rc.digitos){ falarVozIndex('Fala os números do CEP, ou "não sei".'); return; }
      _esperarMaisDigitosIndex(estado, 'cep', 'cepParcial', x => falarVozIndex('Até agora: ' + x.split('').join(' ') + '. O CEP tem 8 números. Continua, ou fala "apagar".'));
      return;
    }
    clearTimeout(estado.timerDigitos);
    const digitosCep = rc.digitos;
    estado.cepParcial = '';

    document.getElementById('f-cep').value = digitosCep;
    falarVozIndex('Buscando o endereço...');
    await buscarCep();

    // Confere se o CEP preencheu tudo sozinho
    if(document.getElementById('f-cidade').value && document.getElementById('f-bairro').value){
      estado.etapa = 'whatsapp';
      falarVozIndex(`Endereço encontrado: ${document.getElementById('f-cidade').value}, ${document.getElementById('f-bairro').value}. Agora fala seu WhatsApp com DDD, número por número.`);
    } else {
      estado.etapa = 'estado';
      falarVozIndex('Não achei esse CEP. Vamos preencher manualmente. Qual o estado?');
    }
    return;
  }

  if(estado.etapa === 'estado'){
    const sigla = extrairSiglaEstadoDaFala(transcricao);
    if(!sigla){
      falarVozIndex('Não reconheci esse estado. Fala só a sigla, tipo PR, SP, RJ.');
      return;
    }
    document.getElementById('f-estado').value = sigla;
    onEstadoCadastroChange();
    estado.etapa = 'cidade';
    falarVozIndex('Qual a cidade?');
    return;
  }

  if(estado.etapa === 'cidade'){
    document.getElementById('f-cidade').value = transcricao.trim();
    estado.etapa = 'bairro';
    falarVozIndex('Qual o bairro?');
    return;
  }

  if(estado.etapa === 'bairro'){
    document.getElementById('f-bairro').value = transcricao.trim();
    estado.etapa = 'whatsapp';
    falarVozIndex('Agora fala seu WhatsApp com DDD, número por número.');
    return;
  }

  if(estado.etapa === 'whatsapp' && !String(transcricao).startsWith('__wpp_pronto__')){
    const rw = _acumularDigitosIndex(estado, 'wppParcial', transcricao);
    if(rw.apagou){ falarVozIndex('Apaguei. Fala o WhatsApp de novo, com DDD.'); return; }
    let w = rw.digitos.replace(/^55(?=\d{10,11}$)/, '');
    if(w.length > 11){ estado.wppParcial = ''; falarVozIndex('Ficou com números demais. Fala o WhatsApp de novo: DDD e o número.'); return; }
    if(w.length < 11){
      if(!w){ falarVozIndex('Fala o WhatsApp com DDD. Pode falar em partes.'); return; }
      _esperarMaisDigitosIndex(estado, 'whatsapp', 'wppParcial', x => {
        x = x.replace(/^55(?=\d{10,11}$)/, '');
        if(x.length === 10){ estado.wppParcial = ''; return processarEtapaCadastroVoz('__wpp_pronto__' + x); }
        falarVozIndex('Até agora: ' + x.split('').join(' ') + '. Com DDD são 11 números. Continua, ou fala "apagar".');
      });
      return;
    }
    clearTimeout(estado.timerDigitos);
    estado.wppParcial = '';
    transcricao = '__wpp_pronto__' + w;
  }
  if(estado.etapa === 'whatsapp'){
    const digitosWpp = String(transcricao).replace('__wpp_pronto__', '');
    document.getElementById('f-whatsapp').value = digitosWpp;
    estado.etapa = 'confirmar';

    const resumo = `Nome: ${document.getElementById('f-name').value}. Categoria: ${document.getElementById('f-cat').value}. Cidade: ${document.getElementById('f-cidade').value}. WhatsApp: ${digitosWpp}.`;
    falarVozIndex(`${resumo} Tá tudo certo? Fala "sim" pra salvar, ou "não" pra cancelar.`);
    return;
  }

  if(estado.etapa === 'confirmar'){
    const textoNorm = normalizarTexto(transcricao);
    if(textoNorm.includes('sim') || textoNorm.includes('confirma') || textoNorm.includes('salvar')){
      _estadoCadastroVoz = null;
      falarVozIndex('Salvando seu cadastro...');
      document.getElementById('cadastro-form').requestSubmit();
    } else {
      _estadoCadastroVoz = null;
      falarVozIndex('Cadastro cancelado. Fala "cadastrar empresa" de novo quando quiser tentar.');
      closeForm();
    }
    return;
  }
}

// ---------- CONFIGURAR ATENDIMENTO AUTOMÁTICO POR VOZ ----------

let _estadoAtendimentoVoz = null;
// formato: { etapa: 'empresa' | 'ativar' | 'boasvindas' | 'entrega' | 'taxabase' | 'valorkm' | 'confirmar', profissionalId, ... }

function minhasEmpresasVendasParaVoz(){
  if(!currentUser) return [];
  return entries.filter(e => e.user_id === currentUser.id && e.plano === 'vendas');
}

// Versão "por toque" do mesmo fluxo de configurar atendimento — usada
// pelo botão visível (não precisa de comando de voz pra achar essa tela)
async function abrirConfigAtendimentoDireto(){
  if(!currentUser){ alert('Você precisa estar logado.'); return; }
  const minhas = minhasEmpresasVendasParaVoz();

  if(minhas.length === 0){
    alert('Você não tem uma empresa com Pacote Vendas — esse recurso é exclusivo desse pacote.');
    return;
  }
  if(minhas.length === 1){
    await abrirConfigAtendimento(minhas[0].id);
    return;
  }
  // Mais de uma empresa com Pacote Vendas — se o modo voz está ligado,
  // pergunta por voz; senão mostra botões pra tocar (antes era uma caixa
  // de digitar número, que travava a tela e o modo voz)
  if(typeof _vozIndexAtiva !== 'undefined' && _vozIndexAtiva){
    await iniciarConfigAtendimentoPorVoz();
    return;
  }
  _escolherEmpresaPorToqueIndex('Qual empresa você quer configurar?', minhas, id => abrirConfigAtendimento(id));
}

// Janelinha com um botão por empresa (no lugar do prompt de digitar número)
function _escolherEmpresaPorToqueIndex(titulo, empresas, aoEscolher){
  const antigo = document.getElementById('escolher-empresa-modal');
  if(antigo) antigo.remove();
  const fundo = document.createElement('div');
  fundo.id = 'escolher-empresa-modal';
  fundo.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.55); z-index:99999; display:flex; align-items:center; justify-content:center; padding:20px;';
  const caixa = document.createElement('div');
  caixa.style.cssText = 'background:#fff; border-radius:14px; padding:18px; width:100%; max-width:380px; box-shadow:0 10px 30px rgba(0,0,0,0.3);';
  const h = document.createElement('div');
  h.textContent = titulo;
  h.style.cssText = 'font-weight:700; font-size:1.05rem; margin-bottom:12px; color:#1c1c1c;';
  caixa.appendChild(h);
  empresas.forEach(e => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = e.name;
    b.style.cssText = 'display:block; width:100%; margin:6px 0; padding:12px; border:none; border-radius:10px; background:#0f766e; color:#fff; font-size:1rem; font-weight:600; cursor:pointer;';
    b.onclick = () => { fundo.remove(); aoEscolher(e.id); };
    caixa.appendChild(b);
  });
  const c = document.createElement('button');
  c.type = 'button';
  c.textContent = 'Cancelar';
  c.style.cssText = 'display:block; width:100%; margin-top:10px; padding:10px; border:1px solid #ccc; border-radius:10px; background:#fff; color:#555; font-size:0.95rem; cursor:pointer;';
  c.onclick = () => fundo.remove();
  caixa.appendChild(c);
  fundo.appendChild(caixa);
  fundo.addEventListener('click', ev => { if(ev.target === fundo) fundo.remove(); });
  document.body.appendChild(fundo);
}

async function iniciarConfigAtendimentoPorVoz(){
  if(!currentUser){ falarVozIndex('Você precisa estar logado.'); return; }
  const minhas = minhasEmpresasVendasParaVoz();

  if(minhas.length === 0){ falarVozIndex('Você não tem uma empresa com Pacote Vendas — esse recurso é só pra esse plano.'); return; }

  if(minhas.length === 1){
    _estadoAtendimentoVoz = { etapa: 'ativar', profissionalId: minhas[0].id };
    await abrirConfigAtendimento(minhas[0].id);
    falarVozIndex(`Configurando o atendimento automático de ${minhas[0].name}. Quer ativar o atendimento automático? Fala "sim" ou "não".`);
  } else {
    _estadoAtendimentoVoz = { etapa: 'empresa' };
    const nomes = minhas.map(e => e.name).join(', ');
    falarVozIndex(`Você tem mais de uma empresa com Pacote Vendas: ${nomes}. Qual delas?`);
  }
}

// Na pergunta "qual empresa?", a pessoa falou outra coisa: cancelar ou ir
// pra outra tela. Antes ficava presa repetindo "não achei essa empresa".
function _saiuDaPerguntaDeEmpresaIndex(t){
  if(/^(cancelar|cancela|sair|deixa|esquece|nenhuma|nao|parar|voltar)\b/.test(t)) return true;
  try{ if(typeof verificarNavegacaoUniversalPorVoz === 'function' && verificarNavegacaoUniversalPorVoz(t, 'index.html')) return true; }catch(e){}
  // Falou o nome de um botão que está na tela ("filtrar", "trocar senha"...)
  try{
    const limpo = x => normalizarTexto(String(x || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const alvo = limpo(t);
    const naTela = Array.from(document.querySelectorAll('button, a, [role="button"]')).some(b => b.offsetParent !== null && limpo(b.innerText || b.textContent) === alvo);
    if(alvo && naTela) return true;
  }catch(e){}
  // Comandos comuns da página inicial
  return /\b(filtrar|filtro|buscar|procurar|pesquisar|vitrine|pedidos|papo|chat|zeca|stories|novidades|videos|ler|ajuda|inicio|gerenciar|financeiro|lar|agro|painel|carrinho)\b/.test(t);
}

async function processarEtapaAtendimentoVoz(transcricao){
  const estado = _estadoAtendimentoVoz;
  const textoNorm = normalizarTexto(transcricao);

  if(estado.etapa === 'empresa'){
    const minhas = minhasEmpresasVendasParaVoz();
    const encontrada = minhas.find(e => normalizarTexto(e.name).includes(textoNorm) || textoNorm.includes(normalizarTexto(e.name)));
    if(!encontrada){
      // Mudou de assunto ("vitrine", "cancelar"...): sai daqui em vez de travar
      if(_saiuDaPerguntaDeEmpresaIndex(textoNorm)){ _estadoAtendimentoVoz = null; return false; }
      estado.erros = (estado.erros || 0) + 1;
      if(estado.erros >= 2){ _estadoAtendimentoVoz = null; falarVozIndex('Não achei a empresa, então deixei pra lá. Pode falar outro comando.'); return; }
      falarVozIndex('Não achei essa empresa. Fala o nome dela: ' + minhas.map(e => e.name).join(', ') + '. Ou fala "cancelar".'); return;
    }

    estado.profissionalId = encontrada.id;
    estado.etapa = 'ativar';
    await abrirConfigAtendimento(encontrada.id);
    falarVozIndex('Quer ativar o atendimento automático? Fala "sim" ou "não".');
    return;
  }

  if(estado.etapa === 'ativar'){
    document.getElementById('atendimento-ativo').checked = textoNorm.includes('sim');
    estado.etapa = 'boasvindas';
    falarVozIndex('Qual a mensagem de boas-vindas? Fala como quer que o robô cumprimente o cliente.');
    return;
  }

  if(estado.etapa === 'boasvindas'){
    document.getElementById('atendimento-boas-vindas').value = transcricao.trim();
    estado.etapa = 'entrega';
    falarVozIndex('Sua empresa faz entrega? Fala "sim" ou "não".');
    return;
  }

  if(estado.etapa === 'entrega'){
    const fazEntrega = textoNorm.includes('sim');
    document.getElementById('atendimento-faz-entrega').checked = fazEntrega;
    document.getElementById('atendimento-taxa-campo').style.display = fazEntrega ? 'block' : 'none';

    if(fazEntrega){
      estado.etapa = 'taxabase';
      falarVozIndex('Qual a taxa fixa de entrega? Fala tipo "seis reais e cinquenta".');
    } else {
      estado.etapa = 'confirmar';
      falarVozIndex('Confirma salvar essa configuração? Fala "sim" ou "não".');
    }
    return;
  }

  if(estado.etapa === 'taxabase'){
    const valor = extrairValorMonetarioDaFalaIndex(transcricao);
    if(valor === null){ falarVozIndex('Não entendi o valor. Fala de novo, tipo "seis reais e cinquenta".'); return; }
    document.getElementById('atendimento-taxa-base').value = valor;
    estado.etapa = 'valorkm';
    falarVozIndex('E o valor por quilômetro rodado? Fala tipo "um real e cinquenta".');
    return;
  }

  if(estado.etapa === 'valorkm'){
    const valor = extrairValorMonetarioDaFalaIndex(transcricao);
    if(valor === null){ falarVozIndex('Não entendi o valor. Fala de novo.'); return; }
    document.getElementById('atendimento-valor-km').value = valor;
    estado.etapa = 'confirmar';
    falarVozIndex('Confirma salvar essa configuração? Fala "sim" ou "não".');
    return;
  }

  if(estado.etapa === 'confirmar'){
    if(textoNorm.includes('sim') || textoNorm.includes('confirma')){
      _estadoAtendimentoVoz = null;
      falarVozIndex('Salvando...');
      document.getElementById('atendimento-form').requestSubmit();
    } else {
      _estadoAtendimentoVoz = null;
      falarVozIndex('Cancelado, nada foi salvo.');
      fecharConfigAtendimento();
    }
    return;
  }
}

// ---------- CHAMAR FRETE POR VOZ ----------

let _estadoChamarFreteVoz = null;
// formato: { etapa, retirada: {...}, entrega: {...}, tiposVeiculo: [], tipoCarga: '', caracteristicas: [] }

function iniciarChamarFretePorVoz(){
  if(!currentUser){
    falarVozIndex('Você precisa estar logado pra chamar um frete. Faz login primeiro, na tela normal.');
    return;
  }
  _estadoChamarFreteVoz = { etapa: 'retirada_cep', retirada: {}, entrega: {}, tiposVeiculo: [], tipoCarga: '', caracteristicas: [] };
  falarVozIndex('Vamos chamar um frete. Qual o CEP de onde vai ser a retirada? Se não souber, fala "não sei".');
}

async function buscarCepPorVoz(cep){
  try{
    const resp = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    const data = await resp.json();
    if(data.erro) return null;
    return { rua: data.logradouro || '', bairro: data.bairro || '', cidade: data.localidade || '', estado: data.uf || '' };
  } catch(e){ return null; }
}

async function processarEtapaChamarFretePorVoz(transcricao){
  const estado = _estadoChamarFreteVoz;
  const t = normalizarTexto(transcricao);

  if(t.includes('cancelar') || t === 'sair'){
    _estadoChamarFreteVoz = null;
    falarVozIndex('Ok, cancelado.');
    return;
  }

  if(estado.etapa === 'retirada_cep'){
    if(t.includes('nao sei')){
      falarVozIndex('Sem problema — vou te levar pra tela pra preencher o endereço manualmente.');
      estado.retirada.semCep = true;
      estado.etapa = 'entrega_cep';
      falarVozIndex('Agora, o CEP de onde vai ser a entrega? Ou fala "não sei".');
      return;
    }
    const digitos = extrairDigitosDaFalaIndex(transcricao);
    if(digitos.length !== 8){ falarVozIndex('Não entendi o CEP, precisa ter 8 números. Fala de novo, ou fala "não sei".'); return; }
    const dados = await buscarCepPorVoz(digitos);
    if(!dados){ falarVozIndex('Não achei esse CEP. Fala de novo, ou fala "não sei" pra preencher na tela.'); return; }
    estado.retirada = dados;
    estado.etapa = 'retirada_numero';
    falarVozIndex(`Achei: ${dados.rua}, ${dados.bairro}, ${dados.cidade}. Qual o número?`);
    return;
  }

  if(estado.etapa === 'retirada_numero'){
    estado.retirada.numero = transcricao.trim();
    estado.etapa = 'entrega_cep';
    falarVozIndex('Agora o CEP de onde vai ser a entrega. Ou fala "não sei".');
    return;
  }

  if(estado.etapa === 'entrega_cep'){
    if(t.includes('nao sei')){
      estado.entrega.semCep = true;
      estado.etapa = 'tipo_veiculo';
      falarVozIndex('Beleza. Precisa de moto, carro, ou qualquer um serve?');
      return;
    }
    const digitos = extrairDigitosDaFalaIndex(transcricao);
    if(digitos.length !== 8){ falarVozIndex('Não entendi o CEP, precisa ter 8 números. Fala de novo, ou fala "não sei".'); return; }
    const dados = await buscarCepPorVoz(digitos);
    if(!dados){ falarVozIndex('Não achei esse CEP. Fala de novo, ou fala "não sei" pra preencher na tela.'); return; }
    estado.entrega = dados;
    estado.etapa = 'entrega_numero';
    falarVozIndex(`Achei: ${dados.rua}, ${dados.bairro}, ${dados.cidade}. Qual o número?`);
    return;
  }

  if(estado.etapa === 'entrega_numero'){
    estado.entrega.numero = transcricao.trim();
    estado.etapa = 'tipo_veiculo';
    falarVozIndex('Precisa de moto, carro, ou qualquer um serve?');
    return;
  }

  if(estado.etapa === 'tipo_veiculo'){
    if(t.includes('moto')) estado.tiposVeiculo = ['moto'];
    else if(t.includes('carro')) estado.tiposVeiculo = ['carro'];
    // "qualquer" ou qualquer outra coisa: deixa vazio (aceita os dois)
    estado.etapa = 'tipo_carga';
    falarVozIndex('Que tipo de carga é? Comida, documentos, móveis, material de construção, eletrônicos, ou fala "qualquer" se não for nenhum desses.');
    return;
  }

  if(estado.etapa === 'tipo_carga'){
    if(t.includes('comida')) estado.tipoCarga = 'comida';
    else if(t.includes('documento')) estado.tipoCarga = 'documentos';
    else if(t.includes('movel') || t.includes('eletrodomestico')) estado.tipoCarga = 'moveis';
    else if(t.includes('construcao') || t.includes('material')) estado.tipoCarga = 'construcao';
    else if(t.includes('eletronico')) estado.tipoCarga = 'eletronicos';
    else if(t.includes('geral') || t.includes('compra')) estado.tipoCarga = 'geral';
    // qualquer/outro: deixa em branco
    estado.etapa = 'caracteristicas';
    falarVozIndex('Precisa de alguma característica especial? Baú, refrigerado, espaço grande, frágil, carroceria aberta, ou é pesado? Fala as que precisar, ou fala "nenhuma".');
    return;
  }

  if(estado.etapa === 'caracteristicas'){
    if(!t.includes('nenhuma')){
      if(t.includes('bau')) estado.caracteristicas.push('bau');
      if(t.includes('refrigerado') || t.includes('gelad')) estado.caracteristicas.push('refrigerado');
      if(t.includes('espaco') || t.includes('grande')) estado.caracteristicas.push('espaco_grande');
      if(t.includes('fragil')) estado.caracteristicas.push('fragil');
      if(t.includes('carroceria') || t.includes('cacamba')) estado.caracteristicas.push('carroceria_aberta');
      if(t.includes('pesado')) estado.caracteristicas.push('pesado');
    }

    const params = new URLSearchParams();
    if(estado.tiposVeiculo.length) params.set('tipos', estado.tiposVeiculo.join(','));
    if(estado.tipoCarga) params.set('tipoCarga', estado.tipoCarga);
    if(estado.caracteristicas.length) params.set('caracteristicas', estado.caracteristicas.join(','));
    if(!estado.retirada.semCep){
      if(estado.retirada.rua) params.set('retRua', estado.retirada.rua);
      if(estado.retirada.numero) params.set('retNumero', estado.retirada.numero);
      if(estado.retirada.bairro) params.set('retBairro', estado.retirada.bairro);
      if(estado.retirada.cidade) params.set('retCidade', estado.retirada.cidade);
      if(estado.retirada.estado) params.set('retEstado', estado.retirada.estado);
    }
    if(!estado.entrega.semCep){
      if(estado.entrega.rua) params.set('entRua', estado.entrega.rua);
      if(estado.entrega.numero) params.set('entNumero', estado.entrega.numero);
      if(estado.entrega.bairro) params.set('entBairro', estado.entrega.bairro);
      if(estado.entrega.cidade) params.set('entCidade', estado.entrega.cidade);
      if(estado.entrega.estado) params.set('entEstado', estado.entrega.estado);
    }

    _estadoChamarFreteVoz = null;
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    falarVozIndex('Prontinho! Te levando pra tela, já com tudo preenchido — só falta o valor do frete e escolher o entregador.');
    setTimeout(() => { window.location.href = 'chamar-frete.html?' + params.toString(); }, 1400);
    return;
  }
}

// ---------- GERENCIAR MOTOBOYS POR VOZ ----------

let _estadoMotoboysVoz = null;
// formato: { etapa: 'empresa' | 'aguardando_comando', profissionalId }

async function iniciarGerenciarMotoboysPorVoz(){
  if(!currentUser){ falarVozIndex('Você precisa estar logado.'); return; }
  const minhas = entries.filter(e => e.user_id === currentUser.id && e.plano === 'vendas');

  if(minhas.length === 0){ falarVozIndex('Você não tem uma empresa com Pacote Vendas.'); return; }

  if(minhas.length === 1){
    _estadoMotoboysVoz = { etapa: 'aguardando_comando', profissionalId: minhas[0].id };
    falarVozIndex(`Gerenciando motoboys de ${minhas[0].name}. Fala "ler motoboys" ou "repasses pendentes".`);
  } else {
    _estadoMotoboysVoz = { etapa: 'empresa' };
    const nomes = minhas.map(e => e.name).join(', ');
    falarVozIndex(`Você tem mais de uma empresa: ${nomes}. Qual delas?`);
  }
}

async function processarComandoMotoboysVoz(transcricao){
  const estado = _estadoMotoboysVoz;
  const textoNorm = normalizarTexto(transcricao);

  if(estado.etapa === 'empresa'){
    const minhas = entries.filter(e => e.user_id === currentUser.id && e.plano === 'vendas');
    const encontrada = minhas.find(e => normalizarTexto(e.name).includes(textoNorm) || textoNorm.includes(normalizarTexto(e.name)));
    if(!encontrada){
      if(_saiuDaPerguntaDeEmpresaIndex(textoNorm)){ _estadoMotoboysVoz = null; return false; }
      estado.erros = (estado.erros || 0) + 1;
      if(estado.erros >= 2){ _estadoMotoboysVoz = null; falarVozIndex('Não achei a empresa, então deixei pra lá. Pode falar outro comando.'); return; }
      falarVozIndex('Não achei essa empresa. Fala o nome dela: ' + minhas.map(e => e.name).join(', ') + '. Ou fala "cancelar".'); return;
    }
    estado.profissionalId = encontrada.id;
    estado.etapa = 'aguardando_comando';
    falarVozIndex('Fala "ler motoboys" ou "repasses pendentes".');
    return;
  }

  if(textoNorm.includes('sair') || textoNorm.includes('terminar') || textoNorm.includes('fechar')){
    _estadoMotoboysVoz = null;
    falarVozIndex('Saindo do gerenciamento de motoboys.');
    return;
  }

  if(textoNorm.includes('ler motoboys') || textoNorm.includes('meus motoboys') || textoNorm === 'motoboys'){
    const { data } = await supabaseClient.from('motoboys').select('id, nome_exibicao, preferido, ativo').eq('profissional_id', estado.profissionalId);
    if(!data || data.length === 0){ falarVozIndex('Nenhum motoboy cadastrado ainda.'); return; }
    const lista = data.map(m => `${m.nome_exibicao || 'Motoboy'}${m.preferido ? ', preferido' : ''}`).join('; ');
    falarVozIndex(`Você tem ${data.length} motoboy${data.length > 1 ? 's' : ''}: ${lista}.`);
    return;
  }

  if(textoNorm.includes('repasses pendentes') || textoNorm.includes('repasses')){
    const { data } = await supabaseClient.from('repasses_motoboy').select('valor, status, motoboy_user_id').eq('profissional_id', estado.profissionalId).eq('status', 'pendente');
    if(!data || data.length === 0){ falarVozIndex('Nenhum repasse pendente.'); return; }
    const total = data.reduce((soma, r) => soma + Number(r.valor), 0);
    falarVozIndex(`Você tem ${data.length} repasse${data.length > 1 ? 's' : ''} pendente${data.length > 1 ? 's' : ''}, totalizando ${total.toFixed(2).replace('.', ',')} reais. Veja os detalhes na tela pra marcar como pago, com o nome de cada motoboy.`);
    return;
  }

  const matchPreferido = textoNorm.match(/marcar (.+) como preferido/);
  if(matchPreferido){
    const { data } = await supabaseClient.from('motoboys').select('id, nome_exibicao, preferido').eq('profissional_id', estado.profissionalId);
    const encontrado = (data || []).find(m => normalizarTexto(m.nome_exibicao || '').includes(matchPreferido[1].trim()));
    if(!encontrado){ falarVozIndex('Não achei esse motoboy.'); return; }
    await toggleMotoboyPreferido(encontrado.id, !encontrado.preferido, estado.profissionalId);
    falarVozIndex(`${encontrado.nome_exibicao} marcado como preferido.`);
    return;
  }

  const matchRemover = textoNorm.match(/remover (.+)/);
  if(matchRemover){
    const { data } = await supabaseClient.from('motoboys').select('id, nome_exibicao').eq('profissional_id', estado.profissionalId);
    const encontrado = (data || []).find(m => normalizarTexto(m.nome_exibicao || '').includes(matchRemover[1].trim()));
    if(!encontrado){ falarVozIndex('Não achei esse motoboy.'); return; }
    await removerMotoboyPorVoz(encontrado.id, estado.profissionalId);
    falarVozIndex(`${encontrado.nome_exibicao} removido.`);
    return;
  }

  falarVozIndex('Não entendi. Fala "ler motoboys", "repasses pendentes", "marcar [nome] como preferido", ou "remover [nome]".');
}

function extrairValorMonetarioDaFalaIndex(texto){
  const comDecimal = texto.match(/(\d+)[.,](\d{1,2})/);
  if(comDecimal) return parseFloat(`${comDecimal[1]}.${comDecimal[2]}`);
  const inteiro = texto.match(/\d+/);
  if(inteiro) return parseFloat(inteiro[0]);
  return null;
}

function extrairSiglaEstadoDaFala(texto){
  const normalizado = normalizarTexto(texto);
  const mapaEstados = { acre:'AC', alagoas:'AL', amapa:'AP', amazonas:'AM', bahia:'BA', ceara:'CE', 'distrito federal':'DF', 'espirito santo':'ES', goias:'GO', maranhao:'MA', 'mato grosso do sul':'MS', 'mato grosso':'MT', 'minas gerais':'MG', para:'PA', paraiba:'PB', parana:'PR', pernambuco:'PE', piaui:'PI', 'rio de janeiro':'RJ', 'rio grande do norte':'RN', 'rio grande do sul':'RS', rondonia:'RO', roraima:'RR', 'santa catarina':'SC', 'sao paulo':'SP', sergipe:'SE', tocantins:'TO' };
  for(const nome in mapaEstados){
    if(normalizado.includes(nome)) return mapaEstados[nome];
  }
  const siglaDireta = normalizado.trim().toUpperCase();
  if(siglaDireta.length === 2 && UFS.some(u => u.sigla === siglaDireta)) return siglaDireta;
  return null;
}

function usuarioTemPinCadastradoIndex(){
  const uid = currentUser && currentUser.id;
  if(!uid) return false;
  return !!localStorage.getItem('guiazap_pin_hash_' + uid);
}

function ativarModoSomenteVozIndex(){
  if(!currentUser){
    alert('Você precisa estar logado (e ter configurado um PIN de voz na Vitrine) pra usar o modo somente voz — sem isso, não teria como destravar depois.');
    return;
  }
  if(!usuarioTemPinCadastradoIndex()){
    falarVozIndex('Você ainda não cadastrou um PIN de voz. Vai na Vitrine, fala "cadastrar pin", e só depois ativa o modo somente voz. Sem PIN não dá pra destravar.');
    return;
  }
  _modoSomenteVozAtivoIndex = true;
  if(typeof salvarModoSomenteVoz === 'function') salvarModoSomenteVoz(true); else localStorage.setItem('modo_somente_voz_ativo_index', '1');
  document.getElementById('overlay-modo-somente-voz-index').style.display = 'block';
  falarVozIndex('Modo somente voz ativado. Pra desativar, fala "desativar modo somente voz" e depois o seu PIN.');
}

async function processarComandoDesativarSomenteVozIndex(transcricao){
  const tCancelar = normalizarTexto(transcricao);
  if(tCancelar.includes('cancelar') || tCancelar.includes('deixa pra la') || tCancelar.includes('deixa pra lá')){
    _aguardandoPinParaDestravarIndex = false;
    falarVozIndex('Ok, cancelado. O bloqueio continua ativo.');
    return;
  }

  if(!_aguardandoPinParaDestravarIndex){
    falarVozIndex('Pra desativar o bloqueio, fala seu PIN de voz, um número de cada vez.');
    _aguardandoPinParaDestravarIndex = true;
    return;
  }

  const pinFalado = (typeof juntarDigitosFaladosComum === 'function')
    ? juntarDigitosFaladosComum(transcricao, 'pin_index', 4)
    : extrairDigitosDaFalaIndex(transcricao);
  if(pinFalado === null){
    // falou só um pedaço — avisa quantos já ouviu (antes ficava calado e
    // parecia que não estava ouvindo)
    const n = (typeof _digitosParciaisComum !== 'undefined' && _digitosParciaisComum.digitos) ? _digitosParciaisComum.digitos.length : 0;
    document.getElementById('voz-index-transcricao').textContent = '🔒 PIN: ' + '•'.repeat(n);
    falarVozIndex('Ouvi ' + n + (n === 1 ? ' número' : ' números') + '. Fala o resto.');
    return;
  }
  if(!pinFalado || pinFalado.length < 4){
    falarVozIndex('Não ouvi os números do PIN. Fala devagar, um número de cada vez, tipo "um, dois, três, quatro". Ou fala "cancelar".');
    return;
  }
  document.getElementById('voz-index-transcricao').textContent = '🔒 Conferindo o PIN...';

  try{
    const { data: { session } } = await supabaseClient.auth.getSession();
    const resp = await fetch('/.netlify/functions/verificar-pin-voz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ pin: pinFalado })
    });
    const data = await resp.json();

    if(!data.valido){
      falarVozIndex(data.mensagem || 'PIN incorreto. Fala de novo.');
      return;
    }

    _modoSomenteVozAtivoIndex = false;
    _aguardandoPinParaDestravarIndex = false;
    if(typeof salvarModoSomenteVoz === 'function') salvarModoSomenteVoz(false); else localStorage.removeItem('modo_somente_voz_ativo_index');
    document.getElementById('overlay-modo-somente-voz-index').style.display = 'none';
    falarVozIndex('Modo somente voz desativado.');
  } catch(e){
    console.error(e);
    falarVozIndex('Erro ao conferir o PIN. Tenta de novo.');
  }
}

function extrairDigitosDaFalaIndex(texto){
  if(typeof extrairDigitosFaladosComum === 'function') return extrairDigitosFaladosComum(texto);
  const mapaNumeros = { zero:'0', um:'1', uma:'1', dois:'2', duas:'2', tres:'3', três:'3', quatro:'4', cinco:'5', seis:'6', sete:'7', oito:'8', nove:'9' };
  const normalizado = normalizarTexto(texto);
  const palavras = normalizado.split(/\s+/);
  let digitos = '';
  palavras.forEach(palavra => {
    if(/^\d+$/.test(palavra)) digitos += palavra;
    else if(mapaNumeros[palavra] !== undefined) digitos += mapaNumeros[palavra];
  });
  return digitos;
}

let _ultimoContatoVozIndex = null;
let _estadoPessoaIndexVoz = null;

function empresaTemProdutoNoIndex(empresaId){
  return (produtosParaBuscaPrincipal || []).some(p => p.profissional_id === empresaId || (p.profissionais && p.profissionais.id === empresaId));
}

function abrirPapoIndexVoz(empresa, fala, ligarDireto){
  localStorage.setItem('retomarModoVozAoCarregar', '1');
  localStorage.setItem('guiazap_quer_voz', '1');
  if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
  falarVozIndex(fala || (ligarDireto ? ('Ligando pra ' + empresa.name + '.') : ('Abrindo o Papo com ' + empresa.name + '.')));
  const paramLigar = ligarDireto ? '&ligar=1' : '';
  setTimeout(() => { window.location.href = 'chat.html?empresa=' + empresa.id + paramLigar; }, 1100);
}

async function tratarPapoOuCompraNoIndex(transcricao, textoNormalizado){
  const t = textoNormalizado;
  // "ligar"/"telefonar" sozinho (sem "whatsapp" junto) indica que a pessoa
  // quer mesmo uma CHAMADA de voz do Papo, não só abrir a conversa —
  // completa a ação direto, em vez de só levar até o Papo e parar aí
  const querLigarDireto = (t.includes('ligar') || t.includes('telefonar') || t.includes('fazer uma ligacao') || t.includes('fazer uma chamada')) && !t.includes('whatsapp');
  // "chamar corrida/frete/motoboy" é pedido de FRETE, não de abrir o Papo
  // com alguém — antes caía aqui e respondia "fala o nome da pessoa"
  const _ehFreteNoIndex = /\b(corrida|corridas|frete|fretes|motoboy|motoboys|carreto|entregador|entregadores|moto|mototaxi)\b/.test(t);
  if(_ehFreteNoIndex && !t.includes('papo') && !t.includes('conversar') && !t.includes('falar com')) return false;
  const querPapo = querLigarDireto || t.includes('papo') || t.includes('conversar') || t.includes('falar com') || (t.includes('chamar') && !t.includes('whatsapp'));

  if(_estadoPessoaIndexVoz && _estadoPessoaIndexVoz.etapa === 'compra_ou_conversar'){
    if(querPapo || t.includes('conversar') || t.includes('falar')){
      const emp = _estadoPessoaIndexVoz.empresa;
      _estadoPessoaIndexVoz = null;
      abrirPapoIndexVoz(emp, null, querLigarDireto);
      return true;
    }
    if(t.includes('comprar') || t.includes('compra') || t.includes('produto') || t.includes('cardapio') || t.includes('cardápio')){
      const emp = _estadoPessoaIndexVoz.empresa;
      _estadoPessoaIndexVoz = null;
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      localStorage.setItem('guiazap_quer_voz', '1');
      if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
      falarVozIndex('Abrindo o cardápio de ' + emp.name + '.');
      setTimeout(() => { window.location.href = 'vitrine.html?empresa=' + encodeURIComponent(emp.id); }, 1100);
      return true;
    }
    if(/\b(opcoes|opcao|o que mais|outras coisas|mais coisas)\b/.test(normalizarTexto(t))){
      const emp = _estadoPessoaIndexVoz.empresa;
      _estadoPessoaIndexVoz = null;
      _empresaEmFocoIndex = emp;
      falarVozIndex(_opcoesCompletasEmpresaFalaIndex(emp));
      return true;
    }
    falarVozIndex('Fala "comprar", "conversar" ou "mais opções".');
    return true;
  }

  if(querPapo){
    const nome = t.replace(/\b(ligar|telefonar|chamar|no papo|papo|conversar|falar com|com|abrir|abre|ir|vai|pro|pra|para|o|a|no|na|quero|ver|meu|minhas?|conversas?|chat)\b/g, ' ').replace(/\s+/g, ' ').trim();
    let alvo = null;
    if(nome.length >= 3) alvo = acharProfissionalPorNomeVozIndex(nome);
    if(!alvo && cadastroCompartilhadoId) alvo = (entries || []).find(e => e.id === cadastroCompartilhadoId) || null;
    if(!alvo && nome.length >= 3) alvo = _ultimoContatoVozIndex;
    if(alvo){
      abrirPapoIndexVoz(alvo, null, querLigarDireto);
      return true;
    }
    // Só "papo" (sem dizer com quem): abre o Papo na lista de conversas,
    // pra pessoa ver as mensagens — antes ficava perguntando com quem
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    falarVozIndex('Abrindo o Papo. Lá eu leio suas conversas.');
    setTimeout(() => { window.location.href = 'chat.html'; }, 1200);
    return true;
  }
  return false;
}

let _estadoDesambiguacaoIndex = null;

function normalizarPrecoFalaIndex(preco){
  const n = parseFloat(String(preco || '0').replace(',', '.')) || 0;
  return n.toFixed(2).replace('.', ',') + ' reais';
}

function buscarAmbiguidadesPorTermoIndex(termo){
  const n = normalizarTexto(termo);
  if(!n || n.length < 2) return { contatos: [], produtos: [], empresas: [] };
  const ativos = (entries || []).filter(e => e.status_pagamento === 'ativo');
  const palavrasSignificativas = n.split(/\s+/).filter(w => w.length > 2);
  const contatos = ativos.filter(e => {
    const nn = normalizarTexto(e.name);
    // Se sobrou pelo menos uma palavra "significativa" (mais de 2 letras),
    // confere se TODAS aparecem no nome — se não sobrou nenhuma (a busca
    // só tinha palavras bem curtas), não usa esse critério, senão
    // ".every()" num array vazio sempre dá "verdadeiro" e bateria com
    // QUALQUER empresa sem querer.
    return nn.includes(n) || n.includes(nn) || (palavrasSignificativas.length > 0 && palavrasSignificativas.every(w => nn.includes(w)));
  });
  const produtos = (produtosParaBuscaPrincipal || []).filter(p => {
    const nn = normalizarTexto(p.nome);
    const marca = normalizarTexto(p.marca);
    return nn.includes(n) || n.includes(nn) || marca.includes(n);
  });
  const empresas = ativos.filter(e => {
    const nn = normalizarTexto(e.name);
    const cat = normalizarTexto(e.cat);
    return nn.includes(n) || n.includes(nn) || cat.includes(n);
  });
  return { contatos, produtos, empresas };
}

function falarOpcoesProdutoPorEmpresaIndex(produtos){
  const porEmpresa = {};
  produtos.forEach(p => {
    const emp = (entries || []).find(e => e.id === p.profissional_id);
    const nomeEmp = emp ? emp.name : 'uma empresa';
    const chave = p.profissional_id || nomeEmp;
    if(!porEmpresa[chave]) porEmpresa[chave] = { empresa: emp, nomeEmp, produtos: [], menor: null };
    porEmpresa[chave].produtos.push(p);
    const val = parseFloat(String(p.preco || '0').replace(',', '.')) || 0;
    if(porEmpresa[chave].menor === null || val < porEmpresa[chave].menor.val){
      porEmpresa[chave].menor = { val, p };
    }
  });
  const lista = Object.values(porEmpresa).sort((a, b) => (a.menor && a.menor.val || 0) - (b.menor && b.menor.val || 0));
  const falas = lista.map(item => {
    const preco = item.menor ? normalizarPrecoFalaIndex(item.menor.val) : 'sem preço';
    return item.nomeEmp + ' está ' + preco;
  });
  _estadoDesambiguacaoIndex = { etapa: 'escolher_loja', lista, produtos };
  falarVozIndex(falas.join('. ') + '. Fala "quero da empresa tal", "quero o mais barato", "quero o mais caro", ou "quero o de tanto".');
}

async function tratarDesambiguacaoNomeIndex(transcricao, textoNormalizado){
  const t = textoNormalizado;

  if(_estadoDesambiguacaoIndex && _estadoDesambiguacaoIndex.etapa === 'tipo'){
    if(t.includes('contato') || t.includes('pessoa') || t.includes('profissional')){
      const lista = _estadoDesambiguacaoIndex.contatos;
      _estadoDesambiguacaoIndex = null;
      if(lista.length === 1){
        _ultimoContatoVozIndex = lista[0];
        if(!empresaTemProdutoNoIndex(lista[0].id)){
          // Antes abria o Papo direto; agora diz as opções e espera escolher
          falarVozIndex(lista[0].name + '. ' + _opcoesEmpresaFalaIndex(lista[0]));
        } else {
          _estadoPessoaIndexVoz = { empresa: lista[0], etapa: 'compra_ou_conversar' };
          falarVozIndex(lista[0].name + '. Quer comprar ou conversar no Papo?');
        }
      } else {
        falarVozIndex('Achei ' + lista.map(e => e.name).join(', ') + '. Fala o nome certinho.');
      }
      return true;
    }
    if(t.includes('produto')){
      const prods = _estadoDesambiguacaoIndex.produtos;
      _estadoDesambiguacaoIndex = null;
      falarOpcoesProdutoPorEmpresaIndex(prods);
      return true;
    }
    if(t.includes('empresa') || t.includes('loja') || t.includes('vitrine')){
      const lista = _estadoDesambiguacaoIndex.empresas;
      _estadoDesambiguacaoIndex = null;
      if(lista.length === 1){
        if(empresaTemProdutoNoIndex(lista[0].id)){
          _estadoPessoaIndexVoz = { empresa: lista[0], etapa: 'compra_ou_conversar' };
          falarVozIndex(lista[0].name + ' tem produto. Quer comprar ou conversar?');
        } else {
          abrirPapoIndexVoz(lista[0]);
        }
      } else {
        falarVozIndex('Achei as empresas ' + lista.map(e => e.name).join(', ') + '. Fala o nome certinho.');
      }
      return true;
    }
    falarVozIndex('Fala "contato", "produto" ou "empresa".');
    return true;
  }

  if(_estadoDesambiguacaoIndex && _estadoDesambiguacaoIndex.etapa === 'escolher_loja'){
    const lista = _estadoDesambiguacaoIndex.lista;
    let escolhido = null;
    if(t.includes('mais barato') || t.includes('mais barata')){
      escolhido = lista[0];
    } else if(t.includes('mais caro') || t.includes('mais cara')){
      escolhido = lista[lista.length - 1];
    } else {
      const matchNumero = t.match(/(\d+)([.,](\d{1,2}))?/);
      if(matchNumero){
        const valorNum = parseFloat(matchNumero[1] + '.' + (matchNumero[3] || '00'));
        escolhido = lista.find(item => item.menor && Math.abs(item.menor.val - valorNum) < 0.05) || null;
      }
      if(!escolhido){
        escolhido = lista.find(item => t.includes(normalizarTexto(item.nomeEmp))) || null;
      }
    }
    if(!escolhido){
      falarVozIndex('Não achei essa opção. Fala o nome da empresa, mais barato, mais caro, ou o valor.');
      return true;
    }
    const emp = escolhido.empresa;
    const prod = escolhido.menor && escolhido.menor.p;
    _estadoDesambiguacaoIndex = null;
    if(emp){
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      localStorage.setItem('guiazap_quer_voz', '1');
      if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
      let url = 'vitrine.html?empresa=' + encodeURIComponent(emp.id);
      falarVozIndex('Indo pra ' + escolhido.nomeEmp + (prod ? (', ' + prod.nome + ' por ' + normalizarPrecoFalaIndex(prod.preco)) : '') + '.');
      setTimeout(() => { window.location.href = url; }, 1100);
    }
    return true;
  }

  const termo = t.replace(/quero|queria|ver|abrir|ir|pra|para|o|a|de|do|da/g, ' ').replace(/\s+/g, ' ').trim();
  if(!termo || termo.length < 3) return false;
  if(t.includes('papo') || t.includes('finalizar') || t.includes('pin')) return false;

  const amb = buscarAmbiguidadesPorTermoIndex(termo);
  const tipos = [];
  if(amb.contatos.length) tipos.push('contato');
  if(amb.produtos.length) tipos.push('produto');
  const empresasSoNome = amb.empresas.filter(e => !amb.contatos.some(c => c.id === e.id));
  if(empresasSoNome.length) tipos.push('empresa');
  else if(amb.empresas.length && amb.produtos.length && amb.contatos.length) {
    // contato e empresa são a mesma ficha; ainda pergunta se também tem produto
  }

  const temContato = amb.contatos.length > 0;
  const temProduto = amb.produtos.length > 0;
  if(temContato && temProduto){
    _estadoDesambiguacaoIndex = { etapa: 'tipo', termo, contatos: amb.contatos, produtos: amb.produtos, empresas: amb.empresas };
    falarVozIndex('Achei isso como contato e como produto' + (amb.empresas.length ? ' e empresa' : '') + '. É contato, produto ou empresa?');
    return true;
  }

  // Achou só como empresa/contato, sem ambiguidade com produto — não pode
  // cair no silêncio (que fazia voltar pro comportamento antigo, sem
  // perguntar nada, e ainda por cima navegava sem avisar)
  if(temContato && !temProduto){
    if(amb.contatos.length === 1){
      // Mostra o card do contato e fala o que dá pra fazer com ele (antes
      // abria o Papo direto, sem perguntar nada)
      const emp = amb.contatos[0];
      const campo = document.getElementById('search');
      if(campo) campo.value = emp.name;
      render();
      _empresaEmFocoIndex = emp;
      setTimeout(() => _focarEmpresaIndex(emp), 300);
      falarVozIndex('Achei ' + emp.name + '. ' + _opcoesEmpresaFalaIndex(emp));
      return true;
    }
    falarVozIndex('Achei ' + amb.contatos.map(e => e.name).join(', ') + '. Fala o nome certinho.');
    return true;
  }

  if(temProduto && amb.produtos.length > 1){
    const empresasDistintas = [...new Set(amb.produtos.map(p => p.profissional_id))];
    if(empresasDistintas.length > 1){
      falarOpcoesProdutoPorEmpresaIndex(amb.produtos);
      return true;
    }
  }
  return false;
}

function acharProfissionalPorNomeVozIndex(nome){
  const n = normalizarTexto(nome);
  if(!n || n.length < 2) return null;
  const ativos = (entries || []).filter(e => e.status_pagamento === 'ativo');
  const exact = ativos.find(e => normalizarTexto(e.name) === n);
  if(exact) return exact;
  const contem = ativos.filter(e => {
    const nn = normalizarTexto(e.name);
    return nn.includes(n) || n.includes(nn);
  });
  if(contem.length === 1) return contem[0];
  const porPalavra = ativos.filter(e => {
    const nn = normalizarTexto(e.name);
    return n.split(/\s+/).filter(w => w.length > 2).some(w => nn.includes(w));
  });
  return porPalavra[0] || contem[0] || null;
}

// O microfone às vezes escuta a própria voz do site junto com a pessoa
// (ex: "modo voz ativado, fala o que você procura... chamar corrida") e o
// comando de verdade ficava perdido no meio. Tira do começo da fala o
// pedaço que é repetição da última coisa que o site falou.
function _tirarEcoDaFalaIndex(transcricao){
  const falado = (typeof _ultimoTextoFaladoIndex === 'string') ? _ultimoTextoFaladoIndex : '';
  if(!falado) return transcricao;
  const tok = t => normalizarTexto(t).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const ouvidoOriginal = String(transcricao || '').trim().split(/\s+/).filter(Boolean);
  const ouvido = ouvidoOriginal.map(w => tok(w).join(''));
  const fala = tok(falado);
  if(ouvido.length < 4 || fala.length < 4) return transcricao;

  // Maior trecho em comum que começa nas 2 primeiras palavras do que foi ouvido
  let melhorFim = -1;
  for(let inicio = 0; inicio < 2 && inicio < ouvido.length; inicio++){
    for(let j = 0; j < fala.length; j++){
      let k = 0;
      while(inicio + k < ouvido.length && j + k < fala.length && ouvido[inicio + k] === fala[j + k]) k++;
      if(k >= 4 && inicio + k > melhorFim) melhorFim = inicio + k;
    }
  }
  if(melhorFim < 0) return transcricao;
  return ouvidoOriginal.slice(melhorFim).join(' ');
}

async function processarComandoVozIndex(transcricao){
  if(_vozIndexSynth) try{ _vozIndexSynth.cancel(); } catch(e){}
  _vozIndexFalando = false;

  const _semEco = _tirarEcoDaFalaIndex(transcricao);
  if(!_semEco.trim()) return; // só era eco do próprio site
  transcricao = _semEco;

  const _textoBiometriaI = normalizarTexto(transcricao);
  const _ehPararI = /\b(fechar|fecha|desligar|desliga|desativar|desativa|sair d[oa]|encerrar|encerra|parar|para|terminar)( o| a)? (comando|modo|funcao|microfone) (de |por |do )?voz\b/.test(_textoBiometriaI) || _textoBiometriaI.includes('parar') || _textoBiometriaI.includes('desativar modo voz') || _textoBiometriaI.includes('desligar') || _textoBiometriaI === 'sair' || _textoBiometriaI.includes('cala boca') || _textoBiometriaI.includes('fica quieto') || _textoBiometriaI.includes('fique quieto');
  if(!_ehPararI && typeof comandoDeVozAutorizado === 'function' && !comandoDeVozAutorizado()){
    return;
  }

  // Prioridade máxima: PIN de destravar
  if(_aguardandoPinParaDestravarIndex && !_modoSomenteVozAtivoIndex){
    _aguardandoPinParaDestravarIndex = false;
  }
  if(_aguardandoPinParaDestravarIndex){
    await processarComandoDesativarSomenteVozIndex(transcricao);
    return;
  }

  const textoNormalizadoDestravar = normalizarTexto(transcricao);
  const pareceDesativarSomenteVozIndex = textoNormalizadoDestravar.includes('desativar') && textoNormalizadoDestravar.includes('voz');
  if(_modoSomenteVozAtivoIndex && (pareceDesativarSomenteVozIndex || textoNormalizadoDestravar.includes('destravar'))){
    await processarComandoDesativarSomenteVozIndex(transcricao);
    return;
  }

  const textoNormalizado = normalizarTexto(transcricao);

  if(await tratarSenhaPorVozIndex(transcricao)) return;
  if(!_estadoCadastroVoz && await tratarLoginPorVozIndex(transcricao)) return;
  // Denúncia por voz em andamento (motivo → explicação → confirmar)
  if(await tratarSairContaPorVozIndex(transcricao)) return;
  if(await tratarStoryFormPorVozIndex(transcricao)) return;
  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && await tratarVideoFormPorVozIndex(transcricao)) return;
  if(typeof tratarDenunciaVozGenerica === 'function' && await tratarDenunciaVozGenerica(transcricao)) return;
  if(typeof tratarAvaliacaoVozGenerica === 'function' && await tratarAvaliacaoVozGenerica(transcricao)) return;
  // Stories / novidades: ver, escolher de quem, e comandos com o story aberto
  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && tratarStoriesPorVozIndex(textoNormalizado)) return;

  // "Meu código GuiaZap" / "código do Papo": fala o código (antes não tinha
  // esse comando e a fala ia parar na Vitrine)
  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && _pedeMeuCodigoGuiaZap(textoNormalizado)){
    await falarMeuCodigoGuiaZapIndex();
    return;
  }
  // Ação pro contato que acabou de ser achado ("whatsapp", "seguir"...)
  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && await tratarAcaoEmpresaEmFocoIndex(transcricao)) return;

  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && tratarFalaIndicacaoIndex(textoNormalizado)) return;
  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && _pedeIndicacaoIndex(textoNormalizado)){
    indicacaoPorVozIndex();
    return;
  }
  // "Falar com o Zeca": pausa a voz da página e o Zeca assume a conversa
  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && typeof pedeFalarComZeca === 'function' && typeof entregarVozAoZeca === 'function'){
    const pedidoZeca = pedeFalarComZeca(textoNormalizado);
    if(pedidoZeca){
      falarVozIndex('Chamando o Zeca...');
      entregarVozAoZeca(pedidoZeca, () => pararModoVozIndex(), () => iniciarModoVozIndex(false));
      return;
    }
  }
  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && /(buscar|busca|procurar|pesquisar|pesquisa|achar)\s+(por|pela|com|com uma|pela)?\s*(foto|imagem|camera|câmera)|tirar (uma )?foto pra (buscar|procurar|pesquisar)|(foto|imagem) (pra|para) (buscar|procurar|pesquisar)/.test(textoNormalizado) && typeof destacarBotaoBuscaPorImagem === 'function'){
    destacarBotaoBuscaPorImagem();
    falarVozIndex('Abri a busca por foto. Toca em "Tirar foto agora" ou em "Escolher da galeria" — o celular só deixa abrir a câmera com um toque. Depois eu digo o que achei.');
    return;
  }
  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && _pedeTrocarSenhaIndex(textoNormalizado)){
    abrirTrocarSenhaPorVozIndex();
    return;
  }
  if(!_estadoCadastroVoz && !_estadoAtendimentoVoz && _pedeConectarMercadoPago(textoNormalizado)){
    await conectarMercadoPagoPorVozIndex();
    return;
  }

  // Se estamos no meio do cadastro de empresa por voz, essa fala pertence
  // a essa etapa — não passa pelos comandos normais
  if(_estadoCadastroVoz){
    await processarEtapaCadastroVoz(transcricao);
    return;
  }

  if(_estadoAtendimentoVoz){
    if(await processarEtapaAtendimentoVoz(transcricao) !== false) return;
    if(/^(cancelar|cancela|sair|deixa|esquece|nenhuma|nao|parar)\b/.test(textoNormalizado)){ falarVozIndex('Ok, cancelei.'); return; }
    return processarComandoVozIndex(transcricao); // saiu da pergunta: roda o comando do zero
  }

  if(await tratarPapoOuCompraNoIndex(transcricao, textoNormalizado)) return;
  if(await tratarDesambiguacaoNomeIndex(transcricao, textoNormalizado)) return;

  if(_estadoMotoboysVoz){
    if(await processarComandoMotoboysVoz(transcricao) !== false) return;
    if(/^(cancelar|cancela|sair|deixa|esquece|nenhuma|nao|parar)\b/.test(textoNormalizado)){ falarVozIndex('Ok, cancelei.'); return; }
    return processarComandoVozIndex(transcricao); // saiu da pergunta: roda o comando do zero
  }

  if(_estadoChamarFreteVoz){
    await processarEtapaChamarFretePorVoz(transcricao);
    return;
  }

  const matchFazerPedido = textoNormalizado.match(/fazer pedido (com|na|no) (.+)/) || textoNormalizado.match(/comprar (com|na|no) (.+)/);
  if(matchFazerPedido){
    const nomeEmpresa = matchFazerPedido[2].trim();
    const empresa = entries.find(e => e.status_pagamento === 'ativo' && e.plano === 'vendas' && (normalizarTexto(e.name).includes(nomeEmpresa) || nomeEmpresa.includes(normalizarTexto(e.name))));
    if(!empresa){ falarVozIndex('Não achei essa empresa com Vitrine ativa. Fala o nome de novo.'); return; }
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    falarVozIndex(`Indo pra Vitrine de ${empresa.name}...`);
    setTimeout(() => { window.location.href = `vitrine.html?empresa=${empresa.id}`; }, 1200);
    return;
  }

  // Navegação — aceita forma curta ("vitrine") e completa ("ir pra vitrine")
  const irPara = (url, fala) => {
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    falarVozIndex(fala);
    setTimeout(() => { window.location.href = url; }, 1200);
  };

  if(
    textoNormalizado === 'vitrine' ||
    textoNormalizado.includes('ir para vitrine') ||
    textoNormalizado.includes('ir pra vitrine') ||
    textoNormalizado.includes('ver vitrine') ||
    textoNormalizado.includes('abrir vitrine') ||
    textoNormalizado.includes('vai pra vitrine') ||
    textoNormalizado.includes('vai para vitrine')
  ){
    irPara('vitrine.html', 'Indo pra Vitrine...');
    return;
  }

  if(
    textoNormalizado === 'pedidos' ||
    textoNormalizado.includes('ir para pedidos') ||
    textoNormalizado.includes('ir pra pedidos') ||
    textoNormalizado.includes('meus pedidos') ||
    textoNormalizado.includes('abrir pedidos') ||
    textoNormalizado.includes('ver pedidos')
  ){
    irPara('pedidos.html', 'Indo pra tela de pedidos...');
    return;
  }

  if(
    textoNormalizado === 'curriculo' ||
    textoNormalizado === 'currículo' ||
    textoNormalizado.includes('ir para curriculo') ||
    textoNormalizado.includes('ir pra curriculo') ||
    textoNormalizado.includes('meu curriculo') ||
    textoNormalizado.includes('fazer curriculo') ||
    textoNormalizado.includes('abrir curriculo')
  ){
    irPara('curriculo.html', 'Indo pra tela de currículo...');
    return;
  }

  if(
    textoNormalizado === 'vagas' ||
    textoNormalizado.includes('ir para vagas') ||
    textoNormalizado.includes('ir pra vagas') ||
    textoNormalizado.includes('ver vagas') ||
    textoNormalizado.includes('abrir vagas') ||
    textoNormalizado.includes('contrata se') ||
    textoNormalizado.includes('contrata-se')
  ){
    irPara('vagas.html', 'Indo pra tela de vagas...');
    return;
  }

  // Comando de navegação universal (versão rápida, só lista local) —
  // tenta primeiro aqui pra não gastar IA em pedidos óbvios. Se não bater
  // com nada, mais adiante (perto do final) tenta de novo com a versão
  // que usa IA, antes de desistir e cair na busca cega.
  if(typeof verificarNavegacaoUniversalPorVoz === 'function'){
    const destinoUniversal = verificarNavegacaoUniversalPorVoz(textoNormalizado, 'index.html');
    if(destinoUniversal){
      irPara(destinoUniversal.url, destinoUniversal.fala);
      return;
    }
  }

  if(
    textoNormalizado === 'papo' ||
    textoNormalizado === 'chat' ||
    textoNormalizado.includes('abrir papo') ||
    textoNormalizado.includes('abrir chat') ||
    textoNormalizado.includes('ir pro papo') ||
    textoNormalizado.includes('ir para o papo')
  ){
    irPara('chat.html', 'Abrindo o Papo...');
    return;
  }

  if(
    textoNormalizado === 'agenda' ||
    textoNormalizado.includes('abrir agenda') ||
    textoNormalizado.includes('ver agenda') ||
    textoNormalizado.includes('ir pra agenda')
  ){
    irPara('agenda.html', 'Indo pra agenda...');
    return;
  }

  const _PALAVRAS_GATILHO_FRETE = [
    'preciso de uma moto', 'preciso de um carro', 'preciso de um motoboy', 'preciso de uma motoboy',
    'chamar frete', 'chamar uma corrida', 'chamar corrida', 'quero um motoboy', 'quero uma moto',
    'preciso de uma corrida', 'preciso de entrega', 'preciso de um frete', 'preciso de frete',
    'quero fazer uma entrega', 'quero mandar uma encomenda', 'preciso mandar uma encomenda',
    'preciso enviar um pacote', 'quero enviar um pacote', 'preciso transportar', 'quero transportar',
    'alguem pode buscar', 'alguem pode levar', 'preciso que busquem', 'preciso que levem',
    'tem motoboy disponivel', 'tem moto disponivel', 'tem entregador disponivel', 'tem carro disponivel',
    'quero pedir uma corrida', 'preciso de transporte', 'quero um frete', 'chama um motoboy',
    'chama uma moto', 'quero fazer um frete', 'preciso fazer uma entrega', 'preciso de carreto',
    'quero um carreto', 'preciso de mudanca pequena'
  ];
  const _ehGatilhoFrete = _PALAVRAS_GATILHO_FRETE.some(p => textoNormalizado.includes(p)) || textoNormalizado === 'motoboy' || textoNormalizado === 'entregador' || textoNormalizado === 'frete' || textoNormalizado === 'carreto';

  if(_ehGatilhoFrete){
    iniciarChamarFretePorVoz();
    return;
  }

  if(
    textoNormalizado.includes('banco de entregadores') || textoNormalizado.includes('ver entregadores') ||
    textoNormalizado.includes('lista de entregadores') || textoNormalizado.includes('procurar entregador')
  ){
    irPara('banco-entregadores.html', 'Abrindo o Banco de Entregadores...');
    return;
  }

  if(textoNormalizado.includes('gerenciar motoboys') || textoNormalizado.includes('meus motoboys') || textoNormalizado.includes('gerenciar entregadores')){
    await iniciarGerenciarMotoboysPorVoz();
    return;
  }

  if(textoNormalizado.includes('configurar atendimento') || textoNormalizado.includes('atendimento automatico')){
    await iniciarConfigAtendimentoPorVoz();
    return;
  }

  if(textoNormalizado.includes('cadastrar empresa') || textoNormalizado.includes('criar empresa') || textoNormalizado.includes('cadastrar minha empresa')){
    iniciarCadastroPorVoz();
    return;
  }

  if((textoNormalizado.includes('somente') && textoNormalizado.includes('voz')) || textoNormalizado.includes('bloquear toque') || textoNormalizado.includes('travar tela')){
    ativarModoSomenteVozIndex();
    return;
  }

  if(textoNormalizado.includes('ler resultados') || textoNormalizado.includes('quais sao') || textoNormalizado.includes('quais são') || textoNormalizado === 'resultados'){
    falarVozIndex(lerResultadosBuscaIndex());
    return;
  }

  // Comandos locais instantâneos
  if(textoNormalizado.includes('limpar busca') || textoNormalizado.includes('nova busca') || textoNormalizado === 'limpar'){
    document.getElementById('search').value = '';
    render();
    falarVozIndex('Busca limpa.');
    return;
  }
  // "desligar"/"sair"/"desativar modo voz" desliga de vez — "parar" sozinho
  // só confirma e mantém o modo voz ativo, pronto pro próximo comando
  if(/\b(fechar|fecha|desligar|desliga|desativar|desativa|sair d[oa]|encerrar|encerra|parar|para|terminar)( o| a)? (comando|modo|funcao|microfone) (de |por |do )?voz\b/.test(textoNormalizado) || textoNormalizado.includes('desativar modo voz') || textoNormalizado.includes('desligar') || textoNormalizado === 'sair' || textoNormalizado.includes('cala boca') || textoNormalizado.includes('fica quieto') || textoNormalizado.includes('fique quieto')){
    falarVozIndex('Modo voz desativado.');
    setTimeout(pararModoVozIndex, 1500);
    return;
  }
  if(textoNormalizado === 'parar'){
    falarVozIndex('Ok. Modo voz continua ativo, pode pedir outra coisa.');
    return;
  }

  const STOP_VOZ_INDEX = ['quero','queria','comprar','compra','ver','abrir','ir','pra','para','pro','no','na','com','um','uma','o','a','os','as','de','do','da','dos','das','empresa','contato','profissional','procura','procurar','busca','buscar','me','mostra','mostrar'];

  function acharProfissionalPorNomeVoz(nome){
    const n = normalizarTexto(nome);
    if(!n || n.length < 2) return null;
    const ativos = (entries || []).filter(e => e.status_pagamento === 'ativo');
    const exact = ativos.find(e => normalizarTexto(e.name) === n);
    if(exact) return exact;
    const contem = ativos.filter(e => {
      const nn = normalizarTexto(e.name);
      return nn.includes(n) || n.includes(nn);
    });
    if(contem.length === 1) return contem[0];
    // Antes pegava a PRIMEIRA empresa com qualquer palavra igual — "mercearia
    // peixes bar" caía na "Mercearia juncos". Agora dá nota pelo nome todo
    // (inclusive nome grudado, tipo "Merceariapexesbar") e pega a mais parecida.
    const notas = ativos.map(e => ({ e, nota: _notaNomeFaladoIndex(n, normalizarTexto(e.name)) })).sort((a, b) => b.nota - a.nota);
    // Falou só "mercearia" e tem duas: não escolhe sozinho (a busca lista as duas)
    if(contem.length > 1 && notas[0].nota < 0.9) return null;
    if(notas.length && notas[0].nota >= 0.6) return notas[0].e;
    return contem[0] || null;
  }

  function _notaNomeFaladoIndex(fala, nome){
    const som = w => w.replace(/ph/g, 'f').replace(/ch/g, 'x').replace(/lh/g, 'li').replace(/nh/g, 'ni').replace(/h/g, '')
      .replace(/y/g, 'i').replace(/w/g, 'v').replace(/k/g, 'c').replace(/qu/g, 'c').replace(/[sz]/g, 's').replace(/(.)\1+/g, '$1').replace(/e/g, 'i').replace(/o/g, 'u');
    const dist = (a, b) => {
      const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
      for(let j = 1; j <= b.length; j++) d[0][j] = j;
      for(let i = 1; i <= a.length; i++) for(let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      return d[a.length][b.length];
    };
    const sim = (a, b) => 1 - dist(a, b) / Math.max(a.length, b.length, 1);
    const fw = fala.split(/\s+/).filter(w => w.length > 1).map(som);
    const nw = nome.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 1).map(som);
    if(!fw.length || !nw.length) return 0;
    const porPalavra = fw.map(f => Math.max(...nw.map(x => sim(f, x)))).reduce((a, b) => a + b, 0) / fw.length;
    // palavra do nome que a pessoa NÃO falou pesa contra (Mercearia "juncos")
    const cobertura = nw.map(x => Math.max(...fw.map(f => sim(f, x)))).reduce((a, b) => a + b, 0) / nw.length;
    const junto = sim(fw.join(''), nw.join(''));
    return Math.max((porPalavra + cobertura) / 2, junto);
  }

  function irAoProfissionalVoz(e, falaExtra){
    cadastroCompartilhadoId = e.id;
    _ultimoContatoVozIndex = e;
    // Deixa esse contato "em foco": sem isso, "mais opções" (a pergunta que
    // a própria voz faz logo abaixo) não sabia de quem era e virava busca de
    // produto, indo pra Vitrine
    _empresaEmFocoIndex = e;
    const campo = document.getElementById('search');
    if(campo) campo.value = e.name;
    render();
    try{ history.replaceState({}, '', 'index.html?p=' + encodeURIComponent(e.id)); } catch(err){}
    const card = document.querySelector('#list .card-profissional');
    if(card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const cat = e.cat ? (', ' + e.cat) : '';
    const cidade = e.cidade ? (', em ' + e.cidade) : '';
    if(!empresaTemProdutoNoIndex(e.id)){
      // Antes abria o Papo direto, sem perguntar. Agora fala as opções
      // (contato, mais opções…) e espera a pessoa escolher
      falarVozIndex((falaExtra ? falaExtra + ' ' : '') + e.name + cat + cidade + '. ' + _opcoesEmpresaFalaIndex(e));
      return;
    }
    _estadoPessoaIndexVoz = { empresa: e, etapa: 'compra_ou_conversar' };
    falarVozIndex((falaExtra ? falaExtra + ' ' : '') + e.name + cat + cidade + '. Tem produto à venda. Quer comprar, conversar no Papo, ou ouvir mais opções?');
  }

  function irAoMenuEmpresaVoz(e, termoProduto){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    localStorage.setItem('guiazap_quer_voz', '1');
    let url = 'vitrine.html?empresa=' + encodeURIComponent(e.id);
    falarVozIndex('Abrindo o cardápio de ' + e.name + (termoProduto ? (', procurando ' + termoProduto) : '') + '.');
    setTimeout(() => { window.location.href = url; }, 1100);
  }

  // "manicure da maria", "lanche do alex", "empresa y"
  let nomeAlvo = '';
  const matchDe = textoNormalizado.match(/\b(?:do|da|de|dos|das|no|na|nos|nas)\s+([a-z0-9][a-z0-9\s]{1,40})$/);
  if(matchDe) nomeAlvo = matchDe[1].trim();

  const textoSemAlvo = nomeAlvo
    ? textoNormalizado.replace(new RegExp('\\b(?:do|da|de|dos|das|no|na|nos|nas)\\s+' + nomeAlvo.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&') + '$'), '').trim()
    : textoNormalizado;

  const palavrasPedido = textoSemAlvo.split(/\s+/).map(w => w.replace(/[^\wáéíóúâêôãõç]/gi,'')).filter(w => w.length > 1 && !STOP_VOZ_INDEX.includes(w));
  const termoPedido = palavrasPedido.join(' ');

  const ehPedidoCardapio = textoNormalizado.includes('comprar') || textoNormalizado.includes('lanche') || textoNormalizado.includes('pastel') || textoNormalizado.includes('pizza') || textoNormalizado.includes('dog') || textoNormalizado.includes('cardapio') || textoNormalizado.includes('cardápio') || textoNormalizado.includes('menu') || textoNormalizado.includes('vitrine');

  if(nomeAlvo){
    const empresa = acharProfissionalPorNomeVoz(nomeAlvo);
    if(empresa){
      if(ehPedidoCardapio || (empresa.plano === 'vendas' && (textoNormalizado.includes('comprar') || textoNormalizado.includes('lanche') || textoNormalizado.includes('pedido')))){
        irAoMenuEmpresaVoz(empresa, termoPedido);
        return;
      }
      irAoProfissionalVoz(empresa, termoPedido ? ('Achei ' + termoPedido + ' em') : 'Achei');
      return;
    }
  }

  // Nome de empresa/pessoa falado direto: "quero a maria", "empresa alex"
  if(termoPedido){
    const empresaDireta = acharProfissionalPorNomeVoz(termoPedido);
    if(empresaDireta && (normalizarTexto(empresaDireta.name).includes(termoPedido) || termoPedido.includes(normalizarTexto(empresaDireta.name).split(' ')[0]) || _notaNomeFaladoIndex(termoPedido, normalizarTexto(empresaDireta.name)) >= 0.8)){
      if(ehPedidoCardapio && empresaDireta.plano === 'vendas'){
        irAoMenuEmpresaVoz(empresaDireta, '');
        return;
      }
      irAoProfissionalVoz(empresaDireta, 'Achei');
      return;
    }
  }


  function classificarPedidoVoz(termo){
    const q = normalizarTexto(termo);
    if(!q) return 'nada';
    const palavrasContato = ['empresa','contato','profissional','dentista','medico','medica','barbeiro','manicure','eletricista','advogado','mecanico','oficina','padaria','farmacia','igreja','escola'];
    if(palavrasContato.some(w => q.includes(w))) return 'contato';
    if(q.includes('comprar') || q.includes('cardapio') || q.includes('cardápio') || q.includes('menu') || q.includes('vitrine') || q.includes('produto')) return 'produto';
    const nContato = (entries || []).filter(e => e.status_pagamento === 'ativo' && (
      normalizarTexto(e.name).includes(q) || normalizarTexto(e.cat).includes(q) ||
      normalizarTexto(e.cidade).includes(q) || normalizarTexto(e.bairro).includes(q)
    )).length;
    const nProd = (produtosParaBuscaPrincipal || []).filter(p =>
      normalizarTexto(p.nome).includes(q) || normalizarTexto(p.marca).includes(q) || normalizarTexto(p.categoria).includes(q)
    ).length;
    if(nContato > 0 && nProd === 0) return 'contato';
    if(nProd > 0 && nContato === 0) return 'produto';
    if(nContato > 0) return 'contato';
    if(nProd > 0) return 'produto';
    return 'contato';
  }

  const palavrasComandoComplexo = ['chamar', 'ligar', 'whatsapp', 'conversar', 'falar com', 'manda mensagem', 'filtrar cidade', 'na cidade'];
  const pareceComandoComplexo = palavrasComandoComplexo.some(p => textoNormalizado.includes(p));
  const termoBuscaLocal = termoPedido || transcricao.trim();

  if(!pareceComandoComplexo && termoBuscaLocal.length >= 2 && termoBuscaLocal.length <= 60){
    const tipoPedido = classificarPedidoVoz(termoPedido || termoBuscaLocal);
    if(tipoPedido === 'produto'){
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      localStorage.setItem('guiazap_busca_vitrine', termoPedido || termoBuscaLocal);
      falarVozIndex('Isso é produto. Abrindo a vitrine.');
      setTimeout(() => { window.location.href = 'vitrine.html'; }, 900);
      return;
    }
    cadastroCompartilhadoId = null;
    try{ history.replaceState({}, '', 'index.html'); } catch(e){}
    document.getElementById('search').value = termoBuscaLocal;
    const campoCidade = document.getElementById('gz-localidade-busca');
    const campoBairro = document.getElementById('filter-bairro');
    if(campoCidade) campoCidade.value = '';
    if(campoBairro) campoBairro.value = '';
    render();
    const cards = document.querySelectorAll('#list .card-profissional');
    if(cards.length === 1){
      const unicos = (entries || []).filter(e => e.status_pagamento === 'ativo' && (
        normalizarTexto(e.name).includes(normalizarTexto(termoBuscaLocal)) ||
        normalizarTexto(e.cat).includes(normalizarTexto(termoBuscaLocal))
      ));
      if(unicos.length === 1){
        irAoProfissionalVoz(unicos[0], 'Só achei um resultado:');
        return;
      }
    }
    // Fala sobre o contato que acabou de ser mostrado ("opções daquele
    // contato", "dele"...) não é produto — não manda pra Vitrine
    if(cards.length === 0 && _empresaEmFocoIndex && /\b(opcoes|opcao|contato|dele|dela|daquele|daquela|desse|dessa|esse|essa|ele|ela)\b/.test(normalizarTexto(termoBuscaLocal))){
      document.getElementById('search').value = _empresaEmFocoIndex.name || '';
      render();
      _focarEmpresaIndex(_empresaEmFocoIndex);
      falarVozIndex(_empresaEmFocoIndex.name + '. ' + _opcoesCompletasEmpresaFalaIndex(_empresaEmFocoIndex));
      return;
    }
    if(cards.length === 0){
      // Nenhum contato E nenhum produto com esse nome: provavelmente é o
      // nome de uma pessoa. Antes mandava pra Vitrine achando que era produto.
      const qProd = normalizarTexto(termoBuscaLocal);
      const temProduto = (produtosParaBuscaPrincipal || []).some(p => normalizarTexto(p.nome).includes(qProd) || normalizarTexto(p.marca).includes(qProd) || normalizarTexto(p.categoria).includes(qProd));
      if(!temProduto){
        falarVozIndex('Não achei ninguém chamado ' + termoBuscaLocal + ' entre as empresas e profissionais do GuiaZap. Se é uma pessoa do Papo, fala "conversar com ' + termoBuscaLocal + '". Se é um produto, fala "procurar ' + termoBuscaLocal + ' na vitrine".');
        return;
      }
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      localStorage.setItem('guiazap_busca_vitrine', termoBuscaLocal);
      falarVozIndex('Isso parece produto. Levando você pra vitrine, procurar ' + termoBuscaLocal + '.');
      setTimeout(() => { window.location.href = 'vitrine.html'; }, 1100);
      return;
    }
    if(cards[0]) cards[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
    falarVozIndex(lerResultadosBuscaIndex());
    return;
  }

  document.getElementById('voz-index-status').textContent = '🤔 Pensando...';
  document.getElementById('voz-index-indicador').style.background = '#e91e63';

  try{
    // Manda só as primeiras 30 empresas visíveis na tela agora, pra IA
    // conseguir identificar qual abrir/ligar se a pessoa pedir isso
    const empresasVisiveis = entries.filter(e => e.status_pagamento === 'ativo').slice(0, 30).map(e => ({ id: e.id, name: e.name, cat: e.cat, cidade: e.cidade }));

    const resp = await fetch('/.netlify/functions/interpretar-comando-voz-index', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: transcricao, empresasVisiveis })
    });
    const resultado = await resp.json();

    if(!resp.ok){
      // Fallback: se a IA falhar, tenta buscar o que a pessoa falou
      document.getElementById('search').value = termoBuscaLocal;
      render();
      falarVozIndex(lerResultadosBuscaIndex());
      return;
    }

    // Se a IA de busca/produto não entendeu, tenta a navegação universal
    // COM IA antes de desistir — sem isso, frases tipo "obrigado" ou "tá
    // bom" (que não são busca nem navegação) acabavam virando uma busca
    // cega e mostrando resultado aleatório sem sentido nenhum.
    if(resultado.action === 'NENHUMA'){
      if(typeof verificarNavegacaoUniversalPorVozComIA === 'function'){
        const destinoIA = await verificarNavegacaoUniversalPorVozComIA(textoNormalizado, transcricao, 'index.html');
        if(destinoIA && destinoIA.url){
          irPara(destinoIA.url, destinoIA.fala);
          return;
        }
        if(destinoIA && destinoIA.fala){
          falarVozIndex(destinoIA.fala);
          return;
        }
      }

      // Antes de cair na busca cega, tenta o Zeca completo — ele sabe
      // achar empresa de verdade no banco, dar dica de currículo, tirar
      // dúvida sobre pacotes etc. É o último recurso antes de desistir,
      // então só roda quando nada mais específico da tela reconheceu o
      // comando (não troca nada do que já funcionava antes).
      try{
        const respZeca = await fetch('/.netlify/functions/zeca-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mensagem: transcricao })
        });
        const dadosZeca = await respZeca.json();
        if(respZeca.ok && dadosZeca.resposta){
          falarVozIndex(dadosZeca.resposta);
          return;
        }
      } catch(eZeca){
        console.warn('Zeca não respondeu no modo voz, caindo pra busca local', eZeca);
      }

      if(termoBuscaLocal.length >= 2){
        document.getElementById('search').value = termoBuscaLocal;
        render();
        falarVozIndex(lerResultadosBuscaIndex());
        return;
      }
      falarVozIndex('Não entendi. Pode repetir de outro jeito?');
      return;
    }

    executarAcaoVozIndex(resultado);
  } catch(e){
    console.error(e);
    // Fallback offline: busca o que foi falado
    document.getElementById('search').value = termoBuscaLocal;
    render();
    falarVozIndex(lerResultadosBuscaIndex());
  }
}

// ---- Contato em foco: quando a busca por voz acha UM contato, fala o
// que dá pra fazer com ele e entende a escolha ("whatsapp", "seguir",
// "avaliar"...) sem precisar repetir o nome
let _empresaEmFocoIndex = null;
const _EVENTO_FALSO_VOZ = { stopPropagation(){}, preventDefault(){} };

function _limparFalaIndex(x){
  return normalizarTexto(x).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function _ehDonoIndex(e){ return !!(currentUser && e && e.user_id === currentUser.id); }

// Primeiro uma pergunta simples ("contato ou pedido?"); a lista completa
// só se a pessoa pedir "mais opções" — antes já despejava tudo de uma vez
function _opcoesEmpresaFalaIndex(e){
  if(_ehDonoIndex(e)) return _opcoesCompletasEmpresaFalaIndex(e);
  const vende = e.plano === 'vendas' || empresaTemProdutoNoIndex(e.id);
  return 'Você quer entrar em contato' + (vende ? ', fazer um pedido' : '') + ', ou ouvir mais opções?';
}

function _opcoesCompletasEmpresaFalaIndex(e){
  const dono = _ehDonoIndex(e);
  const op = [];
  if(e.whatsapp) op.push('chamar no WhatsApp');
  if(!dono) op.push('chat pelo Papo', 'pedir orçamento');
  if(e.plano === 'vendas' || empresaTemProdutoNoIndex(e.id)) op.push('ver produtos');
  op.push('compartilhar', 'enviar no chat');
  if(!dono && ehPremiumOuVendas(e.plano)) op.push(seguindoEmpresas.has(e.id) ? 'deixar de seguir' : 'seguir');
  op.push(favoritosEmpresas.has(e.id) ? 'tirar dos favoritos' : 'favoritar');
  if(!dono && !jaAvaliou(e.id)) op.push('avaliar');
  if(dono) op.push('editar', 'ver denúncias', 'ver mensagens');
  else op.push('reclamar ou sugerir', 'denunciar');
  return 'Dá pra: ' + op.slice(0, -1).join(', ') + ', ou ' + op[op.length - 1] + '.';
}

function _cardDaEmpresaIndex(id){
  const b = document.querySelector('#list [onclick^="toggleFavorito"][onclick*="\'' + id + '\'"]');
  return b ? b.closest('.card-profissional') : null;
}

function _focarEmpresaIndex(e){
  _empresaEmFocoIndex = e || null;
  const card = e ? _cardDaEmpresaIndex(e.id) : null;
  if(card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function _mostrarCaixaIndex(idCaixa){
  const box = document.getElementById(idCaixa);
  if(box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// Devolve true se a fala era uma ação pro contato em foco
function _cfgAvaliacaoEmpresaVozIndex(e){
  return {
    nome: e.name,
    boxId: 'review-box-' + e.id,
    comentarioId: 'review-comentario-' + e.id,
    msgId: 'review-msg-' + e.id,
    selecionarNota: n => selecionarNota(e.id, n),
    enviar: () => enviarAvaliacao(e.id),
    falar: falarVozIndex
  };
}
window._acharAvaliacaoAbertaVoz = function(){
  const aberta = Array.from(document.querySelectorAll('[id^="review-box-"]')).find(b => b.style.display !== 'none');
  if(!aberta) return null;
  const id = aberta.id.replace('review-box-', '');
  const e = (typeof entries !== 'undefined' ? entries : []).find(x => String(x.id) === id);
  return e ? _cfgAvaliacaoEmpresaVozIndex(e) : null;
};

async function tratarAcaoEmpresaEmFocoIndex(transcricao){
  const e = _empresaEmFocoIndex;
  if(!e) return false;
  const t = _limparFalaIndex(transcricao);
  if(!t || /codigo/.test(t)) return false;
  const dono = _ehDonoIndex(e);
  // "Mais opções" vale mesmo em frase comprida ("eu quero ouvir mais opções
  // daquele contato") — antes passava de 6 palavras, virava busca de
  // produto e ia pra Vitrine
  if(/\b(mais|outras|todas as|outra) (opcoes|opcao|coisas)\b|\bo que mais\b|\b(ouvir|ver|quero|me fala|fala) (as )?(opcoes|opcao)\b/.test(t)){
    falarVozIndex(_opcoesCompletasEmpresaFalaIndex(e));
    return true;
  }
  if(t.split(' ').length > 6) return false;

  if(/^(quais|que|o que) (sao as )?(opcoes|da pra fazer|posso fazer)|^(opcoes|ver opcoes|repete|repetir)$/.test(t)){
    falarVozIndex(e.name + '. ' + _opcoesEmpresaFalaIndex(e));
    return true;
  }
  if(/\b(mais opcoes|outras opcoes|todas as opcoes|mais coisas|o que mais)\b/.test(t)){
    falarVozIndex(_opcoesCompletasEmpresaFalaIndex(e));
    return true;
  }
  if(/^(entrar em contato|contato|contatar|falar|quero falar|falar com eles?|falar com a loja|conversar|entrar em contato com eles?)$/.test(t) && !dono){
    const op = [];
    if(e.whatsapp) op.push('"WhatsApp"');
    op.push('"Papo", pra conversar aqui no GuiaZap', '"orçamento", pra pedir um preço');
    falarVozIndex('Contato com ' + e.name + ': fala ' + op.join(', ') + '.');
    return true;
  }
  if(/\b(pedido|pedir|encomendar|encomenda|fazer um pedido|comprar|compra)\b/.test(t) && !/orcamento/.test(t) && !dono){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    if(e.plano === 'vendas' || empresaTemProdutoNoIndex(e.id)){
      falarVozIndex('Abrindo os produtos de ' + e.name + ' pra você escolher...');
      setTimeout(() => { window.location.href = 'vitrine.html?empresa=' + e.id; }, 1500);
    } else {
      falarVozIndex(e.name + ' não tem produtos na Vitrine, então o pedido é pela conversa. Abrindo o Papo com a mensagem "Olá! Quero fazer um pedido."');
      setTimeout(() => { window.location.href = 'chat.html?empresa=' + e.id + '&msg=' + encodeURIComponent('Olá! Quero fazer um pedido.'); }, 3500);
    }
    return true;
  }
  if(/^(enviar|envia|mandar|manda)( no| pelo)? (chat|papo)$/.test(t)){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
    falarVozIndex('Abrindo o Papo pra mandar o contato de ' + e.name + '...');
    setTimeout(() => compartilharNoChat(window.location.origin + '/index.html?p=' + e.id, e.name), 1500);
    return true;
  }
  if(/^(compartilhar|compartilha|divulgar)\b/.test(t)){
    const link = window.location.origin + '/index.html?p=' + e.id;
    const texto = 'Confira ' + e.name + ' no GuiaZap!';
    if(/whats ?app|zap/.test(t)){
      falarVozIndex('Abrindo o WhatsApp pra mandar ' + e.name + '. Lá é só escolher pra quem.');
      setTimeout(() => { (typeof abrirWhatsappGuiaZap === 'function' ? abrirWhatsappGuiaZap : (u => { window.location.href = u; }))(typeof urlWhatsappCompartilhar === 'function' ? urlWhatsappCompartilhar(texto + ' ' + link) : 'https://wa.me/?text=' + encodeURIComponent(texto) + '%20' + encodeURIComponent(link)); }, 2000);
      return true;
    }
    const extra = document.getElementById('opcoes-extra-' + e.id);
    if(extra && extra.style.display === 'none') toggleOpcoesExtra(e.id);
    const menu = document.getElementById('menu-compartilhar-cad-' + e.id);
    if(menu && menu.style.display !== 'block') toggleMenuCompartilharCadastro(e.id, e.name);
    _mostrarCaixaIndex('menu-compartilhar-cad-' + e.id);
    falarVozIndex('Abri as opções de compartilhar ' + e.name + ': WhatsApp, Facebook, Telegram ou copiar link. Toca na que quiser, ou fala "compartilhar no WhatsApp".');
    return true;
  }
  if(/\b(whats ?app|zap)\b/.test(t) || /^(ligar|chamar|falar com ele|falar com ela)$/.test(t)){
    executarAcaoVozIndex({ action: 'ABRIR_WHATSAPP', params: { id: e.id } });
    return true;
  }
  if(/\b(chat|papo|conversar)\b/.test(t) && !dono){
    executarAcaoVozIndex({ action: 'ABRIR_CHAT', params: { id: e.id } });
    return true;
  }
  if(/orcamento/.test(t) && !dono){
    toggleOrcamentoOpcoes(e.id);
    _mostrarCaixaIndex('orcamento-opcoes-' + e.id);
    falarVozIndex('Pedir orçamento pra ' + e.name + ' pelo WhatsApp ou pelo Papo? Fala "WhatsApp" ou "Papo".');
    return true;
  }
  if(/\b(produtos|vitrine|cardapio|comprar)\b/.test(t) && (e.plano === 'vendas' || empresaTemProdutoNoIndex(e.id))){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
    falarVozIndex('Abrindo os produtos de ' + e.name + '...');
    setTimeout(() => { window.location.href = 'vitrine.html?empresa=' + e.id; }, 1500);
    return true;
  }
  if(/^(seguir|segue|deixar de seguir|parar de seguir)$/.test(t) && !dono){
    if(!ehPremiumOuVendas(e.plano)){ falarVozIndex('Esse contato não tem a opção de seguir.'); return true; }
    if(!currentUser){ falarVozIndex('Pra seguir, entra na sua conta primeiro.'); return true; }
    const ja = seguindoEmpresas.has(e.id);
    await toggleSeguir(e.id, _EVENTO_FALSO_VOZ);
    falarVozIndex(ja ? 'Você deixou de seguir ' + e.name + '.' : 'Agora você segue ' + e.name + '. Vai ver as novidades.');
    return true;
  }
  if(/^(favoritar|favorita|salvar nos favoritos|adicionar aos favoritos|desfavoritar|tirar dos favoritos)$/.test(t)){
    const ja = favoritosEmpresas.has(e.id);
    toggleFavorito(e.id, _EVENTO_FALSO_VOZ);
    falarVozIndex(ja ? 'Tirei ' + e.name + ' dos favoritos.' : 'Coloquei ' + e.name + ' nos favoritos.');
    return true;
  }
  if(/^(avaliar|avalia|dar nota|deixar avaliacao)$/.test(t)){
    if(dono){ falarVozIndex('Esse cadastro é seu, não dá pra avaliar.'); return true; }
    if(jaAvaliou(e.id)){ falarVozIndex('Você já avaliou ' + e.name + '.'); return true; }
    _mostrarCaixaIndex('review-box-' + e.id);
    if(typeof iniciarAvaliacaoVozGenerica === 'function'){
      iniciarAvaliacaoVozGenerica(_cfgAvaliacaoEmpresaVozIndex(e));
    } else {
      abrirAvaliacao(e.id);
      falarVozIndex('Abri a avaliação de ' + e.name + '. Toca nas estrelas, escreve se quiser, e toca em Enviar avaliação.');
    }
    return true;
  }
  if(/^denunciar$/.test(t) && !dono){
    const extra = document.getElementById('opcoes-extra-' + e.id);
    if(extra && extra.style.display === 'none') toggleOpcoesExtra(e.id);
    _mostrarCaixaIndex('denuncia-box-' + e.id);
    if(typeof iniciarDenunciaVozGenerica === 'function'){
      iniciarDenunciaVozGenerica({
        nome: e.name,
        selectId: 'denuncia-motivo-' + e.id,
        descricaoId: 'denuncia-descricao-' + e.id,
        msgId: 'denuncia-msg-' + e.id,
        boxId: 'denuncia-box-' + e.id,
        enviar: () => enviarDenuncia(e.id),
        falar: falarVozIndex
      });
    } else {
      abrirDenuncia(e.id);
      falarVozIndex('Abri a denúncia de ' + e.name + '. Escolhe o motivo na tela e toca em Enviar denúncia.');
    }
    return true;
  }
  if(/\b(reclamar|reclamacao|sugerir|sugestao)\b/.test(t) && !dono){
    const extra = document.getElementById('opcoes-extra-' + e.id);
    if(extra && extra.style.display === 'none') toggleOpcoesExtra(e.id);
    abrirMensagemEmpresa(e.id);
    _mostrarCaixaIndex('mensagem-box-' + e.id);
    falarVozIndex('Abri a mensagem pra ' + e.name + '. Escolhe se é reclamação ou sugestão, escreve e envia.');
    return true;
  }
  if(dono && /^(editar|edita|alterar)$/.test(t)){
    falarVozIndex('Abrindo a edição de ' + e.name + '...');
    editEntry(e.id);
    return true;
  }
  if(dono && /^(ver )?denuncias?( recebidas)?$/.test(t)){
    await toggleDenunciasRecebidas(e.id);
    _mostrarCaixaIndex('denuncias-recebidas-' + e.id);
    const box = document.getElementById('denuncias-recebidas-' + e.id);
    const txt = box ? box.innerText.trim() : '';
    falarVozIndex(txt ? txt.slice(0, 400) : 'Abri as denúncias recebidas.');
    return true;
  }
  if(dono && /^(ver )?mensagens?( recebidas)?$/.test(t)){
    await toggleMensagensRecebidas(e.id);
    _mostrarCaixaIndex('mensagens-recebidas-' + e.id);
    const box = document.getElementById('mensagens-recebidas-' + e.id);
    const txt = box ? box.innerText.trim() : '';
    falarVozIndex(txt ? txt.slice(0, 400) : 'Abri as mensagens recebidas.');
    return true;
  }
  return false;
}

function lerResultadosBuscaIndex(){
  const cards = document.querySelectorAll('#list .card-profissional .info h3');
  const nomes = Array.from(cards).slice(0, 5).map(h3 => {
    // Pega só o primeiro texto (o nome em si), ignorando os selinhos (✅ Verificada, 👑 Premium etc) que vêm depois
    const primeiroNo = h3.childNodes[0];
    return primeiroNo ? primeiroNo.textContent.trim() : '';
  }).filter(Boolean);

  if(nomes.length === 0){ _empresaEmFocoIndex = null; return 'Nenhum resultado encontrado.'; }

  // Um contato só: já fala o que dá pra fazer com ele
  if(cards.length === 1){
    const card = cards[0].closest('.card-profissional');
    const fav = card && card.querySelector('[onclick^="toggleFavorito"]');
    const id = fav ? (fav.getAttribute('onclick').match(/toggleFavorito\('([^']+)'/) || [])[1] : null;
    const e = id ? entries.find(x => x.id === id) : null;
    if(e){
      _focarEmpresaIndex(e);
      return 'Achei ' + e.name + '. ' + _opcoesEmpresaFalaIndex(e);
    }
  }
  _empresaEmFocoIndex = null;

  const listaFalada = nomes.join(', ');
  const sobrando = cards.length - nomes.length;
  return sobrando > 0
    ? `Encontrei ${cards.length} resultados. Os primeiros são: ${listaFalada}, e mais ${sobrando}.`
    : `Encontrei ${cards.length} resultado${cards.length !== 1 ? 's' : ''}: ${listaFalada}.`;
}

function executarAcaoVozIndex(resultado){
  const { action, params, voice_response } = resultado;

  if(action === 'BUSCAR' && params && params.termo){
    document.getElementById('search').value = params.termo;
    render();
    falarVozIndex(lerResultadosBuscaIndex());
    return;
  }

  if(action === 'FILTRAR_CIDADE' && params && params.cidade){
    document.getElementById('gz-localidade-busca').value = params.cidade;
    onCidadeFiltroChange();
  }

  if(action === 'ABRIR_WHATSAPP' && params && params.id){
    const empresa = entries.find(e => e.id === params.id);
    if(empresa){
      if(!empresa.whatsapp){
        falarVozIndex(empresa.name + ' não tem WhatsApp cadastrado. Vou abrir o Papo com essa empresa.');
        setTimeout(() => { abrirPapoIndexVoz(empresa); }, 1200);
        return;
      }
      falarVozIndex(voice_response || `Abrindo o WhatsApp de ${empresa.name}.`);
      setTimeout(() => {
        window.open(`https://wa.me/55${(empresa.whatsapp || '').replace(/\D/g,'')}?text=${encodeURIComponent('Olá! Vi seu contato no GuiaZap e gostaria de falar com você.')}`, '_blank');
      }, 1200);
      return;
    }
  }

  if(action === 'ABRIR_CHAT' && params && params.id){
    const empresa = entries.find(e => e.id === params.id);
    if(empresa){
      falarVozIndex(voice_response || `Abrindo o Papo com ${empresa.name}.`);
      setTimeout(() => { window.location.href = `chat.html?empresa=${empresa.id}`; }, 1200);
      return;
    }
  }

  if(action === 'REPETIR'){
    falarVozIndex(_ultimoTextoFaladoIndex || voice_response || 'Não tenho nada pra repetir ainda.');
    return;
  }

  falarVozIndex(voice_response || 'Feito.');
}

// Quando a pessoa usa o botão "voltar" do navegador, o celular às vezes
// RESTAURA a página de um jeito especial (chamado "bfcache") sem rodar os
// scripts de novo — a tela parece normal, mas o microfone pode ter ficado
// num estado quebrado por dentro. Isso deixa tudo "resetado" de verdade
// toda vez que a página volta desse jeito, garantindo que o botão sempre
// funcione de novo.
window.addEventListener('pageshow', function(event){
  if(event.persisted){
    if(typeof _vozIndexReconhecimento !== 'undefined' && _vozIndexReconhecimento){
      try{
        _vozIndexReconhecimento.onresult = null;
        _vozIndexReconhecimento.onend = null;
        _vozIndexReconhecimento.onerror = null;
        _vozIndexReconhecimento.abort();
      } catch(e){}
      _vozIndexReconhecimento = null;
    }
    if(typeof _vozIndexVigia !== 'undefined') clearInterval(_vozIndexVigia);
    _vozIndexAtiva = false;
    window._vozIndexAtiva = false;
    const btn = document.getElementById('btn-modo-voz-index');
    if(btn){
      btn.style.background = '#6b46c1';
      btn.setAttribute('aria-label', 'Ativar modo voz, buscar empresas sem tocar na tela');
    }
    const painel = document.getElementById('painel-modo-voz-index');
    if(painel) painel.style.display = 'none';
  }
});

// Salva-vidas: se a voz estava ativa e a pessoa sai dessa página (não
// importa como — clicando num link, no botão voltar, ou por comando de
// voz), guarda um aviso pra próxima página retomar sozinha. Como cada
// página só carrega o PRÓPRIO motor de voz (nunca dois motores juntos na
// mesma página), não tem risco de um sobrepor o outro.
window.addEventListener('pagehide', function(){
  if(_vozIndexAtiva){
    localStorage.setItem('retomarModoVozAoCarregar', '1');
  }
});