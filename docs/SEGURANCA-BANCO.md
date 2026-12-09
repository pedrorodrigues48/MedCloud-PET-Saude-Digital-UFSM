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

Resolve S1 (leitura de exames de qualquer paciente), S4 (laudo com link público para sempre) e
S5 (senha do PACS no banco). Exige o app novo (versão 2.0.0).

### Como funciona

- **Código do paciente.** O app gera um código secreto de 28 caracteres (base32 Crockford, 140 bits),
  guardado no armazenamento seguro do celular e mostrado como texto e QR code. O laboratório lê o QR
  com o leitor de código de barras (ele "digita" no campo), digita o código ou deixa a API achar
  `Código do paciente: XXXX-...` no PDF. O banco **não guarda o código**: um gatilho troca o que o
  laboratório envia em `paciente_id` pelo SHA-256 (`paciente_hash`).
- **Leitura.** Ninguém lê a tabela `exames` com a chave publicável. O app chama
  `exames_do_paciente(codigo)`, que devolve só as linhas daquele código (código errado: lista vazia).
- **PDFs.** Bucket `laudos` privado, PDFs com nome aleatório (UUID). O app pede a
  `POST /api/laudo-link` (API do portal, na Vercel) um link assinado de 5 minutos. A API usa a chave
  secreta, que fica **só** nas variáveis de ambiente da Vercel: chama `liberar_laudo(codigo, exame_id)`
  (só a chave secreta pode), que confere o dono e registra o acesso em `medcloud.acessos_laudo`.
  Não existe regra de leitura do storage para `anon`: não dá para listar o bucket.
- **PACS.** A API não devolve mais usuário e senha, o portal grava só o endereço do visualizador e o
  gatilho apaga usuário/senha de qualquer exame que chegar. O app avisa que o login está no PDF.
- **Defesas no banco.** `dados_estruturados` guarda só os campos conhecidos (`tipo`, `nome`, `valor`,
  `uni`, `ref` e `url` com https). Exame de código novo só aceita PDF com caminho UUID do portal
  (ninguém aponta o próprio exame para o laudo de outra pessoa). A API só assina nome de arquivo simples.
- **Apagar no app** só remove do celular (o exame continua no laboratório), e o app diz isso.
- **IDs antigos (6 dígitos).** O app novo guarda o ID antigo e a lista de exames que já tinha, e
  baixa para o celular os PDFs antigos enquanto o bucket ainda é público. Para religar no servidor os
  exames de um ID antigo a um código novo (o paciente mostra os dois no app), o administrador roda no
  SQL Editor: `select medcloud.religar_paciente_legado('510004', 'XXXX-XXXX-...');`.
  Não existe função pública para isso, de propósito (seria um jeito de testar todos os IDs de 6 dígitos).

### Ordem para aplicar

| # | Passo | O que quebra |
| --- | --- | --- |
| 0 | Até terminar a fase 3 passo 1 (abaixo), deixar *Allow new users to sign up* **desligado** em **Authentication > Providers > Email**: antes dela, quem está logado é tratado como laboratório. | Nada. |
| 1 | Rodar [`supabase/fase2_1_preparar.sql`](../supabase/fase2_1_preparar.sql). | Nada para o app antigo: ele continua lendo as linhas de ID antigo e abrindo os links públicos. Exames enviados para código novo já ficam escondidos da leitura pública, ninguém mais lista o bucket e usuário/senha do PACS dos exames antigos são apagados. O banco passa a recusar `paciente_id` que não seja código novo nem ID de 6 dígitos. |
| 2 | Na Vercel, criar `SUPABASE_SECRET_KEY` (chave secreta `sb_secret_...` do projeto; nunca no repositório nem no app) e publicar o portal novo (merge deste PR). Testar `POST /api/laudo-link` (sem a chave ela responde 503). | Nada. O portal aceita o código novo e, durante a transição, ainda o ID antigo (com aviso). |
| 3 | Gerar e distribuir o APK 2.0.0 (EAS) e trocar o link de download do portal. Pacientes atualizam. | Nada. O app novo funciona com o bucket público ou privado. |
| 4 | Depois que os pacientes atualizarem (sugestão: 2 a 4 semanas), rodar [`supabase/fase2_2_fechar.sql`](../supabase/fase2_2_fechar.sql). | **O app antigo para de ver exames e de abrir PDFs que não tinha baixado.** O banco recusa exame para ID antigo (o portal mostra "peça ao paciente para atualizar o app"). |

