import { createClient } from '@supabase/supabase-js';
import 'react-native-url-polyfill/auto';

// Configuração lida de variáveis de ambiente (arquivo .env, veja .env.example).
// O Expo só embute variáveis com prefixo EXPO_PUBLIC_ e acessadas de forma literal.
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'Configuração do Supabase ausente: defina EXPO_PUBLIC_SUPABASE_URL e EXPO_PUBLIC_SUPABASE_KEY no arquivo app-paciente/.env (copie de .env.example).'
  );
}

export const supabase = createClient(supabaseUrl, supabaseKey);
