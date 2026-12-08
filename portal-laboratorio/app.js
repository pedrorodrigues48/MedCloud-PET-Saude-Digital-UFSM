// Configuração Supabase (Usando a chave anônima publicável e proxy Vercel para estabilidade de rede)
let supabaseUrl = 'https://wkmbkipygdjinlezlftt.supabase.co';

// Se estiver em produção (não-local), usa o proxy da Vercel para evitar bloqueios de provedores/firewalls
if (window.location.protocol.startsWith('http') && window.location.hostname !== '127.0.0.1' && window.location.hostname !== 'localhost') {
    supabaseUrl = window.location.origin + '/supabase';
}

const supabaseKey = 'sb_publishable__ArqbbdwN_zbCqkrRDcPXA_ZEKrmwYV';
let supabaseClient = null;

// Lido antes de criar o cliente: o SDK pode limpar o endereço ao processar o link do e-mail.
const VEIO_DE_LINK = /type=(invite|recovery)/.test(window.location.hash);
const LINK_COM_ERRO = /error_description=/.test(window.location.hash);

try {
    if (window.supabase && window.supabase.createClient) {
        supabaseClient = window.supabase.createClient(supabaseUrl, supabaseKey);
    } else {
        console.warn("SDK do Supabase não carregado. Verifique a conexão com a internet.");
    }
} catch (e) {
    console.error("Erro ao inicializar Supabase:", e);
}

// Utilitário para exibir mensagens de status
function showStatus(message, type = 'loading') {
    const statusDiv = document.getElementById('statusMessage');
    statusDiv.className = ''; // Reset classes
    
    let icon = '';
    if (type === 'error') {
        icon = '<i class="ph ph-warning-circle" aria-hidden="true"></i>';
        statusDiv.classList.add('status-error');
    } else if (type === 'success') {
        icon = '<i class="ph ph-check-circle" aria-hidden="true"></i>';
        statusDiv.classList.add('status-success');
    } else if (type === 'ai') {
        icon = '<i class="ph ph-spinner-gap ph-spin" aria-hidden="true"></i>';
        statusDiv.classList.add('ai-processing');
    } else {
        icon = '<i class="ph ph-spinner-gap ph-spin" aria-hidden="true"></i>';
        statusDiv.classList.add('status-loading');
    }

    // Erro interrompe o leitor de tela (alert); o resto é anunciado sem interromper (status).
    statusDiv.setAttribute('role', type === 'error' ? 'alert' : 'status');
    statusDiv.innerHTML = icon + ' ';
    const texto = document.createElement('span');
    texto.textContent = message; // textContent: mensagem nunca é interpretada como HTML
    statusDiv.appendChild(texto);
    statusDiv.style.display = 'block';
}

function clearStatus() {
    const statusDiv = document.getElementById('statusMessage');
    statusDiv.innerHTML = '';
    statusDiv.className = '';
    statusDiv.style.display = 'none';
}

// ---------------------------------------------------------------------------
// Login com Supabase Auth
//
// Cada pessoa do laboratório tem e-mail e senha próprios, criados no painel do
// Supabase (Authentication > Users > Invite) e marcados com papel "laboratorio"
// (ver supabase/fase3_1_papel_laboratorio.sql). Pacientes também têm conta, criada
// pelo app; as regras do banco só deixam enviar exame quem tem o papel. A checagem
// abaixo só evita que um paciente veja um painel que não funcionaria para ele.
// ---------------------------------------------------------------------------

function trocarTela(mostrar) {
    const telas = ['loginScreen', 'senhaScreen', 'dashboardScreen'];
    telas.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.style.display = '';
        el.hidden = id !== mostrar;
    });
    if (mostrar === 'dashboardScreen') window.alternarPaineis();
    // O elemento com foco sumiu junto com a tela anterior: leva o foco ao título da nova tela.
    document.querySelector(`#${mostrar} h1`)?.focus();
}

