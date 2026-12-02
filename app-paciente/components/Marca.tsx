import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { cor, fonte } from '../lib/tema';

/** Tubo de coleta desenhado com Views: tampa, vidro e o soro dentro. Mesmo logo do portal. */
export function TuboLogo({ tamanho = 22, tampa = cor.verdeLuz, vidro = '#FFFFFF' }: { tamanho?: number; tampa?: string; vidro?: string }) {
  const u = tamanho / 32;
  return (
    <View style={{ width: tamanho, height: tamanho, alignItems: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ width: 12 * u, height: 7 * u, borderRadius: 2 * u, backgroundColor: tampa, marginTop: 3 * u }} />
      <View
        style={{
          width: 9 * u,
          height: 18 * u,
          borderWidth: 2.2 * u,
          borderTopWidth: 0,
          borderColor: vidro,
          borderBottomLeftRadius: 4.5 * u,
          borderBottomRightRadius: 4.5 * u,
          justifyContent: 'flex-end',
          alignItems: 'center',
          paddingBottom: 1.4 * u,
        }}
      >
        <View style={{ width: 4.8 * u, height: 7.5 * u, borderBottomLeftRadius: 2.4 * u, borderBottomRightRadius: 2.4 * u, backgroundColor: tampa }} />
      </View>
    </View>
  );
}

/** Logo + nome, para fundo escuro. */
export default function Marca() {
  return (
    <View style={styles.linha} accessible accessibilityLabel="MedCloud">
      <TuboLogo />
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
