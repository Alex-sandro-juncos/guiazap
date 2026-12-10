// Roda todo dia de manhã (netlify.toml): avisa por notificação as contas
// a pagar / a receber (parcelas e lançamentos "pendente") do Meu Lar, do
// Meu Agro e da Empresa.
//   - 3 dias antes do vencimento
//   - no dia do vencimento
//   - 1 dia depois e 7 dias depois, se ainda não foi marcada como paga
// Sem IA: só datas do banco. Respeita quem desligou os lembretes
// (zeca_preferencias_usuario.lembretes_ativados = false).

function diaBR(offsetDias) {
  const d = new Date(Date.now() + offsetDias * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
const fmt = v => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

module.exports.handler = async function () {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
  const base = process.env.URL || 'https://guiazap.shop';
  const resultado = { lar: 0, agro: 0, empresa: 0, avisos: 0 };

  try {
    const marcos = { [diaBR(3)]: 'em 3 dias', [diaBR(0)]: 'hoje', [diaBR(-1)]: 'venceu ontem', [diaBR(-7)]: 'venceu há 7 dias' };
    const datas = Object.keys(marcos);
    const filtroDatas = `data_vencimento=in.(${datas.join(',')})&status_pagamento=eq.pendente`;

    const optResp = await fetch(`${SUPABASE_URL}/rest/v1/zeca_preferencias_usuario?lembretes_ativados=eq.false&select=user_id`, { headers });
    const optOut = new Set((optResp.ok ? await optResp.json() : []).map(p => p.user_id));

    // user_id -> { pagina, itens: [] }
    const porUsuario = {};
    const juntar = (userId, origem, url, l) => {
      if (!userId || optOut.has(userId)) return;
      const k = userId + '|' + origem;
      (porUsuario[k] = porUsuario[k] || { userId, origem, url, itens: [] }).itens.push(l);
    };

    // Meu Lar
    const rLar = await fetch(`${SUPABASE_URL}/rest/v1/lar_lancamentos?${filtroDatas}&select=user_id,descricao,valor,tipo,data_vencimento`, { headers });
    const lar = rLar.ok ? await rLar.json() : [];
    lar.forEach(l => juntar(l.user_id, 'Meu Lar', '/meular.html', l));
    resultado.lar = lar.length;

    // Meu Agro (dono pela propriedade)
    const rAgro = await fetch(`${SUPABASE_URL}/rest/v1/agro_lancamentos?${filtroDatas}&select=descricao,valor,tipo,data_vencimento,agro_propriedades(user_id)`, { headers });
    const agro = rAgro.ok ? await rAgro.json() : [];
    agro.forEach(l => juntar(l.agro_propriedades && l.agro_propriedades.user_id, 'Meu Agro', '/meuagro.html', l));
    resultado.agro = agro.length;

    // Empresa (dono pelo cadastro)
    const rEmp = await fetch(`${SUPABASE_URL}/rest/v1/empresa_caixa?${filtroDatas}&select=descricao,valor,tipo,data_vencimento,profissionais(user_id,name)`, { headers });
    const emp = rEmp.ok ? await rEmp.json() : [];
    emp.forEach(l => juntar(l.profissionais && l.profissionais.user_id, 'Empresa' + (l.profissionais && l.profissionais.name ? ' ' + l.profissionais.name : ''), '/empresa.html', l));
    resultado.empresa = emp.length;

    for (const g of Object.values(porUsuario)) {
      // O mais urgente primeiro: vencidas, depois hoje, depois em 3 dias
      const ordem = { [diaBR(-7)]: 0, [diaBR(-1)]: 1, [diaBR(0)]: 2, [diaBR(3)]: 3 };
      g.itens.sort((a, b) => ordem[a.data_vencimento] - ordem[b.data_vencimento]);
      const primeiro = g.itens[0];
      const quando = marcos[primeiro.data_vencimento];
      const atrasada = /venceu/.test(quando);
      const verbo = primeiro.tipo === 'receita' ? 'receber' : 'pagar';
      const titulo = atrasada ? `⚠️ Conta atrasada (${g.origem})` : (quando === 'hoje' ? `📅 Vence hoje (${g.origem})` : `📅 Vence em 3 dias (${g.origem})`);
      let mensagem = `${primeiro.descricao} — ${fmt(primeiro.valor)} pra ${verbo}, ${quando}.`;
      if (g.itens.length > 1) mensagem += ` E mais ${g.itens.length - 1} conta${g.itens.length > 2 ? 's' : ''}.`;
      mensagem += ' Quando pagar, marca "Paguei" no app.';
      try {
        // eslint-disable-next-line no-await-in-loop
        await fetch(`${base}/.netlify/functions/enviar-push`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-internal-secret': process.env.INTERNAL_FUNCTIONS_SECRET || '' },
          body: JSON.stringify({ titulo, mensagem, url: g.url, userIds: [g.userId], tipo: 'zeca_lembrete' })
        });
        resultado.avisos++;
      } catch (e) { console.error('push vencimento', e); }
    }
    return { statusCode: 200, body: JSON.stringify(resultado) };
  } catch (e) {
    console.error('lembrar-vencimentos', e);
    return { statusCode: 500, body: JSON.stringify({ error: 'erro' }) };
  }
};