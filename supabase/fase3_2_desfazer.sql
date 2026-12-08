-- MedCloud - desfaz supabase/fase3_2_contas_e_compartilhamento.sql
--
-- Tira as funções novas (o app com conta para de sincronizar e de compartilhar) e apaga os
-- compartilhamentos, que só valem 30 minutos, e o registro deles (criado/aberto/encerrado).
-- O app 2.0.0 continua igual.
--
-- FICAM, de propósito:
--   * public.contas_paciente (ligação conta -> código): sem ela, quem trocar de celular perde o
--     código. Ninguém escreve nela sem as funções; o dono continua lendo só a própria linha;
--   * medcloud.arquivos_para_apagar e as funções arquivos_para_apagar/arquivos_apagados: arquivos
--     que ainda precisam ser apagados do storage (a API continua esvaziando a fila);
--   * medcloud.codigos_aposentados: códigos que não podem voltar a ser ligados;
--   * o bucket compartilhamentos (o banco não apaga arquivo do storage). Esvazie pelo painel
--     (Storage > compartilhamentos) e apague o bucket, se quiser.
-- Para apagar também a ligação das contas (perde a recuperação do código), descomente o fim.

begin;

drop function if exists public.vincular_codigo(text);
drop function if exists public.trocar_meu_codigo(text);
drop function if exists public.meus_exames_pendentes();
drop function if exists public.liberar_meu_laudo(text);
drop function if exists public.confirmar_recebimento(text[]);
drop function if exists public.criar_compartilhamento(text);
drop function if exists public.encerrar_compartilhamento(uuid);
drop function if exists public.meus_compartilhamentos();
drop function if exists public.apagar_minha_conta();
drop function if exists public.abrir_compartilhamento(text, text);
drop function if exists public.limpar_expirados();

-- Os arquivos cifrados dos compartilhamentos ainda abertos vão para a fila.
do $$
begin
  if to_regclass('medcloud.compartilhamentos') is not null then
    insert into medcloud.arquivos_para_apagar (bucket, caminho)
    select 'compartilhamentos', c.caminho from medcloud.compartilhamentos c
    on conflict (bucket, caminho) do nothing;
  end if;
end
$$;

drop table if exists medcloud.compartilhamentos;  -- leva o gatilho junto
drop table if exists medcloud.eventos_compartilhamento;
drop table if exists medcloud.tentativas_compartilhamento;

drop function if exists medcloud.meu_paciente_hash();
drop function if exists medcloud.agendar_apagar(text, text);
drop function if exists medcloud.exige_paciente_logado();
drop function if exists medcloud.compartilhamento_apagado();
drop function if exists medcloud.codigo_aposentado(text);

commit;

-- Para apagar também a ligação conta -> código:
-- begin;
-- drop table if exists public.contas_paciente;
-- commit;
