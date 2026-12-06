import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import CartaoExame from '../components/CartaoExame';
import FolhaCodigo from '../components/FolhaCodigo';
import Marca from '../components/Marca';
import { ModalGrafico } from '../components/Modais';
import { numeroDoValor } from '../lib/referencia';
import { formatarCodigo } from '../lib/codigoPaciente';
import {
  buscarExamesDoServidor,
  DadoClinico,
  ehValorLaboratorial,
  Exame,
  garantirPdfLocal,
  lerValoresDoPdf,
} from '../lib/exames';
import { guardarIdAntigo, IdentidadePaciente, obterOuCriarCodigo, trocarCodigo } from '../lib/paciente';
import { cor, corCategoria, fonte } from '../lib/tema';
import { restaurarBackupDoDrive, salvarBackupNoDrive } from '../services/driveService';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false, // o app nunca zerava o número no ícone
  }),
});

const CATEGORIAS = ['Todos', 'Laboratoriais', 'Imagem', 'Anatomopatológicos', 'Outros'];
const CHAVE_EXAMES = '@meus_exames';
const CHAVE_APAGADOS = '@exames_apagados';
const INTERVALO_ATUALIZACAO = 60_000; // sem Realtime: o app pergunta ao servidor de tempos em tempos

/** Tira usuário/senha de PACS que versões antigas do app deixaram guardados no celular. */
function semSenhaPacs(dados: DadoClinico[] | null | undefined): DadoClinico[] | null {
  if (!Array.isArray(dados)) return null;
  return dados.map((d) => {
    if (d?.tipo !== 'pacs') return d;
    const { url, tipo, nome, valor, uni } = d;
    return { url, tipo, nome, valor, uni };
  });
}

/** Exames gravados por versões antigas (ou vindos de backup) podem ter id numérico e senha do PACS. */
function normalizarLocal(e: any): Exame {
  return {
    ...e,
    id: String(e?.id ?? ''),
    nome: e?.nome || 'Laudo_Medico.pdf',
    timestamp: Number(e?.timestamp) || 0,
    dadosClinicos: semSenhaPacs(e?.dadosClinicos),
  };
}

async function lerLista<T>(chave: string, padrao: T): Promise<T> {
  try {
    const texto = await AsyncStorage.getItem(chave);
    return texto ? (JSON.parse(texto) as T) : padrao;
  } catch {
    return padrao;
  }
}

