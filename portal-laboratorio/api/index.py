"""API do MedCloud: lê o laudo em PDF e devolve os exames encontrados."""

import json
import logging
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

import pymupdf
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _extrator import extrair_exames, extrair_id_paciente, linhas_do_pdf, normalizar_codigo  # noqa: E402
from _conta import router as rotas_da_conta  # noqa: E402

# A Vercel recusa corpos acima de 4,5 MB antes de chegar aqui; 4 MB deixa folga para o multipart.
TAMANHO_MAXIMO = 4 * 1024 * 1024  # 4 MB
PAGINAS_MAXIMAS = 30
VALIDADE_LINK = 300  # segundos que o link assinado do PDF vale

log = logging.getLogger("medcloud")

app = FastAPI(title="MedCloud API", docs_url=None, redoc_url=None, openapi_url=None)
# Conta do paciente, caixa de exames, compartilhamento com o médico e limpeza (_conta.py).
app.include_router(rotas_da_conta)


@app.exception_handler(RequestValidationError)
async def pedido_invalido(request: Request, erro: RequestValidationError):
    """Corpo fora do formato: resposta curta em português, sem ecoar o que foi enviado."""
    return JSONResponse(status_code=422, content={"detail": "Pedido inválido."})

# O portal chama a API no mesmo endereço, então CORS fica fechado por padrão.
# Para liberar outro site, defina CORS_ORIGINS="https://a.com,https://b.com".
_origens = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
if _origens:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_origens,
        allow_credentials=False,
        allow_methods=["POST"],
        allow_headers=["*"],
    )


@app.middleware("http")
async def recusar_corpo_grande(request: Request, call_next):
    """Recusa cedo um envio grande demais, antes de ler o corpo inteiro."""
    tamanho = request.headers.get("content-length", "")
    if tamanho.isdigit() and int(tamanho) > TAMANHO_MAXIMO + 64 * 1024:
        return JSONResponse(status_code=413, content={"detail": "O PDF passa do limite de 4 MB."})
    return await call_next(request)


def _acesso_pacs(texto: str) -> dict | None:
    """Indica que o laudo traz acesso a um visualizador de imagem (PACS).

    Usuário e senha NÃO são devolvidos: ficam só no PDF, que o paciente já tem.
    Devolve só o endereço do visualizador, quando aparece no texto.
    """
    # Palavra inteira e com ":" ou "-": "Pinheiro" ou "Protocolo de coleta" não contam.
    usuario = re.search(
        r"\b(?:Usu[aá]rio|Login|Accession(?: Number)?|Protocolo)\s*[:\-]\s*([\w\d]+)", texto, re.IGNORECASE
    )
    senha = re.search(r"\b(?:Senha|Password|Pin)\s*[:\-]\s*([\w\d@#$%&*!]+)", texto, re.IGNORECASE)
    if not (usuario and senha):
        return None
    url = re.search(r"https://[\w\-\.]+(?:/[\w\-\./?%&=]*)?", texto)
    return {
        "nome": "Acesso PACS",
        "valor": "Login e senha no PDF",
        "uni": "",
        "tipo": "pacs",
        "url": url.group(0) if url else "",
    }


@app.post("/api/parse-pdf")
@app.post("/api/process-pdf")
def process_pdf(file: UploadFile = File(...)):
    # Função comum (não async): o FastAPI roda em outra thread e a leitura do PDF não trava o servidor.
    conteudo = file.file.read(TAMANHO_MAXIMO + 1)
    if len(conteudo) > TAMANHO_MAXIMO:
        raise HTTPException(status_code=413, detail="O PDF passa do limite de 4 MB.")
    if not conteudo.startswith(b"%PDF-"):
        raise HTTPException(status_code=415, detail="O arquivo enviado não é um PDF.")

    try:
        with pymupdf.open(stream=conteudo, filetype="pdf") as documento:
            if documento.page_count > PAGINAS_MAXIMAS:
                raise HTTPException(status_code=413, detail=f"O PDF tem mais de {PAGINAS_MAXIMAS} páginas.")
            linhas = linhas_do_pdf(documento)
    except HTTPException:
        raise
    except Exception:
        # O detalhe do erro fica só no log do servidor, nunca vai para o usuário.
        log.exception("Falha ao abrir o PDF")
        raise HTTPException(status_code=422, detail="Não foi possível ler este PDF.") from None

    dados = extrair_exames(linhas)
    pacs = _acesso_pacs("\n".join(linhas))
    if pacs:
        dados.append(pacs)

    return {
        "dadosClinicos": dados,
        "patientId": extrair_id_paciente(linhas),
        # PDF escaneado (só imagem) não tem texto para ler.
        "semTexto": not any(linha.strip() for linha in linhas),
    }


