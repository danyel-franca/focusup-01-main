import AsyncStorage from '@react-native-async-storage/async-storage';
import type { TipoMeta } from '../api/types';

/**
 * Banco de dados local do FocusUp, salvo no próprio aparelho (AsyncStorage; no navegador, localStorage).
 * Tudo fica num único registro JSON, exceto as fotos, que ficam em registros separados por serem grandes.
 */

export interface UsuarioLocal {
  id: number;
  nome: string;
  email: string;
  senhaHash: string;
  sal: string;
  apelido: string;
  idade: number | null;
  serie: string | null;
  pontos: number;
  criadoEm: string;
}

export interface MetaLocal {
  id: number;
  usuarioId: number;
  tipo: TipoMeta;
  minutosAlvo: number;
  criadaEm: string;
}

export interface SessaoLocal {
  id: number;
  usuarioId: number;
  duracaoMinutos: number;
  status: 'EM_ANDAMENTO' | 'CONCLUIDA' | 'ENCERRADA';
  inicio: string;
  fim: string | null;
  /** Dia (AAAA-MM-DD) em que a sessão foi concluída. */
  dia: string | null;
  pontos: number;
}

export interface Banco {
  versao: 1;
  proximoId: number;
  usuarios: UsuarioLocal[];
  metas: MetaLocal[];
  sessoes: SessaoLocal[];
  conquistas: { usuarioId: number; codigo: string; conquistadaEm: string }[];
  amizades: { usuarioId: number; amigoId: number; criadaEm: string }[];
}

const CHAVE = 'focusup.banco.v1';
const chaveFoto = (usuarioId: number) => `focusup.foto.${usuarioId}`;

let banco: Banco | null = null;
const fotos = new Map<number, string | null>();
/** Fila que faz cada operação esperar a anterior, para duas gravações nunca se atropelarem. */
let fila: Promise<unknown> = Promise.resolve();

function vazio(): Banco {
  return { versao: 1, proximoId: 1, usuarios: [], metas: [], sessoes: [], conquistas: [], amizades: [] };
}

async function carregar(): Promise<Banco> {
  if (!banco) {
    const salvo = await AsyncStorage.getItem(CHAVE);
    banco = salvo ? (JSON.parse(salvo) as Banco) : vazio();
  }
  return banco;
}

function enfileirar<T>(tarefa: () => Promise<T>): Promise<T> {
  const r = fila.then(tarefa, tarefa);
  fila = r.catch(() => undefined);
  return r;
}

/** Lê o banco sem alterar nada. */
export function ler<T>(consulta: (b: Banco) => T): Promise<T> {
  return enfileirar(async () => consulta(await carregar()));
}

/**
 * Altera o banco e salva. Se a alteração lançar um erro, nada é salvo
 * (ela trabalha numa cópia, que só substitui o original no fim).
 */
export function alterar<T>(alteracao: (b: Banco) => T): Promise<T> {
  return enfileirar(async () => {
    const copia = JSON.parse(JSON.stringify(await carregar())) as Banco;
    const resultado = alteracao(copia);
    await AsyncStorage.setItem(CHAVE, JSON.stringify(copia));
    banco = copia;
    return resultado;
  });
}

export function novoId(b: Banco): number {
  return b.proximoId++;
}

export async function lerFoto(usuarioId: number): Promise<string | null> {
  if (!fotos.has(usuarioId)) fotos.set(usuarioId, await AsyncStorage.getItem(chaveFoto(usuarioId)));
  return fotos.get(usuarioId) ?? null;
}

export async function salvarFoto(usuarioId: number, foto: string | null): Promise<void> {
  if (foto) await AsyncStorage.setItem(chaveFoto(usuarioId), foto);
  else await AsyncStorage.removeItem(chaveFoto(usuarioId));
  fotos.set(usuarioId, foto);
}

/** Só para os testes: esquece o que está em memória. */
export function esquecerCache(): void {
  banco = null;
  fotos.clear();
  fila = Promise.resolve();
}
