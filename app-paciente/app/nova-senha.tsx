import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

import Botao from '../components/Botao';
import Cabecalho from '../components/Cabecalho';
import Campo from '../components/Campo';
import { entrarPeloLink, problemaDaSenha, trocarSenha } from '../lib/conta';
import { cor, fonte } from '../lib/tema';

/** Aberta pelo link "nova senha" do e-mail (prontuariodigital://nova-senha?code=...). */
export default function TelaNovaSenha() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const [pronto, setPronto] = useState(false);
  const [senha, setSenha] = useState('');
  const [repetida, setRepetida] = useState('');
  const [ocupado, setOcupado] = useState(true);
  const [aviso, setAviso] = useState('');

  const linkUsado = useRef('');
  useEffect(() => {
    if (typeof code === 'string' && linkUsado.current === code) return; // o código do link só vale uma vez
    if (typeof code !== 'string' || !code) {
      setAviso('Abra esta tela pelo link do e-mail "nova senha".');
      setOcupado(false);
      return;
    }
    linkUsado.current = code;
    entrarPeloLink(code)
      .then(() => setPronto(true))
      .catch((e: Error) => setAviso(e.message))
      .finally(() => setOcupado(false));
  }, [code]);

  const salvar = async () => {
    const problema = problemaDaSenha(senha);
    if (problema) return setAviso(problema);
    if (senha !== repetida) return setAviso('As duas senhas não são iguais.');
    try {
      setOcupado(true);
      await trocarSenha(senha);
      Alert.alert('Pronto', 'Sua senha foi trocada.');
      router.replace('/');
    } catch (e: any) {
      setAviso(e?.message || 'Tente de novo.');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Cabecalho titulo="Nova senha" />
        <View style={styles.corpo}>
          {pronto ? (
            <>
              <Campo
                rotulo="Nova senha"
                value={senha}
                onChangeText={setSenha}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
                dica="Pelo menos 8 caracteres, com letras e números."
              />
              <Campo
                rotulo="Repita a senha"
                value={repetida}
                onChangeText={setRepetida}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
              />
            </>
          ) : null}
          {aviso ? <Text style={styles.erro}>{aviso}</Text> : null}
          {pronto ? (
            <Botao titulo="Salvar senha" onPress={salvar} carregando={ocupado} estilo={styles.botao} />
          ) : (
            <Botao
              titulo={ocupado ? 'Conferindo o link…' : 'Voltar'}
              tipo="contorno"
              carregando={ocupado}
              onPress={() => router.replace('/')}
              estilo={styles.botao}
            />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: cor.fundo },
  corpo: { padding: 20 },
  erro: { fontFamily: fonte.medio, fontSize: 14, lineHeight: 20, color: cor.erro, marginTop: 14 },
  botao: { marginTop: 20 },
});
