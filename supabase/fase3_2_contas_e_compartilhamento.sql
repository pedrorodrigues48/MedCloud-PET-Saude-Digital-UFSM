-- MedCloud - FASE 3, passo 2: conta do paciente, caixa de exames e compartilhamento com o médico
--
-- Regra (LGPD, decisão de 08/12/2026): o servidor NÃO guarda exames. Ele só os segura em trânsito:
--   (a) exame do laboratório fica até o app do paciente baixar e confirmar (aí a linha e o PDF são
--       apagados), com limite de 30 dias para exame de código ligado a uma conta (o limite para
--       quem ainda usa o app 2.0.0, sem conta, liga junto com o fechamento do app antigo);
--   (b) compartilhamento com o médico existe só por 30 minutos.
-- Os exames ficam no celular do paciente e no Google Drive dele.
--
-- O que este arquivo cria:
--   * public.contas_paciente: conta (Supabase Auth) -> código do paciente. Só o dono lê a linha.
--     Ao trocar de celular, entrar na conta devolve o código;
--   * funções para o paciente logado: ligar o código à conta, trocar o código, listar os exames
--     pendentes, pedir o PDF, confirmar o recebimento, apagar a conta;
--   * compartilhamento com o médico: o app cifra os exames no celular (AES-GCM, chave tirada de um
--     código curto que só o paciente e o médico veem). O banco guarda só o SHA-256 do identificador
--     de busca, o caminho do arquivo cifrado e a validade. Cada abertura fica registrada;
--   * fila de arquivos para apagar (o banco não apaga arquivo do storage; a API apaga com a chave
--     secreta) e a limpeza diária (limpar_expirados), chamada pela API.
--
-- Por que o código fica em texto (e não cifrado) em contas_paciente:
--   * a conta precisa devolver o código num celular novo, então ele tem de ser recuperável; um hash
--     não serve;
--   * cifrar dentro do próprio banco (chave no banco) não protege de quem lê o banco, e quem lê o
--     banco já vê os exames pendentes, que estão ao lado. Cifrar com uma chave fora do banco
--     (variável da Vercel) cria mais um segredo para a equipe manter; se ele se perder, ninguém
--     recupera o código;
--   * o que isso expõe a quem lê o banco (chave secreta, SQL Editor, backup): a ligação e-mail ->
--     código -> exames pendentes, ou seja, deixa de ser pseudônimo. Está no aviso de privacidade;
--   * o que limita o estrago: só o dono lê a linha (RLS); o servidor só tem exames em trânsito
--     (máx. 30 dias); o backup semanal é cifrado (age); trocar_meu_codigo() troca um código vazado;
--     e, quando o app 2.0.0 sair de uso, fechar exames_do_paciente(codigo) para anon faz do código
--     só um endereço (ver docs/SEGURANCA-BANCO.md).
--
-- Não muda nada para o app 2.0.0 (sem conta): exames_do_paciente(codigo) e liberar_laudo seguem iguais,
-- e os exames de código sem conta não entram no limite de 30 dias (ver medcloud.config).
-- Pré-requisitos: fase2_1_preparar.sql e fase3_1_papel_laboratorio.sql aplicados.
-- Rodar no SQL Editor do Supabase. Tudo numa transação: ou aplica tudo, ou nada.
-- Para desfazer: supabase/fase3_2_desfazer.sql

begin;

do $$
begin
  if to_regprocedure('medcloud.hash_codigo(text)') is null then
    raise exception 'Aplique antes supabase/fase2_1_preparar.sql.';
  end if;
  if not exists (select 1 from pg_policies
                  where schemaname = 'public' and tablename = 'exames'
                    and policyname = 'laboratorio insere exames' and with_check ~ 'laboratorio') then
    raise exception 'Aplique antes supabase/fase3_1_papel_laboratorio.sql.';
  end if;
end
$$;

-- 1) Conta do paciente -------------------------------------------------------------------------

create table if not exists public.contas_paciente (
  usuario_id uuid primary key references auth.users (id) on delete cascade,
  codigo text not null check (codigo ~ '^[0-9A-HJKMNP-TV-Z]{28}$'),
  paciente_hash text generated always as (medcloud.hash_codigo(codigo)) stored unique,
  criado_em timestamptz not null default now()
);
comment on table public.contas_paciente is
  'Conta do paciente -> código. Só o dono lê (RLS); escrita só pelas funções vincular_codigo e trocar_meu_codigo.';

