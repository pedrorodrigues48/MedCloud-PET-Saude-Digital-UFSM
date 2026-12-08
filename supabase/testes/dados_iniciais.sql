-- Contas e funções de apoio para os testes (só no banco local).
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'lab@teste.br', '{}'),
  ('00000000-0000-0000-0000-0000000000b1', 'paciente1@teste.br', '{}'),
  ('00000000-0000-0000-0000-0000000000b2', 'paciente2@teste.br', '{}');

create schema if not exists teste;
grant usage on schema teste to anon, authenticated, service_role;

-- Entra como alguém, do jeito que o PostgREST faz (vale até o fim da transação).
create or replace function teste.entrar(p_papel text, p_usuario uuid default null, p_app jsonb default '{}')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
                     jsonb_build_object('role', p_papel, 'sub', p_usuario, 'app_metadata', p_app)::text, true);
  execute format('set local role %I', p_papel);
end
$$;

-- Roda um comando e exige que dê erro contendo o trecho.
create or replace function teste.espera_erro(p_sql text, p_trecho text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if position(lower(p_trecho) in lower(sqlerrm)) = 0 then
      raise exception 'Erro diferente do esperado em [%]: % (esperava "%")', p_sql, sqlerrm, p_trecho;
    end if;
    return;
  end;
  raise exception 'Deveria ter dado erro: %', p_sql;
end
$$;

create or replace function teste.igual(p_obtido anyelement, p_esperado anyelement, p_o_que text) returns void
language plpgsql as $$
begin
  if p_obtido is distinct from p_esperado then
    raise exception '%: obtido %, esperado %', p_o_que, p_obtido, p_esperado;
  end if;
end
$$;
grant execute on all functions in schema teste to anon, authenticated, service_role;
