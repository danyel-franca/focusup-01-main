import { validarApelido, validarEmail, validarIdade, validarNome, validarSenha } from '../domain/validation';
import { alterar, ler, lerFoto, novoId, salvarFoto, type Banco, type MetaLocal, type SessaoLocal, type UsuarioLocal } from '../local/banco';
import {
  bonusConstancia,
  calcularSequencia,
  CONQUISTAS,
  conquistasMerecidas,
  dataLocal,
  DURACOES_PERMITIDAS,
  indiceDoDia,
  inicioDaSemana,
  nivel,
  PONTOS_POR_SESSAO,
  semana,
  somarDias,
  TOLERANCIA_SEGUNDOS,
} from '../local/regras';
import { sha256 } from '../local/sha256';
import { ApiError } from './erros';
import type {
  AuthResposta,
  Conquista,
  Conquistas,
  Estatisticas,
  Inicio,
  ItemRanking,
  Meta,
  Perfil,
  ResultadoSessao,
  Sessao,
  Sequencia,
  TipoMeta,
  UsuarioBusca,
} from './types';

/**
 * Tudo o que o app faz com os dados: contas, perfil, metas, sessões, progresso e amigos.
 * Funciona sem internet e sem servidor: os dados ficam salvos no próprio aparelho (ver local/banco.ts).
 */

let usuarioAtual: number | null = null;

/** O AuthContext informa aqui quem está logado. */
export function definirUsuario(id: number | null) {
  usuarioAtual = id;
}

// ---------- auxiliares ----------

const hoje = () => dataLocal(new Date());
const agora = () => new Date().toISOString();

function validar(mensagem: string | null) {
  if (mensagem) throw new ApiError(400, mensagem);
}

function eu(): number {
  if (usuarioAtual === null) throw new ApiError(401, 'Entre na sua conta de novo.');
  return usuarioAtual;
}

function usuario(b: Banco, id: number): UsuarioLocal {
  const u = b.usuarios.find((x) => x.id === id);
  if (!u) throw new ApiError(404, 'Usuário não encontrado');
  return u;
}

function concluidas(b: Banco, usuarioId: number): SessaoLocal[] {
  return b.sessoes.filter((s) => s.usuarioId === usuarioId && s.status === 'CONCLUIDA');
}

function diasComFoco(b: Banco, usuarioId: number): string[] {
  return [...new Set(concluidas(b, usuarioId).map((s) => s.dia!))];
}

function sequencia(b: Banco, usuarioId: number): Sequencia {
  const dias = diasComFoco(b, usuarioId);
  const h = hoje();
  const r = calcularSequencia(dias, h);
  return { atual: r.atual, melhor: r.melhor, semana: semana(dias, h), hoje: indiceDoDia(h) };
}

function minutosEntre(b: Banco, usuarioId: number, de: string, ate: string): number {
  return concluidas(b, usuarioId)
    .filter((s) => s.dia! >= de && s.dia! <= ate)
    .reduce((t, s) => t + s.duracaoMinutos, 0);
}

function progressoDaMeta(b: Banco, m: MetaLocal): Meta {
  const h = hoje();
  const de = m.tipo === 'DIARIA' ? h : inicioDaSemana(h);
  const feitos = minutosEntre(b, m.usuarioId, de, h);
  return { id: m.id, tipo: m.tipo, minutosAlvo: m.minutosAlvo, minutosFeitos: feitos, cumprida: feitos >= m.minutosAlvo };
}

/** Diária primeiro, depois semanal. */
function metasDo(b: Banco, usuarioId: number): MetaLocal[] {
  return b.metas.filter((m) => m.usuarioId === usuarioId).sort((x, y) => x.tipo.localeCompare(y.tipo));
}

function metaDeHoje(b: Banco, usuarioId: number): Meta | null {
  const m = metasDo(b, usuarioId)[0];
  return m ? progressoDaMeta(b, m) : null;
}

function paraSessao({ usuarioId: _, ...s }: SessaoLocal): Sessao {
  return s;
}

/** Concluídas, da mais recente para a mais antiga. */
function historicoDo(b: Banco, usuarioId: number, limite: number): Sessao[] {
  return concluidas(b, usuarioId)
    .sort((x, y) => (y.fim ?? '').localeCompare(x.fim ?? '') || y.id - x.id)
    .slice(0, limite)
    .map(paraSessao);
}

function conquista(codigo: string, conquistadaEm: string | null): Conquista {
  const c = CONQUISTAS.find((x) => x.codigo === codigo)!;
  return { ...c, conquistada: conquistadaEm !== null, conquistadaEm };
}

function nomeDoTipo(tipo: TipoMeta) {
  return tipo === 'DIARIA' ? 'diária' : 'semanal';
}

