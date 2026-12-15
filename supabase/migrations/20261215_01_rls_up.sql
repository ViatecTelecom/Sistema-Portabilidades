-- Portar Fixo: fecha o banco (RLS por usuário logado). Ida. 2026-12-15 NetOps
begin;
create schema if not exists app_private;
grant usage on schema app_private to authenticated;

create or replace function app_private.usuario_atual() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.usuarios where auth_user_id = auth.uid() and ativo limit 1 $$;
create or replace function app_private.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.usuarios where auth_user_id = auth.uid() and ativo and perfil = 'admin') $$;
revoke all on function app_private.usuario_atual(), app_private.is_admin() from public, anon;
grant execute on function app_private.usuario_atual(), app_private.is_admin() to authenticated;

-- histórico gravado pelo gatilho com permissão própria (usuário não precisa inserir direto)
alter function public.registrar_historico_status() security definer set search_path = public;

-- remove as regras abertas
drop policy if exists "Permitir inserir historico_status" on public.historico_status;
drop policy if exists "Permitir leitura de historico_status" on public.historico_status;
drop policy if exists linhas_parceiros_edicao on public.linhas_parceiros;
drop policy if exists linhas_parceiros_insercao on public.linhas_parceiros;
drop policy if exists linhas_parceiros_leitura on public.linhas_parceiros;
drop policy if exists "Permitir atualizar portabilidades" on public.portabilidades;
drop policy if exists "Permitir inserir portabilidades" on public.portabilidades;
drop policy if exists "Permitir leitura de portabilidades" on public.portabilidades;
drop policy if exists "Permitir atualizar usuarios" on public.usuarios;
drop policy if exists "Permitir inserir usuarios" on public.usuarios;
drop policy if exists "Permitir leitura de usuarios" on public.usuarios;
drop policy if exists "Permitir atualizar faturas portabilidade" on storage.objects;
drop policy if exists "Permitir atualizar termos portabilidade" on storage.objects;
drop policy if exists "Permitir leitura de faturas portabilidade" on storage.objects;
drop policy if exists "Permitir leitura de termos portabilidade" on storage.objects;
drop policy if exists "Permitir upload de faturas portabilidade" on storage.objects;
drop policy if exists "Permitir upload de termos portabilidade" on storage.objects;

alter table public.usuarios enable row level security;
alter table public.portabilidades enable row level security;
alter table public.historico_status enable row level security;
alter table public.linhas_parceiros enable row level security;
alter table public.parceiros_telefonia enable row level security;

-- usuarios: cada um lê a si mesmo, admin lê todos; escrita só pela função admin-usuarios (service role)
create policy pf_usuarios_select on public.usuarios for select to authenticated
  using (auth_user_id = auth.uid() or app_private.is_admin());
-- coluna senha invisível para qualquer login (até ser apagada)
revoke all on public.usuarios from anon, authenticated;
grant select (id, nome, usuario, perfil, ativo, criado_em, atualizado_em, parceiro_id, auth_user_id) on public.usuarios to authenticated;

-- portabilidades: atendente vê/cria/atualiza as próprias; admin tudo; ninguém apaga
create policy pf_port_select on public.portabilidades for select to authenticated
  using (app_private.is_admin() or atendente_id = app_private.usuario_atual());
create policy pf_port_insert on public.portabilidades for insert to authenticated
  with check (atendente_id = app_private.usuario_atual());
create policy pf_port_update on public.portabilidades for update to authenticated
  using (app_private.is_admin() or atendente_id = app_private.usuario_atual())
  with check (app_private.is_admin() or atendente_id = app_private.usuario_atual());
revoke all on public.portabilidades from anon;
revoke delete, truncate on public.portabilidades from authenticated;

-- histórico: leitura acompanha a portabilidade
create policy pf_hist_select on public.historico_status for select to authenticated
  using (exists (select 1 from public.portabilidades p where p.id = portabilidade_id));
revoke all on public.historico_status from anon;
revoke insert, update, delete, truncate on public.historico_status from authenticated;

-- parceiros: só admin
create policy pf_linhas_admin on public.linhas_parceiros for all to authenticated
  using (app_private.is_admin()) with check (app_private.is_admin());
create policy pf_parceiros_admin on public.parceiros_telefonia for all to authenticated
  using (app_private.is_admin()) with check (app_private.is_admin());
revoke all on public.linhas_parceiros, public.parceiros_telefonia from anon;

-- arquivos: privados; atendente envia/lê na própria pasta (<usuarios.id>/...), admin lê tudo
update storage.buckets set public = false where id in ('faturas-portabilidade','termos-portabilidade');
create policy pf_arq_select on storage.objects for select to authenticated
  using (bucket_id in ('faturas-portabilidade','termos-portabilidade')
         and (app_private.is_admin() or split_part(name,'/',1) = app_private.usuario_atual()::text));
create policy pf_arq_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('faturas-portabilidade','termos-portabilidade')
              and split_part(name,'/',1) = app_private.usuario_atual()::text);
commit;
