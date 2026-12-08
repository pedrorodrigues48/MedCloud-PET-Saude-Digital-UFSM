import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { codigoDeBytes, normalizarCodigo, TAMANHO_CODIGO } from './codigoPaciente';

// O código fica no armazenamento seguro do aparelho (Keystore/Keychain), não no AsyncStorage.
const CHAVE_CODIGO = 'medcloud.codigo_paciente';
// ID de 6 dígitos das versões antigas do app. Só é mostrado, para religar exames antigos.
const CHAVE_ID_ANTIGO = '@meu_id';

export type IdentidadePaciente = {
  codigo: string;
  idAntigo: string | null;
};

export async function obterOuCriarCodigo(): Promise<IdentidadePaciente> {
  const idAntigo = await AsyncStorage.getItem(CHAVE_ID_ANTIGO);

  const salvo = normalizarCodigo(await SecureStore.getItemAsync(CHAVE_CODIGO));
  if (salvo) return { codigo: salvo, idAntigo };

  const codigo = codigoDeBytes(Crypto.getRandomBytes(TAMANHO_CODIGO));
  await SecureStore.setItemAsync(CHAVE_CODIGO, codigo);
  return { codigo, idAntigo };
}

/** Código novo para este celular (o anterior era de outra conta ou foi aposentado). */
export async function gerarCodigoNovo(): Promise<string> {
  const codigo = codigoDeBytes(Crypto.getRandomBytes(TAMANHO_CODIGO));
  await SecureStore.setItemAsync(CHAVE_CODIGO, codigo);
  return codigo;
}

/** Guarda neste celular o código que a conta já tinha (entrou num celular novo). */
export async function trocarCodigo(codigoRestaurado: string): Promise<string> {
  const codigo = normalizarCodigo(codigoRestaurado);
  if (!codigo) throw new Error('Código inválido. Confira se digitou os 28 caracteres.');
  await SecureStore.setItemAsync(CHAVE_CODIGO, codigo);
  return codigo;
}
