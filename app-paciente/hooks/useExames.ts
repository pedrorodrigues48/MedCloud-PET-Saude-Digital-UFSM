import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';

import { buscarExamesDoServidor, Exame, garantirPdfLocal } from '../lib/exames';
import { CHAVE_APAGADOS, CHAVE_EXAMES, lerLista, normalizarLocal } from '../lib/listaLocal';
import { IdentidadePaciente, obterOuCriarCodigo, trocarCodigo } from '../lib/paciente';

const INTERVALO_ATUALIZACAO = 60_000; // sem Realtime: o app pergunta ao servidor de tempos em tempos

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false, // o app nunca zerava o número no ícone
  }),
});

async function avisarNovosResultados(quantos: number) {
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        // Texto genérico: a notificação aparece na tela bloqueada e não deve revelar o tipo de exame.
        title: 'MedCloud',
        body: quantos === 1 ? 'Você tem um novo resultado.' : `Você tem ${quantos} novos resultados.`,
        sound: true,
      },
      trigger: null,
    });
  } catch (erro) {
    console.warn('Falha ao agendar notificação:', erro);
  }
}

/**
 * Guarda o código do paciente e a lista de exames, e mantém a lista em dia com o servidor:
 * ao abrir, ao voltar para o app e a cada minuto.
 */
