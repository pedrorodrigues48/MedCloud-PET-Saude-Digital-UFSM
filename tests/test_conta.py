"""Rotas do paciente com conta, do compartilhamento e da limpeza. O Supabase é simulado; nada sai da máquina."""

import io
import json
import urllib.error
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import _conta
import index

cliente = TestClient(index.app)

JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJhLWZhbHNh"
LOGIN = {"Authorization": f"Bearer {JWT}"}
BUSCA = "ab" * 32
UUID = "11111111-2222-3333-4444-555555555555"


def erro_http(codigo: int, mensagem: str = "") -> urllib.error.HTTPError:
    corpo = io.BytesIO(json.dumps({"message": mensagem}).encode())
    return urllib.error.HTTPError("https://projeto.supabase.co", codigo, "erro", {}, corpo)


class SupabaseFalso:
    """Responde pelo (método, caminho) e guarda cada chamada (com ou sem o login do paciente)."""

    def __init__(self):
        self.chamadas = []
        self.respostas = {}

    def __call__(self, sb, metodo, caminho, corpo=None, *, jwt=None):
        self.chamadas.append({"metodo": metodo, "caminho": caminho, "corpo": corpo, "jwt": jwt})
        resposta = self.respostas.get((metodo, caminho))
        if isinstance(resposta, Exception):
            raise resposta
        return resposta

    def chamou(self, metodo, caminho):
        return [c for c in self.chamadas if c["metodo"] == metodo and c["caminho"] == caminho]


@pytest.fixture
def supabase(monkeypatch):
    falso = SupabaseFalso()
    monkeypatch.setenv("SUPABASE_URL", "https://projeto.supabase.co")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_teste")
    monkeypatch.setattr(_conta, "pedido", falso)
    return falso


# --- login -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "cabecalho",
    [{}, {"Authorization": "Basic abc"}, {"Authorization": "Bearer nao-e-jwt"}, {"Authorization": "Bearer " + "a" * 9000}],
)
def test_rotas_do_paciente_exigem_login(supabase, cabecalho):
    for rota, corpo in [
        ("/api/caixa/laudo-link", {"exameId": "1"}),
        ("/api/caixa/confirmar", {"exameIds": ["1"]}),
        ("/api/compartilhamento", {"busca": BUSCA}),
        ("/api/compartilhamento/encerrar", {"id": UUID}),
        ("/api/conta/apagar", None),
    ]:
        resposta = cliente.post(rota, json=corpo, headers=cabecalho)
        assert resposta.status_code == 401, rota
    assert supabase.chamadas == []


def test_sem_chave_secreta_responde_503(monkeypatch):
    monkeypatch.delenv("SUPABASE_SECRET_KEY", raising=False)
    assert cliente.post("/api/caixa/laudo-link", json={"exameId": "1"}, headers=LOGIN).status_code == 503


