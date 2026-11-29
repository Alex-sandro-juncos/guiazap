-- E-mail da conta do Mercado Pago de cada pessoa (quando é diferente do
-- e-mail do GuiaZap). Usado pelo mp-webhook.js pra achar o cadastro certo
-- quando o pagamento vem de uma conta do Mercado Pago com outro e-mail —
-- antes, nesse caso, a pessoa pagava e o plano não ativava.
--
-- Rodar no Supabase → SQL Editor. Pode rodar de novo sem problema.

create table if not exists public.email_pagamento_mp (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email_mp text not null,
  user_email text not null,
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_email_pagamento_mp_email on public.email_pagamento_mp (email_mp);

alter table public.email_pagamento_mp enable row level security;

-- Cada pessoa só vê e mexe na PRÓPRIA linha, e o "user_email" tem que ser
-- o e-mail de verdade da conta logada (não dá pra se passar por outra conta)
drop policy if exists "Dono ve o proprio email de pagamento" on public.email_pagamento_mp;
create policy "Dono ve o proprio email de pagamento" on public.email_pagamento_mp
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "Dono cria o proprio email de pagamento" on public.email_pagamento_mp;
create policy "Dono cria o proprio email de pagamento" on public.email_pagamento_mp
  for insert to authenticated
  with check (user_id = auth.uid() and lower(user_email) = lower(auth.jwt() ->> 'email'));

drop policy if exists "Dono atualiza o proprio email de pagamento" on public.email_pagamento_mp;
create policy "Dono atualiza o proprio email de pagamento" on public.email_pagamento_mp
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and lower(user_email) = lower(auth.jwt() ->> 'email'));

-- e-mail sempre salvo em minúsculo
create or replace function public.guiazap_email_pagamento_minusculo()
returns trigger language plpgsql as $$
begin
  new.email_mp := lower(trim(new.email_mp));
  new.user_email := lower(trim(new.user_email));
  new.atualizado_em := now();
  return new;
end;
$$;
drop trigger if exists trg_email_pagamento_minusculo on public.email_pagamento_mp;
create trigger trg_email_pagamento_minusculo
  before insert or update on public.email_pagamento_mp
  for each row execute function public.guiazap_email_pagamento_minusculo();

notify pgrst, 'reload schema';

select count(*) as tabela_criada from information_schema.tables where table_schema = 'public' and table_name = 'email_pagamento_mp';