import { ehValorLaboratorial, Exame } from './exames';
import { numeroDoValor } from './referencia';

export type PontoHistorico = { data: string; valor: number };

/**
 * Valores de um marcador (ex.: glicose) ao longo dos exames, do mais antigo ao mais novo.
 * Só junta valores na mesma unidade do exame mais recente: misturar mg/dL com mmol/L engana.
 * `examesDoMaisNovo` precisa vir ordenado do mais novo para o mais antigo.
 */
export function montarHistorico(examesDoMaisNovo: Exame[], marcador: string) {
  const leituras = examesDoMaisNovo
    .map((ex) => {
      const achado = ex.dadosClinicos?.find((m) => ehValorLaboratorial(m) && m.nome === marcador);
      const valor = achado ? numeroDoValor(achado.valor) : null;
      return valor === null ? null : { data: ex.data, valor, uni: achado?.uni ?? '' };
    })
    .filter((item): item is { data: string; valor: number; uni: string } => item !== null);

  const unidade = leituras[0]?.uni ?? '';
  const pontos: PontoHistorico[] = leituras
    .filter((item) => item.uni === unidade)
    .map(({ data, valor }) => ({ data, valor }))
    .reverse();

  return { pontos, unidade, omitiuValores: pontos.length < leituras.length };
}
