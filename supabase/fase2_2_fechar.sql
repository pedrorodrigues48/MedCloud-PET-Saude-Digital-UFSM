-- MedCloud - Segurança do banco, FASE 2, passo 2 de 2: FECHAR
-- Pré-requisitos (ver docs/SEGURANCA-BANCO.md):
--   * fase2_1_preparar.sql aplicado;
--   * portal novo publicado, com SUPABASE_SECRET_KEY configurada na Vercel e /api/laudo-link funcionando;
--   * app novo (código de 28 caracteres) distribuído e os pacientes já atualizados.
--
-- Depois deste arquivo:
--   * ninguém lê a tabela exames com a chave publicável; o app lê só por exames_do_paciente(codigo);
--   * o bucket laudos fica PRIVADO; PDF só abre por link assinado de 5 minutos, gerado pela API;
--   * url_laudo deixa de guardar URL pública e passa a guardar só o caminho no bucket;
--   * usuário e senha do PACS somem dos exames antigos;
--   * o banco recusa exame enviado para ID antigo de 6 dígitos;
--   * o app ANTIGO para de mostrar exames e de abrir PDFs que não baixou antes.
--
-- Rodar no SQL Editor do Supabase. Tudo numa transação: ou aplica tudo, ou nada.
-- Para desfazer: supabase/fase2_desfazer.sql.

begin;

-- 0) O passo 1 precisa estar aplicado.
do $$
begin
  if to_regprocedure('public.exames_do_paciente(text)') is null then
    raise exception 'Aplique antes supabase/fase2_1_preparar.sql.';
  end if;
end
$$;

-- 1) Fecha a leitura direta da tabela.
drop policy if exists "leitura antiga so id de 6 digitos" on public.exames;
drop policy if exists "Enable select for anon" on public.exames;
drop policy if exists "Permitir leitura pública anon" on public.exames;
revoke select on public.exames from anon;

-- O Realtime não entrega mais nada para anon; tira a tabela da publicação, se estiver nela.
do $$
begin
  if exists (select 1 from pg_publication_tables
              where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'exames')
     and not exists (select 1 from pg_publication where pubname = 'supabase_realtime' and puballtables) then
    execute 'alter publication supabase_realtime drop table public.exames';
  end if;
end
$$;

-- 2) Bucket privado.
update storage.buckets set public = false where id = 'laudos';

-- 3) url_laudo: de URL pública para caminho no bucket.
update public.exames
   set url_laudo = medcloud.caminho_laudo(url_laudo)
 where url_laudo ~ '^https?://';

-- 4) Apaga de novo usuário e senha do PACS (o passo 1 já fez; aqui pega o que chegou depois).
do $$
declare
  v_tipo text;
begin
  select format_type(a.atttypid, a.atttypmod) into v_tipo
    from pg_attribute a
   where a.attrelid = 'public.exames'::regclass and a.attname = 'dados_estruturados' and not a.attisdropped;
  if v_tipo is null then
    raise exception 'Coluna public.exames.dados_estruturados não encontrada.';
  end if;
  execute format(
    'update public.exames
        set dados_estruturados = medcloud.sem_senha_pacs(dados_estruturados::jsonb)::text::%s
      where dados_estruturados is not null
        and dados_estruturados::jsonb is distinct from medcloud.sem_senha_pacs(dados_estruturados::jsonb)',
    v_tipo);
end
$$;

-- 5) A partir de agora só aceita o código novo.
update medcloud.config set valor = true where chave = 'exige_codigo_novo';

-- 6) Confere que não sobrou nenhuma leitura pública.
do $$
declare
  v_nomes text;
begin
  select string_agg(policyname, ', ') into v_nomes
    from pg_policies
   where schemaname = 'public' and tablename = 'exames'
     and cmd in ('SELECT', 'ALL')
     and roles && array['anon', 'authenticated', 'public']::name[];
  if v_nomes is not null then
    raise exception 'Ainda há regra de leitura pública em exames: %.', v_nomes;
  end if;

  select string_agg(policyname, ', ') into v_nomes
    from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and cmd in ('SELECT', 'ALL')
     and roles && array['anon', 'authenticated', 'public']::name[];
  if v_nomes is not null then
    raise exception 'Ainda há regra de leitura pública no storage: %.', v_nomes;
  end if;

  if exists (select 1 from storage.buckets where id = 'laudos' and public) then
    raise exception 'O bucket laudos continua público.';
  end if;
end
$$;

commit;

-- Conferência depois de aplicar:
--   select count(*) from public.exames where url_laudo ~ '^https?://';            -- deve ser 0
--   select count(*) from public.exames where dados_estruturados::text ~ '"senha"'; -- deve ser 0
--   -- caminhos que não existem no bucket (laudo antigo com nome diferente); devem ser poucos ou nenhum:
--   select e.id, e.url_laudo from public.exames e
--    where e.url_laudo is not null
--      and not exists (select 1 from storage.objects o where o.bucket_id = 'laudos' and o.name = e.url_laudo);