def test_login_vencido_vira_401(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/liberar_meu_laudo")] = erro_http(401)
    assert cliente.post("/api/caixa/laudo-link", json={"exameId": "1"}, headers=LOGIN).status_code == 401


# --- caixa -------------------------------------------------------------------------------


def test_laudo_da_caixa_pergunta_ao_banco_com_o_login_e_assina_com_a_chave(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/liberar_meu_laudo")] = f"{UUID}.pdf"
    supabase.respostas[("POST", f"/storage/v1/object/sign/laudos/{UUID}.pdf")] = {"signedURL": "/object/sign/laudos/x?token=t"}

    resposta = cliente.post("/api/caixa/laudo-link", json={"exameId": "42"}, headers=LOGIN)

    assert resposta.status_code == 200
    assert resposta.json() == {"url": "https://projeto.supabase.co/storage/v1/object/sign/laudos/x?token=t", "validade": 300}
    rpc, assinatura = supabase.chamadas
    assert rpc["jwt"] == JWT and rpc["corpo"] == {"p_exame_id": "42"}  # o banco confere o dono
    assert assinatura["jwt"] is None and assinatura["corpo"] == {"expiresIn": 300}  # chave secreta só para assinar


def test_laudo_de_outro_paciente_da_404(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/liberar_meu_laudo")] = None
    assert cliente.post("/api/caixa/laudo-link", json={"exameId": "42"}, headers=LOGIN).status_code == 404
    assert len(supabase.chamadas) == 1


@pytest.mark.parametrize("caminho", ["../outro.pdf", "a/b.pdf", "x" * 300])
def test_nao_assina_caminho_estranho(supabase, caminho):
    supabase.respostas[("POST", "/rest/v1/rpc/liberar_meu_laudo")] = caminho
    assert cliente.post("/api/caixa/laudo-link", json={"exameId": "42"}, headers=LOGIN).status_code == 404
    assert len(supabase.chamadas) == 1


def test_confirmar_apaga_os_pdfs_e_avisa_o_banco(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/confirmar_recebimento")] = [
        {"fila_id": 7, "bucket": "laudos", "caminho": f"{UUID}.pdf"},
        {"fila_id": 8, "bucket": "laudos", "caminho": "../fora.pdf"},  # nunca apaga caminho estranho
    ]

    resposta = cliente.post("/api/caixa/confirmar", json={"exameIds": ["1", "2"]}, headers=LOGIN)

    assert resposta.status_code == 200
    confirmar, apagar, avisar = supabase.chamadas
    assert confirmar["jwt"] == JWT and confirmar["corpo"] == {"p_exame_ids": ["1", "2"]}
    assert apagar["metodo"] == "DELETE" and apagar["caminho"] == "/storage/v1/object/laudos"
    assert apagar["corpo"] == {"prefixes": [f"{UUID}.pdf"]} and apagar["jwt"] is None
    assert avisar["caminho"] == "/rest/v1/rpc/arquivos_apagados" and avisar["corpo"] == {"p_fila_ids": [7]}


def test_confirmar_responde_ok_mesmo_se_apagar_o_pdf_falhar(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/confirmar_recebimento")] = [{"fila_id": 7, "bucket": "laudos", "caminho": "a.pdf"}]
    supabase.respostas[("DELETE", "/storage/v1/object/laudos")] = OSError("caiu")

    resposta = cliente.post("/api/caixa/confirmar", json={"exameIds": ["1"]}, headers=LOGIN)

    assert resposta.status_code == 200  # a linha já sumiu; a limpeza diária apaga o PDF
    assert not supabase.chamou("POST", "/rest/v1/rpc/arquivos_apagados")


@pytest.mark.parametrize("ids", [[], ["a b"], ["x" * 65], ["1"] * 201])
def test_confirmar_recusa_lista_invalida(supabase, ids):
    assert cliente.post("/api/caixa/confirmar", json={"exameIds": ids}, headers=LOGIN).status_code == 422
    assert supabase.chamadas == []


# --- compartilhamento --------------------------------------------------------------------


def test_criar_compartilhamento_devolve_link_de_envio(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/criar_compartilhamento")] = [
        {"id": UUID, "caminho": f"{UUID}.bin", "expira_em": "2026-12-08T21:00:00+00:00"}
    ]
    supabase.respostas[("POST", f"/storage/v1/object/upload/sign/compartilhamentos/{UUID}.bin")] = {
        "url": f"/object/upload/sign/compartilhamentos/{UUID}.bin?token=t"
    }

    resposta = cliente.post("/api/compartilhamento", json={"busca": BUSCA}, headers=LOGIN)

    assert resposta.status_code == 200
    assert resposta.json() == {
        "id": UUID,
        "envio": f"https://projeto.supabase.co/storage/v1/object/upload/sign/compartilhamentos/{UUID}.bin?token=t",
        "expiraEm": "2026-12-08T21:00:00+00:00",
    }
    assert supabase.chamadas[0]["jwt"] == JWT and supabase.chamadas[0]["corpo"] == {"p_busca": BUSCA}


@pytest.mark.parametrize("busca", ["AB" * 32, "ab" * 31, "zz" * 32, ""])
def test_criar_recusa_busca_invalida(supabase, busca):
    assert cliente.post("/api/compartilhamento", json={"busca": busca}, headers=LOGIN).status_code == 422
    assert supabase.chamadas == []


@pytest.mark.parametrize(
    "mensagem, status",
    [("limite_compartilhamentos", 429), ("sem_conta", 409), ("conta_de_laboratorio", 403), ("detalhe interno", 400)],
)
def test_erros_do_banco_viram_resposta_curta(supabase, mensagem, status):
    supabase.respostas[("POST", "/rest/v1/rpc/criar_compartilhamento")] = erro_http(400, mensagem)
    resposta = cliente.post("/api/compartilhamento", json={"busca": BUSCA}, headers=LOGIN)
    assert resposta.status_code == status
    assert mensagem not in resposta.json()["detail"]  # o texto do banco nunca vai para o app


def test_falha_de_rede_vira_502_sem_detalhe(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/criar_compartilhamento")] = OSError("conexão recusada em 10.0.0.1")
    resposta = cliente.post("/api/compartilhamento", json={"busca": BUSCA}, headers=LOGIN)
    assert resposta.status_code == 502
    assert "10.0.0.1" not in resposta.text


def test_encerrar_apaga_o_pacote(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/encerrar_compartilhamento")] = [
        {"fila_id": 3, "bucket": "compartilhamentos", "caminho": f"{UUID}.bin"}
    ]
    assert cliente.post("/api/compartilhamento/encerrar", json={"id": UUID}, headers=LOGIN).status_code == 200
    assert supabase.chamou("DELETE", "/storage/v1/object/compartilhamentos")[0]["corpo"] == {"prefixes": [f"{UUID}.bin"]}


def test_medico_abre_sem_login_e_recebe_link_curto(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/abrir_compartilhamento")] = [
        {"situacao": "ok", "caminho": f"{UUID}.bin", "expira_em": "2026-12-08T21:00:00+00:00"}
    ]
    supabase.respostas[("POST", f"/storage/v1/object/sign/compartilhamentos/{UUID}.bin")] = {"signedURL": "/object/sign/c?token=t"}

    resposta = cliente.post(
        "/api/compartilhamento/abrir", json={"busca": BUSCA}, headers={"x-forwarded-for": "200.1.2.3, 10.0.0.1"}
    )

    assert resposta.status_code == 200
    assert resposta.json() == {
        "url": "https://projeto.supabase.co/storage/v1/object/sign/c?token=t",
        "expiraEm": "2026-12-08T21:00:00+00:00",
    }
    abrir, assinar = supabase.chamadas
    assert abrir["jwt"] is None and abrir["corpo"]["p_busca"] == BUSCA
    origem = abrir["corpo"]["p_origem"]
    assert len(origem) == 32 and "200.1.2.3" not in origem  # nunca o IP em si
    assert assinar["corpo"] == {"expiresIn": 60}


def test_origem_e_a_mesma_para_o_mesmo_ip_e_muda_com_o_ip(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/abrir_compartilhamento")] = [{"situacao": "nao_encontrado"}]
    for ip in ["200.1.2.3", "200.1.2.3", "200.1.2.4"]:
        cliente.post("/api/compartilhamento/abrir", json={"busca": BUSCA}, headers={"x-forwarded-for": ip})
    a, b, c = (ch["corpo"]["p_origem"] for ch in supabase.chamadas)
    assert a == b != c


@pytest.mark.parametrize("situacao, status", [("nao_encontrado", 404), ("bloqueado", 429)])
def test_medico_codigo_errado_ou_bloqueado(supabase, situacao, status):
    supabase.respostas[("POST", "/rest/v1/rpc/abrir_compartilhamento")] = [{"situacao": situacao, "caminho": None}]
    assert cliente.post("/api/compartilhamento/abrir", json={"busca": BUSCA}).status_code == status
    assert len(supabase.chamadas) == 1  # não assina nada


# --- conta -------------------------------------------------------------------------------


def test_apagar_conta_apaga_dados_e_login(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/apagar_minha_conta")] = UUID
    supabase.respostas[("POST", "/rest/v1/rpc/arquivos_para_apagar")] = [
        {"fila_id": 1, "bucket": "laudos", "caminho": "a.pdf"},
        {"fila_id": 2, "bucket": "compartilhamentos", "caminho": "b.bin"},
    ]

    assert cliente.post("/api/conta/apagar", headers=LOGIN).status_code == 200

    assert supabase.chamadas[0]["jwt"] == JWT  # quem é o usuário vem do banco, não do pedido
    apagar_login = supabase.chamou("DELETE", f"/auth/v1/admin/users/{UUID}")
    assert len(apagar_login) == 1 and apagar_login[0]["jwt"] is None
    assert supabase.chamou("POST", "/rest/v1/rpc/arquivos_apagados")[0]["corpo"] == {"p_fila_ids": [1, 2]}


def test_apagar_conta_nao_apaga_login_com_resposta_estranha(supabase):
    supabase.respostas[("POST", "/rest/v1/rpc/apagar_minha_conta")] = "../../admin"
    assert cliente.post("/api/conta/apagar", headers=LOGIN).status_code == 502
    assert not [c for c in supabase.chamadas if c["metodo"] == "DELETE"]


# --- limpeza -----------------------------------------------------------------------------


def test_limpeza_exige_o_segredo_do_cron(supabase, monkeypatch):
    monkeypatch.delenv("CRON_SECRET", raising=False)
    assert cliente.get("/api/limpeza").status_code == 503
    monkeypatch.setenv("CRON_SECRET", "segredo-de-teste-123")
    assert cliente.get("/api/limpeza").status_code == 401
    assert cliente.get("/api/limpeza", headers={"Authorization": "Bearer errado"}).status_code == 401
    assert supabase.chamadas == []


def test_limpeza_apaga_vencidos_e_esvazia_a_fila(supabase, monkeypatch):
    monkeypatch.setenv("CRON_SECRET", "segredo-de-teste-123")
    supabase.respostas[("POST", "/rest/v1/rpc/limpar_expirados")] = {"compartilhamentos": 2, "exames": 1, "fila": 3}
    supabase.respostas[("POST", "/rest/v1/rpc/arquivos_para_apagar")] = [
        {"fila_id": 1, "bucket": "laudos", "caminho": "a.pdf"},
        {"fila_id": 2, "bucket": "compartilhamentos", "caminho": "b.bin"},
        {"fila_id": 3, "bucket": "compartilhamentos", "caminho": "c.bin"},
    ]

    resposta = cliente.get("/api/limpeza", headers={"Authorization": "Bearer segredo-de-teste-123"})

    assert resposta.status_code == 200
    assert resposta.json() == {"compartilhamentos": 2, "exames": 1, "arquivosApagados": 3}
    assert supabase.chamou("DELETE", "/storage/v1/object/compartilhamentos")[0]["corpo"] == {"prefixes": ["b.bin", "c.bin"]}


def test_cron_configurado_na_vercel():
    config = json.loads((Path(index.__file__).resolve().parents[1] / "vercel.json").read_text(encoding="utf-8"))
    assert {"path": "/api/limpeza", "schedule": "0 7 * * *"} in config["crons"]