alter table public.contas_paciente enable row level security;
drop policy if exists "paciente le a propria conta" on public.contas_paciente;
create policy "paciente le a propria conta"
  on public.contas_paciente
  for select
  to authenticated
  using (usuario_id = (select auth.uid()));

-- O Supabase concede tudo em public a anon/authenticated; aqui fica só a leitura da própria linha.
revoke all on public.contas_paciente from public, anon, authenticated;
grant select on public.contas_paciente to authenticated;

-- 2) Tabelas internas (schema medcloud, fora da API) ------------------------------------------

-- Arquivos que a API precisa apagar do storage (o banco não apaga arquivo; a API usa a chave secreta).
create table if not exists medcloud.arquivos_para_apagar (
  id bigint generated always as identity primary key,
  bucket text not null check (bucket in ('laudos', 'compartilhamentos')),
  caminho text not null,
  desde timestamptz not null default now(),
  unique (bucket, caminho)
);

create table if not exists medcloud.compartilhamentos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users (id) on delete cascade,
  busca_hash text not null,                 -- SHA-256 do identificador de busca (nunca o código)
  caminho text not null unique,             -- arquivo cifrado no bucket compartilhamentos
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  leituras integer not null default 0
);
-- Sem "unique" de propósito: um erro de chave duplicada contaria a quem tenta que o código existe.
create index if not exists compartilhamentos_busca_idx on medcloud.compartilhamentos (busca_hash);
create index if not exists compartilhamentos_usuario_idx on medcloud.compartilhamentos (usuario_id);
create index if not exists compartilhamentos_expira_idx on medcloud.compartilhamentos (expira_em);

-- Registro (LGPD): quando cada compartilhamento foi criado, aberto e encerrado. O paciente vê o dele.
create table if not exists medcloud.eventos_compartilhamento (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  compartilhamento_id uuid not null,
  evento text not null check (evento in ('criado', 'aberto', 'encerrado')),
  em timestamptz not null default now()
);
create index if not exists eventos_compartilhamento_usuario_idx on medcloud.eventos_compartilhamento (usuario_id, em);
create index if not exists eventos_compartilhamento_em_idx on medcloud.eventos_compartilhamento (em);

-- Tentativas erradas de abrir compartilhamento, por origem (hash do IP, feito pela API). Guardado 1 dia.
create table if not exists medcloud.tentativas_compartilhamento (
  origem text not null,
  em timestamptz not null default now()
);
create index if not exists tentativas_compartilhamento_idx on medcloud.tentativas_compartilhamento (origem, em);
create index if not exists tentativas_compartilhamento_em_idx on medcloud.tentativas_compartilhamento (em);

-- Códigos que saíram de uma conta (trocados ou de conta apagada). Ninguém liga de novo: o
-- laboratório ainda pode mandar exame para eles, e quem soubesse o código receberia.
create table if not exists medcloud.codigos_aposentados (
  paciente_hash text primary key,
  desde timestamptz not null default now()
);

-- Para a limpeza e para apagar a conta.
create index if not exists acessos_laudo_paciente_hash_idx on medcloud.acessos_laudo (paciente_hash);
create index if not exists exames_codigo_novo_criado_idx on public.exames (created_at) where paciente_hash is not null;

-- Limite de 30 dias também para exame de código SEM conta (app 2.0.0). Desligado até o app antigo
-- sair de uso: quem usa o 2.0.0 lê os exames do servidor e nunca confirma o recebimento.
insert into medcloud.config (chave, valor) values ('limite_30_dias_sem_conta', false)
  on conflict (chave) do nothing;

alter table medcloud.arquivos_para_apagar enable row level security;
alter table medcloud.compartilhamentos enable row level security;
alter table medcloud.eventos_compartilhamento enable row level security;
alter table medcloud.tentativas_compartilhamento enable row level security;
alter table medcloud.codigos_aposentados enable row level security;