export function useExames() {
  const [identidade, setIdentidade] = useState<IdentidadePaciente | null>(null);
  const [exames, setExames] = useState<Exame[]>([]);
  const [carregando, setCarregando] = useState(true);

  // A lista, os removidos e o código ficam também em refs: a atualização automática roda fora
  // do ciclo de render e precisa sempre do valor mais novo (sem sobrescrever o que mudou no meio).
  const examesRef = useRef<Exame[]>([]);
  const apagadosRef = useRef<string[]>([]);
  const codigoRef = useRef('');
  const geracaoRef = useRef(0); // muda quando o código é trocado: resposta antiga é descartada
  const filaRef = useRef<Promise<void>>(Promise.resolve());

  const aplicarLista = useCallback((nova: Exame[]) => {
    examesRef.current = nova;
    setExames(nova);
    AsyncStorage.setItem(CHAVE_EXAMES, JSON.stringify(nova)).catch(() => undefined);
  }, []);

  const gravarExames = useCallback(
    (atualizar: (lista: Exame[]) => Exame[]) => aplicarLista(atualizar(examesRef.current)),
    [aplicarLista],
  );

  const sincronizarAgora = useCallback(
    async (avisarNovos: boolean) => {
      const codigo = codigoRef.current;
      if (!codigo) return;
      const geracao = geracaoRef.current;
      const remotos = await buscarExamesDoServidor(codigo);
      if (geracao !== geracaoRef.current || codigo !== codigoRef.current) return;

      const apagados = apagadosRef.current;
      const locais = examesRef.current;
      const porId = new Map(locais.map((e) => [e.id, e]));

      const visiveis = remotos.filter((r) => !apagados.includes(r.id));
      const novos = visiveis.filter((r) => !porId.has(r.id));
      const mesclados = visiveis.map((r) => {
        const local = porId.get(r.id);
        if (!local) return r;
        const valoresDoServidor = r.dadosClinicos && r.dadosClinicos.length > 0;
        return { ...r, uri: local.uri, dadosClinicos: valoresDoServidor ? r.dadosClinicos : local.dadosClinicos };
      });
      const idsRemotos = new Set(remotos.map((r) => r.id));
      const soNoCelular = locais.filter((l) => !idsRemotos.has(l.id) && !apagados.includes(l.id));
      aplicarLista([...mesclados, ...soNoCelular].sort((a, b) => b.timestamp - a.timestamp));

      if (avisarNovos && novos.length > 0) await avisarNovosResultados(novos.length);
    },
    [aplicarLista],
  );

  // Uma atualização por vez, em fila (nenhuma é descartada).
  const sincronizar = useCallback(
    (avisarNovos: boolean) => {
      const proxima = filaRef.current
        .then(() => sincronizarAgora(avisarNovos))
        .catch((erro) => console.warn('Falha ao buscar exames:', erro));
      filaRef.current = proxima;
      return proxima;
    },
    [sincronizarAgora],
  );

  // Exames de versões antigas ainda apontam para a URL pública. Enquanto o bucket for público,
  // baixa uma cópia para o celular, para o laudo continuar abrindo depois que ele fechar.
  const baixarLaudosAntigos = useCallback(async () => {
    for (const exame of examesRef.current) {
      if (exame.doCodigo || !exame.uri || !exame.uri.startsWith('https://')) continue;
      try {
        const local = await garantirPdfLocal(codigoRef.current, exame);
        gravarExames((atual) => atual.map((e) => (e.id === exame.id ? { ...e, uri: local } : e)));
      } catch {
        // sem rede ou bucket já privado: fica como está
      }
    }
  }, [gravarExames]);

  useEffect(() => {
    let ativo = true;

    const iniciar = async () => {
      Notifications.requestPermissionsAsync().catch(() => undefined);

      apagadosRef.current = (await lerLista<unknown[]>(CHAVE_APAGADOS, [])).map(String);
      const locais = (await lerLista<unknown[]>(CHAVE_EXAMES, [])).map(normalizarLocal);
      if (!ativo) return;
      aplicarLista(locais);

      try {
        const eu = await obterOuCriarCodigo();
        if (!ativo) return;
        codigoRef.current = eu.codigo;
        setIdentidade(eu);
        await sincronizar(locais.length > 0);
        baixarLaudosAntigos();
      } catch (erro) {
        console.error('Falha ao preparar o código do paciente:', erro);
        Alert.alert('Erro', 'Não foi possível preparar o seu código de paciente. Feche e abra o app de novo.');
      } finally {
        if (ativo) setCarregando(false);
      }
    };
    iniciar();

    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') sincronizar(true);
    });
    const relogio = setInterval(() => {
      if (AppState.currentState === 'active') sincronizar(true);
    }, INTERVALO_ATUALIZACAO);

    return () => {
      ativo = false;
      assinatura.remove();
      clearInterval(relogio);
    };
  }, [aplicarLista, sincronizar, baixarLaudosAntigos]);

  /** Só esconde neste celular: o exame continua guardado no laboratório. Devolve false se não deu. */
  const esconderDoCelular = useCallback(
    async (item: Exame): Promise<boolean> => {
      if (!apagadosRef.current.includes(item.id)) apagadosRef.current = [...apagadosRef.current, item.id];
      try {
        // Grava a lista de escondidos primeiro: se o app fechar no meio, o exame não volta.
        await AsyncStorage.setItem(CHAVE_APAGADOS, JSON.stringify(apagadosRef.current));
      } catch {
        return false;
      }
      gravarExames((lista) => lista.filter((e) => e.id !== item.id));
      if (item.uri?.startsWith('file')) {
        await FileSystem.deleteAsync(item.uri, { idempotent: true }).catch(() => undefined);
      }
      return true;
    },
    [gravarExames],
  );

  /**
   * Passa a usar o código de outro celular (troca de aparelho). Os exames do código atual
   * saem deste celular e entram os do código novo, buscados no servidor.
   */
  const usarOutroCodigo = useCallback(
    async (texto: string) => {
      const anterior = codigoRef.current;
      const codigo = await trocarCodigo(texto); // lança erro se o código for inválido
      if (codigo === anterior) return;

      geracaoRef.current += 1;
      codigoRef.current = codigo;
      const antigos = examesRef.current;
      apagadosRef.current = [];
      await AsyncStorage.removeItem(CHAVE_APAGADOS).catch(() => undefined);
      setIdentidade((atual) => ({ codigo, idAntigo: atual?.idAntigo ?? null }));
      aplicarLista([]);
      for (const exame of antigos) {
        if (exame.uri?.startsWith('file')) {
          await FileSystem.deleteAsync(exame.uri, { idempotent: true }).catch(() => undefined);
        }
      }
      await sincronizar(false);
    },
    [aplicarLista, sincronizar],
  );

  return { identidade, exames, carregando, sincronizar, gravarExames, esconderDoCelular, usarOutroCodigo };
}