Se algo der errado depois do passo 4: [`supabase/fase2_desfazer.sql`](../supabase/fase2_desfazer.sql)
(parte A volta ao estado do passo 1; a parte B, comentada, desfaz também o passo 1).
Usuário/senha do PACS apagados não voltam, de propósito.

Os três arquivos foram testados num Postgres local que imita o Supabase (papéis `anon`,
`authenticated`, `service_role`, schema `storage`), com `paciente_id` em `text`, `varchar` e `bigint`
e `dados_estruturados` em `json` e `jsonb`, incluindo aplicar duas vezes e desfazer.

## Fase 3: contas de paciente e QR code do médico

Decisão de 08/12/2026, com o idealizador do projeto: o paciente cria a própria conta no app e
os exames são dele. Os exames chegam pelo laboratório (portal) e pelo próprio paciente (anexando
PDFs que já tem). O médico vê os exames de um paciente por QR code ou código.

### Passo 1: separar a conta do laboratório

Antes de abrir o cadastro para pacientes, o banco precisa saber quem é laboratório. Hoje basta
estar logado para enviar exame.

| # | Passo | O que quebra |
| --- | --- | --- |
Pré-requisito: fase 1 aplicada (o SQL confere e para se sobrar regra de escrita aberta).
*Allow new users to sign up* fica **desligado** até o passo 4.

| # | Passo | O que quebra |
| --- | --- | --- |
| 1 | Trocar o e-mail de exemplo em [`supabase/fase3_1_papel_laboratorio.sql`](../supabase/fase3_1_papel_laboratorio.sql) pelos e-mails do laboratório e rodar no SQL Editor. | Nada para o laboratório (o portal antigo continua enviando depois de sair e entrar). Conta sem a marca não envia mais exame nem PDF. |
| 2 | Publicar o portal novo (merge do PR). Ele recusa entrar com conta que não é do laboratório. | Nada. Quem está logado sai e entra de novo. |
| 3 | Testar com uma conta de paciente de teste (criada pelo painel): entrar no portal deve ser recusado, e enviar exame ou PDF por fora dá erro de RLS. | Nada. |
| 4 | Só depois disso: ligar *Allow new users to sign up*. | Nada. |

Para desfazer: desligar o cadastro e rodar [`supabase/fase3_1_desfazer.sql`](../supabase/fase3_1_desfazer.sql).
Conta nova do laboratório: convidar em **Authentication > Users > Invite** e rodar de novo o
passo 1 com o e-mail dela. Tirar alguém do laboratório: apagar a marca e sair a conta em
**Authentication > Users** (o login já emitido vale até expirar, 1 hora).

### Passo 2: conta do paciente, caixa de exames e compartilhamento

[`supabase/fase3_2_contas_e_compartilhamento.sql`](../supabase/fase3_2_contas_e_compartilhamento.sql)
(desfazer: [`supabase/fase3_2_desfazer.sql`](../supabase/fase3_2_desfazer.sql)). Só acrescenta: o app
2.0.0 continua igual.

**O servidor não guarda exames, só os segura em trânsito.**

