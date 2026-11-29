// Arquivo auxiliar (não é uma function pública própria, é usado por dentro
// das outras) — calcula o frete de uma empresa até um ponto, do MESMO jeito
// em todo lugar: no carrinho da Vitrine (calcular-frete-carrinho), na hora
// de gerar o link de pagamento (gerar-link-pagamento) e no pagamento por
// voz com cartão salvo (cobrar-cartao-salvo).
//
// Tem um LIMITE de distância: um endereço vago (ex: "Área Rural, 00") às
// vezes é localizado em outra cidade/estado e gerava frete absurdo (já
// aconteceu um pedido de R$ 20 virar R$ 2.647,95). Passou do limite, não
// calcula — pede pra pessoa marcar o local certo no mapa.

// Distância máxima de entrega, em km de rota. Se um dia a empresa puder
// configurar o próprio raio (coluna raio_entrega_km em atendimento_config),
// ele é usado no lugar desse padrão.
const { localizacaoDaEmpresa } = require('./geocodificar-helper');

const LIMITE_KM_PADRAO = 60;

function distanciaLinhaRetaKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function limiteKmDaConfig(config) {
  const raio = config && config.raio_entrega_km != null ? parseFloat(config.raio_entrega_km) : NaN;
  return raio > 0 ? raio : LIMITE_KM_PADRAO;
}

function mensagemLongeDemais(distanciaKm, limiteKm) {
  return `endereço a ${Math.round(distanciaKm)} km da empresa — passa do limite de entrega (${limiteKm} km). Confira se o local marcado no mapa está certo`;
}

async function calcularFrete({ SUPABASE_URL, headers, profissionalId, endereco, latitude, longitude }) {
  async function buscar(tabela, query) {
    const resp = await fetch(`${SUPABASE_URL}/rest/v1/${tabela}?${query}`, { headers });
    return resp.ok ? resp.json() : [];
  }

  // Empresa sem localização: estima pelo endereço do cadastro e já salva
  // (antes o frete simplesmente não calculava — "empresa sem localização")
  const empresa = await localizacaoDaEmpresa({ SUPABASE_URL, headers, profissionalId });
  const configs = await buscar('atendimento_config', `profissional_id=eq.${profissionalId}&select=*`);
  const config = configs[0];

  if (!empresa || empresa.latitude == null || empresa.longitude == null) {
    return { encontrado: false, motivo: 'empresa sem localização cadastrada' };
  }

  let latCliente;
  let lngCliente;
  const latNum = latitude != null ? parseFloat(latitude) : NaN;
  const lngNum = longitude != null ? parseFloat(longitude) : NaN;

  if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
    // Cliente marcou a localização exata no mapa — usa direto
    latCliente = latNum;
    lngCliente = lngNum;
  } else {
    if (!endereco) return { encontrado: false, motivo: 'endereço não informado' };
    const urlGeo = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(endereco + ', Brasil')}`;
    const respGeo = await fetch(urlGeo, { headers: { 'User-Agent': 'GuiaZap/1.0 (contato@guiazap.shop)' } });
    const dadosGeo = respGeo.ok ? await respGeo.json() : [];
    if (!dadosGeo || dadosGeo.length === 0) {
      return { encontrado: false, motivo: 'endereço não localizado' };
    }
    latCliente = parseFloat(dadosGeo[0].lat);
    lngCliente = parseFloat(dadosGeo[0].lon);
  }

  const limiteKm = limiteKmDaConfig(config);

  // Confere a linha reta ANTES de consultar a rota: se já está longe
  // demais em linha reta, nem precisa calcular rota
  const retaKm = distanciaLinhaRetaKm(empresa.latitude, empresa.longitude, latCliente, lngCliente);
  if (retaKm > limiteKm) {
    return { encontrado: false, longeDemais: true, distanciaKm: Math.round(retaKm), motivo: mensagemLongeDemais(retaKm, limiteKm) };
  }

  let distanciaKm;
  try {
    const urlRota = `https://router.project-osrm.org/route/v1/driving/${empresa.longitude},${empresa.latitude};${lngCliente},${latCliente}?overview=false`;
    const respRota = await fetch(urlRota);
    const dadosRota = respRota.ok ? await respRota.json() : null;
    if (dadosRota && dadosRota.routes && dadosRota.routes[0]) {
      distanciaKm = dadosRota.routes[0].distance / 1000;
    }
  } catch (e) {
    console.warn('falha ao consultar rota, usando linha reta', e);
  }
  if (distanciaKm == null) distanciaKm = retaKm * 1.3; // +30% de margem por não ser rota real

  if (distanciaKm > limiteKm) {
    return { encontrado: false, longeDemais: true, distanciaKm: Math.round(distanciaKm), motivo: mensagemLongeDemais(distanciaKm, limiteKm) };
  }

  const taxaBase = config ? parseFloat(config.taxa_base_entrega || 0) : 0;
  const valorPorKm = config ? parseFloat(config.valor_por_km || 0) : 0;
  const valorFrete = Math.round((taxaBase + distanciaKm * valorPorKm) * 100) / 100;

  return {
    encontrado: true,
    distanciaKm: Math.round(distanciaKm * 10) / 10,
    valorFrete,
    latitudeCliente: latCliente,
    longitudeCliente: lngCliente
  };
}

module.exports = { calcularFrete, limiteKmDaConfig, mensagemLongeDemais, LIMITE_KM_PADRAO };