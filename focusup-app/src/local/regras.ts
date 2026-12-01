import type { Conquista, Nivel } from '../api/types';
import { inicioDoNivel, nivelDosPontos } from '../domain/niveis';

/** Regras de pontos, sequência e conquistas (RF05 e RF06). */

export const PONTOS_POR_SESSAO = 25;
export const BONUS_SEMANA_SEGUIDA = 100;
export const DURACOES_PERMITIDAS = [15, 25, 45, 60];
/** Folga, em segundos, para aceitar a conclusão de uma sessão. */
export const TOLERANCIA_SEGUNDOS = 10;

export function nivel(pontos: number): Nivel {
  const n = nivelDosPontos(pontos);
  return { nivel: n, pontos, base: inicioDoNivel(n), proximo: inicioDoNivel(n + 1) };
}

/** Bônus na primeira sessão do dia em que a sequência chega a 7, 14, 21... dias. */
export function bonusConstancia(sequenciaAtual: number, primeiraSessaoDoDia: boolean): number {
  if (!primeiraSessaoDoDia || sequenciaAtual <= 0) return 0;
  return sequenciaAtual % 7 === 0 ? BONUS_SEMANA_SEGUIDA : 0;
}

// ---- Datas no formato AAAA-MM-DD, no fuso do celular ----

export function dataLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function somarDias(dia: string, dias: number): string {
  const [a, m, d] = dia.split('-').map(Number);
  return dataLocal(new Date(a, m - 1, d + dias));
}

/** 0 = domingo. */
export function indiceDoDia(dia: string): number {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(a, m - 1, d).getDay();
}

/** Domingo da semana do dia (a semana do app vai de domingo a sábado). */
export function inicioDaSemana(dia: string): string {
  return somarDias(dia, -indiceDoDia(dia));
}

/** Sequência atual (termina hoje ou ontem) e a melhor sequência já feita. */
export function calcularSequencia(diasComFoco: string[], hoje: string): { atual: number; melhor: number } {
  const dias = new Set(diasComFoco.filter((d) => d <= hoje));
  let atual = 0;
  let cursor = dias.has(hoje) ? hoje : somarDias(hoje, -1);
  while (dias.has(cursor)) {
    atual++;
    cursor = somarDias(cursor, -1);
  }
  let melhor = 0;
  let corrida = 0;
  let anterior: string | null = null;
  for (const dia of [...dias].sort()) {
    corrida = anterior !== null && somarDias(anterior, 1) === dia ? corrida + 1 : 1;
    melhor = Math.max(melhor, corrida);
    anterior = dia;
  }
  return { atual, melhor: Math.max(melhor, atual) };
}

/** Sete valores, de domingo a sábado da semana de hoje: true se houve foco no dia. */
export function semana(diasComFoco: string[], hoje: string): boolean[] {
  const dias = new Set(diasComFoco);
  const domingo = inicioDaSemana(hoje);
  return Array.from({ length: 7 }, (_, i) => dias.has(somarDias(domingo, i)));
}

// ---- Conquistas ----

type Catalogo = Omit<Conquista, 'conquistada' | 'conquistadaEm'>;

export const CONQUISTAS: Catalogo[] = [
  { codigo: 'PRIMEIRA_SESSAO', nome: 'Primeira sessão', descricao: 'Você concluiu sua primeira sessão de foco.', dica: 'Conclua uma sessão de foco', icone: 'foco', tom: 'foco' },
  { codigo: 'SEQUENCIA_3', nome: '3 dias seguidos', descricao: 'Três dias seguidos com foco.', dica: 'Foque 3 dias sem pular', icone: 'sequencia', tom: 'chama' },
  { codigo: 'SEQUENCIA_7', nome: '7 dias seguidos', descricao: 'Uma semana inteira de constância.', dica: 'Foque 7 dias sem pular', icone: 'sequencia', tom: 'chama' },
  { codigo: 'META_CUMPRIDA', nome: 'Meta cumprida', descricao: 'Você bateu uma meta de estudo.', dica: 'Cumpra uma meta diária ou semanal', icone: 'metas', tom: 'foco' },
  { codigo: 'DEZ_HORAS', nome: '10 horas de foco', descricao: 'Dez horas somadas de sessões.', dica: 'Some 10 horas de sessões', icone: 'foco', tom: 'pontos' },
  { codigo: 'NIVEL_5', nome: 'Nível 5', descricao: 'Você chegou ao nível 5.', dica: 'Chegue ao nível 5', icone: 'pontos', tom: 'palco' },
];

export interface Situacao {
  sessoesConcluidas: number;
  sequenciaAtual: number;
  algumaMetaCumprida: boolean;
  minutosTotais: number;
  nivel: number;
}

/** Códigos das conquistas que a situação já merece. */
export function conquistasMerecidas(s: Situacao): string[] {
  const r: string[] = [];
  if (s.sessoesConcluidas >= 1) r.push('PRIMEIRA_SESSAO');
  if (s.sequenciaAtual >= 3) r.push('SEQUENCIA_3');
  if (s.sequenciaAtual >= 7) r.push('SEQUENCIA_7');
  if (s.algumaMetaCumprida) r.push('META_CUMPRIDA');
  if (s.minutosTotais >= 600) r.push('DEZ_HORAS');
  if (s.nivel >= 5) r.push('NIVEL_5');
  return r;
}
