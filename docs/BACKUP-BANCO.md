# Backup semanal do banco

O plano grátis do Supabase não faz backup. O workflow
[`backup-supabase.yml`](../.github/workflows/backup-supabase.yml) faz uma cópia por semana, no domingo
de madrugada:

1. `pg_dump` dos schemas `public`, `auth` e `medcloud`;
2. comprime e **criptografa com [age](https://age-encryption.org)** antes de gravar qualquer arquivo;
3. guarda o arquivo criptografado nos *artifacts* da execução por 35 dias (as últimas 5 semanas).

Quem não tem a chave privada não consegue abrir o arquivo, nem mesmo baixando do GitHub.

## Configurar (uma vez, uns 10 minutos)

### 1. Gerar o par de chaves

No seu computador, instale o age (`winget install FiloSottile.age`) e rode:

```
age-keygen -o medcloud-backup.key
```

O comando mostra a chave pública (`age1...`). O arquivo `medcloud-backup.key` é a **chave privada**:

- guarde num lugar seguro **fora do GitHub** (gerenciador de senhas ou pendrive guardado);
- sem ela, nenhum backup pode ser aberto. Se ela vazar, quem tiver o arquivo vê os dados.

### 2. Pegar o endereço do banco

No Supabase: **Connect** (topo da página) > **Session pooler**. Copie a URI (porta **5432**) e troque
`[YOUR-PASSWORD]` pela senha do banco. Use o *pooler*: a conexão direta é só IPv6 e o GitHub não alcança.

### 3. Cadastrar os segredos no GitHub

No repositório: **Settings > Secrets and variables > Actions > New repository secret**:

| Nome | Valor |
| --- | --- |
| `SUPABASE_DB_URL` | a URI do passo 2 |
| `AGE_PUBLIC_KEY` | a chave pública `age1...` do passo 1 |

### 4. Testar

**Actions > Backup semanal do banco > Run workflow**. Deve terminar verde e mostrar o arquivo em
*Artifacts*.

## Restaurar

1. Baixe o artifact da execução desejada e descompacte o `.zip` do GitHub.
2. Abra:
   ```
   age -d -i medcloud-backup.key medcloud-AAAA-MM-DD.sql.gz.age | gunzip > medcloud.sql
   ```
3. Restaure num projeto **novo** (nunca por cima do de produção sem antes conferir):
   ```
   psql "URI_DO_PROJETO_NOVO" -f medcloud.sql
   ```

Os **PDFs** (bucket `laudos`) não entram neste backup, só o banco. Para eles, veja a seção abaixo.

## Limites e decisões em aberto

- **Repositório público**: os *artifacts* podem ser baixados por qualquer pessoa logada no GitHub.
  Como estão criptografados, isso não expõe os dados, mas o ideal para dado de saúde é guardar num lugar
  privado (repositório privado, bucket privado ou o Drive institucional da UFSM).
- **PDFs dos laudos**: não estão no backup. Dá para acrescentar uma cópia do bucket depois.
- **Região do banco**: o projeto está em `us-east-1` (EUA). Para a LGPD, o ideal é `sa-east-1`
  (São Paulo). Isso exige criar um projeto novo e migrar (ver [SEGURANCA-BANCO.md](SEGURANCA-BANCO.md)).
