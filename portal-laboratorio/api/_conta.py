"""Rotas do paciente com conta, do compartilhamento com o médico e da limpeza diária.

Regra (LGPD): o servidor não guarda exames, só os segura em trânsito. Ver
docs/SEGURANCA-BANCO.md (fase 3) e supabase/fase3_2_contas_e_compartilhamento.sql.

Quem é quem:
- **Paciente logado.** O app manda o login (JWT do Supabase Auth) em `Authorization`.
  A API repassa esse login ao banco junto com a chave PUBLICÁVEL: quem confere o dono de
  cada exame é o banco (auth.uid() nas funções). A API não decide nada sobre o dono.
- **Chave secreta** (SUPABASE_SECRET_KEY, só na Vercel). Usada só para o que o banco não
  faz: assinar links do storage, apagar arquivos, apagar o login e chamar as funções
  reservadas à API (abrir compartilhamento, limpeza).
- **Médico.** Sem login. Manda o identificador de busca (tirado do código curto que o
  paciente mostra); recebe um link de 60 segundos para o arquivo cifrado. A chave para
  decifrar nunca passa pelo servidor.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import logging
import os
import re
import time
from datetime import datetime, timedelta, timezone
import urllib.error
import urllib.parse
import urllib.request

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, Request
from pydantic import BaseModel, Field

log = logging.getLogger("medcloud")
router = APIRouter()

# A chave publicável é pública (está no portal e no app); a variável só existe para trocar de projeto.
CHAVE_PUBLICAVEL_PADRAO = "sb_publishable__ArqbbdwN_zbCqkrRDcPXA_ZEKrmwYV"
VALIDADE_LAUDO = 300  # segundos do link do PDF para o app
VALIDADE_LEITURA = 60  # segundos do link do arquivo cifrado para o médico
LOTE_FILA = 100
TEMPO_LIMPEZA = 40  # segundos; a função da Vercel tem até 60 (vercel.json)
# Todo compartilhamento vence em 30 min e o link de envio vale 2 h: um arquivo cifrado com mais
# de 3 h no bucket é sobra (envio atrasado de um compartilhamento já apagado) e pode sumir.
IDADE_SOBRA = timedelta(hours=3)

_JWT = re.compile(r"[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")
_CAMINHO_SEGURO = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,200}")
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_ID_EXAME = re.compile(r"[A-Za-z0-9_-]{1,64}")
_BUCKETS = ("laudos", "compartilhamentos")

# Erros que as funções do banco levantam de propósito -> resposta para o app.
_ERROS_DO_BANCO = {
    "nao_logado": (401, "Entre de novo na sua conta."),
    "sem_conta": (409, "Sua conta ainda não está ligada a um código. Abra o app de novo."),
    "conta_de_laboratorio": (403, "Esta é uma conta de laboratório."),
    "limite_compartilhamentos": (429, "Você chegou ao limite de compartilhamentos. Encerre um ou tente mais tarde."),
    "busca_invalida": (400, "Pedido inválido."),
    "muitos_exames": (400, "Confirme no máximo 200 exames por vez."),
}


class Supabase:
    """Endereço e chaves do projeto, lidos das variáveis de ambiente a cada pedido."""

    def __init__(self) -> None:
        self.url = os.environ.get("SUPABASE_URL", "https://wkmbkipygdjinlezlftt.supabase.co").rstrip("/")
        self.secreta = os.environ.get("SUPABASE_SECRET_KEY", "")
        self.publicavel = os.environ.get("SUPABASE_PUBLISHABLE_KEY", CHAVE_PUBLICAVEL_PADRAO)
        if not self.secreta or not self.url.startswith("https://"):
            raise HTTPException(status_code=503, detail="Este recurso ainda não está configurado no servidor.")


def pedido(sb: Supabase, metodo: str, caminho: str, corpo=None, *, jwt: str | None = None):
    """Chama o Supabase. Com `jwt`, como o paciente (chave publicável); sem, com a chave secreta.

    Devolve o JSON da resposta (ou None). Erros do Supabase sobem como urllib.error.HTTPError.
    """
    if jwt:
        cabecalhos = {"apikey": sb.publicavel, "Authorization": f"Bearer {jwt}"}
    else:
        cabecalhos = {"apikey": sb.secreta}
        if not sb.secreta.startswith("sb_secret_"):
            cabecalhos["Authorization"] = f"Bearer {sb.secreta}"  # chave antiga (service_role em JWT)
    dados = None
    if corpo is not None:
        cabecalhos["Content-Type"] = "application/json"
        dados = json.dumps(corpo).encode()
    requisicao = urllib.request.Request(sb.url + caminho, data=dados, headers=cabecalhos, method=metodo)  # noqa: S310 (sempre https)
    try:
        with urllib.request.urlopen(requisicao, timeout=10) as resposta:  # noqa: S310
            return json.loads(resposta.read() or b"null")
    except urllib.error.HTTPError as erro:
        if not jwt and erro.code in (401, 403):
            # A chave secreta foi recusada (trocada ou errada): problema do servidor, não do paciente.
            log.error("Supabase recusou a chave secreta (%s) em %s %s", erro.code, metodo, caminho.split("?")[0])
            raise ChaveRecusada from None
        raise


class ChaveRecusada(RuntimeError):
    """A chave secreta do servidor foi recusada: vira 502, nunca "entre de novo"."""


def _rpc(sb: Supabase, funcao: str, corpo: dict, jwt: str | None = None):
    return pedido(sb, "POST", f"/rest/v1/rpc/{funcao}", corpo, jwt=jwt)


def _mensagem_do_banco(erro: urllib.error.HTTPError) -> str:
    try:
        return str(json.loads(erro.read() or b"{}").get("message") or "")
    except (ValueError, OSError, AttributeError):
        return ""


def _traduzir_erro(erro: Exception, o_que: str) -> HTTPException:
    """Erro do Supabase -> resposta curta, sem detalhe interno (o detalhe fica no log)."""
    if isinstance(erro, HTTPException):
        return erro
    if isinstance(erro, urllib.error.HTTPError):
        if erro.code in (401, 403):
            return HTTPException(status_code=401, detail="Entre de novo na sua conta.")
        mensagem = _mensagem_do_banco(erro)
        if mensagem in _ERROS_DO_BANCO:
            status, texto = _ERROS_DO_BANCO[mensagem]
            return HTTPException(status_code=status, detail=texto)
        # A mensagem vem do banco (texto controlado por nós, sem dado do paciente).
        log.warning("Supabase respondeu %s ao %s: %s", erro.code, o_que, mensagem[:200])
        if 400 <= erro.code < 500:
            return HTTPException(status_code=400, detail="Pedido recusado.")
    elif isinstance(erro, ChaveRecusada):
        pass  # já registrado em pedido()
    else:
        log.exception("Falha ao %s", o_que)
    return HTTPException(status_code=502, detail="O servidor não respondeu agora. Tente de novo.")


def _jwt(authorization: str | None) -> str:
    """Login do paciente no cabeçalho Authorization: Bearer <jwt>."""
    esquema, _, token = (authorization or "").partition(" ")
    if esquema.lower() != "bearer" or len(token) > 8192 or not _JWT.fullmatch(token):
        raise HTTPException(status_code=401, detail="Entre na sua conta para continuar.")
    return token


def _caminho_ok(caminho) -> bool:
    return isinstance(caminho, str) and bool(_CAMINHO_SEGURO.fullmatch(caminho)) and ".." not in caminho


def _caminho_apagavel(bucket, caminho) -> bool:
    """Nome que pode ser apagado com segurança: fica dentro do bucket, sem pasta nem "..".

    Laudos antigos (portal e app 2.0.0) têm nomes livres, com espaço ou acento; recusá-los
    deixaria o PDF para sempre no storage.
    """
    if bucket == "compartilhamentos":  # o banco só cria <uuid>.bin aqui
        return _caminho_ok(caminho)
    return (
        isinstance(caminho, str)
        and 0 < len(caminho) <= 300
        and ".." not in caminho
        and not any(c in "/" + chr(92) or ord(c) < 32 or ord(c) == 127 for c in caminho)
    )


def _link_completo(sb: Supabase, link: str) -> str:
    return sb.url + "/storage/v1" + link if link.startswith("/") else link


def _assinar_leitura(sb: Supabase, bucket: str, caminho: str, validade: int) -> str:
    resposta = pedido(
        sb, "POST", f"/storage/v1/object/sign/{bucket}/" + urllib.parse.quote(caminho, safe=""), {"expiresIn": validade}
    )
    link = (resposta or {}).get("signedURL") or (resposta or {}).get("signedUrl")
    if not link:
        raise ValueError("resposta sem signedURL")
    return _link_completo(sb, link)


def processar_fila(sb: Supabase, itens: list[dict]) -> int:
    """Apaga do storage os arquivos da fila e avisa o banco. O que falhar fica para a próxima vez."""
    por_bucket: dict[str, list[dict]] = {}
    # Item estranho (bucket ou caminho fora do padrão) não é apagado no storage, mas sai da fila:
    # se ficasse, travaria a frente da fila para sempre. Ele não pode vir do nosso banco.
    descartados: list[int] = []
    for item in itens or []:
        if not isinstance(item, dict) or not isinstance(item.get("fila_id"), int):
            log.error("Item sem id na fila de arquivos")
        elif item.get("bucket") in _BUCKETS and _caminho_apagavel(item["bucket"], item.get("caminho")):
            por_bucket.setdefault(item["bucket"], []).append(item)
        else:
            log.error("Item estranho na fila de arquivos descartado: %r", item["fila_id"])
            descartados.append(item["fila_id"])

    apagados: list[int] = []
    for bucket, lista in por_bucket.items():
        try:
            pedido(sb, "DELETE", f"/storage/v1/object/{bucket}", {"prefixes": [i["caminho"] for i in lista]})
            apagados.extend(i["fila_id"] for i in lista)
        except Exception:  # noqa: BLE001 (fica na fila para a próxima vez)
            log.exception("Falha ao apagar %d arquivo(s) do bucket %s", len(lista), bucket)
    if apagados or descartados:
        try:
            _rpc(sb, "arquivos_apagados", {"p_fila_ids": apagados + descartados})
        except Exception:  # noqa: BLE001
            # Os arquivos já sumiram; a próxima limpeza tenta apagar de novo e só confirma.
            log.exception("Falha ao avisar o banco dos arquivos apagados")
    return len(apagados)


def apagar_sobras(sb: Supabase, prazo: float) -> int:
    """Apaga do bucket de compartilhamentos os arquivos com mais de IDADE_SOBRA.

    Cobre o envio que chega depois de o compartilhamento já ter vencido e sido apagado (o link de
    envio vale 2 h): esse arquivo não tem linha no banco nem lugar na fila.
    """
    limite = datetime.now(timezone.utc) - IDADE_SOBRA
    apagados = 0
    for _ in range(10):
        if time.monotonic() > prazo:
            break
        lista = pedido(
            sb, "POST", "/storage/v1/object/list/compartilhamentos",
            {"prefix": "", "limit": LOTE_FILA, "offset": 0, "sortBy": {"column": "created_at", "order": "asc"}},
        ) or []
        velhos = []
        for objeto in lista:
            nome = objeto.get("name") if isinstance(objeto, dict) else None
            criado = _data(objeto.get("created_at")) if isinstance(objeto, dict) else None
            if criado is None or criado >= limite:
                break  # lista em ordem de criação: daqui em diante é tudo novo
            if _caminho_ok(nome):
                velhos.append(nome)
        if not velhos:
            break
        pedido(sb, "DELETE", "/storage/v1/object/compartilhamentos", {"prefixes": velhos})
        apagados += len(velhos)
        if len(velhos) < LOTE_FILA:
            break
    return apagados


def _data(texto) -> datetime | None:
    try:
        data = datetime.fromisoformat(str(texto).replace("Z", "+00:00"))
    except ValueError:
        return None
    return data if data.tzinfo else data.replace(tzinfo=timezone.utc)


def _vencer_e_apagar(sb: Supabase) -> None:
    """Apaga já os compartilhamentos vencidos e os arquivos deles, sem esperar a limpeza diária."""
    try:
        _rpc(sb, "limpar_expirados", {})
    except Exception:  # noqa: BLE001
        log.exception("Falha ao vencer compartilhamentos antigos")
    _esvaziar_fila(sb)


def _esvaziar_fila(sb: Supabase) -> None:
    """Um lote da fila, sem atrapalhar a resposta (o que sobrar, a limpeza diária apaga)."""
    try:
        processar_fila(sb, _rpc(sb, "arquivos_para_apagar", {"p_limite": LOTE_FILA}) or [])
    except Exception:  # noqa: BLE001
        log.exception("Falha ao esvaziar a fila de arquivos")


# ---------------------------------------------------------------------------
# Paciente logado: caixa de exames
# ---------------------------------------------------------------------------


class PedidoMeuLaudo(BaseModel):
    exameId: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


class PedidoConfirmar(BaseModel):
    exameIds: list[str] = Field(min_length=1, max_length=200)


@router.post("/api/caixa/laudo-link")
def caixa_laudo_link(pedido_: PedidoMeuLaudo, authorization: str | None = Header(None)):
    """Link de 5 minutos para baixar o PDF de um exame pendente da conta."""
    jwt = _jwt(authorization)
    sb = Supabase()
    try:
        caminho = _rpc(sb, "liberar_meu_laudo", {"p_exame_id": pedido_.exameId}, jwt=jwt)
        if not caminho:
            raise HTTPException(status_code=404, detail="Laudo não encontrado.")
        if not _caminho_ok(caminho):
            log.error("Caminho de laudo inesperado no banco para o exame %s", pedido_.exameId)
            raise HTTPException(status_code=404, detail="Laudo não encontrado.")
        return {"url": _assinar_leitura(sb, "laudos", caminho, VALIDADE_LAUDO), "validade": VALIDADE_LAUDO}
    except Exception as erro:  # noqa: BLE001 (tudo vira resposta curta)
        raise _traduzir_erro(erro, "gerar o link do laudo") from None


@router.post("/api/caixa/confirmar")
def caixa_confirmar(pedido_: PedidoConfirmar, authorization: str | None = Header(None)):
    """O app já salvou os exames no celular: o servidor apaga as linhas e os PDFs."""
    jwt = _jwt(authorization)
    if any(not _ID_EXAME.fullmatch(i) for i in pedido_.exameIds):
        raise HTTPException(status_code=422, detail="Pedido inválido.")
    sb = Supabase()
    try:
        fila = _rpc(sb, "confirmar_recebimento", {"p_exame_ids": pedido_.exameIds}, jwt=jwt) or []
    except Exception as erro:  # noqa: BLE001
        raise _traduzir_erro(erro, "confirmar o recebimento") from None
    # As linhas já sumiram; se apagar o PDF falhar agora, a limpeza diária apaga.
    processar_fila(sb, fila)
    return {"ok": True}


# ---------------------------------------------------------------------------
# Compartilhamento com o médico
# ---------------------------------------------------------------------------


class PedidoBusca(BaseModel):
    busca: str = Field(pattern=r"^[0-9a-f]{64}$")


class PedidoEncerrar(BaseModel):
    id: str = Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


@router.post("/api/compartilhamento")
def criar_compartilhamento(pedido_: PedidoBusca, authorization: str | None = Header(None)):
    """Cria o compartilhamento (30 min) e devolve o link para o app enviar o arquivo cifrado."""
    jwt = _jwt(authorization)
    sb = Supabase()
    try:
        linhas = _rpc(sb, "criar_compartilhamento", {"p_busca": pedido_.busca}, jwt=jwt) or []
        if not linhas or not _caminho_ok(linhas[0].get("caminho")):
            raise ValueError("resposta inesperada de criar_compartilhamento")
        linha = linhas[0]
        envio = pedido(
            sb, "POST", "/storage/v1/object/upload/sign/compartilhamentos/" + urllib.parse.quote(linha["caminho"], safe="")
        )
        link = (envio or {}).get("url")
        if not link:
            raise ValueError("resposta sem url de envio")
    except Exception as erro:  # noqa: BLE001
        raise _traduzir_erro(erro, "criar o compartilhamento") from None
    _vencer_e_apagar(sb)
    return {"id": linha["id"], "envio": _link_completo(sb, link), "expiraEm": linha["expira_em"]}


@router.post("/api/compartilhamento/encerrar")
def encerrar_compartilhamento(pedido_: PedidoEncerrar, authorization: str | None = Header(None)):
    jwt = _jwt(authorization)
    sb = Supabase()
    try:
        fila = _rpc(sb, "encerrar_compartilhamento", {"p_id": pedido_.id}, jwt=jwt) or []
    except Exception as erro:  # noqa: BLE001
        raise _traduzir_erro(erro, "encerrar o compartilhamento") from None
    processar_fila(sb, fila)
    return {"ok": True}


def _ip_da_origem(request: Request) -> str:
    """IP de quem chamou. Na Vercel, x-vercel-forwarded-for vem da própria plataforma."""
    for cabecalho in ("x-vercel-forwarded-for", "x-forwarded-for", "x-real-ip"):
        valor = (request.headers.get(cabecalho) or "").split(",")[0].strip()
        if valor:
            break
    else:
        valor = request.client.host if request.client else ""
    try:
        ip = ipaddress.ip_address(valor)
    except ValueError:
        return valor[:64] or "desconhecido"
    if ip.version == 6:
        # Uma pessoa costuma ter um /64 inteiro: contar por endereço deixaria trocar de IP à vontade.
        return str(ipaddress.ip_network(f"{ip}/64", strict=False))
    return str(ip)


def _origem(request: Request, sb: Supabase) -> str:
    """Quem está tentando abrir (para o limite de tentativas): HMAC do IP, nunca o IP."""
    segredo = os.environ.get("ORIGEM_SECRET") or sb.secreta
    return hmac.new(segredo.encode(), _ip_da_origem(request).encode(), hashlib.sha256).hexdigest()[:32]


@router.post("/api/compartilhamento/abrir")
def abrir_compartilhamento(pedido_: PedidoBusca, request: Request, depois: BackgroundTasks):
    """Página do médico: link de 60 segundos para o arquivo cifrado, se o código vale."""
    sb = Supabase()
    try:
        linhas = _rpc(sb, "abrir_compartilhamento", {"p_busca": pedido_.busca, "p_origem": _origem(request, sb)}) or []
        linha = linhas[0] if linhas else {}
        situacao = linha.get("situacao")
        if situacao == "bloqueado":
            raise HTTPException(status_code=429, detail="Muitas tentativas. Espere 15 minutos.")
        if situacao != "ok" or not _caminho_ok(linha.get("caminho")):
            raise HTTPException(status_code=404, detail="Código não encontrado ou expirado.")
        url = _assinar_leitura(sb, "compartilhamentos", linha["caminho"], VALIDADE_LEITURA)
    except Exception as erro:  # noqa: BLE001
        raise _traduzir_erro(erro, "abrir o compartilhamento") from None
    # Depois de responder ao médico: o que já venceu (deste ou de outros pacientes) sai do storage agora.
    depois.add_task(_vencer_e_apagar, sb)
    return {"url": url, "expiraEm": linha["expira_em"]}


# ---------------------------------------------------------------------------
# Conta: apagar (LGPD)
# ---------------------------------------------------------------------------


@router.post("/api/conta/apagar")
def apagar_conta(authorization: str | None = Header(None)):
    """Apaga tudo do paciente no servidor e o próprio login. Os exames no celular ficam."""
    jwt = _jwt(authorization)
    sb = Supabase()
    try:
        usuario = _rpc(sb, "apagar_minha_conta", {}, jwt=jwt)
        if not isinstance(usuario, str) or not _UUID.fullmatch(usuario):
            raise ValueError("resposta inesperada de apagar_minha_conta")
    except Exception as erro:  # noqa: BLE001
        raise _traduzir_erro(erro, "apagar a conta") from None
    # Os dados já sumiram. Agora o login; se falhar, o app pode pedir de novo (a função do banco
    # aceita ser chamada outra vez) e o log aponta qual login ficou para trás.
    try:
        pedido(sb, "DELETE", f"/auth/v1/admin/users/{usuario}")
    except urllib.error.HTTPError as erro:
        if erro.code != 404:  # 404: o login já não existe, que é o que se queria
            log.error("Dados apagados, mas o login %s não foi apagado (%s)", usuario, erro.code)
            raise HTTPException(status_code=502, detail="Seus dados foram apagados, mas a conta não. Tente de novo.") from None
    except Exception:  # noqa: BLE001
        log.exception("Dados apagados, mas o login %s não foi apagado", usuario)
        raise HTTPException(status_code=502, detail="Seus dados foram apagados, mas a conta não. Tente de novo.") from None
    _esvaziar_fila(sb)
    return {"ok": True}


# ---------------------------------------------------------------------------
# Limpeza diária (Vercel Cron, ver vercel.json)
# ---------------------------------------------------------------------------


@router.get("/api/limpeza")
def limpeza(authorization: str | None = Header(None)):
    """Apaga compartilhamentos vencidos, exames de mais de 30 dias e os arquivos da fila.

    A Vercel chama com `Authorization: Bearer <CRON_SECRET>` (variável de ambiente do projeto).
    """
    segredo = os.environ.get("CRON_SECRET", "")
    if len(segredo) < 16:
        raise HTTPException(status_code=503, detail="Limpeza não configurada.")
    if not hmac.compare_digest((authorization or "").encode(), f"Bearer {segredo}".encode()):
        raise HTTPException(status_code=401, detail="Não autorizado.")
    sb = Supabase()
    prazo = time.monotonic() + TEMPO_LIMPEZA
    try:
        resumo = _rpc(sb, "limpar_expirados", {}) or {}
        apagados = 0
        for _ in range(10):  # até 1.000 arquivos por vez; o resto fica para a próxima
            if time.monotonic() > prazo:
                log.warning("Limpeza parou no limite de tempo; o resto fica para a próxima")
                break
            itens = _rpc(sb, "arquivos_para_apagar", {"p_limite": LOTE_FILA}) or []
            feitos = processar_fila(sb, itens)
            apagados += feitos
            if itens and feitos == 0:
                log.error("Limpeza não conseguiu apagar nenhum dos %d arquivos da fila", len(itens))
                break
            if len(itens) < LOTE_FILA:
                break
        sobras = 0 if time.monotonic() > prazo else apagar_sobras(sb, prazo)
    except Exception as erro:  # noqa: BLE001
        raise _traduzir_erro(erro, "rodar a limpeza") from None
    return {
        "sobrasApagadas": sobras,
        "compartilhamentos": resumo.get("compartilhamentos", 0),
        "exames": resumo.get("exames", 0),
        "arquivosApagados": apagados,
    }