function validarMinutosMeta(minutos: number) {
  if (!Number.isInteger(minutos) || minutos < 5) throw new ApiError(400, 'A meta mínima é de 5 minutos');
  if (minutos > 10_080) throw new ApiError(400, 'Meta grande demais');
}

function sessaoEmAndamento(b: Banco, usuarioId: number, id: number): SessaoLocal {
  const s = b.sessoes.find((x) => x.id === id && x.usuarioId === usuarioId);
  if (!s) throw new ApiError(404, 'Sessão não encontrada');
  if (s.status !== 'EM_ANDAMENTO') throw new ApiError(409, 'Esta sessão já foi finalizada');
  return s;
}

function gerarSal(): string {
  return Array.from({ length: 16 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0')).join('');
}

async function perfilDe(usuarioId: number): Promise<Perfil> {
  const p = await ler((b) => {
    const u = usuario(b, usuarioId);
    return {
      id: u.id,
      nome: u.nome,
      email: u.email,
      apelido: u.apelido,
      idade: u.idade,
      serie: u.serie,
      pontos: u.pontos,
      nivel: nivel(u.pontos),
      sequenciaAtual: sequencia(b, u.id).atual,
    };
  });
  return { ...p, foto: await lerFoto(usuarioId) };
}

// ---------- operações usadas pelas telas ----------

export const api = {
  /** Cadastro (RF01). O "token" é o id da conta, guardado no aparelho para manter o login. */
  async cadastrar(nome: string, email: string, senha: string): Promise<AuthResposta> {
    validar(validarNome(nome) ?? validarEmail(email) ?? validarSenha(senha));
    const id = await alterar((b) => {
      const e = email.trim().toLowerCase();
      if (b.usuarios.some((u) => u.email === e)) throw new ApiError(409, 'Já existe uma conta com este e-mail');
      const n = nome.trim();
      const sal = gerarSal();
      const u: UsuarioLocal = {
        id: novoId(b),
        nome: n,
        email: e,
        sal,
        senhaHash: sha256(sal + senha),
        apelido: n.split(/\s+/)[0].slice(0, 40),
        idade: null,
        serie: null,
        pontos: 0,
        criadoEm: agora(),
      };
      b.usuarios.push(u);
      return u.id;
    });
    return { token: String(id), usuario: await perfilDe(id) };
  },

  async entrar(email: string, senha: string): Promise<AuthResposta> {
    const id = await ler((b) => {
      const u = b.usuarios.find((x) => x.email === email.trim().toLowerCase());
      if (!u || u.senhaHash !== sha256(u.sal + senha)) throw new ApiError(401, 'E-mail ou senha incorretos');
      return u.id;
    });
    return { token: String(id), usuario: await perfilDe(id) };
  },

  /** Confere se a conta guardada no aparelho ainda existe. */
  async contaExiste(id: number): Promise<boolean> {
    return ler((b) => b.usuarios.some((u) => u.id === id));
  },

  /** Perfil (RF02). */
  async perfil(): Promise<Perfil> {
    return perfilDe(eu());
  },

  async atualizarPerfil(dados: { apelido: string; idade: number | null; serie: string | null; foto?: string | null }): Promise<Perfil> {
    const id = eu();
    validar(validarApelido(dados.apelido) ?? validarIdade(dados.idade === null ? '' : String(dados.idade)));
    const serie = dados.serie?.trim() || null;
    if (serie && serie.length > 40) throw new ApiError(400, 'A série pode ter até 40 caracteres');
    if (dados.foto) {
      if (!dados.foto.startsWith('data:image/')) throw new ApiError(400, 'Formato de foto inválido');
      if (dados.foto.length > 2_000_000) throw new ApiError(400, 'Foto grande demais. Escolha uma imagem menor.');
    }
    await alterar((b) => {
      const u = usuario(b, id);
      u.apelido = dados.apelido.trim();
      u.idade = dados.idade;
      u.serie = serie;
    });
    if (dados.foto !== undefined && dados.foto !== null) await salvarFoto(id, dados.foto || null);
    return perfilDe(id);
  },

  /** Tela de Início. */
  async inicio(): Promise<Inicio> {
    const id = eu();
    const r = await ler((b) => {
      const u = usuario(b, id);
      return {
        apelido: u.apelido,
        nivel: nivel(u.pontos),
        sequencia: sequencia(b, id),
        metaHoje: metaDeHoje(b, id),
        ultimasSessoes: historicoDo(b, id, 3),
      };
    });
    return { ...r, foto: await lerFoto(id) };
  },

  /** Metas (RF03). */
  async metas(): Promise<Meta[]> {
    const id = eu();
    return ler((b) => metasDo(b, id).map((m) => progressoDaMeta(b, m)));
  },

  async criarMeta(tipo: TipoMeta, minutosAlvo: number): Promise<Meta> {
    const id = eu();
    validarMinutosMeta(minutosAlvo);
    return alterar((b) => {
      if (b.metas.some((m) => m.usuarioId === id && m.tipo === tipo)) {
        throw new ApiError(409, `Você já tem uma meta ${nomeDoTipo(tipo)}. Edite a que existe.`);
      }
      const m: MetaLocal = { id: novoId(b), usuarioId: id, tipo, minutosAlvo, criadaEm: agora() };
      b.metas.push(m);
      return progressoDaMeta(b, m);
    });
  },

  async atualizarMeta(metaId: number, tipo: TipoMeta, minutosAlvo: number): Promise<Meta> {
    const id = eu();
    validarMinutosMeta(minutosAlvo);
    return alterar((b) => {
      const m = b.metas.find((x) => x.id === metaId && x.usuarioId === id);
      if (!m) throw new ApiError(404, 'Meta não encontrada');
      if (m.tipo !== tipo && b.metas.some((x) => x.usuarioId === id && x.tipo === tipo)) {
        throw new ApiError(409, `Você já tem uma meta ${nomeDoTipo(tipo)}.`);
      }
      m.tipo = tipo;
      m.minutosAlvo = minutosAlvo;
      return progressoDaMeta(b, m);
    });
  },

  async excluirMeta(metaId: number): Promise<void> {
    const id = eu();
    return alterar((b) => {
      const i = b.metas.findIndex((x) => x.id === metaId && x.usuarioId === id);
      if (i < 0) throw new ApiError(404, 'Meta não encontrada');
      b.metas.splice(i, 1);
    });
  },

  /** Sessões de foco (RF04) e pontos (RF05). */
  async iniciarSessao(duracaoMinutos: number): Promise<Sessao> {
    const id = eu();
    if (!DURACOES_PERMITIDAS.includes(duracaoMinutos)) throw new ApiError(400, 'Escolha 15, 25, 45 ou 60 minutos');
    return alterar((b) => {
      usuario(b, id);
      const s: SessaoLocal = {
        id: novoId(b),
        usuarioId: id,
        duracaoMinutos,
        status: 'EM_ANDAMENTO',
        inicio: agora(),
        fim: null,
        dia: null,
        pontos: 0,
      };
      b.sessoes.push(s);
      return paraSessao(s);
    });
  },

  async concluirSessao(sessaoId: number): Promise<ResultadoSessao> {
    const id = eu();
    return alterar((b) => {
      const s = sessaoEmAndamento(b, id, sessaoId);
      const agoraMs = Date.now();
      const decorrido = (agoraMs - Date.parse(s.inicio)) / 1000;
      if (decorrido + TOLERANCIA_SEGUNDOS < s.duracaoMinutos * 60) throw new ApiError(400, 'A sessão ainda não terminou');

      const u = usuario(b, id);
      const h = hoje();
      const primeiraDoDia = !concluidas(b, id).some((x) => x.dia === h);
      const nivelAntes = nivel(u.pontos).nivel;

      s.status = 'CONCLUIDA';
      s.fim = new Date(agoraMs).toISOString();
      s.dia = h;
      s.pontos = PONTOS_POR_SESSAO;

      const seq = sequencia(b, id);
      const bonus = bonusConstancia(seq.atual, primeiraDoDia);
      u.pontos += PONTOS_POR_SESSAO + bonus;

      const lista = concluidas(b, id);
      const ja = new Set(b.conquistas.filter((c) => c.usuarioId === id).map((c) => c.codigo));
      const novas = conquistasMerecidas({
        sessoesConcluidas: lista.length,
        sequenciaAtual: seq.atual,
        algumaMetaCumprida: metasDo(b, id).some((m) => progressoDaMeta(b, m).cumprida),
        minutosTotais: lista.reduce((t, x) => t + x.duracaoMinutos, 0),
        nivel: nivel(u.pontos).nivel,
      }).filter((c) => !ja.has(c));
      const quando = s.fim;
      novas.forEach((codigo) => b.conquistas.push({ usuarioId: id, codigo, conquistadaEm: quando }));

      const n = nivel(u.pontos);
      return {
        sessao: paraSessao(s),
        pontosGanhos: PONTOS_POR_SESSAO,
        bonusConstancia: bonus,
        nivel: n,
        subiuDeNivel: n.nivel > nivelAntes,
        sequencia: seq,
        metaHoje: metaDeHoje(b, id),
        novasConquistas: novas.map((c) => conquista(c, quando)),
      };
    });
  },

  /** Encerrar antes do fim: não gera pontos. */
  async encerrarSessao(sessaoId: number): Promise<void> {
    const id = eu();
    return alterar((b) => {
      const s = sessaoEmAndamento(b, id, sessaoId);
      s.status = 'ENCERRADA';
      s.fim = agora();
      s.pontos = 0;
    });
  },

  async historico(limite = 100): Promise<Sessao[]> {
    const id = eu();
    return ler((b) => historicoDo(b, id, Math.max(1, Math.min(limite, 200))));
  },

  /** Estatísticas (RF07): SEMANA = últimos 7 dias; MES = últimos 30 dias, terminando hoje. */
  async estatisticas(periodo: 'SEMANA' | 'MES'): Promise<Estatisticas> {
    const id = eu();
    return ler((b) => {
      const ate = hoje();
      const de = somarDias(ate, -((periodo === 'MES' ? 30 : 7) - 1));
      const lista = concluidas(b, id).filter((s) => s.dia! >= de && s.dia! <= ate);
      const porDia = new Map<string, number>();
      lista.forEach((s) => porDia.set(s.dia!, (porDia.get(s.dia!) ?? 0) + s.duracaoMinutos));
      const dias: { data: string; minutos: number }[] = [];
      for (let d = de; d <= ate; d = somarDias(d, 1)) dias.push({ data: d, minutos: porDia.get(d) ?? 0 });
      const diaria = b.metas.find((m) => m.usuarioId === id && m.tipo === 'DIARIA');
      return {
        periodo,
        totalMinutos: lista.reduce((t, s) => t + s.duracaoMinutos, 0),
        totalSessoes: lista.length,
        metaDiariaMinutos: diaria ? diaria.minutosAlvo : null,
        dias,
      };
    });
  },

  /** Conquistas (RF06). */
  async conquistas(): Promise<Conquistas> {
    const id = eu();
    return ler((b) => {
      const u = usuario(b, id);
      const obtidas = new Map(b.conquistas.filter((c) => c.usuarioId === id).map((c) => [c.codigo, c.conquistadaEm]));
      return {
        nivel: nivel(u.pontos),
        sequencia: sequencia(b, id),
        conquistas: CONQUISTAS.map((c) => conquista(c.codigo, obtidas.get(c.codigo) ?? null)),
      };
    });
  },

  /** Ranking com os amigos (RF08): por pontos; empate desempata pela sequência. Amigos são contas deste aparelho. */
  async ranking(): Promise<ItemRanking[]> {
    const id = eu();
    const linhas = await ler((b) => {
      const ids = [id, ...b.amizades.filter((a) => a.usuarioId === id).map((a) => a.amigoId)];
      return ids
        .map((uid) => ({ u: usuario(b, uid), seq: sequencia(b, uid).atual }))
        .sort(
          (x, y) =>
            y.u.pontos - x.u.pontos || y.seq - x.seq || x.u.apelido.localeCompare(y.u.apelido, 'pt-BR', { sensitivity: 'base' }),
        );
    });
    return Promise.all(
      linhas.map(async ({ u, seq }, i) => ({
        posicao: i + 1,
        usuarioId: u.id,
        apelido: u.apelido,
        foto: await lerFoto(u.id),
        pontos: u.pontos,
        nivel: nivel(u.pontos).nivel,
        sequencia: seq,
        voce: u.id === id,
      })),
    );
  },

  async buscarUsuarios(q: string): Promise<UsuarioBusca[]> {
    const id = eu();
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const achados = await ler((b) => {
      const amigos = new Set(b.amizades.filter((a) => a.usuarioId === id).map((a) => a.amigoId));
      return b.usuarios
        .filter((u) => u.id !== id && (u.apelido.toLowerCase().includes(t) || u.email === t))
        .slice(0, 20)
        .map((u) => ({ id: u.id, apelido: u.apelido, nivel: nivel(u.pontos).nivel, jaAmigo: amigos.has(u.id) }));
    });
    return Promise.all(achados.map(async (u) => ({ ...u, foto: await lerFoto(u.id) })));
  },

  /** Adiciona nos dois sentidos, sem precisar de aceite. */
  async adicionarAmigo(amigoId: number): Promise<void> {
    const id = eu();
    return alterar((b) => {
      if (id === amigoId) throw new ApiError(400, 'Você não pode adicionar a si mesmo');
      usuario(b, id);
      usuario(b, amigoId);
      const existe = (de: number, para: number) => b.amizades.some((a) => a.usuarioId === de && a.amigoId === para);
      if (existe(id, amigoId)) throw new ApiError(409, 'Vocês já são amigos');
      const quando = agora();
      b.amizades.push({ usuarioId: id, amigoId, criadaEm: quando });
      if (!existe(amigoId, id)) b.amizades.push({ usuarioId: amigoId, amigoId: id, criadaEm: quando });
    });
  },
};
