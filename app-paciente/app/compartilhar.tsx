import { Feather } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Dimensions, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

import Botao from '../components/Botao';
import Cabecalho from '../components/Cabecalho';
import QrCodigo from '../components/QrCodigo';
import { useExames } from '../hooks/useExames';
import { linkDoMedico } from '../lib/api';
import { formatarCodigoCurto } from '../lib/compartilhamentoCripto';
import {
  Compartilhamento,
  compartilhar,
  encerrarCompartilhamento,
  meusCompartilhamentos,
  ResumoCompartilhamento,
} from '../lib/compartilhar';
import { cor, corCategoria, fonte, fonteMonoForte, raio } from '../lib/tema';

const LADO_QR = Math.min(Dimensions.get('window').width - 100, 280);

function relogio(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function hora(ms: number): string {
  return new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export default function TelaCompartilhar() {
  const { exames } = useExames();
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [ativo, setAtivo] = useState<Compartilhamento | null>(null);
  const [etapa, setEtapa] = useState('');
  const [agora, setAgora] = useState(Date.now());
  const [historico, setHistorico] = useState<ResumoCompartilhamento[]>([]);

  const atualizarHistorico = useCallback(() => {
    meusCompartilhamentos()
      .then(setHistorico)
      .catch(() => undefined);
  }, []);

  useEffect(atualizarHistorico, [atualizarHistorico]);

  // Contagem regressiva e, com um compartilhamento aberto, quem já abriu.
  useEffect(() => {
    if (!ativo) return;
    const tique = setInterval(() => setAgora(Date.now()), 1000);
    const consulta = setInterval(atualizarHistorico, 15_000);
    return () => {
      clearInterval(tique);
      clearInterval(consulta);
    };
  }, [ativo, atualizarHistorico]);

  useEffect(() => {
    if (ativo && agora >= ativo.expiraEm) {
      setAtivo(null); // a tela não guarda o código depois que ele vence
      // Acabou o tempo: o arquivo cifrado sai do servidor agora. Se falhar (sem internet ou app
      // fechado), a próxima abertura, o próximo compartilhamento ou a limpeza diária apagam.
      encerrarCompartilhamento(ativo.id)
        .catch(() => undefined)
        .finally(atualizarHistorico);
    }
  }, [agora, ativo, atualizarHistorico]);

  const alternar = (id: string) =>
    setEscolhidos((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]));

  const gerar = async () => {
    const lista = exames.filter((e) => escolhidos.includes(e.id));
    try {
      const criado = await compartilhar(lista, setEtapa);
      setAgora(Date.now());
      setAtivo(criado);
      setEscolhidos([]);
      atualizarHistorico();
    } catch (e: any) {
      Alert.alert('Não foi possível compartilhar', e?.message || 'Tente de novo.');
    } finally {
      setEtapa('');
    }
  };

  const encerrar = async (id: string) => {
    try {
      await encerrarCompartilhamento(id);
      if (ativo?.id === id) setAtivo(null);
      atualizarHistorico();
    } catch (e: any) {
      Alert.alert('Não foi possível encerrar', e?.message || 'Tente de novo.');
    }
  };

  const aberturasDoAtivo = ativo ? (historico.find((h) => h.id === ativo.id)?.aberturas.length ?? 0) : 0;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.rolagem}>
        <Cabecalho
          titulo="Mostrar ao médico"
          resumo="O médico lê o QR (ou digita o código) e vê os exames escolhidos por 30 minutos, sem criar conta."
          voltar
        />

        {ativo ? (
          <View style={styles.corpo}>
            <View style={styles.qr}>
              <QrCodigo texto={linkDoMedico(ativo.codigo)} tamanho={LADO_QR} />
            </View>
            <Text style={styles.rotulo}>Ou o médico digita, em {linkDoMedico('').replace(/#$/, '')}:</Text>
            <Text style={styles.codigo} selectable>
              {formatarCodigoCurto(ativo.codigo)}
            </Text>
            <Text style={styles.contagem} accessibilityLiveRegion="polite">
              Vale por mais {relogio(ativo.expiraEm - agora)}
            </Text>
            <Text style={styles.texto}>
              {aberturasDoAtivo === 0
                ? 'Ainda não foi aberto.'
                : aberturasDoAtivo === 1
                  ? 'Aberto 1 vez.'
                  : `Aberto ${aberturasDoAtivo} vezes.`}{' '}
              Quem tiver este código vê os exames até o fim do prazo: mostre só ao seu médico.
            </Text>
            <Botao titulo="Encerrar agora" tipo="contorno" onPress={() => encerrar(ativo.id)} estilo={styles.botao} />
          </View>
        ) : (
          <View style={styles.corpo}>
            <View style={styles.topoLista}>
              <Text style={styles.secao}>Escolha os exames</Text>
              {exames.length > 0 ? (
                <Botao
                  titulo={escolhidos.length === exames.length ? 'Nenhum' : 'Todos'}
                  tipo="link"
                  onPress={() => setEscolhidos(escolhidos.length === exames.length ? [] : exames.map((e) => e.id))}
                />
              ) : null}
            </View>
            {exames.length === 0 ? <Text style={styles.texto}>Você ainda não tem exames neste celular.</Text> : null}
            {exames.map((exame) => {
              const marcado = escolhidos.includes(exame.id);
              return (
                <Pressable
                  key={exame.id}
                  onPress={() => alternar(exame.id)}
                  style={({ pressed }) => [styles.item, marcado && styles.itemMarcado, pressed && { opacity: 0.7 }]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: marcado }}
                  accessibilityLabel={`${exame.nome}, ${exame.categoria}, ${exame.data}`}
                >
                  <Feather name={marcado ? 'check-square' : 'square'} size={22} color={marcado ? cor.verde : cor.tinta3} />
                  <View style={styles.itemTextos}>
                    <Text style={styles.itemNome} numberOfLines={1}>
                      {exame.nome}
                    </Text>
                    <View style={styles.metaLinha}>
                      <View style={[styles.marcador, { backgroundColor: corCategoria[exame.categoria] ?? cor.bordaCampo }]} />
                      <Text style={styles.itemMeta}>
                        {exame.categoria}, {exame.data}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            })}
            <Botao
              titulo={etapa || (escolhidos.length ? `Gerar código (${escolhidos.length})` : 'Gerar código')}
              onPress={gerar}
              desativado={escolhidos.length === 0 || Boolean(etapa)}
              estilo={styles.botao}
            />
            <Text style={styles.nota}>
              Os exames saem do celular já cifrados. O servidor guarda só o arquivo cifrado, por 30 minutos, e não
              consegue lê-lo: a chave está no código.
            </Text>
          </View>
        )}

        {historico.length > 0 ? (
          <View style={styles.corpo}>
            <Text style={styles.secao}>Recentes</Text>
            {historico.slice(0, 10).map((h) => {
              const valendo = h.ativo && h.expiraEm > agora;
              return (
                <View key={h.id} style={styles.recente}>
                  <View style={styles.itemTextos}>
                    <Text style={styles.itemNome}>{h.criadoEm ? hora(h.criadoEm) : 'Compartilhamento'}</Text>
                    <Text style={styles.itemMeta}>
                      {valendo ? 'Valendo' : 'Encerrado'}
                      {' · '}
                      {h.aberturas.length === 1 ? 'aberto 1 vez' : `aberto ${h.aberturas.length} vezes`}
                      {h.aberturas.length ? ` (última ${hora(Math.max(...h.aberturas))})` : ''}
                    </Text>
                  </View>
                  {valendo ? <Botao titulo="Encerrar" tipo="link" onPress={() => encerrar(h.id)} /> : null}
                </View>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: cor.fundo },
  rolagem: { paddingBottom: 40 },
  corpo: { paddingHorizontal: 20, paddingTop: 16 },
  qr: {
    alignSelf: 'center',
    width: LADO_QR + 22,
    height: LADO_QR + 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: raio,
    borderWidth: 1,
    borderColor: cor.linha,
    marginTop: 8,
  },
  rotulo: { fontFamily: fonte.regular, fontSize: 13, color: cor.tinta3, textAlign: 'center', marginTop: 16 },
  codigo: { fontFamily: fonteMonoForte, fontSize: 22, color: cor.tinta, textAlign: 'center', letterSpacing: 1, marginTop: 6 },
  contagem: { fontFamily: fonte.forte, fontSize: 16, color: cor.verde, textAlign: 'center', marginTop: 12 },
  secao: { fontFamily: fonte.forte, fontSize: 17, color: cor.tinta },
  texto: { fontFamily: fonte.regular, fontSize: 14, lineHeight: 20, color: cor.tinta2, marginTop: 10 },
  nota: { fontFamily: fonte.regular, fontSize: 13, lineHeight: 19, color: cor.tinta3, marginTop: 12 },
  botao: { marginTop: 16 },
  topoLista: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 12,
    marginTop: 8,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: raio,
  },
  itemMarcado: { borderColor: cor.verde, backgroundColor: cor.verdeClaro },
  itemTextos: { flex: 1 },
  itemNome: { fontFamily: fonte.medio, fontSize: 15, color: cor.tinta },
  metaLinha: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  marcador: { width: 8, height: 8, borderRadius: 4 },
  itemMeta: { fontFamily: fonte.regular, fontSize: 13, color: cor.tinta3 },
  recente: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: cor.linha,
  },
});
