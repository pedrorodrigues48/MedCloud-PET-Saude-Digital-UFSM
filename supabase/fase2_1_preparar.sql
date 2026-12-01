-- MedCloud - Segurança do banco, FASE 2, passo 1 de 2: PREPARAR
-- Objetivo: deixar pronto o caminho novo (código secreto do paciente, leitura por função,
-- links assinados pela API) e esconder desde já os exames novos. O app antigo (ID de
-- 6 dígitos) continua funcionando. O fechamento é o passo 2 (fase2_2_fechar.sql).
--
-- O que este arquivo faz:
--   * schema "medcloud" (funções e tabelas internas, fora da API do Supabase);
--   * coluna exames.paciente_hash: o banco guarda só o SHA-256 do código do paciente, nunca o código;
--   * gatilho que, a cada INSERT do laboratório, troca o código pelo hash e apaga usuário/senha do PACS;
--   * public.exames_do_paciente(codigo): o app recebe só os exames daquele código;
--   * public.liberar_laudo(codigo, exame_id): só a API (chave secreta, no servidor) chama;
--     confere o dono, registra o acesso e devolve o caminho do PDF para a API assinar;
--   * medcloud.acessos_laudo: registro de cada PDF aberto (base para LGPD/fase 3);
--   * leitura pública de exames passa a mostrar SÓ linhas do ID antigo (paciente_hash nulo);
--   * tira as regras que deixavam qualquer pessoa LISTAR o bucket. O bucket continua público,
--     então os links antigos (/object/public/...) seguem abrindo no app antigo.
--
-- Código do paciente: 28 caracteres em base32 Crockford (140 bits), gerado no app.
--
-- Rodar no SQL Editor do Supabase. Tudo numa transação: ou aplica tudo, ou nada.

begin;

create schema if not exists medcloud;
revoke all on schema medcloud from public;

-- 1) paciente_id precisa ser texto e aceitar nulo (o código novo não fica guardado nele).
do $$
declare
  v_tipo text;
  v_nulo text;
begin
  select data_type, is_nullable
    into v_tipo, v_nulo
    from information_schema.columns
   where table_schema = 'public' and table_name = 'exames' and column_name = 'paciente_id';

  if v_tipo is null then
    raise exception 'Coluna public.exames.paciente_id não encontrada.';
  end if;
  if v_tipo <> 'text' then
    execute 'alter table public.exames alter column paciente_id type text using paciente_id::text';
  end if;
  if v_nulo = 'NO' then
    execute 'alter table public.exames alter column paciente_id drop not null';
  end if;
end
$$;

alter table public.exames add column if not exists paciente_hash text;
create index if not exists exames_paciente_hash_idx on public.exames (paciente_hash);

-- 2) Configuração: o passo 2 liga "exige_codigo_novo" e o banco passa a recusar ID de 6 dígitos.
create table if not exists medcloud.config (
  chave text primary key,
  valor boolean not null
);
alter table medcloud.config enable row level security;
insert into medcloud.config (chave, valor) values ('exige_codigo_novo', false)
  on conflict (chave) do nothing;

-- 3) Funções auxiliares (internas).

-- Mesma regra do app e do portal: maiúsculas, tira hífen/espaço, I e L viram 1, O vira 0.
-- Devolve null se não for um código válido.
create or replace function medcloud.normalizar_codigo(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when v ~ '^[0-9A-HJKMNP-TV-Z]{28}$' then v end
    from (select pg_catalog.translate(
                   pg_catalog.regexp_replace(pg_catalog.upper(coalesce(p, '')), '[^0-9A-Z]', '', 'g'),
                   'ILO', '110') as v) s
$$;

create or replace function medcloud.hash_codigo(p_codigo_normalizado text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_codigo_normalizado, 'UTF8')), 'hex')
$$;

