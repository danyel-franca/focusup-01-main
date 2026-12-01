import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, definirUsuario } from '../src/api/focusup';
import { ApiError } from '../src/api/erros';
import { esquecerCache } from '../src/local/banco';
import { bonusConstancia, calcularSequencia, conquistasMerecidas, inicioDaSemana, nivel, semana } from '../src/local/regras';
import { sha256 } from '../src/local/sha256';

/** Data e hora "agora" controladas nos testes. */
function relogio(iso: string) {
  jest.setSystemTime(new Date(iso));
}

async function entrarComo(nome: string, email: string) {
  const r = await api.cadastrar(nome, email, 'senha1234');
  definirUsuario(r.usuario.id);
  return r.usuario.id;
}

/** Inicia e conclui uma sessão de 25 min no dia/hora indicado. */
async function sessaoConcluida(iso: string) {
  relogio(iso);
  const s = await api.iniciarSessao(25);
  relogio(new Date(Date.parse(iso) + 25 * 60_000).toISOString());
  return api.concluirSessao(s.id);
}

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  relogio('2026-06-10T12:00:00');
  await AsyncStorage.clear();
  esquecerCache();
  definirUsuario(null);
});

afterEach(() => jest.useRealTimers());

describe('regras', () => {
  it('nível: 125 × n × (n − 1) pontos', () => {
    expect([0, 249, 250, 750, 2500].map((p) => nivel(p).nivel)).toEqual([1, 1, 2, 3, 5]);
    expect(nivel(300)).toEqual({ nivel: 2, pontos: 300, base: 250, proximo: 750 });
  });

  it('bônus de 100 só na primeira sessão do dia em múltiplos de 7', () => {
    expect(bonusConstancia(7, true)).toBe(100);
    expect(bonusConstancia(14, true)).toBe(100);
    expect(bonusConstancia(7, false)).toBe(0);
    expect(bonusConstancia(6, true)).toBe(0);
  });

  it('sequência termina hoje ou ontem e guarda a melhor', () => {
    expect(calcularSequencia(['2026-06-08', '2026-06-09'], '2026-06-10')).toEqual({ atual: 2, melhor: 2 });
    expect(calcularSequencia(['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-10'], '2026-06-10')).toEqual({ atual: 1, melhor: 3 });
    expect(calcularSequencia(['2026-06-07'], '2026-06-10')).toEqual({ atual: 0, melhor: 1 });
  });

  it('semana vai de domingo a sábado', () => {
    expect(inicioDaSemana('2026-06-10')).toBe('2026-06-07');
    expect(semana(['2026-06-07', '2026-06-10'], '2026-06-10')).toEqual([true, false, false, true, false, false, false]);
  });

  it('conquistas merecidas', () => {
    expect(conquistasMerecidas({ sessoesConcluidas: 1, sequenciaAtual: 3, algumaMetaCumprida: true, minutosTotais: 600, nivel: 5 })).toEqual([
      'PRIMEIRA_SESSAO', 'SEQUENCIA_3', 'META_CUMPRIDA', 'DEZ_HORAS', 'NIVEL_5',
    ]);
  });

  it('sha256 confere com o valor padrão', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('contas', () => {
  it('cadastra, entra e não guarda a senha em texto', async () => {
    const r = await api.cadastrar('Lucas Meirelles', 'Lucas@Email.com ', 'senha1234');
    expect(r.usuario).toMatchObject({ apelido: 'Lucas', email: 'lucas@email.com', pontos: 0, nivel: { nivel: 1 } });
    expect(await AsyncStorage.getItem('focusup.banco.v1')).not.toContain('senha1234');
    const login = await api.entrar('LUCAS@email.com', 'senha1234');
    expect(login.usuario.id).toBe(r.usuario.id);
  });

  it('recusa e-mail repetido e senha errada', async () => {
    await api.cadastrar('Ana', 'ana@email.com', 'senha1234');
    await expect(api.cadastrar('Ana 2', 'ANA@email.com', 'senha1234')).rejects.toEqual(new ApiError(409, 'Já existe uma conta com este e-mail'));
    await expect(api.entrar('ana@email.com', 'errada123')).rejects.toEqual(new ApiError(401, 'E-mail ou senha incorretos'));
    await expect(api.cadastrar('Bia', 'bia@email.com', 'curta')).rejects.toBeInstanceOf(ApiError);
  });

  it('os dados continuam lá depois de fechar o app', async () => {
    const id = await entrarComo('Ana', 'ana@email.com');
    await api.criarMeta('DIARIA', 30);
    esquecerCache(); // simula reabrir o app
    expect(await api.contaExiste(id)).toBe(true);
    expect(await api.metas()).toHaveLength(1);
  });

  it('sem login, as telas recebem 401', async () => {
    await expect(api.inicio()).rejects.toMatchObject({ status: 401 });
  });

  it('edita o perfil e a foto', async () => {
    await entrarComo('Ana Souza', 'ana@email.com');
    const p = await api.atualizarPerfil({ apelido: ' Aninha ', idade: 15, serie: '1º ano', foto: 'data:image/png;base64,AAA' });
    expect(p).toMatchObject({ apelido: 'Aninha', idade: 15, serie: '1º ano', foto: 'data:image/png;base64,AAA' });
    expect((await api.atualizarPerfil({ apelido: 'Aninha', idade: null, serie: null, foto: '' })).foto).toBeNull();
    await expect(api.atualizarPerfil({ apelido: 'A', idade: 40, serie: null })).rejects.toMatchObject({ status: 400 });
    await expect(api.atualizarPerfil({ apelido: 'A', idade: null, serie: null, foto: 'http://x' })).rejects.toMatchObject({ status: 400 });
  });
});

describe('metas', () => {
  it('cria, impede duplicada, edita e exclui', async () => {
    await entrarComo('Ana', 'ana@email.com');
    const m = await api.criarMeta('DIARIA', 50);
    await expect(api.criarMeta('DIARIA', 30)).rejects.toMatchObject({ status: 409 });
    await expect(api.criarMeta('SEMANAL', 2)).rejects.toMatchObject({ status: 400 });
    expect((await api.atualizarMeta(m.id, 'SEMANAL', 300)).tipo).toBe('SEMANAL');
    await api.excluirMeta(m.id);
    expect(await api.metas()).toEqual([]);
    await expect(api.excluirMeta(m.id)).rejects.toMatchObject({ status: 404 });
  });

  it('conta os minutos do dia e da semana', async () => {
    await entrarComo('Ana', 'ana@email.com');
    await api.criarMeta('DIARIA', 50);
    await api.criarMeta('SEMANAL', 60);
    await sessaoConcluida('2026-06-08T10:00:00'); // segunda
    await sessaoConcluida('2026-06-10T10:00:00'); // quarta
    const [diaria, semanal] = await api.metas();
    expect(diaria).toMatchObject({ tipo: 'DIARIA', minutosFeitos: 25, cumprida: false });
    expect(semanal).toMatchObject({ tipo: 'SEMANAL', minutosFeitos: 50, cumprida: false });
  });
});

describe('sessões', () => {
  it('só aceita durações permitidas', async () => {
    await entrarComo('Ana', 'ana@email.com');
    await expect(api.iniciarSessao(20)).rejects.toMatchObject({ status: 400 });
  });

  it('não conclui antes do tempo, mas aceita 10 s de folga', async () => {
    await entrarComo('Ana', 'ana@email.com');
    relogio('2026-06-10T10:00:00');
    const s = await api.iniciarSessao(25);
    relogio('2026-06-10T10:24:00');
    await expect(api.concluirSessao(s.id)).rejects.toEqual(new ApiError(400, 'A sessão ainda não terminou'));
    relogio('2026-06-10T10:24:51');
    const r = await api.concluirSessao(s.id);
    expect(r).toMatchObject({ pontosGanhos: 25, bonusConstancia: 0, sequencia: { atual: 1 } });
    expect(r.novasConquistas.map((c) => c.codigo)).toEqual(['PRIMEIRA_SESSAO']);
    await expect(api.concluirSessao(s.id)).rejects.toMatchObject({ status: 409 });
  });

  it('encerrar antes do fim não dá pontos nem aparece no histórico', async () => {
    await entrarComo('Ana', 'ana@email.com');
    const s = await api.iniciarSessao(15);
    await api.encerrarSessao(s.id);
    expect(await api.historico()).toEqual([]);
    expect((await api.perfil()).pontos).toBe(0);
  });

  it('7 dias seguidos dão bônus de 100 e as conquistas de sequência', async () => {
    await entrarComo('Ana', 'ana@email.com');
    let r;
    for (let d = 1; d <= 7; d++) r = await sessaoConcluida(`2026-06-0${d}T10:00:00`);
    expect(r!.bonusConstancia).toBe(100);
    expect(r!.sequencia.atual).toBe(7);
    expect(r!.novasConquistas.map((c) => c.codigo)).toEqual(['SEQUENCIA_7']);
    relogio('2026-06-07T20:00:00');
    const p = await api.perfil();
    expect(p.pontos).toBe(7 * 25 + 100);
    expect(p.nivel.nivel).toBe(2);
    const c = await api.conquistas();
    expect(c.conquistas.filter((x) => x.conquistada).map((x) => x.codigo)).toEqual(['PRIMEIRA_SESSAO', 'SEQUENCIA_3', 'SEQUENCIA_7']);
  });

  it('início, histórico e estatísticas', async () => {
    await entrarComo('Ana', 'ana@email.com');
    await api.criarMeta('DIARIA', 25);
    await sessaoConcluida('2026-06-09T10:00:00');
    await sessaoConcluida('2026-06-10T10:00:00');
    await sessaoConcluida('2026-06-10T14:00:00');
    const inicio = await api.inicio();
    expect(inicio.ultimasSessoes.map((s) => s.dia)).toEqual(['2026-06-10', '2026-06-10', '2026-06-09']);
    expect(inicio.metaHoje).toMatchObject({ minutosFeitos: 50, cumprida: true });
    const e = await api.estatisticas('SEMANA');
    expect(e).toMatchObject({ totalMinutos: 75, totalSessoes: 3, metaDiariaMinutos: 25 });
    expect(e.dias).toHaveLength(7);
    expect(e.dias.slice(-2)).toEqual([{ data: '2026-06-09', minutos: 25 }, { data: '2026-06-10', minutos: 50 }]);
    expect((await api.estatisticas('MES')).dias).toHaveLength(30);
  });
});

describe('amigos e ranking', () => {
  it('busca, adiciona nos dois sentidos e ordena por pontos', async () => {
    const ana = await entrarComo('Ana', 'ana@email.com');
    await sessaoConcluida('2026-06-10T10:00:00');
    const bia = await entrarComo('Bia', 'bia@email.com');

    expect(await api.buscarUsuarios('a')).toEqual([]);
    const achados = await api.buscarUsuarios('an');
    expect(achados).toEqual([{ id: ana, apelido: 'Ana', foto: null, nivel: 1, jaAmigo: false }]);
    await api.adicionarAmigo(ana);
    await expect(api.adicionarAmigo(ana)).rejects.toMatchObject({ status: 409 });
    await expect(api.adicionarAmigo(bia)).rejects.toMatchObject({ status: 400 });

    const ranking = await api.ranking();
    expect(ranking.map((r) => [r.posicao, r.apelido, r.voce])).toEqual([[1, 'Ana', false], [2, 'Bia', true]]);
    definirUsuario(ana);
    expect((await api.ranking()).map((r) => r.apelido)).toEqual(['Ana', 'Bia']);
  });
});
