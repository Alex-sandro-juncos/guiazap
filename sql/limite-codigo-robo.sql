-- Limite de tentativas no código de entrega digitado pelo entregador no
-- chat (robô do Papo). Antes dava pra chutar códigos sem parar até
-- acertar (são só 10 mil combinações de 4 dígitos) e finalizar a corrida
-- sem entregar. Agora: 5 erros em 15 minutos -> bloqueia por 15 minutos.
-- Vale pros dois casos do robô: frete chamado direto e entrega de pedido.
--
-- Não reescreve a função do robô inteira: só troca 4 trechos dela, e
-- para com erro se algum trecho não for encontrado (nada é alterado).
-- Rodar no Supabase -> SQL Editor. Pode rodar de novo sem problema.

create table if not exists public.codigo_tentativas_erradas (
  id bigint generated always as identity primary key,
  corrida_id uuid not null,
  criado_em timestamptz not null default now()
);
create index if not exists idx_codigo_tentativas_corrida
  on public.codigo_tentativas_erradas (corrida_id, criado_em);
alter table public.codigo_tentativas_erradas enable row level security;
revoke all on public.codigo_tentativas_erradas from anon, authenticated;

-- true = ainda pode tentar (menos de 5 erros nos últimos 15 minutos)
create or replace function public.guiazap_codigo_tentativa_livre(p_corrida_id uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select count(*) < 5
  from public.codigo_tentativas_erradas
  where corrida_id = p_corrida_id
    and criado_em > now() - interval '15 minutes';
$$;

-- Anota um erro. Só funciona de dentro do robô (gatilho do chat), pra
-- ninguém conseguir bloquear a corrida de outro chamando a função direto.
create or replace function public.guiazap_registrar_codigo_errado(p_corrida_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() = 0
     and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
         in ('anon', 'authenticated') then
    raise exception 'não permitido';
  end if;
  insert into public.codigo_tentativas_erradas (corrida_id) values (p_corrida_id);
  delete from public.codigo_tentativas_erradas where criado_em < now() - interval '1 day';
end;
$$;

revoke all on function public.guiazap_codigo_tentativa_livre(uuid) from public, anon;
revoke all on function public.guiazap_registrar_codigo_errado(uuid) from public, anon;
grant execute on function public.guiazap_codigo_tentativa_livre(uuid) to authenticated, service_role;
grant execute on function public.guiazap_registrar_codigo_errado(uuid) to authenticated, service_role;

do $do$
declare
  v_oid oid;
  v_def text;
  v_novo text;
  v_trava text := $t$v_resposta := '⏳ Muitas tentativas com código errado. Espere 15 minutos e tente de novo.';$t$;
  v_trechos text[][] := array[
    -- 1) frete chamado direto: confere o limite antes de comparar o código
    array[
      $a$if exists (select 1 from corridas_motoboy_codigo cc where cc.corrida_id = v_corrida.id and cc.codigo = v_texto) then$a$,
      $a$if not guiazap_codigo_tentativa_livre(v_corrida.id) then
        $a$ || v_trava || $a$
      elsif exists (select 1 from corridas_motoboy_codigo cc where cc.corrida_id = v_corrida.id and cc.codigo = v_texto) then$a$
    ],
    -- 2) frete chamado direto: anota o erro
    array[
      $b$v_resposta := '❌ Código incorreto. Peça de novo o código de 4 dígitos pra quem chamou o frete e digite ele aqui.';$b$,
      $b$perform guiazap_registrar_codigo_errado(v_corrida.id);
        v_resposta := '❌ Código incorreto. Peça de novo o código de 4 dígitos pra quem chamou o frete e digite ele aqui.';$b$
    ],
    -- 3) entrega de pedido: confere o limite antes de comparar o código
    array[
      $c$if found and v_pedido.codigo_confirmacao = v_texto then$c$,
      $c$if not guiazap_codigo_tentativa_livre(v_corrida.id) then
        $c$ || v_trava || $c$
      elsif found and v_pedido.codigo_confirmacao = v_texto then$c$
    ],
    -- 4) entrega de pedido: anota o erro
    array[
      $d$v_resposta := '❌ Código incorreto. Confere com quem recebeu e digita de novo o código certo.';$d$,
      $d$perform guiazap_registrar_codigo_errado(v_corrida.id);
        v_resposta := '❌ Código incorreto. Confere com quem recebeu e digita de novo o código certo.';$d$
    ]
  ];
  i int;
  v_qtd int;
begin
  select p.oid into v_oid
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'guiazap_processar_atendimento_automatico'
    and p.prosrc ilike '%entreguei%'
  limit 1;
  if v_oid is null then
    raise exception 'Função do robô não encontrada.';
  end if;

  v_def := pg_get_functiondef(v_oid);
  if v_def like '%guiazap_codigo_tentativa_livre%' then
    raise notice 'O limite já estava aplicado no robô. Nada a fazer.';
    return;
  end if;

  v_novo := v_def;
  for i in 1..array_length(v_trechos, 1) loop
    v_qtd := (length(v_novo) - length(replace(v_novo, v_trechos[i][1], ''))) / length(v_trechos[i][1]);
    if v_qtd <> 1 then
      raise exception 'Trecho % achado % vezes (esperava 1). Nada foi alterado.', i, v_qtd;
    end if;
    v_novo := replace(v_novo, v_trechos[i][1], v_trechos[i][2]);
  end loop;

  execute v_novo;
  raise notice 'Limite de tentativas aplicado no robô.';
end;
$do$;

-- Confere: tem que dar 1
select count(*) as limite_aplicado
from pg_proc
where proname = 'guiazap_processar_atendimento_automatico'
  and prosrc like '%guiazap_codigo_tentativa_livre%';
