-- Desfaz a FASE 1, recriando regras equivalentes às de 01/12/2026.
-- As definições exatas originais ficam salvas no PR que aplicar a fase 1.
-- Use só se algo parar de funcionar depois de aplicar fase1_so_laboratorio_envia.sql.
-- Atenção: isso reabre o banco para qualquer pessoa enviar, alterar e apagar.

begin;

drop policy if exists "laboratorio insere exames" on public.exames;
drop policy if exists "laboratorio envia laudos" on storage.objects;

create policy "Permitir inserção pública do portal" on public.exames
  for insert to anon with check (true);

create policy "PermitirUploadPublico" on storage.objects
  for insert to public with check (bucket_id = 'laudos');
create policy "Liberar Geral 1goc2i0_2" on storage.objects
  for update to public using (bucket_id = 'laudos');
create policy "Liberar Geral 1goc2i0_3" on storage.objects
  for delete to public using (bucket_id = 'laudos');

update storage.buckets
   set file_size_limit = null,
       allowed_mime_types = null
 where id = 'laudos';

commit;
