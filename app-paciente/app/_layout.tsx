import { IBMPlexMono_400Regular, IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono';
import {
  IBMPlexSans_400Regular,
  IBMPlexSans_500Medium,
  IBMPlexSans_600SemiBold,
  useFonts,
} from '@expo-google-fonts/ibm-plex-sans';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ProvedorConta, useConta } from '../hooks/useConta';
import { ProvedorExames } from '../hooks/useExames';

function Telas() {
  const { iniciando, sessao, identidade } = useConta();
  if (iniciando) return null;
  const logado = Boolean(sessao);

  return (
    <ProvedorExames usuario={sessao?.user.id ?? null} codigo={identidade?.codigo ?? null}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={logado}>
          <Stack.Screen name="index" />
          <Stack.Screen name="perfil" />
          <Stack.Screen name="compartilhar" />
        </Stack.Protected>
        <Stack.Protected guard={!logado}>
          <Stack.Screen name="entrar" />
        </Stack.Protected>
        {/* Aberta pelo link do e-mail; entra pelo código do link, então vale logado ou não. */}
        <Stack.Screen name="nova-senha" />
        {/* Aviso de privacidade: aberto antes de criar a conta e depois, no perfil. */}
        <Stack.Screen name="privacidade" />
      </Stack>
    </ProvedorExames>
  );
}

export default function RootLayout() {
  // Mesma fonte do portal do laboratório (IBM Plex). Se falhar, segue com a fonte do sistema.
  const [carregou, erro] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
  });

  if (!carregou && !erro) return null;

  return (
    <ProvedorConta>
      <Telas />
      <StatusBar style="light" />
    </ProvedorConta>
  );
}
