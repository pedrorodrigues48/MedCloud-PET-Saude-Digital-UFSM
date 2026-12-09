import type { Session } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

import { sair, vincularCodigo } from '../lib/conta';
import { gerarCodigoNovo, IdentidadePaciente, obterOuCriarCodigo, trocarCodigo } from '../lib/paciente';
import { supabase } from '../lib/supabase';

type EstadoConta = {
  /** Ainda lendo o login guardado. */
  iniciando: boolean;
  sessao: Session | null;
  email: string;
  /** Código do paciente já ligado à conta (null enquanto liga ou se deu erro). */
  identidade: IdentidadePaciente | null;
  erroAoLigar: string;
  tentarLigarDeNovo: () => void;
};

const Contexto = createContext<EstadoConta | null>(null);

/**
 * Liga o código deste celular à conta. Na primeira entrada, a conta fica com o código do celular
 * (quem já usava o app 2.0.0 não perde os exames que estão a caminho). Num celular novo, o celular
 * passa a usar o código da conta.
 */
async function ligarCodigo(): Promise<IdentidadePaciente> {
  const local = await obterOuCriarCodigo();
  let daConta = await vincularCodigo(local.codigo);
  if (daConta === null) {
    // O código deste celular é de outra conta ou foi aposentado: este celular ganha um novo.
    daConta = await vincularCodigo(await gerarCodigoNovo());
    if (daConta === null) throw new Error('Não foi possível ligar um código à sua conta. Tente de novo.');
  }
  if (daConta !== local.codigo) await trocarCodigo(daConta);
  return { codigo: daConta, idAntigo: local.idAntigo };
}

export function ProvedorConta({ children }: { children: React.ReactNode }) {
  const [iniciando, setIniciando] = useState(true);
  const [sessao, setSessao] = useState<Session | null>(null);
  const [identidade, setIdentidade] = useState<IdentidadePaciente | null>(null);
  const [erroAoLigar, setErroAoLigar] = useState('');
  const [tentativa, setTentativa] = useState(0);
  const usuario = sessao?.user.id ?? null;
  const usuarioRef = useRef<string | null>(null);

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => setSessao(data.session))
      .finally(() => setIniciando(false));
    const { data } = supabase.auth.onAuthStateChange((_evento, nova) => setSessao(nova));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    usuarioRef.current = usuario;
    setIdentidade(null);
    if (!usuario) return; // o erro fica visível na tela de entrada (ex.: conta de laboratório)
    setErroAoLigar('');
    ligarCodigo()
      .then((eu) => {
        if (usuarioRef.current === usuario) setIdentidade(eu);
      })
      .catch((erro: Error) => {
        if (usuarioRef.current !== usuario) return;
        setErroAoLigar(erro.message || 'Não foi possível preparar sua conta.');
        if (/laboratório/.test(erro.message)) sair();
      });
  }, [usuario, tentativa]);

  const tentarLigarDeNovo = useCallback(() => setTentativa((n) => n + 1), []);

  return (
    <Contexto.Provider
      value={{ iniciando, sessao, email: sessao?.user.email ?? '', identidade, erroAoLigar, tentarLigarDeNovo }}
    >
      {children}
    </Contexto.Provider>
  );
}

export function useConta(): EstadoConta {
  const estado = useContext(Contexto);
  if (!estado) throw new Error('useConta fora do ProvedorConta');
  return estado;
}
