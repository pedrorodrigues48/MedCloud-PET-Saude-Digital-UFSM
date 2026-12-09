import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

import Botao from '../components/Botao';
import Cabecalho from '../components/Cabecalho';
import { useConta } from '../hooks/useConta';
import { faltaBackup, useExames } from '../hooks/useExames';
import { BackupCancelado, fazerBackup, restaurarBackup, sairDoGoogle } from '../lib/backupDrive';
import { apagarConta, pedirNovaSenha, sair } from '../lib/conta';
import { cor, fonte, raio } from '../lib/tema';

function quando(ms: number): string {
  const data = new Date(ms);
  return `${data.toLocaleDateString('pt-BR')} às ${data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

export default function TelaPerfil() {
  const { email } = useConta();
  const { exames, backup, marcarBackup, juntarDoBackup, apagarTudoDoCelular, idsRemovidos } = useExames();
  const [ocupado, setOcupado] = useState<'' | 'backup' | 'restaurar' | 'senha' | 'apagar'>('');
  const [progresso, setProgresso] = useState('');
  const pendenteBackup = faltaBackup(exames, backup);

  const mostrarProgresso = (feitos: number, total: number) => setProgresso(total ? `${feitos} de ${total}` : '');

  const copiarParaDrive = async () => {
    try {
      setOcupado('backup');
      const copia = exames; // o que chegar durante o envio fica para o próximo backup
      await fazerBackup(copia, idsRemovidos(), mostrarProgresso);
      await marcarBackup(copia.map((e) => e.id));
      Alert.alert('Backup feito', 'Seus exames estão no seu Google Drive.');
    } catch (e: any) {
      if (!(e instanceof BackupCancelado)) Alert.alert('Backup não concluído', e?.message || 'Tente de novo.');
    } finally {
      setOcupado('');
      setProgresso('');
    }
  };

  const trazerDoDrive = async () => {
    try {
      setOcupado('restaurar');
      const restaurados = await restaurarBackup(mostrarProgresso);
      await juntarDoBackup(restaurados);
      const semPdf = restaurados.filter((e) => !e.uri && e.temLaudo !== false).length;
      Alert.alert(
        'Backup restaurado',
        `${restaurados.length} exame(s) no celular.` + (semPdf ? ` ${semPdf} sem o PDF no backup.` : ''),
      );
    } catch (e: any) {
      if (!(e instanceof BackupCancelado)) Alert.alert('Não foi possível restaurar', e?.message || 'Tente de novo.');
    } finally {
      setOcupado('');
      setProgresso('');
    }
  };

  const trocarSenha = async () => {
    try {
      setOcupado('senha');
      await pedirNovaSenha(email);
      Alert.alert('E-mail enviado', `Abra o link enviado para ${email} neste celular.`);
    } catch (e: any) {
      Alert.alert('Não foi possível enviar', e?.message || 'Tente de novo.');
    } finally {
      setOcupado('');
    }
  };

  const confirmarSaida = () => {
    Alert.alert(
      'Sair da conta?',
      pendenteBackup
        ? 'Há exames sem backup no Drive. Se apagar deste celular, eles se perdem.'
        : 'Você pode deixar os exames neste celular ou apagá-los daqui.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Apagar daqui e sair',
          style: 'destructive',
          onPress: async () => {
            // Sai primeiro: sem internet a saída falha e nada é apagado.
            try {
              await sair();
            } catch (e: any) {
              Alert.alert('Não foi possível sair', e?.message || 'Tente de novo.');
              return;
            }
            await apagarTudoDoCelular().catch(() => undefined);
            await sairDoGoogle();
          },
        },
        {
          text: 'Manter e sair',
          onPress: async () => {
            try {
              await sair();
              await sairDoGoogle();
            } catch (e: any) {
              Alert.alert('Não foi possível sair', e?.message || 'Tente de novo.');
            }
          },
        },
      ],
    );
  };

  const confirmarApagarConta = () => {
    Alert.alert(
      'Apagar sua conta?',
      'Apaga do servidor: a conta, a ligação com o seu código, exames que ainda não chegaram a este celular e o ' +
        'histórico de compartilhamentos. Os exames deste celular e do seu Drive continuam com você. Não dá para desfazer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Apagar conta',
          style: 'destructive',
          onPress: async () => {
            try {
              setOcupado('apagar');
              await apagarConta();
              await sairDoGoogle();
            } catch (e: any) {
              Alert.alert('Não foi possível apagar', e?.message || 'Tente de novo.');
            } finally {
              setOcupado('');
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.rolagem}>
        <Cabecalho titulo="Conta e backup" resumo={email} voltar />

        <View style={styles.corpo}>
          <View style={[styles.caixa, pendenteBackup ? styles.caixaAlerta : styles.caixaOk]}>
            <Text style={[styles.caixaTitulo, pendenteBackup && styles.alertaTinta]}>Onde estão seus exames</Text>
            <Text style={[styles.caixaTexto, pendenteBackup && styles.alertaTinta]}>
              Só neste celular e no backup do seu Google Drive. O servidor apaga cada exame depois que o app o baixa.
            </Text>
            <Text style={[styles.caixaTexto, pendenteBackup && styles.alertaTinta]}>
              {backup ? `Último backup: ${quando(backup.em)}.` : 'Você ainda não fez backup.'}
              {pendenteBackup ? ' Há exames que ainda não estão no Drive.' : ''}
            </Text>
          </View>

          <Text style={styles.secao}>Backup no Google Drive</Text>
          <Text style={styles.texto}>
            Fica numa pasta escondida do app no seu Drive: só este app vê esses arquivos. Faça backup sempre que
            chegar exame novo.
          </Text>
          <Botao
            titulo={ocupado === 'backup' && progresso ? `Enviando ${progresso}…` : 'Fazer backup agora'}
            onPress={copiarParaDrive}
            carregando={ocupado === 'backup' && !progresso}
            desativado={Boolean(ocupado) || exames.length === 0}
            estilo={styles.botao}
          />
          <Botao
            titulo={ocupado === 'restaurar' && progresso ? `Baixando ${progresso}…` : 'Restaurar do Drive'}
            tipo="contorno"
            onPress={trazerDoDrive}
            carregando={ocupado === 'restaurar' && !progresso}
            desativado={Boolean(ocupado)}
            estilo={styles.botao}
          />

          <Text style={styles.secao}>Se perder o celular</Text>
          <Text style={styles.texto}>
            1. Instale o app no celular novo e entre com o mesmo e-mail: o seu código volta sozinho.{'\n'}
            2. Em &quot;Restaurar do Drive&quot;, use a mesma conta Google do backup.{'\n'}
            3. Exame que não estava no backup: peça uma nova cópia ao laboratório, que reenvia para o seu código.
          </Text>

          <Text style={styles.secao}>Conta</Text>
          <Botao
            titulo="Trocar senha"
            tipo="contorno"
            onPress={trocarSenha}
            carregando={ocupado === 'senha'}
            desativado={Boolean(ocupado)}
            estilo={styles.botao}
          />
          <Botao
            titulo="Aviso de privacidade"
            tipo="contorno"
            onPress={() => router.push('/privacidade')}
            desativado={Boolean(ocupado)}
            estilo={styles.botao}
          />
          <Botao titulo="Sair" tipo="contorno" onPress={confirmarSaida} desativado={Boolean(ocupado)} estilo={styles.botao} />
          <Botao
            titulo="Apagar minha conta"
            tipo="link"
            onPress={confirmarApagarConta}
            carregando={ocupado === 'apagar'}
            desativado={Boolean(ocupado)}
            estilo={styles.botao}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: cor.fundo },
  rolagem: { paddingBottom: 40 },
  corpo: { paddingHorizontal: 20 },
  caixa: { marginTop: 20, padding: 14, borderRadius: raio, gap: 6 },
  caixaOk: { backgroundColor: cor.verdeClaro },
  caixaAlerta: { backgroundColor: cor.alertaFundo },
  caixaTitulo: { fontFamily: fonte.forte, fontSize: 15, color: cor.verdeNoite },
  caixaTexto: { fontFamily: fonte.regular, fontSize: 14, lineHeight: 20, color: cor.verdeNoite },
  alertaTinta: { color: cor.alertaTinta },
  secao: { fontFamily: fonte.forte, fontSize: 17, color: cor.tinta, marginTop: 28 },
  texto: { fontFamily: fonte.regular, fontSize: 14, lineHeight: 21, color: cor.tinta2, marginTop: 6 },
  botao: { marginTop: 10 },
});
