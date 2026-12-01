# App do Paciente (MedCloud Mobile)

Aplicativo móvel (React Native + Expo, SDK 54) em que o paciente recebe e guarda os laudos enviados pelo
laboratório através do [portal do laboratório](../portal-laboratorio/).

- Ao abrir pela primeira vez, o app gera um **ID do paciente** de 6 dígitos e o guarda no aparelho.
- O paciente informa esse ID ao laboratório; os exames enviados para esse ID aparecem no app
  (tabela `exames` do Supabase, com atualização em tempo real e notificação local).
- Os laudos ficam salvos no aparelho e podem ser exportados/importados no Google Drive do paciente.
- Exames laboratoriais podem ser lidos por IA para extrair os valores e mostrar um gráfico de evolução.

## Como rodar

Pré-requisitos: Node.js 20+ e o app Expo Go no celular (ou um emulador).

```bash
cd app-paciente
cp .env.example .env   # e preencha as variáveis abaixo
npm install
npx expo start
```

> O login com Google (backup no Drive) usa módulo nativo e não funciona no Expo Go;
> para testá-lo é preciso um build de desenvolvimento (`npx expo run:android` ou EAS Build).

## Variáveis de ambiente

| Variável | Descrição |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | URL do projeto Supabase (`https://<projeto>.supabase.co`) |
| `EXPO_PUBLIC_SUPABASE_KEY` | Chave **publicável** do Supabase (`sb_publishable_...`) |

Variáveis `EXPO_PUBLIC_*` são embutidas no aplicativo e, portanto, públicas.
**Nunca** use a chave secreta (`sb_secret_...` / `service_role`) no app.
