import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { formatarCodigo } from '../lib/codigoPaciente';
import { IdentidadePaciente } from '../lib/paciente';
import { cor, fonte, fonteMonoForte, raio } from '../lib/tema';
import Botao from './Botao';

type Props = {
  identidade: IdentidadePaciente | null;
  sincronizando: boolean;
  onMostrarQr: () => void;
  onGuardarCopia: () => void;
  onSalvarBackup: () => void;
  onRestaurarBackup: () => void;
};

/** Código do paciente (com QR) e backup no Google Drive. */
export default function PainelTopo({
  identidade,
  sincronizando,
  onMostrarQr,
  onGuardarCopia,
  onSalvarBackup,
  onRestaurarBackup,
}: Props) {
  return (
    <View style={styles.painel}>
      <View style={styles.codigo}>
        <Text style={styles.rotulo}>Seu código de paciente</Text>
        <Text style={styles.codigoTexto} selectable>
          {identidade ? formatarCodigo(identidade.codigo) : '…'}
        </Text>
        <Text style={styles.aviso}>Mostre o QR code no laboratório. Quem tem este código vê seus exames: não divulgue.</Text>
        <View style={styles.linha}>
          <Botao titulo="Mostrar QR code" onPress={onMostrarQr} desativado={!identidade} estilo={styles.metade} />
          <Botao titulo="Guardar cópia" tipo="contorno" onPress={onGuardarCopia} desativado={!identidade} estilo={styles.metade} />
        </View>
        {identidade?.idAntigo ? (
          <Text style={styles.idAntigo}>ID antigo: {identidade.idAntigo} (exames enviados antes da atualização)</Text>
        ) : null}
      </View>

      <View style={styles.backup}>
        <Text style={styles.backupTitulo}>Backup no Google Drive</Text>
        <Text style={styles.backupTexto}>Guarda seus exames e o código. Use para trocar de celular.</Text>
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
    </View>
  );
}

const styles = StyleSheet.create({
  painel: { paddingHorizontal: 20, paddingTop: 16 },
  codigo: {
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: raio,
    padding: 16,
  },
  rotulo: { fontFamily: fonte.forte, fontSize: 13, color: cor.tinta2 },
  codigoTexto: {
    fontFamily: fonteMonoForte,
    fontSize: 16,
    color: cor.tinta,
    letterSpacing: 0.5,
    marginTop: 6,
  },
  aviso: { fontFamily: fonte.regular, fontSize: 13, lineHeight: 18, color: cor.tinta3, marginTop: 8, marginBottom: 14 },
  linha: { flexDirection: 'row', gap: 10 },
  metade: { flex: 1 },
  idAntigo: { fontFamily: fonte.regular, fontSize: 12, color: cor.tinta3, marginTop: 10 },
  backup: {
    marginTop: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderColor: cor.linha,
  },
  backupTitulo: { fontFamily: fonte.forte, fontSize: 15, color: cor.tinta },
  backupTexto: { fontFamily: fonte.regular, fontSize: 13, color: cor.tinta3, marginTop: 2, marginBottom: 10 },
});
