import React from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, ViewStyle } from 'react-native';

import { cor, fonte, raio } from '../lib/tema';

type Props = {
  titulo: string;
  onPress: () => void;
  tipo?: 'principal' | 'contorno' | 'link';
  desativado?: boolean;
  carregando?: boolean;
  estilo?: StyleProp<ViewStyle>;
  rotuloAcessivel?: string;
};

export default function Botao({ titulo, onPress, tipo = 'principal', desativado, carregando, estilo, rotuloAcessivel }: Props) {
  const inativo = desativado || carregando;
  const corTexto = tipo === 'principal' ? '#FFFFFF' : tipo === 'link' ? cor.verde : cor.tinta;

  return (
    <Pressable
      onPress={onPress}
      disabled={inativo}
      accessibilityRole="button"
      accessibilityLabel={rotuloAcessivel ?? titulo}
      accessibilityState={{ disabled: !!inativo, busy: !!carregando }}
      style={({ pressed }) => [
        styles.base,
        styles[tipo],
        pressed && !inativo && styles[`${tipo}Pressionado`],
        inativo && styles.inativo,
        estilo,
      ]}
    >
      {carregando ? (
        <ActivityIndicator size="small" color={corTexto} />
      ) : (
        <Text style={[styles.texto, { color: corTexto }]} numberOfLines={1}>
          {titulo}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: raio,
    alignItems: 'center',
    justifyContent: 'center',
  },
  principal: { backgroundColor: cor.verde },
  principalPressionado: { backgroundColor: cor.verdeEscuro },
  contorno: { backgroundColor: cor.fundo, borderWidth: 1, borderColor: cor.bordaCampo },
  contornoPressionado: { backgroundColor: cor.fundoSutil },
  link: { minHeight: 40, paddingHorizontal: 4 },
  linkPressionado: { opacity: 0.6 },
  inativo: { opacity: 0.5 },
  texto: { fontFamily: fonte.forte, fontSize: 15 },
});
