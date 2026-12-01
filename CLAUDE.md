# Instruções para o Claude Code

Este arquivo é lido automaticamente pelo Claude Code (no PC e na nuvem).

## Regras do projeto (sempre valem primeiro)

1. Siga o [CONTRIBUTING.md](CONTRIBUTING.md): branch `fix/`, `feat/`, `chore/`, commits curtos em português, PR para a `main`, CI verde.
2. Dados de saúde são sensíveis (LGPD). Nunca colocar chave secreta, senha, token ou laudo real no código.
3. Leitura de PDF: nunca inventar valor. Mudou o extrator? Adicione teste em `tests/test_extrator.py`.
4. Antes de abrir PR: `ruff check .` e `pytest`.
5. Prioridade: segurança e valores errados no exame vêm antes de funcionalidade nova ([docs/AUDITORIA.md](docs/AUDITORIA.md)).

## Ferramentas do ECC (Everything Claude Code)

A pasta `.claude/` traz uma seleção do ECC. Veja [.claude/README.md](.claude/README.md).

- Se uma regra do ECC conflitar com o `CONTRIBUTING.md`, **vale o `CONTRIBUTING.md`**.
- A meta de 80% de cobertura do ECC é um objetivo, não trava o PR.
- Revise mudanças com os agentes `code-reviewer` e `security-reviewer`. Mudou algo com dados de paciente? Use também o `healthcare-reviewer`.
