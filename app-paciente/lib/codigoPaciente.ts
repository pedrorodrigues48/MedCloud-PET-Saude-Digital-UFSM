// Código secreto do paciente: 28 caracteres em base32 Crockford (140 bits).
//
// Quem tem o código vê os exames, então ele precisa ser impossível de adivinhar.
// A mesma regra de normalização existe no portal (app.js), na API (_extrator.py)
// e no banco (medcloud.normalizar_codigo): maiúsculas, sem hífen/espaço,
// I e L viram 1, O vira 0.
//
// Este arquivo não importa nada do React Native, para poder ser testado com Node.

export const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const TAMANHO_CODIGO = 28;
const CODIGO_VALIDO = /^[0-9A-HJKMNP-TV-Z]{28}$/;

/** Monta o código a partir de bytes aleatórios (cada byte vira 5 bits; 256 é múltiplo de 32, sem viés). */
export function codigoDeBytes(bytes: Uint8Array): string {
  if (bytes.length < TAMANHO_CODIGO) {
    throw new Error('Bytes aleatórios insuficientes para o código do paciente.');
  }
  let codigo = '';
  for (let i = 0; i < TAMANHO_CODIGO; i++) {
    codigo += ALFABETO[bytes[i] & 31];
  }
  return codigo;
}

export function normalizarCodigo(texto: string | null | undefined): string | null {
  const limpo = String(texto ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  return CODIGO_VALIDO.test(limpo) ? limpo : null;
}

/** XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX, para ler em voz alta ou digitar. */
export function formatarCodigo(codigo: string): string {
  return (codigo.match(/.{1,4}/g) ?? []).join('-');
}