-- url_laudo antigo é a URL pública inteira; o novo é só o caminho no bucket. Devolve sempre o caminho.
create or replace function medcloud.caminho_laudo(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(pg_catalog.split_part(
           pg_catalog.regexp_replace(coalesce(p, ''), '^.*/storage/v1/object/(public|sign|authenticated)/laudos/', ''),
           '?', 1), '')
$$;

-- Guarda só os campos conhecidos de cada item (tipo, nome, valor, uni, ref, url). Assim usuário
-- e senha do PACS (com qualquer nome de campo) nunca ficam no banco; o paciente os encontra no PDF.
-- "url" só fica se for https://.
create or replace function medcloud.sem_senha_pacs(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p is null or pg_catalog.jsonb_typeof(p) <> 'array' then p
    else coalesce(
      (select pg_catalog.jsonb_agg(
                case when pg_catalog.jsonb_typeof(e) = 'object' then
                  coalesce((select pg_catalog.jsonb_object_agg(k, v)
                              from pg_catalog.jsonb_each(e) as c(k, v)
                             where k in ('tipo', 'nome', 'valor', 'uni', 'ref')
                                or (k = 'url' and v #>> '{}' ~* '^https://')), '{}'::jsonb)
                else e end
              order by ord)
         from pg_catalog.jsonb_array_elements(p) with ordinality as t(e, ord)),
      '[]'::jsonb)
  end
$$;

create or replace function medcloud.exige_codigo_novo()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select c.valor from medcloud.config c where c.chave = 'exige_codigo_novo'), false)
$$;

-- 4) Gatilho: o laboratório envia o código em paciente_id; o banco guarda só o hash.
--    SECURITY DEFINER para usar as funções internas sem dar acesso a elas ao laboratório.
create or replace function medcloud.exames_antes_de_gravar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_codigo text;
begin
  new.paciente_hash := null;  -- nunca aceita hash vindo de fora
  if new.paciente_id is not null then
    v_codigo := medcloud.normalizar_codigo(new.paciente_id);
    if v_codigo is not null then
      new.paciente_hash := medcloud.hash_codigo(v_codigo);
      new.paciente_id := null;
      -- Exame do código novo: o PDF tem de ser um caminho do portal novo (UUID), nunca outro laudo.
      if new.url_laudo is not null and new.url_laudo !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' then
        raise exception 'caminho_laudo_invalido';
      end if;
    elsif medcloud.exige_codigo_novo() or new.paciente_id !~ '^\d{5,10}$' then
      raise exception 'codigo_paciente_invalido'
        using hint = 'Use o código do paciente mostrado no app (28 letras e números).';
    end if;
  elsif medcloud.exige_codigo_novo() then
    raise exception 'codigo_paciente_invalido';
  end if;

  if new.dados_estruturados is not null then
    new.dados_estruturados := medcloud.sem_senha_pacs(new.dados_estruturados::jsonb);
  end if;
  return new;
end
$$;

drop trigger if exists exames_antes_de_gravar on public.exames;
create trigger exames_antes_de_gravar
  before insert on public.exames
  for each row execute function medcloud.exames_antes_de_gravar();

-- 5) Registro de PDFs abertos pelo paciente.
create table if not exists medcloud.acessos_laudo (
  id bigint generated always as identity primary key,
  exame_id text not null,
  paciente_hash text not null,
  aberto_em timestamptz not null default now()
);
alter table medcloud.acessos_laudo enable row level security;
create index if not exists acessos_laudo_aberto_em_idx on medcloud.acessos_laudo (aberto_em);

-- 6) Funções chamadas de fora.