- **Conta -> código** (`public.contas_paciente`). O paciente entra no app com e-mail e senha
  (Supabase Auth); o código de 28 caracteres fica ligado à conta, e só o dono lê a linha (RLS).
  Num celular novo, entrar na conta devolve o código. O código fica em texto, não cifrado: ele
  precisa voltar para o celular novo, e cifrá-lo dentro do mesmo banco não protege de quem já lê o
  banco (os exames pendentes estão ao lado). Quem lê o banco vê no máximo 30 dias de exames em
  trânsito; `trocar_meu_codigo` troca um código vazado e leva os pendentes junto (o código velho
  fica "aposentado": ninguém liga de novo). O que isso expõe a quem lê o banco (chave secreta,
  SQL Editor, backup): a ligação e-mail -> código -> exames pendentes; entra no aviso de privacidade.
- **Caixa.** O app logado lista `meus_exames_pendentes()`, baixa o PDF (API com o login do
  paciente), salva no celular e chama `confirmar_recebimento`: a linha some e o PDF entra na
  fila `medcloud.arquivos_para_apagar`, que a API apaga com a chave secreta. Exame de código
  ligado a uma conta que ninguém confirmar some em 30 dias (`limpar_expirados`, cron diário da API).
  Código sem conta (app 2.0.0, que lê do servidor e nunca confirma) só entra nesse limite quando
  `medcloud.config` `limite_30_dias_sem_conta` for ligado, junto com o fim do app antigo.
- **Compartilhamento com o médico** (30 minutos). O app cifra os exames escolhidos no celular
  (AES-GCM) com uma chave tirada de um código curto que só o paciente mostra ao médico. O banco
  guarda o SHA-256 do identificador de busca (tirado do mesmo código, nunca o código nem a chave),
  o caminho do arquivo cifrado (bucket privado `compartilhamentos`) e a validade. No máximo 3
  ativos e 20 por dia por conta; 50 leituras por compartilhamento; 20 tentativas erradas em
  15 minutos bloqueiam a origem (hash do IP, guardado 1 dia). Criar, abrir e encerrar ficam em
  `medcloud.eventos_compartilhamento` (180 dias), e o paciente vê o próprio histórico. Depois dos
  30 minutos o banco não abre mais; a linha e o arquivo cifrado são apagados na limpeza seguinte
  (cron diário, e também quando alguém cria um compartilhamento).
- **Apagar a conta** (`apagar_minha_conta`): apaga pendentes, compartilhamentos, histórico e a
  ligação do código; a API apaga o login.

Funções só da API (chave secreta): `abrir_compartilhamento`, `limpar_expirados`,
`arquivos_para_apagar`, `arquivos_apagados`. Testes: `bash supabase/testes/rodar.sh` (também no CI).

### API (Vercel)

Rotas em `portal-laboratorio/api/_conta.py`. O paciente manda o próprio login (JWT); a API o repassa
ao banco com a chave publicável, e **o banco** confere o dono. A chave secreta só assina links,
apaga arquivos, apaga o login e chama as funções reservadas.

| Rota | Quem | O que faz |
| --- | --- | --- |
| `POST /api/caixa/laudo-link` | paciente logado | link de 5 min do PDF de um exame pendente |
| `POST /api/caixa/confirmar` | paciente logado | apaga as linhas e os PDFs dos exames já salvos no celular |
| `POST /api/compartilhamento` | paciente logado | cria o compartilhamento e devolve o link de envio do arquivo cifrado |
| `POST /api/compartilhamento/encerrar` | paciente logado | encerra antes da hora e apaga o arquivo |
| `POST /api/compartilhamento/abrir` | médico, sem login | link de 60 s do arquivo cifrado (limite por origem) |
| `POST /api/conta/apagar` | paciente logado | apaga tudo no servidor e o login |
| `GET /api/limpeza` | Vercel Cron (`CRON_SECRET`) | diária: vencidos, 30 dias, fila de arquivos e sobras com mais de 3 h no bucket `compartilhamentos` |

Variáveis na Vercel: `SUPABASE_SECRET_KEY` (já existe) e `CRON_SECRET` (nova, 32+ caracteres
aleatórios; a Vercel manda no cabeçalho do cron). Opcionais: `SUPABASE_PUBLISHABLE_KEY` e
`ORIGEM_SECRET` (chave do HMAC do IP; sem ela, usa a chave secreta).

