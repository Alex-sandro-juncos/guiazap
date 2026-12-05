// Pedido de exclusão de conta POR VOZ (excluir-conta.html).
// Antes a página não tinha modo voz nenhum: quem chegava por voz ficava sem
// resposta. Agora ela explica, pergunta cada campo e só envia depois de a
// pessoa confirmar falando "confirmo".
(function(){
  const Api = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  let rec = null, ativo = false, falando = false, vigia = null, ultimoSinal = 0;
  let etapa = null;

  const MOTIVOS = [
    { valor: 'nao_uso', fala: 'não uso mais', re: /(nao uso|nao uso mais|nao quero mais|um|1|primeiro)/ },
    { valor: 'privacidade', fala: 'quero remover meus dados', re: /(remover|meus dados|privacidade|dois|2|segundo)/ },
    { valor: 'conta_duplicada', fala: 'conta duplicada', re: /(duplicada|duas contas|repetida|tres|3|terceiro)/ },
    { valor: 'nao_acesso', fala: 'não consigo acessar a conta', re: /(nao consigo|acessar|entrar|senha|quatro|4|quarto)/ },
    { valor: 'outro', fala: 'outro motivo', re: /(outro|outra|cinco|5|quinto)/ }
  ];

  const $ = id => document.getElementById(id);
  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9@. ]/g, ' ').replace(/\s+/g, ' ').trim();

  function painel(txt, ouvido){
    let p = $('exc-voz-painel');
    if(!p){
      p = document.createElement('div');
      p.id = 'exc-voz-painel';
      p.style.cssText = 'position:fixed; left:12px; right:12px; bottom:12px; z-index:99999; background:#1e1b2e; color:#fff; border-radius:16px; padding:12px 14px; font-size:0.95rem; box-shadow:0 6px 24px rgba(0,0,0,.35); display:flex; gap:10px; align-items:center;';
      p.innerHTML = '<div style="flex:1;"><div id="exc-voz-status" style="font-weight:700;"></div><div id="exc-voz-ouvido" style="opacity:.75; font-size:0.85rem; margin-top:2px;"></div></div><button type="button" id="exc-voz-fechar" aria-label="Desligar modo voz" style="background:#a4402f; color:#fff; border:none; width:38px; height:38px; border-radius:50%; font-size:1.1rem;">✕</button>';
      document.body.appendChild(p);
      $('exc-voz-fechar').onclick = parar;
    }
    if(txt !== undefined) $('exc-voz-status').textContent = txt;
    if(ouvido !== undefined) $('exc-voz-ouvido').textContent = ouvido;
  }

  function falar(texto, depois){
    painel('🔊 ' + texto);
    if(!synth){ if(depois) depois(); return; }
    falando = true;
    try{ if(rec) rec.stop(); } catch(_){}
    synth.cancel();
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'pt-BR';
    const fim = () => {
      falando = false;
      if(ativo){ try{ rec && rec.start(); } catch(_){} }
      if(depois) depois();
    };
    u.onend = fim; u.onerror = fim;
    synth.speak(u);
  }

  function preencher(id, valor){ const el = $(id); if(el){ el.value = valor; el.dispatchEvent(new Event('input', { bubbles: true })); } }

  function emailFalado(t){
    return t.replace(/\s+arroba\s+/g, '@').replace(/\s+ponto\s+/g, '.').replace(/\s+/g, '').toLowerCase();
  }

  function soletrado(email){ return email.replace('@', ' arroba ').replace(/\./g, ' ponto '); }

  function perguntar(qual){
    etapa = qual;
    const nome = $('exc-nome').value.trim(), email = $('exc-email').value.trim();
    if(qual === 'nome') return falar(nome ? 'O nome está como ' + nome + '. Tá certo? Fala "sim", ou o nome certo.' : 'Qual o seu nome?');
    if(qual === 'email') return falar(email ? 'O e-mail da conta é ' + soletrado(email) + '. Tá certo? Fala "sim", ou o e-mail certo.' : 'Qual o e-mail da conta? Fala por exemplo: joão arroba gmail ponto com.');
    if(qual === 'whats') return falar('Qual o WhatsApp ou telefone da conta, com DDD? Ou fala "pular".');
    if(qual === 'motivo') return falar('Qual o motivo? 1, não uso mais. 2, quero remover meus dados. 3, conta duplicada. 4, não consigo acessar a conta. 5, outro. Fala o número ou o motivo.');
    if(qual === 'detalhes') return falar('Quer contar algum detalhe pra gente achar a conta, tipo a cidade ou o nome da empresa? Fala o detalhe, ou "pular".');
    if(qual === 'confirmar'){
      const m = MOTIVOS.find(x => x.valor === $('exc-motivo').value);
      return falar('Vou pedir a exclusão da conta de ' + $('exc-nome').value.trim() + ', e-mail ' + soletrado($('exc-email').value.trim()) + (m ? ', motivo: ' + m.fala : '') + '. Atenção: a exclusão é permanente. Pra enviar, fala "confirmo". Pra desistir, fala "cancelar".');
    }
  }

  async function processar(txt){
    const t = norm(txt);
    if(!t) return;
    painel(undefined, '🗣️ "' + txt + '"');

    if(/^(parar|desligar|desativar modo voz|cala boca|fica quieto)$/.test(t)){ falar('Modo voz desligado.', parar); return; }

    // Ir pra outra página / voltar
    if(etapa !== 'detalhes' || /^(ir|vai|abrir|abre|voltar|volta)\b/.test(t)){
      if(typeof pedeVoltarPaginaVoz === 'function' && pedeVoltarPaginaVoz(t)){
        const d = destinoVoltarPaginaVoz();
        localStorage.setItem('retomarModoVozAoCarregar', '1');
        falar('Voltando...', () => { location.href = d.url; });
        return;
      }
      if(!['nome', 'email', 'detalhes'].includes(etapa) && typeof verificarNavegacaoUniversalPorVoz === 'function'){
        const d = verificarNavegacaoUniversalPorVoz(t, 'excluir-conta.html');
        if(d && d.url){
          localStorage.setItem('retomarModoVozAoCarregar', '1');
          falar(d.fala, () => { location.href = d.url; });
          return;
        }
      }
    }

    if(/^(cancelar|cancela|desisto|desistir|nao quero mais|deixa pra la)$/.test(t)){
      etapa = 'inicio';
      falar('Tudo bem, não enviei nada. Sua conta continua. Fala "excluir" se mudar de ideia, ou "voltar".');
      return;
    }

    if(/(o que e excluido|o que apaga|o que some|o que fica|regras|como funciona|ler a pagina|ler tudo)/.test(t)){
      falar('Ao excluir, saem o login, o cadastro público com nome, foto e WhatsApp, o currículo do Banco de Talentos, e as avaliações e produtos ligados à conta. Ficam só registros que a lei manda guardar, como comprovantes de pagamento. O prazo é de até 30 dias. ' + (etapa === 'inicio' ? 'Quer pedir a exclusão? Fala "sim" ou "voltar".' : ''));
      return;
    }

    const sim = /^(sim|isso|certo|ta certo|esta certo|correto|pode|ok|confirmo|isso mesmo)\b/.test(t);
    const pular = /\b(pular|pula|nao tenho|sem|nenhum)\b/.test(t);

    if(etapa === 'inicio'){
      if(sim || /(excluir|quero|pedir|apagar)/.test(t)){ perguntar('nome'); return; }
      falar('Fala "sim" pra pedir a exclusão, "o que é excluído" pra ouvir os detalhes, ou "voltar".');
      return;
    }
    if(etapa === 'nome'){
      if(!(sim && $('exc-nome').value.trim())) preencher('exc-nome', txt.trim());
      perguntar('email'); return;
    }
    if(etapa === 'email'){
      if(!(sim && $('exc-email').value.trim())){
        const e = emailFalado(t);
        if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)){ falar('Não entendi o e-mail. Fala devagar, por exemplo: joão arroba gmail ponto com.'); return; }
        preencher('exc-email', e);
        falar('Anotei ' + soletrado(e) + '. Tá certo? Fala "sim", ou o e-mail de novo.');
        etapa = 'email';
        $('exc-email').dataset.confirmar = '1';
        return;
      }
      perguntar('whats'); return;
    }
    if(etapa === 'whats'){
      if(!pular){
        const n = typeof numeroWhatsappFalado === 'function' ? numeroWhatsappFalado(txt) : t.replace(/\D/g, '');
        if(!n || String(n).replace(/\D/g, '').length < 10){ falar('Não entendi o número. Fala com DDD, ou "pular".'); return; }
        preencher('exc-whats', String(n).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''));
      }
      perguntar('motivo'); return;
    }
    if(etapa === 'motivo'){
      const m = MOTIVOS.find(x => x.re.test(t));
      if(!m){ falar('Não entendi. Fala um número de 1 a 5.'); return; }
      $('exc-motivo').value = m.valor;
      perguntar('detalhes'); return;
    }
    if(etapa === 'detalhes'){
      if(!pular) preencher('exc-msg', txt.trim());
      perguntar('confirmar'); return;
    }
    if(etapa === 'confirmar'){
      if(/\b(confirmo|confirmar|pode enviar|enviar|sim)\b/.test(t)){
        etapa = 'enviando';
        falar('Enviando o pedido...');
        try{ await window.enviarPedidoExclusao(); } catch(_){}
        const m = ($('form-msg') || {}).textContent || '';
        const foi = /enviado/i.test(m);
        // Deu erro: continua na confirmação, pra "sim" mandar de novo com os
        // mesmos dados (antes voltava pro começo e perguntava tudo de novo)
        etapa = foi ? 'inicio' : 'confirmar';
        falar(foi ? 'Pedido enviado. A equipe vai confirmar que a conta é sua e concluir a exclusão em até 30 dias. Se quiser, fala "voltar".' : 'Não consegui enviar: ' + (m || 'deu erro') + '. Fala "sim" pra tentar de novo, ou "voltar".');
        return;
      }
      falar('Fala "confirmo" pra enviar, ou "cancelar".');
      return;
    }
    falar('Fala "sim" pra pedir a exclusão, ou "voltar".');
  }

  function ouvir(){
    if(!Api) return;
    rec = new Api();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = ev => {
      ultimoSinal = Date.now();
      const r = ev.results[ev.results.length - 1];
      if(!r || !r.isFinal || falando) return;
      processar((r[0] && r[0].transcript) || '');
    };
    rec.onend = () => { ultimoSinal = Date.now(); if(ativo && !falando){ try{ rec.start(); } catch(_){} } };
    rec.onerror = ev => {
      if(ev.error === 'not-allowed' || ev.error === 'service-not-allowed'){
        const cobre = document.createElement('div');
        cobre.style.cssText = 'position:fixed; inset:0; z-index:2147483000; background:rgba(0,0,0,0.01);';
        cobre.addEventListener('click', () => { cobre.remove(); try{ rec.start(); } catch(_){} }, { once: true });
        document.body.appendChild(cobre);
        painel('Toque em qualquer lugar da tela pra eu ouvir.');
      }
    };
    try{ rec.start(); } catch(_){}
    clearInterval(vigia);
    vigia = setInterval(() => {
      if(!ativo){ clearInterval(vigia); return; }
      if(!falando && Date.now() - ultimoSinal > 9000){ ultimoSinal = Date.now(); try{ rec.abort(); } catch(_){} setTimeout(() => { try{ rec.start(); } catch(_){} }, 300); }
    }, 3000);
  }

  async function iniciar(){
    if(ativo) return;
    ativo = true;
    painel('🎙️ Modo voz');
    ouvir();
    // Já logado: preenche o e-mail (e o nome, se tiver) sozinho
    try{
      if(window.supabaseExclusao){
        const { data: { session } } = await window.supabaseExclusao.auth.getSession();
        if(session && session.user){
          if(!$('exc-email').value) preencher('exc-email', session.user.email || '');
          const nm = (session.user.user_metadata && (session.user.user_metadata.nome || session.user.user_metadata.name || session.user.user_metadata.full_name)) || '';
          if(nm && !$('exc-nome').value) preencher('exc-nome', nm);
        }
      }
    } catch(_){}
    etapa = 'inicio';
    falar('Página de exclusão de conta e dados. A exclusão é permanente: some o login, o cadastro, o currículo e o que estiver ligado à conta. Quer pedir a exclusão agora? Fala "sim", "o que é excluído" pra ouvir os detalhes, ou "voltar".');
  }

  function parar(){
    ativo = false;
    clearInterval(vigia);
    try{ synth && synth.cancel(); } catch(_){}
    if(rec){ rec.onend = null; try{ rec.abort(); } catch(_){} rec = null; }
    const p = $('exc-voz-painel'); if(p) p.remove();
    if(typeof desativarModoVozPermanente === 'function') desativarModoVozPermanente();
  }

  window.iniciarVozExcluirConta = iniciar;

  function talvezIniciar(){
    const veioPorVoz = localStorage.getItem('retomarModoVozAoCarregar') === '1';
    const permanente = typeof modoVozPermanenteAtivo === 'function' && modoVozPermanenteAtivo();
    if(veioPorVoz || permanente){
      localStorage.removeItem('retomarModoVozAoCarregar');
      if(typeof consumirRetomarModoVozDireto === 'function') consumirRetomarModoVozDireto();
      setTimeout(iniciar, 600);
    }
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', talvezIniciar);
  else talvezIniciar();
})();