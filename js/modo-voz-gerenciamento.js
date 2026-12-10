// ---------- MODO VOZ DAS TELAS DE GERENCIAMENTO ----------
// Um arquivo só pra dar comando de voz COMPLETO em qualquer tela de
// gerenciamento (Painel, Financeiro, Gerenciar empresa, Meu Lar, Meu Agro,
// PDV, Entregas, Relatório) sem reescrever cada tela.
//
// Como funciona: a cada fala, o módulo olha o que está NA TELA naquele
// momento (botões, abas, campos, listas e o texto visível) e manda isso
// junto com a fala pra IA de comando de voz genérica, que escolhe:
//   CLICAR   num botão/aba/link   ("salvar", "abre a aba estoque")
//   PREENCHER um campo           ("descrição aluguel", "valor 150")
//   ESCOLHER uma opção de lista  ("período mês", "tipo despesa")
//   RESPONDER sobre a tela       ("quanto vendi hoje?", "lê a tela")
//   ROLAR a tela                 ("desce", "sobe")
// Botão que APAGA/EXCLUI/CANCELA/ESTORNA sempre pede "sim" antes.
// Comandos simples (falar o nome exato de um botão, "ler a tela", "parar",
// ir pra outra página) funcionam direto, sem gastar IA.
//
// Uso na página (antes do </body>):
//   <script src="js/comandos-navegacao-voz.js?v=..."></script>
//   <script src="js/modo-voz-gerenciamento.js?v=..."></script>
//   <script>iniciarModoVozGerenciamento({ pagina: 'financeiro.html', nome: 'Financeiro' });</script>
// Opcional: lerTela: () => 'texto do resumo' (senão lê o texto visível).

