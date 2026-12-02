// Cores e medidas do app. Mesmo visual do portal do laboratório:
// fundo branco, verde escuro no topo, um verde para ação e as cores das
// tampas dos tubos de coleta para marcar a categoria do exame.
export const cor = {
  fundo: '#FFFFFF',
  fundoSutil: '#F6F7F6',
  tinta: '#14211C',
  tinta2: '#4A4A4A',
  tinta3: '#6B6B6B',
  linha: '#E4E4E4',
  bordaCampo: '#C4C4C4',
  verde: '#0B6E4F',
  verdeEscuro: '#08573E',
  verdeClaro: '#E7F2ED',
  verdeNoite: '#0F3B2E',
  verdeLuz: '#86D4B2',
  liquido: '#EFD98F',
  alertaFundo: '#FFF7E0',
  alertaTinta: '#6E4300',
  erro: '#A1271C',
  sombraModal: 'rgba(20, 20, 20, 0.55)',
};

/** Cor da tampa do tubo de coleta usada como marca de cada categoria. */
export const corCategoria: Record<string, string> = {
  Laboratoriais: '#8F7CC7',
  Imagem: '#4A8FD1',
  'Anatomopatológicos': '#E3B23C',
  Outros: '#9AA3A0',
};

export const raio = 8;
export const fonte = {
  regular: 'IBMPlexSans_400Regular',
  medio: 'IBMPlexSans_500Medium',
  forte: 'IBMPlexSans_600SemiBold',
};
export const fonteMono = 'IBMPlexMono_400Regular';
export const fonteMonoForte = 'IBMPlexMono_500Medium';
