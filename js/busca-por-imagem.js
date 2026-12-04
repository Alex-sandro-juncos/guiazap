// ---------- BUSCA POR IMAGEM ----------
// Botão 📷 dentro do campo de busca: a pessoa tira uma foto (ou escolhe da
// galeria/arquivos) de algo que não sabe o nome, a IA diz o que é e o site
// já busca sozinho. Serve na página inicial (empresas/profissionais) e na
// Vitrine (produtos). A foto é reduzida no próprio celular antes de ir pra
// IA (fica leve e rápido) e não é guardada em lugar nenhum.

(function(){
  function _el(tag, attrs, html){
    const e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(k => {
      if(k === 'style') e.style.cssText = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    if(html) e.innerHTML = html;
    return e;
  }

  function _escapar(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Aviso no rodapé (não usa alert, que trava o modo voz)
  let _avisoTimer = null;
  function mostrarAvisoBuscaImagem(html, segundos){
    let box = document.getElementById('aviso-busca-imagem');
    if(!box){
      box = _el('div', { id: 'aviso-busca-imagem', role: 'status', 'aria-live': 'polite',
        style: 'position:fixed; left:12px; right:12px; bottom:90px; max-width:440px; margin:0 auto; background:#1c1c2e; color:white; padding:12px 14px; border-radius:14px; font-size:0.9rem; z-index:2500; box-shadow:0 4px 20px rgba(0,0,0,0.35); line-height:1.35;' });
      document.body.appendChild(box);
    }
    box.innerHTML = html;
    box.style.display = 'block';
    clearTimeout(_avisoTimer);
    if(segundos) _avisoTimer = setTimeout(() => { box.style.display = 'none'; }, segundos * 1000);
  }
  function esconderAvisoBuscaImagem(){
    const box = document.getElementById('aviso-busca-imagem');
    if(box) box.style.display = 'none';
  }

  // Reduz a foto pra no máximo 1024px e manda como JPEG (uma foto de
  // celular de 4MB vira ~150KB — a IA enxerga igual e responde mais rápido)
  function reduzirImagem(arquivo){
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(arquivo);
      const img = new Image();
      img.onload = () => {
        const max = 1024;
        let w = img.naturalWidth, h = img.naturalHeight;
        if(w > max || h > max){
          const esc = Math.min(max / w, max / h);
          w = Math.round(w * esc); h = Math.round(h * esc);
        }
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.82).split(',')[1]);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagem inválida')); };
      img.src = url;
    });
  }

  function instalarBuscaPorImagem(cfg){
    const campo = document.getElementById(cfg.inputId);
    if(!campo || document.getElementById('btn-busca-imagem-' + cfg.inputId)) return;

    const inputCamera = _el('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none;', 'aria-hidden': 'true', tabindex: '-1' });
    const inputArquivo = _el('input', { type: 'file', accept: 'image/*', style: 'display:none;', 'aria-hidden': 'true', tabindex: '-1' });
    document.body.appendChild(inputCamera);
    document.body.appendChild(inputArquivo);

    const botao = _el('button', {
      type: 'button',
      id: 'btn-busca-imagem-' + cfg.inputId,
      title: 'Buscar por foto',
      'aria-label': 'Buscar por foto: tirar uma foto ou escolher uma imagem',
      style: 'position:absolute; right:6px; top:50%; transform:translateY(-50%); background:transparent; border:none; font-size:1.3rem; cursor:pointer; padding:4px 6px; line-height:1; z-index:2;'
    }, '📷');
    campo.insertAdjacentElement('afterend', botao);
    // Abre espaço no campo pro 📷 e empurra o "×" de limpar pra esquerda dele
    campo.style.setProperty('padding-right', '78px', 'important');
    const pai = campo.parentNode;
    if(pai && getComputedStyle(pai).position === 'static') pai.style.position = 'relative';
    const limpar = pai ? pai.querySelector('.btn-limpar-campo, .btn-limpar-busca') : null;
    if(limpar) limpar.style.right = '44px';

    // Menu pequeno: câmera ou galeria/arquivos
    const menu = _el('div', {
      id: 'menu-busca-imagem-' + cfg.inputId,
      role: 'dialog', 'aria-label': 'Buscar por foto',
      style: 'display:none; position:fixed; inset:0; background:rgba(0,0,0,0.45); z-index:2400; align-items:flex-end; justify-content:center;'
    }, `
      <div style="background:var(--cinza-card, #fff); color:inherit; width:100%; max-width:460px; border-radius:18px 18px 0 0; padding:16px 16px 22px;">
        <div style="font-weight:800; font-size:1.05rem; margin-bottom:4px;">📷 Buscar por foto</div>
        <div style="font-size:0.85rem; opacity:0.75; margin-bottom:14px;">Não sabe o nome? Mostra a foto que eu descubro o que é e procuro ${cfg.contexto === 'produtos' ? 'na Vitrine' : 'quem vende, faz ou conserta'}.</div>
        <button type="button" data-acao="camera" style="width:100%; padding:13px; border-radius:12px; border:none; background:#0f766e; color:white; font-weight:700; font-size:0.95rem; margin-bottom:8px; cursor:pointer;">📸 Tirar foto agora</button>
        <button type="button" data-acao="arquivo" style="width:100%; padding:13px; border-radius:12px; border:2px solid #0f766e; background:transparent; color:#0f766e; font-weight:700; font-size:0.95rem; margin-bottom:8px; cursor:pointer;">🖼️ Escolher da galeria ou arquivos</button>
        <button type="button" data-acao="fechar" style="width:100%; padding:10px; border:none; background:transparent; color:inherit; opacity:0.7; cursor:pointer;">Cancelar</button>
      </div>`);
    document.body.appendChild(menu);

    const abrirMenu = () => { menu.style.display = 'flex'; };
    const fecharMenu = () => { menu.style.display = 'none'; };
    botao.addEventListener('click', abrirMenu);
    menu.addEventListener('click', ev => {
      const acao = ev.target.closest('[data-acao]');
      if(ev.target === menu || (acao && acao.dataset.acao === 'fechar')){ fecharMenu(); return; }
      if(!acao) return;
      fecharMenu();
      if(acao.dataset.acao === 'camera') inputCamera.click();
      if(acao.dataset.acao === 'arquivo') inputArquivo.click();
    });

    const aoEscolher = ev => {
      const arquivo = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if(arquivo) analisarEBuscar(arquivo);
    };
    inputCamera.addEventListener('change', aoEscolher);
    inputArquivo.addEventListener('change', aoEscolher);

    function aplicarEContar(termo){
      campo.value = termo;
      cfg.aplicarBusca(termo);
      return cfg.contarResultados();
    }

    async function analisarEBuscar(arquivo){
      if(!/^image\//.test(arquivo.type || 'image/')){
        mostrarAvisoBuscaImagem('Esse arquivo não é uma imagem. Escolhe uma foto.', 5);
        return;
      }
      mostrarAvisoBuscaImagem('🔎 Olhando a foto... um instantinho.');
      if(cfg.falar) cfg.falar('Olhando a foto, um instantinho.');

      let r;
      try{
        const base64 = await reduzirImagem(arquivo);
        const resp = await fetch('/.netlify/functions/buscar-por-imagem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imagemBase64: base64,
            mediaType: 'image/jpeg',
            contexto: cfg.contexto,
            categorias: (cfg.obterCategorias ? cfg.obterCategorias() : []).slice(0, 120)
          })
        });
        r = await resp.json();
        if(!resp.ok) throw new Error(r && r.error ? r.error : 'falhou');
      } catch(e){
        const msg = (e && e.message && e.message !== 'falhou') ? e.message : 'Não consegui analisar a foto agora. Tenta de novo.';
        mostrarAvisoBuscaImagem('😕 ' + _escapar(msg), 6);
        if(cfg.falar) cfg.falar(msg);
        return;
      }

      if(!r.termo && !r.codigoBarras){
        mostrarAvisoBuscaImagem('😕 Não consegui reconhecer o que tem na foto. Tenta outra, mais de perto e com boa luz.', 7);
        if(cfg.falar) cfg.falar('Não consegui reconhecer o que tem na foto. Tenta outra, mais de perto.');
        return;
      }

      // Tenta na ordem: código de barras (só na Vitrine), palavra principal,
      // alternativas e o nome do produto — fica com a primeira que achar algo
      const tentativas = [];
      if(cfg.contexto === 'produtos' && r.codigoBarras) tentativas.push(r.codigoBarras);
      [r.termo].concat(r.alternativas || [], r.produto ? [r.produto] : []).forEach(t => {
        if(t && !tentativas.some(x => x.toLowerCase() === t.toLowerCase())) tentativas.push(t);
      });

      let achou = null, qtd = 0;
      for(const t of tentativas){
        qtd = aplicarEContar(t);
        if(qtd > 0){ achou = t; break; }
      }

      const oQueE = r.oQueE ? _escapar(r.oQueE) : 'isso';
      if(achou){
        aplicarEContar(achou);
        mostrarAvisoBuscaImagem(`📷 Parece <b>${oQueE}</b>. Achei <b>${qtd}</b> resultado${qtd !== 1 ? 's' : ''} pra "<b>${_escapar(achou)}</b>".`, 7);
        if(cfg.falar) cfg.falar('Parece ' + (r.oQueE || 'isso') + '. Achei ' + qtd + (qtd === 1 ? ' resultado' : ' resultados') + ' pra ' + achou + '.');
        if(cfg.aoAchar) cfg.aoAchar(achou, qtd);
        return;
      }

      // Não achou nada: deixa a palavra principal no campo e oferece a outra busca
      aplicarEContar(r.termo || tentativas[0]);
      const termoProduto = r.produto || r.termo;
      const linkOutro = cfg.contexto === 'produtos'
        ? `<a href="index.html?busca=${encodeURIComponent(r.termo || termoProduto)}" style="color:#7ee0c8; font-weight:700;">Procurar quem vende ou conserta →</a>`
        : (termoProduto ? `<a href="vitrine.html?busca=${encodeURIComponent(termoProduto)}" style="color:#7ee0c8; font-weight:700;">Procurar "${_escapar(termoProduto)}" na Vitrine →</a>` : '');
      mostrarAvisoBuscaImagem(`📷 Parece <b>${oQueE}</b>, mas ainda não tem nada cadastrado pra "<b>${_escapar(r.termo || tentativas[0])}</b>". ${linkOutro} <button type="button" onclick="this.parentNode.style.display='none'" style="background:none;border:none;color:#aaa;float:right;cursor:pointer;">✕</button>`, 15);
      if(cfg.falar) cfg.falar('Parece ' + (r.oQueE || 'isso') + ', mas ainda não tem nada cadastrado pra ' + (r.termo || tentativas[0]) + '.');
    }

    // Deixa o modo voz pedir "buscar por foto": o navegador só abre a câmera
    // com um toque, então a voz destaca o botão e pede pra tocar
    window.destacarBotaoBuscaPorImagem = function(){
      botao.scrollIntoView({ behavior: 'smooth', block: 'center' });
      botao.style.transition = 'transform 0.2s';
      let n = 0;
      const pisca = setInterval(() => {
        botao.style.transform = 'translateY(-50%) ' + ((n % 2) ? 'scale(1)' : 'scale(1.5)');
        if(++n > 7){ clearInterval(pisca); botao.style.transform = 'translateY(-50%)'; }
      }, 350);
      abrirMenu();
    };
  }

  window.instalarBuscaPorImagem = instalarBuscaPorImagem;
  window.mostrarAvisoBuscaImagem = mostrarAvisoBuscaImagem;
  window.esconderAvisoBuscaImagem = esconderAvisoBuscaImagem;
})();
