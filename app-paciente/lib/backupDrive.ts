import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import * as FileSystem from 'expo-file-system/legacy';

import { arquivoDoExame, Exame } from './exames';

// Backup no Google Drive da própria pessoa, na pasta escondida do app (appDataFolder):
// só este app vê esses arquivos; não aparecem no Drive e não ocupam a pasta da pessoa.
// Vai a lista de exames e cada PDF. O código do paciente não vai: ele fica na conta.

const DRIVE = 'https://www.googleapis.com/drive/v3';
const ENVIO = 'https://www.googleapis.com/upload/drive/v3';
const NOME_LISTA = 'medcloud_backup.json';
const nomeDoPdf = (id: string) => `pdf_${id.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;

GoogleSignin.configure({ scopes: ['https://www.googleapis.com/auth/drive.appdata'] });

export class BackupCancelado extends Error {}

async function tokenDoGoogle(): Promise<string> {
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    let resposta = await GoogleSignin.signInSilently().catch(() => null);
    if (!resposta || resposta.type !== 'success') {
      const login = await GoogleSignin.signIn();
      if (login.type !== 'success') throw new BackupCancelado('Login do Google cancelado.');
    }
    // Quem já tinha entrado sem a permissão do Drive precisa concedê-la.
    if (!GoogleSignin.getCurrentUser()?.scopes?.includes('https://www.googleapis.com/auth/drive.appdata')) {
      const extra = await GoogleSignin.addScopes({ scopes: ['https://www.googleapis.com/auth/drive.appdata'] });
      if (!extra || extra.type !== 'success') throw new BackupCancelado('Permissão do Drive não concedida.');
    }
    return (await GoogleSignin.getTokens()).accessToken;
  } catch (erro) {
    if (erro instanceof BackupCancelado) throw erro;
    if (isErrorWithCode(erro) && erro.code === statusCodes.SIGN_IN_CANCELLED) throw new BackupCancelado('Login do Google cancelado.');
    if (isErrorWithCode(erro) && erro.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      throw new Error('Este celular não tem o Google Play Services, que o backup no Drive usa.');
    }
    console.warn('Falha no login do Google:', erro);
    throw new Error('Não foi possível entrar na conta Google agora. Tente de novo.');
  }
}

async function drive(token: string, caminho: string, opcoes: RequestInit = {}): Promise<Response> {
  const resposta = await fetch(`${DRIVE}${caminho}`, {
    ...opcoes,
    headers: { Authorization: `Bearer ${token}`, ...(opcoes.headers ?? {}) },
  });
  if (!resposta.ok && resposta.status !== 404) {
    console.warn('Drive respondeu', resposta.status, 'em', caminho.split('?')[0]);
    throw new Error('Não foi possível acessar o seu Google Drive agora. Tente de novo.');
  }
  return resposta;
}

/** Nome -> id de cada arquivo do app no Drive. */
async function listar(token: string): Promise<Map<string, string>> {
  const arquivos = new Map<string, string>();
  let pagina = '';
  do {
    const resposta = await drive(
      token,
      `/files?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name)${pagina ? `&pageToken=${encodeURIComponent(pagina)}` : ''}`,
    );
    const dados = await resposta.json();
    for (const f of dados.files ?? []) if (!arquivos.has(f.name)) arquivos.set(f.name, f.id);
    pagina = dados.nextPageToken ?? '';
  } while (pagina);
  return arquivos;
}

async function criar(token: string, nome: string, tipo: string): Promise<string> {
  const resposta = await drive(token, '/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nome, parents: ['appDataFolder'], mimeType: tipo }),
  });
  const { id } = await resposta.json();
  if (typeof id !== 'string') throw new Error('Não foi possível criar o arquivo no Drive.');
  return id;
}

async function enviar(token: string, id: string, arquivoLocal: string, tipo: string): Promise<void> {
  const resultado = await FileSystem.uploadAsync(`${ENVIO}/files/${id}?uploadType=media`, arquivoLocal, {
    httpMethod: 'PATCH',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': tipo },
  });
  if (resultado.status < 200 || resultado.status >= 300) {
    console.warn('Drive recusou o envio:', resultado.status);
    throw new Error('Não foi possível enviar para o seu Google Drive agora. Tente de novo.');
  }
}

async function existe(uri?: string): Promise<boolean> {
  if (!uri?.startsWith('file')) return false;
  return (await FileSystem.getInfoAsync(uri).catch(() => ({ exists: false }))).exists;
}

/** Copia a lista e os PDFs deste celular para o Drive. PDFs já enviados não vão de novo. */
export async function fazerBackup(exames: Exame[], aoProgredir?: (feitos: number, total: number) => void): Promise<void> {
  const token = await tokenDoGoogle();
  const noDrive = await listar(token);
  const comPdf: string[] = [];

  for (let i = 0; i < exames.length; i++) {
    const exame = exames[i];
    aoProgredir?.(i, exames.length);
    if (!(await existe(exame.uri))) continue;
    const nome = nomeDoPdf(exame.id);
    comPdf.push(nome);
    if (noDrive.has(nome)) continue; // o PDF de um exame não muda
    const id = await criar(token, nome, 'application/pdf');
    try {
      await enviar(token, id, exame.uri as string, 'application/pdf');
    } catch (erro) {
      await drive(token, `/files/${id}`, { method: 'DELETE' }).catch(() => undefined);
      throw erro;
    }
  }

  const lista = `${FileSystem.cacheDirectory}${NOME_LISTA}`;
  const conteudo = { versao: 3, criadoEm: new Date().toISOString(), exames: exames.map(({ uri: _uri, ...resto }) => resto) };
  await FileSystem.writeAsStringAsync(lista, JSON.stringify(conteudo));
  try {
    await enviar(token, noDrive.get(NOME_LISTA) ?? (await criar(token, NOME_LISTA, 'application/json')), lista, 'application/json');
  } finally {
    await FileSystem.deleteAsync(lista, { idempotent: true });
  }

  // PDFs de exames que a pessoa removeu do celular saem do Drive também.
  for (const [nome, id] of noDrive) {
    if (nome.startsWith('pdf_') && !comPdf.includes(nome)) {
      await drive(token, `/files/${id}`, { method: 'DELETE' }).catch(() => undefined);
    }
  }
  aoProgredir?.(exames.length, exames.length);
}

/** Baixa do Drive a lista e os PDFs que faltam neste celular. */
export async function restaurarBackup(aoProgredir?: (feitos: number, total: number) => void): Promise<Exame[]> {
  const token = await tokenDoGoogle();
  const noDrive = await listar(token);
  const idLista = noDrive.get(NOME_LISTA);
  if (!idLista) throw new Error('Não há backup do MedCloud nesta conta Google.');

  const resposta = await drive(token, `/files/${idLista}?alt=media`);
  let dados: any;
  try {
    dados = await resposta.json();
  } catch {
    throw new Error('O backup no Drive está danificado.');
  }
  if (!Array.isArray(dados?.exames)) throw new Error('O backup no Drive está danificado.');

  const exames: Exame[] = [];
  for (let i = 0; i < dados.exames.length; i++) {
    aoProgredir?.(i, dados.exames.length);
    const bruto = dados.exames[i];
    if (!bruto || typeof bruto.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(bruto.id)) continue;
    const exame: Exame = { ...bruto, uri: undefined };
    const idPdf = noDrive.get(nomeDoPdf(exame.id));
    const destino = arquivoDoExame(exame.id);
    if (await existe(destino)) {
      exame.uri = destino;
    } else if (idPdf) {
      const baixado = await FileSystem.downloadAsync(`${DRIVE}/files/${idPdf}?alt=media`, destino, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (baixado.status === 200) exame.uri = baixado.uri;
      else await FileSystem.deleteAsync(destino, { idempotent: true });
    }
    exames.push(exame);
  }
  aoProgredir?.(dados.exames.length, dados.exames.length);
  return exames;
}

export async function sairDoGoogle(): Promise<void> {
  await GoogleSignin.signOut().catch(() => undefined);
}
