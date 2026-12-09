import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

import Botao from '../components/Botao';
import Cabecalho from '../components/Cabecalho';
import Campo from '../components/Campo';
import { useConta } from '../hooks/useConta';
import { criarConta, emailValido, entrar, entrarPeloLink, pedirNovaSenha, problemaDaSenha } from '../lib/conta';
import { cor, fonte, raio } from '../lib/tema';

type Modo = 'entrar' | 'criar' | 'esqueci';

const TITULOS: Record<Modo, string> = {
  entrar: 'Entrar',
  criar: 'Criar conta',
  esqueci: 'Esqueci a senha',
};

export default function TelaEntrar() {
  const { erroAoLigar } = useConta();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const [modo, setModo] = useState<Modo>('entrar');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [repetida, setRepetida] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  // Link de confirmação do e-mail: entra direto.
  const linkUsado = useRef('');
  useEffect(() => {
    if (typeof code !== 'string' || !code || linkUsado.current === code) return;
    linkUsado.current = code; // o código do link só vale uma vez
    setOcupado(true);
    entrarPeloLink(code)
      .catch((e: Error) => setAviso(e.message))
      .finally(() => setOcupado(false));
  }, [code]);

  const trocarModo = (novo: Modo) => {
    setModo(novo);
    setSenha('');
    setRepetida('');
    setAviso('');
  };

  const enviar = async () => {
    setAviso('');
    if (!emailValido(email)) return setAviso('Confira o e-mail.');
    try {
      setOcupado(true);
      if (modo === 'esqueci') {
        await pedirNovaSenha(email);
        Alert.alert('E-mail enviado', 'Abra o link do e-mail NESTE celular para criar uma nova senha.');
        trocarModo('entrar');
      } else if (modo === 'criar') {
        const problema = problemaDaSenha(senha);
        if (problema) return setAviso(problema);
        if (senha !== repetida) return setAviso('As duas senhas não são iguais.');
        const jaEntrou = await criarConta(email, senha);
        if (!jaEntrou) {
          Alert.alert('Confirme seu e-mail', 'Enviamos um link. Abra o e-mail NESTE celular para ativar a conta.');
          trocarModo('entrar');
        }
      } else {
        if (!senha) return setAviso('Digite a senha.');
        await entrar(email, senha);
      }
    } catch (e: any) {
      setAviso(e?.message || 'Algo deu errado. Tente de novo.');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Cabecalho
            titulo={TITULOS[modo]}
            resumo="Sua conta guarda o seu código de paciente. Os exames ficam no seu celular e no seu Google Drive."
          />
          <View style={styles.corpo}>
            {erroAoLigar ? <Text style={styles.erro}>{erroAoLigar}</Text> : null}

            <Campo
              rotulo="E-mail"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              autoCorrect={false}
            />
            {modo !== 'esqueci' ? (
              <Campo
                rotulo="Senha"
                value={senha}
                onChangeText={setSenha}
                secureTextEntry
                autoCapitalize="none"
                autoComplete={modo === 'criar' ? 'new-password' : 'current-password'}
                textContentType={modo === 'criar' ? 'newPassword' : 'password'}
                dica={modo === 'criar' ? 'Pelo menos 8 caracteres, com letras e números.' : undefined}
              />
            ) : null}
            {modo === 'criar' ? (
              <Campo
                rotulo="Repita a senha"
                value={repetida}
                onChangeText={setRepetida}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
              />
            ) : null}

            {aviso ? (
              <Text style={styles.erro} accessibilityLiveRegion="polite">
                {aviso}
              </Text>
            ) : null}

            <Botao
              titulo={modo === 'entrar' ? 'Entrar' : modo === 'criar' ? 'Criar conta' : 'Enviar link por e-mail'}
              onPress={enviar}
              carregando={ocupado}
              estilo={styles.principal}
            />

            <View style={styles.links}>
              {modo !== 'entrar' ? <Botao titulo="Já tenho conta" tipo="link" onPress={() => trocarModo('entrar')} /> : null}
              {modo !== 'criar' ? <Botao titulo="Criar conta" tipo="link" onPress={() => trocarModo('criar')} /> : null}
              {modo !== 'esqueci' ? <Botao titulo="Esqueci a senha" tipo="link" onPress={() => trocarModo('esqueci')} /> : null}
            </View>

            {modo === 'criar' ? (
              <View style={styles.caixa}>
                <Text style={styles.caixaTitulo}>Antes de criar</Text>
                <Text style={styles.caixaTexto}>
                  O servidor só guarda seus exames até o app baixá-los. Depois disso eles ficam apenas neste celular e no
                  backup do seu Google Drive. Se perder o celular sem backup, peça uma nova cópia ao laboratório.
                </Text>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: cor.fundo },
  corpo: { padding: 20 },
  erro: { fontFamily: fonte.medio, fontSize: 14, lineHeight: 20, color: cor.erro, marginTop: 14 },
  principal: { marginTop: 20 },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 16, marginTop: 8 },
  caixa: { marginTop: 20, padding: 14, borderRadius: raio, backgroundColor: cor.alertaFundo },
  caixaTitulo: { fontFamily: fonte.forte, fontSize: 15, color: cor.alertaTinta },
  caixaTexto: { fontFamily: fonte.regular, fontSize: 14, lineHeight: 20, color: cor.alertaTinta, marginTop: 4 },
});
