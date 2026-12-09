import { supabase } from './supabase';

// API do portal do laboratório (Vercel). Rotas da conta em portal-laboratorio/api/_conta.py.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://med-cloud-pet-saude-digital-ufsm.vercel.app').replace(/\/$/, '');

/** Endereço da página do médico; o código vai depois do #, que nunca chega ao servidor. */
export function linkDoMedico(codigoCurto: string): string {
  return `${API_URL}/medico.html#${codigoCurto}`;
}

export class ErroDaApi extends Error {
  constructor(
    mensagem: string,
    readonly status: number,
  ) {
    super(mensagem);
  }
}

/** POST na API com o login do paciente. Erros viram mensagens curtas, prontas para mostrar. */
export async function chamarApi<T>(caminho: string, corpo?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ErroDaApi('Entre na sua conta para continuar.', 401);

  const controle = new AbortController();
  const limite = setTimeout(() => controle.abort(), 20_000);
  let resposta: Response;
  try {
    resposta = await fetch(`${API_URL}${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: controle.signal,
    });
  } catch {
    throw new ErroDaApi('Sem conexão com o servidor. Tente de novo.', 0);
  } finally {
    clearTimeout(limite);
  }

  let dados: any = null;
  try {
    dados = await resposta.json();
  } catch {
    // resposta sem JSON
  }
  if (!resposta.ok) {
    const detalhe = typeof dados?.detail === 'string' ? dados.detail : '';
    throw new ErroDaApi(detalhe || `O servidor não respondeu agora (erro ${resposta.status}).`, resposta.status);
  }
  return dados as T;
}
