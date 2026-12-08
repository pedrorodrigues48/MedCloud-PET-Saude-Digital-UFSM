import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import * as FileSystem from 'expo-file-system/legacy';

import { arquivoDoExame, arquivoValido, baixarPdf, Exame } from './exames';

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

type ArquivoNoDrive = { id: string; tamanho: number };

/** Nome -> arquivo do app no Drive. */
async function listar(token: string): Promise<Map<string, ArquivoNoDrive>> {
  const arquivos = new Map<string, ArquivoNoDrive>();
  let pagina = '';
  do {
    const resposta = await drive(
      token,
      `/files?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name,size)${pagina ? `&pageToken=${encodeURIComponent(pagina)}` : ''}`,
    );
    const dados = await resposta.json();
    for (const f of dados.files ?? []) {
      if (!arquivos.has(f.name)) arquivos.set(f.name, { id: f.id, tamanho: Number(f.size) || 0 });
    }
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

async function apagarNoDrive(token: string, id: string): Promise<void> {
  await drive(token, `/files/${id}`, { method: 'DELETE' }).catch(() => undefined);
}

const MAXIMO_EXAMES = 5000;
const texto = (v: unknown, maximo: number): string | undefined =>
  typeof v === 'string' ? v.slice(0, maximo) : typeof v === 'number' ? String(v) : undefined;

/** Monta um exame campo a campo a partir do backup (o arquivo pode ter sido alterado). */
function exameDoBackup(bruto: any): Exame | null {
  if (!bruto || typeof bruto !== 'object' || typeof bruto.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(bruto.id)) return null;
  const dados = Array.isArray(bruto.dadosClinicos)
    ? bruto.dadosClinicos
        .filter((d: any) => d && typeof d === 'object')
        .slice(0, 500)
        .map((d: any) => ({
          tipo: d.tipo === 'lab' || d.tipo === 'pacs' ? d.tipo : undefined,
          nome: texto(d.nome, 200),
          valor: typeof d.valor === 'number' ? d.valor : texto(d.valor, 100),
          uni: texto(d.uni, 50),
          ref: texto(d.ref, 200),
          url: typeof d.url === 'string' && /^https:\/\//i.test(d.url) ? d.url.slice(0, 2000) : undefined,
        }))
    : null;
  return {
    id: bruto.id,
    nome: texto(bruto.nome, 200) || 'Laudo_Medico.pdf',
    categoria: texto(bruto.categoria, 60) || 'Outros',
    data: texto(bruto.data, 30) || 'Sem data',
    timestamp: Number.isFinite(bruto.timestamp) ? bruto.timestamp : 0,
    dadosClinicos: dados,
    doCodigo: bruto.doCodigo === true ? true : undefined,
    temLaudo: typeof bruto.temLaudo === 'boolean' ? bruto.temLaudo : undefined,
    origem: bruto.origem === 'proprio' ? 'proprio' : undefined,
  };
}

/** Lista que está no Drive (vazia se ainda não há backup). */
async function listaDoDrive(token: string, arquivo?: ArquivoNoDrive): Promise<Exame[]> {
  if (!arquivo) return [];
  const resposta = await drive(token, `/files/${arquivo.id}?alt=media`);
  let dados: any;
  try {
    dados = await resposta.json();
  } catch {
    throw new Error('O backup no Drive está danificado.');
  }
  if (!Array.isArray(dados?.exames)) throw new Error('O backup no Drive está danificado.');
  return dados.exames.slice(0, MAXIMO_EXAMES).map(exameDoBackup).filter(Boolean) as Exame[];
}

/**
 * Copia para o Drive a lista e os PDFs deste celular. Nunca apaga do Drive o que o celular só não
 * tem (celular novo, arquivo perdido): a lista do Drive é juntada com a do celular. Sai do Drive
 * só o que a pessoa removeu de propósito (`removidos`).
 */
export async function fazerBackup(
  exames: Exame[],
  removidos: string[],
  aoProgredir?: (feitos: number, total: number) => void,
): Promise<void> {
  const token = await tokenDoGoogle();
  const noDrive = await listar(token);
  const tirar = new Set(removidos);

  for (let i = 0; i < exames.length; i++) {
    const exame = exames[i];
    aoProgredir?.(i, exames.length);
    if (!(await arquivoValido(exame.uri))) continue;
    const nome = nomeDoPdf(exame.id);
    const atual = noDrive.get(nome);
    if (atual && atual.tamanho > 0) continue; // o PDF de um exame não muda
    const id = atual?.id ?? (await criar(token, nome, 'application/pdf'));
    try {
      await enviar(token, id, exame.uri as string, 'application/pdf');
    } catch (erro) {
      if (!atual) await apagarNoDrive(token, id); // não deixa arquivo vazio para trás
      throw erro;
    }
  }

  // Junta com a lista que já está no Drive: o que só existe lá continua lá.
  const doCelular = new Set(exames.map((e) => e.id));
  const anteriores = (await listaDoDrive(token, noDrive.get(NOME_LISTA))).filter((e) => !doCelular.has(e.id) && !tirar.has(e.id));
  const lista = `${FileSystem.cacheDirectory}${NOME_LISTA}`;
  const conteudo = {
    versao: 3,
    criadoEm: new Date().toISOString(),
    exames: [...exames.map(({ uri: _uri, ...resto }) => resto), ...anteriores],
  };
  await FileSystem.writeAsStringAsync(lista, JSON.stringify(conteudo));
  try {
    const idLista = noDrive.get(NOME_LISTA)?.id ?? (await criar(token, NOME_LISTA, 'application/json'));
    await enviar(token, idLista, lista, 'application/json');
  } finally {
    await FileSystem.deleteAsync(lista, { idempotent: true });
  }

  for (const id of tirar) {
    const arquivo = noDrive.get(nomeDoPdf(id));
    if (arquivo) await apagarNoDrive(token, arquivo.id);
  }
  aoProgredir?.(exames.length, exames.length);
}

/** Baixa do Drive a lista e os PDFs que faltam neste celular. */
export async function restaurarBackup(aoProgredir?: (feitos: number, total: number) => void): Promise<Exame[]> {
  const token = await tokenDoGoogle();
  const noDrive = await listar(token);
  if (!noDrive.has(NOME_LISTA)) throw new Error('Não há backup do MedCloud nesta conta Google.');
  const exames = await listaDoDrive(token, noDrive.get(NOME_LISTA));

  for (let i = 0; i < exames.length; i++) {
    aoProgredir?.(i, exames.length);
    const exame = exames[i];
    const destino = arquivoDoExame(exame.id);
    const pdf = noDrive.get(nomeDoPdf(exame.id));
    if (await arquivoValido(destino)) {
      exame.uri = destino;
    } else if (pdf && pdf.tamanho > 0) {
      exame.uri = await baixarPdf(`${DRIVE}/files/${pdf.id}?alt=media`, destino, { Authorization: `Bearer ${token}` }).catch(
        () => undefined,
      );
    }
  }
  aoProgredir?.(exames.length, exames.length);
  return exames;
}

export async function sairDoGoogle(): Promise<void> {
  // Revoga a permissão do Drive: quem entrar depois neste celular escolhe a própria conta Google.
  await GoogleSignin.revokeAccess().catch(() => undefined);
  await GoogleSignin.signOut().catch(() => undefined);
}
