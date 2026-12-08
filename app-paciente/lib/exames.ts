import * as FileSystem from 'expo-file-system/legacy';

import { API_URL, chamarApi, ErroDaApi } from './api';
import { emLotes, exameDoPendente, Pendente } from './caixa';
import { supabase } from './supabase';

export type DadoClinico = {
  tipo?: 'lab' | 'pacs';
  nome?: string;
  valor?: number | string;
  uni?: string;
  ref?: string;
  url?: string;
};

export type Exame = {
  id: string;
  nome: string;
  categoria: string;
  data: string;
  timestamp: number;
  dadosClinicos: DadoClinico[] | null;
  /** Arquivo no celular (file://) ou, em exames de versões antigas, a URL pública antiga. */
  uri?: string;
  /** true quando o exame veio do laboratório pelo código do paciente. */
  doCodigo?: boolean;
  temLaudo?: boolean;
  /** 'proprio': PDF que a pessoa anexou. Nunca vai para o servidor (só celular e Drive). */
  origem?: 'proprio';
};

/** Exames que o laboratório enviou e ainda não foram confirmados por este app. */
export async function buscarPendentes(): Promise<Pendente[]> {
  const { data, error } = await supabase.rpc('meus_exames_pendentes');
  if (error) throw new Error('Não foi possível buscar seus exames agora.');
  return (data ?? []) as Pendente[];
}

export function arquivoDoExame(id: string): string {
  return `${FileSystem.documentDirectory}laudo_${id.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
}

/** O arquivo existe e não está vazio. */
export async function arquivoValido(uri: string | undefined): Promise<boolean> {
  if (!uri || !uri.startsWith('file')) return false;
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists && !info.isDirectory && (info.size ?? 0) > 0;
  } catch {
    return false;
  }
}

/** Confere se o arquivo começa como PDF ("%PDF-"); página de erro com status 200 não passa. */
export async function pareceUmPdf(uri: string): Promise<boolean> {
  try {
    const inicio = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position: 0, length: 5 });
    return inicio === 'JVBERi0='; // "%PDF-" em base64
  } catch {
    return false;
  }
}

/**
 * Baixa um PDF para `destino` sem deixar arquivo pela metade: baixa num temporário, confere
 * (status 200, não vazio, começa com %PDF-) e só então move. Lança erro se não deu.
 */
export async function baixarPdf(url: string, destino: string, cabecalhos?: Record<string, string>): Promise<string> {
  const temporario = `${destino}.baixando`;
  try {
    const { status } = await FileSystem.downloadAsync(url, temporario, cabecalhos ? { headers: cabecalhos } : undefined);
    if (status !== 200 || !(await arquivoValido(temporario)) || !(await pareceUmPdf(temporario))) {
      throw new Error('Não foi possível baixar o PDF.');
    }
    await FileSystem.deleteAsync(destino, { idempotent: true });
    await FileSystem.moveAsync({ from: temporario, to: destino });
    return destino;
  } catch (erro) {
    await FileSystem.deleteAsync(temporario, { idempotent: true }).catch(() => undefined);
    throw erro instanceof Error && erro.message === 'Não foi possível baixar o PDF.'
      ? erro
      : new Error('Não foi possível baixar o PDF. Confira a internet e o espaço livre.');
  }
}

/** Baixa o PDF de um exame da caixa para o celular. */
async function baixarPdfDaCaixa(id: string): Promise<string> {
  const { url } = await chamarApi<{ url?: unknown }>('/api/caixa/laudo-link', { exameId: id });
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('Resposta inválida do servidor.');
  return baixarPdf(url, arquivoDoExame(id));
}

/** Recebe um exame da caixa: baixa o PDF (se tem) e devolve o exame pronto para guardar. */
export async function receberDaCaixa(p: Pendente): Promise<Exame> {
  const uri = p.tem_laudo ? await baixarPdfDaCaixa(String(p.id)) : undefined;
  return exameDoPendente(p, uri);
}

/** Avisa que os exames já estão guardados no celular: o servidor apaga as linhas e os PDFs. */
export async function confirmarRecebidos(ids: string[]): Promise<void> {
  for (const lote of emLotes(ids)) {
    await chamarApi('/api/caixa/confirmar', { exameIds: lote });
  }
}

/**
 * Garante uma cópia do PDF no celular e devolve o caminho local (file://).
 * Exame ainda na caixa: baixa por link de 5 minutos. Exame antigo (URL pública): tenta baixar.
 */
export async function garantirPdfLocal(exame: Exame): Promise<string> {
  if (await arquivoValido(exame.uri)) return exame.uri as string;
  if (exame.origem === 'proprio') throw new Error('O arquivo deste PDF não está mais neste celular. Restaure o backup do Drive.');

  if (exame.doCodigo) {
    if (exame.temLaudo === false) throw new Error('Este exame não tem PDF.');
    try {
      return await baixarPdfDaCaixa(exame.id);
    } catch (erro) {
      if (erro instanceof ErroDaApi && erro.status === 404) {
        throw new Error('O PDF não está neste celular e já saiu do servidor. Restaure o backup do Drive ou peça ao laboratório.');
      }
      throw erro;
    }
  }
  if (exame.uri && exame.uri.startsWith('https://')) {
    try {
      return await baixarPdf(exame.uri, arquivoDoExame(exame.id));
    } catch {
      // a URL antiga não responde mais
    }
  }
  throw new Error('O PDF deste exame não está mais disponível. Peça ao laboratório para reenviar.');
}

/** Lê os valores do PDF na API do portal (mesma leitura que o laboratório usa). */
export async function lerValoresDoPdf(arquivoLocal: string): Promise<DadoClinico[]> {
  const formData = new FormData();
  formData.append('file', { uri: arquivoLocal, name: 'exame.pdf', type: 'application/pdf' } as unknown as Blob);

  const resposta = await fetch(`${API_URL}/api/parse-pdf`, { method: 'POST', body: formData });
  if (!resposta.ok) {
    let detalhe = '';
    try {
      detalhe = (await resposta.json()).detail || '';
    } catch {
      // resposta sem JSON
    }
    throw new Error(detalhe || `Não foi possível ler o PDF (erro ${resposta.status}).`);
  }
  const dados = await resposta.json();
  return ((dados.dadosClinicos ?? []) as DadoClinico[]).filter((d) => d.tipo === 'lab');
}

/** Item é exame laboratorial com valores (o portal grava tipo 'lab'; exames antigos podem vir sem tipo). */
export function ehValorLaboratorial(d: DadoClinico): boolean {
  return Boolean(d && d.nome) && (d.tipo === 'lab' || d.tipo === undefined);
}
