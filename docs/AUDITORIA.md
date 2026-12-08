# Auditoria do MedCloud (16/11/2026)

Revisão de todo o código do repositório (portal do laboratório + API de leitura de PDF).
Na época, o app do paciente (React Native) ainda não estava no repositório. Ele entrou depois (D1) e foi revisado na passada de dezembro, mais abaixo.

Ferramentas usadas: leitura manual, `ruff` (lint + regras de segurança), `bandit`, `pip-audit`
(nenhuma vulnerabilidade conhecida nas dependências) e busca de segredos no histórico
(nenhuma chave secreta encontrada; só a chave pública do Supabase).

Prioridade: **P0** = corrigir antes de qualquer coisa, **P1** = logo depois, **P2** = quando der.

## Situação (atualizado em 08/12/2026, fase 3)

| Situação | Itens |
| --- | --- |
| Resolvido | V1 a V11, S12 (APK no repositório do projeto), S6 (tamanho e tipo; falta limite de requisições), S7, S8, S9, S11, D2, D3, D6, D7 |
| Resolvido em parte | S3 (login real com Supabase Auth pronto; falta convidar os usuários), S10 (a API valida; falta o bucket) |
| Pronto para aplicar | S2, S10 e o fim de alterar/apagar PDF por qualquer pessoa (ver [SEGURANCA-BANCO.md](SEGURANCA-BANCO.md), fase 1) |
| Pronto para aplicar (fase 2) | S1, S4, S5 (ver [SEGURANCA-BANCO.md](SEGURANCA-BANCO.md), fase 2; exige o app 2.0.0) |
| Resolvido (app no repositório) | D1 |
| Pronto para aplicar (fase 3) | S13 (aviso de privacidade, prazos e registros; ver [SEGURANCA-BANCO.md](SEGURANCA-BANCO.md), ordem da fase 3) |
| Aberto | D4, D5, D8, D9 |

## Segurança

| ID | Prioridade | Problema | Onde |
| --- | --- | --- | --- |
| S1 | P0 | **Qualquer pessoa pode ler os exames de qualquer paciente.** O app lê a tabela `exames` com a chave pública filtrando só pelo ID do paciente, que tem 6 dígitos (dá para testar todos). Pelo relatório, o RLS libera `SELECT` para a chave pública. | Supabase (RLS) + app |
| S2 | P0 | **Qualquer pessoa pode enviar exames falsos.** O `INSERT` e o upload usam a chave pública, que está no `app.js`. O login não protege nada. | `app.js`, Supabase |
| S3 | P0 | **Login falso.** Usuário/senha `admin`/`1234` no `app.js` (em base64), e a mensagem de erro mostra a senha: "Dica: admin / 1234". | `app.js` `fazerLogin` |
| S4 | P0 | **Laudos com link público.** `getPublicUrl` no bucket `laudos`: quem tiver o link abre o PDF, para sempre. | `app.js` |
| S5 | P0 | **Senha do PACS em texto puro** no banco e enviada ao app. | `api/index.py`, `app.js` |
| S6 | P1 | API de leitura sem autenticação, sem limite de tamanho do PDF e sem limite de requisições (dá para derrubar). | `api/index.py` |
| S7 | P1 | CORS liberado para qualquer site (`*`) junto com `allow_credentials`. | `api/index.py` |
| S8 | P1 | Scripts de CDN sem versão fixa e sem verificação (`@phosphor-icons/web` sem versão, `supabase-js@2`). Se o CDN for comprometido, roda código no portal. | `index.html` |
| S9 | P1 | Sem cabeçalhos de segurança (CSP, X-Frame-Options etc.) na Vercel. | `vercel.json` |
| S10 | P1 | Arquivo enviado não é validado no servidor (só `accept=".pdf"` no navegador). | `app.js`, Supabase Storage |
| S11 | P2 | Erros internos devolvidos ao usuário (`{"error": str(e)}`) e status 200 em caso de erro. | `api/index.py` |
| S12 | P2 | APK baixado do repositório de outra pessoa (`tiaginhoeumesmo-oss`). Se mudar, os usuários baixam outra coisa. | `index.html` |
| S13 | P2 | LGPD: dados de saúde sem termo de consentimento, sem registro de quem acessou e sem prazo de guarda. **Fase 3:** aviso de privacidade (tela no app e página no portal), consentimento marcado ao criar a conta no app e guardado com a versão do aviso, registro de abertura de laudo e de compartilhamento (180 dias) e prazos de guarda no servidor (30 dias na caixa para quem tem conta, compartilhamento apagado quando o tempo do médico acaba). Falta revisão jurídica e o contato do projeto. | Projeto todo |

