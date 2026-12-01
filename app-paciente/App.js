import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, ActivityIndicator, TouchableOpacity, Alert } from 'react-native';
import io from 'socket.io-client';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';

// ⚠️ TROQUE PARA O IP DO SEU COMPUTADOR NA REDE WI-FI
// Exemplo: 'http://192.168.0.15:3000'
const SERVER_URL = 'http://192.168.1.7:3000'; 

export default function App() {
  const [patientId, setPatientId] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [status, setStatus] = useState('Conectando ao servidor...');

  useEffect(() => {
    // 1. Gera um ID aleatório de 6 dígitos assim que o app abre
    const newId = Math.floor(100000 + Math.random() * 900000).toString();
    setPatientId(newId);

    // 2. Conecta ao servidor Socket.io
    const socket = io(SERVER_URL);

    socket.on('connect', () => {
      setIsConnected(true);
      setStatus('Aguardando laudo do laboratório...');
      
      // Avisa o servidor que estamos nesta "sala" aguardando
      socket.emit('join-room', newId);
    });

    // 3. Escuta a chegada do arquivo
    socket.on('receive-file', async (data) => {
      setStatus('Recebendo arquivo...');
      const { fileName, fileBase64 } = data;

      try {
        // O Base64 que vem do HTML costuma ter um prefixo (data:application/pdf;base64,)
        // Precisamos limpar isso para salvar o arquivo real
        const base64Code = fileBase64.split(',')[1] || fileBase64;

        // Define onde o arquivo será salvo no celular
        const fileUri = FileSystem.documentDirectory + fileName;

        // Escreve o arquivo no armazenamento do celular
        await FileSystem.writeAsStringAsync(fileUri, base64Code, {
          encoding: FileSystem.EncodingType.Base64,
        });

        setStatus('Laudo recebido e salvo com sucesso!');
        Alert.alert('Sucesso', 'O laudo foi baixado no seu dispositivo.');

        // Abre a tela nativa do celular para o paciente visualizar ou compartilhar o PDF
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(fileUri);
        }
        
      } catch (error) {
        console.error("Erro ao salvar o arquivo:", error);
        setStatus('Erro ao salvar o laudo.');
        Alert.alert('Erro', 'Não foi possível salvar o arquivo.');
      }
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
      setStatus('Desconectado do servidor.');
    });

    // Limpeza quando o componente é destruído
    return () => {
      socket.disconnect();
    };
  }, []); // Array vazio garante que rode apenas uma vez ao abrir o app

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Meu Prontuário</Text>
      
      <View style={styles.card}>
        <Text style={styles.label}>Seu ID de Transferência:</Text>
        <Text style={styles.idText}>{patientId || '------'}</Text>
        <Text style={styles.instruction}>
          Mostre este ID na recepção do laboratório para receber seu laudo diretamente no seu celular.
        </Text>
      </View>

      <View style={styles.statusContainer}>
        {!isConnected && <ActivityIndicator size="small" color="#0056b3" />}
        <Text style={[styles.statusText, isConnected ? styles.statusConnected : styles.statusDisconnected]}>
          {status}
        </Text>
      </View>
    </View>
  );
}

// Estilos do App (Design Limpo e Médico)
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f4f7f6',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#0056b3',
    marginBottom: 30,
  },
  card: {
    backgroundColor: 'white',
    padding: 30,
    borderRadius: 15,
    width: '100%',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 5,
  },
  label: {
    fontSize: 16,
    color: '#666',
    marginBottom: 10,
  },
  idText: {
    fontSize: 48,
    fontWeight: 'bold',
    color: '#333',
    letterSpacing: 5,
    marginBottom: 15,
  },
  instruction: {
    textAlign: 'center',
    color: '#777',
    fontSize: 14,
    lineHeight: 20,
  },
  statusContainer: {
    flexDirection: 'row',
    marginTop: 40,
    alignItems: 'center',
  },
  statusText: {
    marginLeft: 10,
    fontSize: 16,
    fontWeight: '500',
  },
  statusConnected: { color: 'green' },
  statusDisconnected: { color: 'orange' },
});