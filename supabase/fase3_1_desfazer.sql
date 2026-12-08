-- MedCloud - desfaz supabase/fase3_1_papel_laboratorio.sql
-- Volta à regra da fase 1: qualquer pessoa logada envia exame e PDF.
-- ANTES DE RODAR: desligue *Allow new users to sign up* (Authentication > Providers > Email).
-- Com o cadastro de pacientes aberto, isso deixaria qualquer paciente enviar exame.
-- A marca "papel" nas contas fica (não atrapalha nada).

begin;

drop policy if exists "laboratorio insere exames" on public.exames;
create policy "laboratorio insere exames"
  on public.exames
  for insert
  to authenticated
  with check (true);

drop policy if exists "laboratorio envia laudos" on storage.objects;
create policy "laboratorio envia laudos"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'laudos');

commit;
