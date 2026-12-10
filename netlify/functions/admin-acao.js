// Executa ações de moderação (suspender ou excluir empresa/produto) — só o e-mail admin consegue.

const ADMIN_EMAIL = 'contato@guiazap.shop';
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const EMAIL_REMETENTE = 'GuiaZap <contato@guiazap.shop>';

async function enviarEmail(destinatario, assunto, html){
  if(!RESEND_API_KEY || !destinatario) return;
  try{
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESEND_API_KEY}` },
      body: JSON.stringify({ from: EMAIL_REMETENTE, to: [destinatario], subject: assunto, html })
    });
  } catch(e){
    console.error('erro ao enviar e-mail', e);
  }
}

exports.handler = async function (event) {
  try {
    const authHeader = event.headers.authorization || event.headers.Authorization;
    if (!authHeader) {
      return { statusCode: 401, body: JSON.stringify({ error: 'não autenticado' }) };
    }
    const token = authHeader.replace('Bearer ', '');

    const body = JSON.parse(event.body || '{}');
    const { acao, tabela, id } = body;

    if (!['suspender', 'excluir', 'ativar', 'verificar', 'desverificar', 'plano_completo', 'plano_basico', 'plano_premium', 'plano_vendas', 'plano_entregador', 'add_pacote', 'add_pacote_vendas', 'add_pacote_entregador', 'remover_pacote', 'confirmar_whatsapp_verificacao', 'aprovar_selo', 'rejeitar_selo', 'aprovar_depoimento', 'aprovar_post', 'dispensar_analise_denuncias'].includes(acao) || !['profissionais', 'produtos', 'depoimentos', 'blog_posts'].includes(tabela) || !id) {
      return { statusCode: 400, body: JSON.stringify({ error: 'parâmetros inválidos' }) };
    }

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

    const userResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` }
    });
    const userData = await userResp.json();

    if (!userData.email || userData.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      return { statusCode: 403, body: JSON.stringify({ error: 'acesso negado' }) };
    }

    // Registra a tentativa no log de auditoria — antes mesmo de executar,
    // pra ficar registrado mesmo que a ação falhe depois. Espera terminar
    // (em vez de disparar e esquecer) porque a function pode encerrar antes
    // de uma chamada em segundo plano terminar — e um log de auditoria só
    // serve pra algo se ele realmente for gravado.
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/admin_audit_log`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ admin_email: userData.email, acao, tabela, registro_id: String(id) })
      });
    } catch (eLog) {
      console.warn('falha ao gravar log de auditoria (não crítico, ação continua)', eLog);
    }

    if (acao === 'excluir') {
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/${tabela}?id=eq.${id}`, {
        method: 'DELETE',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        }
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao excluir' }) };
      return { statusCode: 200, body: JSON.stringify({ sucesso: true }) };
    }

    if (acao === 'aprovar_depoimento' && tabela === 'depoimentos') {
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/depoimentos?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ aprovado: true })
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao aprovar' }) };
      return { statusCode: 200, body: JSON.stringify({ sucesso: true }) };
    }

    if (acao === 'aprovar_post' && tabela === 'blog_posts') {
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/blog_posts?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ aprovado: true })
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao aprovar' }) };
      return { statusCode: 200, body: JSON.stringify({ sucesso: true }) };
    }

    // Admin analisou as denúncias e decidiu que não tem problema — remove
    // o alerta "em análise" sem suspender nem excluir nada
    if (acao === 'dispensar_analise_denuncias' && tabela === 'profissionais') {
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ em_analise_por_denuncias: false })
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao dispensar alerta' }) };

      return { statusCode: 200, body: JSON.stringify({ ok: true }) };
    }

    // suspender/ativar = só faz sentido pra "profissionais" (produtos não têm status_pagamento próprio)
    if ((acao === 'suspender' || acao === 'ativar') && tabela === 'profissionais') {
      const novoStatus = acao === 'ativar' ? 'ativo' : 'pendente';
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ status_pagamento: novoStatus, em_analise_por_denuncias: false })
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao atualizar status' }) };

      if (acao === 'ativar') {
        const cadastroResp = await fetch(
          `${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}&select=name,user_email`,
          { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` } }
        );
        const cadastros = await cadastroResp.json();
        if (cadastros[0] && cadastros[0].user_email) {
          await enviarEmail(
            cadastros[0].user_email,
            'Cadastro ativado — GuiaZap',
            `<p>Olá!</p>
             <p>Seu cadastro "<b>${cadastros[0].name}</b>" no GuiaZap está <b>ativo</b>, aparecendo para todos na busca.</p>
             <p>Acesse <a href="https://guiazap.shop">guiazap.shop</a> pra conferir.</p>
             <p>Qualquer dúvida, fale com a gente: contato@guiazap.shop</p>`
          );
        }
      }

      return { statusCode: 200, body: JSON.stringify({ sucesso: true }) };
    }

    if ((acao === 'verificar' || acao === 'desverificar') && tabela === 'profissionais') {
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ verificado: acao === 'verificar' })
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao atualizar verificação' }) };
      return { statusCode: 200, body: JSON.stringify({ sucesso: true }) };
    }

    // ---- Pacotes na mesma conta ----
    // Cada pacote (Vendas, Corridas e Fretes) é um cadastro próprio da conta.
    // "Adicionar pacote" cria o segundo cadastro copiando os dados deste (ou
    // reativa um que já existia desativado). "Remover pacote" desativa o
    // cadastro desse pacote (guarda o histórico de pedidos/corridas); se for
    // o único cadastro da conta, volta pro Básico.
    if ((acao === 'add_pacote' || acao === 'add_pacote_vendas' || acao === 'add_pacote_entregador' || acao === 'remover_pacote') && tabela === 'profissionais') {
      const H = { 'Content-Type': 'application/json', apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` };
      const rr = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}&select=*`, { headers: H });
      const atual = rr.ok ? (await rr.json())[0] : null;
      if (!atual) return { statusCode: 404, body: JSON.stringify({ error: 'cadastro não encontrado' }) };
      const rOutros = atual.user_id ? await fetch(`${SUPABASE_URL}/rest/v1/profissionais?user_id=eq.${atual.user_id}&id=neq.${id}&select=id,plano,status_pagamento,name`, { headers: H }) : null;
      const outros = rOutros && rOutros.ok ? await rOutros.json() : [];

      if (acao === 'remover_pacote') {
        const algumAtivo = outros.some(o => o.status_pagamento === 'ativo');
        const corpo = algumAtivo ? { status_pagamento: 'pendente' } : { plano: 'basico', zeca_plano_pago: false };
        const up = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}`, { method: 'PATCH', headers: H, body: JSON.stringify(corpo) });
        if (!up.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao remover pacote: ' + (await up.text()).slice(0, 200) }) };
        return { statusCode: 200, body: JSON.stringify({ sucesso: true, mensagem: algumAtivo ? 'Pacote removido: esse cadastro foi desativado (os outros pacotes da conta continuam).' : 'Era o único cadastro da conta: voltou pro Básico.' }) };
      }

      const PLANOS = ['basico', 'completo', 'premium', 'vendas', 'entregador'];
      const plano = acao === 'add_pacote' ? String(body.plano || '') : (acao === 'add_pacote_vendas' ? 'vendas' : 'entregador');
      if (!PLANOS.includes(plano)) return { statusCode: 400, body: JSON.stringify({ error: 'pacote inválido' }) };
      if (atual.plano === plano) return { statusCode: 400, body: JSON.stringify({ error: 'esse cadastro já é desse pacote' }) };
      // REGRA: a conta tem UM pacote de loja; só o Corridas e Fretes pode ser o 2º cadastro
      const atuais = [atual, ...outros].filter(o => o.status_pagamento === 'ativo' || o.id === atual.id);
      if (plano !== 'entregador' && atuais.some(o => o.plano !== 'entregador')) {
        const loja = atuais.find(o => o.plano !== 'entregador');
        return { statusCode: 400, body: JSON.stringify({ error: `a conta já tem loja em "${loja.name}" (${loja.plano}). Cada conta tem um pacote de loja só — pra mudar, use "Mudar p/" nesse cadastro.` }) };
      }
      const existente = outros.find(o => o.plano === plano);
      if (existente) {
        if (existente.status_pagamento === 'ativo') return { statusCode: 400, body: JSON.stringify({ error: `a conta já tem esse pacote em "${existente.name}"` }) };
        const up = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${existente.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ status_pagamento: 'ativo' }) });
        if (!up.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao reativar: ' + (await up.text()).slice(0, 200) }) };
        return { statusCode: 200, body: JSON.stringify({ sucesso: true, mensagem: `Pacote reativado no cadastro "${existente.name}".` }) };
      }
      if (!atual.user_id) return { statusCode: 400, body: JSON.stringify({ error: 'esse cadastro não está ligado a uma conta' }) };
      // Copia os dados do cadastro, sem o que é único/pessoal desse cadastro
      const novo = {};
      const pular = /^(id|created_at|updated_at|verificado|selo_.*|.*slug.*|.*codigo.*|mp_.*|.*token.*|pix_.*|stripe_.*|ultimo_envio_massa|zeca_.*|em_analise_por_denuncias|verificacao_.*|matriz_id|nf_.*|regime_tributario|veiculo_tipos)$/i;
      Object.keys(atual).forEach(k => { if (!pular.test(k)) novo[k] = atual[k]; });
      novo.plano = plano;
      novo.status_pagamento = 'ativo';
      novo.zeca_plano_pago = false;
      if (plano === 'entregador') {
        novo.cat = 'Entregador';
        novo.veiculo_tipos = 'moto';
      } else if (atual.plano === 'entregador' && String(atual.cat || '').toLowerCase() === 'entregador') {
        novo.cat = 'Loja';
      }
      let ins = await fetch(`${SUPABASE_URL}/rest/v1/profissionais`, { method: 'POST', headers: Object.assign({ Prefer: 'return=representation' }, H), body: JSON.stringify(novo) });
      if (!ins.ok) {
        const t = await ins.text();
        console.error('add pacote', t);
        // Coluna que não existe (veiculo_tipos/zeca_plano_pago): tenta sem elas
        if (/column|schema/i.test(t)) {
          delete novo.veiculo_tipos; delete novo.zeca_plano_pago;
          ins = await fetch(`${SUPABASE_URL}/rest/v1/profissionais`, { method: 'POST', headers: Object.assign({ Prefer: 'return=representation' }, H), body: JSON.stringify(novo) });
        }
        if (!ins.ok) {
          let det = await ins.text().catch(() => t);
          try { const j = JSON.parse(det); det = j.message || det; } catch (e) {}
          return { statusCode: 500, body: JSON.stringify({ error: 'erro ao criar o cadastro do pacote: ' + String(det || t).slice(0, 200) }) };
        }
      }
      // O banco pode trocar o plano/status de um cadastro NOVO (proteção contra
      // alguém se dar plano pago ao se cadastrar). Por isso, depois de criar,
      // grava de novo o pacote e o "ativo" — e confere.
      const criado = (await ins.json().catch(() => []))[0];
      if (!criado || !criado.id) return { statusCode: 500, body: JSON.stringify({ error: 'o cadastro foi criado, mas não consegui ler de volta — confira na lista' }) };
      const fix = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${criado.id}`, { method: 'PATCH', headers: Object.assign({ Prefer: 'return=representation' }, H), body: JSON.stringify({ plano, status_pagamento: 'ativo' }) });
      const final = fix.ok ? (await fix.json())[0] : null;
      if (!final || final.plano !== plano || final.status_pagamento !== 'ativo') {
        return { statusCode: 500, body: JSON.stringify({ error: `criei o cadastro, mas o banco deixou como "${(final || criado).plano}" / "${(final || criado).status_pagamento}". Use os botões dele pra acertar.` }) };
      }
      const NOMES = { basico: 'Básico', completo: 'Completo', premium: 'Premium', vendas: 'Vendas', entregador: 'Corridas e Fretes' };
      return { statusCode: 200, body: JSON.stringify({ sucesso: true, mensagem: plano === 'entregador' ? 'Pacote Corridas e Fretes adicionado! A pessoa já aparece no Banco de Entregadores e recebe corridas no GuiaCorridas (veículo: moto — ela pode mudar no cadastro).' : 'Pacote ' + NOMES[plano] + ' adicionado! A conta ganhou mais um cadastro com esse pacote.' }) };
    }

    if ((acao === 'plano_completo' || acao === 'plano_basico' || acao === 'plano_premium' || acao === 'plano_vendas' || acao === 'plano_entregador') && tabela === 'profissionais') {
      const novoPlano = acao === 'plano_vendas' ? 'vendas' : acao === 'plano_entregador' ? 'entregador' : acao === 'plano_completo' ? 'completo' : acao === 'plano_premium' ? 'premium' : 'basico';
      {
        // REGRA: um pacote de loja por conta (+ Corridas e Fretes à parte)
        const HH = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` };
        const ra = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}&select=id,user_id,plano`, { headers: HH });
        const este = ra.ok ? (await ra.json())[0] : null;
        if (este && este.user_id) {
          const ro = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?user_id=eq.${este.user_id}&id=neq.${id}&status_pagamento=eq.ativo&select=name,plano`, { headers: HH });
          const irmaos = ro.ok ? await ro.json() : [];
          const choca = novoPlano === 'entregador' ? irmaos.find(o => o.plano === 'entregador') : irmaos.find(o => o.plano !== 'entregador');
          if (choca) {
            return { statusCode: 400, body: JSON.stringify({ error: novoPlano === 'entregador'
              ? `a conta já tem Corridas e Fretes em "${choca.name}".`
              : `a conta já tem loja em "${choca.name}" (${choca.plano}). Cada conta tem um pacote de loja só — mude o pacote nesse cadastro.` }) };
          }
        }
      }
      // Mudança MANUAL de plano (você, pelo admin) nunca conta como "pago"
      // pro limite do Zeca — mesmo que dê o plano Vendas de graça pra
      // alguém (ex: campanha em Mangueirinha), o Zeca trata como nível
      // grátis. Só o webhook do Mercado Pago (pagamento de verdade) liga
      // essa flag.
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ plano: novoPlano, zeca_plano_pago: false })
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao mudar plano: ' + (await resp.text()).slice(0, 200) }) };
      // Confere se o banco gravou mesmo (um gatilho pode desfazer sem dar erro)
      const rConf = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}&select=plano,status_pagamento`, { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` } });
      const conf = rConf.ok ? (await rConf.json())[0] : null;
      if (conf && conf.plano !== novoPlano) {
        return { statusCode: 500, body: JSON.stringify({ error: `o banco não aceitou a troca — o cadastro continua no plano "${conf.plano}".` }) };
      }
      const aviso = conf && conf.status_pagamento !== 'ativo' ? ` Atenção: a assinatura dele está "${conf.status_pagamento}" — aperte Ativar pra liberar.` : '';
      return { statusCode: 200, body: JSON.stringify({ sucesso: true, mensagem: 'Plano trocado para ' + novoPlano + '.' + aviso }) };
    }

    if (acao === 'confirmar_whatsapp_verificacao' && tabela === 'profissionais') {
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ verificacao_whatsapp_confirmado: true })
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao confirmar whatsapp' }) };
      return { statusCode: 200, body: JSON.stringify({ sucesso: true }) };
    }

    if (acao === 'aprovar_selo' && tabela === 'profissionais') {
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ verificado: true, verificacao_status: 'aprovado' })
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao aprovar selo' }) };

      const cadastroResp = await fetch(
        `${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}&select=name,user_email`,
        { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` } }
      );
      const cadastros = await cadastroResp.json();
      if (cadastros[0] && cadastros[0].user_email) {
        await enviarEmail(
          cadastros[0].user_email,
          'Selo Verificado aprovado — GuiaZap',
          `<p>Olá!</p>
           <p>Seu cadastro "<b>${cadastros[0].name}</b>" agora tem o Selo Verificado ✅ no GuiaZap!</p>
           <p>Acesse <a href="https://guiazap.shop">guiazap.shop</a> pra conferir.</p>`
        );
      }

      return { statusCode: 200, body: JSON.stringify({ sucesso: true }) };
    }

    if (acao === 'rejeitar_selo' && tabela === 'profissionais') {
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/profissionais?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
        },
        body: JSON.stringify({ verificacao_status: 'rejeitado' })
      });
      if (!resp.ok) return { statusCode: 500, body: JSON.stringify({ error: 'erro ao rejeitar' }) };
      return { statusCode: 200, body: JSON.stringify({ sucesso: true }) };
    }

    return { statusCode: 400, body: JSON.stringify({ error: 'ação não suportada para essa tabela' }) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};