## Valores errados no exame ("inventa número")

| ID | Prioridade | Problema | Exemplo |
| --- | --- | --- | --- |
| V1 | P0 | Pega o número do valor de referência | `Glicose: 70 a 99` vira 70 |
| V2 | P0 | Pega a data | `Glicose 15/11/2026 92` vira 15 |
| V3 | P0 | Pega número que faz parte do nome | `Vitamina D 25-OH 32,1` vira 25 |
| V4 | P0 | Ponto de milhar lido como decimal | `Leucócitos 4.500` vira 4,5 |
| V5 | P0 | Linfócitos/monócitos/eosinófilos/basófilos pegam o maior número da linha (a referência) | `30 % 1350 /mm³ 900 a 2900` vira 2900 |
| V6 | P1 | Pontilhado vira valor e quebra (`NaN`) | `Fosfatase .... 80` vira `...` |
| V7 | P1 | Siglas curtas sem limite de palavra (FA, AST, ALT, LH, TAP, PCR) | `RT-PCR 2` vira Proteína C Reativa 2 |
| V8 | P1 | Valores digitados à mão são descartados sem aviso quando o ID do paciente fica vazio e a leitura automática acha algo | `app.js` `sendFile` |
| V9 | P1 | Nenhuma tela de conferência: o que foi lido vai direto para o paciente | `app.js` |
| V10 | P2 | Ferro Sérico nunca é lido (falta `\s*` no regex) | `Ferro Sérico 80` |
| V11 | P2 | ID do paciente pode pegar outro número após "Registro" ou "Paciente" | `api/index.py` |

## Desenvolvimento

| ID | Prioridade | Problema | Onde |
| --- | --- | --- | --- |
| D1 | P0 | App do paciente fora do repositório (só um `.rar` de 1,87 GB no Drive) | Drive |
| D2 | P0 | Nenhum teste automático, nem laudos de exemplo | repo |
| D3 | P1 | Código duplicado/morto: `medcloud-python-backend/` e `portal-laboratorio/backend/` são versões antigas da API | repo |
| D4 | P1 | Esquema do banco (tabelas, RLS, buckets) não está versionado; ninguém sabe como recriar | Supabase |
| D5 | P1 | Endereço e chave do Supabase fixos no código, sem separar desenvolvimento e produção | `app.js` |
| D6 | P1 | Leitura automática não funciona local (o portal chama `/api/...` no mesmo endereço) | `app.js`, README |
| D7 | P2 | Dependências Python sem versão fixa (`fastapi`, `PyMuPDF`) | `requirements.txt` |
| D8 | P2 | Muito estilo inline no HTML e funções globais em `window` | `index.html`, `app.js` |
| D9 | P2 | Relatório cita "IA na nuvem" e correção pelo nome do arquivo, mas o código só tem regex. Documentação desatualizada. | README, relatório |

## Ordem sugerida

1. **D1, D2**: trazer o app do paciente pro repo e criar laudos de teste.
2. **S1 a S5**: segurança dos dados (login real com Supabase Auth, RLS por usuário, links assinados com validade curta, tirar senha do PACS).
3. **V1 a V9**: leitura correta + tela de conferência.
4. **D3 a D6**: limpeza e ambiente local.
5. Funcionalidades novas (QR code do site, QR code do médico).

## Revisão de 02/12/2026

Nova passada no portal, na API, no app do paciente e no banco: segurança, acessibilidade (WCAG 2.2 AA),
LGPD e segurança do paciente, e a leitura dos laudos. Os itens corrigidos estão em PRs separados; o
resto depende de decisão da equipe ou de alguém com acesso ao painel do Supabase/Vercel.

### Corrigido (PR aberto)

