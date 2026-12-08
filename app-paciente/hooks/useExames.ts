import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { juntarRecebidos, planoDaCaixa } from '../lib/caixa';
import { arquivoValido, buscarPendentes, confirmarRecebidos, Exame, garantirPdfLocal, receberDaCaixa } from '../lib/exames';
import { CHAVE_APAGADOS, CHAVE_EXAMES, lerLista, normalizarLocal } from '../lib/listaLocal';

const INTERVALO_ATUALIZACAO = 60_000; // sem Realtime: o app pergunta ao servidor de tempos em tempos
const CHAVE_BACKUP = '@ultimo_backup';
// Conta dona da lista deste celular: outra conta não vê nem mexe nos exames de quem saiu.
const CHAVE_DONO = '@dono_dos_exames';

export type InfoBackup = { em: number; ids: string[] } | null;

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

type EstadoExames = {
  exames: Exame[];
  carregando: boolean;
  backup: InfoBackup;
  /** Os exames deste celular são de outra conta (alguém saiu mantendo os dados). */
  deOutraConta: boolean;
  idsRemovidos: () => string[];
  sincronizar: (avisarNovos: boolean) => Promise<void>;
  gravarExames: (atualizar: (lista: Exame[]) => Exame[]) => void;
  adicionarExame: (exame: Exame) => Promise<void>;
  juntarDoBackup: (restaurados: Exame[]) => Promise<void>;
  marcarBackup: (ids: string[]) => Promise<void>;
  esconderDoCelular: (item: Exame) => Promise<boolean>;
  apagarTudoDoCelular: () => Promise<void>;
};

const Contexto = createContext<EstadoExames | null>(null);

/**
 * A lista de exames mora no celular. Com a conta pronta (`codigo`), o app olha a caixa no servidor
 * ao abrir, ao voltar para o app e a cada minuto: baixa o que chegou, guarda e confirma; depois da
 * confirmação o servidor apaga a cópia dele.
 */
