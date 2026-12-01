// Testes do código do paciente do app (app-paciente/lib/codigoPaciente.ts).
// Rodar: node --experimental-strip-types --test "tests/app/*.test.mjs"  (Node 22; no Node 23.6+ o flag é opcional)
// Os mesmos exemplos estão em tests/test_extrator.py (API) e no SQL (medcloud.normalizar_codigo).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

import {
  ALFABETO,
  codigoDeBytes,
  formatarCodigo,
  normalizarCodigo,
  TAMANHO_CODIGO,
} from '../../app-paciente/lib/codigoPaciente.ts';

test('código tem 28 caracteres do alfabeto Crockford (140 bits)', () => {
  assert.equal(ALFABETO.length, 32);
  assert.equal(TAMANHO_CODIGO * Math.log2(ALFABETO.length) >= 128, true);
  for (let i = 0; i < 200; i++) {
    const codigo = codigoDeBytes(randomBytes(TAMANHO_CODIGO));
    assert.match(codigo, /^[0-9A-HJKMNP-TV-Z]{28}$/);
    assert.equal(normalizarCodigo(codigo), codigo);
  }
});

test('cada byte usa só os 5 bits de baixo, sem viés', () => {
  const bytes = new Uint8Array(TAMANHO_CODIGO).map((_, i) => i * 37);
  const codigo = codigoDeBytes(bytes);
  for (let i = 0; i < TAMANHO_CODIGO; i++) assert.equal(codigo[i], ALFABETO[bytes[i] & 31]);
});

test('recusa poucos bytes', () => {
  assert.throws(() => codigoDeBytes(new Uint8Array(10)));
});

test('normalização igual à da API e do banco', () => {
  assert.equal(normalizarCodigo(' abcd-efgh-jkmn-pqrs-tvwx-yz01-2345 '), 'ABCDEFGHJKMNPQRSTVWXYZ012345');
  assert.equal(normalizarCodigo('abcd efgh jkmn pqrs tvwx yzol 2345'), 'ABCDEFGHJKMNPQRSTVWXYZ012345');
  assert.equal(normalizarCodigo('UBCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345'), null);
  assert.equal(normalizarCodigo('510004'), null);
  assert.equal(normalizarCodigo(''), null);
  assert.equal(normalizarCodigo(null), null);
});

test('formato para mostrar e para o QR', () => {
  assert.equal(formatarCodigo('ABCDEFGHJKMNPQRSTVWXYZ012345'), 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345');
  assert.equal(normalizarCodigo(formatarCodigo('ABCDEFGHJKMNPQRSTVWXYZ012345')), 'ABCDEFGHJKMNPQRSTVWXYZ012345');
});
