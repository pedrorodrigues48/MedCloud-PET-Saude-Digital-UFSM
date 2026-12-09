// Cifra do compartilhamento com o médico. Formato em docs/SEGURANCA-BANCO.md (fase 3):
//
//   código curto: 16 caracteres base32 Crockford (80 bits), mostrado como XXXX-XXXX-XXXX-XXXX;
//   HKDF-SHA256(código, sal "medcloud-compartilhamento-v1"):
//     info "chave" -> chave AES-256-GCM (nunca sai do celular nem do navegador do médico);
//     info "busca" -> identificador de busca, em hex, que vai para a API;
//   arquivo: 0x01 (versão) + IV (12 bytes) + texto cifrado com a etiqueta GCM (16 bytes).
//
// A página do médico (portal-laboratorio/medico.js) faz o mesmo com a WebCrypto do navegador;
// tests/app/compartilhamento.test.mjs confere que as duas pontas se entendem.
// Este arquivo não importa nada do React Native, para poder ser testado com Node.

import { gcm } from '@noble/ciphers/aes.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

// Mesmo alfabeto do código do paciente (lib/codigoPaciente.ts). Copiado para este arquivo rodar no
// Node sem resolver import de .ts.
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const TAMANHO_CODIGO_CURTO = 16;
export const VERSAO_PACOTE = 1;
const TAMANHO_IV = 12;
const CODIGO_CURTO_VALIDO = /^[0-9A-HJKMNP-TV-Z]{16}$/;

export function utf8(texto: string): Uint8Array {
  return new TextEncoder().encode(texto);
}

/** UTF-8 -> texto. O Hermes (React Native) pode não ter TextDecoder; aí decodifica à mão. */
export function deUtf8(bytes: Uint8Array, nativo = typeof TextDecoder !== 'undefined'): string {
  if (nativo) return new TextDecoder().decode(bytes);
  const partes: string[] = [];
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++];
    let c: number;
    if (b < 0x80) c = b;
    else if (b < 0xe0) c = ((b & 31) << 6) | (bytes[i++] & 63);
    else if (b < 0xf0) c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    else c = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    partes.push(String.fromCodePoint(c));
  }
  return partes.join('');
}

const SAL = utf8('medcloud-compartilhamento-v1');

/** 16 caracteres a partir de bytes aleatórios (cada byte vira 5 bits, sem viés). */
export function codigoCurtoDeBytes(bytes: Uint8Array): string {
  if (bytes.length < TAMANHO_CODIGO_CURTO) throw new Error('Bytes aleatórios insuficientes.');
  let codigo = '';
  for (let i = 0; i < TAMANHO_CODIGO_CURTO; i++) codigo += ALFABETO[bytes[i] & 31];
  return codigo;
}

/** Mesma regra do código do paciente: maiúsculas, sem hífen/espaço, I e L viram 1, O vira 0. */
export function normalizarCodigoCurto(texto: string | null | undefined): string | null {
  const limpo = String(texto ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  return CODIGO_CURTO_VALIDO.test(limpo) ? limpo : null;
}

export function formatarCodigoCurto(codigo: string): string {
  return (codigo.match(/.{1,4}/g) ?? []).join('-');
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Chave AES e identificador de busca, os dois tirados do código curto. */
export function derivarDoCodigo(codigoCurto: string): { chave: Uint8Array; busca: string } {
  const codigo = normalizarCodigoCurto(codigoCurto);
  if (!codigo) throw new Error('Código de compartilhamento inválido.');
  const segredo = utf8(codigo);
  return {
    chave: hkdf(sha256, segredo, SAL, utf8('chave'), 32),
    busca: hex(hkdf(sha256, segredo, SAL, utf8('busca'), 32)),
  };
}

/** Cifra o texto. O IV precisa ser novo e aleatório a cada pacote (quem chama gera). */
export function cifrarPacote(texto: string, chave: Uint8Array, iv: Uint8Array): Uint8Array {
  if (iv.length !== TAMANHO_IV) throw new Error('IV inválido.');
  const cifrado = gcm(chave, iv).encrypt(utf8(texto));
  const pacote = new Uint8Array(1 + TAMANHO_IV + cifrado.length);
  pacote[0] = VERSAO_PACOTE;
  pacote.set(iv, 1);
  pacote.set(cifrado, 1 + TAMANHO_IV);
  return pacote;
}

/** Abre o pacote; lança erro se a chave estiver errada ou o arquivo tiver sido alterado. */
export function decifrarPacote(pacote: Uint8Array, chave: Uint8Array): string {
  if (pacote.length < 1 + TAMANHO_IV + 16 || pacote[0] !== VERSAO_PACOTE) throw new Error('Pacote inválido.');
  const iv = pacote.subarray(1, 1 + TAMANHO_IV);
  const aberto = gcm(chave, iv).decrypt(pacote.subarray(1 + TAMANHO_IV));
  return deUtf8(aberto);
}

// Base64 sem depender de Buffer/atob.
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function paraBase64(bytes: Uint8Array): string {
  // Em pedaços: juntar milhões de caracteres um a um fica lento no celular.
  const pedacos: string[] = [];
  for (let inicio = 0; inicio < bytes.length; inicio += 30_000) {
    pedacos.push(base64DoPedaco(bytes.subarray(inicio, Math.min(inicio + 30_000, bytes.length))));
  }
  return pedacos.join('');
}

function base64DoPedaco(bytes: Uint8Array): string {
  let saida = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    saida += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    saida += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    saida += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return saida;
}

export function deBase64(texto: string): Uint8Array {
  const limpo = texto.replace(/[^A-Za-z0-9+/]/g, '');
  const saida = new Uint8Array(Math.floor((limpo.length * 3) / 4));
  let j = 0;
  for (let i = 0; i < limpo.length; i += 4) {
    const n =
      (B64.indexOf(limpo[i]) << 18) |
      (B64.indexOf(limpo[i + 1]) << 12) |
      ((i + 2 < limpo.length ? B64.indexOf(limpo[i + 2]) : 0) << 6) |
      (i + 3 < limpo.length ? B64.indexOf(limpo[i + 3]) : 0);
    saida[j++] = (n >> 16) & 255;
    if (i + 2 < limpo.length) saida[j++] = (n >> 8) & 255;
    if (i + 3 < limpo.length) saida[j++] = n & 255;
  }
  return saida.subarray(0, j);
}
