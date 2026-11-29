// Recebe os avisos do CSP que o navegador manda sozinho (quando uma página
// tenta carregar algo de um site fora da lista do netlify.toml) e grava
// agrupado na tabela csp_violacoes. Serve pra saber, com dado de verdade,
// se dá pra ligar o CSP sem quebrar nenhuma tela.
//
// Não precisa de login (é o navegador que manda, sem sessão). Pra não virar
// lixeira: corpo limitado, só guarda o SITE bloqueado (sem caminho, sem
// parâmetros — nada de token ou dado pessoal) e a página sem parâmetros,
// e o banco aceita no máximo 2000 avisos diferentes.

const MAX_CORPO = 16 * 1024;

function soOrigem(valor) {
  const v = String(valor || '').trim();
  if (!v) return 'desconhecido';
  // valores especiais do CSP: inline, eval, data, blob...
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return v.split(/[:\s]/)[0].slice(0, 40) || 'desconhecido';
  try { return new URL(v).origin; } catch (e) { return 'invalido'; }
}

function soCaminho(valor) {
  try { return new URL(String(valor || '')).pathname.slice(0, 120) || '/'; } catch (e) { return 'desconhecida'; }
}

function lerAvisos(corpo) {
  let dados;
  try { dados = JSON.parse(corpo); } catch (e) { return []; }
  const lista = [];
  // Formato antigo (report-uri): { "csp-report": { ... } }
  if (dados && dados['csp-report']) {
    const r = dados['csp-report'];
    lista.push({
      diretiva: r['effective-directive'] || r['violated-directive'] || '',
      bloqueado: r['blocked-uri'] || '',
      pagina: r['document-uri'] || ''
    });
  }
  // Formato novo (Reporting API): [ { type: 'csp-violation', body: {...} } ]
  if (Array.isArray(dados)) {
    dados.slice(0, 20).forEach(item => {
      const b = item && item.body;
      if (!b) return;
      lista.push({
        diretiva: b.effectiveDirective || b.violatedDirective || '',
        bloqueado: b.blockedURL || b.blockedURI || '',
        pagina: b.documentURL || b.documentURI || item.url || ''
      });
    });
  }
  return lista;
}

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: '' };
  const corpo = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
  if (!corpo || corpo.length > MAX_CORPO) return { statusCode: 204, body: '' };

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

  const avisos = lerAvisos(corpo);
  for (const a of avisos.slice(0, 5)) {
    const diretiva = String(a.diretiva || '').split(' ')[0].slice(0, 60) || 'desconhecida';
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/rpc/guiazap_registrar_csp`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ p_diretiva: diretiva, p_bloqueado: soOrigem(a.bloqueado), p_pagina: soCaminho(a.pagina) })
      });
    } catch (e) {
      console.error('erro ao gravar aviso do CSP', e);
    }
  }
  return { statusCode: 204, body: '' };
};