Quanto tempo um arquivo cifrado fica no storage: só enquanto o médico pode ver. Quando a contagem
chega a zero, o app encerra o compartilhamento e o arquivo sai na hora; cada abertura do médico e
cada novo compartilhamento também vencem e apagam os antigos (`limpar_expirados`); sem movimento
(celular sem internet), a limpeza diária apaga. Um envio atrasado (o link de
envio vale 2 h) que chega depois de o compartilhamento sumir vira sobra e sai na limpeza seguinte.
A função da API tem até 60 s (`maxDuration` no `vercel.json`); a limpeza para em 40 s e continua
no dia seguinte.

### Ordem para aplicar em produção (fase 3)

Cada passo só começa quando o anterior foi testado. *Allow new users to sign up* fica **desligado**
até o passo 9.

| # | Passo | O que quebra |
| --- | --- | --- |
| 0 | Conferir que a fase 1 e a fase 2 passo 1 (`fase2_1_preparar.sql`) já rodaram, que o cadastro está desligado e, em **Authentication > Users**, que não há contas criadas por estranhos enquanto ele esteve ligado (apagar as que não forem da equipe). Em 08/12/2026 o sistema ainda não tem usuários: só a conta de teste do Pedro. Apagar os exames de teste antigos da tabela `exames` (os de ID de 6 dígitos não entram na limpeza de 30 dias). | Nada. |
| 1 | Fase 3 passo 1 (acima): trocar os e-mails em `supabase/fase3_1_papel_laboratorio.sql`, rodar no SQL Editor e publicar o portal que recusa conta que não é do laboratório. | Nada para o laboratório (sai e entra de novo). |
| 2 | Rodar [`supabase/fase3_2_contas_e_compartilhamento.sql`](../supabase/fase3_2_contas_e_compartilhamento.sql) no SQL Editor. Ele cria o bucket privado `compartilhamentos`. Como ninguém usa o app 2.0.0, ligar já o limite de 30 dias para todos os exames (o aviso de privacidade promete isso): `update medcloud.config set valor = true where chave = 'limite_30_dias_sem_conta';` | Nada: só acrescenta. Exame de código sem conta que ninguém baixar some em 30 dias. |
| 3 | Na Vercel, criar `CRON_SECRET` (32+ caracteres aleatórios; opcional `ORIGEM_SECRET`) e publicar a API nova. Testar: `GET /api/limpeza` sem o segredo responde 401; `POST /api/compartilhamento/abrir` com um código qualquer responde 404. | Nada. |
| 4 | Publicar a página do médico (`/medico.html`). | Nada. |
| 5 | Supabase > **Authentication > URL Configuration > Redirect URLs**: `prontuariodigital://nova-senha` e `prontuariodigital://entrar`. Em **Providers > Email**, conferir que *Confirm email* está ligado (obrigatório antes do passo 9). | Nada. |
| 6 | Google Cloud: ativar a Drive API, tela de consentimento com o escopo `drive.appdata` e cliente OAuth Android com o SHA-1 da chave do EAS (passo a passo em `app-paciente/README.md`). | Nada. |
| 7 | Aviso de privacidade: trocar o contato e o encarregado (`[... a definir]`) em `app-paciente/lib/privacidade.ts` e em `portal-laboratorio/privacidade.html` (o teste confere que os dois batem) e passar o texto pela orientação/assessoria jurídica da UFSM. Subir a versão em `app-paciente/app.json`, gerar o APK (EAS) e testar com uma conta de paciente de teste: criar conta (marcando o aviso), receber um exame do laboratório, fazer backup, restaurar em outro celular, mostrar ao médico, deixar o tempo acabar (o arquivo some do bucket `compartilhamentos`), apagar a conta. | Nada. |
| 8 | Publicar juntos o aviso (`/privacidade.html`) e o APK novo (release no GitHub; o link do portal já aponta para a última). | Quem atualiza passa a criar conta; o 2.0.0 continua funcionando com o código. |
| 9 | Só agora: ligar *Allow new users to sign up*. | Nada. |
| 10 | Num passo futuro: fechar `exames_do_paciente(codigo)` para `anon` (ler exame passa a exigir login) e tirar o APK 2.0.0 das releases. | **O app 2.0.0 para de receber exames** (não tem usuários). |

