import gerarQr from 'qrcode-generator';
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

type Props = {
  texto: string;
  tamanho?: number;
};

// QR code desenhado com Views (sem biblioteca nativa). Cada linha junta os módulos
// escuros vizinhos num só retângulo, para não criar centenas de Views.
export default function QrCodigo({ texto, tamanho = 220 }: Props) {
  const linhas = useMemo(() => {
    const qr = gerarQr(0, 'M');
    qr.addData(texto);
    qr.make();
    const n = qr.getModuleCount();
    const resultado: { inicio: number; largura: number }[][] = [];
    for (let linha = 0; linha < n; linha++) {
      const trechos: { inicio: number; largura: number }[] = [];
      let coluna = 0;
      while (coluna < n) {
        if (qr.isDark(linha, coluna)) {
          const inicio = coluna;
          while (coluna < n && qr.isDark(linha, coluna)) coluna++;
          trechos.push({ inicio, largura: coluna - inicio });
        } else {
          coluna++;
        }
      }
      resultado.push(trechos);
    }
    return resultado;
  }, [texto]);

  const margem = 4; // zona de silêncio do padrão QR
  const modulo = Math.floor(tamanho / (linhas.length + margem * 2));
  const lado = modulo * (linhas.length + margem * 2);

  return (
    <View
      style={[styles.fundo, { width: lado, height: lado, padding: modulo * margem }]}
      accessible
      accessibilityLabel="QR code com o seu código de paciente"
    >
      {linhas.map((trechos, i) => (
        <View key={i} style={{ height: modulo, width: modulo * linhas.length }}>
          {trechos.map((t) => (
            <View
              key={t.inicio}
              style={[styles.escuro, { left: t.inicio * modulo, width: t.largura * modulo, height: modulo }]}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fundo: { backgroundColor: '#FFFFFF' },
  escuro: { position: 'absolute', top: 0, backgroundColor: '#000000' },
});
