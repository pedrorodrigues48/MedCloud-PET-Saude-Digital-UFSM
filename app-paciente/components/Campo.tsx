import React from 'react';
import { StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';

import { cor, fonte, raio } from '../lib/tema';

type Props = TextInputProps & { rotulo: string; dica?: string };

/** Campo de texto com rótulo visível (não só placeholder). */
export default function Campo({ rotulo, dica, style, ...resto }: Props) {
  return (
    <View style={styles.bloco}>
      <Text style={styles.rotulo}>{rotulo}</Text>
      <TextInput
        placeholderTextColor={cor.tinta3}
        accessibilityLabel={rotulo}
        accessibilityHint={dica}
        style={[styles.campo, style]}
        {...resto}
      />
      {dica ? <Text style={styles.dica}>{dica}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bloco: { marginTop: 14 },
  rotulo: { fontFamily: fonte.medio, fontSize: 14, color: cor.tinta },
  campo: {
    fontFamily: fonte.regular,
    fontSize: 16,
    color: cor.tinta,
    minHeight: 48,
    marginTop: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: cor.bordaCampo,
    borderRadius: raio,
  },
  dica: { fontFamily: fonte.regular, fontSize: 13, color: cor.tinta3, marginTop: 4 },
});
