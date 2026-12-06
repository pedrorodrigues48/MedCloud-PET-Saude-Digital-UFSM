"""Testes da API com PDFs gerados na hora (nenhum laudo real no repositório)."""

import pymupdf as fitz
import pytest
from fastapi.testclient import TestClient

import index

cliente = TestClient(index.app)


def pdf_de_texto(*linhas: str) -> bytes:
    documento = fitz.open()
    pagina = documento.new_page()
    for i, linha in enumerate(linhas):
        pagina.insert_text((50, 60 + 18 * i), linha, fontsize=10)
    return documento.tobytes()


def pdf_em_tabela(linhas: list[tuple[str, ...]], colunas=(50, 250, 330, 420)) -> bytes:
    """Cada célula é escrita separada, como nos laudos em formato de tabela."""
    documento = fitz.open()
    pagina = documento.new_page()
    for i, celulas in enumerate(linhas):
        for x, celula in zip(colunas, celulas, strict=False):
            pagina.insert_text((x, 60 + 20 * i), celula, fontsize=10)
    return documento.tobytes()


def enviar(conteudo: bytes, nome="laudo.pdf"):
    return cliente.post("/api/process-pdf", files={"file": (nome, conteudo, "application/pdf")})


def valores(resposta) -> dict[str, str]:
    return {d["nome"]: d["valor"] for d in resposta.json()["dadosClinicos"]}


def test_laudo_em_texto_corrido():
    resposta = enviar(
        pdf_de_texto(
            "LABORATORIO EXEMPLO - Emitido em 15/11/2026 08:30",
            "ID do Paciente: 510004",
            "HEMOGRAMA",
            "Hemoglobina ........: 13,5 g/dL      13,5 a 17,5",
            "Hematocrito ........: 41,0 %         39 a 50",
            "Leucocitos .........: 6.500 /mm3     4.000 a 10.000",
            "Linfocitos .........: 30 %  1.950 /mm3   900 a 2.900",
            "Plaquetas ..........: 250.000 /mm3   150.000 a 450.000",
            "Glicose ............: 92 mg/dL       70 a 99",
            "Vitamina D 25-OH ...: 32,1 ng/mL     30 a 100",
        )
    )
    assert resposta.status_code == 200
    assert resposta.json()["patientId"] == "510004"
    assert resposta.json()["semTexto"] is False
    assert valores(resposta) == {
        "Hemoglobina": "13.5",
        "Hematócrito": "41",
        "Leucócitos": "6500",
        "Plaquetas": "250000",
        "Glicose": "92",
        "Vitamina D": "32.1",
        "Linfócitos Absolutos": "1950",
    }


def test_laudo_em_tabela_junta_nome_e_valor_da_mesma_linha():
    resposta = enviar(
        pdf_em_tabela(
            [
                ("Exame", "Resultado", "Unidade", "Referencia"),
                ("Creatinina", "0,95", "mg/dL", "0,70 a 1,30"),
                ("Ureia", "32", "mg/dL", "15 a 45"),
                ("Potassio", "4,3", "mEq/L", "3,5 a 5,1"),
                ("TSH", "2,10", "uUI/mL", "0,40 a 4,00"),
            ]
        )
    )
    assert valores(resposta) == {"Creatinina": "0.95", "Ureia": "32", "Potássio": "4.3", "TSH": "2.1"}


def test_tabela_so_com_referencia_nao_inventa_resultado():
    resposta = enviar(
        pdf_em_tabela(
            [("Glicose", "70 a 99", "mg/dL"), ("Sodio", "135 a 145", "mEq/L")],
            colunas=(50, 250, 330),
        )
    )
    assert valores(resposta) == {}


def test_recusa_arquivo_que_nao_e_pdf():
    resposta = enviar(b"<html>oi</html>")
    assert resposta.status_code == 415


def test_recusa_pdf_grande_demais():
    resposta = enviar(b"%PDF-1.7\n" + b"0" * (index.TAMANHO_MAXIMO + 1))
    assert resposta.status_code == 413


def test_pdf_corrompido_nao_vaza_erro_interno():
    resposta = enviar(b"%PDF-1.7\nisso nao e um pdf de verdade")
    assert resposta.status_code == 422
    assert resposta.json() == {"detail": "Não foi possível ler este PDF."}


def test_pdf_sem_texto_avisa():
    documento = fitz.open()
    documento.new_page()
    resposta = enviar(documento.tobytes())
    assert resposta.status_code == 200
    assert resposta.json() == {"dadosClinicos": [], "patientId": None, "semTexto": True}


def test_pacs_devolve_so_o_endereco_sem_usuario_e_senha():
    resposta = enviar(pdf_de_texto("Acesse https://pacs.exemplo.com/viewer", "Usuario: joao123", "Senha: abc@123"))
    (pacs,) = resposta.json()["dadosClinicos"]
    assert pacs["tipo"] == "pacs"
    assert pacs["url"] == "https://pacs.exemplo.com/viewer"
    assert "senha" not in pacs and "usuario" not in pacs
    assert "abc@123" not in resposta.text and "joao123" not in resposta.text


def test_codigo_novo_do_paciente_no_pdf():
    resposta = enviar(pdf_de_texto("Código do paciente: abcd-efgh-jkmn-pqrs-tvwx-yz01-2345", "Glicose 90 mg/dL"))
    assert resposta.json()["patientId"] == "ABCDEFGHJKMNPQRSTVWXYZ012345"


@pytest.mark.parametrize("rota", ["/api/process-pdf", "/api/parse-pdf"])
def test_as_duas_rotas_existem(rota):
    resposta = cliente.post(rota, files={"file": ("a.pdf", pdf_de_texto("Ureia 30 mg/dL"), "application/pdf")})
    assert resposta.status_code == 200


