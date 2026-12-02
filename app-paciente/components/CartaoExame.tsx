import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ehValorLaboratorial, Exame } from '../lib/exames';
import { cor, corCategoria, fonte, fonteMonoForte, raio } from '../lib/tema';
import Botao from './Botao';

type Props = {
  exame: Exame;
  abrindo: boolean;
  lendo: boolean;
  onVerPdf: () => void;
  onVerImagens: () => void;
  onLerPdf: () => void;
  onRemover: () => void;
  onVerHistorico: (marcador: string) => void;
};

/** Um laudo da lista: nome, categoria e data, valores lidos e ações. */
export default function CartaoExame({ exame, abrindo, lendo, onVerPdf, onVerImagens, onLerPdf, onRemover, onVerHistorico }: Props) {
  const temPacs = Boolean(exame.dadosClinicos?.some((d) => d.tipo === 'pacs'));
  const valores = (exame.dadosClinicos ?? []).filter(ehValorLaboratorial);
  const podeLer = exame.categoria === 'Laboratoriais' && valores.length === 0 && !temPacs;

  return (
    <View style={styles.cartao}>
      <View style={styles.topo}>
        <View style={styles.titulos}>
          <Text style={styles.nome} numberOfLines={1}>{exame.nome}</Text>
          <View style={styles.metaLinha}>
            <View style={[styles.marcador, { backgroundColor: corCategoria[exame.categoria] ?? cor.bordaCampo }]} />
            <Text style={styles.meta}>{exame.categoria}, {exame.data}</Text>
          </View>
        </View>
        <Pressable
          onPress={onRemover}
          hitSlop={10}
          style={({ pressed }) => [styles.remover, pressed && { opacity: 0.5 }]}
          accessibilityRole="button"
          accessibilityLabel="Remover este exame do celular"
        >
          <Feather name="trash-2" size={18} color={cor.tinta3} />
        </Pressable>
      </View>

      {valores.length > 0 && (
        <View style={styles.valores}>
          {valores.map((v, i) => (
            <Pressable
              key={`${v.nome}-${i}`}
              onPress={() => onVerHistorico(String(v.nome))}
              style={({ pressed }) => [styles.valor, i > 0 && styles.valorComLinha, pressed && styles.valorPressionado]}
              accessibilityRole="button"
              accessibilityLabel={`${v.nome}: ${v.valor} ${v.uni ?? ''}. Ver histórico`}
            >
              <Text style={styles.valorNome} numberOfLines={1}>{v.nome}</Text>
              <Text style={styles.valorNumero}>
                {v.valor}
                {v.uni ? <Text style={styles.valorUnidade}> {v.uni}</Text> : null}
              </Text>
              <Feather name="chevron-right" size={16} color={cor.tinta3} />
            </Pressable>
          ))}
        </View>
      )}

      <View style={styles.acoes}>
        <Botao titulo="Ver PDF" tipo="link" onPress={onVerPdf} carregando={abrindo} />
        {temPacs && <Botao titulo="Ver imagens" tipo="link" onPress={onVerImagens} />}
        {podeLer && <Botao titulo="Ler valores do PDF" tipo="link" onPress={onLerPdf} carregando={lendo} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cartao: {
    backgroundColor: cor.fundo,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: raio,
    marginBottom: 12,
  },
  topo: { flexDirection: 'row', alignItems: 'flex-start', padding: 16, paddingBottom: 12 },
  titulos: { flex: 1, marginRight: 12 },
  nome: { fontFamily: fonte.forte, fontSize: 16, color: cor.tinta },
  metaLinha: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  marcador: { width: 8, height: 8, borderRadius: 2 },
  meta: { fontFamily: fonte.regular, fontSize: 13, color: cor.tinta3 },
  remover: { padding: 4 },
  valores: { marginHorizontal: 16, borderTopWidth: 1, borderColor: cor.linha },
  valor: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 8 },
  valorComLinha: { borderTopWidth: 1, borderColor: cor.linha },
  valorPressionado: { backgroundColor: cor.fundoSutil },
  valorNome: { flex: 1, fontFamily: fonte.regular, fontSize: 14, color: cor.tinta2 },
  valorNumero: { fontFamily: fonteMonoForte, fontSize: 15, color: cor.tinta },
  valorUnidade: { fontFamily: fonte.regular, fontSize: 12, color: cor.tinta3 },
  acoes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderTopWidth: 1,
    borderColor: cor.linha,
  },
});
