# App do Paciente (MedCloud Mobile)

Aplicativo móvel (React Native + Expo, SDK 54) em que o paciente recebe e guarda os laudos enviados pelo
laboratório através do [portal do laboratório](../portal-laboratorio/).

- Ao abrir pela primeira vez, o app gera um **código do paciente** secreto de 28 caracteres
  (base32 Crockford, 140 bits) e o guarda no armazenamento seguro do aparelho (`expo-secure-store`).
- O paciente mostra o QR code (ou o código) no laboratório. O banco guarda só o hash do código.
- O app busca os exames pela função `exames_do_paciente(codigo)` do Supabase: sem o código, não vê nada.
  Sem Realtime: o app atualiza ao abrir, ao voltar para a tela, a cada minuto e ao puxar a lista.
- O PDF abre por um link assinado de 5 minutos, pedido à API do portal (`/api/laudo-link`), e fica salvo no aparelho.
- "Remover" só tira o exame deste celular; ele continua guardado no laboratório.
- A lista de exames e o código podem ir para o Google Drive do paciente (backup e troca de celular).
  **Sem o código (ou o backup), o paciente perde o acesso aos exames do servidor.**
- Exames laboratoriais mostram os valores conferidos pelo laboratório e um gráfico de evolução.
- O ID antigo de 6 dígitos (versão 1.x) continua aparecendo, só para religar exames antigos
  (ver [docs/SEGURANCA-BANCO.md](../docs/SEGURANCA-BANCO.md)).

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
| `EXPO_PUBLIC_API_URL` | Opcional. API do portal (padrão: `https://med-cloud-pet-saude-digital-ufsm.vercel.app`) |

Variáveis `EXPO_PUBLIC_*` são embutidas no aplicativo e, portanto, públicas.
**Nunca** use a chave secreta (`sb_secret_...` / `service_role`) no app.
