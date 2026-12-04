// Vídeos curtos (até 5 segundos) nas novidades (stories).
//
// - O vídeo vai junto com as fotos, no mesmo campo "fotos" da novidade
//   (o link termina em .mp4/.webm), então não precisou mudar o banco.
// - Se o vídeo escolhido for maior que 5s, abre uma tela pra pessoa
//   escolher o trecho ANTES de enviar — o corte é feito no próprio
//   celular, e só o trecho de 5s sobe. Assim nunca dá erro na hora de
//   publicar por causa do tamanho.
// - Miniaturas (bolinhas, prévias, feed) que recebem um link de vídeo
//   num <img> são trocadas sozinhas por um <video>, em qualquer página
//   que carregar este arquivo.
(function(){
  const MAX_SEG = 5;

  function ehVideoStory(url){
    return /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(String(url || ''));
  }

  // ---------- Exibir no visualizador ----------
  // Troca a <img> do visualizador por um <video> quando o slide é vídeo.
  // Devolve true se for vídeo (aí quem chama dá mais tempo pro slide).
  function mostrarMidiaStory(img, url){
    if(!img) return false;
    let video = img._videoStory;
    if(ehVideoStory(url)){
      if(!video){
        video = document.createElement('video');
        video.className = img.className;
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
        video.dataset.storyViewer = '1';
        img.parentNode.insertBefore(video, img.nextSibling);
        img._videoStory = video;
      }
      img.style.display = 'none';
      video.style.display = '';
      if(video.getAttribute('src') !== url) video.src = url;
      video.currentTime = 0;
      video.muted = false;
      const p = video.play();
      if(p && p.catch) p.catch(() => { video.muted = true; video.play().catch(() => {}); });
      return true;
    }
    if(video){ video.pause(); video.style.display = 'none'; }
    img.style.display = '';
    img.src = url;
    return false;
  }

  function pararVideosStory(){
    document.querySelectorAll('video[data-story-viewer]').forEach(v => { try{ v.pause(); }catch(_){} });
  }

  // ---------- Miniaturas: <img src="video"> vira <video> ----------
  function trocarImgDeVideo(img){
    if(img.dataset.storyVideoOk || img._videoStory || !ehVideoStory(img.getAttribute('src'))) return;
    if(img.id) return; // imagens com id são do visualizador — cuidadas por mostrarMidiaStory
    img.dataset.storyVideoOk = '1';
    const cs = getComputedStyle(img);
    const v = document.createElement('video');
    v.className = img.className;
    v.src = img.getAttribute('src') + '#t=0.1';
    v.muted = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.preload = 'metadata';
    ['width','height','borderRadius','border','borderImage','objectFit','display','maxWidth','maxHeight','aspectRatio'].forEach(k => { if(cs[k]) v.style[k] = cs[k]; });
    if(!cs.objectFit || cs.objectFit === 'fill') v.style.objectFit = 'cover';
    if(img.getAttribute('style')) v.style.cssText += ';' + img.getAttribute('style');
    if(img.closest('.card-feed')){ v.controls = true; v.preload = 'auto'; v.style.width = '100%'; v.style.height = 'auto'; }
    else { v.loop = true; v.autoplay = true; v.play && v.play().catch(() => {}); }
    img.replaceWith(v);
  }

  function varrer(raiz){
    if(!raiz || !raiz.querySelectorAll) return;
    if(raiz.tagName === 'IMG') trocarImgDeVideo(raiz);
    raiz.querySelectorAll('img').forEach(trocarImgDeVideo);
  }

  function iniciarObservador(){
    varrer(document.body);
    new MutationObserver(lista => {
      lista.forEach(m => m.addedNodes.forEach(n => { if(n.nodeType === 1) varrer(n); }));
    }).observe(document.body, { childList: true, subtree: true });
  }
  if(document.body) iniciarObservador();
  else document.addEventListener('DOMContentLoaded', iniciarObservador);

  // ---------- Duração do arquivo ----------
  function duracaoDoArquivo(file){
    return new Promise(resolve => {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      const url = URL.createObjectURL(file);
      let pronto = false;
      const fim = d => { if(pronto) return; pronto = true; URL.revokeObjectURL(url); resolve(d); };
      v.onloadedmetadata = () => {
        if(isFinite(v.duration) && v.duration > 0) return fim(v.duration);
        // Alguns .webm vêm com duração "infinita": pula pro fim pra descobrir
        v.ontimeupdate = () => { v.ontimeupdate = null; fim(isFinite(v.duration) ? v.duration : 0); };
        v.currentTime = 1e7;
      };
      v.onerror = () => fim(0);
      setTimeout(() => fim(0), 15000);
      v.src = url;
    });
  }

  function _fmt(s){
    s = Math.max(0, s);
    const m = Math.floor(s / 60), r = Math.floor(s % 60), d = Math.floor((s % 1) * 10);
    return m + ':' + String(r).padStart(2, '0') + (d ? ',' + d : '');
  }

  function podeCortar(){
    return !!(window.MediaRecorder && (HTMLMediaElement.prototype.captureStream || HTMLMediaElement.prototype.mozCaptureStream));
  }

  function tipoGravacao(){
    const tipos = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for(const t of tipos){ try{ if(MediaRecorder.isTypeSupported(t)) return t; }catch(_){} }
    return '';
  }

  // Grava, em tempo real, só o trecho [inicio, inicio+MAX_SEG] do vídeo
  function cortarTrecho(file, inicio, aoProgresso){
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      v.src = url;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.style.cssText = 'position:fixed; left:0; top:0; width:2px; height:2px; opacity:0.01; pointer-events:none;';
      document.body.appendChild(v);

      const limpar = () => { try{ v.pause(); }catch(_){} v.remove(); URL.revokeObjectURL(url); };

      v.onloadedmetadata = () => { v.currentTime = inicio; };
      v.onseeked = async () => {
        v.onseeked = null;
        try{
          const cap = (v.captureStream || v.mozCaptureStream).call(v);
          const faixas = [...cap.getVideoTracks()];
          // Som: passa pelo Web Audio, sem sair no alto-falante
          let ctx = null;
          try{
            const AC = window.AudioContext || window.webkitAudioContext;
            if(AC){
              ctx = new AC();
              const fonte = ctx.createMediaElementSource(v);
              const destino = ctx.createMediaStreamDestination();
              fonte.connect(destino);
              faixas.push(...destino.stream.getAudioTracks());
            }
          } catch(_){ faixas.push(...cap.getAudioTracks()); }

          const tipo = tipoGravacao();
          const rec = new MediaRecorder(new MediaStream(faixas), tipo ? { mimeType: tipo, videoBitsPerSecond: 2500000 } : undefined);
          const partes = [];
          rec.ondataavailable = e => { if(e.data && e.data.size) partes.push(e.data); };
          rec.onstop = () => {
            limpar();
            if(ctx) ctx.close().catch(() => {});
            const mime = (rec.mimeType || tipo || 'video/webm').split(';')[0];
            resolve(new Blob(partes, { type: mime }));
          };
          rec.start(250);
          await v.play();
          const t0 = Date.now();
          const tic = setInterval(() => {
            const passou = v.currentTime - inicio;
            if(aoProgresso) aoProgresso(Math.min(1, passou / MAX_SEG));
            if(passou >= MAX_SEG || v.ended || Date.now() - t0 > (MAX_SEG + 4) * 1000){
              clearInterval(tic);
              v.pause();
              if(rec.state !== 'inactive') rec.stop();
            }
          }, 60);
        } catch(e){ limpar(); reject(e); }
      };
      v.onerror = () => { limpar(); reject(new Error('Não consegui abrir esse vídeo.')); };
    });
  }

  // ---------- Tela de recorte ----------
  function abrirTelaRecorte(file, duracao){
    return new Promise(resolve => {
      const url = URL.createObjectURL(file);
      const maxInicio = Math.max(0, duracao - MAX_SEG);
      const tela = document.createElement('div');
      tela.id = 'tela-recorte-video-story';
      tela.style.cssText = 'position:fixed; inset:0; z-index:2147483600; background:#0b0b0b; color:#fff; display:flex; flex-direction:column; padding:14px; gap:12px; font-family:inherit;';
      tela.innerHTML = `
        <div style="font-weight:800; font-size:1.1rem;">✂️ Escolha o trecho de ${MAX_SEG} segundos</div>
        <div style="font-size:0.88rem; opacity:.8;">Seu vídeo tem ${_fmt(duracao)}. Na novidade cabem só ${MAX_SEG} segundos — arraste a barra até onde o trecho começa.</div>
        <div style="flex:1; min-height:0; display:flex; align-items:center; justify-content:center; background:#000; border-radius:12px; overflow:hidden;">
          <video playsinline webkit-playsinline style="max-width:100%; max-height:100%;"></video>
        </div>
        <div>
          <input type="range" min="0" max="${maxInicio.toFixed(1)}" step="0.1" value="0" style="width:100%; accent-color:#25d366; height:34px;">
          <div class="rv-faixa" style="font-weight:700; text-align:center; font-size:1rem;"></div>
        </div>
        <div class="rv-msg" style="text-align:center; font-size:0.9rem; min-height:1.2em; color:#ffd36b;"></div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="rv-ver" style="flex:1; padding:14px; border-radius:12px; border:2px solid #25d366; background:transparent; color:#25d366; font-weight:800; font-size:1rem;">▶ Ver o trecho</button>
          <button type="button" class="rv-usar" style="flex:1; padding:14px; border-radius:12px; border:none; background:#25d366; color:#fff; font-weight:800; font-size:1rem;">✂️ Usar esse trecho</button>
        </div>
        <button type="button" class="rv-cancelar" style="padding:12px; border-radius:12px; border:1px solid #555; background:transparent; color:#ccc; font-weight:700;">Cancelar</button>
      `;
      document.body.appendChild(tela);
      const video = tela.querySelector('video');
      const barra = tela.querySelector('input[type=range]');
      const faixa = tela.querySelector('.rv-faixa');
      const msg = tela.querySelector('.rv-msg');
      const bVer = tela.querySelector('.rv-ver');
      const bUsar = tela.querySelector('.rv-usar');
      const bCancelar = tela.querySelector('.rv-cancelar');
      video.src = url;
      video.muted = false;

      const inicio = () => parseFloat(barra.value) || 0;
      const atualizarFaixa = () => { faixa.textContent = 'de ' + _fmt(inicio()) + ' até ' + _fmt(Math.min(duracao, inicio() + MAX_SEG)); };
      atualizarFaixa();
      video.addEventListener('loadedmetadata', () => { video.currentTime = 0.05; });
      barra.addEventListener('input', () => { video.pause(); atualizarFaixa(); video.currentTime = inicio(); });
      video.addEventListener('timeupdate', () => { if(!video.paused && video.currentTime >= inicio() + MAX_SEG) video.pause(); });
      bVer.onclick = () => { video.currentTime = inicio(); video.play().catch(() => { video.muted = true; video.play().catch(() => {}); }); };

      const fechar = resultado => { try{ video.pause(); }catch(_){} tela.remove(); URL.revokeObjectURL(url); resolve(resultado); };
      bCancelar.onclick = () => fechar(null);
      bUsar.onclick = async () => {
        video.pause();
        bUsar.disabled = bVer.disabled = barra.disabled = true;
        bUsar.style.opacity = bVer.style.opacity = '0.5';
        msg.textContent = '✂️ Cortando... (leva uns ' + MAX_SEG + ' segundos)';
        try{
          const blob = await cortarTrecho(file, inicio(), p => { msg.textContent = '✂️ Cortando... ' + Math.round(p * 100) + '%'; });
          if(!blob || blob.size < 1000) throw new Error('o trecho saiu vazio');
          fechar(blob);
        } catch(e){
          console.error(e);
          msg.textContent = '⚠️ Não consegui cortar aqui (' + (e.message || 'erro') + '). Corte o vídeo na galeria do celular e escolha de novo.';
          bCancelar.textContent = 'Voltar';
          bUsar.disabled = bVer.disabled = barra.disabled = false;
          bUsar.style.opacity = bVer.style.opacity = '1';
        }
      };
    });
  }

  // ---------- Fluxo completo: escolher → (cortar) → enviar ----------
  // opcoes: { supabase, userId, msgEl, pasta }  → devolve a URL pública, ou null
  async function prepararVideoStory(file, opcoes){
    const msg = opcoes.msgEl;
    const avisar = t => { if(msg) msg.textContent = t; };
    if(!file) return null;
    if(!/^video\//.test(file.type || '') && !/\.(mp4|webm|mov|m4v|3gp)$/i.test(file.name || '')){ avisar('Esse arquivo não é vídeo.'); return null; }

    avisar('abrindo o vídeo...');
    const dur = await duracaoDoArquivo(file);
    let enviar = file;
    if(!dur){
      avisar('Não consegui ler esse vídeo. Tenta outro.');
      return null;
    }
    if(dur > MAX_SEG + 0.3){
      if(!podeCortar()){
        avisar('Esse vídeo tem ' + Math.round(dur) + ' segundos e este navegador não consegue cortar. Corte pra até ' + MAX_SEG + ' segundos na galeria do celular e escolha de novo.');
        return null;
      }
      avisar('');
      const blob = await abrirTelaRecorte(file, dur);
      if(!blob){ avisar('Vídeo cancelado.'); return null; }
      enviar = blob;
    }
    if(enviar.size > 25 * 1024 * 1024){ avisar('O vídeo ficou grande demais (mais de 25MB). Tenta gravar com qualidade menor.'); return null; }

    avisar('enviando vídeo...');
    const tipo = (enviar.type || 'video/mp4').split(';')[0];
    const ext = /webm/.test(tipo) ? 'webm' : (/quicktime/.test(tipo) ? 'mov' : 'mp4');
    const nome = `${opcoes.pasta || 'stories'}/${opcoes.userId}/${Date.now()}.${ext}`;
    const { error } = await opcoes.supabase.storage.from('fotos').upload(nome, enviar, { contentType: tipo });
    if(error){ console.error(error); avisar('erro ao enviar vídeo: ' + error.message); return null; }
    const { data } = opcoes.supabase.storage.from('fotos').getPublicUrl(nome);
    avisar('');
    return data.publicUrl;
  }

  window.ehVideoStory = ehVideoStory;
  window.mostrarMidiaStory = mostrarMidiaStory;
  window.pararVideosStory = pararVideosStory;
  window.prepararVideoStory = prepararVideoStory;
  window.STORY_VIDEO_MAX_SEG = MAX_SEG;
})();
