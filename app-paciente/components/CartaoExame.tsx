import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ehValorLaboratorial, Exame } from '../lib/exames';
import { situacaoDoValor, TEXTO_SITUACAO } from '../lib/referencia';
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
  // PDF anexado pela pessoa não vai ao servidor nem para ser lido.
  const podeLer = exame.categoria === 'Laboratoriais' && valores.length === 0 && !temPacs && exame.origem !== 'proprio';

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
          accessibilityLabel={`Remover ${exame.nome} do celular`}
        >
          <Feather name="trash-2" size={18} color={cor.tinta3} />
        </Pressable>
      </View>

      {valores.length > 0 && (
        <View style={styles.valores}>
          {valores.map((v, i) => {
            const situacao = situacaoDoValor(v.valor, v.ref);
            const fora = situacao === 'abaixo' || situacao === 'acima';
            const referencia = v.ref ? `Referência do laudo: ${v.ref}${v.uni ? ` ${v.uni}` : ''}` : '';
            const rotulo = [
              `${v.nome}: ${v.valor} ${v.uni ?? ''}`.trim(),
              referencia,
              fora && situacao ? TEXTO_SITUACAO[situacao] : '',
              'Ver histórico',
            ]
              .filter(Boolean)
              .join('. ');
            return (
              <Pressable
                key={`${v.nome}-${i}`}
                onPress={() => onVerHistorico(String(v.nome))}
                style={({ pressed }) => [styles.valor, i > 0 && styles.valorComLinha, pressed && styles.valorPressionado]}
                accessibilityRole="button"
                accessibilityLabel={rotulo}
              >
                <View style={styles.valorLinha}>
                  <Text style={styles.valorNome} numberOfLines={1}>{v.nome}</Text>
                  <Text style={styles.valorNumero}>
                    {v.valor}
                    {v.uni ? <Text style={styles.valorUnidade}> {v.uni}</Text> : null}
                  </Text>
                  <Feather name="chevron-right" size={16} color={cor.tinta3} />
                </View>
                {referencia || fora ? (
                  <View style={styles.valorDetalhe}>
                    {referencia ? <Text style={styles.valorReferencia}>{referencia}</Text> : null}
                    {/* Texto, não só cor: quem não distingue cores também entende. */}
                    {fora && situacao ? <Text style={styles.valorFora}>{TEXTO_SITUACAO[situacao]}</Text> : null}
                  </View>
                ) : null}
              </Pressable>
            );
          })}
          <Text style={styles.aviso}>
            Resumo dos valores. O documento oficial é o PDF; converse com seu médico sobre o resultado.
          </Text>
        </View>
      )}

      <View style={styles.acoes}>
        <Botao titulo="Ver PDF" tipo="link" onPress={onVerPdf} carregando={abrindo} rotuloAcessivel={`Ver PDF de ${exame.nome}`} />
        {temPacs && (
          <Botao titulo="Ver imagens" tipo="link" onPress={onVerImagens} rotuloAcessivel={`Ver imagens de ${exame.nome}`} />
        )}
        {podeLer && (
          <Botao
            titulo="Ler valores do PDF"
            tipo="link"
            onPress={onLerPdf}
            carregando={lendo}
            rotuloAcessivel={`Ler valores do PDF de ${exame.nome}`}
          />
        )}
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
  // Área de toque de 44 pt (o ícone continua do mesmo tamanho).
  remover: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: -12, marginRight: -12 },
  valores: { marginHorizontal: 16, borderTopWidth: 1, borderColor: cor.linha },
  valor: { minHeight: 44, justifyContent: 'center', paddingVertical: 6 },
  valorLinha: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  valorDetalhe: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, marginTop: 2, paddingRight: 24 },
  valorReferencia: { fontFamily: fonte.regular, fontSize: 12, color: cor.tinta3 },
  valorFora: { fontFamily: fonte.medio, fontSize: 12, color: cor.alertaTinta },
  aviso: { fontFamily: fonte.regular, fontSize: 12, lineHeight: 17, color: cor.tinta3, paddingVertical: 10 },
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
