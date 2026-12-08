#!/usr/bin/env bash
# Testa os arquivos de fase num Postgres local que imita o Supabase.
#
#   PSQL="psql -h localhost -U postgres" bash supabase/testes/rodar.sh
#   PSQL="docker exec -i medcloud-pg psql -U postgres" bash supabase/testes/rodar.sh
#
# Cria (e apaga no fim) o banco medcloud_teste. Nunca aponte para o Supabase de verdade.
set -euo pipefail
cd "$(dirname "$0")/.."

PSQL=${PSQL:-psql}
BANCO=medcloud_teste

rodar() {  # rodar <arquivo>: aplica no banco de teste, para no primeiro erro
  echo "== $1"
  PGOPTIONS="-c client_min_messages=warning" $PSQL -X -q -o /dev/null -v ON_ERROR_STOP=1 -d "$BANCO" < "$1"
}

# A fase 3.1 só roda com e-mails reais do laboratório; aqui, com o do teste.
fase3_1_teste() {
  sed "/-- TROCAR/s/laboratorio@exemplo.com/lab@teste.br/" fase3_1_papel_laboratorio.sql > "$TMP/fase3_1.sql"
  rodar "$TMP/fase3_1.sql"
}

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

$PSQL -X -q -d postgres -c "drop database if exists $BANCO" -c "create database $BANCO"

rodar testes/supabase_local.sql
rodar testes/dados_iniciais.sql
rodar fase1_so_laboratorio_envia.sql
rodar fase2_1_preparar.sql
rodar fase2_2_fechar.sql
fase3_1_teste
fase3_1_teste                       # aplicar duas vezes não muda nada
rodar testes/teste_fase3_1.sql

# A conferência da fase 3.1 para se sobrar regra de escrita aberta com outro nome.
$PSQL -X -q -d "$BANCO" -c 'create policy "sobra" on public.exames for insert to authenticated with check (true)'
if fase3_1_teste 2>"$TMP/erro"; then echo "ERRO: a fase 3.1 aceitou regra de escrita sobrando"; exit 1; fi
grep -q "regra de escrita aberta" "$TMP/erro" || { cat "$TMP/erro"; exit 1; }
$PSQL -X -q -d "$BANCO" -c 'drop policy "sobra" on public.exames'
for f in fase3_2_*.sql; do
  [ -e "$f" ] || continue
  case "$f" in *desfazer*) continue ;; esac
  rodar "$f"
  rodar "$f"                        # idempotente
  rodar testes/teste_fase3_2.sql
  rodar fase3_2_desfazer.sql
  rodar fase3_2_desfazer.sql
  rodar "$f"                        # volta depois de desfeito
  rodar testes/teste_fase3_2.sql
done
rodar fase3_1_desfazer.sql
rodar testes/teste_fase3_1_desfeita.sql

$PSQL -X -q -d postgres -c "drop database $BANCO"
echo "Tudo certo."
