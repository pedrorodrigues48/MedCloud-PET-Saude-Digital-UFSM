# Segurança do banco (Supabase)

Itens S1 a S5 da [auditoria](AUDITORIA.md).

## Como está (lido no painel em 01/12/2026)

- Projeto `wkmbkipygdjinlezlftt`, plano grátis, região **us-east-1 (EUA)**, sem backups.
- Tabela `exames` (7 colunas, quase vazia), RLS ligado, com 2 regras de INSERT e 2 de SELECT para `anon`.
- Bucket `laudos` **público**, sem limite de tamanho nem de tipo.
- 6 regras no armazenamento para qualquer pessoa: ler, enviar, **alterar e apagar** PDFs.
- O projeto já pausou uma vez por falta de uso. O workflow `manter-supabase-ativo.yml` evita isso.

## Fase 1: só o laboratório envia (não quebra o app)

Ordem (importa: aplicar o SQL antes do login faria o portal parar de enviar):

1. **Authentication > URL Configuration**: colocar `https://med-cloud-pet-saude-digital-ufsm.vercel.app`
   em *Site URL*. É para onde o link do convite e do "esqueci minha senha" leva.
2. **Authentication > Users > Invite user**: convidar o e-mail de cada pessoa do laboratório. A pessoa
   recebe um link, cria a própria senha e entra.
3. Publicar o portal com login de verdade (Supabase Auth). Conferir que dá para entrar e enviar.
4. Salvar as definições atuais das regras e rodar
   [`supabase/fase1_so_laboratorio_envia.sql`](../supabase/fase1_so_laboratorio_envia.sql).
   Se algo quebrar: [`supabase/fase1_desfazer.sql`](../supabase/fase1_desfazer.sql).

Resultado: resolve S2, S3 e S10. Ninguém de fora envia exame falso nem apaga ou troca PDF.

## Fase 2: paciente só vê o que é dele (mexe no app)

1. Trocar o ID de 6 dígitos por um código secreto longo, gerado no app e guardado no celular.
2. Fechar o `SELECT` público. O app passa a ler por uma função do banco que exige o código secreto.
3. Bucket `laudos` privado. O app pede um link assinado com validade curta para abrir o PDF.
4. Parar de gravar usuário e senha do PACS em `dados_estruturados`.

Resultado: resolve S1, S4 e S5. Só dá para fazer junto com uma nova versão do app.

## Fase 3: QR code do médico

Com a fase 2 pronta, o app gera um QR com um código temporário (ex.: 30 minutos).
O médico abre uma página só de leitura, e cada acesso fica registrado (LGPD).
