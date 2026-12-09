// Caixa de exames: o laboratório envia, o app baixa, guarda no celular e confirma.
// Depois da confirmação o servidor apaga a linha e o PDF (o servidor só segura o exame em trânsito).
//
// Este arquivo não importa nada do React Native, para poder ser testado com Node
// (a parte que baixa e confirma fica em exames.ts).

import type { DadoClinico, Exame } from './exames';

export type Pendente = {
  id: string;
  categoria: string | null;
  nome_arquivo: string | null;
  dados_estruturados: DadoClinico[] | null;
  created_at: string | null;
  tem_laudo: boolean;
};

export const MAXIMO_POR_CONFIRMACAO = 200;

export function exameDoPendente(p: Pendente, uri?: string): Exame {
  // Sem data no banco: não inventa "hoje" (a data mudaria a cada atualização e o exame pularia na lista).
  const quando = p.created_at ? new Date(p.created_at) : null;
  return {
    id: String(p.id),
    nome: p.nome_arquivo || 'Laudo_Medico.pdf',
    categoria: p.categoria || 'Outros',
    data: quando ? quando.toLocaleDateString('pt-BR') : 'Sem data',
    timestamp: quando ? quando.getTime() : 0,
    dadosClinicos: Array.isArray(p.dados_estruturados) ? p.dados_estruturados : null,
    uri,
    doCodigo: true,
    temLaudo: p.tem_laudo,
  };
}

/**
 * O que fazer com cada pendente:
 * - `baixar`: ainda não está guardado neste celular;
 * - `soConfirmar`: já está guardado (com o PDF, se tem) ou a pessoa removeu do celular.
 */
export function planoDaCaixa(
  pendentes: Pendente[],
  locais: Exame[],
  escondidos: string[],
): { baixar: Pendente[]; soConfirmar: string[] } {
  const guardados = new Map(locais.map((e) => [e.id, e]));
  const baixar: Pendente[] = [];
  const soConfirmar: string[] = [];
  for (const p of pendentes) {
    const id = String(p.id);
    const local = guardados.get(id);
    if (escondidos.includes(id) || (local && (!p.tem_laudo || local.uri?.startsWith('file')))) {
      soConfirmar.push(id);
    } else {
      baixar.push(p);
    }
  }
  return { baixar, soConfirmar };
}

/** Junta os recebidos à lista do celular. Valores já lidos no celular não se perdem. */
export function juntarRecebidos(locais: Exame[], recebidos: Exame[]): Exame[] {
  const porId = new Map(locais.map((e) => [e.id, e]));
  for (const novo of recebidos) {
    const antigo = porId.get(novo.id);
    const temValores = Boolean(novo.dadosClinicos && novo.dadosClinicos.length > 0);
    porId.set(novo.id, antigo ? { ...antigo, ...novo, dadosClinicos: temValores ? novo.dadosClinicos : antigo.dadosClinicos } : novo);
  }
  return [...porId.values()].sort((a, b) => b.timestamp - a.timestamp);
}

export function emLotes<T>(itens: T[], tamanho = MAXIMO_POR_CONFIRMACAO): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}
