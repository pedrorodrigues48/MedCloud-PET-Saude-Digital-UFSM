import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';

import { arquivoDoExame, Exame } from './exames';

// PDFs que a própria pessoa anexa (exame de outro lugar, receita, laudo antigo).
// Ficam só no celular e no backup do Drive: nunca vão para o servidor.

const TAMANHO_MAXIMO = 15 * 1024 * 1024;

/** Abre o seletor de arquivos. Devolve null se a pessoa desistir. */
export async function anexarPdf(categoria: string): Promise<Exame | null> {
  const escolha = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (escolha.canceled || !escolha.assets?.length) return null;
  const arquivo = escolha.assets[0];
  if (arquivo.size && arquivo.size > TAMANHO_MAXIMO) {
    throw new Error('Este PDF passa de 15 MB. Escolha um arquivo menor.');
  }

  const id = `proprio-${Crypto.randomUUID()}`;
  const destino = arquivoDoExame(id);
  try {
    await FileSystem.copyAsync({ from: arquivo.uri, to: destino });
  } catch {
    throw new Error('Não foi possível guardar o PDF. Confira o espaço livre no celular.');
  } finally {
    FileSystem.deleteAsync(arquivo.uri, { idempotent: true }).catch(() => undefined);
  }

  const agora = new Date();
  return {
    id,
    nome: (arquivo.name || 'Meu PDF.pdf').slice(0, 120),
    categoria,
    data: agora.toLocaleDateString('pt-BR'),
    timestamp: agora.getTime(),
    dadosClinicos: null,
    uri: destino,
    origem: 'proprio',
  };
}
