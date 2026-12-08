// Cifra do compartilhamento com o médico (app-paciente/lib/compartilhamentoCripto.ts).
// A página do médico decifra com a WebCrypto do navegador: aqui a WebCrypto do Node faz o papel
// dela, para garantir que as duas pontas se entendem.
// Rodar: node --experimental-strip-types --test "tests/app/*.test.mjs"  (depois de npm ci em app-paciente)
import assert from 'node:assert/strict';
import { randomBytes, webcrypto } from 'node:crypto';
import { test } from 'node:test';

import {
  cifrarPacote,
  codigoCurtoDeBytes,
  deBase64,
  decifrarPacote,
  deUtf8,
  derivarDoCodigo,
  formatarCodigoCurto,
  normalizarCodigoCurto,
  paraBase64,
  TAMANHO_CODIGO_CURTO,
} from '../../app-paciente/lib/compartilhamentoCripto.ts';

const { subtle } = webcrypto;
const texto = (t) => new TextEncoder().encode(t);

// O que a página do médico faz (mesmo formato do docs/SEGURANCA-BANCO.md).
async function derivarNoNavegador(codigo) {
  const base = await subtle.importKey('raw', texto(codigo), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const params = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: texto('medcloud-compartilhamento-v1'), info: texto(info) });
  const chave = await subtle.deriveKey(params('chave'), base, { name: 'AES-GCM', length: 256 }, false, ['decrypt', 'encrypt']);
  const busca = Buffer.from(await subtle.deriveBits(params('busca'), base, 256)).toString('hex');
  return { chave, busca };
}

async function decifrarNoNavegador(pacote, chave) {
  assert.equal(pacote[0], 1);
  const aberto = await subtle.decrypt({ name: 'AES-GCM', iv: pacote.subarray(1, 13) }, chave, pacote.subarray(13));
  return new TextDecoder().decode(aberto);
}

test('código curto: 16 caracteres Crockford, 80 bits', () => {
  assert.equal(TAMANHO_CODIGO_CURTO * 5, 80);
  for (let i = 0; i < 200; i++) {
    const codigo = codigoCurtoDeBytes(randomBytes(TAMANHO_CODIGO_CURTO));
    assert.match(codigo, /^[0-9A-HJKMNP-TV-Z]{16}$/);
    assert.equal(normalizarCodigoCurto(formatarCodigoCurto(codigo)), codigo);
  }
  assert.throws(() => codigoCurtoDeBytes(randomBytes(4)));
});

test('normaliza o que o médico digita', () => {
  assert.equal(normalizarCodigoCurto('abcd-efgh-ijkl-mnop'), 'ABCDEFGH1JK1MN0P');
  assert.equal(normalizarCodigoCurto(' 0000 1111 2222 3333 '), '0000111122223333');
  assert.equal(normalizarCodigoCurto('0000-1111-2222'), null); // curto demais
  assert.equal(normalizarCodigoCurto('0000-1111-2222-333U'), null); // U não existe no alfabeto
  assert.equal(formatarCodigoCurto('0000111122223333'), '0000-1111-2222-3333');
});

test('app e navegador tiram a mesma busca do código', async () => {
  const codigo = codigoCurtoDeBytes(randomBytes(16));
  const doApp = derivarDoCodigo(formatarCodigoCurto(codigo));
  const doNavegador = await derivarNoNavegador(codigo);
  assert.match(doApp.busca, /^[0-9a-f]{64}$/);
  assert.equal(doApp.busca, doNavegador.busca);
  assert.notEqual(derivarDoCodigo('0000111122223333').busca, derivarDoCodigo('0000111122223334').busca);
});

test('o navegador abre o pacote que o app cifrou', async () => {
  const codigo = codigoCurtoDeBytes(randomBytes(16));
  const conteudo = JSON.stringify({ exames: [{ nome: 'Hemograma', valor: 'ção ✓' }] });
  const pacote = cifrarPacote(conteudo, derivarDoCodigo(codigo).chave, randomBytes(12));

  // Passa pelo base64, como no arquivo que o app grava antes de enviar.
  const lido = deBase64(paraBase64(pacote));
  assert.deepEqual(lido, pacote);
  assert.equal(await decifrarNoNavegador(lido, (await derivarNoNavegador(codigo)).chave), conteudo);
  assert.equal(decifrarPacote(lido, derivarDoCodigo(codigo).chave), conteudo);
});

test('código errado ou pacote alterado não abre', async () => {
  const pacote = cifrarPacote('segredo', derivarDoCodigo('0000111122223333').chave, randomBytes(12));
  assert.throws(() => decifrarPacote(pacote, derivarDoCodigo('0000111122223334').chave));
  const alterado = pacote.slice();
  alterado[alterado.length - 1] ^= 1;
  assert.throws(() => decifrarPacote(alterado, derivarDoCodigo('0000111122223333').chave));
  await assert.rejects(decifrarNoNavegador(alterado, (await derivarNoNavegador('0000111122223333')).chave));
  assert.throws(() => cifrarPacote('x', derivarDoCodigo('0000111122223333').chave, randomBytes(8)));
});

test('base64 confere com o do Node em todos os tamanhos', () => {
  for (const tamanho of [0, 1, 2, 3, 4, 29_999, 30_000, 30_001, 90_002]) {
    const bytes = randomBytes(tamanho);
    assert.equal(paraBase64(bytes), Buffer.from(bytes).toString('base64'));
    assert.deepEqual(Buffer.from(deBase64(Buffer.from(bytes).toString('base64'))), bytes);
  }
});

test('decodifica UTF-8 à mão igual ao TextDecoder (Hermes pode não ter)', () => {
  for (const t of ['', 'abc', 'ção ãé', '✓ 中文', 'emoji 😀 fim', JSON.stringify({ a: 'ü' })]) {
    assert.equal(deUtf8(texto(t), false), t);
    assert.equal(deUtf8(texto(t), true), t);
  }
});
