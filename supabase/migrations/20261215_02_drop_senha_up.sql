-- Portar Fixo: apaga as senhas antigas em texto puro (SEM VOLTA, por decisão). 2026-12-15 NetOps
begin;
alter table public.usuarios drop column senha;
commit;
