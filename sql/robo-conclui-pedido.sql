-- Quando o ENTREGADOR digita o código certo no chat (robô do Papo), o
-- robô só marcava a CORRIDA como finalizada: o PEDIDO ficava parado
-- (não virava "concluído") e o REPASSE do frete pro entregador não era
-- criado — diferente da tela Entregas (confirmar_entrega_pedido).
-- Agora o robô conclui o pedido e cria o repasse do mesmo jeito.
--
-- Não reescreve a função do robô: só acrescenta 1 linha nela, e para com
-- erro se o trecho não for achado (nada é alterado).
-- Rodar DEPOIS do limite-codigo-robo.sql. Pode rodar de novo sem problema.

create or replace function public.guiazap_concluir_pedido_da_corrida(p_corrida_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_corrida record;
  v_pedido record;
  v_motoboy_user uuid;
begin
  -- Só de dentro do robô (gatilho do chat) ou do servidor
  if pg_trigger_depth() = 0
     and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
         in ('anon', 'authenticated') then
    raise exception 'não permitido';
  end if;

  select * into v_corrida from public.corridas_motoboy where id = p_corrida_id;
  if not found or v_corrida.pedido_id is null then return; end if;

  select * into v_pedido from public.pedidos where id = v_corrida.pedido_id for update;
  if not found then return; end if;
  if v_pedido.status in ('concluido', 'recusado', 'cancelado', 'aguardando_pagamento') then
    return;
  end if;

  select user_id into v_motoboy_user from public.motoboys where id = v_corrida.motoboy_id;

  perform set_config('guiazap.confirmando_entrega', v_pedido.id::text, true);
  update public.pedidos
     set status = 'concluido',
         motoboy_user_id = coalesce(motoboy_user_id, v_motoboy_user),
         updated_at = now()
   where id = v_pedido.id;
  perform set_config('guiazap.confirmando_entrega', '', true);

  if v_motoboy_user is not null and coalesce(v_pedido.taxa_entrega, 0) > 0
     and not exists (select 1 from public.repasses_motoboy where pedido_id = v_pedido.id) then
    insert into public.repasses_motoboy (motoboy_user_id, pedido_id, profissional_id, valor, status)
    values (v_motoboy_user, v_pedido.id, v_pedido.profissional_id, v_pedido.taxa_entrega, 'pendente');
  end if;
end;
$$;

revoke all on function public.guiazap_concluir_pedido_da_corrida(uuid) from public, anon;
grant execute on function public.guiazap_concluir_pedido_da_corrida(uuid) to authenticated, service_role;

do $do$
declare
  v_oid oid;
  v_def text;
  v_trecho text := $a$elsif found and v_pedido.codigo_confirmacao = v_texto then$a$;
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
  if v_def like '%guiazap_concluir_pedido_da_corrida%' then
    raise notice 'O robô já conclui o pedido. Nada a fazer.';
    return;
  end if;

  v_qtd := (length(v_def) - length(replace(v_def, v_trecho, ''))) / length(v_trecho);
  if v_qtd <> 1 then
    raise exception 'Trecho achado % vezes (esperava 1). Rode antes o limite-codigo-robo.sql. Nada foi alterado.', v_qtd;
  end if;

  execute replace(v_def, v_trecho, v_trecho || $b$
        perform guiazap_concluir_pedido_da_corrida(v_corrida.id);$b$);
  raise notice 'Robô agora conclui o pedido e cria o repasse.';
end;
$do$;

-- Confere: tem que dar 1
select count(*) as robo_conclui_pedido
from pg_proc
where proname = 'guiazap_processar_atendimento_automatico'
  and prosrc like '%guiazap_concluir_pedido_da_corrida%';
