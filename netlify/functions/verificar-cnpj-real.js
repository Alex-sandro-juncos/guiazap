// Consulta a Receita Federal (via BrasilAPI, gratuita e sem precisar de
// chave) pra confirmar se o CNPJ REALMENTE existe e está ativo — diferente
// da validação matemática (que só confere se os dígitos batem), essa
// consulta confirma que o CNPJ está de fato registrado.
//
// Só pra quem está logado no GuiaZap: sem isso qualquer um podia usar o
// site como consulta de CNPJ grátis e fazer a BrasilAPI bloquear a gente.

const { exigirLogin } = require('./exigir-login-helper');

exports.handler = async function (event) {
  try {
    const login = await exigirLogin(event);
    if (!login.ok) {
      return { statusCode: login.statusCode, body: JSON.stringify({ encontrado: null, error: login.error }) };
    }

    const { cnpj } = event.queryStringParameters || {};
    const cnpjLimpo = (cnpj || '').replace(/\D/g, '');

    if (cnpjLimpo.length !== 14) {
      return { statusCode: 400, body: JSON.stringify({ error: 'CNPJ precisa ter 14 números' }) };
    }

    const controle = new AbortController();
    const tempo = setTimeout(() => controle.abort(), 8000);
    let resp;
    try {
      resp = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpjLimpo}`, { signal: controle.signal });
    } finally {
      clearTimeout(tempo);
    }

    if (resp.status === 404) {
      return { statusCode: 200, body: JSON.stringify({ encontrado: false }) };
    }

    if (!resp.ok) {
      return { statusCode: 200, body: JSON.stringify({ encontrado: null, motivo: 'consulta indisponível no momento' }) };
    }

    const dados = await resp.json();

    return {
      statusCode: 200,
      body: JSON.stringify({
        encontrado: true,
        razaoSocial: dados.razao_social,
        nomeFantasia: dados.nome_fantasia,
        situacao: dados.descricao_situacao_cadastral,
        ativo: dados.descricao_situacao_cadastral === 'ATIVA',
        municipio: dados.municipio,
        uf: dados.uf
      })
    };
  } catch (err) {
    console.error(err);
    return { statusCode: 200, body: JSON.stringify({ encontrado: null, motivo: 'erro ao consultar' }) };
  }
};
