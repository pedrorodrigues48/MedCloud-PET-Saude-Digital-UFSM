// Página do médico (portal-laboratorio/medico.js): lê o código e abre o pacote que o app cifra.
// O vetor abaixo foi gerado pelo app (app-paciente/lib/compartilhamentoCripto.ts) com o código
// 0000-1111-2222-3333 e IV 00..0B: se um dos lados mudar o formato, este teste quebra.
// Rodar: node --test "tests/app/*.test.mjs"
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const BUSCA = '7c9f5977b11dab5644b382db3e6a202fde9c84867b63bd7e24fc4e6cf7b54a63';
const PACOTE =
    'AQABAgMEBQYHCAkKC545FnlOy8ymlTmh5ivNqchkRcDn0LhIpuaFlXI5buYDSddNQUM9fQjV/y0HKCWsJhJpr2c3UAwfI+6B5G0+Ihuy7JrhCHO4pwmVFrcziHGHPnlAQcaxNUAsffExzqgUfkJ88rAe0Osb8dvxZGTBEh8aIUIADwzP5OtXxVY9zm5JLxQ2lZF8a+/ewihC7QxYq8IxvsYLe31BIGjYTOguz6/BM24fqUI1LgoHue77rDYHnbuY7TYZmxPHIMSpuqL3XtB1';

// Carrega o script do navegador num contexto com o mínimo que ele usa ao ser lido.
const codigoFonte = readFileSync(new URL('../../portal-laboratorio/medico.js', import.meta.url), 'utf8');
const contexto = vm.createContext({
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    document: { addEventListener() {} },
    window: {},
});
vm.runInContext(`${codigoFonte}\nthis.medico = { normalizarCodigo, codigoDoTexto, derivar, decifrar };`, contexto);
const { normalizarCodigo, codigoDoTexto, derivar, decifrar } = contexto.medico;

test('aceita o código do QR (endereço com #) ou digitado', () => {
    assert.equal(codigoDoTexto('https://portal.exemplo/medico.html#0000111122223333'), '0000111122223333');
    assert.equal(codigoDoTexto(' 0000-1111-2222-3333 '), '0000111122223333');
    assert.equal(codigoDoTexto('oooo-iiii-2222-3333'), '0000111122223333');
    assert.equal(normalizarCodigo('0000-1111-2222'), null);
    assert.equal(codigoDoTexto('https://outro.site/'), null);
});

test('tira do código a mesma busca que o app', async () => {
    assert.equal((await derivar('0000111122223333')).busca, BUSCA);
});

test('abre o pacote que o app cifrou', async () => {
    const { chave } = await derivar('0000111122223333');
    const conteudo = await decifrar(new Uint8Array(Buffer.from(PACOTE, 'base64')), chave);
    assert.equal(conteudo.exames[0].nome, 'Hemograma');
    assert.equal(conteudo.exames[0].dadosClinicos[0].valor, 90);
});

test('código errado ou pacote alterado não abre', async () => {
    const pacote = new Uint8Array(Buffer.from(PACOTE, 'base64'));
    await assert.rejects(decifrar(pacote, (await derivar('0000111122223334')).chave));
    const alterado = pacote.slice();
    alterado[20] ^= 1;
    await assert.rejects(decifrar(alterado, (await derivar('0000111122223333')).chave));
    await assert.rejects(decifrar(pacote.subarray(0, 10), (await derivar('0000111122223333')).chave));
});
