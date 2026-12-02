// ARQUIVO: services/driveService.ts

import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleSignin } from '@react-native-google-signin/google-signin';

const NOME_BACKUP = 'medcloud_backup.json';
const BUSCA_BACKUP = encodeURIComponent(`name='${NOME_BACKUP}' and trashed=false`);

/** Erro de quando a pessoa fecha a tela de login do Google: não é falha, não mostra alerta. */
function erroCancelado() {
    return Object.assign(new Error('Login do Google cancelado.'), { cancelado: true });
}

// Inicialização da biblioteca de autenticação
GoogleSignin.configure({
    scopes: ['https://www.googleapis.com/auth/drive.file'],
    webClientId: '535557937702-9d7gs4p3eehnd162hrc44t10ilrlui4b.apps.googleusercontent.com', // ID Atualizado pelo usuário
});

/**
 * Realiza o login do usuário e retorna o Token de Acesso necessário para chamadas HTTP
 */
async function obterTokenValido() {
    try {
        try {
            await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        } catch (e) {
            // Ignora o erro se não for possível verificar
        }

        let response;
        try {
            response = await GoogleSignin.signInSilently();
        } catch (e) {
            response = { type: 'error' };
        }

        // V16+: Verifica se o login silencioso teve sucesso
        if (response && response.type !== 'success') {
            response = await GoogleSignin.signIn();
        }

        if (response && response.type === 'cancelled') throw erroCancelado();
        if (response && response.type !== 'success') {
            throw new Error(`Autenticação não concluída (${response.type || 'desconhecido'}).`);
        }

        const tokens = await GoogleSignin.getTokens();
        return tokens.accessToken;
    } catch (error: any) {
        if (error?.cancelado) throw error;
        console.error('Falha na autenticação do Google:', error);
        throw new Error('Erro na conta Google: ' + (error.message || 'Falha desconhecida.'));
    }
}

/** Id do arquivo de backup do MedCloud no Drive, ou null se ainda não existe. */
async function idDoBackup(accessToken: string): Promise<string | null> {
    const resposta = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${BUSCA_BACKUP}&orderBy=modifiedTime desc&fields=files(id)`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!resposta.ok) throw new Error('Não foi possível acessar o seu Google Drive agora. Tente de novo.');
    const dados = await resposta.json();
    return dados.files?.[0]?.id ?? null;
}

/**
 * Exporta os exames locais e o código do paciente para o Google Drive do usuário conectado.
 * O código é o que dá acesso aos exames: o backup fica só no Drive do próprio paciente
 * (escopo drive.file) e o nome do arquivo não contém o código.
 */
export async function salvarBackupNoDrive(codigoPaciente: string, idAntigo: string | null) {
    try {
        const accessToken = await obterTokenValido();
        const dadosSalvos = await AsyncStorage.getItem('@meus_exames');

        const pacoteBackup = JSON.stringify({
            versao: 2,
            codigoPaciente,
            idPaciente: idAntigo,
            exames: dadosSalvos ? JSON.parse(dadosSalvos) : []
        }, null, 2);

        const metadata = {
            name: 'medcloud_backup.json',
            mimeType: 'application/json',
        };

        const boundary = 'foo_bar_baz';
        const delimiter = `\r\n--${boundary}\r\n`;
        const closeDelimiter = `\r\n--${boundary}--`;

        const multipartRequestBody =
            delimiter +
            'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
            JSON.stringify(metadata) +
            delimiter +
            'Content-Type: application/json\r\n\r\n' +
            pacoteBackup +
            closeDelimiter;

        // Atualiza o backup que já existe em vez de criar outro: cada cópia guardaria o código de novo.
        const existente = await idDoBackup(accessToken);
        const endereco = existente
            ? `https://www.googleapis.com/upload/drive/v3/files/${existente}?uploadType=multipart`
            : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
        const resposta = await fetch(
            endereco,
            {
                method: existente ? 'PATCH' : 'POST',
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': `multipart/related; boundary=${boundary}`,
                },
                body: multipartRequestBody,
            }
        );

        if (!resposta.ok) {
            // O texto de erro do Google é técnico (e em inglês): fica só no log.
            console.warn('Drive recusou o backup:', resposta.status);
            throw new Error('Não foi possível salvar no seu Google Drive agora. Tente de novo.');
        }

        return true;
    } catch (error: any) {
        if (error?.cancelado) throw error;
        throw new Error(error.message || 'Falha ao enviar arquivo para o Drive.');
    }
}

/**
 * Localiza o último arquivo de backup salvo e devolve os dados (quem chama grava no aparelho)
 */
export async function restaurarBackupDoDrive() {
    try {
        const accessToken = await obterTokenValido();

        // Só o arquivo do MedCloud, pelo nome (antes pegava qualquer JSON criado pelo app).
        const idBackup = await idDoBackup(accessToken);
        if (!idBackup) {
            throw new Error('Nenhum arquivo de backup do MedCloud foi localizado nesta conta.');
        }

        const downloadResponse = await fetch(
            `https://www.googleapis.com/drive/v3/files/${idBackup}?alt=media`,
            {
                method: 'GET',
                headers: { Authorization: `Bearer ${accessToken}` },
            }
        );
        if (!downloadResponse.ok) {
            throw new Error('Não foi possível baixar o backup do seu Google Drive agora. Tente de novo.');
        }

        const conteudoBackup = await downloadResponse.json();

        if (conteudoBackup.exames && Array.isArray(conteudoBackup.exames)) {
            // Quem chama valida o código e só então grava a lista (backup inválido não muda nada).
            // Backups antigos só têm o ID de 6 dígitos (idPaciente); os novos têm também o código.
            return {
                exames: conteudoBackup.exames,
                codigoPaciente: typeof conteudoBackup.codigoPaciente === 'string' ? conteudoBackup.codigoPaciente : null,
                idAntigo: typeof conteudoBackup.idPaciente === 'string' ? conteudoBackup.idPaciente : null,
            };
        } else {
            throw new Error('O arquivo localizado no Drive não possui uma estrutura de backup válida.');
        }
    } catch (error: any) {
        if (error?.cancelado) throw error;
        throw new Error(error.message || 'Falha ao baixar restauração do Drive.');
    }
}

/**
 * Realiza o encerramento da sessão da conta Google no dispositivo
 */
export async function desconectarContaGoogle() {
    try {
        await GoogleSignin.signOut();
    } catch (error) {
        console.error('Erro ao deslogar:', error);
    }
}