# ---------------------------------------------------------------------------
# Link assinado do PDF para o app do paciente
#
# O bucket "laudos" é privado. O app manda o código do paciente e o id do exame;
# o banco confere o dono (public.liberar_laudo, que só a chave secreta chama) e
# esta função assina o caminho com validade curta. A chave secreta fica só nas
# variáveis de ambiente da Vercel (SUPABASE_SECRET_KEY), nunca no app nem no repo.
# ---------------------------------------------------------------------------


# Nome de arquivo simples no bucket: UUID.pdf (portal novo) ou <timestamp>_<nome>.pdf (laudos antigos).
_CAMINHO_SEGURO = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,200}")


class PedidoLaudo(BaseModel):
    codigo: str = Field(min_length=1, max_length=64)
    exameId: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")  # nome em camelCase porque é o que o app envia


def _config_supabase() -> tuple[str, str]:
    url = os.environ.get("SUPABASE_URL", "https://wkmbkipygdjinlezlftt.supabase.co").rstrip("/")
    chave = os.environ.get("SUPABASE_SECRET_KEY", "")
    if not chave or not url.startswith("https://"):
        raise HTTPException(status_code=503, detail="Abrir laudos ainda não está configurado no servidor.")
    return url, chave


def _supabase_post(url: str, chave: str, caminho: str, corpo: dict):
    """POST JSON para o Supabase com a chave secreta. Devolve o JSON da resposta."""
    cabecalhos = {"apikey": chave, "Content-Type": "application/json"}
    if not chave.startswith("sb_secret_"):
        cabecalhos["Authorization"] = f"Bearer {chave}"  # chave antiga (service_role em JWT)
    pedido = urllib.request.Request(  # noqa: S310 (url sempre https, conferida em _config_supabase)
        url + caminho, data=json.dumps(corpo).encode(), headers=cabecalhos, method="POST"
    )
    with urllib.request.urlopen(pedido, timeout=10) as resposta:  # noqa: S310
        return json.loads(resposta.read() or b"null")


@app.post("/api/laudo-link")
def laudo_link(pedido: PedidoLaudo):
    codigo = normalizar_codigo(pedido.codigo)
    if not codigo:
        raise HTTPException(status_code=400, detail="Código do paciente inválido.")
    url, chave = _config_supabase()

    try:
        caminho = _supabase_post(url, chave, "/rest/v1/rpc/liberar_laudo", {"p_codigo": codigo, "p_exame_id": pedido.exameId})
        if not caminho or not isinstance(caminho, str):
            raise HTTPException(status_code=404, detail="Laudo não encontrado.")
        if not _CAMINHO_SEGURO.fullmatch(caminho) or ".." in caminho:
            log.error("Caminho de laudo inesperado no banco para o exame %s", pedido.exameId)
            raise HTTPException(status_code=404, detail="Laudo não encontrado.")
        assinado = _supabase_post(
            url,
            chave,
            "/storage/v1/object/sign/laudos/" + urllib.parse.quote(caminho, safe=""),
            {"expiresIn": VALIDADE_LINK},
        )
        link = (assinado or {}).get("signedURL") or (assinado or {}).get("signedUrl")
        if not link:
            raise ValueError("resposta sem signedURL")
    except HTTPException:
        raise
    except urllib.error.HTTPError as erro:
        if 400 <= erro.code < 500:
            # O banco recusou o pedido (exame de outro paciente, id que não existe): para o app é "não encontrado".
            log.warning("Supabase recusou o pedido do laudo %s com %s", pedido.exameId, erro.code)
            raise HTTPException(status_code=404, detail="Laudo não encontrado.") from None
        log.exception("Falha ao gerar link do laudo")
        raise HTTPException(status_code=502, detail="Não foi possível abrir o laudo agora. Tente de novo.") from None
    except (OSError, ValueError):  # URLError, timeout e conexão caída são OSError
        log.exception("Falha ao gerar link do laudo")
        raise HTTPException(status_code=502, detail="Não foi possível abrir o laudo agora. Tente de novo.") from None

    if link.startswith("/"):
        link = url + "/storage/v1" + link
    return {"url": link, "validade": VALIDADE_LINK}