function avisoLogin(texto, tipo = 'error') {
    const el = document.getElementById('avisoLogin');
    el.textContent = texto;
    el.className = texto ? `aviso-login aviso-${tipo}` : 'aviso-login';
    el.style.display = texto ? 'block' : 'none';
}

function ehLaboratorio(sessao) {
    return sessao?.user?.app_metadata?.papel === 'laboratorio';
}

// Abre o painel só para conta do laboratório. Conta de paciente sai e volta ao login.
async function entrarNoPainel(sessao) {
    if (!ehLaboratorio(sessao)) {
        try {
            await supabaseClient.auth.signOut();
        } catch {
            // Sem internet: o SDK apaga a sessão local mesmo assim.
        }
        trocarTela('loginScreen');
        avisoLogin('Este portal é só para o laboratório. Pacientes veem seus exames pelo app MedCloud.');
        return;
    }
    mostrarUsuario(sessao);
    trocarTela('dashboardScreen');
}

function mostrarUsuario(sessao) {
    const el = document.getElementById('usuarioLogado');
    if (el) el.textContent = sessao?.user?.email || '';
}

window.fazerLogin = async function () {
    const email = document.getElementById('userLogin').value.trim();
    const senha = document.getElementById('passLogin').value;
    const btn = document.getElementById('btnLogin');

    if (!email || !senha) {
        avisoLogin('Digite e-mail e senha.');
        return;
    }
    if (!supabaseClient) {
        avisoLogin('Sem conexão com o servidor. Verifique a internet.');
        return;
    }

    btn.disabled = true;
    avisoLogin('');
    try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password: senha });
        if (error) {
            avisoLogin(error.status === 400 ? 'E-mail ou senha incorretos.' : 'Não foi possível entrar. Tente de novo.');
            return;
        }
        document.getElementById('passLogin').value = '';
        await entrarNoPainel(data.session);
    } finally {
        btn.disabled = false;
    }
};

window.esqueciSenha = async function () {
    const email = document.getElementById('userLogin').value.trim();
    if (!email) {
        avisoLogin('Digite seu e-mail no campo acima e clique de novo em "Esqueci minha senha".');
        return;
    }
    if (!supabaseClient) {
        avisoLogin('Sem conexão com o servidor. Verifique a internet.');
        return;
    }
    const btn = document.getElementById('btnEsqueci');
    btn.disabled = true; // evita mandar vários e-mails com cliques repetidos
    try {
        // A resposta é sempre a mesma, para não revelar quais e-mails têm conta.
        await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/' });
        avisoLogin('Se esse e-mail tiver acesso, chega um link para criar uma nova senha.', 'ok');
    } catch {
        avisoLogin('Sem conexão com o servidor. Verifique a internet e tente de novo.');
    } finally {
        btn.disabled = false;
    }
};

window.salvarNovaSenha = async function () {
    const senha = document.getElementById('novaSenha').value;
    const confirma = document.getElementById('novaSenhaConfirma').value;
    const aviso = document.getElementById('avisoSenha');
    aviso.style.display = 'block';

    if (senha.length < 10) {
        aviso.textContent = 'Use pelo menos 10 caracteres.';
        return;
    }
    if (senha !== confirma) {
        aviso.textContent = 'As duas senhas não são iguais.';
        return;
    }
    if (!supabaseClient) {
        aviso.textContent = 'Sem conexão com o servidor. Verifique a internet.';
        return;
    }
    const btn = document.getElementById('btnSalvarSenha');
    btn.disabled = true;
    try {
        const { error } = await supabaseClient.auth.updateUser({ password: senha });
        if (error) {
            aviso.textContent = 'Não foi possível salvar a senha. Peça um novo link.';
            return;
        }
        document.getElementById('novaSenha').value = '';
        document.getElementById('novaSenhaConfirma').value = '';
        aviso.style.display = 'none';
        history.replaceState(null, '', window.location.pathname); // limpa o token da barra de endereço
        const { data } = await supabaseClient.auth.getSession();
        await entrarNoPainel(data.session);
    } catch {
        aviso.textContent = 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
    } finally {
        btn.disabled = false;
    }
};

