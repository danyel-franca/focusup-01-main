/** Regras de nível (RF05): o nível n começa em 125 × n × (n − 1) pontos (0, 250, 750, 1500...). */
export function inicioDoNivel(nivel: number): number {
  return 125 * nivel * (nivel - 1);
}

export function nivelDosPontos(pontos: number): number {
  let n = 1;
  while (inicioDoNivel(n + 1) <= pontos) n++;
  return n;
}

/** Fração (0 a 1) da barra entre o início do nível e o próximo. */
export function fracaoDoNivel(pontos: number, base: number, proximo: number): number {
  if (proximo <= base) return 1;
  return Math.min(1, Math.max(0, (pontos - base) / (proximo - base)));
}