export default function TelaInicial() {
  const [identidade, setIdentidade] = useState<IdentidadePaciente | null>(null);
  const [abaAtiva, setAbaAtiva] = useState('Todos');
  const [exames, setExames] = useState<Exame[]>([]);
  const [loading, setLoading] = useState(true);
  const [atualizando, setAtualizando] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [processandoId, setProcessandoId] = useState<string | null>(null);
  const [abrindoId, setAbrindoId] = useState<string | null>(null);
  const [qrAberto, setQrAberto] = useState(false);
  const [graficoAberto, setGraficoAberto] = useState(false);
  const [marcadorSelecionado, setMarcadorSelecionado] = useState('');

  // A lista, os removidos e o código ficam também em refs: a atualização automática roda fora
  // do ciclo de render e precisa sempre do valor mais novo (sem sobrescrever o que mudou no meio).
  const examesRef = useRef<Exame[]>([]);
  const apagadosRef = useRef<string[]>([]);
  const codigoRef = useRef('');
  const geracaoRef = useRef(0); // muda quando o backup é restaurado: resposta antiga é descartada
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

      if (avisarNovos && novos.length > 0) {
        try {
          await Notifications.scheduleNotificationAsync({
            content: {
              // Texto genérico: a notificação aparece na tela bloqueada e não deve revelar o tipo de exame.
              title: 'MedCloud',
              body: novos.length === 1 ? 'Você tem um novo resultado.' : `Você tem ${novos.length} novos resultados.`,
              sound: true,
            },
            trigger: null,
          });
        } catch (erro) {
          console.warn('Falha ao agendar notificação:', erro);
        }
      }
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
        if (ativo) setLoading(false);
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

  const executarBackupSistema = async () => {
    if (!identidade) return;
    try {
      setSyncing(true);
      await salvarBackupNoDrive(identidade.codigo, identidade.idAntigo);
      Alert.alert('Sucesso', 'Exames e código do paciente salvos no seu Google Drive.');
    } catch (error: any) {
      if (error?.cancelado) return; // a pessoa fechou a tela de login do Google
      Alert.alert('Erro no Backup', error.message);
    } finally {
      setSyncing(false);
    }
  };

  const executarRestauracaoSistema = async () => {
    try {
      setSyncing(true);
      const restaurado = await restaurarBackupDoDrive();
      // Prepara tudo ANTES de gravar qualquer coisa: se algo falhar aqui, nada muda no celular.
      const lista = restaurado.exames.map(normalizarLocal).sort((a: Exame, b: Exame) => b.timestamp - a.timestamp);
      const codigoAnterior = codigoRef.current;
      let codigo = codigoAnterior;
      if (restaurado.codigoPaciente) codigo = await trocarCodigo(restaurado.codigoPaciente);
      if (restaurado.idAntigo) await guardarIdAntigo(restaurado.idAntigo);
      const idAntigo = restaurado.idAntigo ?? identidade?.idAntigo ?? null;

      geracaoRef.current += 1;
      codigoRef.current = codigo;
      if (codigo !== codigoAnterior) {
        // Outro código, outra lista: os exames escondidos no código antigo não valem para este.
        apagadosRef.current = [];
        await AsyncStorage.removeItem(CHAVE_APAGADOS).catch(() => undefined);
      }
      setIdentidade({ codigo, idAntigo });
      aplicarLista(lista);
      await sincronizar(false);
      Alert.alert('Sucesso', 'Histórico restaurado do seu Google Drive.');
    } catch (error: any) {
      if (error?.cancelado) return; // a pessoa fechou a tela de login do Google
      Alert.alert('Falha na Restauração', error.message);
    } finally {
      setSyncing(false);
    }
  };

  const guardarCodigo = async () => {
    if (!identidade) return;
    await Share.share({
      message:
        `Meu código de paciente MedCloud: ${formatarCodigo(identidade.codigo)}\n` +
        'Quem tem este código vê meus exames. Não compartilhe.',
    });
  };

  const abrirDocumento = async (item: Exame) => {
    if (!identidade) return;
    try {
      setAbrindoId(item.id);
      const local = await garantirPdfLocal(identidade.codigo, item);
      if (local !== item.uri) {
        gravarExames((lista) => lista.map((e) => (e.id === item.id ? { ...e, uri: local } : e)));
      }
      await Sharing.shareAsync(local, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
    } catch (e: any) {
      Alert.alert('Não foi possível abrir o laudo', e?.message || 'Tente de novo.');
    } finally {
      setAbrindoId(null);
    }
  };

  // Só esconde neste celular: o exame continua guardado no laboratório e não é apagado do servidor.
  const removerDoCelular = (item: Exame) => {
    Alert.alert(
      'Remover deste celular?',
      'O exame some só deste aparelho. Ele continua guardado no laboratório.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Remover',
          style: 'destructive',
          onPress: async () => {
            if (!apagadosRef.current.includes(item.id)) apagadosRef.current = [...apagadosRef.current, item.id];
            try {
              // Grava a lista de escondidos primeiro: se o app fechar no meio, o exame não volta.
              await AsyncStorage.setItem(CHAVE_APAGADOS, JSON.stringify(apagadosRef.current));
            } catch {
              Alert.alert('Não foi possível remover', 'O celular está sem espaço. Libere espaço e tente de novo.');
              return;
            }
            gravarExames((lista) => lista.filter((e) => e.id !== item.id));
            if (item.uri?.startsWith('file')) {
              await FileSystem.deleteAsync(item.uri, { idempotent: true }).catch(() => undefined);
            }
          },
        },
      ],
    );
  };

  const abrirGrafico = (marcador: string) => {
    setMarcadorSelecionado(marcador);
    setGraficoAberto(true);
  };

  const lerPdf = async (item: Exame) => {
    if (!identidade) return;
    try {
      setProcessandoId(item.id);
      const local = await garantirPdfLocal(identidade.codigo, item);
      const valores = await lerValoresDoPdf(local);
      if (valores.length === 0) {
        Alert.alert('Leitura do PDF', 'Nenhum exame conhecido foi encontrado neste PDF.');
      }
      gravarExames((lista) =>
        lista.map((e) => (e.id === item.id ? { ...e, uri: local, dadosClinicos: valores.length ? valores : e.dadosClinicos } : e)),
      );
    } catch (e: any) {
      Alert.alert('Leitura do PDF', e?.message || 'Erro desconhecido.');
    } finally {
      setProcessandoId(null);
    }
  };

  const examesOrdenados = [...exames].sort((a, b) => b.timestamp - a.timestamp);
  const examesFiltrados = examesOrdenados.filter((ex) => abaAtiva === 'Todos' || ex.categoria === abaAtiva);

  // Só junta valores na mesma unidade do exame mais recente: misturar mg/dL com mmol/L engana.
  const leiturasDoGrafico = examesOrdenados
    .map((ex) => {
      const marcador = ex.dadosClinicos?.find((m) => ehValorLaboratorial(m) && m.nome === marcadorSelecionado);
      const valor = marcador ? numeroDoValor(marcador.valor) : null;
      return valor === null ? null : { data: ex.data, valor, uni: marcador?.uni ?? '' };
    })
    .filter((item): item is { data: string; valor: number; uni: string } => item !== null);
  const unidadeDoGrafico = leiturasDoGrafico[0]?.uni ?? '';
  const dadosDoGrafico = leiturasDoGrafico
    .filter((item) => item.uni === unidadeDoGrafico)
    .map(({ data, valor }) => ({ data, valor }))
    .reverse();
  const graficoOmitiuValores = dadosDoGrafico.length < leiturasDoGrafico.length;

  const atualizarManual = () => {
    if (!identidade) return;
    setAtualizando(true);
    sincronizar(false).finally(() => setAtualizando(false));
  };

  const verImagens = (item: Exame) => {
    const pacs = item.dadosClinicos?.find((d) => d.tipo === 'pacs');
    const url = pacs?.url && /^https:\/\//i.test(pacs.url) ? pacs.url : '';
    Alert.alert('Imagens do exame (PACS)', 'O login e a senha do visualizador estão impressos no PDF do laudo.', [
      { text: 'Ver PDF', onPress: () => abrirDocumento(item) },
      ...(url ? [{ text: 'Abrir visualizador', onPress: () => Linking.openURL(url) }] : []),
      { text: 'Fechar', style: 'cancel' as const },
    ]);
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={cor.verdeNoite} />
      <View style={styles.header}>
        <View style={styles.headerTopo}>
          <Marca />
          <Pressable
            onPress={() => setQrAberto(true)}
            style={({ pressed }) => [styles.botaoCodigo, pressed && styles.botaoCodigoPressionado]}
            accessibilityRole="button"
            accessibilityLabel="Ver meu código de paciente e QR code"
          >
            <Feather name="maximize" size={16} color="#FFFFFF" />
            <Text style={styles.botaoCodigoTexto}>Meu código</Text>
          </Pressable>
        </View>
        <Text style={styles.headerTitulo}>Meus exames</Text>
        <Text style={styles.headerResumo}>
          {loading ? 'Carregando…' : exames.length === 1 ? '1 laudo guardado neste celular' : `${exames.length} laudos guardados neste celular`}
        </Text>
      </View>

      <FlatList
        contentContainerStyle={styles.lista}
        data={loading ? [] : examesFiltrados}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={atualizando} onRefresh={atualizarManual} colors={[cor.verde]} tintColor={cor.verde} />}
        ListHeaderComponent={
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtros}>
              {CATEGORIAS.map((cat) => {
                const ativo = abaAtiva === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setAbaAtiva(cat)}
                    style={[styles.filtro, ativo && styles.filtroAtivo]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: ativo }}
                  >
                    {corCategoria[cat] ? <View style={[styles.marcador, { backgroundColor: corCategoria[cat] }]} /> : null}
                    <Text style={[styles.filtroTexto, ativo && styles.filtroTextoAtivo]}>{cat}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="large" color={cor.verde} style={styles.carregando} />
          ) : (
            <View style={styles.vazio}>
              <Text style={styles.vazioTitulo}>
                {abaAtiva === 'Todos' ? 'Nenhum laudo ainda' : `Nenhum laudo em ${abaAtiva}`}
              </Text>
              <Text style={styles.vazioTexto}>
                Quando o laboratório enviar um laudo, ele aparece aqui. Puxe a tela para baixo para atualizar.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <View style={styles.itemLista}>
            <CartaoExame
              exame={item}
              abrindo={abrindoId === item.id}
              lendo={processandoId === item.id}
              onVerPdf={() => abrirDocumento(item)}
              onVerImagens={() => verImagens(item)}
              onLerPdf={() => lerPdf(item)}
              onRemover={() => removerDoCelular(item)}
              onVerHistorico={abrirGrafico}
            />
          </View>
        )}
      />

      <FolhaCodigo
        visivel={qrAberto}
        identidade={identidade}
        sincronizando={syncing}
        onFechar={() => setQrAberto(false)}
        onGuardarCopia={guardarCodigo}
        onSalvarBackup={executarBackupSistema}
        onRestaurarBackup={executarRestauracaoSistema}
      />
      <ModalGrafico
        visivel={graficoAberto}
        marcador={marcadorSelecionado}
        unidade={unidadeDoGrafico}
        omitiuValores={graficoOmitiuValores}
        pontos={dadosDoGrafico}
        onFechar={() => setGraficoAberto(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: cor.fundo },
  header: {
    backgroundColor: cor.verdeNoite,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 20,
  },
  headerTopo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  botaoCodigo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  botaoCodigoPressionado: { backgroundColor: 'rgba(255,255,255,0.12)' },
  botaoCodigoTexto: { fontFamily: fonte.medio, fontSize: 14, color: '#FFFFFF' },
  headerTitulo: { fontFamily: fonte.forte, fontSize: 28, color: '#FFFFFF', marginTop: 18, letterSpacing: -0.4 },
  headerResumo: { fontFamily: fonte.regular, fontSize: 14, color: 'rgba(255,255,255,0.72)', marginTop: 2 },
  lista: { paddingBottom: 40 },
  itemLista: { paddingHorizontal: 20 },
  filtros: { paddingHorizontal: 20, paddingVertical: 14, gap: 8 },
  filtro: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: cor.bordaCampo,
    backgroundColor: cor.fundo,
  },
  filtroAtivo: { backgroundColor: cor.verdeClaro, borderColor: cor.verde },
  filtroTexto: { fontFamily: fonte.medio, fontSize: 14, color: cor.tinta2 },
  filtroTextoAtivo: { fontFamily: fonte.forte, color: cor.verdeEscuro },
  marcador: { width: 8, height: 8, borderRadius: 2 },
  carregando: { marginTop: 40 },
  vazio: { paddingHorizontal: 20, paddingTop: 32 },
  vazioTitulo: { fontFamily: fonte.forte, fontSize: 17, color: cor.tinta },
  vazioTexto: { fontFamily: fonte.regular, fontSize: 14, lineHeight: 20, color: cor.tinta2, marginTop: 6 },
});
