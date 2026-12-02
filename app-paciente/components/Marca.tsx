import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { cor, corCategoria, fonte } from '../lib/tema';

/** Laudo com três linhas nas cores das categorias (laboratório, imagem, patologia). Mesmo logo do portal. */
export function LaudoLogo({ tamanho = 22, papel = '#FFFFFF' }: { tamanho?: number; papel?: string }) {
  const u = tamanho / 32;
  const linha = (largura: number, fundo: string) => (
    <View style={{ width: largura * u, height: 2.6 * u, borderRadius: 1.3 * u, backgroundColor: fundo, marginTop: 2.4 * u }} />
  );
  return (
    <View style={{ width: tamanho, height: tamanho, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View
        style={{
          width: 19 * u,
          height: 26 * u,
          borderWidth: 2.2 * u,
          borderColor: papel,
          borderRadius: 2.5 * u,
          borderTopRightRadius: 7 * u,
          paddingTop: 6 * u,
          paddingLeft: 2.4 * u,
        }}
      >
        {linha(11, corCategoria.Laboratoriais)}
        {linha(8, corCategoria.Imagem)}
        {linha(10, corCategoria['Anatomopatológicos'])}
      </View>
    </View>
  );
}

/** Logo + nome, para fundo escuro. */
export default function Marca() {
  return (
    <View style={styles.linha} accessible accessibilityLabel="MedCloud">
      <LaudoLogo />
      <Text style={styles.nome}>
        Med<Text style={styles.destaque}>Cloud</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nome: { fontFamily: fonte.forte, fontSize: 15, color: '#FFFFFF' },
  destaque: { color: cor.verdeLuz },
});
