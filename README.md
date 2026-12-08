<div align="center">

# 🩺 MedCloud

**O laboratório envia o laudo. O paciente recebe seus exames no celular, organizados e com segurança.**

Projeto do **PET Saúde Digital — UFSM**

[![CI](https://github.com/pedrorodrigues48/medcloud-pet-saude-digital-ufsm/actions/workflows/ci.yml/badge.svg)](https://github.com/pedrorodrigues48/medcloud-pet-saude-digital-ufsm/actions/workflows/ci.yml)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue)](LICENSE)
[![Portal no ar](https://img.shields.io/badge/portal-no%20ar-2ea44f?logo=vercel)](https://med-cloud-pet-saude-digital-ufsm.vercel.app)

[Acessar o portal](https://med-cloud-pet-saude-digital-ufsm.vercel.app) · [Como funciona](#-como-funciona) · [Para desenvolver](#-para-desenvolver)

</div>

---

## 💡 A ideia

Hoje o paciente recebe o resultado de exame em papel ou num PDF perdido no e-mail. O MedCloud junta tudo
num só lugar:

- **No laboratório:** a equipe envia o PDF do laudo pelo portal. O sistema lê os valores (glicose,
  hemoglobina, colesterol…) e mostra tudo para a equipe **conferir antes de enviar**.
- **No celular do paciente:** o paciente cria a conta no app e os exames chegam organizados, com o laudo
  original sempre à mão. Ele também pode anexar PDFs que já tem.
- **Na consulta:** o paciente mostra um QR code e o médico vê os exames escolhidos por 30 minutos, sem login.
- **Com privacidade:** os exames ficam no celular do paciente (e no Google Drive dele, se fizer backup).
  O servidor só os segura até o app baixar.

<div align="center">
  <img src="docs/img/login.jpg" alt="Tela de entrada do portal do laboratório" width="380">
</div>

## 🔄 Como funciona

```mermaid
flowchart LR
    P["📱 Paciente<br/>mostra o código (QR)"] --> L["🧪 Laboratório<br/>envia o PDF no portal"]
    L --> C["✅ Conferência<br/>a equipe revisa os valores"]
    C --> B[("🔒 Banco seguro")]
    B --> A["📱 App do paciente<br/>exames + laudo"]
```

1. O paciente mostra no app o **código / QR** dele.
2. O laboratório envia o **PDF do laudo** e informa esse código.
3. O portal lê os valores e mostra cada um **ao lado da linha original do laudo**. A equipe corrige o que
   precisar e confirma.
4. O exame aparece no **app do paciente**, que baixa o PDF e guarda no celular. Aí o servidor apaga a cópia dele.
5. Na consulta, o paciente toca em **Mostrar ao médico**: o app cifra os exames escolhidos e mostra um QR code.
   O médico abre em `/medico.html` e vê os exames por até 30 minutos.

<div align="center">
  <img src="docs/img/conferencia.jpg" alt="Tela de conferência: cada valor lido ao lado da linha original do laudo" width="720">
  <br><sub>Tela de conferência: valores fora do esperado ficam em amarelo para a equipe revisar.</sub>
</div>

## 🔐 Segurança e privacidade

Os dados são de saúde, então o cuidado é redobrado:

- Só contas marcadas como laboratório enviam exames. O paciente tem a própria conta, que só vê o que é dele.
- O servidor não guarda exames: segura cada um até o app baixar (no máximo 30 dias) e depois apaga.
- O que vai para o médico é cifrado no celular; o servidor não consegue abrir. Vale 30 minutos.
- Os PDFs ficam privados. O link para abrir vale poucos minutos.
- Senhas de sistemas de imagem (PACS) não ficam guardadas.
- Testes automáticos e busca por senhas vazadas rodam a cada mudança no código.

Aviso de privacidade (LGPD): [portal-laboratorio/privacidade.html](portal-laboratorio/privacidade.html), também
dentro do app. Detalhes técnicos em [docs/SEGURANCA-BANCO.md](docs/SEGURANCA-BANCO.md).

## 🗺️ Próximos passos

- [x] Leitura de PDF confiável, com conferência humana
- [x] Login de verdade para o laboratório
- [x] Código secreto do paciente e PDFs privados
- [x] Nova versão do app para Android ([v2.0.0](https://github.com/pedrorodrigues48/medcloud-pet-saude-digital-ufsm/releases/latest))
- [x] Conta do paciente, exames só no celular e backup no Google Drive (fase 3, falta aplicar em produção)
- [x] **QR code para o médico** ver os exames do paciente na consulta (fase 3)
- [ ] Revisão jurídica do aviso de privacidade e contato do projeto
- [ ] Versão para iPhone
- [ ] Testes com laudos reais (anonimizados)

---

## 🛠️ Para desenvolver

<details>
<summary><b>O que tem em cada pasta</b></summary>

| Pasta | O que é |
| --- | --- |
| `portal-laboratorio/` | Portal web do laboratório (HTML, CSS e JavaScript) |
| `portal-laboratorio/api/` | API em Python (FastAPI) que lê o PDF e gera os links dos laudos. Roda na Vercel |
| `app-paciente/` | App do paciente (React Native + Expo) |
| `supabase/` | Regras e funções do banco de dados |
| `tests/` | Testes automáticos |
| `docs/` | Auditoria, segurança e imagens |

</details>

<details>
<summary><b>Rodar o portal no computador</b></summary>

```bash
pip install -r requirements-dev.txt
python scripts/dev.py
```

Abra http://localhost:8000. O portal e a leitura de PDF funcionam juntos, como na Vercel.

</details>

<details>
<summary><b>Rodar o app do paciente</b></summary>

```bash
cd app-paciente
cp .env.example .env   # preencha a URL e a chave publicável do Supabase
npm install
npx expo start
```

Mais detalhes em [app-paciente/README.md](app-paciente/README.md).

</details>

<details>
<summary><b>Testes</b></summary>

```bash
pytest -q
ruff check .
cd app-paciente && npm ci && node --experimental-strip-types --test "../tests/app/*.test.mjs"
```

Os PDFs de teste são gerados pelos próprios testes. **Nunca** suba laudo real para o repositório.

</details>

<details>
<summary><b>Como a leitura do PDF funciona</b></summary>

A leitura usa regras fixas, sem inteligência artificial, em
[`portal-laboratorio/api/_extrator.py`](portal-laboratorio/api/_extrator.py). Um número só é aceito se vier
logo depois do nome do exame, e nunca se for data, valor de referência ou parte do nome (como o 25 de
"Vitamina D 25-OH"). Na dúvida, o exame fica de fora, e a equipe pode adicionar à mão na conferência.

</details>

### Documentos

- [CONTRIBUTING.md](CONTRIBUTING.md): como contribuir (branches, commits, PRs)
- [docs/AUDITORIA.md](docs/AUDITORIA.md): problemas encontrados e o que já foi resolvido
- [docs/SEGURANCA-BANCO.md](docs/SEGURANCA-BANCO.md): segurança do banco, fase a fase
- [docs/BACKUP-BANCO.md](docs/BACKUP-BANCO.md): backup semanal do banco
- [SECURITY.md](SECURITY.md): como avisar uma falha de segurança

---

<div align="center">
<sub>Feito pela equipe do PET Saúde Digital — Universidade Federal de Santa Maria · Licença <a href="LICENSE">MIT</a></sub>
</div>
