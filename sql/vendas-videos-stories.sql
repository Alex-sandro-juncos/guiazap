-- =====================================================================
-- Pacote Vendas = Premium em vídeos e stories (ilimitado)
-- + correção do limite do Completo (contava os vídeos de TODO MUNDO)
-- + story pessoal não pode mais ser postada em nome de empresa dos outros
-- Rodar no Supabase: SQL Editor → colar tudo → Run
-- =====================================================================

-- 1) VÍDEOS ------------------------------------------------------------
-- Antes: o Vendas nem aparecia na regra, então qualquer vídeo dele era
-- recusado. E no Completo a contagem era "v2.profissional_id =
-- v2.profissional_id" (sempre verdade): contava os vídeos da plataforma
-- inteira — depois que o site tivesse 3 vídeos, nenhum Completo postava.
drop policy if exists "Empresa paga posta video respeitando limites do plano" on public.videos_empresa;

create policy "Empresa paga posta video respeitando limites do plano"
on public.videos_empresa
for insert
to authenticated
with check (
  exists (
    select 1
    from public.profissionais p
    where p.id = videos_empresa.profissional_id
      and p.user_id = auth.uid()
      and p.status_pagamento = 'ativo'
      and (
        -- Premium e Vendas: ilimitado, até 60s e 100MB por vídeo
        (
          p.plano in ('premium', 'vendas')
          and videos_empresa.duracao_segundos <= 60
          and videos_empresa.tamanho_bytes <= 104857600
        )
        or
        -- Completo: até 3 vídeos DA PRÓPRIA EMPRESA, 30s e 50MB
        (
          p.plano = 'completo'
          and videos_empresa.duracao_segundos <= 30
          and videos_empresa.tamanho_bytes <= 52428800
          and (
            select count(*)
            from public.videos_empresa v2
            where v2.profissional_id = videos_empresa.profissional_id
          ) < 3
        )
      )
  )
);

-- 2) STORIES -------------------------------------------------------------
-- A regra das empresas já trata Vendas como Premium (ilimitado, até 10
-- fotos). Mas a regra da story PESSOAL só conferia "usuario_id = eu" —
-- dava pra mandar junto o profissional_id de qualquer empresa e postar
-- no nome dela, sem limite nenhum. Agora a pessoal é só pessoal.
drop policy if exists "Pessoa pode postar story propria" on public.stories;

create policy "Pessoa pode postar story propria"
on public.stories
for insert
to authenticated
with check (
  usuario_id = auth.uid()
  and profissional_id is null
);

-- 3) CONFERÊNCIA ---------------------------------------------------------
-- Mostra o plano gravado das suas empresas. Tem que estar escrito
-- exatamente 'vendas' (minúsculo) e status 'ativo', senão as regras
-- acima não reconhecem.
select nome, plano, status_pagamento
from public.profissionais
where plano ilike '%venda%' or plano not in ('basico', 'completo', 'premium', 'vendas')
order by nome;
