// Caixa de exames do app (app-paciente/lib/caixa.ts): o que baixar, o que só confirmar e como juntar.
// Rodar: node --experimental-strip-types --test "tests/app/*.test.mjs"
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emLotes, exameDoPendente, juntarRecebidos, planoDaCaixa } from '../../app-paciente/lib/caixa.ts';

const pendente = (id, extra = {}) => ({
  id,
  categoria: 'Laboratoriais',
  nome_arquivo: `Laudo ${id}.pdf`,
  dados_estruturados: null,
  created_at: '2026-12-01T12:00:00Z',
  tem_laudo: true,
  ...extra,
});

test('baixa o que não está no celular e só confirma o que já está ou foi removido', () => {
  const locais = [
    { id: '1', uri: 'file:///laudo_1.pdf' }, // já guardado com o PDF
    { id: '2' }, // da versão antiga, sem o PDF no celular
    { id: '4' }, // sem PDF no servidor também
  ];
  const plano = planoDaCaixa(
    [pendente('1'), pendente('2'), pendente('3'), pendente('4', { tem_laudo: false }), pendente('5')],
    locais,
    ['5'],
  );
  assert.deepEqual(plano.baixar.map((p) => p.id), ['2', '3']);
  assert.deepEqual(plano.soConfirmar, ['1', '4', '5']);
});

test('pendente vira exame do celular sem inventar data', () => {
  const exame = exameDoPendente(pendente(7, { created_at: null, categoria: null, nome_arquivo: null }), 'file:///x.pdf');
  assert.equal(exame.id, '7');
  assert.equal(exame.data, 'Sem data');
  assert.equal(exame.timestamp, 0);
  assert.equal(exame.categoria, 'Outros');
  assert.equal(exame.nome, 'Laudo_Medico.pdf');
  assert.equal(exame.uri, 'file:///x.pdf');
  assert.equal(exame.doCodigo, true);
});

test('juntar mantém valores lidos no celular e ordena do mais novo', () => {
  const lido = [{ tipo: 'lab', nome: 'Glicose', valor: 90 }];
  const locais = [
    { id: '1', timestamp: 10, dadosClinicos: lido, nome: 'a' },
    { id: '2', timestamp: 30, dadosClinicos: null, nome: 'b' },
  ];
  const recebidos = [
    { id: '1', timestamp: 10, dadosClinicos: null, nome: 'a', uri: 'file:///1.pdf' },
    { id: '3', timestamp: 20, dadosClinicos: null, nome: 'c' },
  ];
  const lista = juntarRecebidos(locais, recebidos);
  assert.deepEqual(lista.map((e) => e.id), ['2', '3', '1']);
  assert.deepEqual(lista.find((e) => e.id === '1').dadosClinicos, lido);
  assert.equal(lista.find((e) => e.id === '1').uri, 'file:///1.pdf');
});

test('confirma em lotes de até 200', () => {
  const ids = Array.from({ length: 401 }, (_, i) => String(i));
  assert.deepEqual(emLotes(ids).map((l) => l.length), [200, 200, 1]);
  assert.deepEqual(emLotes([]), []);
});