window.sair = async function () {
    try {
        if (supabaseClient) await supabaseClient.auth.signOut();
    } catch {
        // Sem internet: a sessão local é apagada mesmo assim pelo SDK; a tela volta ao login.
    }
    document.getElementById('userLogin').value = '';
    document.getElementById('passLogin').value = '';
    window.cancelarConferencia();
    enviadosNaSessao.length = 0; // a próxima pessoa no mesmo computador não vê o que foi enviado
    desenharEnviados();
    avisoLogin('');
    trocarTela('loginScreen');
};

// Ao abrir a página: link de convite/recuperação de senha, ou sessão já salva.
async function iniciarSessao() {
    if (!supabaseClient) return;

    supabaseClient.auth.onAuthStateChange((evento, sessao) => {
        if (evento === 'PASSWORD_RECOVERY') trocarTela('senhaScreen');
        if (evento === 'SIGNED_OUT') trocarTela('loginScreen');
        mostrarUsuario(sessao);
    });

    let data = { session: null };
    try {
        ({ data } = await supabaseClient.auth.getSession());
    } catch {
        avisoLogin('Sem conexão com o servidor. Verifique a internet.');
        return;
    }
    if (data.session && VEIO_DE_LINK) {
        trocarTela('senhaScreen');
    } else if (data.session) {
        await entrarNoPainel(data.session);
    } else if (LINK_COM_ERRO) {
        avisoLogin('O link expirou ou já foi usado. Peça um novo em "Esqueci minha senha".');
    }
}

// Alternância de UI baseada na categoria
window.alternarPaineis = function () {
    const cat = document.getElementById('category').value;
    
    const panels = ['boxLaboratorio', 'boxImagem', 'boxOutros'];
    panels.forEach(p => document.getElementById(p).classList.remove('active'));

    if (cat === 'Laboratoriais') {
        document.getElementById('boxLaboratorio').classList.add('active');
    } else if (cat === 'Imagem') {
        document.getElementById('boxImagem').classList.add('active');
    } else {
        document.getElementById('boxOutros').classList.add('active');
    }
    window.cancelarConferencia();
}

// Atualização de nome do arquivo no input customizado
document.addEventListener('DOMContentLoaded', () => {
    const fileInput = document.getElementById('fileInput');
    const fileNameDisplay = document.getElementById('fileNameDisplay');
    
    if(fileInput && fileNameDisplay) {
        fileInput.addEventListener('change', (e) => {
            if (e.target.files.length > 0) {
                fileNameDisplay.textContent = e.target.files[0].name;
            } else {
                fileNameDisplay.textContent = 'Clique para anexar PDF';
            }
            window.cancelarConferencia();
            atualizarEtapas();
        });
    }
    
    // Botões (sem onclick no HTML, para a política de segurança bloquear scripts injetados)
    document.getElementById('formLogin').addEventListener('submit', (e) => {
        e.preventDefault();
        window.fazerLogin();
    });
    document.getElementById('btnSair').addEventListener('click', () => window.sair());
    document.getElementById('btnEsqueci').addEventListener('click', () => window.esqueciSenha());
    document.getElementById('formSenha').addEventListener('submit', (e) => {
        e.preventDefault();
        window.salvarNovaSenha();
    });
    iniciarSessao();
    document.getElementById('category').addEventListener('change', () => window.alternarPaineis());
    document.getElementById('sendBtn').addEventListener('click', () => window.sendFile());
    document.getElementById('btnAdicionarExame').addEventListener('click', () => window.adicionarExameManual());
    document.getElementById('btnCancelarConferencia').addEventListener('click', () => window.cancelarConferencia());
    document.getElementById('btnConfirmarConferencia').addEventListener('click', async (e) => {
        const botao = e.currentTarget;
        botao.disabled = true;
        try {
            await window.sendFile();
        } finally {
            botao.disabled = false;
            // O resultado (sucesso ou erro) aparece perto do botão principal, lá em cima.
            document.getElementById('statusMessage').scrollIntoView({ behavior: rolagem(), block: 'center' });
        }
    });
});

