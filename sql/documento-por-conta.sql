-- CPF/CNPJ do cadastro de empresa: a MESMA conta pode ter várias empresas
-- com o mesmo CPF/CNPJ (decisão de 04/11), mas OUTRA conta não pode usar
-- um CPF/CNPJ que já pertence a alguém. A checagem fica aqui no banco
-- (no navegador dava pra pular).
--
-- Só olha cadastros NOVOS ou quando o CPF/CNPJ é trocado — cadastros que
-- já existem hoje não são mexidos. O painel admin (service_role) não é
-- bloqueado, pra você poder corrigir casos na mão.
-- Rodar no Supabase → SQL Editor. Pode rodar de novo sem problema.

create index if not exists idx_profissionais_documento_digitos
  on public.profissionais ((regexp_replace(coalesce(documento, ''), '\D', '', 'g')));

create or replace function public.guiazap_documento_por_conta()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_doc text := regexp_replace(coalesce(new.documento, ''), '\D', '', 'g');
  v_papel text;
begin
  -- Quem está chamando: o "papel" vem do login (JWT). Dentro de uma
  -- função security definer o current_user vira o dono da função, então
  -- não dá pra usar ele aqui.
  v_papel := coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    nullif(current_setting('request.jwt.claim.role', true), ''),
    ''
  );
  if v_papel not in ('anon', 'authenticated') then
    return new; -- painel admin / functions do Netlify / SQL Editor
  end if;
  if v_doc = '' then
    return new;
  end if;
  if tg_op = 'UPDATE' and regexp_replace(coalesce(old.documento, ''), '\D', '', 'g') = v_doc then
    return new; -- não trocou o CPF/CNPJ
  end if;

  if exists (
    select 1 from public.profissionais p
    where regexp_replace(coalesce(p.documento, ''), '\D', '', 'g') = v_doc
      and p.user_id is distinct from new.user_id
      and p.id is distinct from new.id
  ) then
    raise exception 'Esse CPF/CNPJ já está cadastrado em outra conta do GuiaZap. Se a empresa é sua, entre na conta onde ela foi cadastrada — ou fale com a gente em contato@guiazap.shop.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guiazap_documento_por_conta on public.profissionais;
create trigger trg_guiazap_documento_por_conta
  before insert or update of documento on public.profissionais
  for each row execute function public.guiazap_documento_por_conta();

-- Confere: quantos CPF/CNPJ JÁ estão hoje em mais de uma conta (esses
-- continuam como estão — vale olhar se algum é uso indevido)
select regexp_replace(documento, '\D', '', 'g') as cpf_cnpj,
       count(distinct user_id) as contas,
       string_agg(distinct name, ' | ') as empresas
from public.profissionais
where coalesce(documento, '') <> ''
group by 1
having count(distinct user_id) > 1;
