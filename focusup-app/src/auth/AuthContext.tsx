import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, definirUsuario } from '../api/focusup';
import { armazenamento } from './storage';

type Auth = {
  carregando: boolean;
  logado: boolean;
  entrar: (email: string, senha: string) => Promise<void>;
  cadastrar: (nome: string, email: string, senha: string) => Promise<void>;
  sair: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

/** Login, cadastro e logout (RF01). Com login ativo, o app abre direto em Início. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [usuarioId, setUsuarioId] = useState<number | null>(null);
  const [carregando, setCarregando] = useState(true);

  const aplicar = useCallback(async (id: number | null) => {
    definirUsuario(id);
    setUsuarioId(id);
    if (id !== null) await armazenamento.salvar(String(id));
    else await armazenamento.apagar();
  }, []);

  useEffect(() => {
    (async () => {
      const salvo = Number(await armazenamento.ler());
      const valido = Number.isInteger(salvo) && salvo > 0 && (await api.contaExiste(salvo));
      definirUsuario(valido ? salvo : null);
      setUsuarioId(valido ? salvo : null);
    })()
      .catch(() => undefined)
      .finally(() => setCarregando(false));
  }, []);

  const valor = useMemo<Auth>(
    () => ({
      carregando,
      logado: usuarioId !== null,
      entrar: async (email, senha) => {
        const r = await api.entrar(email.trim(), senha);
        await aplicar(r.usuario.id);
      },
      cadastrar: async (nome, email, senha) => {
        const r = await api.cadastrar(nome.trim(), email.trim(), senha);
        await aplicar(r.usuario.id);
      },
      sair: () => aplicar(null),
    }),
    [carregando, usuarioId, aplicar],
  );

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>');
  return ctx;
}
