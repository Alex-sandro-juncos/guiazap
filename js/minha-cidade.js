// Cidade de quem está usando — pra busca mostrar o pastel DA CIDADE da
// pessoa, e não do Brasil inteiro. Funciona até sem login:
// - a pessoa diz/escreve a cidade, ou deixa pegar pelo GPS;
// - fica guardada no aparelho;
// - se ela viajar (GPS já liberado), o sistema percebe que mudou de cidade
//   e pergunta se quer ver o que tem na cidade nova.
(function(){
  const CHAVE = 'gz_minha_cidade';
  const CHAVE_CHECAGEM = 'gz_cidade_ultima_checagem';
  const UF = {
    'acre': 'AC', 'alagoas': 'AL', 'amapa': 'AP', 'amazonas': 'AM', 'bahia': 'BA', 'ceara': 'CE', 'distrito federal': 'DF',
    'espirito santo': 'ES', 'goias': 'GO', 'maranhao': 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG',
    'para': 'PA', 'paraiba': 'PB', 'parana': 'PR', 'pernambuco': 'PE', 'piaui': 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN',
    'rio grande do sul': 'RS', 'rondonia': 'RO', 'roraima': 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', 'sergipe': 'SE', 'tocantins': 'TO'
  };
  function norm(t){
    return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function siglaUF(estado){
    const e = norm(estado);
    if(/^[a-z]{2}$/.test(e)) return e.toUpperCase();
    return UF[e] || (estado || '');
  }
  function get(){
    try{ const v = JSON.parse(localStorage.getItem(CHAVE) || 'null'); return v && v.cidade ? v : null; } catch(e){ return null; }
  }
  function set(cidade, estado, origem){
    const v = { cidade: String(cidade).trim(), estado: siglaUF(estado), origem: origem || 'manual', em: Date.now() };
    try{ localStorage.setItem(CHAVE, JSON.stringify(v)); } catch(e){}
    return v;
  }
  function limpar(){ try{ localStorage.removeItem(CHAVE); } catch(e){} }
  function mesma(a, b){ return !!(a && b) && norm(a) === norm(b); }
  function rotulo(v){ v = v || get(); return v ? v.cidade + (v.estado ? ' – ' + v.estado : '') : ''; }

  // Coordenadas → cidade (OpenStreetMap)
  async function cidadeDasCoordenadas(lat, lng){
    const url = 'https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&accept-language=pt-BR&lat=' + lat + '&lon=' + lng;
    const r = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if(!r.ok) throw new Error('sem resposta do mapa');
    const d = await r.json();
    const a = d.address || {};
    const cidade = a.city || a.town || a.village || a.municipality || a.county;
    if(!cidade) throw new Error('cidade não encontrada');
    return { cidade, estado: siglaUF(a.state || '') };
  }
  function posicao(opts){
    return new Promise((ok, erro) => {
      if(!navigator.geolocation) return erro(new Error('sem GPS'));
      navigator.geolocation.getCurrentPosition(ok, erro, Object.assign({ enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60 * 1000 }, opts || {}));
    });
  }
  // Pede o GPS (mostra a permissão do navegador se ainda não deu) e salva
  async function peloGps(){
    const pos = await posicao();
    const c = await cidadeDasCoordenadas(pos.coords.latitude, pos.coords.longitude);
    return set(c.cidade, c.estado, 'gps');
  }
  // Viajou? Só olha o GPS se a pessoa JÁ liberou antes (não fica pedindo
  // permissão), e no máximo a cada 20 minutos. Devolve a cidade nova, ou null.
  async function verificarViagem(){
    try{
      const atual = get();
      if(!atual || !navigator.permissions || !navigator.geolocation) return null;
      const ultima = Number(localStorage.getItem(CHAVE_CHECAGEM) || 0);
      if(Date.now() - ultima < 20 * 60 * 1000) return null;
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      if(perm.state !== 'granted') return null;
      localStorage.setItem(CHAVE_CHECAGEM, String(Date.now()));
      const pos = await posicao();
      const c = await cidadeDasCoordenadas(pos.coords.latitude, pos.coords.longitude);
      if(mesma(c.cidade, atual.cidade)) return null;
      return c;
    } catch(e){ return null; }
  }
  // Acha, entre as cidades conhecidas, a que a pessoa falou/escreveu
  function acharCidade(texto, cidadesConhecidas){
    const t = norm(texto).replace(/^(eu )?(estou|to|moro|sou) (em|no|na|de|do|da) /, '').replace(/^(em|no|na|de) /, '').trim();
    if(!t) return null;
    const lista = (cidadesConhecidas || []).filter(c => c && c.cidade);
    let achada = lista.find(c => norm(c.cidade) === t) || lista.find(c => t.includes(norm(c.cidade)) || norm(c.cidade).includes(t));
    if(achada) return { cidade: achada.cidade, estado: achada.estado || '' };
    // Cidade que ainda não tem empresa no GuiaZap: aceita o que foi dito
    const partes = t.split(/ (?:no|na|em|-) /);
    const nome = partes[0].replace(/\b\w/g, l => l.toUpperCase());
    return nome.length >= 3 ? { cidade: nome, estado: partes[1] ? siglaUF(partes[1]) : '' } : null;
  }
  window.GZCidade = { get, set, limpar, mesma, rotulo, norm, peloGps, verificarViagem, acharCidade, siglaUF };
})();
