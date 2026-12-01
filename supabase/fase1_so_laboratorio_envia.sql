-- MedCloud - Segurança do banco, FASE 1
-- Objetivo: só o laboratório logado envia exames e laudos, e ninguém de fora
-- consegue apagar ou trocar PDF.
--
-- Regras encontradas no projeto em 01/12/2026 (painel do Supabase):
--   public.exames:   "Enable insert for anon", "Permitir inserção pública do portal" (INSERT, anon)
--                    "Enable select for anon", "Permitir leitura pública anon"      (SELECT, anon)
--   storage.objects (bucket laudos, papel public):
--                    "Liberar Geral 1goc2i0_0" SELECT, "_1" INSERT, "_2" UPDATE, "_3" DELETE,
--                    "PermitirLeituraPublica" SELECT, "PermitirUploadPublico" INSERT
--
-- A LEITURA continua aberta nesta fase, porque o app do paciente depende dela.
-- Ela fecha na fase 2 (ver docs/SEGURANCA-BANCO.md).
--
-- Aplicar SÓ DEPOIS que o portal com login de verdade estiver no ar.
-- Rodar no SQL Editor do Supabase. Tudo dentro de uma transação: ou aplica tudo, ou nada.

begin;

-- 1) Tabela de exames: tira o INSERT de qualquer pessoa, dá INSERT só a quem está logado.
drop policy if exists "Enable insert for anon" on public.exames;
drop policy if exists "Permitir inserção pública do portal" on public.exames;

alter table public.exames enable row level security;

create policy "laboratorio insere exames"
  on public.exames
  for insert
  to authenticated
  with check (true);

-- 2) PDFs: tira enviar/alterar/apagar de qualquer pessoa.
drop policy if exists "Liberar Geral 1goc2i0_1" on storage.objects;  -- INSERT
drop policy if exists "Liberar Geral 1goc2i0_2" on storage.objects;  -- UPDATE
drop policy if exists "Liberar Geral 1goc2i0_3" on storage.objects;  -- DELETE
drop policy if exists "PermitirUploadPublico" on storage.objects;    -- INSERT

create policy "laboratorio envia laudos"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'laudos');

-- 3) Só PDF, até 10 MB.
update storage.buckets
   set file_size_limit = 10485760,
       allowed_mime_types = array['application/pdf']
 where id = 'laudos';

commit;

-- Conferência depois de aplicar (deve listar só SELECT para anon/public e INSERT para authenticated):
--   select policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename = 'exames';
--   select policyname, cmd, roles from pg_policies where schemaname = 'storage' and tablename = 'objects';

-- Para desfazer (volta exatamente ao estado de 01/12/2026), ver supabase/fase1_desfazer.sql
