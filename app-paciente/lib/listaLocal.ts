import AsyncStorage from '@react-native-async-storage/async-storage';

import { DadoClinico, Exame } from './exames';

// Onde o app guarda a lista de exames e os exames que a pessoa removeu deste celular.
export const CHAVE_EXAMES = '@meus_exames';
export const CHAVE_APAGADOS = '@exames_apagados';

/** Tira usuário/senha de PACS que versões antigas do app deixaram guardados no celular. */
function semSenhaPacs(dados: DadoClinico[] | null | undefined): DadoClinico[] | null {
  if (!Array.isArray(dados)) return null;
  return dados.map((d) => {
    if (d?.tipo !== 'pacs') return d;
    const { url, tipo, nome, valor, uni } = d;
    return { url, tipo, nome, valor, uni };
  });
}

/** Exames gravados por versões antigas podem ter id numérico e senha do PACS. */
export function normalizarLocal(e: any): Exame {
  return {
    ...e,
    id: String(e?.id ?? ''),
    nome: e?.nome || 'Laudo_Medico.pdf',
    timestamp: Number(e?.timestamp) || 0,
    dadosClinicos: semSenhaPacs(e?.dadosClinicos),
  };
}

export async function lerLista<T>(chave: string, padrao: T): Promise<T> {
  try {
    const texto = await AsyncStorage.getItem(chave);
    return texto ? (JSON.parse(texto) as T) : padrao;
  } catch {
    return padrao;
  }
}
