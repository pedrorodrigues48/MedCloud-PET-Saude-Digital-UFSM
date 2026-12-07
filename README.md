<div align="center">

# 🩺 MedCloud

**O laboratório envia o laudo. O paciente recebe seus exames no celular, organizados e com segurança.**

Projeto do **PET Saúde Digital — UFSM**

[![CI](https://github.com/pedrorodrigues48/MedCloud-PET-Saude-Digital-UFSM/actions/workflows/ci.yml/badge.svg)](https://github.com/pedrorodrigues48/MedCloud-PET-Saude-Digital-UFSM/actions/workflows/ci.yml)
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
- **No celular do paciente:** os exames chegam organizados, com o laudo original sempre à mão.
- **Com privacidade:** cada paciente tem um código secreto que só ele tem. Ninguém vê os exames de outra pessoa.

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
4. O exame aparece no **app do paciente**. O PDF abre por um link que vale só alguns minutos.

<div align="center">
  <img src="docs/img/conferencia.jpg" alt="Tela de conferência: cada valor lido ao lado da linha original do laudo" width="720">
  <br><sub>Tela de conferência: valores fora do esperado ficam em amarelo para a equipe revisar.</sub>
</div>

## 🔐 Segurança e privacidade

Os dados são de saúde, então o cuidado é redobrado:

- Só a equipe do laboratório, com login, consegue enviar exames.
- O paciente é identificado por um código secreto longo, impossível de adivinhar.
- Os PDFs ficam privados. O link para abrir vale poucos minutos.
- Senhas de sistemas de imagem (PACS) não ficam guardadas.
- Testes automáticos e busca por senhas vazadas rodam a cada mudança no código.

Detalhes em [docs/SEGURANCA-BANCO.md](docs/SEGURANCA-BANCO.md).

## 🗺️ Próximos passos

- [x] Leitura de PDF confiável, com conferência humana
- [x] Login de verdade para o laboratório
- [x] Código secreto do paciente e PDFs privados
- [x] Nova versão do app para Android ([v2.0.0](https://github.com/pedrorodrigues48/MedCloud-PET-Saude-Digital-UFSM/releases/latest))
- [ ] **QR code para o médico** ver os exames do paciente na consulta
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
