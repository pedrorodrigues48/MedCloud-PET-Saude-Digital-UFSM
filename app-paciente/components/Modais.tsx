import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { cor, fonte, fonteMono, fonteMonoForte } from '../lib/tema';
import Botao from './Botao';

type Ponto = { data: string; valor: number };

type ModalGraficoProps = {
  visivel: boolean;
  marcador: string;
  unidade?: string;
  /** true quando algum exame antigo usava outra unidade e ficou fora do gráfico. */
  omitiuValores?: boolean;
  pontos: Ponto[];
  onFechar: () => void;
};

/** Histórico de um valor (ex.: glicose) ao longo dos exames. */
export function ModalGrafico({ visivel, marcador, unidade, omitiuValores, pontos, onFechar }: ModalGraficoProps) {
  const maximo = pontos.length > 0 ? Math.max(...pontos.map((p) => p.valor), 1) : 1;
  const ultimo = pontos.length - 1;

  return (
    <Modal visible={visivel} animationType="slide" transparent onRequestClose={onFechar}>
      <View style={styles.fundoBaixo}>
        <View style={styles.folha}>
          <View style={styles.cabecalho}>
            <View style={{ flex: 1 }}>
              <Text style={styles.titulo}>{marcador}</Text>
              <Text style={styles.subtitulo}>Histórico nos seus exames{unidade ? ` (${unidade})` : ''}</Text>
            </View>
            <Botao titulo="Fechar" tipo="contorno" onPress={onFechar} />
          </View>

          {pontos.length > 0 ? (
            <View style={styles.grafico}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.colunas}>
                {pontos.map((p, i) => (
                  <View
                    key={i}
                    style={styles.coluna}
                    accessible
                    accessibilityLabel={`${p.data}: ${p.valor}${unidade ? ` ${unidade}` : ''}`}
                  >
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
          {omitiuValores ? (
            <Text style={styles.nota}>Exames com outra unidade de medida ficaram fora do gráfico. Veja no PDF.</Text>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fundoBaixo: { flex: 1, backgroundColor: cor.sombraModal, justifyContent: 'flex-end' },
  titulo: { fontFamily: fonte.forte, fontSize: 18, color: cor.tinta, marginBottom: 4 },
  subtitulo: { fontFamily: fonte.regular, fontSize: 13, color: cor.tinta3 },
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
  nota: { fontFamily: fonte.regular, fontSize: 12, color: cor.tinta3, marginTop: 12 },
});
