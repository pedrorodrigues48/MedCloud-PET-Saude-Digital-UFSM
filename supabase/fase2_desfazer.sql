-- Desfaz a FASE 2.
--
-- PARTE A: desfaz o passo 2 (fase2_2_fechar.sql). Volta ao estado logo depois do passo 1:
--   leitura pública só das linhas de ID antigo, bucket público, url_laudo como URL pública,
--   banco aceitando ID antigo. O app novo continua funcionando; o antigo volta a funcionar.
--   Não volta: usuário/senha do PACS apagados (de propósito) e a tabela no Realtime
--   (se precisar: alter publication supabase_realtime add table public.exames;).
--
-- PARTE B (no fim, comentada): desfaz também o passo 1. Só use se o app novo ainda não estiver
--   em uso, porque os exames enviados para código novo ficam sem dono.

begin;

update medcloud.config set valor = false where chave = 'exige_codigo_novo';

grant select on public.exames to anon;
drop policy if exists "leitura antiga so id de 6 digitos" on public.exames;
create policy "leitura antiga so id de 6 digitos"
  on public.exames
  for select
  to anon
  using (paciente_hash is null);

update storage.buckets set public = true where id = 'laudos';

-- Caminho -> URL pública (o app novo aceita os dois formatos).
update public.exames
   set url_laudo = 'https://wkmbkipygdjinlezlftt.supabase.co/storage/v1/object/public/laudos/' || url_laudo
 where url_laudo is not null and url_laudo <> '' and url_laudo !~ '^https?://';

commit;

-- PARTE B: desfaz o passo 1 (fase2_1_preparar.sql). Volta às regras do fim da fase 1.
-- Descomente e rode só se precisar. Se a fase 3.2 foi aplicada, rode antes
-- supabase/fase3_2_desfazer.sql (o "drop schema medcloud cascade" levaria a coluna
-- contas_paciente.paciente_hash, que depende de medcloud.hash_codigo).
--
-- begin;
-- drop policy if exists "leitura antiga so id de 6 digitos" on public.exames;
-- create policy "Permitir leitura pública anon" on public.exames for select to anon using (true);
-- create policy "PermitirLeituraPublica" on storage.objects for select to public using (bucket_id = 'laudos');
-- drop trigger if exists exames_antes_de_gravar on public.exames;
-- drop function if exists public.exames_do_paciente(text);
-- drop function if exists public.liberar_laudo(text, text);
-- drop schema if exists medcloud cascade;
-- -- A coluna paciente_hash fica (apagá-la perderia o dono dos exames de código novo):
-- -- alter table public.exames drop column paciente_hash;
-- commit;
