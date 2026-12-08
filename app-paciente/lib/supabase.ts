import AsyncStorage from '@react-native-async-storage/async-storage';
import { gcm } from '@noble/ciphers/aes.js';
import { createClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import 'react-native-url-polyfill/auto';

import { deBase64, deUtf8, paraBase64, utf8 } from './compartilhamentoCripto';

// Configuração lida de variáveis de ambiente (arquivo .env, veja .env.example).
// O Expo só embute variáveis com prefixo EXPO_PUBLIC_ e acessadas de forma literal.
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'Configuração do Supabase ausente: defina EXPO_PUBLIC_SUPABASE_URL e EXPO_PUBLIC_SUPABASE_KEY no arquivo app-paciente/.env (copie de .env.example).'
  );
}

/**
 * Onde o login fica guardado. A sessão passa do limite do SecureStore (2 KB), então vai cifrada
 * no AsyncStorage, e só a chave AES (32 bytes, nova a cada gravação) fica no Keystore.
 */
const nomeDaChave = (chave: string) => `medcloud.sessao.${chave.replace(/[^A-Za-z0-9._-]/g, '_')}`;

const armazenamentoDaSessao = {
  async getItem(chave: string): Promise<string | null> {
    const [guardado, chaveAes] = await Promise.all([
      AsyncStorage.getItem(chave),
      SecureStore.getItemAsync(nomeDaChave(chave)),
    ]);
    if (!guardado || !chaveAes) return null;
    try {
      const bytes = deBase64(guardado);
      const aberto = gcm(deBase64(chaveAes), bytes.subarray(0, 12)).decrypt(bytes.subarray(12));
      return deUtf8(aberto);
    } catch {
      return null; // chave trocada ou dado corrompido: pede login de novo
    }
  },
  async setItem(chave: string, valor: string): Promise<void> {
    const chaveAes = Crypto.getRandomBytes(32);
    const iv = Crypto.getRandomBytes(12);
    const cifrado = gcm(chaveAes, iv).encrypt(utf8(valor));
    const pacote = new Uint8Array(12 + cifrado.length);
    pacote.set(iv);
    pacote.set(cifrado, 12);
    await SecureStore.setItemAsync(nomeDaChave(chave), paraBase64(chaveAes));
    await AsyncStorage.setItem(chave, paraBase64(pacote));
  },
  async removeItem(chave: string): Promise<void> {
    await Promise.all([AsyncStorage.removeItem(chave), SecureStore.deleteItemAsync(nomeDaChave(chave))]);
  },
};

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    storage: armazenamentoDaSessao,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // PKCE: o link do e-mail (nova senha, confirmação) traz um código que só este celular troca.
    flowType: 'pkce',
  },
});

// Renova o login só com o app aberto (recomendação do Supabase para React Native).
AppState.addEventListener('change', (estado) => {
  if (estado === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
