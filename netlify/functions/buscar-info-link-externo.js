// Tenta preencher automaticamente nome, foto, descrição e preço de um produto,
// lendo as tags "Open Graph" da página do link externo (as mesmas informações
// que aparecem quando alguém compartilha esse link no WhatsApp/Facebook).
// Nem toda loja tem essas tags, ou permite que a gente leia a página — nesse
// caso, retornamos só o que conseguimos achar (o resto continua manual).
//
// ⚠️ SEGURANÇA: essa function busca uma URL que vem de fora, então:
// - exige login (senão vira "proxy grátis" pra qualquer um na internet);
// - só aceita http/https em porta padrão;
// - recusa endereço interno/privado (localhost, 10.x, 192.168.x, 169.254.x
//   etc.), conferindo o IP de verdade depois de resolver o nome — e confere
//   de novo a cada redirecionamento;
// - tem tempo máximo e lê no máximo ~1,5 MB da página.

const dns = require('dns').promises;
const net = require('net');
const { exigirLogin } = require('./exigir-login-helper');

const MAX_BYTES = 1500000;
const TEMPO_MAXIMO_MS = 8000;
const MAX_REDIRECIONAMENTOS = 3;

function ipPrivado(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224;
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    if (x === '::' || x === '::1') return true;
    if (x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80')) return true;
    const mapeado = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapeado) return ipPrivado(mapeado[1]);
    return false;
  }
  return true;
}

async function urlSegura(texto) {
  let u;
  try { u = new URL(texto); } catch (e) { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.port && u.port !== '80' && u.port !== '443') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) return null;
  let enderecos;
  try {
    enderecos = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  } catch (e) { return null; }
  if (!enderecos.length || enderecos.some(e => ipPrivado(e.address))) return null;
  return u;
}

async function buscarComLimite(urlInicial) {
  let atual = urlInicial;
  for (let i = 0; i <= MAX_REDIRECIONAMENTOS; i++) {
    const segura = await urlSegura(atual);
    if (!segura) return null;
    const resp = await fetch(segura.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(TEMPO_MAXIMO_MS),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
      }
    });
    if (resp.status >= 300 && resp.status < 400 && resp.headers.get('location')) {
      atual = new URL(resp.headers.get('location'), segura).toString();
      continue;
    }
    if (!resp.ok || !resp.body) return null;
    const reader = resp.body.getReader();
    const partes = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      partes.push(value);
      if (total >= MAX_BYTES) { try { await reader.cancel(); } catch (e) {} break; }
    }
    return Buffer.concat(partes.map(p => Buffer.from(p))).toString('utf8');
  }
  return null;
}

function extrairMeta(html, propriedades) {
  for (const propriedade of propriedades) {
    let regex = new RegExp(`<meta[^>]+property=["']${propriedade}["'][^>]+content=["']([^"']+)["']`, 'i');
    let match = html.match(regex);
    if (match) return match[1];

    regex = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${propriedade}["']`, 'i');
    match = html.match(regex);
    if (match) return match[1];

    regex = new RegExp(`<meta[^>]+name=["']${propriedade}["'][^>]+content=["']([^"']+)["']`, 'i');
    match = html.match(regex);
    if (match) return match[1];
  }
  return null;
}

function decodificarHtml(texto) {
  if (!texto) return texto;
  return texto
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

exports.handler = async function (event) {
  try {
    const login = await exigirLogin(event);
    if (!login.ok) {
      return { statusCode: login.statusCode, body: JSON.stringify({ error: login.error }) };
    }

    const url = event.queryStringParameters && event.queryStringParameters.url;
    if (!url || !/^https?:\/\//i.test(url) || url.length > 2000) {
      return { statusCode: 400, body: JSON.stringify({ error: 'link inválido' }) };
    }

    const html = await buscarComLimite(url);
    if (html === null) {
      return { statusCode: 200, body: JSON.stringify({ encontrado: false, motivo: 'não foi possível acessar essa página' }) };
    }

    const nome = extrairMeta(html, ['og:title', 'twitter:title']);
    const fotoBruta = extrairMeta(html, ['og:image', 'twitter:image']);
    const foto = fotoBruta && /^https?:\/\//i.test(fotoBruta) ? fotoBruta : null;
    const descricao = extrairMeta(html, ['og:description', 'twitter:description', 'description']);
    const precoTexto = extrairMeta(html, ['product:price:amount', 'og:price:amount']);

    return {
      statusCode: 200,
      body: JSON.stringify({
        encontrado: !!(nome || foto),
        nome: decodificarHtml(nome),
        foto,
        descricao: decodificarHtml(descricao),
        preco: precoTexto || null
      })
    };
  } catch (err) {
    console.error(err);
    return { statusCode: 200, body: JSON.stringify({ encontrado: false, motivo: 'erro ao ler essa página' }) };
  }
};