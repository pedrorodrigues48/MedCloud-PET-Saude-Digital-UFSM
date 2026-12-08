-- Fase 3.1: só conta marcada como laboratório envia exame e PDF.
\set lab '00000000-0000-0000-0000-00000000000a'
\set pac '00000000-0000-0000-0000-0000000000b1'

select teste.igual((select raw_app_meta_data ->> 'papel' from auth.users where email = 'lab@teste.br'),
                   'laboratorio', 'marca do laboratório');
select teste.igual((select raw_app_meta_data ->> 'papel' from auth.users where email = 'paciente1@teste.br'),
                   null::text, 'paciente sem marca');

-- Paciente logado: não insere exame nem PDF.
begin;
select teste.entrar('authenticated', :'pac');
select teste.espera_erro($$insert into public.exames (paciente_id, categoria) values ('0123456789ABCDEFGHJKMNPQRSTV', 'Lab')$$,
                         'row-level security');
select teste.espera_erro($$insert into storage.objects (bucket_id, name) values ('laudos', 'x.pdf')$$,
                         'row-level security');
-- Marca em user_metadata (o usuário consegue mudar) não vale.
select teste.entrar('authenticated', :'pac', '{}');
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000b1","user_metadata":{"papel":"laboratorio"}}', true);
select teste.espera_erro($$insert into public.exames (paciente_id) values ('0123456789ABCDEFGHJKMNPQRSTV')$$,
                         'row-level security');
rollback;

-- Visitante: também não.
begin;
select teste.entrar('anon');
select teste.espera_erro($$insert into public.exames (paciente_id) values ('0123456789ABCDEFGHJKMNPQRSTV')$$,
                         'row-level security');
rollback;

-- Laboratório: insere exame e PDF.
begin;
select teste.entrar('authenticated', :'lab', '{"papel":"laboratorio"}');
insert into public.exames (paciente_id, categoria, url_laudo)
values ('0123456789ABCDEFGHJKMNPQRSTV', 'Lab', '11111111-2222-3333-4444-555555555555.pdf');
insert into storage.objects (bucket_id, name) values ('laudos', '11111111-2222-3333-4444-555555555555.pdf');
rollback;

