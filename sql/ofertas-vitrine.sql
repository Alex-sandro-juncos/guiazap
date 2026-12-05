-- Oferta da semana na Vitrine: o dono marca o produto na aba Oferta do
-- Gerenciar empresa e ele ganha a faixa "🔥 Oferta da semana" na foto
-- até essa data (7 dias). Nulo = não está em oferta.
alter table produtos add column if not exists oferta_ate timestamptz;

-- Conferir:
select column_name, data_type from information_schema.columns
where table_name = 'produtos' and column_name = 'oferta_ate';
