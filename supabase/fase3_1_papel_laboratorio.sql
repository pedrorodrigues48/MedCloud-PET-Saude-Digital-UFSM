-- MedCloud - FASE 3, passo 1: separar a conta do laboratório da conta do paciente
--
-- Por quê: os pacientes vão criar a própria conta pelo app. Até aqui, qualquer pessoa
-- logada era tratada como laboratório (fase 1: INSERT para "authenticated"). Com cadastro
-- aberto, um paciente conseguiria enviar exame para o código de outra pessoa.
--
-- O que muda:
--   * quem é laboratório fica marcado em auth.users.raw_app_meta_data -> "papel" = "laboratorio".
--     Esse campo vai dentro do login (JWT) e só o administrador muda; o usuário não consegue
--     mexer nele pelo app nem pela API;
--   * enviar exame (public.exames) e PDF (bucket laudos) passa a exigir esse papel.
--
-- ANTES DE RODAR: troque o e-mail de exemplo na lista abaixo pelos e-mails das contas do
-- laboratório (Authentication > Users). Se ficar o exemplo, nada é aplicado.
--
-- Depois de rodar: quem já estava logado no portal precisa sair e entrar de novo.
-- Rodar no SQL Editor do Supabase. Tudo numa transação: ou aplica tudo, ou nada.
-- Para desfazer: supabase/fase3_1_desfazer.sql

begin;

-- 1) Marca as contas do laboratório.
do $$
declare
  v_emails text[] := array['laboratorio@exemplo.com'];  -- TROCAR
  v_marcadas int;
begin
  v_emails := array(select distinct lower(trim(e)) from unnest(v_emails) as e where trim(e) <> '');
  if 'laboratorio@exemplo.com' = any (v_emails) then
    raise exception 'Troque o e-mail de exemplo pelos e-mails do laboratório antes de rodar.';
  end if;

  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"papel": "laboratorio"}'::jsonb
   where lower(email) = any (v_emails);
  get diagnostics v_marcadas = row_count;

  if v_marcadas <> cardinality(v_emails) then
    raise exception 'Achei % de % e-mails em auth.users. Confira a lista.', v_marcadas, cardinality(v_emails);
  end if;
end
$$;

-- 2) Exames: só o laboratório insere.
drop policy if exists "laboratorio insere exames" on public.exames;
create policy "laboratorio insere exames"
  on public.exames
  for insert
  to authenticated
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'papel') = 'laboratorio');

-- 3) PDFs: só o laboratório envia.
drop policy if exists "laboratorio envia laudos" on storage.objects;
create policy "laboratorio envia laudos"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'laudos'
              and ((select auth.jwt()) -> 'app_metadata' ->> 'papel') = 'laboratorio');

-- 4) Confere que não sobrou outra regra de escrita aberta (criada no painel com outro nome, ou da
--    época antes da fase 1). Regras do RLS somam: uma só regra "INSERT para authenticated" que
--    sobrasse deixaria qualquer paciente enviar exame.
do $$
declare
  v_nomes text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.exames'::regclass) then
    raise exception 'RLS desligado em public.exames. Rode antes a fase 1.';
  end if;

  select string_agg(tablename || ': ' || policyname, ', ') into v_nomes
    from pg_policies
   where ((schemaname = 'public' and tablename = 'exames') or (schemaname = 'storage' and tablename = 'objects'))
     and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
     and roles && array['anon', 'authenticated', 'public']::name[]
     and policyname not in ('laboratorio insere exames', 'laboratorio envia laudos')
     -- regras de outros buckets (que citam o bucket e não citam laudos) não importam aqui
     and not (tablename = 'objects'
              and coalesce(qual, '') || coalesce(with_check, '') ~ 'bucket_id'
              and coalesce(qual, '') || coalesce(with_check, '') !~ 'laudos');
  if v_nomes is not null then
    raise exception 'Ainda há regra de escrita aberta: %. Revise antes de aplicar.', v_nomes;
  end if;
end
$$;

commit;

-- Conferência (a última consulta deve listar só as duas regras acima):
--   select email, raw_app_meta_data ->> 'papel' as papel from auth.users order by email;
--   select policyname, cmd, roles, with_check from pg_policies
--    where policyname in ('laboratorio insere exames', 'laboratorio envia laudos');
--   select tablename, policyname, cmd, roles from pg_policies
--    where tablename in ('exames', 'objects') and cmd <> 'SELECT';
--
-- Tirar alguém do laboratório: apagar a marca (raw_app_meta_data - 'papel') E sair a conta em
-- Authentication > Users (ou apagar a conta). O login já emitido vale até expirar (1 hora).
