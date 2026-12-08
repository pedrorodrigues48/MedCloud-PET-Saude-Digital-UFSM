import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { cor, corCategoria, fonte } from '../lib/tema';

export const CATEGORIAS = ['Todos', 'Laboratoriais', 'Imagem', 'Anatomopatológicos', 'Outros'];

type Props = {
  ativa: string;
  onEscolher: (categoria: string) => void;
};

/** Fileira de filtros por categoria de exame, acima da lista. */
export default function FiltroCategorias({ ativa, onEscolher }: Props) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtros}>
      {CATEGORIAS.map((cat) => {
        const ativo = ativa === cat;
        return (
          <Pressable
            key={cat}
            onPress={() => onEscolher(cat)}
            style={[styles.filtro, ativo && styles.filtroAtivo]}
            accessibilityRole="button"
            accessibilityState={{ selected: ativo }}
          >
            {corCategoria[cat] ? <View style={[styles.marcador, { backgroundColor: corCategoria[cat] }]} /> : null}
            <Text style={[styles.filtroTexto, ativo && styles.filtroTextoAtivo]}>{cat}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  filtros: { paddingHorizontal: 20, paddingVertical: 14, gap: 8 },
  filtro: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: cor.bordaCampo,
    backgroundColor: cor.fundo,
  },
  filtroAtivo: { backgroundColor: cor.verdeClaro, borderColor: cor.verde },
  filtroTexto: { fontFamily: fonte.medio, fontSize: 14, color: cor.tinta2 },
  filtroTextoAtivo: { fontFamily: fonte.forte, color: cor.verdeEscuro },
  marcador: { width: 8, height: 8, borderRadius: 2 },
});
