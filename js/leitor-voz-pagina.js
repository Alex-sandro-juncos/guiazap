// Leitor por voz para páginas de texto (Termos de Uso, Privacidade, ajudas).
// Quando a pessoa chega pelo modo voz (ou tem o modo voz permanente ligado),
// a página é lida em voz alta, parte por parte, e dá pra comandar falando:
// "parar", "continuar", "próximo", "anterior", "repetir", "índice",
// "parte 3", "voltar" (volta pra página anterior) ou qualquer comando de
// navegação ("ir pra vitrine", "menu"...). Também tem um botão "Ouvir esta
// página" pra quem usa por toque.
(function(){
  const synth = window.speechSynthesis;
  const ApiReconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition;
  let partes = [];          // [{ titulo, el, trechos: [texto, ...] }]
  let tituloPagina = '';
  let parteAtual = 0, trechoAtual = 0;
  let lendo = false, ativo = false, falandoSistema = false;
  let reconhecimento = null, vigia = null, ultimoSinal = 0;
  let idFala = 0;

  function norm(s){
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Quebra texto grande em pedaços de até ~220 letras (o celular corta
  // falas muito longas)
  function quebrar(texto){
    const frases = String(texto).replace(/\s+/g, ' ').trim().match(/[^.!?;:]+[.!?;:]*\s*/g) || [];
    const out = [];
    let atual = '';
    frases.forEach(f => {
      if((atual + f).length > 220 && atual){ out.push(atual.trim()); atual = ''; }
      atual += f;
    });
    if(atual.trim()) out.push(atual.trim());
    return out;
  }

  function montarPartes(){
    const raiz = document.querySelector('.termos-container, main, article, .container') || document.body;
    const h1 = raiz.querySelector('h1') || document.querySelector('h1');
    tituloPagina = h1 ? h1.innerText.trim() : document.title.replace(/—.*$/, '').trim();
    partes = [];
    let parte = { titulo: 'Introdução', el: h1 || raiz, trechos: [] };
    Array.from(raiz.querySelectorAll('h2, h3, .passo-titulo, p, li, .passo-texto')).forEach(el => {
      if(el.closest('#leitor-voz-painel')) return;
      if(el.tagName === 'H2' || el.tagName === 'H3' || el.classList.contains('passo-titulo')){
        if(parte.trechos.length) partes.push(parte);
        parte = { titulo: el.innerText.trim(), el, trechos: [] };
        return;
      }
      if(el.tagName === 'P' && el.closest('li')) return;
      if(el.classList.contains('atualizado')) return;
      const txt = el.innerText.trim();
      if(txt) parte.trechos.push(...quebrar(txt));
    });
    if(parte.trechos.length) partes.push(parte);
  }

  function status(txt){
    const s = document.getElementById('leitor-voz-status');
    if(s) s.textContent = txt;
  }

  function falarSistema(texto, depois){
    idFala++;
    const meu = idFala;
    try{ synth.cancel(); } catch(e){}
    falandoSistema = true;
    status('🔊 ' + texto);
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'pt-BR';
    u.onend = () => { if(meu !== idFala) return; falandoSistema = false; if(depois) depois(); };
    u.onerror = () => { if(meu !== idFala) return; falandoSistema = false; };
    synth.speak(u);
  }

  function lerTrecho(){
    if(!lendo) return;
    const parte = partes[parteAtual];
    if(!parte){
      lendo = false;
      falarSistema('Terminei de ler. Fala "repetir do começo", "índice", ou o nome de outra página.');
      return;
    }
    if(trechoAtual === 0 && parte.el){
      try{ parte.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch(e){}
    }
    let texto = parte.trechos[trechoAtual];
    if(trechoAtual === 0 && parte.titulo && parte.titulo !== 'Introdução') texto = parte.titulo + '. ' + texto;
    idFala++;
    const meu = idFala;
    try{ synth.cancel(); } catch(e){}
    status('📖 Lendo: ' + (parte.titulo || tituloPagina));
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'pt-BR';
    u.onend = () => {
      if(meu !== idFala || !lendo) return;
      trechoAtual++;
      if(trechoAtual >= parte.trechos.length){ parteAtual++; trechoAtual = 0; }
      lerTrecho();
    };
    u.onerror = () => {};
    synth.speak(u);
  }

  function comecarLeitura(daParte){
    parteAtual = Math.max(0, Math.min(daParte || 0, partes.length - 1));
    trechoAtual = 0;
    lendo = true;
    lerTrecho();
  }

  function pausar(){
    lendo = false;
    idFala++;
    try{ synth.cancel(); } catch(e){}
  }

  function indiceFalado(){
    return partes.map((p, i) => (i + 1) + ', ' + p.titulo).join('. ');
  }

  const NUMEROS = { um:1, uma:1, primeira:1, primeiro:1, dois:2, duas:2, segunda:2, segundo:2, tres:3, terceira:3, terceiro:3, quatro:4, quarta:4, quarto:4, cinco:5, quinta:5, quinto:5, seis:6, sexta:6, sexto:6, sete:7, setima:7, setimo:7, oito:8, oitava:8, oitavo:8, nove:9, nona:9, nono:9, dez:10, decima:10, decimo:10, onze:11, doze:12, treze:13, catorze:14, quatorze:14, quinze:15 };

  function processar(fala){
    const t = norm(fala);
    if(!t) return;
    // Enquanto lê, o microfone ouve a própria leitura: só aceita comando curto
    const curto = t.split(' ').length <= 5;
    if((lendo || falandoSistema) && !curto) return;

    if(/^(desligar|desativar modo voz|cala boca|fica quieto|fique quieto|sair do modo voz)/.test(t)){
      pausar();
      falarSistema('Modo voz desligado.', parar);
      return;
    }
    if(/^(parar|para|pare|pausar|pausa|chega|espera|silencio)$/.test(t)){
      pausar();
      falarSistema('Parei. Fala "continuar", "próximo", "índice", ou "voltar".');
      return;
    }
    if(/^(continuar|continua|continue|ler|le|leia|pode ler|seguir|segue)$/.test(t)){
      lendo = true; lerTrecho(); return;
    }
    if(/^(proximo|proxima|pula|pular|avanca|avancar|proxima parte|proximo assunto)$/.test(t)){
      pausar();
      parteAtual = Math.min(parteAtual + 1, partes.length);
      trechoAtual = 0; lendo = true; lerTrecho(); return;
    }
    if(/^(anterior|parte anterior|volta uma|voltar uma|volta um pouco)$/.test(t)){
      pausar();
      parteAtual = Math.max(parteAtual - 1, 0);
      trechoAtual = 0; lendo = true; lerTrecho(); return;
    }
    if(/^(repetir|repete|de novo|outra vez)$/.test(t)){
      pausar(); trechoAtual = 0; lendo = true; lerTrecho(); return;
    }
    if(/(do comeco|desde o comeco|do inicio)/.test(t)){
      pausar(); comecarLeitura(0); return;
    }
    if(/^(indice|sumario|titulos|partes|quais (sao )?as partes|o que tem)$/.test(t)){
      pausar();
      falarSistema(tituloPagina + ' tem ' + partes.length + ' partes: ' + indiceFalado() + '. Fala o número da parte que quer ouvir.');
      return;
    }
    const mNum = t.match(/^(parte |item |numero |a |o )?(\d{1,2}|[a-z]+)$/);
    if(mNum){
      const n = /^\d+$/.test(mNum[2]) ? parseInt(mNum[2], 10) : NUMEROS[mNum[2]];
      if(n && n >= 1 && n <= partes.length){ pausar(); comecarLeitura(n - 1); return; }
    }
    // Pelo nome da parte ("pagamentos", "seus direitos")
    const porTitulo = partes.findIndex(p => p.titulo !== 'Introdução' && t.length >= 4 && norm(p.titulo).includes(t));
    if(porTitulo >= 0){ pausar(); comecarLeitura(porTitulo); return; }

    if(/^(voltar|volta|sair|fechar)$/.test(t)){
      pausar();
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
      falarSistema('Voltando...', () => { if(history.length > 1) history.back(); else location.href = 'index.html'; });
      return;
    }
    if(typeof verificarNavegacaoUniversalPorVoz === 'function'){
      const pagina = location.pathname.split('/').pop() || 'index.html';
      const destino = verificarNavegacaoUniversalPorVoz(t, pagina);
      if(destino){
        pausar();
        localStorage.setItem('retomarModoVozAoCarregar', '1');
        if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
        falarSistema(destino.fala, () => { location.href = destino.url; });
        return;
      }
    }
    if(!lendo && !falandoSistema){
      falarSistema('Não entendi. Fala "continuar", "próximo", "anterior", "índice", "parar" ou "voltar".');
    }
  }

  function ouvir(){
    if(!ApiReconhecimento) return;
    reconhecimento = new ApiReconhecimento();
    reconhecimento.lang = 'pt-BR';
    reconhecimento.continuous = true;
    reconhecimento.interimResults = false;
    reconhecimento.onresult = (ev) => {
      ultimoSinal = Date.now();
      const r = ev.results[ev.results.length - 1];
      if(!r || !r.isFinal) return;
      const txt = (r[0] && r[0].transcript || '').trim();
      const tr = document.getElementById('leitor-voz-ouvido');
      if(tr) tr.textContent = '🗣️ "' + txt + '"';
      processar(txt);
    };
    reconhecimento.onend = () => { ultimoSinal = Date.now(); if(ativo){ try{ reconhecimento.start(); } catch(e){} } };
    reconhecimento.onerror = (ev) => {
      // O celular às vezes só libera o microfone depois de um toque na
      // tela (quando a página abriu sozinha, vinda de outra por voz). Em
      // vez de desistir, deixa a tela inteira como botão pra liberar.
      if(ev.error === 'not-allowed' || ev.error === 'service-not-allowed'){
        status('Toque em qualquer lugar da tela pra eu ouvir seus comandos.');
        if(!document.getElementById('leitor-voz-liberar-mic')){
          const cobre = document.createElement('div');
          cobre.id = 'leitor-voz-liberar-mic';
          cobre.setAttribute('role', 'button');
          cobre.setAttribute('aria-label', 'Toque pra ligar o microfone');
          cobre.style.cssText = 'position:fixed; inset:0; z-index:2147483000; background:rgba(0,0,0,0.01);';
          cobre.addEventListener('click', () => {
            cobre.remove();
            try{ reconhecimento.start(); } catch(e){}
            status('Pode falar.');
          }, { once: true });
          document.body.appendChild(cobre);
          falarSistema('Pra eu ouvir seus comandos, toca uma vez em qualquer lugar da tela.');
        }
      }
    };
    try{ reconhecimento.start(); } catch(e){}
    ultimoSinal = Date.now();
    clearInterval(vigia);
    vigia = setInterval(() => {
      if(!ativo){ clearInterval(vigia); return; }
      if(Date.now() - ultimoSinal > 9000){
        ultimoSinal = Date.now();
        try{ reconhecimento.abort(); } catch(e){}
        setTimeout(() => { try{ reconhecimento.start(); } catch(e){} }, 300);
      }
    }, 3000);
  }

  function mostrarPainel(){
    const p = document.getElementById('leitor-voz-painel');
    if(p) p.style.display = 'flex';
    const b = document.getElementById('leitor-voz-botao');
    if(b) b.style.display = 'none';
  }

  function iniciar(){
    if(ativo) return;
    if(!synth){ alert('Seu navegador não consegue ler em voz alta. Usa o Chrome.'); return; }
    montarPartes();
    if(!partes.length) return;
    ativo = true;
    mostrarPainel();
    ouvir();
    falarSistema(tituloPagina + '. Vou ler pra você, são ' + partes.length + ' partes. A qualquer momento fala "parar", "próximo", "anterior", "índice" ou "voltar".', () => comecarLeitura(0));
  }

  function parar(){
    ativo = false;
    pausar();
    clearInterval(vigia);
    if(reconhecimento){ reconhecimento.onend = null; try{ reconhecimento.abort(); } catch(e){} reconhecimento = null; }
    if(typeof desativarModoVozPermanente === 'function') desativarModoVozPermanente();
    const p = document.getElementById('leitor-voz-painel');
    if(p) p.style.display = 'none';
    const b = document.getElementById('leitor-voz-botao');
    if(b) b.style.display = 'block';
  }

  function criarInterface(){
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.id = 'leitor-voz-botao';
    botao.textContent = '🔊 Ouvir esta página';
    botao.style.cssText = 'position:fixed; right:14px; bottom:18px; z-index:9998; background:#6b46c1; color:#fff; border:none; border-radius:50px; padding:12px 18px; font-size:0.95rem; font-weight:700; box-shadow:0 4px 14px rgba(0,0,0,0.25); cursor:pointer;';
    botao.onclick = iniciar;
    document.body.appendChild(botao);

    const painel = document.createElement('div');
    painel.id = 'leitor-voz-painel';
    painel.style.cssText = 'position:fixed; left:12px; right:12px; bottom:14px; z-index:9999; background:#1c1c2e; color:#fff; border-radius:16px; padding:12px 14px; display:none; align-items:center; gap:10px; box-shadow:0 6px 20px rgba(0,0,0,0.35);';
    painel.innerHTML = '<div style="flex:1; min-width:0;"><div id="leitor-voz-status" style="font-weight:700; font-size:0.9rem;">🔊 Lendo…</div><div id="leitor-voz-ouvido" style="color:#aaa; font-size:0.78rem; margin-top:3px;"></div></div>'
      + '<button type="button" id="leitor-voz-pausa" style="background:#0f766e; color:#fff; border:none; border-radius:10px; padding:8px 10px; font-weight:700; cursor:pointer;">⏯️</button>'
      + '<button type="button" id="leitor-voz-proximo" style="background:#0f766e; color:#fff; border:none; border-radius:10px; padding:8px 10px; font-weight:700; cursor:pointer;">⏭️</button>'
      + '<button type="button" id="leitor-voz-fechar" style="background:#a4402f; color:#fff; border:none; border-radius:50%; width:36px; height:36px; font-weight:700; cursor:pointer;">✕</button>';
    document.body.appendChild(painel);
    document.getElementById('leitor-voz-pausa').onclick = () => { if(lendo) pausar(); else { lendo = true; lerTrecho(); } };
    document.getElementById('leitor-voz-proximo').onclick = () => { pausar(); parteAtual = Math.min(parteAtual + 1, partes.length); trechoAtual = 0; lendo = true; lerTrecho(); };
    document.getElementById('leitor-voz-fechar').onclick = parar;
  }

  window.addEventListener('pagehide', () => { try{ synth && synth.cancel(); } catch(e){} });

  document.addEventListener('DOMContentLoaded', () => {
    criarInterface();
    const veioPorVoz = localStorage.getItem('retomarModoVozAoCarregar') === '1';
    const permanente = typeof modoVozPermanenteAtivo === 'function' && modoVozPermanenteAtivo();
    if(veioPorVoz || permanente){
      localStorage.removeItem('retomarModoVozAoCarregar');
      if(typeof consumirRetomarModoVozDireto === 'function') consumirRetomarModoVozDireto();
      setTimeout(iniciar, 700);
    }
  });
})();