// ---------------------------------------------------------------------------
// Conferência dos valores lidos
//
// Nada do que a leitura automática encontra vai direto para o paciente:
// o laboratório vê cada valor ao lado da linha original do PDF e confirma.
// ---------------------------------------------------------------------------

const TAMANHO_MAXIMO_PDF = 4 * 1024 * 1024; // mesmo limite da API (a Vercel corta acima de 4,5 MB)

// ---------------------------------------------------------------------------
// Código do paciente
//
// O app gera um código secreto de 28 caracteres (base32 Crockford, 140 bits).
// Mesma regra do app, da API e do banco: maiúsculas, sem hífen/espaço,
// I e L viram 1, O vira 0. O banco guarda só o hash do código.
// ---------------------------------------------------------------------------

const CODIGO_VALIDO = /^[0-9A-HJKMNP-TV-Z]{28}$/;
const ID_ANTIGO = /^\d{5,10}$/;

function normalizarCodigo(texto) {
    const limpo = String(texto || '').toUpperCase().replace(/[^0-9A-Z]/g, '')
        .replace(/[IL]/g, '1').replace(/O/g, '0');
    return CODIGO_VALIDO.test(limpo) ? limpo : null;
}

function formatarCodigo(codigo) {
    return codigo.match(/.{1,4}/g).join('-');
}

function avisoIdAntigo(antigo) {
    return antigo ? ' Atenção: ID antigo de 6 dígitos. Peça ao paciente para atualizar o app; logo esse ID deixa de valer.' : '';
}

// Devolve { codigo, antigo } ou { erro }.
function lerCodigoPaciente(texto) {
    const valor = String(texto || '').trim();
    if (!valor) return { codigo: '' };
    if (ID_ANTIGO.test(valor)) return { codigo: valor, antigo: true };
    const codigo = normalizarCodigo(valor);
    if (!codigo) return { erro: 'Código do paciente inválido. Confira no app: são 28 letras e números.' };
    return { codigo };
}

// Sem referência: a faixa que vale é a impressa no laudo (depende de sexo, idade e método).
// Uma faixa genérica aqui iria para o app como se fosse do laboratório.
const CAMPOS_MANUAIS = [
    { id: 'valHemo', nome: 'Hemoglobina', uni: 'g/dL' },
    { id: 'valLeuco', nome: 'Leucócitos', uni: '/mm³' },
    { id: 'valGlico', nome: 'Glicose', uni: 'mg/dL' },
    { id: 'valPota', nome: 'Potássio', uni: 'mEq/L' },
];

let emConferencia = false;

// Rolagem suave, menos para quem pediu movimento reduzido no sistema.
function rolagem() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

function criar(tag, atributos = {}, texto = '') {
    const el = document.createElement(tag);
    Object.entries(atributos).forEach(([chave, valor]) => el.setAttribute(chave, valor));
    if (texto) el.textContent = texto;
    return el;
}

function rotuloBotao() {
    const btn = document.getElementById('sendBtn');
    const lab = document.getElementById('category').value === 'Laboratoriais';
    if (emConferencia) {
        btn.textContent = 'Confirmar e enviar';
    } else if (lab) {
        btn.textContent = 'Ler PDF e conferir';
    } else {
        btn.textContent = 'Enviar laudo';
    }
}

