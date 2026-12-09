// Página do médico: abre o pacote cifrado que o paciente compartilhou no app.
//
// Formato (docs/SEGURANCA-BANCO.md, "Compartilhamento com o médico"):
//   código curto: 16 caracteres base32 Crockford; vem no # do QR (o # não chega ao servidor);
//   HKDF-SHA256(código, sal "medcloud-compartilhamento-v1"): info "chave" -> AES-256-GCM;
//   info "busca" -> identificador (hex) que vai para a API;
//   arquivo: 0x01 + IV (12 bytes) + texto cifrado com a etiqueta GCM.
// A chave nunca sai deste navegador. Nada é guardado: ao vencer, a página apaga tudo da memória e da tela.

'use strict';

const SAL = 'medcloud-compartilhamento-v1';
const CODIGO_VALIDO = /^[0-9A-HJKMNP-TV-Z]{16}$/;
const LIMITE_LOCAL_MS = 30 * 60 * 1000; // nunca mais que 30 min abertos, mesmo com relógio errado

const el = (id) => document.getElementById(id);

let relogio = null;
let fimEm = 0;
let linksPdf = []; // blob: URLs, revogados ao fechar
let camera = null; // { stream, quadro }
let abrindo = false;
let ligandoCamera = false;

/** Erro com texto pronto para o médico ler (os outros viram uma mensagem genérica). */
class Aviso extends Error {}

// ---------------------------------------------------------------------------
// Código e cifra
// ---------------------------------------------------------------------------

/** Mesma regra do app: maiúsculas, sem hífen/espaço, I e L viram 1, O vira 0. */
function normalizarCodigo(texto) {
    const limpo = String(texto || '')
        .toUpperCase()
        .replace(/[^0-9A-Z]/g, '')
        .replace(/[IL]/g, '1')
        .replace(/O/g, '0');
    return CODIGO_VALIDO.test(limpo) ? limpo : null;
}

/** Tira o código de um texto lido no QR (endereço com #código) ou digitado. */
function codigoDoTexto(texto) {
    const t = String(texto || '').trim();
    const depoisDoHash = t.includes('#') ? t.slice(t.lastIndexOf('#') + 1) : t;
    return normalizarCodigo(depoisDoHash);
}

async function derivar(codigo) {
    const bytes = (t) => new TextEncoder().encode(t);
    const base = await crypto.subtle.importKey('raw', bytes(codigo), 'HKDF', false, ['deriveBits', 'deriveKey']);
    const params = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: bytes(SAL), info: bytes(info) });
    const chave = await crypto.subtle.deriveKey(params('chave'), base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits(params('busca'), base, 256));
    const busca = Array.from(bits, (b) => b.toString(16).padStart(2, '0')).join('');
    return { chave, busca };
}

async function decifrar(pacote, chave) {
    if (pacote.length < 1 + 12 + 16 || pacote[0] !== 1) throw new Error('pacote');
    const aberto = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: pacote.subarray(1, 13) }, chave, pacote.subarray(13));
    return JSON.parse(new TextDecoder().decode(aberto));
}

// ---------------------------------------------------------------------------
// Abrir
// ---------------------------------------------------------------------------

function avisar(texto) {
    const aviso = el('avisoCodigo');
    aviso.textContent = texto;
    aviso.hidden = !texto;
}

async function abrir(codigo) {
    if (abrindo || fimEm) return; // um de cada vez
    abrindo = true;
    avisar('');
    const botao = el('btnAbrir');
    botao.disabled = true;
    botao.textContent = 'Abrindo…';
    try {
        const { chave, busca } = await derivar(codigo);
        const resposta = await fetch('/api/compartilhamento/abrir', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ busca }),
            cache: 'no-store',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
        });
        if (resposta.status === 404) throw new Aviso('Código não encontrado ou já expirado. Confira com o paciente.');
        if (resposta.status === 429) throw new Aviso('Muitas tentativas com código errado. Espere 15 minutos.');
        if (!resposta.ok) throw new Aviso('O servidor não respondeu agora. Tente de novo.');
        const { url, expiraEm } = await resposta.json();
        if (typeof url !== 'string' || !url.startsWith('https://')) throw new Aviso('Resposta inválida do servidor.');

        const arquivo = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!arquivo.ok) throw new Aviso('O arquivo não está mais disponível. Peça ao paciente um novo código.');
        let conteudo;
        try {
            conteudo = await decifrar(new Uint8Array(await arquivo.arrayBuffer()), chave);
        } catch {
            throw new Aviso('Não foi possível abrir os exames com este código.');
        }
        const expira = Date.parse(expiraEm);
        fimEm = Math.min(Number.isFinite(expira) ? expira : Infinity, Date.now() + LIMITE_LOCAL_MS);
        mostrarExames(conteudo);
    } catch (erro) {
        if (fimEm) {
            // falhou depois de abrir: não deixa nada para trás e volta para o código
            limpar();
            el('telaExames').hidden = true;
            el('telaCodigo').hidden = false;
        }
        avisar(erro instanceof Aviso ? erro.message : 'Sem conexão ou o servidor não respondeu. Tente de novo.');
        el('campoCodigo').focus();
    } finally {
        abrindo = false;
        botao.disabled = false;
        botao.innerHTML = '<i class="ph ph-lock-key-open" aria-hidden="true"></i> Abrir exames';
    }
}

