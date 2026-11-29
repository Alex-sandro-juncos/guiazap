-- Guarda os avisos do CSP (a lista de sites de onde o navegador aceita
-- carregar coisas). Enquanto o CSP está só "observando", cada vez que uma
-- página tenta carregar algo de fora da lista, o navegador manda um aviso
-- pra function relatorio-csp, que grava aqui — agrupado (mesmo aviso só
-- soma no contador). Depois de uns dias de uso, é só olhar essa tabela
-- pra saber se dá pra ligar o CSP de verdade sem quebrar nada.
--
-- Não guarda nada de usuário: só o tipo de bloqueio, o SITE bloqueado
-- (sem o caminho) e a PÁGINA do GuiaZap (sem parâmetros).
-- Rodar no Supabase -> SQL Editor. Pode rodar de novo sem problema.

create table if not exists public.csp_violacoes (
  chave text primary key,
  diretiva text not null,
  bloqueado text not null,
  pagina text not null,
  vezes integer not null default 1,
  primeira_vez timestamptz not null default now(),
  ultima_vez timestamptz not null default now()
);
alter table public.csp_violacoes enable row level security;
revoke all on public.csp_violacoes from anon, authenticated;

create or replace function public.guiazap_registrar_csp(p_diretiva text, p_bloqueado text, p_pagina text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chave text := left(coalesce(p_diretiva, ''), 60) || '|' || left(coalesce(p_bloqueado, ''), 200) || '|' || left(coalesce(p_pagina, ''), 120);
begin
  update public.csp_violacoes
     set vezes = vezes + 1, ultima_vez = now()
   where chave = v_chave;
  if found then return; end if;
  -- Trava contra lixo: no máximo 2000 avisos diferentes guardados
  if (select count(*) from public.csp_violacoes) >= 2000 then return; end if;
  insert into public.csp_violacoes (chave, diretiva, bloqueado, pagina)
  values (v_chave, left(coalesce(p_diretiva, ''), 60), left(coalesce(p_bloqueado, ''), 200), left(coalesce(p_pagina, ''), 120))
  on conflict (chave) do update set vezes = csp_violacoes.vezes + 1, ultima_vez = now();
end;
$$;

revoke all on function public.guiazap_registrar_csp(text, text, text) from public, anon, authenticated;
grant execute on function public.guiazap_registrar_csp(text, text, text) to service_role;

notify pgrst, 'reload schema';

-- Pra olhar depois (mais vistos primeiro):
-- select diretiva, bloqueado, pagina, vezes, ultima_vez from csp_violacoes order by vezes desc;
