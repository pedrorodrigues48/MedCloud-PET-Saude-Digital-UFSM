-- Depois de desfazer a fase 3.1: volta a regra da fase 1 (qualquer conta logada envia).
begin;
select teste.entrar('authenticated', '00000000-0000-0000-0000-0000000000b1');
insert into public.exames (paciente_id) values ('0123456789ABCDEFGHJKMNPQRSTV');
rollback;
