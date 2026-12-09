// Aviso de privacidade: o app (app-paciente/lib/privacidade.ts) e o portal
// (portal-laboratorio/privacidade.html) mostram o mesmo texto.
// Rodar: node --experimental-strip-types --test "tests/app/*.test.mjs"
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
    CONTATO_PRIVACIDADE,
    ENCARREGADO_PRIVACIDADE,
    SECOES_PRIVACIDADE,
    VERSAO_PRIVACIDADE,
} from '../../app-paciente/lib/privacidade.ts';

const html = readFileSync(new URL('../../portal-laboratorio/privacidade.html', import.meta.url), 'utf8');
const escapar = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

test('o portal tem as mesmas seções, na mesma ordem, e a mesma versão do app', () => {
    const titulos = [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
    assert.deepEqual(titulos, SECOES_PRIVACIDADE.map((s) => escapar(s.titulo)));
    assert.ok(html.includes(`Atualizado em ${VERSAO_PRIVACIDADE}`));
});

test('o portal tem cada parágrafo do app', () => {
    for (const secao of SECOES_PRIVACIDADE) {
        for (const paragrafo of secao.paragrafos) {
            assert.ok(html.includes(`<p>${escapar(paragrafo)}</p>`), paragrafo.slice(0, 60));
        }
    }
});

test('o aviso cobre o que a LGPD pede', () => {
    const texto = SECOES_PRIVACIDADE.flatMap((s) => [s.titulo, ...s.paragrafos]).join(' ');
    const itens = ['controlador', 'art. 11, I', 'art. 33', 'Estados Unidos', '30 dias', '30 minutos', '180 dias', 'art. 18', 'ANPD'];
    for (const item of itens) {
        assert.ok(texto.includes(item), item);
    }
    assert.ok(texto.includes(CONTATO_PRIVACIDADE));
    assert.ok(texto.includes(ENCARREGADO_PRIVACIDADE));
});

test('a página não tem script (passa no CSP e não coleta nada)', () => {
    assert.ok(!/<script/i.test(html));
});
