// Leitura do valor e da faixa de referência que o laboratório enviou.
// Sem dependências do React Native: os testes rodam direto no Node (tests/app).

export type Situacao = 'abaixo' | 'dentro' | 'acima';

/** "5,2", "5.2" ou 5.2 viram 5.2. Texto que não é número vira null. */
export function numeroDoValor(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== 'string') return null;
  const texto = valor.trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(texto)) return null;
  return Number(texto);
}

/** Faixa no formato do portal ("3.5 - 5.1", "70 a 99", "4000 – 11000"). */
export function lerFaixa(ref: unknown): { minimo: number; maximo: number } | null {
  if (typeof ref !== 'string') return null;
  const partes = ref.trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:-|–|—|a|até)\s*(\d+(?:[.,]\d+)?)$/i);
  if (!partes) return null;
  const minimo = numeroDoValor(partes[1]);
  const maximo = numeroDoValor(partes[2]);
  if (minimo === null || maximo === null || minimo > maximo) return null;
  return { minimo, maximo };
}

/** Onde o valor fica em relação à referência do laudo. null quando não dá para saber. */
export function situacaoDoValor(valor: unknown, ref: unknown): Situacao | null {
  const numero = numeroDoValor(valor);
  const faixa = lerFaixa(ref);
  if (numero === null || !faixa) return null;
  if (numero < faixa.minimo) return 'abaixo';
  if (numero > faixa.maximo) return 'acima';
  return 'dentro';
}

export const TEXTO_SITUACAO: Record<Situacao, string> = {
  abaixo: 'Abaixo da referência',
  dentro: 'Dentro da referência',
  acima: 'Acima da referência',
};