def test_cors_fechado_por_padrao():
    resposta = cliente.options(
        "/api/process-pdf",
        headers={"Origin": "https://site-qualquer.com", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in resposta.headers


# ---------------------------------------------------------------------------
# /api/laudo-link: o Supabase é simulado; nada sai da máquina.
# ---------------------------------------------------------------------------

CODIGO = "ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345"


@pytest.fixture
def supabase_falso(monkeypatch):
    chamadas = []
    respostas = {
        "/rest/v1/rpc/liberar_laudo": "uuid-do-laudo.pdf",
        "/storage/v1/object/sign/laudos/uuid-do-laudo.pdf": {"signedURL": "/object/sign/laudos/uuid-do-laudo.pdf?token=t"},
    }

    def post(url, chave, caminho, corpo):
        chamadas.append((url, chave, caminho, corpo))
        return respostas[caminho]

    monkeypatch.setenv("SUPABASE_URL", "https://projeto.supabase.co")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_teste")
    monkeypatch.setattr(index, "_supabase_post", post)
    return chamadas, respostas


def test_laudo_link_devolve_link_assinado_curto(supabase_falso):
    chamadas, _ = supabase_falso
    resposta = cliente.post("/api/laudo-link", json={"codigo": CODIGO.lower(), "exameId": "42"})
    assert resposta.status_code == 200
    assert resposta.json() == {
        "url": "https://projeto.supabase.co/storage/v1/object/sign/laudos/uuid-do-laudo.pdf?token=t",
        "validade": 300,
    }
    rpc, assinatura = chamadas
    assert rpc[3] == {"p_codigo": "ABCDEFGHJKMNPQRSTVWXYZ012345", "p_exame_id": "42"}
    assert assinatura[3] == {"expiresIn": 300}


def test_laudo_link_de_outro_paciente_da_404(supabase_falso):
    _, respostas = supabase_falso
    respostas["/rest/v1/rpc/liberar_laudo"] = None
    resposta = cliente.post("/api/laudo-link", json={"codigo": CODIGO, "exameId": "42"})
    assert resposta.status_code == 404


@pytest.mark.parametrize(
    "corpo",
    [
        {"codigo": "510004", "exameId": "42"},  # ID antigo não abre laudo
        {"codigo": "ABCD", "exameId": "42"},
        {"codigo": CODIGO, "exameId": "../outro"},
        {"codigo": CODIGO},
    ],
)
def test_laudo_link_recusa_pedido_invalido(supabase_falso, corpo):
    chamadas, _ = supabase_falso
    resposta = cliente.post("/api/laudo-link", json=corpo)
    assert resposta.status_code in (400, 422)
    assert chamadas == []


def test_laudo_link_sem_chave_configurada(monkeypatch):
    monkeypatch.delenv("SUPABASE_SECRET_KEY", raising=False)
    resposta = cliente.post("/api/laudo-link", json={"codigo": CODIGO, "exameId": "42"})
    assert resposta.status_code == 503


def test_laudo_link_falha_do_supabase_nao_vaza_detalhe(supabase_falso, monkeypatch):
    import urllib.error

    def quebra(*_):
        raise urllib.error.URLError("segredo interno")

    monkeypatch.setattr(index, "_supabase_post", quebra)
    resposta = cliente.post("/api/laudo-link", json={"codigo": CODIGO, "exameId": "42"})
    assert resposta.status_code == 502
    assert "segredo" not in resposta.text


@pytest.mark.parametrize("caminho", ["../outro-bucket/x.pdf", "a/b.pdf", "x.pdf?download", ""])
def test_laudo_link_nao_assina_caminho_estranho(supabase_falso, caminho):
    chamadas, respostas = supabase_falso
    respostas["/rest/v1/rpc/liberar_laudo"] = caminho
    resposta = cliente.post("/api/laudo-link", json={"codigo": CODIGO, "exameId": "42"})
    assert resposta.status_code == 404
    assert len(chamadas) <= 1  # nunca chega a pedir a assinatura


def test_recusa_cedo_corpo_grande_pelo_content_length():
    resposta = cliente.post(
        "/api/process-pdf",
        content=b"x",
        headers={"content-length": str(index.TAMANHO_MAXIMO * 2), "content-type": "application/pdf"},
    )
    assert resposta.status_code == 413


def test_texto_comum_nao_vira_acesso_pacs():
    resposta = enviar(pdf_de_texto("Paciente: Ana Pinheiro", "Protocolo de coleta padrão", "https://laboratorio.exemplo.com"))
    assert all(d["tipo"] != "pacs" for d in resposta.json()["dadosClinicos"])


def test_laudo_link_recusado_pelo_banco_da_404(supabase_falso, monkeypatch):
    import urllib.error

    def recusa(*_):
        raise urllib.error.HTTPError("https://projeto.supabase.co", 400, "Bad Request", {}, None)

    monkeypatch.setattr(index, "_supabase_post", recusa)
    resposta = cliente.post("/api/laudo-link", json={"codigo": CODIGO, "exameId": "42"})
    assert resposta.status_code == 404


def test_laudo_link_conexao_caida_da_502(supabase_falso, monkeypatch):
    def cai(*_):
        raise ConnectionResetError("conexão caiu")

    monkeypatch.setattr(index, "_supabase_post", cai)
    resposta = cliente.post("/api/laudo-link", json={"codigo": CODIGO, "exameId": "42"})
    assert resposta.status_code == 502
    assert "caiu" not in resposta.text