export function ProvedorExames({
  usuario,
  codigo,
  children,
}: {
  usuario: string | null;
  codigo: string | null;
  children: React.ReactNode;
}) {
  const [exames, setExames] = useState<Exame[]>([]);
  const [dono, setDono] = useState<string | null | undefined>(undefined); // undefined: ainda lendo
  const [carregando, setCarregando] = useState(true);
  const [backup, setBackup] = useState<InfoBackup>(null);

  // A lista e os removidos ficam também em refs: a atualização automática roda fora do ciclo de
  // render e precisa sempre do valor mais novo (sem sobrescrever o que mudou no meio).
  const examesRef = useRef<Exame[]>([]);
  const apagadosRef = useRef<string[]>([]);
  const codigoRef = useRef<string | null>(codigo);
  const carregouRef = useRef(false);
  const filaRef = useRef<Promise<void>>(Promise.resolve());
  const geracaoRef = useRef(0); // muda quando a lista é apagada: sincronização antiga não grava mais

  const deOutraConta = Boolean(usuario && dono && dono !== usuario);
  // Só sincroniza quando a lista é desta conta.
  const codigoUtil = deOutraConta || dono === undefined ? null : codigo;

  /** Grava a lista. Só depois de gravada o app confirma o recebimento ao servidor. */
  const salvarLista = useCallback(async (nova: Exame[]) => {
    await AsyncStorage.setItem(CHAVE_EXAMES, JSON.stringify(nova));
    examesRef.current = nova;
    setExames(nova);
  }, []);

  const gravarExames = useCallback(
    (atualizar: (lista: Exame[]) => Exame[]) => {
      salvarLista(atualizar(examesRef.current)).catch(() => undefined);
    },
    [salvarLista],
  );

  const sincronizarAgora = useCallback(
    async (avisarNovos: boolean) => {
      if (!codigoRef.current || !carregouRef.current) return;
      const geracao = geracaoRef.current;
      const pendentes = await buscarPendentes();

      // Só confirma o que está mesmo no celular: arquivo apagado pelo sistema não conta.
      const ids = new Set(pendentes.map((p) => String(p.id)));
      const conferidos = await Promise.all(
        examesRef.current.map(async (e) => (ids.has(e.id) && !(await arquivoValido(e.uri)) ? { ...e, uri: undefined } : e)),
      );
      const { baixar, soConfirmar } = planoDaCaixa(pendentes, conferidos, apagadosRef.current);

      const recebidos: Exame[] = [];
      for (const pendente of baixar) {
        try {
          recebidos.push(await receberDaCaixa(pendente));
        } catch (erro) {
          // Só a mensagem: o erro do download pode trazer o link assinado.
          console.warn('Exame fica na caixa para a próxima vez:', erro instanceof Error ? erro.message : 'erro');
        }
      }
      if (geracao !== geracaoRef.current) return; // a lista foi apagada no meio
      if (recebidos.length > 0) await salvarLista(juntarRecebidos(examesRef.current, recebidos));
      if (geracao !== geracaoRef.current) return;

      const confirmar = [...soConfirmar, ...recebidos.map((r) => r.id)];
      if (confirmar.length > 0) await confirmarRecebidos(confirmar);
      if (avisarNovos && recebidos.length > 0) await avisarNovosResultados(recebidos.length);
    },
    [salvarLista],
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

  // Exames de versões antigas ainda apontam para a URL pública. Enquanto ela responder, baixa uma
  // cópia para o celular, para o laudo continuar abrindo depois que o bucket fechar.
  const baixarLaudosAntigos = useCallback(async () => {
    for (const exame of examesRef.current) {
      if (exame.doCodigo || !exame.uri || !exame.uri.startsWith('https://')) continue;
      try {
        const local = await garantirPdfLocal(exame);
        gravarExames((atual) => atual.map((e) => (e.id === exame.id ? { ...e, uri: local } : e)));
      } catch {
        // sem rede ou bucket já privado: fica como está
      }
    }
  }, [gravarExames]);

  // Lê o que está no celular uma vez.
  useEffect(() => {
    (async () => {
      Notifications.requestPermissionsAsync().catch(() => undefined);
      setDono(await AsyncStorage.getItem(CHAVE_DONO));
      apagadosRef.current = (await lerLista<unknown[]>(CHAVE_APAGADOS, [])).map(String);
      setBackup(await lerLista<InfoBackup>(CHAVE_BACKUP, null));
      const locais = (await lerLista<unknown[]>(CHAVE_EXAMES, [])).map(normalizarLocal);
      examesRef.current = locais;
      setExames(locais);
      carregouRef.current = true;
      setCarregando(false);
      baixarLaudosAntigos();
      if (codigoRef.current) sincronizar(locais.length > 0);
    })();
  }, [baixarLaudosAntigos, sincronizar]);

  // Lista sem dono (app 2.0.0 ou primeira conta): passa a ser da conta que entrou.
  useEffect(() => {
    if (usuario && dono === null) {
      AsyncStorage.setItem(CHAVE_DONO, usuario)
        .then(() => setDono(usuario))
        .catch(() => undefined);
    }
  }, [usuario, dono]);

  // Com a conta pronta: olha a caixa agora, ao voltar para o app e a cada minuto.
  useEffect(() => {
    codigoRef.current = codigoUtil;
    if (!codigoUtil) return;
    sincronizar(examesRef.current.length > 0);
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') sincronizar(true);
    });
    const relogio = setInterval(() => {
      if (AppState.currentState === 'active') sincronizar(true);
    }, INTERVALO_ATUALIZACAO);
    return () => {
      assinatura.remove();
      clearInterval(relogio);
    };
  }, [codigoUtil, sincronizar]);

  const adicionarExame = useCallback(
    async (exame: Exame) => {
      await salvarLista(juntarRecebidos(examesRef.current, [exame]));
    },
    [salvarLista],
  );

  /** Junta o que veio do Drive. Exames removidos antes voltam, porque a pessoa pediu o backup. */
  const juntarDoBackup = useCallback(
    async (restaurados: Exame[]) => {
      const ids = new Set(restaurados.map((e) => e.id));
      apagadosRef.current = apagadosRef.current.filter((id) => !ids.has(id));
      await AsyncStorage.setItem(CHAVE_APAGADOS, JSON.stringify(apagadosRef.current));
      await salvarLista(juntarRecebidos(examesRef.current, restaurados.map(normalizarLocal)));
    },
    [salvarLista],
  );

  /** Marca como copiados só os exames que foram no backup (não os que chegaram durante o envio). */
  const marcarBackup = useCallback(async (ids: string[]) => {
    const info = { em: Date.now(), ids };
    setBackup(info);
    await AsyncStorage.setItem(CHAVE_BACKUP, JSON.stringify(info));
  }, []);

  /** Só some deste celular. Devolve false se não deu para gravar. */
  const esconderDoCelular = useCallback(
    async (item: Exame): Promise<boolean> => {
      if (!apagadosRef.current.includes(item.id)) apagadosRef.current = [...apagadosRef.current, item.id];
      try {
        // Grava a lista de removidos primeiro: se o app fechar no meio, o exame não volta.
        await AsyncStorage.setItem(CHAVE_APAGADOS, JSON.stringify(apagadosRef.current));
        await salvarLista(examesRef.current.filter((e) => e.id !== item.id));
      } catch {
        return false;
      }
      if (item.uri?.startsWith('file')) {
        await FileSystem.deleteAsync(item.uri, { idempotent: true }).catch(() => undefined);
      }
      return true;
    },
    [salvarLista],
  );

  /** Apaga a lista e os PDFs deste celular (ao sair, ou se são de outra conta). Passa pela fila. */
  const apagarTudoDoCelular = useCallback(() => {
    geracaoRef.current += 1;
    const apagar = async () => {
      const antigos = examesRef.current;
      await salvarLista([]);
      apagadosRef.current = [];
      await AsyncStorage.multiRemove([CHAVE_APAGADOS, CHAVE_BACKUP, CHAVE_DONO]);
      setBackup(null);
      setDono(null);
      for (const exame of antigos) {
        if (exame.uri?.startsWith('file')) await FileSystem.deleteAsync(exame.uri, { idempotent: true }).catch(() => undefined);
      }
    };
    const proxima = filaRef.current.then(apagar);
    filaRef.current = proxima.catch(() => undefined);
    return proxima;
  }, [salvarLista]);

  const idsRemovidos = useCallback(() => [...apagadosRef.current], []);

  return React.createElement(
    Contexto.Provider,
    {
      value: {
        exames: deOutraConta ? [] : exames,
        carregando: carregando || dono === undefined,
        backup,
        deOutraConta,
        idsRemovidos,
        sincronizar,
        gravarExames,
        adicionarExame,
        juntarDoBackup,
        marcarBackup,
        esconderDoCelular,
        apagarTudoDoCelular,
      },
    },
    children,
  );
}

export function useExames(): EstadoExames {
  const estado = useContext(Contexto);
  if (!estado) throw new Error('useExames fora do ProvedorExames');
  return estado;
}

/** Há exame neste celular que ainda não foi para o Drive. */
export function faltaBackup(exames: Exame[], backup: InfoBackup): boolean {
  if (exames.length === 0) return false;
  if (!backup) return true;
  return exames.some((e) => !backup.ids.includes(e.id));
}
