# FocusUp — código do projeto

App mobile que ajuda adolescentes a controlar o tempo de tela e focar nos estudos com gamificação, sem bloqueios.
Alunos: Lucas Meirelles, Emanuel Nunes e Danyel Franca.

```
focusup/
└── focusup-app/   App em React Native com Expo (TypeScript). Funciona sozinho: não precisa de servidor nem de banco.
```

Todos os dados (contas, metas, sessões, pontos, conquistas e amigos) ficam salvos no próprio aparelho,
com o AsyncStorage (no navegador, o `localStorage`). Funciona sem internet.

## 1. Como rodar

### Pré-requisitos
- Node.js 20 ou mais novo
- App **Expo Go** no celular (Android ou iOS), no mesmo Wi-Fi do computador

### Rodar o app
```bash
cd focusup-app
npm install
npm start
```
Leia o QR code com o Expo Go. Para abrir no navegador, aperte `w` no terminal (ou rode `npm run web`).

## 2. Testes

| Comando | O que cobre |
| --- | --- |
| `cd focusup-app && npm test` | Regras (nível, pontos, sequência, conquistas), contas, metas, sessões, estatísticas, amigos e ranking com o armazenamento local, além de formatação, validações, componentes e as telas de Login e Sessão ativa |
| `npm run typecheck` | Checagem de tipos do TypeScript |

Os testes simulam o tempo: uma sessão de 25 min e 7 dias seguidos rodam em segundos.

## 3. Requisitos no código

| Requisito | Onde |
| --- | --- |
| RF01 Cadastro e autenticação | `api/focusup.ts` (`cadastrar`, `entrar`), `CadastroScreen`, `LoginScreen`, `AuthContext` |
| RF02 Perfil | `api/focusup.ts` (`perfil`, `atualizarPerfil`), `PerfilScreen`, `EditarPerfilScreen` (foto pela câmera ou galeria) |
| RF03 Metas | `api/focusup.ts` (metas), `MetasScreen`, `MetaFormScreen`, `CartaoMeta` |
| RF04 Sessões de foco | `api/focusup.ts` (15, 25, 45 ou 60 min; conclusão só depois do tempo), `DuracaoScreen`, `SessaoAtivaScreen` |
| RF05 Pontos e níveis | `local/regras.ts`, `domain/niveis.ts`, `CartaoNivel`, `SessaoConcluidaScreen` |
| RF06 Conquistas e sequências | `local/regras.ts`, `SemanaSequencia`, `Insignia`, `ConquistasView` |
| RF07 Histórico e estatísticas | `api/focusup.ts` (`historico`, `estatisticas`), `EstatisticasView`, `HistoricoView` |
| RF08 Social e ranking | `api/focusup.ts` (`ranking`, `buscarUsuarios`, `adicionarAmigo`), `RankingScreen`, `AdicionarAmigoScreen` |
| RNF01 UX/UI | Design system: tokens em `src/theme/tokens.ts`, fontes Unbounded e Lexend, tema claro e escuro |
| RNF03 Android e iOS | Expo / React Native |
| RNF04 Segurança | Senha guardada como hash SHA-256 com sal (`local/sha256.ts`), nunca em texto |
| RNF05 Camadas e integridade | Telas → `api/focusup.ts` (regras) → `local/banco.ts` (armazenamento); gravações em fila e só salvas se a operação inteira der certo |

## 4. Como os dados são guardados

`src/local/banco.ts` guarda tudo num registro JSON (`focusup.banco.v1`) com as listas `usuarios`, `metas`, `sessoes`,
`conquistas` e `amizades`. As fotos de perfil ficam em registros separados (`focusup.foto.<id>`), por serem grandes.
A conta logada fica em `focusup.usuario` (no celular, no SecureStore).

Desinstalar o app ou limpar os dados dele apaga tudo.

## 5. Decisões tomadas onde os requisitos estavam em aberto

- **Nível:** o nível *n* começa em 125 × *n* × (*n* − 1) pontos (0, 250, 750, 1.500, 2.500…). Cada sessão vale 25 pontos.
- **Constância:** ao completar 7, 14, 21… dias seguidos, a primeira sessão do dia dá +100 pontos de bônus.
- **Sequência:** conta dias com pelo menos uma sessão concluída. Quem ainda não estudou hoje mantém a sequência de ontem.
- **Semana:** vai de domingo a sábado. As estatísticas de “Semana” e “Mês” mostram os últimos 7 e 30 dias.
- **Metas:** no máximo uma diária e uma semanal por pessoa. A meta semanal conta desde domingo.
- **Amizade:** sem aceite e nos dois sentidos. Como não há servidor, só dá para adicionar contas criadas no mesmo aparelho.
- **Sessão encerrada antes do fim:** não dá pontos e não bloqueia nada. Não há pausa.
- **Conclusão da sessão:** só é aceita depois que o tempo escolhido passou (tolerância de 10 s).
- **Datas:** usam o fuso e o relógio do celular.
- **Logout:** o app esquece qual conta está logada; os dados continuam no aparelho.
- **Recuperação de senha:** fora do escopo.
