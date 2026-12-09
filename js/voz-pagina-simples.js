// Motor de modo voz pra páginas simples (Fale conosco e outras que não têm
// modo voz próprio). A página só diz o que falar ao abrir e o que fazer com
// cada fala; o resto (microfone, falar em voz alta, pedir toque quando o
// celular trava o microfone, voltar, ir pra outra página, parar) fica aqui.
//
// Uso:
//   criarVozPaginaSimples({
//     pagina: 'contato.html',
//     abertura: 'Fale conosco. ...',
//     processar(t, original, api){ ...; return true se tratou }
//   });
// api: falar(texto, depois), irPara(url, fala), estado (objeto livre), repetirAbertura()
(function(){
  window.criarVozPaginaSimples = function(cfg){
    const Api = window.SpeechRecognition || window.webkitSpeechRecognition;
    const synth = window.speechSynthesis;
    let rec = null, ativo = false, falando = false, vigia = null, ultimoSinal = 0;
    let ultimaFrase = '', ultimaFraseEm = 0;
    const estado = {};

    const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9@. ]/g, ' ').replace(/\s+/g, ' ').trim();

    function painel(txt, ouvido){
      let p = document.getElementById('voz-simples-painel');
      if(!p){
        p = document.createElement('div');
        p.id = 'voz-simples-painel';
        p.setAttribute('role', 'status');
        p.setAttribute('aria-live', 'polite');
        p.style.cssText = 'position:fixed; left:12px; right:12px; bottom:12px; z-index:99999; background:#1e1b2e; color:#fff; border-radius:16px; padding:12px 14px; font-size:0.95rem; box-shadow:0 6px 24px rgba(0,0,0,.35); display:flex; gap:10px; align-items:center;';
        p.innerHTML = '<div style="flex:1;"><div class="vs-status" style="font-weight:700;"></div><div class="vs-ouvido" style="opacity:.75; font-size:0.85rem; margin-top:2px;"></div></div><button type="button" class="vs-fechar" aria-label="Desligar modo voz" style="background:#a4402f; color:#fff; border:none; width:38px; height:38px; border-radius:50%; font-size:1.1rem;">✕</button>';
        document.body.appendChild(p);
        p.querySelector('.vs-fechar').onclick = parar;
      }
      if(txt !== undefined) p.querySelector('.vs-status').textContent = txt;
      if(ouvido !== undefined) p.querySelector('.vs-ouvido').textContent = ouvido;
    }

    function falar(texto, depois){
      painel('🔊 ' + texto);
      if(!synth){ if(depois) depois(); return; }
      falando = true;
      try{ rec && rec.stop(); } catch(_){}
      synth.cancel();
      const u = new SpeechSynthesisUtterance(texto);
      u.lang = 'pt-BR';
      let feito = false;
      const fim = () => {
        if(feito) return; feito = true;
        falando = false;
        if(ativo){ try{ rec && rec.start(); } catch(_){} }
        if(depois) depois();
      };
      u.onend = fim; u.onerror = fim;
      synth.speak(u);
      setTimeout(fim, Math.max(5000, texto.length * 80)); // garante que volta a ouvir
    }

    function irPara(url, fala){
      localStorage.setItem('retomarModoVozAoCarregar', '1');
      if(typeof marcarRetomarModoVozDireto === 'function') marcarRetomarModoVozDireto();
      falar(fala || 'Indo...', () => { location.href = url; });
    }

    const api = { falar, irPara, estado, repetirAbertura: () => falar(cfg.abertura), norm };

    async function processar(txt){
      const t = norm(txt);
      if(!t) return;
      painel(undefined, '🗣️ "' + txt + '"');
      if(/^(parar|desligar|desativar modo voz|cala boca|fica quieto|desliga)$/.test(t)){ falar('Modo voz desligado.', parar); return; }
      if(/^(repete|repetir|o que posso fazer|o que da pra fazer|opcoes|ajuda|menu|ler a pagina|ler tudo)$/.test(t) && !estado.ocupado){ falar(cfg.abertura); return; }

      // A página trata primeiro (ex: ditando uma mensagem, "voltar" pode
      // ser texto). Se não tratou, tenta voltar / ir pra outra página.
      try{ if(await cfg.processar(t, txt, api)) return; } catch(e){ console.error(e); }

      if(typeof pedeVoltarPaginaVoz === 'function' && pedeVoltarPaginaVoz(t)){
        const d = destinoVoltarPaginaVoz();
        irPara(d.url, 'Voltando...');
        return;
      }
      if(typeof verificarNavegacaoUniversalPorVozComIA === 'function'){
        const d = await verificarNavegacaoUniversalPorVozComIA(t, txt, cfg.pagina);
        if(d && d.url){ irPara(d.url, d.fala); return; }
      } else if(typeof verificarNavegacaoUniversalPorVoz === 'function'){
        const d = verificarNavegacaoUniversalPorVoz(t, cfg.pagina);
        if(d && d.url){ irPara(d.url, d.fala); return; }
      }
      falar('Não entendi. ' + (cfg.ajudaCurta || 'Fala "opções" pra ouvir o que dá pra fazer aqui, ou "voltar".'));
    }

    function ouvir(){
      if(!Api){ painel('Este navegador não tem reconhecimento de voz. Usa o Chrome.'); return; }
      rec = new Api();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = ev => {
        ultimoSinal = Date.now();
        const r = ev.results[ev.results.length - 1];
        if(!r || !r.isFinal || falando) return;
        const txt = ((r[0] && r[0].transcript) || '').trim();
        // O Chrome do Android às vezes entrega a MESMA frase duas vezes
        // seguidas (ao religar o microfone) — a segunda virava resposta da
        // próxima pergunta. Ignora repetição igual em menos de 4 segundos.
        const agora = Date.now();
        if(txt && norm(txt) === ultimaFrase && agora - ultimaFraseEm < 4000) return;
        ultimaFrase = norm(txt); ultimaFraseEm = agora;
        processar(txt);
      };
      rec.onend = () => { ultimoSinal = Date.now(); if(ativo && !falando){ try{ rec.start(); } catch(_){} } };
      rec.onerror = ev => {
        if(ev.error === 'not-allowed' || ev.error === 'service-not-allowed'){
          if(document.getElementById('voz-simples-liberar')) return;
          const cobre = document.createElement('div');
          cobre.id = 'voz-simples-liberar';
          cobre.setAttribute('role', 'button');
          cobre.setAttribute('aria-label', 'Toque pra ligar o microfone');
          cobre.style.cssText = 'position:fixed; inset:0; z-index:2147483000; background:rgba(0,0,0,0.01);';
          cobre.addEventListener('click', () => { cobre.remove(); try{ rec.start(); } catch(_){} painel('Pode falar.'); }, { once: true });
          document.body.appendChild(cobre);
          falar('Pra eu ouvir, toca uma vez em qualquer lugar da tela.');
        }
      };
      try{ rec.start(); } catch(_){}
      clearInterval(vigia);
      vigia = setInterval(() => {
        if(!ativo){ clearInterval(vigia); return; }
        if(!falando && Date.now() - ultimoSinal > 9000){ ultimoSinal = Date.now(); try{ rec.abort(); } catch(_){} setTimeout(() => { try{ rec.start(); } catch(_){} }, 300); }
      }, 3000);
    }

    function iniciar(){
      if(ativo) return;
      ativo = true;
      if(typeof ativarModoVozPermanente === 'function') ativarModoVozPermanente();
      painel('🎙️ Modo voz');
      ouvir();
      falar(cfg.abertura);
    }

    function parar(){
      ativo = false;
      clearInterval(vigia);
      try{ synth && synth.cancel(); } catch(_){}
      if(rec){ rec.onend = null; try{ rec.abort(); } catch(_){} rec = null; }
      const p = document.getElementById('voz-simples-painel'); if(p) p.remove();
      if(typeof desativarModoVozPermanente === 'function') desativarModoVozPermanente();
    }

    // Botão pra ligar na mão
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.textContent = '🎙️ Usar por voz';
    botao.setAttribute('aria-label', 'Usar esta página por voz');
    botao.style.cssText = 'display:block; margin:12px auto; padding:12px 18px; border-radius:12px; border:none; background:#6b46c1; color:#fff; font-weight:800; font-size:1rem; cursor:pointer;';
    botao.onclick = iniciar;
    const alvo = cfg.botaoAntesDe ? document.querySelector(cfg.botaoAntesDe) : null;
    if(alvo && alvo.parentNode) alvo.parentNode.insertBefore(botao, alvo);
    else document.body.insertBefore(botao, document.body.firstChild);

    // Liga sozinho quando veio de outra página por voz, ou com o modo voz sempre ligado
    const veioPorVoz = localStorage.getItem('retomarModoVozAoCarregar') === '1';
    const permanente = typeof modoVozPermanenteAtivo === 'function' && modoVozPermanenteAtivo();
    if(veioPorVoz || permanente){
      localStorage.removeItem('retomarModoVozAoCarregar');
      if(typeof consumirRetomarModoVozDireto === 'function') consumirRetomarModoVozDireto();
      setTimeout(iniciar, 700);
    }

    return { iniciar, parar, falar };
  };
})();