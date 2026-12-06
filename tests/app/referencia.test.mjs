// Testes da leitura de valor e referência do app (app-paciente/lib/referencia.ts).
// Rodar: node --experimental-strip-types --test "tests/app/*.test.mjs"
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lerFaixa, numeroDoValor, situacaoDoValor } from '../../app-paciente/lib/referencia.ts';

test('valor com vírgula ou ponto vira número', () => {
  assert.equal(numeroDoValor('5,2'), 5.2);
  assert.equal(numeroDoValor('5.2'), 5.2);
  assert.equal(numeroDoValor(95), 95);
  assert.equal(numeroDoValor(' 140 '), 140);
});

test('texto que não é número não vira valor', () => {
  assert.equal(numeroDoValor('reagente'), null);
  assert.equal(numeroDoValor('<0,5'), null);
  assert.equal(numeroDoValor(''), null);
  assert.equal(numeroDoValor(undefined), null);
  assert.equal(numeroDoValor(Number.NaN), null);
});

test('faixa nos formatos do portal e do laudo', () => {
  assert.deepEqual(lerFaixa('3.5 - 5.1'), { minimo: 3.5, maximo: 5.1 });
  assert.deepEqual(lerFaixa('70 a 99'), { minimo: 70, maximo: 99 });
  assert.deepEqual(lerFaixa('4000 – 11000'), { minimo: 4000, maximo: 11000 });
  assert.deepEqual(lerFaixa('0,7 a 1,3'), { minimo: 0.7, maximo: 1.3 });
});

test('faixa estranha não é usada', () => {
  assert.equal(lerFaixa(''), null);
  assert.equal(lerFaixa('Desejável: < 190'), null);
  assert.equal(lerFaixa('99 - 70'), null);
  assert.equal(lerFaixa(undefined), null);
});

test('situação do valor em relação à referência', () => {
  assert.equal(situacaoDoValor('3,1', '3.5 - 5.1'), 'abaixo');
  assert.equal(situacaoDoValor(4.3, '3.5 - 5.1'), 'dentro');
  assert.equal(situacaoDoValor('3.5', '3.5 - 5.1'), 'dentro');
  assert.equal(situacaoDoValor('120', '70 a 99'), 'acima');
  assert.equal(situacaoDoValor('120', ''), null);
  assert.equal(situacaoDoValor('reagente', '70 a 99'), null);
});