// Números das etapas: feita, atual ou ainda não começou.
function atualizarEtapas() {
    const temPdf = (document.getElementById('fileInput')?.files?.length || 0) > 0;
    const estados = {
        1: temPdf ? 'feita' : 'atual',
        2: emConferencia ? 'feita' : (temPdf ? 'atual' : 'pendente'),
        3: emConferencia ? 'atual' : 'pendente',
    };
    const descricao = { feita: 'concluída', atual: 'etapa atual', pendente: 'pendente' };
    document.querySelectorAll('[data-etapa]').forEach(el => {
        const estado = estados[el.dataset.etapa];
        el.classList.remove('feita', 'atual', 'pendente');
        el.classList.add(estado);
        // O estado é só visual (cor e ícone); o leitor de tela recebe em texto.
        let texto = el.querySelector('.sr-only');
        if (!texto) texto = el.appendChild(criar('span', { class: 'sr-only' }));
        texto.textContent = ` (${descricao[estado]})`;
    });
}

function adicionarLinhaConferencia(dado) {
    const tr = criar('tr');
    if (dado.suspeito) tr.classList.add('linha-suspeita');

    const rotulo = dado.nome || 'exame novo';
    const incluir = criar('input', { type: 'checkbox', 'aria-label': `Enviar ${rotulo}` });
    incluir.checked = true;
    incluir.className = 'conf-incluir';
    tr.appendChild(criar('td')).appendChild(incluir);

    const tdNome = tr.appendChild(criar('td'));
    if (dado.novo) {
        tdNome.appendChild(criar('input', { type: 'text', class: 'conf-nome', placeholder: 'Nome do exame', 'aria-label': 'Nome do exame', maxlength: '60' }));
    } else {
        const nome = criar('span', { class: 'conf-nome' }, dado.nome);
        nome.dataset.nome = dado.nome;
        tdNome.appendChild(nome);
    }

    const tdValor = tr.appendChild(criar('td'));
    const valor = criar('input', { type: 'number', step: 'any', class: 'conf-valor', 'aria-label': `Valor de ${rotulo}` });
    valor.value = dado.valor ?? '';
    tdValor.appendChild(valor);

    const tdUni = tr.appendChild(criar('td'));
    if (dado.novo) {
        tdUni.appendChild(criar('input', { type: 'text', class: 'conf-uni', placeholder: 'Unidade', 'aria-label': 'Unidade', maxlength: '15' }));
    } else {
        const uni = criar('span', { class: 'conf-uni' }, dado.uni || '');
        tdUni.appendChild(uni);
    }

    const tdOrigem = tr.appendChild(criar('td', { class: 'conf-origem' }));
    tdOrigem.dataset.ref = dado.ref || '';
    if (dado.origem === 'digitado') {
        tdOrigem.appendChild(criar('span', { class: 'selo selo-manual' }, 'Digitado por você'));
    } else if (dado.novo) {
        tdOrigem.appendChild(criar('span', { class: 'selo selo-manual' }, 'Adicionado por você'));
    } else {
        tdOrigem.appendChild(criar('code', {}, dado.linha || ''));
        if (dado.suspeito) {
            const motivo = dado.alerta || 'Valor fora do esperado. Confira no laudo.';
            tdOrigem.appendChild(criar('span', { class: 'selo selo-alerta' }, motivo));
        }
    }

    document.getElementById('corpoConferencia').appendChild(tr);
}

function mostrarConferencia(dados, aviso) {
    const corpo = document.getElementById('corpoConferencia');
    corpo.replaceChildren();
    dados.forEach(adicionarLinhaConferencia);

    const avisoEl = document.getElementById('avisoConferencia');
    avisoEl.textContent = aviso || '';
    avisoEl.style.display = aviso ? 'block' : 'none';

    document.getElementById('boxConferencia').style.display = 'block';
    emConferencia = true;
    rotuloBotao();
    atualizarEtapas();
    // Quem usa leitor de tela precisa saber que a etapa 3 apareceu.
    document.getElementById('tituloConferencia')?.focus({ preventScroll: true });
}

window.adicionarExameManual = function () {
    adicionarLinhaConferencia({ novo: true });
};

window.cancelarConferencia = function () {
    const box = document.getElementById('boxConferencia');
    if (!box) return;
    box.style.display = 'none';
    document.getElementById('corpoConferencia').replaceChildren();
    emConferencia = false;
    rotuloBotao();
    atualizarEtapas();
};