-- O app chama com a chave publicável. Código errado ou inválido: lista vazia.
create or replace function public.exames_do_paciente(p_codigo text)
returns table (
  id text,
  categoria text,
  nome_arquivo text,
  dados_estruturados jsonb,
  created_at timestamptz,
  tem_laudo boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id::text,
         e.categoria::text,
         e.nome_arquivo::text,
         medcloud.sem_senha_pacs(e.dados_estruturados::jsonb),
         e.created_at::timestamptz,
         coalesce(e.url_laudo::text, '') <> ''
    from public.exames e
   where e.paciente_hash = medcloud.hash_codigo(medcloud.normalizar_codigo(p_codigo))
   order by e.created_at desc
   limit 500
$$;

-- Só a API do portal chama (chave secreta, que fica no servidor da Vercel). Ela assina o
-- caminho devolvido com validade curta. O storage não tem regra de leitura para anon.
create or replace function public.liberar_laudo(p_codigo text, p_exame_id text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_caminho text;
begin
  v_hash := medcloud.hash_codigo(medcloud.normalizar_codigo(p_codigo));
  if v_hash is null or p_exame_id is null then
    return null;
  end if;

  select medcloud.caminho_laudo(e.url_laudo::text)
    into v_caminho
    from public.exames e
   where e.paciente_hash = v_hash and e.id::text = p_exame_id
   limit 1;

  if v_caminho is null then
    return null;
  end if;

  insert into medcloud.acessos_laudo (exame_id, paciente_hash) values (p_exame_id, v_hash);
  delete from medcloud.acessos_laudo where aberto_em < now() - interval '180 days';

  return v_caminho;
end
$$;

-- 7) Religar exames de um ID antigo (6 dígitos) a um código novo. Só o administrador roda,
--    no SQL Editor, quando o paciente pedir (o app mostra os dois). Sem acesso pela API.
create or replace function medcloud.religar_paciente_legado(p_id_antigo text, p_codigo text)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_hash text;
  v_total integer;
begin
  v_hash := medcloud.hash_codigo(medcloud.normalizar_codigo(p_codigo));
  if v_hash is null then
    raise exception 'Código novo inválido.';
  end if;
  if p_id_antigo is null or p_id_antigo !~ '^\d{5,10}$' then
    raise exception 'ID antigo inválido.';
  end if;
  update public.exames
     set paciente_hash = v_hash, paciente_id = null
   where paciente_id = p_id_antigo and paciente_hash is null;
  get diagnostics v_total = row_count;
  return v_total;
end
$$;

-- 8) Permissões. O Postgres dá EXECUTE a todos por padrão (e o Supabase dá a anon/authenticated
--    em public); aqui fica só o necessário.
revoke all on all functions in schema medcloud from public, anon, authenticated;
revoke all on all tables in schema medcloud from public, anon, authenticated;

revoke all on function public.exames_do_paciente(text) from public, anon, authenticated;
revoke all on function public.liberar_laudo(text, text) from public, anon, authenticated;
grant execute on function public.exames_do_paciente(text) to anon, authenticated;
grant execute on function public.liberar_laudo(text, text) to service_role;

-- 9) Leitura pública de exames: só as linhas do ID antigo, enquanto o app antigo existir.
drop policy if exists "Enable select for anon" on public.exames;
drop policy if exists "Permitir leitura pública anon" on public.exames;
drop policy if exists "leitura antiga so id de 6 digitos" on public.exames;
create policy "leitura antiga so id de 6 digitos"
  on public.exames
  for select
  to anon
  using (paciente_hash is null);

-- 10) Apaga usuário e senha do PACS dos exames antigos já agora: a leitura antiga continua aberta
--     até o passo 2 (não tem volta, de propósito).
do $$
declare
  v_tipo text;
begin
  select pg_catalog.format_type(a.atttypid, a.atttypmod) into v_tipo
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

-- 11) Storage: ninguém de fora lista o bucket. O link público continua abrindo (bucket público),
--     e o caminho novo dos PDFs é aleatório (UUID), então não dá para adivinhar.
drop policy if exists "Liberar Geral 1goc2i0_0" on storage.objects;  -- SELECT
drop policy if exists "PermitirLeituraPublica" on storage.objects;   -- SELECT

-- Confere que não sobrou outra regra de leitura aberta (nome diferente do esperado).
do $$
declare
  v_nomes text;
begin
  select string_agg(policyname, ', ') into v_nomes
    from pg_policies
   where schemaname = 'public' and tablename = 'exames'
     and cmd in ('SELECT', 'ALL')
     and roles && array['anon', 'authenticated', 'public']::name[]
     and policyname <> 'leitura antiga so id de 6 digitos';
  if v_nomes is not null then
    raise exception 'Ainda há regra de leitura pública em exames: %. Revise antes de aplicar.', v_nomes;
  end if;

  select string_agg(policyname, ', ') into v_nomes
    from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and cmd in ('SELECT', 'ALL')
     and roles && array['anon', 'authenticated', 'public']::name[];
  if v_nomes is not null then
    raise exception 'Ainda há regra de leitura pública no storage: %. Revise antes de aplicar.', v_nomes;
  end if;
end
$$;

commit;

-- Conferência depois de aplicar:
--   select * from public.exames_do_paciente('codigo-invalido');     -- deve voltar vazio
--   select policyname, cmd, roles, qual from pg_policies where schemaname = 'public' and tablename = 'exames';
--   select policyname, cmd, roles from pg_policies where schemaname = 'storage' and tablename = 'objects';
-- Para desfazer: ver o fim de supabase/fase2_desfazer.sql.
