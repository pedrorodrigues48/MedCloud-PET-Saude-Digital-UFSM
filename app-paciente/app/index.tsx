import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Dimensions,
  FlatList,
  Linking,
  Modal,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import QrCodigo from '../components/QrCodigo';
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
import { restaurarBackupDoDrive, salvarBackupNoDrive } from '../services/driveService';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

const CATEGORIAS = ['Todos', 'Laboratoriais', 'Imagem', 'Anatomopatológicos', 'Outros'];
const SCREEN_WIDTH = Dimensions.get('window').width;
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
              title: '📄 Novo exame disponível',
              body: novos.length === 1 ? `Resultado de ${novos[0].categoria} foi publicado.` : `${novos.length} novos resultados.`,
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
      Alert.alert('Erro no Backup', error.message);
    } finally {
      setSyncing(false);
    }
  };

  const executarRestauracaoSistema = async () => {
    try {
      setSyncing(true);
      const restaurado = await restaurarBackupDoDrive();
      // Valida e troca o código ANTES de mexer na lista: backup inválido não muda nada.
      let codigo = codigoRef.current;
      if (restaurado.codigoPaciente) codigo = await trocarCodigo(restaurado.codigoPaciente);
      if (restaurado.idAntigo) await guardarIdAntigo(restaurado.idAntigo);
      const idAntigo = restaurado.idAntigo ?? identidade?.idAntigo ?? null;

      geracaoRef.current += 1;
      codigoRef.current = codigo;
      setIdentidade({ codigo, idAntigo });
      aplicarLista(restaurado.exames.map(normalizarLocal).sort((a: Exame, b: Exame) => b.timestamp - a.timestamp));
      await sincronizar(false);
      Alert.alert('Sucesso', 'Histórico restaurado do seu Google Drive.');
    } catch (error: any) {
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
            gravarExames((lista) => lista.filter((e) => e.id !== item.id));
            await AsyncStorage.setItem(CHAVE_APAGADOS, JSON.stringify(apagadosRef.current));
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

  const dadosDoGrafico = examesOrdenados
    .map((ex) => {
      const marcador = ex.dadosClinicos?.find((m) => ehValorLaboratorial(m) && m.nome === marcadorSelecionado);
      const valor = marcador ? parseFloat(String(marcador.valor)) : NaN;
      return Number.isFinite(valor) ? { data: ex.data, valor } : null;
    })
    .filter((item): item is { data: string; valor: number } => item !== null)
    .reverse();
  const maxValor = dadosDoGrafico.length > 0 ? Math.max(...dadosDoGrafico.map((d) => d.valor), 1) : 1;

  const atualizarManual = () => {
    if (!identidade) return;
    setAtualizando(true);
    sincronizar(false).finally(() => setAtualizando(false));
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A2540" />
      <View style={styles.header}>
        <View>
          <Text style={styles.headerSubtitle}>Custódia do Paciente</Text>
          <Text style={styles.headerTitle}>MedCloud Mobile</Text>
        </View>
      </View>

      <View style={styles.painelTopo}>
        <View style={styles.codigoCard}>
          <Text style={styles.codigoRotulo}>SEU CÓDIGO DE PACIENTE</Text>
          <Text style={styles.codigoTexto} selectable>
            {identidade ? formatarCodigo(identidade.codigo) : '…'}
          </Text>
          <Text style={styles.codigoAviso}>
            Mostre o QR code no laboratório. Quem tem este código vê seus exames: não divulgue.
          </Text>
          <View style={styles.backupRow}>
            <TouchableOpacity style={[styles.syncBtn, { marginRight: 10 }]} onPress={() => setQrAberto(true)} disabled={!identidade}>
              <Text style={styles.syncBtnText}>Mostrar QR code</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.syncBtn, styles.btnSecundario]} onPress={guardarCodigo} disabled={!identidade}>
              <Text style={styles.syncBtnText}>Guardar uma cópia</Text>
            </TouchableOpacity>
          </View>
          {identidade?.idAntigo ? (
            <Text style={styles.idAntigo}>ID antigo: {identidade.idAntigo} (exames enviados antes da atualização)</Text>
          ) : null}
        </View>

        <View style={styles.backupPanel}>
          <Text style={styles.backupTitle}>Backup no Google Drive (exames e código)</Text>
          <View style={styles.backupRow}>
            <TouchableOpacity style={[styles.syncBtn, { marginRight: 10 }]} onPress={executarBackupSistema} disabled={syncing || !identidade}>
              <Text style={styles.syncBtnText}>{syncing ? 'Sincronizando...' : '☁️ Exportar / Drive'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.syncBtn, { backgroundColor: '#059669' }]} onPress={executarRestauracaoSistema} disabled={syncing}>
              <Text style={styles.syncBtnText}>{syncing ? 'Buscando...' : '📥 Importar / Drive'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <View style={styles.tabsContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
          {CATEGORIAS.map((cat) => (
            <TouchableOpacity key={cat} style={[styles.tabButton, abaAtiva === cat && styles.tabButtonActive]} onPress={() => setAbaAtiva(cat)}>
              <Text style={[styles.tabText, abaAtiva === cat && styles.tabTextActive]}>{cat}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color="#0070F3" style={{ marginTop: 50 }} />
      ) : (
        <FlatList
          contentContainerStyle={styles.listContainer}
          data={examesFiltrados}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={atualizando} onRefresh={atualizarManual} colors={['#0070F3']} />}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>📂</Text>
              <Text style={styles.emptyText}>Nenhum laudo encontrado.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const pacsData = item.dadosClinicos?.find((d) => d.tipo === 'pacs');
            const valoresLab = (item.dadosClinicos ?? []).filter(ehValorLaboratorial);
            const temDadosLaboratoriais = valoresLab.length > 0;

            const abrirPacs = () => {
              const url = pacsData?.url && /^https:\/\//i.test(pacsData.url) ? pacsData.url : '';
              Alert.alert('Imagens do exame (PACS)', 'O login e a senha do visualizador estão impressos no PDF do laudo.', [
                { text: 'Ver PDF', onPress: () => abrirDocumento(item) },
                ...(url ? [{ text: 'Abrir visualizador', onPress: () => Linking.openURL(url) }] : []),
                { text: 'Fechar', style: 'cancel' as const },
              ]);
            };

            return (
              <View style={styles.exameCard}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle} numberOfLines={1}>{item.nome}</Text>
                    <Text style={styles.cardSubtitle}>{item.categoria} • {item.data}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => removerDoCelular(item)}
                    style={{ padding: 5 }}
                    accessibilityLabel="Remover este exame do celular"
                  >
                    <Text style={{ fontSize: 18 }}>🗑️</Text>
                  </TouchableOpacity>
                </View>
                {temDadosLaboratoriais && (
                  <View style={styles.painelClinico}>
                    <Text style={styles.painelTitle}>✅ Dados Estruturados</Text>
                    <View style={styles.gridMarcadores}>
                      {valoresLab.map((marcador, idx) => (
                        <TouchableOpacity key={idx} style={styles.marcadorBox} onPress={() => abrirGrafico(marcador.nome as string)}>
                          <Text style={styles.marcadorNome}>{marcador.nome}</Text>
                          <Text style={styles.marcadorFactor}>{marcador.valor} <Text style={styles.marcadorUnid}>{marcador.uni}</Text></Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}
                <View style={styles.actionsRow}>
                  <TouchableOpacity style={styles.actionBtn} onPress={() => abrirDocumento(item)} disabled={abrindoId === item.id}>
                    {abrindoId === item.id ? (
                      <ActivityIndicator size="small" color="#475569" />
                    ) : (
                      <>
                        <Text style={styles.actionIcon}>📄</Text>
                        <Text style={styles.actionText}>Ver PDF</Text>
                      </>
                    )}
                  </TouchableOpacity>
                  {pacsData && (
                    <>
                      <View style={styles.actionDivider} />
                      <TouchableOpacity style={styles.actionBtn} onPress={abrirPacs}>
                        <Text style={styles.actionIcon}>🖥️</Text>
                        <Text style={[styles.actionText, { color: '#0ea5e9' }]}>Ver Imagem</Text>
                      </TouchableOpacity>
                    </>
                  )}
                  {item.categoria === 'Laboratoriais' && !temDadosLaboratoriais && !pacsData && (
                    <>
                      <View style={styles.actionDivider} />
                      <TouchableOpacity style={styles.actionBtn} onPress={() => lerPdf(item)} disabled={processandoId === item.id}>
                        {processandoId === item.id ? (
                          <ActivityIndicator size="small" color="#8B5CF6" />
                        ) : (
                          <>
                            <Text style={styles.actionIcon}>📊</Text>
                            <Text style={[styles.actionText, { color: '#8B5CF6' }]}>Ler PDF</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </View>
            );
          }}
        />
      )}

      <Modal visible={qrAberto} animationType="fade" transparent onRequestClose={() => setQrAberto(false)}>
        <View style={styles.modalOverlayCentro}>
          <View style={styles.qrCard}>
            <Text style={styles.qrTitulo}>Mostre para o laboratório</Text>
            {identidade ? <QrCodigo texto={formatarCodigo(identidade.codigo)} tamanho={Math.min(SCREEN_WIDTH - 100, 300)} /> : null}
            <Text style={styles.qrCodigo} selectable>{identidade ? formatarCodigo(identidade.codigo) : ''}</Text>
            <TouchableOpacity onPress={() => setQrAberto(false)} style={styles.closeBtn}>
              <Text style={{ color: '#FFF', fontWeight: 'bold' }}>Fechar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={graficoAberto} animationType="slide" transparent onRequestClose={() => setGraficoAberto(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 25 }}>
              <Text style={{ fontSize: 22, fontWeight: '900', color: '#0A2540' }}>{marcadorSelecionado}</Text>
              <TouchableOpacity onPress={() => setGraficoAberto(false)} style={styles.closeBtn}>
                <Text style={{ color: '#FFF', fontWeight: 'bold' }}>Fechar</Text>
              </TouchableOpacity>
            </View>
            {dadosDoGrafico.length > 0 ? (
              <View style={{ height: 200, justifyContent: 'flex-end', borderBottomWidth: 2, borderColor: '#E2E8F0', paddingBottom: 10 }}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.graficoContainer}>
                  {dadosDoGrafico.map((ponto, i) => (
                    <View key={i} style={styles.colunaGrafico}>
                      <Text style={styles.valorGrafico}>{ponto.valor}</Text>
                      <View style={[styles.barraGrafico, { height: Math.max((ponto.valor / maxValor) * 150, 10) }]} />
                      <Text style={styles.dataGrafico}>{ponto.data}</Text>
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : (
              <Text>Sem dados suficientes.</Text>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F7F9' },
  header: { backgroundColor: '#0A2540', paddingHorizontal: 25, paddingTop: 30, flexDirection: 'row', justifyContent: 'space-between' },
  headerSubtitle: { fontSize: 14, color: '#94A3B8', fontWeight: '500' },
  headerTitle: { fontSize: 26, fontWeight: '800', color: '#FFFFFF' },
  painelTopo: { backgroundColor: '#0A2540', paddingHorizontal: 25, paddingBottom: 20, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  codigoCard: { backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 12, padding: 12, marginTop: 10 },
  codigoRotulo: { fontSize: 11, color: '#00E676', fontWeight: 'bold', marginBottom: 4 },
  codigoTexto: { fontSize: 15, color: '#FFFFFF', fontWeight: '800', fontFamily: 'monospace', letterSpacing: 1 },
  codigoAviso: { fontSize: 11, color: '#CBD5E1', marginTop: 6, marginBottom: 10 },
  idAntigo: { fontSize: 11, color: '#94A3B8', marginTop: 8 },
  btnSecundario: { backgroundColor: '#475569' },
  backupPanel: { backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, padding: 12, marginTop: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  backupTitle: { color: '#94A3B8', fontSize: 11, fontWeight: '700', marginBottom: 8, textTransform: 'uppercase' },
  backupRow: { flexDirection: 'row' },
  syncBtn: { flex: 1, backgroundColor: '#2563EB', paddingVertical: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  syncBtnText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  tabsContainer: { marginVertical: 15 },
  tabsScroll: { paddingHorizontal: 20 },
  tabButton: { paddingHorizontal: 18, paddingVertical: 10, marginRight: 10, borderRadius: 20, backgroundColor: '#E2E8F0' },
  tabButtonActive: { backgroundColor: '#0070F3' },
  tabText: { fontSize: 14, fontWeight: '700', color: '#64748B' },
  tabTextActive: { color: '#FFFFFF' },
  listContainer: { paddingHorizontal: 20, paddingBottom: 40 },
  exameCard: { backgroundColor: '#FFFFFF', borderRadius: 16, marginBottom: 20, elevation: 4, overflow: 'hidden' },
  cardHeader: { padding: 18, borderBottomWidth: 1, borderColor: '#F1F5F9', flexDirection: 'row', justifyContent: 'space-between' },
  cardTitle: { fontSize: 17, fontWeight: '800', color: '#1E293B' },
  cardSubtitle: { fontSize: 13, color: '#64748B' },
  actionsRow: { flexDirection: 'row', backgroundColor: '#F8FAFC' },
  actionBtn: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 14 },
  actionDivider: { width: 1, backgroundColor: '#E2E8F0' },
  actionIcon: { fontSize: 16, marginRight: 6 },
  actionText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  emptyState: { alignItems: 'center', marginTop: 80 },
  emptyIcon: { fontSize: 50, marginBottom: 15, opacity: 0.8 },
  emptyText: { fontSize: 18, color: '#334155', fontWeight: '800' },
  painelClinico: { backgroundColor: '#F5F3FF', padding: 16, borderBottomWidth: 1, borderColor: '#DDD6FE' },
  painelTitle: { fontSize: 13, fontWeight: '800', color: '#6D28D9', marginBottom: 10 },
  gridMarcadores: { flexDirection: 'row', flexWrap: 'wrap' },
  marcadorBox: { backgroundColor: '#FFFFFF', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#DDD6FE', width: (SCREEN_WIDTH - 95) / 3, alignItems: 'center', marginRight: 10, marginBottom: 10 },
  marcadorNome: { fontSize: 11, color: '#475569', fontWeight: '700', height: 30, textAlign: 'center' },
  marcadorFactor: { fontSize: 15, color: '#0F172A', fontWeight: '900' },
  marcadorUnid: { fontSize: 10, color: '#94A3B8' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.7)', justifyContent: 'flex-end' },
  modalOverlayCentro: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.85)', justifyContent: 'center', alignItems: 'center' },
  qrCard: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 20, alignItems: 'center', marginHorizontal: 20 },
  qrTitulo: { fontSize: 18, fontWeight: '800', color: '#0A2540', marginBottom: 15 },
  qrCodigo: { fontSize: 14, fontWeight: '800', fontFamily: 'monospace', color: '#0F172A', marginVertical: 15, textAlign: 'center' },
  modalContent: { backgroundColor: '#FFFFFF', padding: 25, borderTopLeftRadius: 30, borderTopRightRadius: 30, minHeight: 400 },
  closeBtn: { backgroundColor: '#EF4444', paddingHorizontal: 15, paddingVertical: 8, borderRadius: 20 },
  graficoContainer: { alignItems: 'flex-end', paddingHorizontal: 10 },
  colunaGrafico: { alignItems: 'center', marginHorizontal: 15, justifyContent: 'flex-end' },
  barraGrafico: { width: 40, backgroundColor: '#8B5CF6', borderRadius: 8, marginVertical: 10 },
  valorGrafico: { fontSize: 15, fontWeight: '900', color: '#1E293B' },
  dataGrafico: { fontSize: 11, color: '#64748B', fontWeight: '600' },
});
