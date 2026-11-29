// Arquivo auxiliar (não é uma function pública própria, é usado por dentro
// das outras) — acha latitude/longitude de um endereço e, se precisar, a
// localização de uma EMPRESA que está sem ela.
//
// Ordem de tentativa (do mais preciso pro menos):
//   1) rede de endereços já confirmados no mapa por alguém (exato)
//   2) Nominatim com rua + número + bairro + cidade
//   3) Nominatim com bairro + cidade
//   4) Nominatim só com a cidade (centro da cidade — aproximado, mas
//      melhor que nada: sem localização o frete simplesmente não calculava)

const UA = { 'User-Agent': 'GuiaZap/1.0 (contato@guiazap.shop)' };

function normalizarEnderecoChave(rua, numero, cidade, estado) {
  const partes = [rua, numero, cidade, estado].map(p => (p || '').toString().trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' '));
  return partes.filter(Boolean).join('|');
}

async function nominatim(texto) {
  try {
    const resp = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(texto)}`, { headers: UA });
    const dados = resp.ok ? await resp.json() : [];
    if (dados && dados[0]) return { latitude: parseFloat(dados[0].lat), longitude: parseFloat(dados[0].lon) };
  } catch (e) {
    console.warn('nominatim falhou', e);
  }
  return null;
}

async function geocodificarEndereco({ SUPABASE_URL, headers, rua, numero, bairro, cidade, estado }) {
  if (!cidade || !estado) return { encontrado: false };

  if (rua && SUPABASE_URL && headers) {
    try {
      const chave = normalizarEnderecoChave(rua, numero, cidade, estado);
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/enderecos_confirmados_mapa?endereco_normalizado=eq.${encodeURIComponent(chave)}&select=latitude,longitude`, { headers });
      const dados = resp.ok ? await resp.json() : [];
      if (dados && dados[0]) return { encontrado: true, latitude: dados[0].latitude, longitude: dados[0].longitude, fonte: 'rede_confirmada', precisao: 'exata' };
    } catch (e) {}
  }

  if (rua) {
    const r = await nominatim([numero ? `${rua}, ${numero}` : rua, bairro, cidade, estado, 'Brasil'].filter(Boolean).join(', '));
    if (r) return { encontrado: true, ...r, fonte: 'nominatim', precisao: 'rua' };
  }
  if (bairro) {
    const r = await nominatim([bairro, cidade, estado, 'Brasil'].join(', '));
    if (r) return { encontrado: true, ...r, fonte: 'nominatim', precisao: 'bairro' };
  }
  const r = await nominatim([cidade, estado, 'Brasil'].join(', '));
  if (r) return { encontrado: true, ...r, fonte: 'nominatim', precisao: 'cidade' };

  return { encontrado: false };
}

// Devolve { latitude, longitude } da empresa. Se ela estiver SEM
// localização, estima pelo endereço do cadastro e JÁ GRAVA no banco (assim
// a próxima vez é direto). Usa a chave de serviço (headers) — só pra
// functions do servidor.
async function localizacaoDaEmpresa({ SUPABASE_URL, headers, profissionalId }) {
  const resp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${profissionalId}&select=latitude,longitude,rua,numero,bairro,cidade,estado`, { headers });
  const dados = resp.ok ? await resp.json() : [];
  const empresa = dados[0];
  if (!empresa) return null;
  if (empresa.latitude != null && empresa.longitude != null) {
    return { latitude: empresa.latitude, longitude: empresa.longitude, estimada: false };
  }

  const geo = await geocodificarEndereco({ SUPABASE_URL, headers, ...empresa });
  if (!geo.encontrado) return null;

  await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${profissionalId}`, {
    method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ latitude: geo.latitude, longitude: geo.longitude })
  });
  console.log('localização da empresa', profissionalId, 'estimada pelo endereço (' + geo.precisao + ') e salva');
  return { latitude: geo.latitude, longitude: geo.longitude, estimada: true, precisao: geo.precisao };
}

module.exports = { geocodificarEndereco, localizacaoDaEmpresa, normalizarEnderecoChave };