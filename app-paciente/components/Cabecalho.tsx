import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { cor, fonte } from '../lib/tema';
import Marca from './Marca';

type Props = {
  titulo: string;
  resumo?: string;
  /** Mostra a seta de voltar (telas abertas a partir da lista). */
  voltar?: boolean;
  /** Para onde ir se não houver tela anterior (padrão: a lista de exames). */
  semVoltar?: '/' | '/entrar';
};

/** Topo verde-escuro, igual ao da lista de exames. */
export default function Cabecalho({ titulo, resumo, voltar, semVoltar = '/' }: Props) {
  return (
    <View style={styles.header}>
      {voltar ? (
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace(semVoltar))}
          hitSlop={10}
          style={({ pressed }) => [styles.voltar, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
        >
          <Feather name="arrow-left" size={20} color="#FFFFFF" />
          <Text style={styles.voltarTexto}>Voltar</Text>
        </Pressable>
      ) : (
        <Marca />
      )}
      <Text style={styles.titulo} accessibilityRole="header">
        {titulo}
      </Text>
      {resumo ? <Text style={styles.resumo}>{resumo}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: cor.verdeNoite, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 20 },
  voltar: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, alignSelf: 'flex-start' },
  voltarTexto: { fontFamily: fonte.medio, fontSize: 15, color: '#FFFFFF' },
  titulo: { fontFamily: fonte.forte, fontSize: 26, color: '#FFFFFF', marginTop: 14, letterSpacing: -0.4 },
  resumo: { fontFamily: fonte.regular, fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.72)', marginTop: 4 },
});