Para desfazer **antes do passo 9**: desligar o cadastro, rodar [`supabase/fase3_2_desfazer.sql`](../supabase/fase3_2_desfazer.sql)
e depois [`supabase/fase3_1_desfazer.sql`](../supabase/fase3_1_desfazer.sql), e voltar o deploy da Vercel.
**Depois do passo 9**, com pacientes de verdade: o desfazer do passo 2 tira do ar a caixa e o
compartilhamento do app novo (as contas em `contas_paciente` e os exames que esperam ficam). Antes,
desligue o cadastro e faça backup do banco; **não** descomente o fim do arquivo (apagaria a ligação
conta -> código de todos). Prefira corrigir para a frente. Exames que os pacientes já baixaram ficam
nos celulares e no Drive deles.

O consentimento fica nos dados do login de cada paciente (`auth.users.raw_user_meta_data`:
`aviso_privacidade` = versão do aviso aceita, `consentiu_em` = quando, pelo relógio do celular; o
`created_at` do login é a hora do servidor). É um registro simples: o próprio paciente consegue editar
esses dados. Se a orientação jurídica pedir valor de prova, o próximo passo é uma tabela de aceites
gravada por função do banco, com `now()`. Se o aviso mudar, suba `VERSAO_PRIVACIDADE` nos dois arquivos.

### Compartilhamento com o médico: formato e ameaças

**Formato** (o app e a página do médico seguem exatamente isto):

- Código curto: 16 caracteres base32 Crockford (80 bits, aleatórios no celular), mostrado como
  `XXXX-XXXX-XXXX-XXXX`. O QR é `https://<portal>/medico.html#<código>`: o que vem depois do `#` não é
  enviado ao servidor por nenhum navegador.
- HKDF-SHA256 com o código normalizado (maiúsculas, sem hífen) como segredo e sal
  `medcloud-compartilhamento-v1`: `info = "chave"` dá os 32 bytes da chave AES-256-GCM;
  `info = "busca"` dá 32 bytes que, em hex, são o identificador de busca enviado à API (o banco
  guarda só o SHA-256 dele).
- Arquivo: `0x01` (versão) + IV de 12 bytes aleatórios + texto cifrado com a etiqueta GCM de 16
  bytes. O texto é o JSON dos exames escolhidos, com os PDFs em base64.

**Ameaças e o que segura:**

| Ameaça | Defesa |
| --- | --- |
| Quem lê o servidor (Vercel, Supabase, backup) lê os exames compartilhados | Só existe o arquivo cifrado; a chave sai do código, que nunca chega ao servidor (no QR, vai depois do `#`). |
| Adivinhar um código pela página do médico | 80 bits; 20 erros em 15 min bloqueiam a origem (HMAC do IP; IPv6 contado por /64); 30 min de validade. |
| Força bruta fora do ar com o banco e o arquivo vazados | 2^80 tentativas de HKDF/SHA-256 por código; inviável antes de o arquivo sumir. |
| Link copiado ou repassado | Vale 30 min, no máximo 50 aberturas; o paciente vê cada abertura e pode encerrar antes. |
| Médico guarda o que viu | Fora do alcance técnico: a página não salva nada e limpa a tela ao vencer, mas uma captura de tela sempre é possível. Fica no aviso de privacidade. |
| Paciente sem conta, conta de laboratório, login anônimo | O banco recusa (`exige_paciente_logado`). |

Depois que o app 2.0.0 sair de uso, um passo futuro fecha `exames_do_paciente(codigo)` para
`anon`: o código vira só um endereço, e ler exame passa a exigir login.