| ID | Problema | PR |
| --- | --- | --- |
| R1 | Leitura do PDF grava a unidade do catálogo mesmo quando o laudo usa outra (`88 umol/L` vira `88 mg/dL`) | #26 |
| R2 | Dois valores diferentes do mesmo exame no laudo: o primeiro vence sem aviso; sinal negativo e número quebrado viram valor | #26 |
| R3 | Limite de 10 MB na API, mas a Vercel corta em 4,5 MB; leitura do PDF trava o servidor; falso "Acesso PACS" | #27 |
| R4 | Clique duplo envia o mesmo laudo duas vezes; sem internet, botões falham em silêncio | #28 |
| R5 | Nome original do PDF (com nome ou CPF do paciente) gravado no banco e mostrado no app | #28 |
| R6 | Acessibilidade do portal: foco quase invisível, erros sem anúncio, campos da conferência sem nome | #29 |
| R7 | App mostra o valor sem a referência do laudo e sem dizer se está fora da faixa; gráfico lê "5,2" como 5 | #30 |
| R8 | Campos manuais do portal gravam referência genérica ("12 - 17") como se fosse do laudo | #30 |
| R9 | Notificação na tela bloqueada revela o tipo de exame ("Anatomopatológicos") | #31 |
| R10 | Android copia exames e PDFs para o backup do Google sem o paciente escolher | #31 |
| R11 | Restauração do backup pode deixar código e lista desencontrados; backup do Drive acumula cópias do código | #31 |
| R12 | Sem backup do banco | #32 (precisa dos segredos) |
| R13 | CI sem checagem de tipos do app e sem permissões mínimas | #33 |
| R21 | Backup do Google Drive no app (frágil, quebra quando a chave de assinatura muda). Troca de celular agora é digitando o código do aparelho antigo | #52 |
| R24 | `app/index.tsx` grande demais: lógica de sincronização foi para `hooks/useExames.ts`, e filtros e histórico para arquivos próprios | #52 |

### Precisa de decisão ou de acesso ao painel

| ID | Prioridade | O que fazer | Quem |
| --- | --- | --- | --- |
| R14 | P0 | Rodar `supabase/fase2_2_fechar.sql`: até lá, exames com ID antigo de 6 dígitos podem ser lidos por qualquer pessoa (e os PDFs antigos são públicos) | Supabase |
| R15 | P0 | Cadastro aberto no Supabase (**Allow new users to sign up** ligado): qualquer pessoa cria conta e envia exame. Decisão de 08/12/2026: o cadastro fica aberto, para pacientes. Só conta marcada como laboratório envia exame (`supabase/fase3_1_papel_laboratorio.sql`, ver `docs/SEGURANCA-BANCO.md`, fase 3). Enquanto esse SQL não rodar, qualquer conta logada envia exame: o cadastro fica desligado até lá. Pronto para aplicar: passo 9 da ordem da fase 3 em `docs/SEGURANCA-BANCO.md` | Equipe |
| R16 | P1 | Aviso de privacidade (LGPD) no app e no portal: quem é o controlador, finalidade, onde os dados ficam (EUA), por quanto tempo, direitos do titular e contato. Escrito: tela "Privacidade" no app (`app-paciente/lib/privacidade.ts`), `portal-laboratorio/privacidade.html`, link no portal e na página do médico. Falta: o e-mail de contato e a revisão da orientação/assessoria jurídica da UFSM (base legal e transferência internacional) | Equipe + orientação |
| R17 | P1 | Banco em `us-east-1` (EUA). Para dado sensível, o ideal é `sa-east-1` (São Paulo); exige projeto novo e migração | Equipe |
| R18 | P1 | API de leitura (`/api/process-pdf`) sem login e sem limite de requisições. Login quebraria o botão "Ler valores do PDF" do app; o mais simples é um limite no Vercel Firewall | Vercel |
| R19 | P1 | O sinal `<`/`>` (ex.: "PCR < 0,5") se perde: o banco descarta o campo `operador`. Exige mudar `medcloud.sem_senha_pacs` | Supabase |
| R20 | P2 | Botão "Ler valores do PDF" no app grava valores sem conferência do laboratório. Remover, ou marcar "não conferido" | Equipe |
| R22 | P2 | Proxy `/supabase/*` na Vercel junta todos os usuários num IP só (limite de login por IP vira um só) | Equipe |
| R23 | P2 | Bordas dos campos com contraste abaixo de 3:1 (`--borda-campo`); corrigir escurece um pouco o visual | Equipe |
