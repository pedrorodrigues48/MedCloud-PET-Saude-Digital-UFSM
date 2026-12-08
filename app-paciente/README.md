# App do Paciente (MedCloud Mobile)

Aplicativo móvel (React Native + Expo, SDK 54) em que o paciente recebe e guarda os laudos enviados pelo
laboratório através do [portal do laboratório](../portal-laboratorio/).

- O paciente cria uma **conta** (e-mail e senha, Supabase Auth). A conta guarda o **código do paciente**
  (28 caracteres, base32 Crockford, 140 bits): entrar num celular novo traz o código de volta.
  Na primeira entrada, a conta fica com o código que o celular já tinha (quem usava o app 2.0.0 não perde nada).
- O paciente mostra o QR code (ou o código) no laboratório. O banco guarda só o hash do código.
- **Caixa de exames:** o app baixa o que o laboratório enviou (`meus_exames_pendentes` + `/api/caixa/laudo-link`),
  guarda no celular e confirma (`/api/caixa/confirmar`). Depois da confirmação o servidor apaga a linha e o PDF.
  Sem Realtime: o app olha a caixa ao abrir, ao voltar para a tela, a cada minuto e ao puxar a lista.
- **Os exames ficam só no celular e no backup do Google Drive da pessoa** (pasta escondida do app, escopo
  `drive.appdata`). O app avisa quando há exame sem backup e explica o que fazer se perder o celular.
- **PDFs próprios:** a pessoa pode anexar PDFs; eles nunca vão para o servidor.
- **Mostrar ao médico:** o app cifra os exames escolhidos (AES-256-GCM, chave tirada de um código curto de
  16 caracteres) e envia só o arquivo cifrado. O médico lê o QR ou digita o código na página
  `medico.html` do portal e vê os exames por 30 minutos, sem conta. Formato em
  [docs/SEGURANCA-BANCO.md](../docs/SEGURANCA-BANCO.md).
- Exames laboratoriais mostram os valores conferidos pelo laboratório e um gráfico de evolução.

## Como rodar

Pré-requisitos: Node.js 20+ e um emulador ou celular Android. O login do Google (backup no Drive) é
módulo nativo: não roda no Expo Go, só num build de desenvolvimento (`npx expo run:android`) ou no APK.

```bash
cd app-paciente
cp .env.example .env   # e preencha as variáveis abaixo
npm install
npx expo start
```

## Variáveis de ambiente

| Variável | Descrição |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | URL do projeto Supabase (`https://<projeto>.supabase.co`) |
| `EXPO_PUBLIC_SUPABASE_KEY` | Chave **publicável** do Supabase (`sb_publishable_...`) |
| `EXPO_PUBLIC_API_URL` | Opcional. API do portal (padrão: `https://med-cloud-pet-saude-digital-ufsm.vercel.app`) |

Variáveis `EXPO_PUBLIC_*` são embutidas no aplicativo e, portanto, públicas.
**Nunca** use a chave secreta (`sb_secret_...` / `service_role`) no app.

## Configuração fora do código (uma vez)

**Supabase** (Authentication > URL Configuration > Redirect URLs): adicionar
`prontuariodigital://nova-senha` e `prontuariodigital://entrar`. Os links de e-mail (nova senha e
confirmação) abrem o app nessas telas; precisam ser abertos no mesmo celular que pediu.

**Google Cloud** (para o backup no Drive):

1. No projeto do Google Cloud, ativar a **Google Drive API**.
2. Tela de consentimento OAuth: incluir o escopo `.../auth/drive.appdata`.
3. Criar um **ID do cliente OAuth do tipo Android** com o pacote `com.troapps.apppacientelaudo` e o
   **SHA-1 da chave de assinatura do EAS** (`npx eas-cli@latest credentials` > Android > mostra o SHA-1).
   Para builds de desenvolvimento, criar outro com o SHA-1 da chave de debug.
4. Nada disso vai no código: o Android acha o cliente pelo pacote + SHA-1.

## Gerar o APK (EAS Build)

O APK é montado na nuvem do Expo, com a conta do Pedro. As variáveis públicas do build ficam em
`eas.json` (o `.env` não vai para a nuvem).

```bash
cd app-paciente
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest build -p android --profile preview
```

- `init` cria o projeto na conta e grava o `projectId` no `app.json` (faça commit dessa mudança).
- No primeiro build, deixe o EAS **criar a chave de assinatura** e guardá-la. Não perca essa chave:
  sem ela não dá para atualizar o app por cima.
- Ao final, o EAS mostra um link e um QR para baixar o APK.

> O APK 2.0.0 tem assinatura nova. Quem tem o app antigo precisa **desinstalar** antes de instalar.