// ---------------------------------------------------------------------------
// Mostrar (só textContent: nada do pacote vira HTML)
// ---------------------------------------------------------------------------

function criar(tag, classe, texto) {
    const no = document.createElement(tag);
    if (classe) no.className = classe;
    if (texto !== undefined && texto !== null) no.textContent = String(texto);
    return no;
}

function pdfDoBase64(base64) {
    let binario;
    try {
        binario = atob(base64);
    } catch {
        return null; // PDF danificado: o cartão avisa, o resto aparece
    }
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') return null;
    const link = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    linksPdf.push(link);
    return link;
}

const CORES = { Laboratoriais: '#8f7cc7', Imagem: '#4a8fd1', 'Anatomopatológicos': '#e3b23c' };

/** Link do visualizador de imagens: só https, sem usuário/senha embutidos no endereço. */
function enderecoPacs(d) {
    if (!d || d.tipo !== 'pacs' || typeof d.url !== 'string') return null;
    try {
        const url = new URL(d.url);
        if (url.protocol !== 'https:' || url.username || url.password) return null;
        return url;
    } catch {
        return null;
    }
}

function cartaoExame(exame) {
    const item = criar('li', 'exame');
    const topo = criar('div', 'exame-topo');
    const marcador = criar('span', 'exame-marcador');
    marcador.style.background = Object.hasOwn(CORES, exame.categoria) ? CORES[exame.categoria] : '#9aa3a0';
    topo.append(marcador, criar('h2', 'exame-nome', exame.nome || 'Laudo'));
    item.append(topo, criar('p', 'exame-meta', `${exame.categoria || 'Outros'} · ${exame.data || 'sem data'}`));

    const dados = Array.isArray(exame.dadosClinicos) ? exame.dadosClinicos : [];
    const valores = dados.filter((d) => d && d.nome && d.tipo !== 'pacs');
    if (valores.length) {
        const tabela = criar('table', 'exame-valores');
        const cab = criar('tr');
        ['Exame', 'Resultado', 'Referência'].forEach((t) => cab.append(criar('th', '', t)));
        tabela.append(criar('thead'), criar('tbody'));
        tabela.tHead.append(cab);
        for (const d of valores) {
            const linha = criar('tr');
            linha.append(
                criar('td', '', d.nome),
                criar('td', 'valor', `${d.valor ?? ''}${d.uni ? ` ${d.uni}` : ''}`),
                criar('td', '', d.ref || ''),
            );
            tabela.tBodies[0].append(linha);
        }
        item.append(tabela);
    }

    const acoes = criar('div', 'exame-acoes');
    if (typeof exame.pdf === 'string' && exame.pdf) {
        const link = pdfDoBase64(exame.pdf);
        if (!link) acoes.append(criar('p', 'exame-meta', 'O PDF deste exame veio danificado.'));
        if (link) {
            const a = criar('a', 'btn-outline');
            a.href = link;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.innerHTML = '<i class="ph ph-file-pdf" aria-hidden="true"></i> ';
            a.append(document.createTextNode('Ver o PDF do laudo'));
            acoes.append(a);
        }
    }
    const pacs = dados.map(enderecoPacs).find(Boolean);
    if (pacs) {
        const a = criar('a', 'btn-outline');
        a.href = pacs.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.innerHTML = '<i class="ph ph-image" aria-hidden="true"></i> ';
        // O endereço aparece inteiro: o médico confere o site antes de digitar o login do laudo.
        a.append(document.createTextNode(`Imagens no site externo ${pacs.hostname}`));
        acoes.append(a);
    }
    if (acoes.childElementCount) item.append(acoes);
    return item;
}

function mostrarExames(conteudo) {
    const exames = Array.isArray(conteudo && conteudo.exames) ? conteudo.exames.filter((e) => e && typeof e === 'object') : [];
    const lista = el('listaExames');
    lista.replaceChildren(...exames.map(cartaoExame));
    el('tituloExames').textContent = exames.length === 1 ? '1 exame' : `${exames.length} exames`;
    el('resumoExames').textContent = 'Compartilhados pelo paciente pelo app MedCloud.';

    fecharCamera();
    el('telaCodigo').hidden = true;
    el('telaFim').hidden = true;
    el('telaExames').hidden = false;
    el('tituloExames').focus();
    clearInterval(relogio);
    relogio = setInterval(atualizarTempo, 1000);
    atualizarTempo();
}

