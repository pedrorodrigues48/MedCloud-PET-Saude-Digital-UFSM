import * as FileSystem from 'expo-file-system/legacy';

import { supabase } from './supabase';

// API do portal do laboratório (Vercel): leitura de PDF e link assinado do laudo.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://med-cloud-pet-saude-digital-ufsm.vercel.app').replace(/\/$/, '');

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
  /** Arquivo baixado no celular (file://) ou, em exames de versões antigas, a URL pública antiga. */
  uri?: string;
  /** true quando o exame veio do código novo: o PDF abre por link assinado. */
  doCodigo?: boolean;
  temLaudo?: boolean;
};

type LinhaExame = {
  id: string;
  categoria: string | null;
  nome_arquivo: string | null;
  dados_estruturados: DadoClinico[] | null;
  created_at: string | null;
  tem_laudo: boolean;
};

/** Exames do paciente no servidor. O banco só devolve as linhas deste código. */
export async function buscarExamesDoServidor(codigo: string): Promise<Exame[]> {
  const { data, error } = await supabase.rpc('exames_do_paciente', { p_codigo: codigo });
  if (error) throw new Error('Não foi possível buscar seus exames agora.');
  return ((data ?? []) as LinhaExame[]).map((linha) => {
    // Sem data no banco: não inventa "hoje" (a data mudaria a cada atualização e o exame pularia na lista).
    const quando = linha.created_at ? new Date(linha.created_at) : null;
    return {
      id: String(linha.id),
      nome: linha.nome_arquivo || 'Laudo_Medico.pdf',
      categoria: linha.categoria || 'Outros',
      data: quando ? quando.toLocaleDateString('pt-BR') : 'Sem data',
      timestamp: quando ? quando.getTime() : 0,
      dadosClinicos: Array.isArray(linha.dados_estruturados) ? linha.dados_estruturados : null,
      doCodigo: true,
      temLaudo: linha.tem_laudo,
    };
  });
}

async function arquivoExiste(uri: string | undefined): Promise<boolean> {
  if (!uri || !uri.startsWith('file')) return false;
  try {
    return (await FileSystem.getInfoAsync(uri)).exists;
  } catch {
    return false;
  }
}

async function pedirLinkAssinado(codigo: string, exameId: string): Promise<string> {
  const controle = new AbortController();
  const limite = setTimeout(() => controle.abort(), 15_000);
  let resposta: Response;
  try {
    resposta = await fetch(`${API_URL}/api/laudo-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo, exameId }),
      signal: controle.signal,
    });
  } catch {
    throw new Error('Sem conexão com o servidor. Tente de novo.');
  } finally {
    clearTimeout(limite);
  }
  if (!resposta.ok) {
    throw new Error(resposta.status === 404 ? 'Laudo não encontrado.' : 'Não foi possível abrir o laudo agora. Tente de novo.');
  }
  const { url } = await resposta.json();
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('Resposta inválida do servidor.');
  return url;
}

/**
 * Garante uma cópia do PDF no celular e devolve o caminho local (file://).
 * Exame do código novo: pede um link assinado de 5 minutos e baixa.
 * Exame antigo (URL pública): tenta baixar; deixa de funcionar quando o bucket fica privado.
 */
export async function garantirPdfLocal(codigo: string, exame: Exame): Promise<string> {
  if (await arquivoExiste(exame.uri)) return exame.uri as string;

  let origem: string;
  if (exame.doCodigo) {
    if (exame.temLaudo === false) throw new Error('Este exame não tem PDF.');
    origem = await pedirLinkAssinado(codigo, exame.id);
  } else if (exame.uri && exame.uri.startsWith('https://')) {
    origem = exame.uri;
  } else {
    throw new Error('O PDF deste exame não está mais disponível. Peça ao laboratório para reenviar.');
  }

  const destino = `${FileSystem.documentDirectory}laudo_${exame.id.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
  const { status, uri } = await FileSystem.downloadAsync(origem, destino);
  if (status !== 200) {
    await FileSystem.deleteAsync(uri, { idempotent: true });
    throw new Error('Não foi possível baixar o PDF.');
  }
  return uri;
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
