// Gráfico de pizza (rosca) dos gastos por categoria — usado no Meu Lar,
// Meu Agro e Empresa. Desenha em SVG puro, sem biblioteca.
// Uso: desenharPizzaGastos('id-do-div', [['Categoria', valor], ...], fmtMoeda)
// A cor de cada fatia é a mesma de corPizza(i), pra legenda/barras baterem.
(function(){
  const CORES = ['#3b6ea5', '#e07b39', '#2f9e5b', '#c0392b', '#8e44ad', '#d4a017', '#16a2b8', '#7f8c8d'];
  const MAX_FATIAS = 7; // da 8ª em diante junta em "Outras"

  window.corPizza = function(i){
    return CORES[Math.min(i, CORES.length - 1)];
  };

  function esc(t){
    return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fmtPadrao(v){
    return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function ponto(cx, cy, r, ang){
    return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
  }

  window.desenharPizzaGastos = function(idContainer, ranking, fmt){
    const el = document.getElementById(idContainer);
    if(!el) return;
    fmt = fmt || fmtPadrao;
    let fatias = (ranking || []).filter(([, v]) => Number(v) > 0).map(([c, v]) => [c, Number(v)]);
    if(!fatias.length){ el.innerHTML = ''; return; }
    if(fatias.length > MAX_FATIAS + 1){
      const resto = fatias.slice(MAX_FATIAS).reduce((s, [, v]) => s + v, 0);
      fatias = fatias.slice(0, MAX_FATIAS).concat([['Outras', resto]]);
    }
    const total = fatias.reduce((s, [, v]) => s + v, 0);
    const cx = 100, cy = 100, rFora = 90, rDentro = 55;
    let ang = -Math.PI / 2;
    let caminhos = '';
    fatias.forEach(([cat, valor], i) => {
      const fr = valor / total;
      const cor = window.corPizza(i);
      const pct = Math.round(fr * 100);
      const dados = `data-i="${i}" data-cat="${esc(cat)}" data-valor="${esc(fmt(valor))}" data-pct="${pct}"`;
      if(fr >= 0.9999){
        // uma categoria só: anel inteiro
        caminhos += `<circle ${dados} cx="${cx}" cy="${cy}" r="${(rFora + rDentro) / 2}" fill="none" stroke="${cor}" stroke-width="${rFora - rDentro}" style="cursor:pointer;"></circle>`;
        return;
      }
      const fim = ang + fr * Math.PI * 2;
      const grande = fr > 0.5 ? 1 : 0;
      const [x1, y1] = ponto(cx, cy, rFora, ang);
      const [x2, y2] = ponto(cx, cy, rFora, fim);
      const [x3, y3] = ponto(cx, cy, rDentro, fim);
      const [x4, y4] = ponto(cx, cy, rDentro, ang);
      caminhos += `<path ${dados} d="M${x1.toFixed(2)},${y1.toFixed(2)} A${rFora},${rFora} 0 ${grande} 1 ${x2.toFixed(2)},${y2.toFixed(2)} L${x3.toFixed(2)},${y3.toFixed(2)} A${rDentro},${rDentro} 0 ${grande} 0 ${x4.toFixed(2)},${y4.toFixed(2)} Z" fill="${cor}" stroke="#fff" stroke-width="2" style="cursor:pointer; transition:opacity .15s;"></path>`;
      ang = fim;
    });

    el.innerHTML = `
      <div style="display:flex; justify-content:center; margin:4px 0 12px;">
        <svg viewBox="0 0 200 200" width="190" height="190" role="img" aria-label="Gráfico de pizza dos gastos por categoria">
          ${caminhos}
          <text class="pz-l1" x="100" y="94" text-anchor="middle" style="font-size:11px; fill:#888;">Total</text>
          <text class="pz-l2" x="100" y="113" text-anchor="middle" style="font-size:14px; font-weight:700; fill:#222;">${esc(fmt(total))}</text>
        </svg>
      </div>`;

    // Toque numa fatia: mostra o nome e o valor no meio; toque de novo volta ao total.
    const l1 = el.querySelector('.pz-l1');
    const l2 = el.querySelector('.pz-l2');
    let escolhida = null;
    const fatiasEl = el.querySelectorAll('[data-i]');
    fatiasEl.forEach(f => {
      f.addEventListener('click', () => {
        const i = f.getAttribute('data-i');
        if(escolhida === i){
          escolhida = null;
          fatiasEl.forEach(o => o.style.opacity = '1');
          l1.textContent = 'Total';
          l2.textContent = fmt(total);
          return;
        }
        escolhida = i;
        fatiasEl.forEach(o => o.style.opacity = o === f ? '1' : '0.35');
        const nome = f.getAttribute('data-cat');
        l1.textContent = (nome.length > 18 ? nome.slice(0, 17) + '…' : nome) + ' · ' + f.getAttribute('data-pct') + '%';
        l2.textContent = f.getAttribute('data-valor');
      });
    });
  };
})();