// Lê a tabela de conferência. Devolve { dados } ou { erro }.
function coletarConferencia() {
    const dados = [];
    for (const tr of document.querySelectorAll('#corpoConferencia tr')) {
        if (!tr.querySelector('.conf-incluir').checked) continue;

        const nomeEl = tr.querySelector('.conf-nome');
        const uniEl = tr.querySelector('.conf-uni');
        const nome = (nomeEl.dataset.nome || nomeEl.value || '').trim();
        const uni = (uniEl.value ?? uniEl.textContent ?? '').trim();
        const bruto = tr.querySelector('.conf-valor').value.trim();
        const valor = Number(bruto);

        if (!nome && !bruto) continue; // linha nova deixada em branco
        if (!nome) return { erro: 'Há um exame sem nome na conferência.' };
        if (!bruto || !Number.isFinite(valor)) return { erro: `Informe um valor numérico para "${nome}" ou desmarque o exame.` };

        dados.push({ tipo: 'lab', nome, valor, uni, ref: tr.querySelector('.conf-origem').dataset.ref || '' });
    }
    return { dados };
}

async function lerPdfNoServidor(file) {
    const formData = new FormData();
    formData.append('file', file);
    const resposta = await fetch('/api/process-pdf', { method: 'POST', body: formData });
    if (!resposta.ok) {
        let detalhe = '';
        try { detalhe = (await resposta.json()).detail || ''; } catch { /* resposta sem JSON */ }
        throw new Error(detalhe || `Não foi possível ler o PDF (erro ${resposta.status}).`);
    }
    return resposta.json();
}

