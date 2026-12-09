import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';

import { chamarApi } from './api';
import {
  cifrarPacote,
  codigoCurtoDeBytes,
  derivarDoCodigo,
  paraBase64,
  TAMANHO_CODIGO_CURTO,
} from './compartilhamentoCripto';
import { Exame } from './exames';
import { supabase } from './supabase';

// Compartilhar com o médico: o celular cifra os exames escolhidos com uma chave tirada de um
// código curto aleatório e envia só o arquivo cifrado. O médico lê o QR (ou digita o código) e a
// página dele decifra no navegador. Formato em docs/SEGURANCA-BANCO.md (fase 3).

const LIMITE_PACOTE = 19 * 1024 * 1024; // o bucket aceita até 20 MB
const TRINTA_MINUTOS = 30 * 60 * 1000;

export type Compartilhamento = {
  id: string;
  codigo: string;
  expiraEm: number;
};

export type ResumoCompartilhamento = {
  id: string;
  criadoEm: number;
  expiraEm: number;
  ativo: boolean;
  aberturas: number[];
};

/** Monta, cifra e envia o pacote. Devolve o código que o médico precisa. */
export async function compartilhar(exames: Exame[], aoProgredir?: (etapa: string) => void): Promise<Compartilhamento> {
  aoProgredir?.('Preparando os exames…');
  const itens = [];
  let tamanho = 0;
  for (const exame of exames) {
    let pdf: string | null = null;
    if (exame.uri?.startsWith('file')) {
      pdf = await FileSystem.readAsStringAsync(exame.uri, { encoding: FileSystem.EncodingType.Base64 }).catch(() => null);
      if (pdf === null) throw new Error(`Não foi possível ler o PDF de "${exame.nome}". Abra-o uma vez e tente de novo.`);
    }
    tamanho += (pdf?.length ?? 0) + 2048;
    if (tamanho > LIMITE_PACOTE) throw new Error('Os exames escolhidos passam de 19 MB. Escolha menos exames.');
    itens.push({
      nome: exame.nome,
      categoria: exame.categoria,
      data: exame.data,
      dadosClinicos: exame.dadosClinicos,
      pdf,
    });
  }

  aoProgredir?.('Cifrando…');
  const codigo = codigoCurtoDeBytes(Crypto.getRandomBytes(TAMANHO_CODIGO_CURTO));
  const { chave, busca } = derivarDoCodigo(codigo);
  const conteudo = JSON.stringify({ versao: 1, criadoEm: new Date().toISOString(), exames: itens });
  const pacote = cifrarPacote(conteudo, chave, Crypto.getRandomBytes(12));
  if (pacote.length > LIMITE_PACOTE) throw new Error('Os exames escolhidos passam de 19 MB. Escolha menos exames.');

  const arquivo = `${FileSystem.cacheDirectory}compartilhamento.bin`;
  await FileSystem.writeAsStringAsync(arquivo, paraBase64(pacote), { encoding: FileSystem.EncodingType.Base64 });
  try {
    aoProgredir?.('Enviando…');
    const criado = await chamarApi<{ id: string; envio: string; expiraEm: string }>('/api/compartilhamento', { busca });
    if (!criado?.envio?.startsWith('https://')) throw new Error('Resposta inválida do servidor.');
    let enviado = false;
    try {
      const envio = await FileSystem.uploadAsync(criado.envio, arquivo, {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      enviado = envio.status >= 200 && envio.status < 300;
    } catch {
      enviado = false;
    }
    if (!enviado) {
      await encerrarCompartilhamento(criado.id).catch(() => undefined);
      throw new Error('Não foi possível enviar os exames agora. Confira a internet e tente de novo.');
    }
    // Conta o prazo pelo relógio deste celular (pode estar adiantado ou atrasado em relação ao servidor).
    const restante = Date.parse(criado.expiraEm) - Date.now();
    const prazo = Number.isFinite(restante) && restante > 0 ? Math.min(restante, TRINTA_MINUTOS) : TRINTA_MINUTOS;
    return { id: criado.id, codigo, expiraEm: Date.now() + prazo };
  } finally {
    await FileSystem.deleteAsync(arquivo, { idempotent: true });
  }
}

/** Encerra antes da hora: o arquivo cifrado é apagado e o código deixa de valer. */
export async function encerrarCompartilhamento(id: string): Promise<void> {
  await chamarApi('/api/compartilhamento/encerrar', { id });
}

/** Compartilhamentos recentes da conta, com cada vez que o médico abriu. */
export async function meusCompartilhamentos(): Promise<ResumoCompartilhamento[]> {
  const { data, error } = await supabase.rpc('meus_compartilhamentos');
  if (error) throw new Error('Não foi possível ver os compartilhamentos agora.');
  const porId = new Map<string, ResumoCompartilhamento>();
  for (const ev of (data ?? []) as { compartilhamento_id: string; evento: string; em: string; expira_em: string | null; ativo: boolean }[]) {
    const resumo =
      porId.get(ev.compartilhamento_id) ??
      { id: ev.compartilhamento_id, criadoEm: 0, expiraEm: ev.expira_em ? Date.parse(ev.expira_em) : 0, ativo: ev.ativo, aberturas: [] };
    if (ev.evento === 'aberto') resumo.aberturas.push(Date.parse(ev.em));
    if (ev.evento === 'criado') resumo.criadoEm = Date.parse(ev.em);
    porId.set(ev.compartilhamento_id, resumo);
  }
  return [...porId.values()].sort((a, b) => b.criadoEm - a.criadoEm);
}
