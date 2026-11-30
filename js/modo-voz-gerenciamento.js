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
    painel.innerHTML = '<div class="mvg-status" id="mvg-status">🎙️ Pode falar</div><div class="mvg-ouvido" id="mvg-ouvido"></div><div class="mvg-dica">Fala o nome de um botão, "ler a tela", "ajuda" ou "parar".</div>';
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
  function falar(texto){
    if(!texto) return;
    ultimoTextoFalado = texto;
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
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
    destacar(el);
    confirmouAgora = Date.now();
    // Link pra outra página: o modo voz continua ligado na próxima
    if(el.tagName.toLowerCase() === 'a' && el.getAttribute('href') && !el.getAttribute('href').startsWith('#')){
      localStorage.setItem('retomarModoVozAoCarregar', '1');
    }
    setTimeout(() => {
      try{ el.click(); } catch(e){ console.error(e); }
    }, 250);
  }

  function preencher(el, valor){
    destacar(el);
    let v = String(valor == null ? '' : valor);
    if(el.type === 'number' || /valor|preco|preço|quantidade|qtd/i.test(rotuloDe(el))){
      // "cento e cinquenta reais" a IA já manda em número; aqui só limpa
      const m = v.replace(/r\$\s*/i, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.').match(/-?\d+(\.\d+)?/);
      if(m && el.type === 'number') v = m[0];
      else if(m && el.type !== 'number') v = m[0].replace('.', ',');
    }
    if(el.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v) === false){
      const d = v.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
      if(d) v = (d[3].length === 2 ? '20' + d[3] : d[3]) + '-' + d[2].padStart(2, '0') + '-' + d[1].padStart(2, '0');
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
      falar('Você pode falar o nome de um botão ou aba, tipo "salvar". Pra escrever num campo, fala o campo e o valor, tipo "descrição aluguel" ou "valor cento e cinquenta". Também dá pra perguntar o que tem na tela, falar "ler a tela", "desce", "sobe", ir pra outra página, ou "parar".');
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

    // Ir pra outra página (lista local, sem IA)
    if(typeof verificarNavegacaoUniversalPorVoz === 'function'){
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
      if(!pendente) falar('Ok, ' + exato[0].rotulo.replace(/[^\p{L}\p{N} ]/gu, '').trim() + '.');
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
    falar(resposta || 'Não entendi. Fala "ajuda" pra ver o que dá pra fazer.');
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
    falar(cfg.boasVindas || ('Comando de voz ligado em ' + (cfg.nome || 'essa tela') + '. Fala o nome de um botão, faz uma pergunta, ou fala "ajuda".'));
  }

  function parar(porPedido){
    ativo = false;
    pendente = null;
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
  window._mvgInterno = { normalizar, tirarEco, coletarTela, processar, setUltimoFalado: t => { ultimoTextoFalado = t; } };
})();
