-- Meu Agro — melhorias de dez/2026. Pode rodar mais de uma vez sem problema.

-- 1) Mapa da fazenda: contorno da propriedade e dos talhões (GeoJSON)
alter table public.agro_propriedades add column if not exists contorno jsonb;
alter table public.agro_propriedades add column if not exists area_total_hectares numeric;
alter table public.agro_talhoes add column if not exists contorno jsonb;

-- 2) Lançamento com máquina/funcionário, horas, diesel, talhão e
--    conta a pagar/receber (pendente + vencimento)
alter table public.agro_lancamentos add column if not exists maquina text;
alter table public.agro_lancamentos add column if not exists horas numeric;
alter table public.agro_lancamentos add column if not exists litros numeric;
alter table public.agro_lancamentos add column if not exists talhao_id uuid references public.agro_talhoes(id) on delete set null;
alter table public.agro_lancamentos add column if not exists status_pagamento text not null default 'pago';
alter table public.agro_lancamentos add column if not exists data_vencimento date;
create index if not exists agro_lancamentos_talhao_idx on public.agro_lancamentos(talhao_id);
create index if not exists agro_lancamentos_pendente_idx on public.agro_lancamentos(propriedade_id) where status_pagamento = 'pendente';

-- 3) Produção por talhão (produtividade por área)
alter table public.agro_producao add column if not exists talhao_id uuid references public.agro_talhoes(id) on delete set null;

-- 4) Equipe (funcionários da propriedade)
create table if not exists public.agro_colaboradores (
  id uuid primary key default gen_random_uuid(),
  propriedade_id uuid not null references public.agro_propriedades(id) on delete cascade,
  nome text not null,
  funcao text,
  tipo_pagamento text default 'mensal',
  valor_pagamento numeric,
  tipo_contrato text,
  carga_horaria_semanal numeric,
  telefone text,
  ativo boolean not null default true,
  data_admissao date default current_date,
  data_demissao date,
  created_at timestamptz not null default now()
);
create index if not exists agro_colaboradores_prop_idx on public.agro_colaboradores(propriedade_id);
alter table public.agro_colaboradores enable row level security;
drop policy if exists agro_colaboradores_dono on public.agro_colaboradores;
create policy agro_colaboradores_dono on public.agro_colaboradores for all to authenticated
  using (exists (select 1 from public.agro_propriedades p where p.id = agro_colaboradores.propriedade_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.agro_propriedades p where p.id = agro_colaboradores.propriedade_id and p.user_id = auth.uid()));
grant select, insert, update, delete on public.agro_colaboradores to authenticated;
grant all on public.agro_colaboradores to service_role;

-- Conferir (tem que aparecer 11 linhas):
select table_name, column_name from information_schema.columns
where table_schema = 'public'
  and ((table_name = 'agro_propriedades' and column_name in ('contorno', 'area_total_hectares'))
    or (table_name = 'agro_talhoes' and column_name = 'contorno')
    or (table_name = 'agro_lancamentos' and column_name in ('maquina', 'horas', 'litros', 'talhao_id', 'status_pagamento', 'data_vencimento'))
    or (table_name = 'agro_producao' and column_name = 'talhao_id')
    or (table_name = 'agro_colaboradores' and column_name = 'id'))
order by table_name, column_name;