function nomePadronizado(category) {
    const hoje = new Date().toLocaleDateString('pt-BR').replace(/\//g, '-');
    return `Laudo ${category} ${hoje}.pdf`;
}

async function salvarExame({ patientId, antigo, category, file, payloadJSON }) {
    showStatus('Salvando o laudo…', 'loading');

    // Nome aleatório: ninguém adivinha o caminho de um laudo no bucket.
    const caminho = `${crypto.randomUUID()}.pdf`;

    const { error: uploadError } = await supabaseClient.storage.from('laudos')
        .upload(caminho, file, { contentType: 'application/pdf' });
    if (uploadError) throw new Error('Erro ao fazer upload: ' + uploadError.message);

    // O banco guarda só o caminho; o app do paciente pede um link assinado de 5 minutos.
    // Transição: o app antigo (ID de 6 dígitos) ainda precisa da URL pública.
    const urlLaudo = antigo
        ? supabaseClient.storage.from('laudos').getPublicUrl(caminho).data.publicUrl
        : caminho;

    const { error: dbError } = await supabaseClient
        .from('exames')
        .insert([{
            paciente_id: patientId,
            url_laudo: urlLaudo,
            categoria: category,
            // Nunca o nome original do arquivo: costuma trazer nome ou CPF do paciente.
            nome_arquivo: nomePadronizado(category),
            dados_estruturados: payloadJSON
        }]);
    if (dbError) {
        if (/codigo_paciente_invalido/.test(dbError.message || '')) {
            throw new Error('O banco não aceita mais o ID antigo de 6 dígitos. Peça ao paciente para atualizar o app e mostrar o código novo.');
        }
        throw new Error('Erro ao salvar o exame: ' + (dbError.message || 'tente de novo.'));
    }
}

// ---------------------------------------------------------------------------
// Enviados nesta sessão
//
// Ajuda a equipe a conferir o que já mandou (e a não mandar o mesmo laudo duas vezes).
// Fica só na memória da página: some ao sair ou recarregar. Do código do paciente,
// mostra só os 4 últimos caracteres.
// ---------------------------------------------------------------------------

const enviadosNaSessao = [];

function finalDoCodigo(codigo) {
    return '…' + String(codigo).slice(-4);
}

function registrarEnvio({ patientId, category, quantidade }) {
    enviadosNaSessao.unshift({
        hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        category,
        codigo: finalDoCodigo(patientId),
        quantidade,
    });
    desenharEnviados();
}

function desenharEnviados() {
    const box = document.getElementById('boxEnviados');
    const lista = document.getElementById('listaEnviados');
    if (!box || !lista) return;
    lista.replaceChildren();
    enviadosNaSessao.forEach(envio => {
        const item = criar('li');
        item.appendChild(criar('span', { class: 'envio-hora' }, envio.hora));
        item.appendChild(criar('span', { class: 'envio-categoria' }, envio.category));
        const paciente = item.appendChild(criar('span', {}, 'Paciente '));
        paciente.appendChild(criar('span', { class: 'envio-codigo', 'aria-label': `código terminado em ${envio.codigo.slice(1)}` }, envio.codigo));
        if (envio.quantidade !== null) {
            item.appendChild(criar('span', {}, `${envio.quantidade} ${envio.quantidade === 1 ? 'valor' : 'valores'}`));
        }
        lista.appendChild(item);
    });
    box.hidden = enviadosNaSessao.length === 0;
}

function limparFormulario() {
    document.getElementById('fileInput').value = '';
    document.getElementById('fileNameDisplay').textContent = 'Clique para anexar PDF';
    document.getElementById('patientId').value = '';
    document.querySelectorAll('.json-item input').forEach(i => i.value = '');
    if (document.getElementById('pacsLink')) document.getElementById('pacsLink').value = '';
    window.cancelarConferencia();
}

// Fluxo principal de envio
let enviando = false; // impede dois envios do mesmo laudo com clique duplo

window.sendFile = async function () {
    if (enviando) return;
    const btn = document.getElementById('sendBtn');
    const lido = lerCodigoPaciente(document.getElementById('patientId').value);
    let patientId = lido.codigo || '';
    let antigo = Boolean(lido.antigo);
    const category = document.getElementById('category').value;
    const file = document.getElementById('fileInput').files[0];
    const pacsUrl = document.getElementById('pacsLink') ? document.getElementById('pacsLink').value.trim() : '';

    if (!file) {
        showStatus('Anexe o laudo PDF.', 'error');
        return;
    }
    if (file.size > TAMANHO_MAXIMO_PDF) {
        showStatus('O PDF passa do limite de 4 MB.', 'error');
        return;
    }
    if (lido.erro) {
        showStatus(lido.erro, 'error');
        return;
    }
    if (pacsUrl && !/^https:\/\//i.test(pacsUrl)) {
        showStatus('O link do PACS precisa começar com https://', 'error');
        return;
    }
    if (!supabaseClient) {
        showStatus('Conexão com o banco de dados offline. Verifique a internet.', 'error');
        return;
    }
    enviando = true;
    btn.disabled = true;
    btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin" aria-hidden="true"></i> Processando…';
    clearStatus();

    try {
        const { data: sessaoAtual } = await supabaseClient.auth.getSession();
        if (!sessaoAtual.session) throw new Error('Sua sessão expirou. Saia e entre de novo.');

        // ----- Exames laboratoriais: passo 2, o laboratório já conferiu -----
        if (category === 'Laboratoriais' && emConferencia) {
            if (!patientId) throw new Error('Digite o código do paciente.');
            const { dados, erro } = coletarConferencia();
            if (erro) throw new Error(erro);

            await salvarExame({ patientId, antigo, category, file, payloadJSON: dados });
            registrarEnvio({ patientId, category, quantidade: dados.length });
            showStatus(`Transmitido com sucesso (${dados.length} ${dados.length === 1 ? 'valor conferido' : 'valores conferidos'}).${avisoIdAntigo(antigo)}`, 'success');
            limparFormulario();
            return;
        }

        // ----- Leitura do PDF no servidor (quando falta alguma informação) -----
        let extraido = null;
        let falhaLeitura = '';
        const precisaLer = category === 'Laboratoriais' || !patientId || (category === 'Imagem' && !pacsUrl);
        if (precisaLer) {
            showStatus('Lendo o PDF…', 'ai');
            try {
                extraido = await lerPdfNoServidor(file);
            } catch (apiError) {
                console.error('Falha ao extrair dados:', apiError);
                falhaLeitura = apiError.message;
            }
        }

        if (!patientId && extraido && extraido.patientId) {
            const doPdf = lerCodigoPaciente(extraido.patientId);
            if (doPdf.codigo) {
                patientId = doPdf.codigo;
                antigo = Boolean(doPdf.antigo);
                // mostra na tela para conferência
                document.getElementById('patientId').value = antigo ? patientId : formatarCodigo(patientId);
            }
        }

        // ----- Exames laboratoriais: passo 1, mostrar para conferência -----
        if (category === 'Laboratoriais') {
            const lidos = ((extraido && extraido.dadosClinicos) || []).filter(d => d.tipo === 'lab');
            const linhas = [];

            // O que foi digitado à mão sempre vale mais do que a leitura automática.
            const digitados = new Set();
            CAMPOS_MANUAIS.forEach(campo => {
                const valor = document.getElementById(campo.id).value.trim();
                if (valor) {
                    digitados.add(campo.nome);
                    linhas.push({ nome: campo.nome, valor, uni: campo.uni, ref: '', origem: 'digitado' });
                }
            });
            lidos.filter(d => !digitados.has(d.nome)).forEach(d => linhas.push(d));

            let aviso = '';
            if (falhaLeitura) aviso = `A leitura automática falhou (${falhaLeitura}). Adicione os valores à mão.`;
            else if (extraido && extraido.semTexto) aviso = 'Este PDF é uma imagem escaneada, sem texto para ler. Adicione os valores à mão.';
            else if (lidos.length === 0) aviso = 'Nenhum exame conhecido foi encontrado neste PDF. Adicione os valores à mão, se quiser.';
            else if (lidos.some(d => d.suspeito)) aviso = 'Há valores fora do esperado, marcados em amarelo. Confira no laudo.';

            mostrarConferencia(linhas, aviso);
            clearStatus();
            if (!patientId) showStatus('Não achei o código do paciente no PDF. Digite antes de confirmar.', 'error');
            document.getElementById('boxConferencia').scrollIntoView({ behavior: rolagem(), block: 'nearest' });
            return;
        }

        // ----- Demais categorias -----
        if (!patientId) {
            throw new Error(falhaLeitura
                ? 'Não foi possível ler o PDF para achar o código do paciente. Digite manualmente.'
                : 'Não encontrei o código do paciente no PDF. Digite manualmente.');
        }

        let payloadJSON = [];
        if (category === 'Imagem') {
            const pacs = ((extraido && extraido.dadosClinicos) || []).find(d => d.tipo === 'pacs');
            // Só o endereço do visualizador. Login e senha do PACS ficam no PDF, nunca no banco.
            if (pacsUrl) {
                payloadJSON = [{ tipo: 'pacs', url: pacsUrl }];
            } else if (pacs) {
                payloadJSON = [{ tipo: 'pacs', url: pacs.url || '' }];
            }
        }

        await salvarExame({ patientId, antigo, category, file, payloadJSON });
        registrarEnvio({ patientId, category, quantidade: null });
        showStatus(`Transmitido com sucesso!${avisoIdAntigo(antigo)}`, 'success');
        limparFormulario();

    } catch (error) {
        // Falha de rede do navegador vem em inglês ("Failed to fetch"): troca por uma frase clara.
        const semRede = /failed to fetch|networkerror|load failed/i.test(error.message || '');
        showStatus(semRede ? 'Sem conexão com o servidor. Verifique a internet e tente de novo.' : error.message, 'error');
    } finally {
        enviando = false;
        btn.disabled = false;
        rotuloBotao();
    }
};
