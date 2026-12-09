import * as Linking from 'expo-linking';

import { chamarApi } from './api';
import { supabase } from './supabase';

// Conta do paciente (Supabase Auth, e-mail e senha). A conta guarda o código do paciente:
// entrar num celular novo traz o código de volta. Os exames não ficam na conta.

/** Endereço que o e-mail abre no app (precisa estar nas Redirect URLs do Supabase). */
export const LINK_NOVA_SENHA = Linking.createURL('nova-senha');
export const LINK_CONFIRMADO = Linking.createURL('entrar');

const MENSAGENS: [RegExp, string][] = [
  [/invalid login credentials/i, 'E-mail ou senha incorretos.'],
  [/email not confirmed/i, 'Confirme seu e-mail: abra o link que enviamos e tente de novo.'],
  [/already registered|already been registered/i, 'Já existe uma conta com este e-mail. Use "Entrar".'],
  [/password should be at least|weak password/i, 'Senha fraca: use pelo menos 8 caracteres, com letras e números.'],
  [/rate limit|too many/i, 'Muitas tentativas. Espere alguns minutos e tente de novo.'],
  [/same password|different from the old/i, 'A nova senha precisa ser diferente da anterior.'],
  [/signups? not allowed|signup is disabled/i, 'O cadastro está fechado no momento. Tente mais tarde.'],
  [/network|fetch/i, 'Sem conexão. Confira a internet e tente de novo.'],
];

function traduzir(erro: { message?: string } | null | undefined, padrao: string): Error {
  const texto = erro?.message ?? '';
  const achado = MENSAGENS.find(([padraoIngles]) => padraoIngles.test(texto));
  return new Error(achado ? achado[1] : padrao);
}

export function emailValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/** Mesma regra para criar conta e trocar senha. Devolve o problema, ou null se a senha serve. */
export function problemaDaSenha(senha: string): string | null {
  if (senha.length < 8) return 'Use pelo menos 8 caracteres.';
  if (!/[A-Za-z]/.test(senha) || !/[0-9]/.test(senha)) return 'Misture letras e números.';
  return null;
}

export async function entrar(email: string, senha: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
  if (error) throw traduzir(error, 'Não foi possível entrar agora. Tente de novo.');
}

/**
 * Cria a conta. Devolve true se a conta já entrou; false se falta confirmar o e-mail.
 *
 * `versaoDoAviso` é a versão do aviso de privacidade que a pessoa marcou que leu e aceitou. Fica nos
 * dados do login (`raw_user_meta_data`), ao lado do `created_at` que o servidor carimba. É um
 * registro simples: a própria pessoa consegue editar esses dados e a hora vem do celular. Para valor
 * de prova, o passo seguinte é gravar o aceite numa tabela do banco, com a hora do servidor.
 */
export async function criarConta(email: string, senha: string, versaoDoAviso: string): Promise<boolean> {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password: senha,
    options: {
      emailRedirectTo: LINK_CONFIRMADO,
      data: { aviso_privacidade: versaoDoAviso, consentiu_em: new Date().toISOString() },
    },
  });
  if (error) throw traduzir(error, 'Não foi possível criar a conta agora. Tente de novo.');
  return Boolean(data.session);
}

export async function pedirNovaSenha(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: LINK_NOVA_SENHA });
  if (error) throw traduzir(error, 'Não foi possível enviar o e-mail agora. Tente de novo.');
}

/** Troca o código do link do e-mail por um login (só funciona no celular que pediu o e-mail). */
export async function entrarPeloLink(codigoDoLink: string): Promise<void> {
  const { error } = await supabase.auth.exchangeCodeForSession(codigoDoLink);
  if (error) {
    throw new Error('Este link não vale mais ou foi aberto em outro celular. Peça um novo no celular em que vai usar o app.');
  }
}

export async function trocarSenha(nova: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password: nova });
  if (error) throw traduzir(error, 'Não foi possível trocar a senha agora. Tente de novo.');
}

/** Sai e invalida o login também no servidor. Lança erro se não deu (ex.: sem internet). */
export async function sair(): Promise<void> {
  const { error } = await supabase.auth.signOut({ scope: 'global' });
  if (!error) return;
  const local = await supabase.auth.signOut({ scope: 'local' });
  if (local.error) throw new Error('Sem conexão: não foi possível sair agora. Tente de novo com internet.');
}

/**
 * Liga o código deste celular à conta. Se a conta já tem código (celular novo), devolve o da conta.
 * Devolve null quando o código deste celular não pode ser usado (é de outra conta ou foi aposentado):
 * quem chama gera um código novo e tenta de novo.
 */
export async function vincularCodigo(codigoLocal: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('vincular_codigo', { p_codigo: codigoLocal });
  if (error) {
    if (/codigo_ja_vinculado|codigo_invalido/.test(error.message)) return null;
    if (/conta_de_laboratorio/.test(error.message)) {
      throw new Error('Esta é uma conta de laboratório. Use o portal do laboratório no computador.');
    }
    throw new Error('Não foi possível ligar seu código à conta agora. Confira a internet e tente de novo.');
  }
  if (typeof data !== 'string') throw new Error('Resposta inválida do servidor.');
  return data;
}

/** Apaga tudo do paciente no servidor e o login. Os exames no celular e no Drive ficam. */
export async function apagarConta(): Promise<void> {
  await chamarApi('/api/conta/apagar');
  await sair();
}
