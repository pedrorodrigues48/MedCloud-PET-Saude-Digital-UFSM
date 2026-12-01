# ECC neste projeto

Seleção do **Everything Claude Code (ECC)**, de Affaan Mustafa.

- Origem: https://github.com/affaan-m/everything-claude-code
- Versão copiada: 2.2.3 (commit `4adeee6`, 19/11/2026)
- Licença: MIT, texto completo em [ECC-LICENSE](ECC-LICENSE)

Só entrou o que serve para este projeto (Python/FastAPI, portal web, Supabase, dados de saúde).
Nenhum hook foi copiado, porque eles precisam de ferramentas instaladas no PC.

## Como usar (3 passos)

1. Abra o Claude Code na pasta do repositório.
2. Peça em português, citando o nome. Exemplos:
   - "use o **planner** para planejar o login com Supabase"
   - "use o **security-reviewer** nas minhas mudanças"
   - "use o **tdd-guide** para corrigir esse bug do extrator"
3. Ou use um comando: `/plan`, `/code-review`, `/python-review`.

## O que tem aqui

| Pasta | O que é | Itens |
|---|---|---|
| `agents/` | Revisores e ajudantes | code-reviewer, security-reviewer, healthcare-reviewer, python-reviewer, fastapi-reviewer, database-reviewer, planner, tdd-guide |
| `skills/` | Guias que o Claude consulta sozinho | security-review, tdd-workflow, python-testing, fastapi-patterns, postgres-patterns, healthcare-phi-compliance, regex-vs-llm-structured-text |
| `commands/` | Comandos com `/` | plan, code-review, python-review |
| `rules/` | Regras carregadas por tipo de arquivo | segurança e testes (geral, Python, web), FastAPI |

## Avisos

- Alguns textos falam de HIPAA (lei dos EUA). Aqui a lei é a **LGPD**; a ideia de proteger dado de paciente é a mesma.
- Os arquivos são cópia do ECC sem mudanças. Para atualizar, copie de novo da origem e troque a versão acima.
- Se o ECC também estiver instalado no seu PC como plugin, os nomes podem aparecer duas vezes. Tudo bem, são iguais.