(function(){
  const PALAVRAS_PERIGOSAS = /\b(apag|exclu|remov|delet|cancel|estorn|descart|zerar|limpar tudo|desativ|bloque|sair da conta|encerrar)/i;
  let cfg = null;
  let reconhecimento = null;
  let ativo = false;
  let falando = false;
  let ultimoTextoFalado = '';
  let ultimoSinal = 0;
  let vigia = null;
  let pendente = null; // { tipo: 'clicar', el, rotulo } esperando "sim"
  let guiado = null;   // { campos: [el], i, botao } — modo "preencher" perguntando campo por campo
  let confirmouAgora = 0;
  let mapaElementos = new Map();
  let alertOriginal = null, confirmOriginal = null;

  function normalizar(t){
    return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[.,!?;:]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // ---------- INTERFACE (botão e painel) ----------
  function montarInterface(){
    if(document.getElementById('mvg-botao')) return;
    const estilo = document.createElement('style');
    estilo.textContent = `
      #mvg-botao{position:fixed;left:14px;bottom:86px;z-index:9990;width:54px;height:54px;border-radius:50%;border:none;background:#6b46c1;color:#fff;font-size:1.5rem;box-shadow:0 4px 14px rgba(0,0,0,.3);cursor:pointer}
      #mvg-botao.mvg-ligado{background:#c0392b}
      #mvg-painel{position:fixed;left:10px;right:10px;bottom:150px;z-index:9991;background:#1e1b2e;color:#fff;border-radius:16px;padding:12px 14px;box-shadow:0 6px 24px rgba(0,0,0,.35);display:none;font-family:inherit;max-width:560px;margin:0 auto}
      #mvg-painel .mvg-status{font-weight:700;font-size:.95rem}
      #mvg-painel .mvg-ouvido{font-size:.85rem;opacity:.8;margin-top:4px}
      #mvg-painel .mvg-dica{font-size:.75rem;opacity:.6;margin-top:6px}
      #mvg-toast{position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:9995;background:#333;color:#fff;padding:10px 16px;border-radius:10px;font-size:.9rem;max-width:90%;display:none}
      .mvg-destaque{outline:3px solid #f39c12 !important;outline-offset:2px}
    `;
    document.head.appendChild(estilo);

    const botao = document.createElement('button');
    botao.id = 'mvg-botao';
    botao.type = 'button';
    botao.title = 'Comando de voz';
    botao.setAttribute('aria-label', 'Ligar comando de voz');
    botao.textContent = '🎙️';
    botao.onclick = () => { ativo ? parar(true) : iniciar(false); };
    document.body.appendChild(botao);

    const painel = document.createElement('div');
    painel.id = 'mvg-painel';
    painel.setAttribute('aria-live', 'polite');
    painel.innerHTML = '<div class="mvg-status" id="mvg-status">🎙️ Pode falar</div><div class="mvg-ouvido" id="mvg-ouvido"></div><div class="mvg-dica">Fala "preencher", o nome de um botão, "ler a tela", "ajuda" ou "parar".</div>';
    document.body.appendChild(painel);

    const toast = document.createElement('div');
    toast.id = 'mvg-toast';
    document.body.appendChild(toast);
  }

  function status(t){ const el = document.getElementById('mvg-status'); if(el) el.textContent = t; }
  function ouvido(t){ const el = document.getElementById('mvg-ouvido'); if(el) el.textContent = t ? '🗣️ "' + t + '"' : ''; }
  function toast(t){
    const el = document.getElementById('mvg-toast');
    if(!el) return;
    el.textContent = t; el.style.display = 'block';
    clearTimeout(el._t); el._t = setTimeout(() => { el.style.display = 'none'; }, 4500);
  }

  // ---------- FALA ----------
  let ultimaFalaEm = 0;
  function falar(texto){
    if(!texto) return;
    ultimoTextoFalado = texto;
    ultimaFalaEm = Date.now();
    status('🔊 ' + texto);
    const synth = window.speechSynthesis;
    if(!synth){ status('🎙️ Pode falar'); return; }
    falando = true;
    try{ reconhecimento && reconhecimento.stop(); } catch(e){}
    synth.cancel();
    const fala = new SpeechSynthesisUtterance(String(texto).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' '));
    fala.lang = 'pt-BR';
    const voltar = () => {
      if(!falando) return;
      falando = false;
      status('🎙️ Pode falar');
      if(ativo){ try{ reconhecimento.start(); } catch(e){} }
    };
    fala.onend = voltar;
    fala.onerror = voltar;
    synth.speak(fala);
    // O "onend" falha às vezes no Android — garante que volta a ouvir
    setTimeout(voltar, Math.max(5000, String(texto).length * 90));
  }

  // Tira do começo da fala o pedaço que é eco do que o site acabou de falar
  function tirarEco(transcricao){
    const fala = normalizar(ultimoTextoFalado).split(' ').filter(Boolean);
    const orig = String(transcricao || '').trim().split(/\s+/).filter(Boolean);
    const ouv = orig.map(w => normalizar(w));
    if(ouv.length < 4 || fala.length < 4) return transcricao;
    let fim = -1;
    for(let i = 0; i < 2 && i < ouv.length; i++){
      for(let j = 0; j < fala.length; j++){
        let k = 0;
        while(i + k < ouv.length && j + k < fala.length && ouv[i + k] === fala[j + k]) k++;
        if(k >= 4 && i + k > fim) fim = i + k;
      }
    }
    return fim < 0 ? transcricao : orig.slice(fim).join(' ');
  }

  // ---------- O QUE ESTÁ NA TELA ----------
  function visivel(el){
    if(!el || el.closest('#mvg-painel, #mvg-botao, #mvg-toast')) return false;
    if(el.disabled) return false;
    const r = el.getBoundingClientRect();
    if(r.width === 0 && r.height === 0) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && (el.offsetParent !== null || st.position === 'fixed');
  }

  function rotuloDe(el){
    const tag = el.tagName.toLowerCase();
    if(tag === 'input' || tag === 'select' || tag === 'textarea'){
      let rot = '';
      if(el.id){
        const lab = document.querySelector('label[for="' + ((window.CSS && CSS.escape) ? CSS.escape(el.id) : String(el.id).replace(/["\\]/g, '\\$&')) + '"]');
        if(lab) rot = lab.textContent;
      }
      if(!rot && el.closest('label')) rot = el.closest('label').textContent;
      if(!rot) rot = el.getAttribute('aria-label') || el.placeholder || '';
      if(!rot){
        // label/texto logo antes do campo
        let ant = el.previousElementSibling;
        while(ant && !rot){ if(/label|span|div|p|b|strong/i.test(ant.tagName) && ant.textContent.trim().length < 80) rot = ant.textContent; ant = ant.previousElementSibling; }
        if(!rot && el.parentElement){
          const irmao = el.parentElement.previousElementSibling;
          if(irmao && irmao.textContent.trim().length < 80) rot = irmao.textContent;
        }
      }
      rot = (rot || el.getAttribute('aria-label') || el.placeholder || el.name || el.id || '').trim();
      // Sobrou só o id técnico (ex: "lar-novo-tipo")? Usa a última parte: "Tipo"
      if(/^[a-z0-9]+([_-][a-z0-9]+)+$/i.test(rot)){
        const ultima = rot.split(/[_-]/).pop();
        rot = ultima.charAt(0).toUpperCase() + ultima.slice(1);
      }
      return rot.replace(/\s+/g, ' ').slice(0, 70);
    }
    return (el.getAttribute('aria-label') || el.innerText || el.textContent || el.title || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 70);
  }

  function coletarTela(){
    mapaElementos = new Map();
    const lista = [];
    let n = 0;
    const seletor = 'button, a[href], [onclick], [role="button"], [role="tab"], input:not([type="hidden"]), select, textarea, summary';
    document.querySelectorAll(seletor).forEach(el => {
      if(n >= 140 || !visivel(el)) return;
      const tag = el.tagName.toLowerCase();
      let tipo = 'botao';
      if(tag === 'a') tipo = 'link';
      if(tag === 'select') tipo = 'lista';
      if(tag === 'textarea') tipo = 'campo';
      if(tag === 'input'){
        const t = (el.type || 'text').toLowerCase();
        tipo = (t === 'checkbox' || t === 'radio') ? 'marcar' : (t === 'button' || t === 'submit') ? 'botao' : 'campo';
      }
      const rot = rotuloDe(el);
      if(!rot && tipo !== 'campo') return;
      const id = 'e' + (++n);
      mapaElementos.set(id, el);
      const item = { id, tipo, rotulo: rot };
      if(tipo === 'campo' && el.value) item.valorAtual = String(el.value).slice(0, 40);
      if(tipo === 'campo' && el.type && el.type !== 'text') item.formato = el.type;
      if(tipo === 'lista') item.opcoes = Array.from(el.options).slice(0, 25).map(o => o.text.trim()).filter(Boolean);
      if(tipo === 'marcar') item.marcado = !!el.checked;
      lista.push(item);
    });
    return lista;
  }

  function textoDaTela(){
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('script, style, #mvg-painel, #mvg-botao, #mvg-toast, select, noscript').forEach(e => e.remove());
    let txt = '';
    // innerText do original respeita o que está escondido; usa ele filtrando o painel
    try{
      txt = Array.from(document.body.children)
        .filter(e => !/^(SCRIPT|STYLE)$/.test(e.tagName) && !['mvg-painel', 'mvg-botao', 'mvg-toast'].includes(e.id))
        .map(e => (typeof e.innerText === 'string' ? e.innerText : e.textContent) || '').join('\n');
    } catch(e){ txt = clone.textContent || ''; }
    return txt.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim().slice(0, 5000);
  }

  // ---------- AÇÕES ----------
  function destacar(el){
    try{
      // Rola só pra cima/baixo — o scrollIntoView também rolava pro lado
      // quando o campo era mais largo que a tela, e a tela "saía pra fora"
      const r = el.getBoundingClientRect();
      window.scrollBy({ top: r.top - window.innerHeight / 2 + r.height / 2, behavior: 'smooth' });
      if(window.scrollX) window.scrollTo({ left: 0, top: window.scrollY });
      el.classList.add('mvg-destaque');
      setTimeout(() => el.classList.remove('mvg-destaque'), 1500);
    } catch(e){}
  }

  function clicar(el, rotulo, jaConfirmado){
    if(!jaConfirmado && PALAVRAS_PERIGOSAS.test(rotulo || '')){
      pendente = { el, rotulo };
      const nomeBotao = String(rotulo || '').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      falar('Vou apertar "' + nomeBotao + '". Tem certeza? Fala "sim" ou "não".');
      return;
    }
    // Botão de criar/salvar com o formulário dele todo em branco (ex: "criar
    // vendedor externo" sem o nome): em vez de apertar e dar erro, pergunta
    // os campos por voz e aperta no fim
    if(!jaConfirmado && !guiado && el.tagName.toLowerCase() !== 'a' && PALAVRAS_BOTAO_SALVAR.test(rotulo || rotuloDe(el))){
      const quadro = el.closest('form, .emp-card, .lar-card, .agro-card, .fin-card, .card, [class*="card"]');
      if(quadro){
        const texto = Array.from(quadro.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"]):not([type="date"]), textarea'))
          .filter(c => visivel(c) && !c.readOnly && !ehCampoDeBusca(c));
        if(texto.length && texto.every(c => !String(c.value || '').trim())){
          const todos = Array.from(quadro.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"]), select, textarea'))
            .filter(c => visivel(c) && !c.readOnly && !ehCampoDeBusca(c));
          guiado = { campos: todos, i: 0, botao: el, bloco: quadro, preenchidos: [] };
          const abertura = 'Pra ' + nomeLimpo(rotulo || rotuloDe(el)).toLowerCase() + ' preciso de ' + (todos.length === 1 ? 'uma informação' : 'algumas informações') + '. Pode falar "cancelar" quando quiser.';
          falar(abertura);
          setTimeout(() => { if(guiado) perguntarCampoGuiado(); }, Math.max(3000, abertura.length * 60));
          return;
        }
      }
    }
    destacar(el);
    confirmouAgora = Date.now();
    // Link pra outra página: o modo voz continua ligado na próxima
    if(el.tagName.toLowerCase() === 'a' && el.getAttribute('href') && !el.getAttribute('href').startsWith('#')){
      localStorage.setItem('retomarModoVozAoCarregar', '1');
    }
    setTimeout(() => {
      const clicouEm = Date.now();
      const novidades = [];
      // Depois de apertar um botão por voz, fala o RESULTADO que apareceu
      // na tela (ex: "Caixa 2 — código: ..."), em vez de ficar calado
      let obs = null;
      try{
        obs = new MutationObserver(lista => {
          lista.forEach(m => {
            const alvo = m.target && m.target.nodeType === 1 ? m.target : (m.target && m.target.parentElement);
            if(!alvo || alvo.closest('#mvg-painel, #mvg-botao, script, style')) return;
            const caixa = alvo.closest('[id*="msg"], [id*="resultado"], [id*="status"], [id*="aviso"], [class*="msg"], [class*="resultado"], [class*="aviso"]');
            if(caixa && !novidades.includes(caixa)) novidades.push(caixa);
          });
        });
        obs.observe(document.body, { childList: true, subtree: true, characterData: true });
      } catch(e){}
      try{ el.click(); } catch(e){ console.error(e); }
      setTimeout(() => {
        try{ obs && obs.disconnect(); } catch(e){}
        if(!ativo || ultimaFalaEm > clicouEm) return; // a página já falou alguma coisa
        const texto = novidades.map(n => (n.innerText || '').trim()).filter(t => t && t.length < 700).join('. ');
        if(texto) falar(texto.replace(/https?:\/\/\S+/g, 'o link') );
      }, 2500);
    }, 250);
  }

  // "25/11/2026", "25 de novembro", "dia 20", "hoje", "ontem", "anteontem" -> AAAA-MM-DD
  const MESES = ['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  function isoLocal(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function dataFaladaParaISO(texto){
    const t = normalizar(texto);
    const hoje = new Date();
    if(/\bhoje\b/.test(t)) return isoLocal(hoje);
    if(/\banteontem\b/.test(t)){ hoje.setDate(hoje.getDate() - 2); return isoLocal(hoje); }
    if(/\bontem\b/.test(t)){ hoje.setDate(hoje.getDate() - 1); return isoLocal(hoje); }
    if(/\bamanha\b/.test(t)){ hoje.setDate(hoje.getDate() + 1); return isoLocal(hoje); }
    let m = t.match(/(\d{1,2})[\/\- ](\d{1,2})(?:[\/\- ](\d{2,4}))?/);
    if(m && +m[2] <= 12){
      const ano = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : String(new Date().getFullYear());
      return ano + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    }
    m = t.match(/(\d{1,2})\s*(?:de\s+)?([a-z]+)(?:\s+(?:de\s+)?(\d{4}))?/);
    if(m){
      const mes = MESES.findIndex(nome => m[2].startsWith(nome.slice(0, 3)));
      if(mes >= 0) return (m[3] || new Date().getFullYear()) + '-' + String(mes + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0');
    }
    m = t.match(/\bdia\s+(\d{1,2})\b/);
    if(m){ const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
    return null;
  }

  // Campo de DINHEIRO (valor, preço, R$) — não quantidade, área, peso
  function ehCampoDinheiro(el){
    if(!el || el.tagName !== 'INPUT' || el.type === 'number') return false;
    const r = (rotuloDe(el) || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '');
    if(el.getAttribute('inputmode') === 'numeric') return false; // número inteiro (dias, unidades...)
    if(/quantidade|qtd|quantas|unidades|dias|area|área|hectare|peso|estoque|telefone|whats|cpf|cnpj|cep|codigo|código/i.test(r)) return false;
    return /valor|preco|preço|r\$|custo|salario|salário|total/i.test(r);
  }
  function formatarDinheiroBR(texto){
    const limpo = String(texto || '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
    if(!limpo || isNaN(parseFloat(limpo))) return null;
    return parseFloat(limpo).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  window.formatarDinheiroBR = formatarDinheiroBR;
  // Ao sair de um campo de dinheiro (digitado ou falado), arruma o número:
  // 10000 -> 10.000,00 ; 80,5 -> 80,50
  document.addEventListener('focusout', e => {
    const el = e.target;
    if(!ehCampoDinheiro(el) || !el.value.trim()) return;
    const f = formatarDinheiroBR(el.value);
    if(f && f !== el.value) el.value = f;
  }, true);

  function preencher(el, valor){
    destacar(el);
    let v = String(valor == null ? '' : valor);
    if(el.type === 'number' || el.getAttribute('inputmode') === 'decimal' || /valor|preco|preço|quantidade|qtd|area|área|hectare|peso/i.test(rotuloDe(el))){
      // "cento e cinquenta reais" a IA já manda em número; aqui só limpa
      const m = v.replace(/r\$\s*/i, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.').match(/-?\d+(\.\d+)?/);
      if(m && el.type === 'number') v = m[0];
      else if(m && el.type !== 'number') v = m[0].replace('.', ',');
      if(m && ehCampoDinheiro(el)) v = formatarDinheiroBR(m[0].replace('.', ',')) || v;
    }
    if(el.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v) === false){
      v = dataFaladaParaISO(v) || v;
    }
    const setter = Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value');
    try{ setter && setter.set ? setter.set.call(el, v) : (el.value = v); } catch(e){ el.value = v; }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function escolher(el, opcao){
    const alvo = normalizar(opcao);
    const opcoes = Array.from(el.options);
    let achou = opcoes.find(o => normalizar(o.text) === alvo || normalizar(o.value) === alvo)
      || opcoes.find(o => normalizar(o.text).includes(alvo) || alvo.includes(normalizar(o.text)));
    if(!achou) return false;
    destacar(el);
    el.value = achou.value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return achou.text.trim();
  }

  // ---------- TOKEN DE LOGIN (pra IA) ----------
  function tokenLogin(){
    try{
      for(let i = 0; i < localStorage.length; i++){
        const k = localStorage.key(i);
        if(/^sb-.*-auth-token$/.test(k)){
          const s = JSON.parse(localStorage.getItem(k));
          const t = s && (s.access_token || (s.currentSession && s.currentSession.access_token));
          if(t) return t;
        }
      }
    } catch(e){}
    return null;
  }

  // ---------- MODO GUIADO: "preencher" ----------
  // A pessoa fala "preencher" (ou "novo lançamento", "cadastrar"...) e o
  // modo voz acha o formulário que está na tela e vai PERGUNTANDO cada
  // campo pelo nome. Funciona sem IA, em qualquer tela. No fim lê o
  // resumo e pergunta se pode salvar.
  const PALAVRAS_BOTAO_SALVAR = /(salvar|adicionar|cadastrar|enviar|confirmar|registrar|lan[cç]ar|criar|gravar|incluir|finalizar|concluir)/i;

  function ehCampoDeBusca(el){
    const r = normalizar(rotuloDe(el));
    return el.type === 'search' || /^(buscar|pesquisar|procurar|filtrar)/.test(r) || r.includes('buscar por');
  }

  function camposDoFormulario(){
    const campos = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"]), select, textarea'))
      .filter(el => visivel(el) && !el.readOnly && !ehCampoDeBusca(el));
    if(!campos.length) return null;
    // Agrupa os campos pelo "bloco" onde estão (o form, ou o pedaço da tela
    // que tem campos + um botão de salvar) e escolhe o bloco com mais campos vazios
    const grupos = new Map();
    campos.forEach(el => {
      let bloco = el.closest('form');
      if(!bloco){
        bloco = el.parentElement;
        while(bloco && bloco !== document.body){
          const temBotao = Array.from(bloco.querySelectorAll('button, input[type="submit"]')).some(b => visivel(b) && PALAVRAS_BOTAO_SALVAR.test(rotuloDe(b)));
          if(temBotao) break;
          bloco = bloco.parentElement;
        }
        if(!bloco || bloco === document.body) bloco = el.parentElement;
      }
      if(!grupos.has(bloco)) grupos.set(bloco, []);
      grupos.get(bloco).push(el);
    });
    let melhor = null, melhorVazios = -1;
    grupos.forEach((lista, bloco) => {
      const vazios = lista.filter(el => el.tagName === 'SELECT' ? false : !String(el.value || '').trim()).length + lista.length * 0.01;
      if(vazios > melhorVazios){ melhor = { bloco, campos: lista }; melhorVazios = vazios; }
    });
    const botoes = Array.from(melhor.bloco.querySelectorAll('button, input[type="submit"]')).filter(b => visivel(b));
    const botao = botoes.find(b => PALAVRAS_BOTAO_SALVAR.test(rotuloDe(b))) || null;
    return { campos: melhor.campos, botao, bloco: melhor.bloco };
  }

  // Depois de cada resposta, confere de novo os campos do formulário: um
  // campo pode aparecer ou sumir conforme a escolha (ex: em Bens, escolher
  // "Benfeitoria" mostra o campo de medidas). Sem isso o campo que apareceu
  // nunca era perguntado. Devolve o índice do próximo campo a perguntar.
  function atualizarCamposGuiado(campoRespondido){
    try{
      if(!guiado || !guiado.bloco || !document.body.contains(guiado.bloco)) return guiado.i + 1;
      const atuais = Array.from(guiado.bloco.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"]), select, textarea'))
        .filter(el => visivel(el) && !el.readOnly && !ehCampoDeBusca(el));
      const pos = atuais.indexOf(campoRespondido);
      if(!atuais.length || pos < 0) return guiado.i + 1;
      guiado.campos = atuais;
      return pos + 1;
    } catch(e){ return guiado.i + 1; }
  }

  // ---------- MARCAR CAIXINHA PELO NOME ----------
  function nomeDaCaixinha(el){
    const bruto = el.dataset && el.dataset.nome ? el.dataset.nome : rotuloDe(el);
    // tira preço ("R$ 12,99") e o aviso de oferta que ficam no mesmo rótulo
    return normalizar(String(bruto || '').replace(/r\$\s*[\d.,]+/gi, ' ').replace(/🔥.*$/, ' ')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function tratarMarcarPorNome(t){
    // "editar a oferta da batata", "mudar a oferta do bolo", "alterar oferta X"
    const mEd = t.match(/^(?:editar|edita|edite|mudar|muda|alterar|altera|ajustar|ajusta|trocar|troca)\s+(?:a |o )?(?:oferta|promocao)\s+(?:do |da |de |dos |das )?(.+)$/);
    if(mEd) return editarDetalhesPorNome(mEd[1].trim());
    // "colocar o pepino em conserva em oferta por 10 reais por 5 dias",
    // "oferta do bolo a 15 reais", "pepino em oferta", "quero pôr em promoção a batata"
    const pedido = entenderPedidoOferta(t);
    if(pedido){
      if(pedido.preco != null || pedido.dias != null || pedido.unidades != null) return aplicarOfertaFalada(pedido);
      const cx = acharCaixinhaPorNome(pedido.nome);
      if(cx && cx.checked) return editarDetalhesPorNome(pedido.nome);
      t = 'marcar ' + pedido.nome;
    }
    let m = t.match(/^(marcar|marca|marque|desmarcar|desmarca|desmarque)\s+(?:o |a |os |as |do |da )?(.+)$/);
    let marcar, nome;
    if(m){ marcar = !/^des/.test(m[1]); nome = m[2]; }
    else if((m = t.match(/^(?:colocar|coloca|coloque|por|poe|bota|botar)\s+(?:o |a |os |as )?(.+?)\s+(?:em|na|de) (?:oferta|promocao)$/))){ marcar = true; nome = m[1]; }
    else if((m = t.match(/^(?:tirar|tira|tire)\s+(?:o |a |os |as )?(.+?)\s+da (?:oferta|promocao)$/))){ marcar = false; nome = m[1]; }
    else return false;
    nome = nome.replace(/\b(em oferta|na oferta|da lista|na lista|por favor)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if(!nome) return false;
    const caixas = Array.from(document.querySelectorAll('input[type="checkbox"]')).filter(el => visivel(el) && !el.disabled);
    if(!caixas.length) return false;
    const palavras = nome.split(' ').filter(w => w.length > 1);
    let melhor = null, melhorNota = 0;
    caixas.forEach(el => {
      const n = nomeDaCaixinha(el);
      if(!n) return;
      let nota = 0;
      if(n === nome) nota = 100;
      else if(n.includes(nome)) nota = 80 - Math.min(30, n.length - nome.length);
      else if(nome.includes(n)) nota = 60;
      else {
        const bate = palavras.filter(w => (' ' + n + ' ').includes(' ' + w + ' ')).length;
        if(bate) nota = 40 * bate / palavras.length;
      }
      if(nota > melhorNota){ melhor = el; melhorNota = nota; }
    });
    if(!melhor || melhorNota < 20) return false; // não achou: deixa o resto do modo voz tentar
    const nomeFalado = (melhor.dataset && melhor.dataset.nome) || nomeLimpo(rotuloDe(melhor));
    if(!!melhor.checked === marcar){
      falar(nomeFalado + (marcar ? ' já estava marcado.' : ' já estava desmarcado.'));
      return true;
    }
    destacar(melhor);
    try{ melhor.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(e){}
    window.__ofertaMarcadaPorVozGZ = marcar ? Date.now() : 0;
    melhor.click(); // dispara o onchange da página, igual ao toque
    // A tela pode abrir detalhes pra esse item (ex: preço, dias e unidades
    // da oferta) — se abrir, já vai perguntando campo por campo
    setTimeout(() => {
      const det = melhor.id ? document.querySelector('[data-voz-detalhes-de="' + melhor.id + '"]') : null;
      const campos = det && visivel(det) ? Array.from(det.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]), select, textarea')).filter(el => visivel(el) && !el.readOnly) : [];
      if(marcar && campos.length){
        const botoes = Array.from(det.querySelectorAll('button')).filter(b => visivel(b));
        guiado = { campos, i: 0, botao: botoes.find(b => PALAVRAS_BOTAO_SALVAR.test(rotuloDe(b))) || botoes[0] || null, bloco: det, preenchidos: [] };
        const abertura = 'Marquei ' + nomeFalado + '. Agora: ';
        perguntarCampoGuiado(abertura.trim() + ' Pode falar "pular" pra deixar como está.');
      } else {
        falar((marcar ? 'Marquei ' : 'Desmarquei ') + nomeFalado + '.');
      }
    }, 500);
    return true;
  }

  // Número falado: "10", "9 90" (o 9,90 sem vírgula), "nove e noventa", "quinze reais"
  function numeroFalado(txt){
    const d = String(txt || '').trim().replace(/\b(reais|real|conto|contos|pila)\b/g, ' ').replace(/\s+/g, ' ').trim();
    let m = d.match(/^(\d+)(?: (\d{1,2}))?(?: centavos?)?$/);
    if(m) return Number(m[1]) + (m[2] ? Number(m[2].padEnd(2, '0')) / 100 : 0);
    m = d.match(/^(\d+) e (\d{1,2})(?: centavos?)?$/);
    if(m) return Number(m[1]) + Number(m[2].padEnd(2, '0')) / 100;
    return numeroPorExtenso(txt);
  }

  // Entende um pedido de oferta falado. Devolve { nome, preco, dias, unidades } ou null.
  function entenderPedidoOferta(t){
    if(!/\b(oferta|promocao)\b/.test(t)) return null;
    if(/^(tirar|tira|tire|remover|remove|cancelar|cancela)\b/.test(t)) return null;
    let resto = ' ' + t + ' ';
    let preco = null, dias = null, unidades = null;
    // unidades: "10 unidades", "so 5 unidades", "limite de 20"
    resto = resto.replace(/\s(?:com |so |somente |apenas |limite de )?(\d+|[a-z]+(?: e [a-z]+)?) (?:unidades?|pecas?|itens?)\b/, (x, n) => { const v = numeroFalado(n); if(v != null){ unidades = Math.round(v); return ' '; } return x; });
    // dias: "por 5 dias", "durante uma semana", "por 2 semanas"
    resto = resto.replace(/\s(?:por|durante|valendo|pra|para)\s+(\d+|[a-z]+(?: e [a-z]+)?)\s+(dias?|semanas?)\b/, (x, n, u) => { const v = numeroFalado(n.replace(/^uma?$/, 'um')); if(v != null){ dias = Math.round(v * (/semana/.test(u) ? 7 : 1)); return ' '; } return x; });
    resto = resto.replace(/\s(?:por|durante)\s+uma semana\b/, () => { dias = 7; return ' '; });
    // preço: "por 10 reais", "a 9 90", "de 12 reais", "custando 8", "por nove e noventa"
    // (pega a ÚLTIMA preposição: "caldo de cana de 6 reais" → 6)
    resto = resto.replace(/^(.*)\s(?:por|a|de|pra|para|custando|valor|preco)\s+((?:r )?(?:\d+(?: \d{1,2})?|[a-z]+(?: e [a-z]+){0,3}))\s*(?:reais|real|conto|contos|pila)?\s*(?:centavos?)?\s*$/, (x, antes, n) => {
      const limpo = n.replace(/^r /, '').trim();
      if(!/\d|\b(um|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|meio)\b/.test(limpo)) return x;
      const v = numeroFalado(limpo);
      if(v != null && v > 0){ preco = v; return antes + ' '; }
      return x;
    });
    let nome = resto
      .replace(/\b(eu |quero |queria |vamos |pode |por favor|agora )/g, ' ')
      .replace(/\b(colocar|coloca|coloque|coloquei|por|poe|ponha|ponhar|pois|bota|botar|boto|fazer|faz|faca|criar|cria|lancar|lanca|deixar|deixa|ativar|ativa)\b/g, ' ')
      .replace(/\b(em|na|de|uma|numa)\s+(oferta|promocao)\b/g, ' ')
      .replace(/\b(oferta|promocao)\s+(do|da|de|dos|das|pro|pra|para o|para a|no|na)\b/g, ' ')
      .replace(/\b(oferta|promocao)\b/g, ' ')
      .replace(/^\s*(o|a|os|as|do|da|no|na)\s+/, ' ')
      .replace(/\s+/g, ' ').trim()
      .replace(/^(o|a|os|as|do|da|no|na) /, '').trim();
    if(!nome || nome.length < 2) return null;
    if(!acharCaixinhaPorNome(nome)) return null;
    return { nome, preco, dias, unidades };
  }

  // Marca o produto (se precisar), preenche preço/dias/unidades e salva, sem perguntar campo por campo
  function aplicarOfertaFalada(p){
    const caixa = acharCaixinhaPorNome(p.nome);
    if(!caixa) return false;
    const nomeFalado = (caixa.dataset && caixa.dataset.nome) || nomeLimpo(rotuloDe(caixa));
    destacar(caixa);
    try{ caixa.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(e){}
    const preencherESalvar = () => {
      const det = caixa.id ? document.querySelector('[data-voz-detalhes-de="' + caixa.id + '"]') : null;
      if(!det){ falar('Coloquei ' + nomeFalado + ' em oferta, mas essa tela não tem campo de preço da oferta.'); return; }
      det.style.display = '';
      const campos = Array.from(det.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"])'));
      const achar = re => campos.find(c => re.test((c.placeholder || '') + ' ' + (c.id || '')));
      const cPreco = achar(/pre[cç]o/i), cDias = achar(/dias/i), cUnid = achar(/unid/i);
      if(p.preco != null && cPreco) preencher(cPreco, String(p.preco.toFixed(2)).replace('.', ','));
      if(p.dias != null && cDias) preencher(cDias, String(p.dias));
      if(p.unidades != null && cUnid) preencher(cUnid, String(p.unidades));
      const botao = Array.from(det.querySelectorAll('button')).find(b => PALAVRAS_BOTAO_SALVAR.test(rotuloDe(b)));
      if(!botao){ falar('Preenchi a oferta de ' + nomeFalado + '. Agora fala "salvar oferta".'); return; }
      const antes = ultimaFalaEm;
      try{ botao.click(); } catch(e){}
      setTimeout(() => {
        if(ultimaFalaEm > antes) return; // a página já avisou algum erro (ex: preço maior que o normal)
        const partes = [];
        if(p.preco != null) partes.push('por ' + String(p.preco.toFixed(2)).replace('.', ',').replace(',00', '') + ' reais');
        if(p.dias != null) partes.push('por ' + p.dias + (p.dias === 1 ? ' dia' : ' dias'));
        if(p.unidades != null) partes.push('limite de ' + p.unidades + ' unidades');
        falar('Pronto, ' + nomeFalado + ' em oferta ' + partes.join(', ') + '.');
      }, 1500);
    };
    if(!caixa.checked){
      window.__ofertaMarcadaPorVozGZ = Date.now();
      caixa.click();
      setTimeout(preencherESalvar, 900);
    } else {
      preencherESalvar();
    }
    return true;
  }

  function acharCaixinhaPorNome(nome){
    const caixas = Array.from(document.querySelectorAll('input[type="checkbox"]')).filter(el => visivel(el) && !el.disabled);
    const palavras = nome.split(' ').filter(w => w.length > 1);
    let melhor = null, melhorNota = 0;
    caixas.forEach(el => {
      const n = nomeDaCaixinha(el);
      if(!n) return;
      let nota = 0;
      if(n === nome) nota = 100;
      else if(n.includes(nome)) nota = 80 - Math.min(30, n.length - nome.length);
      else if(nome.includes(n)) nota = 60;
      else { const bate = palavras.filter(w => (' ' + n + ' ').includes(' ' + w + ' ')).length; if(bate) nota = 40 * bate / palavras.length; }
      // na dúvida (ex: várias "Batata Frita"), prefere a que já está marcada
      if(el.checked) nota += 5;
      if(nota > melhorNota){ melhor = el; melhorNota = nota; }
    });
    return melhorNota >= 20 ? melhor : null;
  }

  // Abre os detalhes de um item já marcado e pergunta campo por campo,
  // dizendo o valor atual de cada um ("pular" mantém)
  function editarDetalhesPorNome(nome){
    const caixa = acharCaixinhaPorNome(nome);
    if(!caixa){ falar('Não achei ' + nome + ' na lista.'); return true; }
    const nomeFalado = (caixa.dataset && caixa.dataset.nome) || nomeLimpo(rotuloDe(caixa));
    if(!caixa.checked){ falar(nomeFalado + ' não está em oferta. Fala "marcar ' + nomeFalado + '" pra colocar.'); return true; }
    const det = caixa.id ? document.querySelector('[data-voz-detalhes-de="' + caixa.id + '"]') : null;
    if(!det){ falar('Esse item não tem detalhes pra editar.'); return true; }
    det.style.display = '';
    try{ det.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(e){}
    setTimeout(() => {
      const campos = Array.from(det.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]), select, textarea')).filter(el => visivel(el) && !el.readOnly);
      if(!campos.length){ falar('Não achei os campos da oferta.'); return; }
      const botoes = Array.from(det.querySelectorAll('button')).filter(b => visivel(b));
      guiado = { campos, i: 0, botao: botoes.find(b => PALAVRAS_BOTAO_SALVAR.test(rotuloDe(b))) || botoes[0] || null, bloco: det, preenchidos: [] };
      perguntarCampoGuiado('Editando a oferta de ' + nomeFalado + '. Em cada campo, fala o novo valor ou "pular" pra manter.');
    }, 300);
    return true;
  }

  // Campo de senha visível nesta tela + o botão que salva ela + o título
  // do quadro (ex: "Senha gerencial do PDV")
  function acharBlocoDeSenhaNaTela(){
    const campo = Array.from(document.querySelectorAll('input:not([type="hidden"])'))
      .find(el => visivel(el) && !el.readOnly && (el.type === 'password' || /senha/i.test(rotuloDe(el) + ' ' + (el.placeholder || '') + ' ' + (el.id || ''))));
    if(!campo) return null;
    const bloco = campo.closest('.emp-card, .agro-card, .lar-card, .fin-card, .card, form, section, [class*="card"]') || campo.parentElement;
    const botoes = Array.from(bloco.querySelectorAll('button, input[type="submit"]')).filter(b => visivel(b));
    const botao = botoes.find(b => /senha/i.test(rotuloDe(b))) || botoes.find(b => PALAVRAS_BOTAO_SALVAR.test(rotuloDe(b))) || null;
    const h = bloco.querySelector('h1, h2, h3, h4');
    return { campo, botao, bloco, titulo: h ? nomeLimpo(h.innerText).toLowerCase() : '' };
  }

  // "dois" → 2, "cento e vinte" → 120, "dezoito e cinquenta" / "dezoito
  // reais e cinquenta centavos" / "dois vírgula cinco" → 18.5 / 2.5,
  // "meio" → 0.5, "mil e duzentos" → 1200. Devolve null se não achou número.
  function numeroPorExtenso(texto){
    const t = normalizar(texto).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    if(!t) return null;
    const V = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
      dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
      vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
      cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quatrocentos: 400, quinhentos: 500, quinhentas: 500,
      seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900 };
    function inteiro(parte){
      let total = 0, atual = 0, achou = false;
      parte.split(' ').forEach(w => {
        if(V[w] !== undefined){ atual += V[w]; achou = true; }
        else if(w === 'mil'){ total += (atual || 1) * 1000; atual = 0; achou = true; }
      });
      return achou ? total + atual : null;
    }
    const meio = /\b(e meio|e meia)\b/.test(t) ? 0.5 : 0;
    if(/^(meio|meia)\b/.test(t)) return 0.5;
    // separa a parte inteira dos centavos/decimais
    let partes = t.split(/\b(?:virgula|ponto)\b/);
    if(partes.length < 2) partes = t.split(/\breais?\b(?: e)?/);
    const p1 = inteiro(partes[0].replace(/\b(e meio|e meia)\b/g, ' '));
    if(p1 === null) return null;
    let dec = 0;
    if(partes[1]){
      const p2 = inteiro(partes[1].replace(/\bcentavos?\b/, ' '));
      if(p2 !== null) dec = p2 / (p2 < 10 && /virgula|ponto/.test(t) ? 10 : 100);
    } else {
      // "dezoito e cinquenta" (sem "reais"): dezena depois de um número = centavos
      const m = t.match(/^(.*\S)\s+e\s+(vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|dez|quinze|cinco)$/);
      if(m && inteiro(m[1]) !== null && inteiro(m[1]) >= 1 && inteiro(m[1]) < 1000 && !/\b(cem|cento|mil|duzent|trezent|quatrocent|quinhent|seiscent|setecent|oitocent|novecent)/.test(m[1])){
        const base = inteiro(m[1]);
        // "vinte e cinco" é 25, não 20,05: só vira centavo se a base já tem unidade (ex: dezoito, vinte e dois)
        if(base % 10 !== 0 || base < 20) return Math.round((base + V[m[2]] / 100) * 100) / 100;
      }
    }
    return Math.round((p1 + dec + meio) * 100) / 100;
  }

  function nomeLimpo(t){ return String(t || '').replace(/[^\p{L}\p{N} ,\/()-]/gu, ' ').replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim(); }

  // Opções de verdade de uma lista (sem o "Colaborador (opcional)",
  // "Selecione..." etc., que é só o texto de quando está vazio)
  function opcoesReaisDaLista(el){
    return Array.from(el.options).filter(o => String(o.value || '').trim() !== '' && nomeLimpo(o.text) && !/^(selecione|escolha|--)/i.test(nomeLimpo(o.text)));
  }

  function perguntarCampoGuiado(aviso){
    aviso = aviso ? aviso + ' ' : '';
    const el = guiado.campos[guiado.i];
    const nome = nomeLimpo(rotuloDe(el)) || 'próximo campo';
    destacar(el);
    if(el.tagName === 'SELECT'){
      const reais = opcoesReaisDaLista(el);
      // Lista vazia (ex: nenhum colaborador ou fornecedor cadastrado ainda):
      // não adianta perguntar — avisa e passa pro próximo campo
      if(!reais.length){
        const avisoVazio = aviso + nome + ': ainda não tem nenhum cadastrado, então pulei. Pra usar, cadastra primeiro e depois escolhe aqui.';
        guiado.i++;
        if(guiado.i >= guiado.campos.length){ falar(avisoVazio); setTimeout(() => { if(guiado) terminarGuiado(); }, Math.max(3500, avisoVazio.length * 60)); return; }
        perguntarCampoGuiado(avisoVazio);
        return;
      }
      const opcoes = reais.map(o => nomeLimpo(o.text)).slice(0, 6);
      const mais = reais.length > 6 ? ' (tem mais, pode falar o nome)' : '';
      falar(aviso + nome + ': ' + opcoes.slice(0, -1).join(', ') + (opcoes.length > 1 ? ' ou ' : '') + opcoes[opcoes.length - 1] + '?' + mais);
      return;
    }
    let atual = String(el.value || '').trim();
    if(el.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(atual)){
      const [a, mm, d] = atual.split('-');
      atual = (atual === isoLocal(new Date())) ? 'hoje' : (+d) + ' de ' + MESES[+mm - 1].replace('marco', 'março');
    }
    falar(aviso + nome + '?' + (atual ? ' Agora está ' + atual + '. Fala outra data, ou "pular" pra manter.'.replace('outra data', el.type === 'date' ? 'outra data' : 'o novo') : ''));
  }

  function explicacaoDoQuadro(el){
    try{
      const quadro = el && el.closest('.emp-card, .lar-card, .agro-card, .fin-card, .card, section, form, [class*="card"]');
      if(!quadro) return '';
      const titulo = quadro.querySelector('h1, h2, h3, h4');
      const textos = Array.from(quadro.querySelectorAll('p, [class*="vazio"], .descricao, small'))
        .filter(n => !n.querySelector('input, select, textarea, button') && n.offsetParent !== null)
        .map(n => (n.innerText || '').trim()).filter(t => t.length > 15);
      let txt = (titulo ? nomeLimpo(titulo.innerText) + '. ' : '') + textos.join(' ');
      txt = txt.replace(/\s+/g, ' ').trim();
      if(txt.length > 450) txt = txt.slice(0, 450).replace(/[^.!?]*$/, '');
      return txt;
    } catch(e){ return ''; }
  }

  function comecarGuiado(){
    const achado = camposDoFormulario();
    if(!achado){
      falar('Não achei nenhum formulário aberto nessa tela. Abre o formulário, ou fala o nome do botão, tipo "novo lançamento".');
      return;
    }
    guiado = { campos: achado.campos, i: 0, botao: achado.botao, bloco: achado.bloco, preenchidos: [] };
    // Antes de perguntar, explica o que é esse formulário (o texto do quadro
    // onde ele está) — antes só saía preenchendo sem dizer pra que servia
    const explicacao = explicacaoDoQuadro(achado.campos[0]);
    const abertura = (explicacao ? explicacao + ' ' : '') + 'Vamos preencher. Em qualquer campo pode falar "pular", "voltar" ou "cancelar".';
    falar(abertura);
    setTimeout(() => { if(guiado) perguntarCampoGuiado(); }, Math.max(3800, abertura.length * 60));
  }

  function respostaParaData(t){
    const d = new Date();
    if(t === 'hoje') return d.toISOString().slice(0, 10);
    if(t === 'amanha'){ d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); }
    if(t === 'ontem'){ d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); }
    return null;
  }

  function terminarGuiado(){
    const resumo = guiado.campos
      .filter(el => String(el.value || '').trim())
      .map(el => nomeLimpo(rotuloDe(el)) + ' ' + (el.tagName === 'SELECT'
        ? nomeLimpo(el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : el.value)
        : (el.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(el.value)) ? (+el.value.slice(8)) + ' de ' + MESES[+el.value.slice(5, 7) - 1].replace('marco', 'março') : el.value))
      .join(', ');
    if(guiado.botao){
      guiado.esperandoSalvar = true;
      falar('Ficou assim: ' + (resumo || 'tudo em branco') + '. Posso ' + nomeLimpo(rotuloDe(guiado.botao)).toLowerCase() + '? Fala "sim" ou "não".');
    } else {
      falar('Pronto, preenchi: ' + (resumo || 'nada') + '. Agora fala o nome do botão pra salvar.');
      guiado = null;
    }
  }

  function processarGuiado(transcricao, t){
    // No meio de um preenchimento, "marcar X" / "desmarcar X" / "editar a
    // oferta do X" é comando novo, não resposta do campo — antes ficava
    // preso no preenchimento anterior e o "marcar Mel" não fazia nada
    if(/^(marcar|marca|marque|desmarcar|desmarca|desmarque)\s+\S/.test(t) || /^(editar|edita|mudar|muda|alterar|altera|ajustar|ajusta)\s+(a |o )?(oferta|promocao)\b/.test(t) || (/\b(oferta|promocao)\b/.test(t) && !guiado.esperandoSalvar && entenderPedidoOferta(t))){
      const antes = guiado;
      guiado = null;
      if(tratarMarcarPorNome(t)) return;
      guiado = antes;
    }
    if(['cancelar', 'cancela', 'sair', 'deixa', 'esquece', 'para de preencher', 'parar de preencher'].includes(t)){
      guiado = null;
      falar('Tudo bem, parei de preencher. O que já foi preenchido ficou na tela.');
      return;
    }
    if(guiado.esperandoSalvar){
      const b = guiado.botao;
      guiado = null;
      if(/^(sim|pode|confirmo|confirma|isso|claro|salva|salvar|ok|beleza)\b/.test(t)){
        clicar(b, rotuloDe(b), true);
        falar('Feito.');
      } else {
        falar('Não salvei. Pode conferir na tela, ou fala o nome do botão quando quiser.');
      }
      return;
    }
    if(t === 'voltar' || t === 'volta' || t === 'anterior'){
      guiado.i = Math.max(0, guiado.i - 1);
      perguntarCampoGuiado();
      return;
    }
    const el = guiado.campos[guiado.i];
    if(t === 'pular' || t === 'pula' || t === 'proximo' || t === 'deixa em branco' || t === 'em branco' || t === 'nada'){
      // segue sem mexer
    } else if(el.tagName === 'SELECT'){
      if(!escolher(el, transcricao)){
        // Fala quais nomes existem — antes só dizia "não achei", e a pessoa
        // ficava sem saber se era pra falar outro nome ou cadastrar primeiro
        const reais = opcoesReaisDaLista(el).map(o => nomeLimpo(o.text));
        const lista = reais.slice(0, 8);
        const nomeCampo = (nomeLimpo(rotuloDe(el)) || 'essa lista').toLowerCase();
        falar('Não achei "' + String(transcricao).trim() + '" em ' + nomeCampo + '. '
          + (lista.length ? 'Os que tem são: ' + lista.join(', ') + (reais.length > 8 ? ' e mais alguns' : '') + '. Fala um deles, ou "pular". Se for alguém novo, pula e cadastra depois.' : 'Ainda não tem ninguém cadastrado aqui. Fala "pular".'));
        return;
      }
    } else if(el.type === 'date'){
      const iso = dataFaladaParaISO(transcricao);
      if(!iso){ falar('Não entendi a data. Fala tipo "25 de novembro", "ontem", ou "pular".'); return; }
      preencher(el, iso);
    } else if(/senha|pin/i.test(rotuloDe(el) + ' ' + (el.placeholder || '') + ' ' + (el.id || '')) && (el.type === 'password' || el.getAttribute('inputmode') === 'numeric')){
      // Senha de números: "um dois três quatro", "doze trinta e quatro"... só os dígitos
      let digitos = typeof extrairDigitosFaladosComum === 'function' ? extrairDigitosFaladosComum(transcricao) : '';
      if(!digitos) digitos = String(transcricao).replace(/\D/g, '');
      if(!digitos){ falar('Não entendi os números. Fala a senha número por número, ou "cancelar".'); return; }
      const max = parseInt(el.getAttribute('maxlength'), 10);
      if(max > 0 && digitos.length > max){ falar('Ficou com ' + digitos.length + ' números, o máximo é ' + max + '. Fala de novo.'); return; }
      preencher(el, digitos);
    } else {
      // tira "é", "o valor é", "coloca" do começo da resposta
      const valor = String(transcricao).replace(/^\s*(e|é|o valor e|o valor é|coloca|bota|põe|poe|fica)\s+/i, '').trim();
      // Campo de número (valor, quantidade, área...) e não veio número: pergunta de novo
      const ehNumero = el.type === 'number' || el.getAttribute('inputmode') === 'decimal' || el.getAttribute('inputmode') === 'numeric'
        || /(valor|pre[cç]o|quantidade|qtd|area|área|hectare|peso|litros|cabe[cç]as)/i.test(rotuloDe(el));
      // O celular às vezes escreve o número por extenso ("dois", "dezoito
      // e cinquenta") — antes isso dava "não entendi o número"
      let valorFinal = valor;
      if(ehNumero && !/\d/.test(valorFinal)){
        const n = numeroPorExtenso(valorFinal);
        if(n === null){
          falar('Não entendi o número. Fala só o número, tipo "cento e vinte" ou "120", ou "pular".');
          return;
        }
        valorFinal = String(n).replace('.', ',');
      }
      preencher(el, valorFinal);
    }
    guiado.i = atualizarCamposGuiado(el);
    if(guiado.i >= guiado.campos.length){ terminarGuiado(); return; }
    perguntarCampoGuiado();
  }

  // ---------- PROCESSAR UMA FALA ----------
  async function processar(transcricaoBruta){
    let transcricao = tirarEco(transcricaoBruta);
    if(!transcricao.trim()) return;
    ouvido(transcricao);
    const t = normalizar(transcricao);

    // Desligar
    if(['parar', 'desligar', 'sair', 'desligar voz', 'parar voz', 'cala a boca', 'fica quieto'].includes(t) || t.includes('desligar o modo voz') || t.includes('desativar modo voz')){
      falar('Modo voz desligado.');
      setTimeout(() => parar(true), 1500);
      return;
    }

    // Está no meio do "preencher" guiado: a fala é a resposta do campo —
    // MAS se a pessoa falou o nome de uma aba/botão da tela (ex: "Produção")
    // ou de outra página, ela mudou de ideia: sai do preencher e faz isso.
    if(guiado){
      const botaoComEsseNome = !guiado.esperandoSalvar && coletarTela().some(e =>
        (e.tipo === 'botao' || e.tipo === 'link') &&
        normalizar(e.rotulo).replace(/[^a-z0-9 ]/g, '').trim() === t &&
        !(guiado.botao && mapaElementos.get(e.id) === guiado.botao));
      const campoAtual = guiado.campos[guiado.i];
      const respostaQueNaoServe = campoAtual && campoAtual.tagName === 'SELECT' &&
        !Array.from(campoAtual.options).some(o => normalizar(o.text).includes(t) || t.includes(normalizar(o.text).replace(/[^a-z0-9 ]/g, '').trim()));
      const outraPagina = respostaQueNaoServe && typeof verificarNavegacaoUniversalPorVoz === 'function' && verificarNavegacaoUniversalPorVoz(t, cfg.pagina);
      if(botaoComEsseNome || outraPagina){
        guiado = null;
        // segue pro processamento normal lá embaixo (clica a aba / vai pra página)
      } else {
        processarGuiado(transcricao, t);
        return;
      }
    }

    if(/^(preencher|preenche|me ajuda a preencher|vamos preencher|preencher formulario|preencher o formulario|preencher pra mim)\b/.test(t)){
      comecarGuiado();
      return;
    }

    // Resposta de uma confirmação pendente
    if(pendente){
      const p = pendente;
      pendente = null;
      if(/^(sim|pode|confirmo|confirma|isso|claro|pode sim|tenho|tenho certeza|ok)\b/.test(t)){
        clicar(p.el, p.rotulo, true);
        falar('Feito.');
      } else {
        falar('Tudo bem, não fiz nada.');
      }
      return;
    }

    if(t === 'ajuda' || t.includes('o que eu posso falar') || t.includes('o que posso falar') || t.includes('quais comandos')){
      falar('Fala "preencher" que eu vou perguntando campo por campo. Ou fala o nome de um botão ou aba, tipo "salvar". Pra escrever direto, fala o campo e o valor, tipo "descrição aluguel" ou "valor cento e cinquenta". Também dá pra perguntar o que tem na tela, falar "ler a tela", "desce", "sobe", ir pra outra página, ou "parar".');
      return;
    }

    const pediuLeitura = ['ler a tela', 'le a tela', 'ler tela', 'resumo', 'me da um resumo', 'o que tem na tela', 'ler', 'le pra mim', 'o que tem aqui'].includes(t);
    if(pediuLeitura && cfg && typeof cfg.lerTela === 'function'){
      let resumo = '';
      try{ resumo = cfg.lerTela(); } catch(e){}
      if(resumo){ falar(resumo); return; }
    }
    // Sem resumo pronto pra essa tela: a IA resume o que está aparecendo
    if(pediuLeitura) transcricao = 'Faz um resumo curto, em 2 ou 3 frases, do que está aparecendo na tela agora (valores e itens principais).';

    if(['desce', 'descer', 'rola pra baixo', 'pra baixo', 'mais pra baixo'].includes(t)){ window.scrollBy({ top: window.innerHeight * 0.7, behavior: 'smooth' }); return; }
    if(['sobe', 'subir', 'rola pra cima', 'pra cima', 'mais pra cima'].includes(t)){ window.scrollBy({ top: -window.innerHeight * 0.7, behavior: 'smooth' }); return; }
    if(t === 'voltar' || t === 'volta'){ localStorage.setItem('retomarModoVozAoCarregar', '1'); falar('Voltando.'); setTimeout(() => history.back(), 900); return; }

    // Uma aba/botão DESTA tela com exatamente esse nome tem prioridade sobre
    // ir pra outra página (ex: "pedidos" no Gerenciar empresa é a aba Pedidos,
    // não a tela de pedidos recebidos da vitrine)
    const temNaTela = !pediuLeitura && coletarTela().some(e => (e.tipo === 'botao' || e.tipo === 'link') &&
      normalizar(e.rotulo).replace(/[^a-z0-9 ]/g, '').trim() === t);

    // "Marcar batata frita" / "desmarcar o bolo" / "colocar o bolo em
    // oferta": acha a caixinha pelo nome do item e marca/desmarca (sem IA).
    // Antes a IA às vezes escrevia o nome num campo de texto da tela.
    if(tratarMarcarPorNome(t)) return;

    // "Trocar senha" numa tela que tem uma senha PRÓPRIA (ex: senha
    // gerencial do PDV em Gerenciar empresa): é essa senha, não a da conta
    // do GuiaZap — antes ia pra página inicial trocar a senha da conta.
    // Pra senha da conta, a pessoa fala "senha da conta".
    if(!temNaTela && /\bsenha\b/.test(t) && !/\b(conta|guiazap|login|app)\b/.test(t)){
      const blocoSenha = acharBlocoDeSenhaNaTela();
      if(blocoSenha){
        guiado = { campos: [blocoSenha.campo], i: 0, botao: blocoSenha.botao, bloco: blocoSenha.bloco, preenchidos: [] };
        destacar(blocoSenha.campo);
        try{ blocoSenha.campo.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(e){}
        falar('Aqui é a ' + (blocoSenha.titulo || 'senha dessa tela') + '. Fala os números da nova senha. Se era a senha da sua conta do GuiaZap, fala "cancelar" e depois "senha da conta".');
        return;
      }
    }

    // Ir pra outra página (lista local, sem IA)
    if(!temNaTela && typeof verificarNavegacaoUniversalPorVoz === 'function'){
      const destino = verificarNavegacaoUniversalPorVoz(t, cfg.pagina);
      if(destino && destino.url){
        localStorage.setItem('retomarModoVozAoCarregar', '1');
        falar(destino.fala);
        setTimeout(() => { location.href = destino.url; }, 1200);
        return;
      }
    }

    const elementos = coletarTela();

    // Falou exatamente o nome de um botão/aba da tela: clica direto
    const exato = pediuLeitura ? [] : elementos.filter(e => (e.tipo === 'botao' || e.tipo === 'link') && normalizar(e.rotulo).replace(/[^a-z0-9 ]/g, '').trim() === t);
    if(exato.length === 1){
      const el = mapaElementos.get(exato[0].id);
      clicar(el, exato[0].rotulo);
      if(pendente) return;
      // Botão de "novo/adicionar/cadastrar" que abre formulário: já começa a perguntar
      if(/^(\+|novo|nova|adicionar|cadastrar|lancar|lançar|incluir|criar)/i.test(nomeLimpo(exato[0].rotulo))){
        setTimeout(() => {
          const achado = camposDoFormulario();
          const vazios = achado ? achado.campos.filter(c => c.tagName !== 'SELECT' && !String(c.value || '').trim()).length : 0;
          if(vazios >= 2) comecarGuiado();
          else falar('Ok, ' + nomeLimpo(exato[0].rotulo) + '.');
        }, 900);
        return;
      }
      // Aba/botão que mostrou um formulário: avisa que dá pra preencher por voz
      setTimeout(() => {
        const achado = camposDoFormulario();
        const vazios = achado ? achado.campos.filter(c => c.tagName !== 'SELECT' && !String(c.value || '').trim()).length : 0;
        falar('Ok, ' + nomeLimpo(exato[0].rotulo) + '.' + (vazios >= 2 ? ' Pra cadastrar aqui, fala "preencher".' : ''));
      }, 700);
      return;
    }

    // O resto: a IA olha a tela e decide
    const token = tokenLogin();
    if(!token){
      falar('Pra comandos mais completos, entra na sua conta primeiro.');
      return;
    }
    status('🤔 Pensando...');
    let resultado = null;
    try{
      const resp = await fetch('/.netlify/functions/interpretar-comando-voz-generico', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          texto: transcricao,
          contexto: 'tela ' + (cfg.nome || cfg.pagina),
          semCache: true,
          acoesDisponiveis: [
            { nome: 'CLICAR', descricao: 'apertar um botão, aba ou link da tela', params: '{"id": "id do elemento"}' },
            { nome: 'PREENCHER', descricao: 'preencher um formulário: escrever em campos e/ou escolher opção em listas e marcar caixinhas, tudo de uma vez (ex: tipo Despesa + valor + descrição)', params: '{"campos": [{"id": "id do campo ou da lista", "valor": "texto, número já convertido (ex: 150.50, 2026-12-05) ou o texto da opção da lista"}], "depois_clicar": "id de botão pra apertar depois, só se a pessoa pediu pra salvar/adicionar/enviar, senão null"}' },
            { nome: 'ESCOLHER', descricao: 'escolher uma opção de uma lista (select)', params: '{"id": "id da lista", "opcao": "texto da opção"}' },
            { nome: 'MARCAR', descricao: 'marcar ou desmarcar uma caixinha', params: '{"id": "id", "marcado": true}' },
            { nome: 'RESPONDER', descricao: 'responder uma pergunta usando SÓ o texto da tela (valores, totais, listas, o que está aparecendo). A resposta vai em voice_response', params: '{}' }
          ],
          dadosContexto: {
            pagina: cfg.nome || cfg.pagina,
            elementos,
            textoDaTela: textoDaTela(),
            regras: 'Use só ids da lista "elementos". Valores em dinheiro: número com ponto (150.50). Datas: AAAA-MM-DD (hoje é ' + new Date().toISOString().slice(0, 10) + '). Se a pessoa pedir algo que não existe na tela, action NENHUMA e diga em voice_response onde provavelmente fica (qual aba/botão). Nunca faça pergunta de volta.'
          }
        })
      });
      if(resp.status === 401){ falar('Sua sessão expirou. Entra de novo na conta.'); return; }
      if(resp.status === 429){ const d = await resp.json().catch(() => ({})); falar(d.error || 'Limite de comandos de hoje atingido.'); return; }
      resultado = await resp.json().catch(() => null);
    } catch(e){
      console.error(e);
    }
    if(!resultado){ falar('Não consegui entender agora. Tenta falar o nome do botão.'); return; }

    const acao = String(resultado.action || '').toUpperCase();
    const p = resultado.params || {};
    const resposta = resultado.voice_response || '';

    if(acao === 'CLICAR'){
      const el = mapaElementos.get(p.id);
      if(!el){ falar('Não achei esse botão na tela.'); return; }
      clicar(el, rotuloDe(el));
      if(!pendente) falar(resposta || 'Feito.');
      return;
    }
    if(acao === 'PREENCHER'){
      const campos = Array.isArray(p.campos) ? p.campos : (p.id ? [{ id: p.id, valor: p.valor }] : []);
      let feitos = 0;
      campos.forEach(c => {
        const el = mapaElementos.get(c.id);
        if(!el) return;
        if(el.tagName === 'SELECT'){ if(escolher(el, c.valor)) feitos++; return; }
        if(el.type === 'checkbox' || el.type === 'radio'){
          const quer = !/^(false|nao|não|0)$/i.test(String(c.valor));
          if(!!el.checked !== quer) el.click();
          feitos++;
          return;
        }
        preencher(el, c.valor);
        feitos++;
      });
      if(!feitos){ falar('Não achei esse campo na tela.'); return; }
      if(p.depois_clicar && mapaElementos.get(p.depois_clicar)){
        const b = mapaElementos.get(p.depois_clicar);
        setTimeout(() => clicar(b, rotuloDe(b)), 400);
      }
      falar(resposta || 'Preenchido.');
      return;
    }
    if(acao === 'ESCOLHER'){
      const el = mapaElementos.get(p.id);
      const escolhida = el ? escolher(el, p.opcao) : false;
      falar(escolhida ? (resposta || ('Escolhi ' + escolhida + '.')) : 'Não achei essa opção.');
      return;
    }
    if(acao === 'MARCAR'){
      const el = mapaElementos.get(p.id);
      if(!el){ falar('Não achei essa opção.'); return; }
      if(!!el.checked !== !!p.marcado){ destacar(el); el.click(); }
      falar(resposta || 'Feito.');
      return;
    }
    if(acao === 'RESPONDER'){
      falar(resposta || 'Não achei essa informação na tela.');
      return;
    }

    // NENHUMA: talvez queira ir pra outra página
    if(typeof verificarNavegacaoUniversalPorVozComIA === 'function'){
      const destino = await verificarNavegacaoUniversalPorVozComIA(t, transcricao, cfg.pagina);
      if(destino && destino.url){
        localStorage.setItem('retomarModoVozAoCarregar', '1');
        falar(destino.fala);
        setTimeout(() => { location.href = destino.url; }, 1200);
        return;
      }
    }
    falar(resposta || 'Não entendi. Fala "preencher" que eu vou perguntando, ou "ajuda".');
  }

  // ---------- ALERT/CONFIRM sem travar a voz ----------
  // Com o modo voz ligado, os avisos da tela são falados (em vez de uma
  // caixa que só some tocando). Confirmação de algo que a pessoa acabou de
  // pedir por voz (e já disse "sim") passa direto.
  function trocarCaixasDeDialogo(){
    if(alertOriginal) return;
    alertOriginal = window.alert;
    confirmOriginal = window.confirm;
    window.alert = function(msg){
      if(!ativo) return alertOriginal.call(window, msg);
      toast(String(msg));
      falar(String(msg));
    };
    window.confirm = function(msg){
      if(ativo && Date.now() - confirmouAgora < 4000) return true;
      return confirmOriginal.call(window, msg);
    };
  }
  function devolverCaixasDeDialogo(){
    if(!alertOriginal) return;
    window.alert = alertOriginal;
    window.confirm = confirmOriginal;
    alertOriginal = null; confirmOriginal = null;
  }

  // ---------- LIGAR / DESLIGAR ----------
  function criarReconhecimento(){
    const Api = window.SpeechRecognition || window.webkitSpeechRecognition;
    reconhecimento = new Api();
    reconhecimento.lang = 'pt-BR';
    reconhecimento.continuous = true;
    reconhecimento.interimResults = false;
    reconhecimento.maxAlternatives = 3;
    reconhecimento.onstart = () => { ultimoSinal = Date.now(); };
    reconhecimento.onresult = (ev) => {
      ultimoSinal = Date.now();
      if(!ativo) return;
      const r = ev.results[ev.results.length - 1];
      const texto = (r && r[0] && r[0].transcript || '').trim();
      if(!texto) return;
      if(window.speechSynthesis) try{ window.speechSynthesis.cancel(); } catch(e){}
      falando = false;
      processar(texto);
    };
    reconhecimento.onend = () => {
      ultimoSinal = Date.now();
      if(ativo && !falando){ try{ reconhecimento.start(); } catch(e){} }
    };
    reconhecimento.onerror = (ev) => {
      ultimoSinal = Date.now();
      if(ev.error === 'not-allowed'){
        falar('Preciso de permissão pra usar o microfone.');
        parar(true);
      }
    };
    try{ reconhecimento.start(); } catch(e){}
  }

  function iniciar(automatico){
    const Api = window.SpeechRecognition || window.webkitSpeechRecognition;
    if(!Api){
      if(!automatico) (alertOriginal || window.alert).call(window, 'Esse navegador não tem comando de voz. Usa o Chrome no celular.');
      return;
    }
    ativo = true;
    pendente = null;
    trocarCaixasDeDialogo();
    if(typeof ativarModoVozPermanente === 'function' && !automatico){ /* só a escolha da pessoa no index liga o permanente */ }
    document.getElementById('mvg-botao').classList.add('mvg-ligado');
    document.getElementById('mvg-botao').setAttribute('aria-label', 'Desligar comando de voz');
    document.getElementById('mvg-painel').style.display = 'block';
    criarReconhecimento();
    clearInterval(vigia);
    vigia = setInterval(() => {
      if(!ativo){ clearInterval(vigia); return; }
      if(falando) return;
      if(Date.now() - ultimoSinal > 9000){
        try{ reconhecimento.onend = null; reconhecimento.stop(); } catch(e){}
        criarReconhecimento();
      }
    }, 4000);
    falar(cfg.boasVindas || ('Comando de voz ligado em ' + (cfg.nome || 'essa tela') + '. Fala "preencher" que eu vou perguntando, fala o nome de um botão, ou "ajuda".'));
  }

  function parar(porPedido){
    ativo = false;
    pendente = null;
    guiado = null;
    clearInterval(vigia);
    if(reconhecimento){
      reconhecimento.onresult = null; reconhecimento.onend = null; reconhecimento.onerror = null;
      try{ reconhecimento.abort(); } catch(e){}
      reconhecimento = null;
    }
    if(window.speechSynthesis) try{ window.speechSynthesis.cancel(); } catch(e){}
    devolverCaixasDeDialogo();
    if(porPedido && typeof desativarModoVozPermanente === 'function') desativarModoVozPermanente();
    const b = document.getElementById('mvg-botao');
    if(b){ b.classList.remove('mvg-ligado'); b.setAttribute('aria-label', 'Ligar comando de voz'); }
    const p = document.getElementById('mvg-painel');
    if(p) p.style.display = 'none';
  }

  // A página pode falar um resultado do jeito certo (ex: código soletrado)
  window.falarModoVozGerenciamento = function(texto){ if(ativo){ falar(texto); return true; } return false; };

  window.iniciarModoVozGerenciamento = function(config){
    cfg = config || {};
    const comecar = () => {
      montarInterface();
      // Veio de outra página com o modo voz ligado? Continua ligado aqui.
      const veioComVoz = localStorage.getItem('retomarModoVozAoCarregar') === '1';
      const permanente = (typeof modoVozPermanenteAtivo === 'function') && modoVozPermanenteAtivo();
      if(veioComVoz) localStorage.removeItem('retomarModoVozAoCarregar');
      if(typeof consumirRetomarModoVozDireto === 'function') consumirRetomarModoVozDireto();
      if(veioComVoz || permanente) setTimeout(() => iniciar(true), 900);
    };
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', comecar);
    else comecar();
  };

  // Ao sair da página com a voz ligada, a próxima já abre ouvindo
  window.addEventListener('pagehide', () => { if(ativo) localStorage.setItem('retomarModoVozAoCarregar', '1'); });

  // Pra teste
  window._mvgInterno = { dataFaladaParaISO, estadoGuiado: () => guiado, normalizar, tirarEco, coletarTela, processar, setUltimoFalado: t => { ultimoTextoFalado = t; } };
})();