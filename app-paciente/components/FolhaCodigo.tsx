import React from 'react';
import { Dimensions, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { formatarCodigo } from '../lib/codigoPaciente';
import { IdentidadePaciente } from '../lib/paciente';
import { cor, fonte, fonteMonoForte, raio } from '../lib/tema';
import Botao from './Botao';
import QrCodigo from './QrCodigo';

const LARGURA_TELA = Dimensions.get('window').width;
const LADO_QR = Math.min(LARGURA_TELA - 120, 260);

type Props = {
  visivel: boolean;
  identidade: IdentidadePaciente | null;
  sincronizando: boolean;
  onFechar: () => void;
  onGuardarCopia: () => void;
  onSalvarBackup: () => void;
  onRestaurarBackup: () => void;
};

/** Folha com o código do paciente (QR grande para o laboratório) e o backup no Google Drive. */
export default function FolhaCodigo({
  visivel,
  identidade,
  sincronizando,
  onFechar,
  onGuardarCopia,
  onSalvarBackup,
  onRestaurarBackup,
}: Props) {
  const codigo = identidade ? formatarCodigo(identidade.codigo) : '';

  return (
    <Modal visible={visivel} animationType="slide" transparent onRequestClose={onFechar}>
      <View style={styles.fundo}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onFechar} accessibilityLabel="Fechar" />
        <View style={styles.folha}>
          <View style={styles.alca} />
          <ScrollView contentContainerStyle={styles.conteudo}>
            <Text style={styles.titulo}>Seu código de paciente</Text>
            <Text style={styles.texto}>Mostre este QR code no laboratório. Quem tem este código vê seus exames: não divulgue.</Text>

            <View style={styles.qr}>
              {identidade ? <QrCodigo texto={codigo} tamanho={LADO_QR} /> : null}
            </View>
            <Text style={styles.codigo} selectable>{codigo || '…'}</Text>
            {identidade?.idAntigo ? (
              <Text style={styles.idAntigo}>ID antigo: {identidade.idAntigo} (exames enviados antes da atualização)</Text>
            ) : null}
            <Botao titulo="Guardar uma cópia do código" tipo="contorno" onPress={onGuardarCopia} desativado={!identidade} />

            <View style={styles.backup}>
              <Text style={styles.subtitulo}>Backup no Google Drive</Text>
              <Text style={styles.texto}>Guarda seus exames e o código. Use para trocar de celular.</Text>
              <View style={styles.linha}>
                <Botao
                  titulo="Salvar"
                  tipo="contorno"
                  onPress={onSalvarBackup}
                  desativado={!identidade}
                  carregando={sincronizando}
                  estilo={styles.metade}
                  rotuloAcessivel="Salvar backup no Google Drive"
                />
                <Botao
                  titulo="Restaurar"
                  tipo="contorno"
                  onPress={onRestaurarBackup}
                  carregando={sincronizando}
                  estilo={styles.metade}
                  rotuloAcessivel="Restaurar backup do Google Drive"
                />
              </View>
            </View>

            <Botao titulo="Fechar" onPress={onFechar} estilo={styles.fechar} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: cor.sombraModal, justifyContent: 'flex-end' },
  folha: {
    backgroundColor: cor.fundo,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    maxHeight: '92%',
  },
  alca: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: cor.linha, marginTop: 10 },
  conteudo: { padding: 20, paddingBottom: 32 },
  titulo: { fontFamily: fonte.forte, fontSize: 20, color: cor.tinta },
  subtitulo: { fontFamily: fonte.forte, fontSize: 16, color: cor.tinta },
  texto: { fontFamily: fonte.regular, fontSize: 14, lineHeight: 20, color: cor.tinta2, marginTop: 4 },
  qr: {
    alignSelf: 'center',
    marginTop: 18,
    width: LADO_QR + 22,
    height: LADO_QR + 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: raio,
    borderWidth: 1,
    borderColor: cor.linha,
  },
  codigo: {
    fontFamily: fonteMonoForte,
    fontSize: 15,
    color: cor.tinta,
    textAlign: 'center',
    letterSpacing: 0.5,
    marginVertical: 14,
  },
  idAntigo: { fontFamily: fonte.regular, fontSize: 12, color: cor.tinta3, textAlign: 'center', marginBottom: 12 },
  backup: { marginTop: 24, paddingTop: 18, borderTopWidth: 1, borderColor: cor.linha },
  linha: { flexDirection: 'row', gap: 10, marginTop: 12 },
  metade: { flex: 1 },
  fechar: { marginTop: 24 },
});
