import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  SafeAreaView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import Botao from '../components/Botao';
import CartaoExame from '../components/CartaoExame';
import FiltroCategorias from '../components/FiltroCategorias';
import FolhaCodigo from '../components/FolhaCodigo';
import Marca from '../components/Marca';
import { ModalGrafico } from '../components/Modais';
import { useConta } from '../hooks/useConta';
import { faltaBackup, useExames } from '../hooks/useExames';
import { formatarCodigo } from '../lib/codigoPaciente';
import { Exame, garantirPdfLocal, lerValoresDoPdf } from '../lib/exames';
import { montarHistorico } from '../lib/historico';
import { anexarPdf } from '../lib/meusPdfs';
import { cor, fonte, raio } from '../lib/tema';

export default function TelaInicial() {
  const { identidade, erroAoLigar, tentarLigarDeNovo } = useConta();
  const { exames, carregando, backup, deOutraConta, sincronizar, gravarExames, adicionarExame, esconderDoCelular, apagarTudoDoCelular } =
    useExames();
  const [abaAtiva, setAbaAtiva] = useState('Todos');
  const [atualizando, setAtualizando] = useState(false);
  const [processandoId, setProcessandoId] = useState<string | null>(null);
  const [abrindoId, setAbrindoId] = useState<string | null>(null);
  const [qrAberto, setQrAberto] = useState(false);
  const [graficoAberto, setGraficoAberto] = useState(false);
  const [marcadorSelecionado, setMarcadorSelecionado] = useState('');

  const guardarCodigo = async () => {
    if (!identidade) return;
    await Share.share({
      message:
        `Meu código de paciente MedCloud: ${formatarCodigo(identidade.codigo)}\n` +
        'Não compartilhe: com ele dá para ver exames que ainda não chegaram ao meu celular.',
    });
  };

  const abrirDocumento = async (item: Exame) => {
    try {
      setAbrindoId(item.id);
      const local = await garantirPdfLocal(item);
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

  const removerDoCelular = (item: Exame) => {
    Alert.alert(
      'Remover deste celular?',
      item.origem === 'proprio'
        ? 'O PDF some deste celular. Se ele estiver no backup do Drive, dá para restaurar.'
        : 'O exame some deste celular. Se ele estiver no backup do Drive, dá para restaurar; se não, peça uma nova cópia ao laboratório.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Remover',
          style: 'destructive',
          onPress: async () => {
            const removido = await esconderDoCelular(item);
            if (!removido) {
              Alert.alert('Não foi possível remover', 'O celular está sem espaço. Libere espaço e tente de novo.');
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
    try {
      setProcessandoId(item.id);
      const local = await garantirPdfLocal(item);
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

  const verImagens = (item: Exame) => {
    const pacs = item.dadosClinicos?.find((d) => d.tipo === 'pacs');
    const url = pacs?.url && /^https:\/\//i.test(pacs.url) ? pacs.url : '';
    Alert.alert('Imagens do exame (PACS)', 'O login e a senha do visualizador estão impressos no PDF do laudo.', [
      { text: 'Ver PDF', onPress: () => abrirDocumento(item) },
      ...(url ? [{ text: 'Abrir visualizador', onPress: () => Linking.openURL(url) }] : []),
      { text: 'Fechar', style: 'cancel' as const },
    ]);
  };

  const atualizarManual = () => {
    if (!identidade) {
      tentarLigarDeNovo();
      return;
    }
    setAtualizando(true);
    sincronizar(false).finally(() => setAtualizando(false));
  };

  const escolherCategoriaEAnexar = () => {
    const anexar = async (categoria: string) => {
      try {
        const novo = await anexarPdf(categoria);
        if (novo) await adicionarExame(novo);
      } catch (e: any) {
        Alert.alert('Não foi possível anexar', e?.message || 'Tente de novo.');
      }
    };
    Alert.alert('Anexar um PDF seu', 'Fica só neste celular e no seu backup do Drive. Que tipo de exame é?', [
      { text: 'Laboratorial', onPress: () => anexar('Laboratoriais') },
      { text: 'Imagem', onPress: () => anexar('Imagem') },
      { text: 'Outro', onPress: () => anexar('Outros') },
    ], { cancelable: true });
  };

  const semBackup = !carregando && faltaBackup(exames, backup);

  const examesOrdenados = [...exames].sort((a, b) => b.timestamp - a.timestamp);
  const examesFiltrados = examesOrdenados.filter((ex) => abaAtiva === 'Todos' || ex.categoria === abaAtiva);
  const historico = montarHistorico(examesOrdenados, marcadorSelecionado);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={cor.verdeNoite} />
      <View style={styles.header}>
        <View style={styles.headerTopo}>
          <Marca />
          <View style={styles.acoesTopo}>
            <Pressable
              onPress={() => router.push('/perfil')}
              hitSlop={6}
              style={({ pressed }) => [styles.botaoIcone, pressed && styles.botaoCodigoPressionado]}
              accessibilityRole="button"
              accessibilityLabel="Conta e backup"
            >
              <Feather name="user" size={18} color="#FFFFFF" />
            </Pressable>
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
        </View>
        <Text style={styles.headerTitulo}>Meus exames</Text>
        <Text style={styles.headerResumo}>
          {carregando
            ? 'Carregando…'
            : exames.length === 1
              ? '1 laudo guardado neste celular'
              : `${exames.length} laudos guardados neste celular`}
        </Text>
      </View>

      <FlatList
        contentContainerStyle={styles.lista}
        data={carregando ? [] : examesFiltrados}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={atualizando} onRefresh={atualizarManual} colors={[cor.verde]} tintColor={cor.verde} />}
        ListHeaderComponent={
          <View>
            {deOutraConta ? (
              <View style={[styles.aviso, styles.avisoErro, styles.avisoColuna]}>
                <Text style={styles.avisoTextoErro}>
                  Os exames guardados neste celular são de outra conta, que saiu sem apagá-los. Eles ficam escondidos.
                </Text>
                <Botao
                  titulo="Apagar os exames da outra conta"
                  tipo="contorno"
                  onPress={() =>
                    Alert.alert('Apagar deste celular?', 'Os exames da outra conta saem deste celular (o backup dela no Drive continua).', [
                      { text: 'Cancelar', style: 'cancel' },
                      { text: 'Apagar', style: 'destructive', onPress: () => apagarTudoDoCelular().catch(() => undefined) },
                    ])
                  }
                />
              </View>
            ) : null}
            {erroAoLigar ? (
              <Pressable onPress={tentarLigarDeNovo} style={[styles.aviso, styles.avisoErro]} accessibilityRole="button">
                <Text style={styles.avisoTextoErro}>{erroAoLigar} Toque para tentar de novo.</Text>
              </Pressable>
            ) : null}
            {semBackup ? (
              <Pressable onPress={() => router.push('/perfil')} style={styles.aviso} accessibilityRole="button">
                <Feather name="alert-triangle" size={18} color={cor.alertaTinta} />
                <Text style={styles.avisoTexto}>
                  {backup
                    ? 'Há exames sem backup. Se perder o celular, eles se perdem. Toque para copiar no Drive.'
                    : 'Seus exames estão só neste celular. Se perder o celular, eles se perdem. Toque para fazer backup no Drive.'}
                </Text>
              </Pressable>
            ) : null}
            <View style={styles.acoes}>
              <Botao
                titulo="Mostrar ao médico"
                onPress={() => router.push('/compartilhar')}
                desativado={exames.length === 0}
                estilo={styles.acao}
              />
              <Botao titulo="Anexar PDF" tipo="contorno" onPress={escolherCategoriaEAnexar} estilo={styles.acao} />
            </View>
            <FiltroCategorias ativa={abaAtiva} onEscolher={setAbaAtiva} />
          </View>
        }
        ListEmptyComponent={
          carregando ? (
            <ActivityIndicator size="large" color={cor.verde} style={styles.carregando} />
          ) : (
            <View style={styles.vazio}>
              <Text style={styles.vazioTitulo}>
                {abaAtiva === 'Todos' ? 'Nenhum laudo ainda' : `Nenhum laudo em ${abaAtiva}`}
              </Text>
              <Text style={styles.vazioTexto}>
                Quando o laboratório enviar um laudo, ele aparece aqui. Puxe a tela para baixo para atualizar. Você também pode anexar PDFs seus.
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
        onFechar={() => setQrAberto(false)}
        onGuardarCopia={guardarCodigo}
      />
      <ModalGrafico
        visivel={graficoAberto}
        marcador={marcadorSelecionado}
        unidade={historico.unidade}
        omitiuValores={historico.omitiuValores}
        pontos={historico.pontos}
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
  acoesTopo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  botaoIcone: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  aviso: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    marginHorizontal: 20,
    marginTop: 16,
    padding: 12,
    borderRadius: raio,
    backgroundColor: cor.alertaFundo,
  },
  avisoErro: { backgroundColor: '#FBEAE8' },
  avisoColuna: { flexDirection: 'column', alignItems: 'stretch' },
  avisoTexto: { flex: 1, fontFamily: fonte.medio, fontSize: 14, lineHeight: 20, color: cor.alertaTinta },
  avisoTextoErro: { flex: 1, fontFamily: fonte.medio, fontSize: 14, lineHeight: 20, color: cor.erro },
  acoes: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginTop: 16 },
  acao: { flex: 1 },
  botaoCodigoTexto: { fontFamily: fonte.medio, fontSize: 14, color: '#FFFFFF' },
  headerTitulo: { fontFamily: fonte.forte, fontSize: 28, color: '#FFFFFF', marginTop: 18, letterSpacing: -0.4 },
  headerResumo: { fontFamily: fonte.regular, fontSize: 14, color: 'rgba(255,255,255,0.72)', marginTop: 2 },
  lista: { paddingBottom: 40 },
  itemLista: { paddingHorizontal: 20 },
  carregando: { marginTop: 40 },
  vazio: { paddingHorizontal: 20, paddingTop: 32 },
  vazioTitulo: { fontFamily: fonte.forte, fontSize: 17, color: cor.tinta },
  vazioTexto: { fontFamily: fonte.regular, fontSize: 14, lineHeight: 20, color: cor.tinta2, marginTop: 6 },
});
