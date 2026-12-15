-- Portar Fixo: recria a coluna (VAZIA). As senhas antigas não voltam, de propósito.
begin;
alter table public.usuarios add column senha text;
commit;
