import React from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

import Cabecalho from '../components/Cabecalho';
import { useConta } from '../hooks/useConta';
import { SECOES_PRIVACIDADE, VERSAO_PRIVACIDADE } from '../lib/privacidade';
import { cor, fonte } from '../lib/tema';

/** Aviso de privacidade (LGPD). Aberta antes e depois de entrar. */
export default function TelaPrivacidade() {
  // Aberta por link direto, sem tela anterior: volta para onde a pessoa pode estar.
  const { sessao } = useConta();
  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.rolagem}>
        <Cabecalho
          titulo="Privacidade"
          resumo={`Atualizado em ${VERSAO_PRIVACIDADE}`}
          voltar
          semVoltar={sessao ? '/' : '/entrar'}
        />
        <View style={styles.corpo}>
          {SECOES_PRIVACIDADE.map((secao) => (
            <View key={secao.titulo}>
              <Text style={styles.secao} accessibilityRole="header">
                {secao.titulo}
              </Text>
              {secao.paragrafos.map((texto) => (
                <Text key={texto} style={styles.texto}>
                  {texto}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: cor.fundo },
  rolagem: { paddingBottom: 40 },
  corpo: { paddingHorizontal: 20 },
  secao: { fontFamily: fonte.forte, fontSize: 17, color: cor.tinta, marginTop: 24 },
  texto: { fontFamily: fonte.regular, fontSize: 14, lineHeight: 21, color: cor.tinta2, marginTop: 6 },
});
