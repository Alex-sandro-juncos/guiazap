// Categoria automática pros lançamentos dos gerenciadores (Meu Lar, Meu Agro,
// Empresa, Financeiro). A pessoa só escreve (ou fala) a descrição — "sal
// mineral", "diesel do trator", "conserto da caminhonete" — e o sistema
// separa sozinho na categoria certa. Se a pessoa escrever uma categoria,
// vale a dela. Funciona sem internet e sem IA (lista de palavras).
(function(){
  function norm(t){
    return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // [categoria, palavras] — a ordem importa: a primeira que bater ganha
  const REGRAS = {
    agro: {
      despesa: [
        ['Combustível', ['diesel', 'oleo diesel', 'gasolina', 'etanol', 'alcool combustivel', 'combustivel', 'arla', 'abastec']],
        ['Defensivos', ['defensivo', 'veneno', 'herbicida', 'fungicida', 'inseticida', 'glifosato', 'glifosato', 'agrotoxico', 'secante', 'acaricida', 'formicida', 'adjuvante', 'roundup', 'dessecante', 'pulverizacao', 'aplicacao de']],
        ['Fertilizantes e corretivos', ['adubo', 'fertilizante', 'ureia', 'npk', 'calcario', 'gesso agricola', 'potassio', 'cloreto', 'superfosfato', 'esterco', 'cama de aviario', 'foliar', 'adubacao', 'calagem', 'formula 0', 'formula 1', 'formula 2']],
        ['Sementes e mudas', ['semente', 'muda ', 'mudas']],
        ['Nutrição animal', ['sal mineral', 'sal proteinado', 'proteinado', 'racao', 'silagem', 'farelo', 'nucleo', 'suplemento', 'trato', 'feno', 'pre secado', 'mineral', 'milho pro gado', 'milho pra trato', 'concentrado']],
        ['Sanidade animal', ['vacina', 'vermifugo', 'veterinari', 'medicamento', 'remedio', 'carrapaticida', 'mosquicida', 'brinco', 'inseminacao', 'semen', 'antibiotico', 'aftosa', 'brucelose']],
        ['Veículos', ['caminhonete', 'camionete', 'camioneta', 'carro', 'moto ', 'motocicleta', 'hilux', 's10', 'ranger', 'amarok', 'strada', 'saveiro', 'caminhao', 'ipva', 'licenciamento', 'seguro do carro', 'seguro da caminhonete']],
        ['Máquinas e manutenção', ['trator', 'colheitadeira', 'colhedora', 'plantadeira', 'semeadeira', 'pulverizador', 'grade', 'arado', 'ensiladeira', 'peca', 'pneu', 'manutencao', 'oficina', 'conserto', 'oleo lubrificante', 'oleo do motor', 'filtro', 'graxa', 'mecanico', 'hora maquina', 'horas de maquina', 'retifica', 'solda']],
        ['Mão de obra', ['diarista', 'diaria', 'peao', 'funcionario', 'salario', 'empreiteiro', 'mao de obra', 'safrista', 'empregado', 'capataz', 'pagamento do']],
        ['Serviços e frete', ['frete', 'transporte', 'aplicacao aerea', 'servico de', 'terraplanagem', 'colheita terceirizada', 'hora de trator alugado', 'aluguel de maquina', 'topografia', 'agronomo', 'assistencia tecnica', 'analise de solo']],
        ['Energia e água', ['luz', 'energia', 'copel', 'celesc', 'cemig', 'agua', 'poco artesiano']],
        ['Arrendamento', ['arrendamento', 'aluguel de terra', 'arrendo', 'parceria agricola']],
        ['Financiamento e juros', ['parcela', 'financiamento', 'juros', 'custeio', 'pronaf', 'emprestimo', 'consorcio', 'cedula']],
        ['Impostos e taxas', ['itr', 'imposto', 'funrural', 'ccir', 'taxa', 'sindicato', 'contribuicao']],
        ['Armazenagem e secagem', ['secagem', 'armazenagem', 'silo', 'secador', 'classificacao']],
        ['Construções e cercas', ['cerca', 'arame', 'palanque', 'mourao', 'galpao', 'construcao', 'cimento', 'tijolo', 'telha', 'curral', 'estabulo', 'barracao']],
        ['Seguro', ['seguro', 'proagro']]
      ],
      receita: [
        ['Venda de grãos', ['soja', 'milho', 'trigo', 'feijao', 'aveia', 'cevada', 'arroz', 'saca', 'sacas', 'graos', 'grao']],
        ['Venda de animais', ['boi', 'vaca', 'bezerro', 'bezerra', 'novilha', 'novilho', 'gado', 'porco', 'suino', 'frango', 'galinha', 'ovelha', 'cordeiro', 'terneiro', 'cabeca', 'leitao', 'cavalo']],
        ['Venda de leite', ['leite']],
        ['Venda de erva-mate', ['erva', 'erva mate']],
        ['Venda de ovos', ['ovo', 'ovos', 'duzia']],
        ['Arrendamento recebido', ['arrendamento', 'aluguel de terra']],
        ['Serviços prestados', ['servico', 'hora maquina', 'frete']]
      ]
    },
    lar: {
      despesa: [
        ['Mercado', ['mercado', 'supermercado', 'atacadao', 'feira', 'acougue', 'padaria', 'pao', 'carne', 'arroz', 'feijao', 'verdura', 'fruta', 'hortifruti', 'compras do mes']],
        ['Contas da casa', ['luz', 'energia', 'copel', 'agua', 'sanepar', 'gas', 'botijao', 'internet', 'telefone', 'celular', 'recarga', 'tv a cabo', 'streaming', 'netflix', 'spotify']],
        ['Moradia', ['aluguel', 'condominio', 'iptu', 'financiamento da casa', 'prestacao da casa', 'reforma', 'material de construcao', 'pedreiro', 'eletricista', 'encanador', 'movel', 'moveis']],
        ['Transporte', ['gasolina', 'combustivel', 'etanol', 'diesel', 'onibus', 'uber', 'taxi', 'passagem', 'carro', 'moto', 'ipva', 'licenciamento', 'oficina', 'pneu', 'estacionamento', 'pedagio', 'mecanico']],
        ['Saúde', ['farmacia', 'remedio', 'medico', 'consulta', 'plano de saude', 'dentista', 'exame', 'hospital', 'oculos', 'fisioterapia', 'psicologo']],
        ['Educação', ['escola', 'faculdade', 'curso', 'material escolar', 'livro', 'mensalidade escolar', 'apostila']],
        ['Lazer', ['restaurante', 'lanche', 'pizza', 'cinema', 'viagem', 'bar ', 'ifood', 'churrasco', 'festa', 'passeio', 'hotel', 'show']],
        ['Roupas e cuidados', ['roupa', 'calcado', 'sapato', 'tenis', 'chinelo', 'cabelo', 'salao', 'barbearia', 'barbeiro', 'manicure', 'perfume', 'cosmetico', 'maquiagem']],
        ['Pets', ['racao', 'veterinari', 'pet shop', 'petshop', 'banho e tosa', 'vacina do cachorro', 'vacina do gato']],
        ['Dívidas e cartão', ['cartao', 'fatura', 'emprestimo', 'parcela', 'juros', 'financiamento', 'consignado', 'boleto atrasado']],
        ['Doações e igreja', ['dizimo', 'oferta', 'doacao', 'igreja', 'vaquinha']],
        ['Seguros', ['seguro']]
      ],
      receita: [
        ['Salário', ['salario', 'holerite', 'pagamento do mes', 'adiantamento', 'vale', '13', 'ferias']],
        ['Aposentadoria e benefícios', ['aposentadoria', 'inss', 'bolsa familia', 'auxilio', 'beneficio', 'pensao', 'bpc', 'seguro desemprego']],
        ['Aluguel recebido', ['aluguel']],
        ['Vendas e bicos', ['bico', 'freela', 'extra', 'venda', 'vendi', 'servico', 'diaria']],
        ['Rendimentos', ['rendimento', 'juros', 'poupanca', 'dividendo', 'cdb']]
      ]
    },
    empresa: {
      despesa: [
        ['Mercadoria e fornecedores', ['mercadoria', 'estoque', 'fornecedor', 'compra de', 'reposicao', 'materia prima', 'insumo', 'atacado']],
        ['Pró-labore', ['pro labore', 'prolabore', 'retirada']],
        ['Salários e encargos', ['salario', 'folha', 'fgts', 'inss', 'vale transporte', 'vale alimentacao', 'decimo terceiro', '13o', 'ferias', 'rescisao', 'funcionario', 'diarista', 'comissao']],
        ['Aluguel', ['aluguel', 'condominio', 'iptu']],
        ['Energia, água e internet', ['luz', 'energia', 'copel', 'agua', 'sanepar', 'internet', 'telefone', 'celular', 'gas']],
        ['Impostos e taxas', ['das', 'simples nacional', 'icms', 'iss', 'imposto', 'alvara', 'taxa de', 'mei', 'darf', 'gps']],
        ['Marketing', ['anuncio', 'propaganda', 'impulsionar', 'impulsionamento', 'panfleto', 'instagram', 'facebook', 'google ads', 'marketing', 'banner', 'fachada']],
        ['Transporte e frete', ['frete', 'entrega', 'motoboy', 'combustivel', 'gasolina', 'diesel', 'correios', 'transportadora', 'pedagio']],
        ['Tarifas bancárias e maquininha', ['tarifa', 'maquininha', 'taxa do cartao', 'taxa da maquina', 'juros', 'banco', 'antecipacao']],
        ['Contador', ['contador', 'contabilidade', 'escritorio contabil']],
        ['Manutenção', ['manutencao', 'conserto', 'reparo', 'pintura', 'eletricista', 'encanador']],
        ['Equipamentos', ['computador', 'notebook', 'impressora', 'equipamento', 'balanca', 'freezer', 'geladeira', 'maquina', 'movel', 'prateleira']],
        ['Embalagens', ['embalagem', 'sacola', 'caixa de papelao', 'etiqueta', 'pote']],
        ['Limpeza e escritório', ['limpeza', 'produto de limpeza', 'papel', 'material de escritorio', 'caneta', 'copo descartavel']],
        ['Sistemas e assinaturas', ['sistema', 'assinatura', 'software', 'aplicativo', 'mensalidade', 'guiazap', 'site', 'dominio']],
        ['Empréstimos e parcelas', ['emprestimo', 'parcela', 'financiamento']]
      ],
      receita: [
        ['Vendas', ['venda', 'vendas', 'pedido', 'balcao', 'pdv', 'caixa do dia', 'pix recebido', 'cartao']],
        ['Serviços', ['servico', 'conserto', 'mao de obra', 'instalacao', 'consultoria']],
        ['Aporte dos sócios', ['aporte', 'capital', 'socio colocou']],
        ['Empréstimo recebido', ['emprestimo']],
        ['Rendimentos', ['rendimento', 'juros recebidos']]
      ]
    }
  };
  REGRAS.financeiro = REGRAS.empresa;

  function temPalavra(t, chave){
    const k = norm(chave);
    if(!k) return false;
    // palavra curta (ex: "das", "luz", "iss") só vale como palavra inteira
    if(k.length <= 4) return (' ' + t + ' ').includes(' ' + k + ' ');
    return t.includes(k);
  }

  function categoriaAutomatica(descricao, contexto, tipo){
    const t = norm(descricao);
    if(!t) return '';
    const ctx = REGRAS[contexto] || REGRAS.lar;
    const lista = ctx[tipo === 'receita' ? 'receita' : 'despesa'] || [];
    for(const [cat, palavras] of lista){
      if(palavras.some(p => temPalavra(t, p))) return cat;
    }
    if(tipo === 'receita') return (contexto === 'empresa' || contexto === 'financeiro') ? 'Vendas' : 'Outras receitas';
    return 'Outras despesas';
  }

  function categoriasDoContexto(contexto, tipo){
    const ctx = REGRAS[contexto] || REGRAS.lar;
    const lista = tipo ? (ctx[tipo] || []) : [...(ctx.despesa || []), ...(ctx.receita || [])];
    return lista.map(r => r[0]);
  }

  // Liga num formulário: sugere as categorias (lista) e preenche sozinho
  // enquanto a pessoa escreve a descrição — sem apagar o que ela digitou.
  function ligarCategoriaAutomatica(cfg){
    const desc = document.getElementById(cfg.descricao);
    const cat = document.getElementById(cfg.categoria);
    const tipoEl = cfg.tipo ? document.getElementById(cfg.tipo) : null;
    if(!desc || !cat || cat.dataset.autoLigado) return;
    cat.dataset.autoLigado = '1';
    const idLista = cfg.categoria + '-sugestoes';
    let lista = document.getElementById(idLista);
    if(!lista){
      lista = document.createElement('datalist');
      lista.id = idLista;
      document.body.appendChild(lista);
    }
    cat.setAttribute('list', idLista);
    if(/opcional/i.test(cat.placeholder || '')) cat.placeholder = 'Categoria (automática — pode trocar)';
    const dica = document.createElement('div');
    dica.style.cssText = 'font-size:0.75rem; color:#2f7d32; margin:-2px 0 6px 2px; min-height:0;';
    cat.insertAdjacentElement('afterend', dica);

    const tipoAtual = () => (tipoEl && tipoEl.value === 'receita') ? 'receita' : 'despesa';
    const atualizarLista = () => {
      lista.innerHTML = categoriasDoContexto(cfg.contexto, tipoAtual()).map(c => '<option value="' + c + '">').join('');
    };
    const sugerir = () => {
      if(cat.value.trim() && cat.dataset.auto !== '1') return; // a pessoa escolheu: respeita
      const c = desc.value.trim() ? categoriaAutomatica(desc.value, cfg.contexto, tipoAtual()) : '';
      cat.value = c;
      cat.dataset.auto = c ? '1' : '';
      dica.textContent = c ? '🏷️ Categoria separada automaticamente' : '';
    };
    cat.addEventListener('input', () => { cat.dataset.auto = ''; dica.textContent = ''; });
    desc.addEventListener('input', sugerir);
    desc.addEventListener('change', sugerir);
    if(tipoEl) tipoEl.addEventListener('change', () => { atualizarLista(); if(cat.dataset.auto === '1') { cat.value = ''; sugerir(); } });
    // valor colocado por código (foto da nota, voz): confere de tempos em tempos
    setInterval(() => { if(desc.value !== desc.dataset.ultimoVisto){ desc.dataset.ultimoVisto = desc.value; sugerir(); } }, 800);
    atualizarLista();
  }

  window.categoriaAutomatica = categoriaAutomatica;
  window.categoriasDoContexto = categoriasDoContexto;
  window.ligarCategoriaAutomatica = ligarCategoriaAutomatica;
})();

// ---------- DESPESA/RECEITA FIXA OU VARIÁVEL ----------
// Usa o que a pessoa escolheu no campo "Fixa ou variável?". Se deixou em
// branco, adivinha só os casos óbvios de conta que vem todo mês (aluguel,
// luz, água, internet, salário, mensalidade...) — o resto fica sem marcar.
window.naturezaDoLancamento = function(escolhido, descricao, categoria){
  if(escolhido === 'fixa' || escolhido === 'variavel') return escolhido;
  const t = String((descricao || '') + ' ' + (categoria || '')).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if(/\b(aluguel|condominio|luz|energia|copel|agua|sanepar|internet|telefone|celular|plano|mensalidade|assinatura|salario|pro.?labore|seguro|financiamento|prestacao|parcela|contador|contabilidade|iptu|escola|faculdade|academia|netflix|streaming)\b/.test(t)) return 'fixa';
  return null;
};