function atualizarTempo() {
    const resta = fimEm - Date.now();
    if (resta <= 0) {
        fechar('O tempo acabou. Para ver de novo, peça ao paciente um novo código.');
        return;
    }
    const s = Math.floor(resta / 1000);
    el('tempoRestante').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Apaga tudo: tela, links dos PDFs e o campo do código. */
function fechar(motivo) {
    limpar();
    el('telaExames').hidden = true;
    el('telaCodigo').hidden = true;
    el('telaFim').hidden = false;
    el('motivoFim').textContent = motivo;
    el('telaFim').querySelector('h1').focus();
}

function limpar() {
    clearInterval(relogio);
    relogio = null;
    fimEm = 0;
    el('listaExames').replaceChildren();
    linksPdf.forEach((link) => URL.revokeObjectURL(link));
    linksPdf = [];
    el('campoCodigo').value = '';
}

// ---------------------------------------------------------------------------
// Câmera (leitor do navegador quando existe; senão, jsQR)
// ---------------------------------------------------------------------------

async function abrirCamera() {
    if (camera || ligandoCamera) return;
    avisar('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        avisar('Este navegador não dá acesso à câmera. Digite o código.');
        return;
    }
    let stream;
    ligandoCamera = true;
    try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch {
        avisar('Sem permissão para usar a câmera. Digite o código ou libere a câmera no navegador.');
        return;
    } finally {
        ligandoCamera = false;
    }
    if (document.visibilityState === 'hidden' || fimEm) {
        stream.getTracks().forEach((t) => t.stop()); // a página saiu enquanto a câmera ligava
        return;
    }
    const video = el('video');
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    el('areaCamera').hidden = false;
    el('btnCamera').hidden = true;

    let detector = null;
    try {
        detector = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    } catch {
        detector = null; // sem leitor do navegador: usa o jsQR
    }
    const tela = document.createElement('canvas');
    const ctx = tela.getContext('2d', { willReadFrequently: true });
    camera = { stream, quadro: 0 };

    const procurar = async () => {
        if (!camera) return;
        let lido = null;
        if (video.readyState >= 2) {
            try {
                if (detector) {
                    const achados = await detector.detect(video);
                    lido = achados.length ? achados[0].rawValue : null;
                } else if (window.jsQR) {
                    tela.width = video.videoWidth;
                    tela.height = video.videoHeight;
                    ctx.drawImage(video, 0, 0);
                    const achado = window.jsQR(ctx.getImageData(0, 0, tela.width, tela.height).data, tela.width, tela.height);
                    lido = achado ? achado.data : null;
                }
            } catch {
                lido = null;
            }
        }
        const codigo = lido ? codigoDoTexto(lido) : null;
        if (codigo) {
            fecharCamera();
            abrir(codigo);
            return;
        }
        if (camera) camera.quadro = requestAnimationFrame(procurar);
    };
    camera.quadro = requestAnimationFrame(procurar);
}

function fecharCamera() {
    if (!camera) return;
    cancelAnimationFrame(camera.quadro);
    camera.stream.getTracks().forEach((t) => t.stop());
    camera = null;
    el('video').srcObject = null;
    el('areaCamera').hidden = true;
    el('btnCamera').hidden = false;
}

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------

document.addEventListener('DOMContentLoaded', () => {
    el('formCodigo').addEventListener('submit', (evento) => {
        evento.preventDefault();
        const codigo = codigoDoTexto(el('campoCodigo').value);
        if (!codigo) {
            avisar('O código tem 16 letras e números (XXXX-XXXX-XXXX-XXXX). Confira com o paciente.');
            return;
        }
        abrir(codigo);
    });
    el('btnCamera').addEventListener('click', abrirCamera);
    el('btnFecharCamera').addEventListener('click', fecharCamera);
    el('btnFechar').addEventListener('click', () => fechar('Você fechou os exames. Para ver de novo, peça ao paciente um novo código.'));
    el('btnOutro').addEventListener('click', () => {
        el('telaFim').hidden = true;
        el('telaCodigo').hidden = false;
        el('campoCodigo').focus();
    });

    // Aba congelada ou relógio parado: ao voltar, confere o prazo na hora.
    const conferirPrazo = () => {
        if (fimEm && Date.now() >= fimEm) atualizarTempo();
    };
    document.addEventListener('visibilitychange', conferirPrazo);
    window.addEventListener('pageshow', conferirPrazo);

    // Ao sair da página (ou ela ir para o cache de voltar), nada fica para trás.
    window.addEventListener('pagehide', () => {
        fecharCamera();
        if (fimEm) fechar('Os exames foram fechados.');
    });

    // QR lido pela câmera do celular: o código vem no #. Sai da barra de endereço e do histórico na hora.
    const codigo = codigoDoTexto(window.location.hash.slice(1));
    if (window.location.hash) history.replaceState(null, '', window.location.pathname);
    if (codigo) abrir(codigo);
});