-- 3) Bucket privado para os pacotes cifrados. Sem regra de storage: só links assinados pela API.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('compartilhamentos', 'compartilhamentos', false, 20971520, array['application/octet-stream'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 4) Funções internas ------------------------------------------------------------------------

-- Hash do código da conta de quem está logado (null se não tem conta).
create or replace function medcloud.meu_paciente_hash()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.paciente_hash from public.contas_paciente c where c.usuario_id = (select auth.uid())
$$;

create or replace function medcloud.agendar_apagar(p_bucket text, p_caminho text)
returns bigint
language sql
volatile
set search_path = ''
as $$
  insert into medcloud.arquivos_para_apagar (bucket, caminho)
  select p_bucket, p_caminho
   where coalesce(p_caminho, '') <> ''
  on conflict (bucket, caminho) do update set desde = medcloud.arquivos_para_apagar.desde
  returning id
$$;

create or replace function medcloud.exige_paciente_logado()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_usuario uuid := (select auth.uid());
begin
  if v_usuario is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'nao_logado';
  end if;
  if ((select auth.jwt()) -> 'app_metadata' ->> 'papel') = 'laboratorio' then
    raise exception 'conta_de_laboratorio';
  end if;
  return v_usuario;
end
$$;

-- Qualquer compartilhamento apagado (encerrado, vencido, conta apagada, login apagado no painel)
-- manda o arquivo cifrado para a fila.
create or replace function medcloud.compartilhamento_apagado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform medcloud.agendar_apagar('compartilhamentos', old.caminho);
  return old;
end
$$;

drop trigger if exists compartilhamento_apagado on medcloud.compartilhamentos;
create trigger compartilhamento_apagado
  before delete on medcloud.compartilhamentos
  for each row execute function medcloud.compartilhamento_apagado();

create or replace function medcloud.codigo_aposentado(p_codigo_normalizado text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from medcloud.codigos_aposentados a
                  where a.paciente_hash = medcloud.hash_codigo(p_codigo_normalizado))
$$;

-- 5) Funções do paciente logado (chave publicável + login) ---------------------------------------

