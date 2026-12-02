import React from 'react';
import { Dimensions, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { formatarCodigo } from '../lib/codigoPaciente';
import { cor, fonte, fonteMono, fonteMonoForte, raio } from '../lib/tema';
import Botao from './Botao';
import QrCodigo from './QrCodigo';

const LARGURA_TELA = Dimensions.get('window').width;

type ModalQrProps = {
  visivel: boolean;
  codigo: string | null;
  onFechar: () => void;
};

/** QR code grande para o laboratório ler. */
export function ModalQr({ visivel, codigo, onFechar }: ModalQrProps) {
  return (
    <Modal visible={visivel} animationType="fade" transparent onRequestClose={onFechar}>
      <View style={styles.fundoCentro}>
        <View style={styles.cartaoQr}>
          <Text style={styles.titulo}>Mostre para o laboratório</Text>
          {codigo ? <QrCodigo texto={formatarCodigo(codigo)} tamanho={Math.min(LARGURA_TELA - 100, 300)} /> : null}
          <Text style={styles.codigo} selectable>{codigo ? formatarCodigo(codigo) : ''}</Text>
          <Botao titulo="Fechar" tipo="contorno" onPress={onFechar} estilo={styles.botaoLargo} />
        </View>
      </View>
    </Modal>
  );
}

type Ponto = { data: string; valor: number };

type ModalGraficoProps = {
  visivel: boolean;
  marcador: string;
  pontos: Ponto[];
  onFechar: () => void;
};

/** Histórico de um valor (ex.: glicose) ao longo dos exames. */
export function ModalGrafico({ visivel, marcador, pontos, onFechar }: ModalGraficoProps) {
  const maximo = pontos.length > 0 ? Math.max(...pontos.map((p) => p.valor), 1) : 1;
  const ultimo = pontos.length - 1;

  return (
    <Modal visible={visivel} animationType="slide" transparent onRequestClose={onFechar}>
      <View style={styles.fundoBaixo}>
        <View style={styles.folha}>
          <View style={styles.cabecalho}>
            <View style={{ flex: 1 }}>
              <Text style={styles.titulo}>{marcador}</Text>
              <Text style={styles.subtitulo}>Histórico nos seus exames</Text>
            </View>
            <Botao titulo="Fechar" tipo="contorno" onPress={onFechar} />
          </View>

          {pontos.length > 0 ? (
            <View style={styles.grafico}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.colunas}>
                {pontos.map((p, i) => (
                  <View key={i} style={styles.coluna}>
                    <Text style={[styles.valor, i === ultimo && styles.valorAtual]}>{p.valor}</Text>
                    <View
                      style={[
                        styles.barra,
                        i === ultimo && styles.barraAtual,
                        { height: Math.max((p.valor / maximo) * 150, 6) },
                      ]}
                    />
                    <Text style={styles.data}>{p.data}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          ) : (
            <Text style={styles.vazio}>Ainda não há valores suficientes para mostrar o histórico.</Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fundoCentro: { flex: 1, backgroundColor: cor.sombraModal, justifyContent: 'center', alignItems: 'center' },
  fundoBaixo: { flex: 1, backgroundColor: cor.sombraModal, justifyContent: 'flex-end' },
  cartaoQr: {
    backgroundColor: cor.fundo,
    borderRadius: raio,
    padding: 20,
    alignItems: 'center',
    marginHorizontal: 20,
  },
  titulo: { fontFamily: fonte.forte, fontSize: 18, color: cor.tinta, marginBottom: 4 },
  subtitulo: { fontFamily: fonte.regular, fontSize: 13, color: cor.tinta3 },
  codigo: {
    fontFamily: fonteMonoForte,
    fontSize: 14,
    color: cor.tinta,
    marginVertical: 16,
    textAlign: 'center',
  },
  botaoLargo: { alignSelf: 'stretch' },
  folha: {
    backgroundColor: cor.fundo,
    padding: 20,
    paddingBottom: 32,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    minHeight: 360,
  },
  cabecalho: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 24, gap: 12 },
  grafico: { height: 220, justifyContent: 'flex-end', borderBottomWidth: 1, borderColor: cor.tinta, paddingBottom: 8 },
  colunas: { alignItems: 'flex-end', paddingHorizontal: 4 },
  coluna: { alignItems: 'center', marginHorizontal: 12, justifyContent: 'flex-end' },
  barra: { width: 32, backgroundColor: cor.verdeClaro, borderRadius: 3, marginVertical: 8 },
  barraAtual: { backgroundColor: cor.verde },
  valor: { fontFamily: fonteMono, fontSize: 14, color: cor.tinta2 },
  valorAtual: { fontFamily: fonteMonoForte, color: cor.tinta },
  data: { fontFamily: fonte.regular, fontSize: 11, color: cor.tinta3 },
  vazio: { fontFamily: fonte.regular, fontSize: 14, color: cor.tinta2 },
});
