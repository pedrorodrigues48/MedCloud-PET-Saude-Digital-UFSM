import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import React, { useEffect, useState } from 'react';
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
  ScrollView, StatusBar,
  StyleSheet, Text,
  TouchableOpacity,
  View
} from 'react-native';
import { supabase } from '../../lib/supabase';

// Importando os novos serviços oficiais do Google Drive
import { restaurarBackupDoDrive, salvarBackupNoDrive } from '../../services/driveService';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});


const CATEGORIAS = ['Todos', 'Laboratoriais', 'Imagem', 'Anatomopatológicos', 'Outros'];
const SCREEN_WIDTH = Dimensions.get('window').width;

export default function App() {
  const [patientId, setPatientId] = useState('');
  const [abaAtiva, setAbaAtiva] = useState('Todos');
  const [exames, setExames] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [processandoId, setProcessandoId] = useState<string | null>(null);
  const [graficoAberto, setGraficoAberto] = useState(false);
  const [marcadorSelecionado, setMarcadorSelecionado] = useState('');

  useEffect(() => {
    let meuIdAcesso = '';

    const setupInicial = async () => {
      setLoading(true);
      await Notifications.requestPermissionsAsync();

      const dadosSalvos = await AsyncStorage.getItem('@meus_exames');
      if (dadosSalvos) setExames(JSON.parse(dadosSalvos));

      let myId = await AsyncStorage.getItem('@meu_id');
      if (!myId) {
        myId = Math.floor(100000 + Math.random() * 900000).toString();
        await AsyncStorage.setItem('@meu_id', myId);
      }
      setPatientId(myId);
      meuIdAcesso = myId;

      await sincronizarHistoricoSupabase(myId);
      setLoading(false);

      const channel = supabase.channel(`paciente-${myId}`);
      channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'exames', filter: `paciente_id=eq.${myId}` },
          (payload: any) => {
             baixarESalvarExame(payload.new);
          }
      ).subscribe((status) => {
          if (status !== 'SUBSCRIBED') {
              console.log("Status da inscrição no Realtime:", status);
          }
      });
    };
    
    setupInicial();

    // Listener de AppState (Foreground)
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (nextAppState === 'active' && meuIdAcesso) {
        sincronizarHistoricoSupabase(meuIdAcesso);
      }
    });

    return () => {
      subscription.remove();
      supabase.removeAllChannels(); // Evitar vazamentos de memória e canais duplicados
    };
  }, []); // Array vazio garante que o setup e a inscrição no Realtime rodem apenas 1 vez

  const sincronizarHistoricoSupabase = async (idDoPaciente: string) => {
    try {
      const { data, error } = await supabase.from('exames').select('*').eq('paciente_id', idDoPaciente);
      if (error) throw error;

      let examesMapeados: any[] = [];
      if (data && data.length > 0) {
        const apagadosStr = await AsyncStorage.getItem('@exames_apagados');
        const listaApagados = apagadosStr ? JSON.parse(apagadosStr) : [];

        examesMapeados = data.map((db: any) => ({
          id: db.id.toString(),
          nome: db.nome_arquivo || 'Laudo_Medico.pdf',
          categoria: db.categoria,
          data: db.created_at ? new Date(db.created_at).toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR'),
          timestamp: db.created_at ? new Date(db.created_at).getTime() : Date.now(),
          dadosClinicos: db.dados_estruturados || null,
          uri: db.url_laudo
        })).filter((ex: any) => !listaApagados.includes(ex.id));
      }

      const localExamsStr = await AsyncStorage.getItem('@meus_exames');
      let mergedExams = [...examesMapeados];
      if (localExamsStr) {
         const localExams = JSON.parse(localExamsStr);
         const examesIds = examesMapeados.map((e:any) => String(e.id));
         const localNotSupabase = localExams.filter((e:any) => !examesIds.includes(String(e.id)));
         mergedExams = [...examesMapeados, ...localNotSupabase].sort((a: any, b: any) => b.timestamp - a.timestamp);
      }

      setExames(mergedExams);
      await AsyncStorage.setItem('@meus_exames', JSON.stringify(mergedExams));
    } catch (err) {
      console.error("Erro sincronia Supabase: ", err);
    }
  };

  const baixarESalvarExame = async (exameDb: any) => {
    try {
      if (!exameDb.url_laudo) return;
      
      let localUri = exameDb.url_laudo;
      
      // 1. Tentar baixar o arquivo localmente
      try {
        const nomeSeguro = (exameDb.nome_arquivo || 'Laudo_Medico.pdf').replace(/[^a-zA-Z0-9.]/g, '_');
        const nomeUnico = Date.now() + '_' + nomeSeguro;
        const fileUri = FileSystem.documentDirectory + nomeUnico;
        const { uri } = await FileSystem.downloadAsync(exameDb.url_laudo, fileUri);
        localUri = uri;
      } catch (downloadError) {
        console.warn("Falha ao baixar PDF localmente, usando URL remoto:", downloadError);
      }

      const novoExame = {
        id: exameDb.id ? exameDb.id.toString() : Date.now().toString(),
        nome: exameDb.nome_arquivo || 'Laudo_Medico.pdf',
        categoria: exameDb.categoria,
        data: new Date().toLocaleDateString('pt-BR'),
        timestamp: Date.now(),
        dadosClinicos: exameDb.dados_estruturados || null,
        uri: localUri,
      };

      setExames((lista: any[]) => {
        const listaAtualizada = [novoExame, ...lista.filter((e: any) => String(e.id) !== String(novoExame.id))];
        AsyncStorage.setItem('@meus_exames', JSON.stringify(listaAtualizada));
        return listaAtualizada;
      });

      // 2. Tentar Notificação Push Local
      try {
        await Notifications.scheduleNotificationAsync({
          content: { title: '📄 Novo Exame Disponível', body: `Resultado de ${novoExame.categoria} foi publicado.`, sound: true },
          trigger: null,
        });
      } catch (notifErr) {
        console.warn("Falha ao agendar notificação:", notifErr);
      }
      
      // Alerta para garantir que o usuário veja na tela
      Alert.alert('Novo Exame Recebido', `O laudo de ${novoExame.categoria} já está no seu aplicativo!`);
    } catch (error) { 
        console.error("Erro fatal ao processar exame:", error); 
        Alert.alert("Aviso", "Chegou um novo exame. Atualize a lista para visualizar.");
    }
  };

  // Sincronização Oficial de Exportação para o Google Drive
  const executarBackupSistema = async () => {
    try {
      setSyncing(true);
      await salvarBackupNoDrive();
      Alert.alert("Sucesso", "Histórico clínico exportado e sincronizado com o seu Google Drive!");
    } catch (error: any) {
      Alert.alert("Erro no Backup", error.message);
    } finally {
      setSyncing(false);
    }
  };

  // Sincronização Oficial de Importação do Google Drive
  const executarRestauracaoSistema = async () => {
    try {
      setSyncing(true);
      const dadosRestaurados = await restaurarBackupDoDrive();

      setExames(dadosRestaurados.exames);
      if (dadosRestaurados.idPaciente) {
        setPatientId(dadosRestaurados.idPaciente);
      }

      Alert.alert("Sucesso", "Histórico do prontuário sincronizado com base nas informações em nuvem!");
    } catch (error: any) {
      Alert.alert("Falha na Restauração", error.message);
    } finally {
      setSyncing(false);
    }
  };

  const abrirDocumento = async (item: any) => {
    try {
      if (item.uri.startsWith('http')) {
        await Linking.openURL(item.uri);
      } else {
        await Sharing.shareAsync(item.uri);
      }
    } catch (e) { Alert.alert("Erro", "Não foi possível abrir o laudo."); }
  };

  const apagarExame = async (id: string) => {
    try {
      await supabase.from('exames').delete().eq('id', id);
    } catch (err) {
      console.error("Erro ao apagar do Supabase: ", err);
    }

    const apagadosStr = await AsyncStorage.getItem('@exames_apagados');
    const listaApagados = apagadosStr ? JSON.parse(apagadosStr) : [];
    listaApagados.push(String(id));
    await AsyncStorage.setItem('@exames_apagados', JSON.stringify(listaApagados));

    setExames((lista: any[]) => {
      const novaLista = lista.filter((e: any) => String(e.id) !== String(id));
      AsyncStorage.setItem('@meus_exames', JSON.stringify(novaLista));
      return novaLista;
    });
  };

  const abrirGrafico = (marcador: string) => {
    setMarcadorSelecionado(marcador);
    setGraficoAberto(true);
  };

  const lerPDFviaLLM = async (idExame: string) => {
    try {
      setProcessandoId(idExame);
      const exameAtual = exames.find(e => String(e.id) === idExame);
      if (!exameAtual || !exameAtual.uri) throw new Error('PDF não encontrado localmente.');

      let fileUri = exameAtual.uri;
      if (fileUri.startsWith('http')) {
        const tempPath = FileSystem.cacheDirectory + `temp_upload_${idExame}.pdf`;
        const { uri } = await FileSystem.downloadAsync(fileUri, tempPath);
        fileUri = uri;
      }

      const formData = new FormData();
      formData.append('file', {
        uri: fileUri,
        name: 'exame.pdf',
        type: 'application/pdf',
      } as any);

      // Apontando para o Servidor Python no Vercel Oficialmente
      const SERVER_URL = 'https://medcloud-python-backend.vercel.app/api/parse-pdf';

      const resposta = await fetch(SERVER_URL, {
        method: 'POST',
        body: formData,
      });

      if (!resposta.ok) {
        const errorText = await resposta.text();
        throw new Error(`Falha de conexão (Status: ${resposta.status}): ${errorText}`);
      }

      const dados = await resposta.json();
      
      if (dados.error) {
         throw new Error(`Erro da IA: ${dados.error}`);
      }

      setExames((lista: any[]) => {
        const nova = lista.map((ex: any) => ex.id === idExame ? { ...ex, dadosClinicos: dados.dadosClinicos } : ex);
        AsyncStorage.setItem('@meus_exames', JSON.stringify(nova));
        return nova;
      });
    } catch (e: any) {
      Alert.alert("Erro Detalhado", e.message || "Erro desconhecido.");
      console.error(e);
    } finally {
      setProcessandoId(null);
    }
  };

  const examesOrdenados = [...exames].sort((a: any, b: any) => b.timestamp - a.timestamp);
  const examesFiltrados = examesOrdenados.filter((ex: any) => abaAtiva === 'Todos' || ex.categoria === abaAtiva);

  const listagemGrafico = examesOrdenados
    .filter((ex: any) => ex.dadosClinicos && ex.dadosClinicos.length > 0 && ex.dadosClinicos[0]?.nome)
    .map((ex: any) => {
      const marcador = ex.dadosClinicos?.find((m: any) => m.nome === marcadorSelecionado);
      return marcador ? { data: ex.data, valor: parseFloat(marcador.valor) } : null;
    })
    .filter((item: any) => item !== null);

  const dadosDoGrafico: any[] = [...listagemGrafico].reverse();
  const maxValor = dadosDoGrafico.length > 0 ? Math.max(...dadosDoGrafico.map((d: any) => d.valor)) : 1;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A2540" />
      <View style={styles.header}>
        <View>
          <Text style={styles.headerSubtitle}>Custódia do Paciente</Text>
          <Text style={styles.headerTitle}>MedCloud Mobile</Text>
        </View>
      </View>

      <View style={{ backgroundColor: '#0A2540', paddingHorizontal: 25, paddingBottom: 20, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 }}>
        <View style={styles.idBadge}>
          <Text style={styles.idLabel}>ID DO PACIENTE: <Text style={{ color: '#FFF' }}>{patientId}</Text></Text>
        </View>

        <View style={styles.backupPanel}>
          <Text style={styles.backupTitle}>Sincronização Segura de Dados</Text>
          <View style={styles.backupRow}>
            <TouchableOpacity style={[styles.syncBtn, { marginRight: 10 }]} onPress={executarBackupSistema} disabled={syncing}>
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
          keyExtractor={(item: any) => String(item.id)}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={() => {
                setLoading(true);
                sincronizarHistoricoSupabase(patientId).finally(() => setLoading(false));
              }}
              colors={['#0070F3']}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>📂</Text>
              <Text style={styles.emptyText}>Nenhum laudo encontrado.</Text>
            </View>
          }
          renderItem={({ item }: { item: any }) => {
            const pacsData = item.dadosClinicos?.find((d: any) => d.tipo === 'pacs');
            const temDadosLaboratoriais = item.dadosClinicos && item.dadosClinicos.length > 0 && item.dadosClinicos[0].nome && item.dadosClinicos[0].tipo === 'lab';
            
            const abrirPacs = () => {
              if (pacsData?.usuario) {
                Alert.alert("Credenciais de Imagem (PACS)", `Login/Usuário: ${pacsData.usuario}\nSenha: ${pacsData.senha}`, [
                  { text: "Abrir Portal", onPress: () => {
                      if (pacsData.url) Linking.openURL(pacsData.url);
                      else Alert.alert("Atenção", "A URL do portal não foi encontrada automaticamente no PDF. Acesse o site do laboratório.");
                  }},
                  { text: "Fechar", style: "cancel" }
                ]);
              } else if (pacsData?.url) {
                Linking.openURL(pacsData.url);
              }
            };

            return (
              <View style={styles.exameCard}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle} numberOfLines={1}>{item.nome}</Text>
                    <Text style={styles.cardSubtitle}>{item.categoria} • {item.data}</Text>
                  </View>
                  <TouchableOpacity onPress={() => apagarExame(item.id)} style={{ padding: 5 }}>
                    <Text style={{ fontSize: 18 }}>🗑️</Text>
                  </TouchableOpacity>
                </View>
                {temDadosLaboratoriais && (
                  <View style={styles.painelClinico}>
                    <Text style={styles.painelTitle}>✅ Dados Estruturados</Text>
                    <View style={styles.gridMarcadores}>
                      {item.dadosClinicos?.map((marcador: any, idx: number) => (
                        <TouchableOpacity key={idx} style={styles.marcadorBox} onPress={() => abrirGrafico(marcador.nome)}>
                          <Text style={styles.marcadorNome}>{marcador.nome}</Text>
                          <Text style={styles.marcadorFactor}>{marcador.valor} <Text style={styles.marcadorUnid}>{marcador.uni}</Text></Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}
                <View style={styles.actionsRow}>
                  <TouchableOpacity style={styles.actionBtn} onPress={() => abrirDocumento(item)}>
                    <Text style={styles.actionIcon}>📄</Text>
                    <Text style={styles.actionText}>Ver PDF</Text>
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
                      <TouchableOpacity style={styles.actionBtn} onPress={() => lerPDFviaLLM(item.id)} disabled={processandoId === item.id}>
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

      <Modal visible={graficoAberto} animationType="slide" transparent={true}>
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
                  {dadosDoGrafico.map((ponto: any, i: number) => {
                    return (
                      <View key={i} style={styles.colunaGrafico}>
                        <Text style={styles.valorGrafico}>{ponto.valor}</Text>
                        <View style={[styles.barraGrafico, { height: Math.max((ponto.valor / maxValor) * 150, 10) }]} />
                        <Text style={styles.dataGrafico}>{ponto.data}</Text>
                      </View>
                    );
                  })}
                </ScrollView>
              </View>
            ) : <Text>Sem dados suficientes.</Text>}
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
  idBadge: { backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, alignSelf: 'flex-start', marginTop: 10 },
  idLabel: { fontSize: 12, color: '#00E676', fontWeight: 'bold' },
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
  modalContent: { backgroundColor: '#FFFFFF', padding: 25, borderTopLeftRadius: 30, borderTopRightRadius: 30, minHeight: 400 },
  closeBtn: { backgroundColor: '#EF4444', paddingHorizontal: 15, paddingVertical: 8, borderRadius: 20 },
  graficoContainer: { alignItems: 'flex-end', paddingHorizontal: 10 },
  colunaGrafico: { alignItems: 'center', marginHorizontal: 15, justifyContent: 'flex-end' },
  barraGrafico: { width: 40, backgroundColor: '#8B5CF6', borderRadius: 8, marginVertical: 10 },
  valorGrafico: { fontSize: 15, fontWeight: '900', color: '#1E293B' },
  dataGrafico: { fontSize: 11, color: '#64748B', fontWeight: '600' }
});