-- Liga um código à conta. Se a conta já tem código, devolve o dela (o app passa a usar esse).
-- Código já ligado a outra conta: erro codigo_ja_vinculado (o app gera um código novo).
create or replace function public.vincular_codigo(p_codigo text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := medcloud.exige_paciente_logado();
  v_codigo text := medcloud.normalizar_codigo(p_codigo);
  v_atual text;
begin
  select c.codigo into v_atual from public.contas_paciente c where c.usuario_id = v_usuario;
  if v_atual is not null then
    return v_atual;
  end if;
  if v_codigo is null then
    raise exception 'codigo_invalido';
  end if;
  if medcloud.codigo_aposentado(v_codigo) then
    raise exception 'codigo_ja_vinculado';
  end if;
  begin
    insert into public.contas_paciente (usuario_id, codigo) values (v_usuario, v_codigo);
  exception when unique_violation then
    -- Duas chamadas ao mesmo tempo da mesma conta: a outra já ligou.
    select c.codigo into v_atual from public.contas_paciente c where c.usuario_id = v_usuario;
    if v_atual is not null then
      return v_atual;
    end if;
    raise exception 'codigo_ja_vinculado';
  end;
  return v_codigo;
end
$$;

-- Troca o código da conta (ex.: o código vazou). Os exames pendentes passam para o código novo.
create or replace function public.trocar_meu_codigo(p_novo text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := medcloud.exige_paciente_logado();
  v_novo text := medcloud.normalizar_codigo(p_novo);
  v_hash_antigo text;
begin
  if v_novo is null then
    raise exception 'codigo_invalido';
  end if;
  select c.paciente_hash into v_hash_antigo from public.contas_paciente c where c.usuario_id = v_usuario for update;
  if v_hash_antigo is null then
    raise exception 'sem_conta';
  end if;
  if medcloud.codigo_aposentado(v_novo)
     or exists (select 1 from public.exames e where e.paciente_hash = medcloud.hash_codigo(v_novo)) then
    raise exception 'codigo_ja_vinculado';
  end if;
  begin
    update public.contas_paciente set codigo = v_novo where usuario_id = v_usuario;
  exception when unique_violation then
    raise exception 'codigo_ja_vinculado';
  end;
  update public.exames set paciente_hash = medcloud.hash_codigo(v_novo) where paciente_hash = v_hash_antigo;
  insert into medcloud.codigos_aposentados (paciente_hash) values (v_hash_antigo) on conflict do nothing;
  return v_novo;
end
$$;

-- Exames que chegaram para o código da conta e ainda não foram confirmados.
create or replace function public.meus_exames_pendentes()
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
   where e.paciente_hash = medcloud.meu_paciente_hash()
   order by e.created_at desc
   limit 500
$$;

-- Caminho do PDF de um exame pendente da conta (a API assina com validade curta). Registra o acesso.
create or replace function public.liberar_meu_laudo(p_exame_id text)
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
  perform medcloud.exige_paciente_logado();
  v_hash := medcloud.meu_paciente_hash();
  if v_hash is null or p_exame_id is null then
    return null;
  end if;
  select medcloud.caminho_laudo(e.url_laudo::text) into v_caminho
    from public.exames e
   where e.paciente_hash = v_hash and e.id::text = p_exame_id
   limit 1;
  if v_caminho is null then
    return null;
  end if;
  insert into medcloud.acessos_laudo (exame_id, paciente_hash) values (p_exame_id, v_hash);
  return v_caminho;
end
$$;

-- O app já salvou os exames no celular: apaga as linhas e põe os PDFs na fila para a API apagar.
-- Devolve os itens da fila, para a API apagar na hora (o que sobrar, a limpeza diária apaga).
create or replace function public.confirmar_recebimento(p_exame_ids text[])
returns table (fila_id bigint, bucket text, caminho text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_hash text;
  v_caminho text;
  v_fila bigint;
begin
  perform medcloud.exige_paciente_logado();
  v_hash := medcloud.meu_paciente_hash();
  if v_hash is null then
    raise exception 'sem_conta';
  end if;
  if coalesce(cardinality(p_exame_ids), 0) > 200 then
    raise exception 'muitos_exames';
  end if;

  for v_caminho in
    delete from public.exames e
     where e.paciente_hash = v_hash and e.id::text = any (p_exame_ids)
    returning medcloud.caminho_laudo(e.url_laudo::text)
  loop
    if v_caminho is not null then
      v_fila := medcloud.agendar_apagar('laudos', v_caminho);
      return query select v_fila, 'laudos'::text, v_caminho;
    end if;
  end loop;
end
$$;

-- Cria um compartilhamento de 30 minutos. p_busca: identificador de busca (64 hex) que o app tira
-- do código curto; o banco guarda só o SHA-256 dele. A API cria o link de envio do arquivo cifrado.
create or replace function public.criar_compartilhamento(p_busca text)
returns table (id uuid, caminho text, expira_em timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_usuario uuid := medcloud.exige_paciente_logado();
  v_id uuid := gen_random_uuid();
  v_caminho text := gen_random_uuid()::text || '.bin';
  v_expira timestamptz := now() + interval '30 minutes';
begin
  -- Trava a linha da conta: duas chamadas ao mesmo tempo não passam juntas do limite.
  perform 1 from public.contas_paciente c where c.usuario_id = v_usuario for update;
  if not found then
    raise exception 'sem_conta';
  end if;
  if p_busca is null or p_busca !~ '^[0-9a-f]{64}$' then
    raise exception 'busca_invalida';
  end if;
  if (select count(*) from medcloud.compartilhamentos c
       where c.usuario_id = v_usuario and c.expira_em > now()) >= 3
     or (select count(*) from medcloud.eventos_compartilhamento ev
          where ev.usuario_id = v_usuario and ev.evento = 'criado' and ev.em > now() - interval '1 day') >= 20 then
    raise exception 'limite_compartilhamentos';
  end if;

  insert into medcloud.compartilhamentos (id, usuario_id, busca_hash, caminho, expira_em)
  values (v_id, v_usuario, medcloud.hash_codigo(p_busca), v_caminho, v_expira);
  insert into medcloud.eventos_compartilhamento (usuario_id, compartilhamento_id, evento)
  values (v_usuario, v_id, 'criado');

  return query select v_id, v_caminho, v_expira;
end
$$;

-- O paciente encerra antes da hora. Devolve o arquivo cifrado para a API apagar.
create or replace function public.encerrar_compartilhamento(p_id uuid)
returns table (fila_id bigint, bucket text, caminho text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_usuario uuid := medcloud.exige_paciente_logado();
  v_caminho text;
begin
  delete from medcloud.compartilhamentos c
   where c.id = p_id and c.usuario_id = v_usuario
  returning c.caminho into v_caminho;
  if v_caminho is null then
    return;
  end if;
  insert into medcloud.eventos_compartilhamento (usuario_id, compartilhamento_id, evento)
  values (v_usuario, p_id, 'encerrado');
  -- O gatilho compartilhamento_apagado já pôs o arquivo na fila.
  return query select a.id, a.bucket, a.caminho
                 from medcloud.arquivos_para_apagar a
                where a.bucket = 'compartilhamentos' and a.caminho = v_caminho;
end
$$;

-- Compartilhamentos ativos e histórico (180 dias) do paciente: quando criou, quando o médico abriu.
create or replace function public.meus_compartilhamentos()
returns table (compartilhamento_id uuid, evento text, em timestamptz, expira_em timestamptz, ativo boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select ev.compartilhamento_id, ev.evento, ev.em, c.expira_em, coalesce(c.expira_em > now(), false)
    from medcloud.eventos_compartilhamento ev
    left join medcloud.compartilhamentos c on c.id = ev.compartilhamento_id
   where ev.usuario_id = (select auth.uid())
   order by ev.em desc
   limit 200
$$;

-- Apaga tudo do paciente no servidor: exames pendentes, compartilhamentos, registro e a ligação
-- do código. Devolve o id do usuário para a API apagar o login (Authentication) com a chave secreta.
create or replace function public.apagar_minha_conta()
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := medcloud.exige_paciente_logado();
  v_hash text := medcloud.meu_paciente_hash();
  v_caminho text;
begin
  if v_hash is not null then
    for v_caminho in
      delete from public.exames e where e.paciente_hash = v_hash
      returning medcloud.caminho_laudo(e.url_laudo::text)
    loop
      perform medcloud.agendar_apagar('laudos', v_caminho);
    end loop;
    delete from medcloud.acessos_laudo a where a.paciente_hash = v_hash;
    insert into medcloud.codigos_aposentados (paciente_hash) values (v_hash) on conflict do nothing;
  end if;
  delete from medcloud.compartilhamentos c where c.usuario_id = v_usuario;  -- o gatilho põe na fila
  delete from medcloud.eventos_compartilhamento ev where ev.usuario_id = v_usuario;
  delete from public.contas_paciente c where c.usuario_id = v_usuario;
  return v_usuario;
end
$$;

-- 6) Funções só da API (chave secreta) ----------------------------------------------------------

-- O médico abre um compartilhamento. p_origem: hash do IP feito pela API (limite de tentativas).
-- situacao: 'ok', 'nao_encontrado' (não existe, expirou ou passou do limite de leituras) ou 'bloqueado'.
create or replace function public.abrir_compartilhamento(p_busca text, p_origem text)
returns table (situacao text, caminho text, expira_em timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_origem text := left(coalesce(p_origem, ''), 128);
  v_comp medcloud.compartilhamentos%rowtype;
begin
  if length(v_origem) < 8 then
    raise exception 'origem_invalida';  -- a API sempre manda; vazio juntaria todo mundo num balde só
  end if;
  -- Uma tentativa por vez de cada origem: rajadas paralelas não passam do limite.
  perform pg_advisory_xact_lock(hashtextextended('medcloud.abrir:' || v_origem, 0));

  if (select count(*) from medcloud.tentativas_compartilhamento t
       where t.origem = v_origem and t.em > now() - interval '15 minutes') >= 20 then
    return query select 'bloqueado'::text, null::text, null::timestamptz;
    return;
  end if;

  if p_busca ~ '^[0-9a-f]{64}$' then
    update medcloud.compartilhamentos c
       set leituras = c.leituras + 1
     where c.id = (select c2.id from medcloud.compartilhamentos c2
                    where c2.busca_hash = medcloud.hash_codigo(p_busca) and c2.expira_em > now() and c2.leituras < 50
                    order by c2.criado_em
                    limit 1)
    returning * into v_comp;
  end if;

  if v_comp.id is null then
    insert into medcloud.tentativas_compartilhamento (origem) values (v_origem);
    return query select 'nao_encontrado'::text, null::text, null::timestamptz;
    return;
  end if;

  insert into medcloud.eventos_compartilhamento (usuario_id, compartilhamento_id, evento)
  values (v_comp.usuario_id, v_comp.id, 'aberto');
  return query select 'ok'::text, v_comp.caminho, v_comp.expira_em;
end
$$;

-- Limpeza diária (cron da Vercel -> API). Põe os arquivos na fila e apaga as linhas vencidas.
create or replace function public.limpar_expirados()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_caminho text;
  v_compartilhamentos integer := 0;
  v_exames integer := 0;
begin
  with vencidos as (
    delete from medcloud.compartilhamentos c where c.expira_em <= now() returning 1  -- o gatilho põe na fila
  )
  select count(*) into v_compartilhamentos from vencidos;

  -- Limite de 30 dias para exame de código ligado a uma conta (ou aposentado). Código sem conta
  -- (app 2.0.0) só quando medcloud.config 'limite_30_dias_sem_conta' for ligado. ID antigo: fica.
  -- Sem data (created_at nulo): fica, para não apagar o que não se sabe quando chegou.
  for v_caminho in
    delete from public.exames e
     where e.paciente_hash is not null
       and e.created_at::timestamptz < now() - interval '30 days'
       and (exists (select 1 from public.contas_paciente c where c.paciente_hash = e.paciente_hash)
            or exists (select 1 from medcloud.codigos_aposentados a where a.paciente_hash = e.paciente_hash)
            or coalesce((select cf.valor from medcloud.config cf where cf.chave = 'limite_30_dias_sem_conta'), false))
    returning medcloud.caminho_laudo(e.url_laudo::text)
  loop
    perform medcloud.agendar_apagar('laudos', v_caminho);
    v_exames := v_exames + 1;
  end loop;

  delete from medcloud.tentativas_compartilhamento t where t.em < now() - interval '1 day';
  delete from medcloud.eventos_compartilhamento ev where ev.em < now() - interval '180 days';
  delete from medcloud.acessos_laudo a where a.aberto_em < now() - interval '180 days';

  return jsonb_build_object(
    'compartilhamentos', v_compartilhamentos,
    'exames', v_exames,
    'fila', (select count(*) from medcloud.arquivos_para_apagar));
end
$$;

-- Fila: a API pega até p_limite arquivos, apaga do storage e avisa com arquivos_apagados.
create or replace function public.arquivos_para_apagar(p_limite integer default 100)
returns table (fila_id bigint, bucket text, caminho text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.bucket, a.caminho
    from medcloud.arquivos_para_apagar a
   order by a.id
   limit least(greatest(coalesce(p_limite, 100), 1), 1000)
$$;

create or replace function public.arquivos_apagados(p_fila_ids bigint[])
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with apagados as (
    delete from medcloud.arquivos_para_apagar a where a.id = any (p_fila_ids) returning 1
  )
  select count(*)::integer from apagados
$$;

-- 7) Permissões: o Postgres dá EXECUTE a todos por padrão; aqui fica só o necessário.
revoke all on all functions in schema medcloud from public, anon, authenticated;
revoke all on all tables in schema medcloud from public, anon, authenticated;

do $$
declare
  v_funcao text;
begin
  foreach v_funcao in array array[
    'public.vincular_codigo(text)', 'public.trocar_meu_codigo(text)', 'public.meus_exames_pendentes()',
    'public.liberar_meu_laudo(text)', 'public.confirmar_recebimento(text[])',
    'public.criar_compartilhamento(text)', 'public.encerrar_compartilhamento(uuid)',
    'public.meus_compartilhamentos()', 'public.apagar_minha_conta()',
    'public.abrir_compartilhamento(text, text)', 'public.limpar_expirados()',
    'public.arquivos_para_apagar(integer)', 'public.arquivos_apagados(bigint[])']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_funcao);
  end loop;

  foreach v_funcao in array array[
    'public.vincular_codigo(text)', 'public.trocar_meu_codigo(text)', 'public.meus_exames_pendentes()',
    'public.liberar_meu_laudo(text)', 'public.confirmar_recebimento(text[])',
    'public.criar_compartilhamento(text)', 'public.encerrar_compartilhamento(uuid)',
    'public.meus_compartilhamentos()', 'public.apagar_minha_conta()']
  loop
    execute format('grant execute on function %s to authenticated', v_funcao);
  end loop;

  foreach v_funcao in array array[
    'public.abrir_compartilhamento(text, text)', 'public.limpar_expirados()',
    'public.arquivos_para_apagar(integer)', 'public.arquivos_apagados(bigint[])']
  loop
    execute format('grant execute on function %s to service_role', v_funcao);
  end loop;
end
$$;

-- 8) Confere que nenhuma regra de storage deixa ler ou gravar no bucket novo de fora.
do $$
declare
  v_nomes text;
begin
  select string_agg(policyname, ', ') into v_nomes
    from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and roles && array['anon', 'authenticated', 'public']::name[]
     and (coalesce(qual, '') || coalesce(with_check, '') ~ 'compartilhamentos'
          or coalesce(qual, '') || coalesce(with_check, '') !~ 'bucket_id');
  if v_nomes is not null then
    raise exception 'Há regra de storage que alcança o bucket compartilhamentos: %. Revise antes de aplicar.', v_nomes;
  end if;
end
$$;

commit;

-- Conferência depois de aplicar:
--   select * from public.meus_exames_pendentes();               -- no SQL Editor (sem login): vazio
--   select id, public, file_size_limit from storage.buckets;    -- compartilhamentos: privado, 20 MB
--   select public.limpar_expirados();                            -- {"exames": 0, ...}
