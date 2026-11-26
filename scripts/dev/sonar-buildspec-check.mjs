#!/usr/bin/env node
/**
 * Guarda dos buildspecs versionados — impede a reintrodução silenciosa do quality gate e a
 * perda do pin do scanner. Cobre os CINCO serviços cujo CI é arquivo do repositório:
 * `apps/api-ai-squad`, `apps/web`, `apps/api-personas-sinteticas-quali`, `apps/api-app` e
 * `apps/api-auth`.
 *
 * POR QUE EXISTE: `-Dsonar.qualitygate.wait=true` faz o sonar-scanner sair com status 1
 * quando o gate reprova, e isso derruba a fase ANTES de a imagem ser construída. Foi o que
 * manteve o api-ai-squad parado de 28/07 a 31/07/2026 e o front de 28/07 a 31/07. As flags
 * saíram; nada impedia que voltassem num copy-paste.
 *
 * ⚠️ POR QUE NÃO É UM `grep`: os arquivos conferidos MENCIONAM a flag em comentários, de
 * propósito — os buildspecs têm um `⛔ NÃO ACRESCENTE -Dsonar.qualitygate.wait=true` e os
 * `sonar-project.properties` explicam por que ela está deliberadamente ausente. Um grep
 * acusaria todos. Esta é uma armadilha REAL, já registrada em
 * .specs/features/sonar-quality-gate-conditions/buildspec.patch.yml — a checagem tem de
 * olhar o COMANDO, não o arquivo.
 *
 * ⚠️ LIMITE DECLARADO: isto NÃO é um parser de YAML (o monorepo não tem lib de YAML, e uma
 * dependência só para esta guarda não se paga). É um reconhecedor de ITENS DE LISTA: uma
 * linha só conta como comando se, sem espaços à esquerda, começar com `- `. Isso cobre a
 * forma dos buildspecs atuais e exclui comentários por construção. Se algum passar a usar
 * block scalars (`|`, `>`) ou sequências em fluxo (`[a, b]`), esta função precisa ser
 * revista — e o `--self-test` é o lugar de provar a revisão.
 *
 * Uso:
 *   pnpm sonar:check-buildspec                       # confere os cinco alvos
 *   node scripts/dev/sonar-buildspec-check.mjs --target=web
 *   node scripts/dev/sonar-buildspec-check.mjs --self-test   # prova por mutação
 *
 * Onde roda: manualmente e em code review. O monorepo não tem CI próprio (não há GitHub
 * Actions e o .gitlab-ci.yml está morto), então NÃO há enforcement automático no merge.
 * Os cinco buildspecs também o executam em `install`, de forma não bloqueante, para que uma
 * regressão apareça no log do build exatamente onde ela passaria a doer.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Os alvos. Cada um descreve o que é INVARIANTE naquele CI — não o que ele faz.
 *
 * ⚠️ As diferenças entre os dois não são estilo, são consequência:
 *
 * - `chaveNaCli`: no api-ai-squad o `sonar-project.properties` declara a chave do projeto
 *   LOCAL (`...-Api-Ai-Squad`), diferente da remota (`...-API-Squad`), então o `-D` da linha
 *   de comando é o que manda a análise para o projeto certo e NÃO pode sair. No web as duas
 *   chaves são a mesma, então o `-D` saiu e o arquivo é a fonte única. A checagem abaixo não
 *   olha ONDE a chave está: olha a chave EFETIVA (a CLI vence o arquivo, como no Sonar).
 *
 * - `pacote`: são pacotes npm DIFERENTES, com tabelas de binário diferentes. Confundir os
 *   dois é o caminho mais curto para reintroduzir o `exit 127` de 31/07.
 */
const ALVOS = {
  'api-ai-squad': {
    buildspec: join(raiz, 'apps', 'api-ai-squad', 'buildspec.yml'),
    properties: join(raiz, 'apps', 'api-ai-squad', 'sonar-project.properties'),
    chaveRemota: 'Aira-Platform-Dev-API-Squad',
    chaveNaCli: true,
    pacote: 'sonarqube-scanner',
    cd: 'cd apps/api-ai-squad',
    // O código da v4 vive em `app/` (pacote `app`); os demais alvos usam `src`, o default.
    fontes: 'app',
    coberturaMarca: 'test-coverage.mjs',
    coberturaLabel: 'node scripts/test-coverage.mjs',
    reportPaths: ['sonar.python.coverage.reportPaths', 'coverage.xml'],
  },
  web: {
    buildspec: join(raiz, 'apps', 'web', 'buildspec.yml'),
    properties: join(raiz, 'apps', 'web', 'sonar-project.properties'),
    chaveRemota: 'Aira-Platform-Dev-Frontend',
    chaveNaCli: false,
    pacote: 'sonar-scanner',
    cd: 'cd apps/web',
    coberturaMarca: 'test:coverage',
    coberturaLabel: 'pnpm --filter web run test:coverage',
    reportPaths: ['sonar.javascript.lcov.reportPaths', 'coverage/lcov.info'],
  },
  // ⚠️ `chaveRemota` com a grafia `Aira-Plataform-` (sem o "t"), como no api-personas: é a
  // chave REAL do painel. `chaveNaCli: false` porque aqui a chave vive só no `.properties` —
  // a linha de comando do buildspec carrega apenas host e token, que são segredo.
  // Ver .specs/features/sonar-api-app-gate/.
  'api-app': {
    buildspec: join(raiz, 'apps', 'api-app', 'buildspec.yml'),
    properties: join(raiz, 'apps', 'api-app', 'sonar-project.properties'),
    chaveRemota: 'Aira-Plataform-Dev-Api-App',
    chaveNaCli: false,
    pacote: 'sonar-scanner',
    cd: 'cd apps/api-app',
    coberturaMarca: 'test:coverage',
    coberturaLabel: 'pnpm --filter api-app run test:coverage',
    reportPaths: ['sonar.javascript.lcov.reportPaths', 'coverage/lcov.info'],
  },
  // ⚠️ Mesma grafia divergente: `Aira-Plataform-` (sem o "t"). É a chave que o painel de dev
  // conhece e a que o buildspec inline usava (recuperada do log do build
  // API-AUTH:51732454, 29/07). `chaveNaCli: false` porque aqui a chave vive só no
  // `.properties`, como no web e no api-app — não há divergência local×remota neste serviço.
  // Ver .specs/features/sonar-api-auth-gate/.
  'api-auth': {
    buildspec: join(raiz, 'apps', 'api-auth', 'buildspec.yml'),
    properties: join(raiz, 'apps', 'api-auth', 'sonar-project.properties'),
    chaveRemota: 'Aira-Plataform-Dev-Api-Auth',
    chaveNaCli: false,
    pacote: 'sonar-scanner',
    cd: 'cd apps/api-auth',
    coberturaMarca: 'test:coverage',
    coberturaLabel: 'pnpm --filter api-auth run test:coverage',
    reportPaths: ['sonar.javascript.lcov.reportPaths', 'coverage/lcov.info'],
  },
  // ⚠️ `chaveRemota` tem a grafia `Aira-Plataform-` (sem o "t" de "Platform") — DE
  // PROPÓSITO, não erro de digitação aqui. É a grafia que o buildspec inline anterior
  // usava (recuperada do registro do build API-PERSONAS:e31291ce) e a que o painel de dev
  // conhece hoje. `chaveNaCli: true` porque o `-D` fica na CLI (mesma decisão do
  // api-ai-squad), mas ao contrário daquele caso a chave no `.properties` deste serviço é
  // A MESMA da CLI — não há divergência local×remota aqui, só a grafia divergente dos
  // outros projetos. Ver .specs/features/buildspec-versionado-api-personas/.
  'api-personas': {
    buildspec: join(raiz, 'apps', 'api-personas-sinteticas-quali', 'buildspec.yml'),
    properties: join(raiz, 'apps', 'api-personas-sinteticas-quali', 'sonar-project.properties'),
    chaveRemota: 'Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali',
    chaveNaCli: true,
    pacote: 'sonar-scanner',
    cd: 'cd apps/api-personas-sinteticas-quali',
    coberturaMarca: 'test-coverage.mjs',
    coberturaLabel: 'node scripts/test-coverage.mjs',
    reportPaths: ['sonar.python.coverage.reportPaths', 'coverage.xml'],
  },
  // 4º alvo. `chaveRemota` também usa a grafia `Aira-Plataform-` (sem o "t" de
  // "Platform"), como o api-personas — é a grafia que o projeto tem no sonarlab.
  // `chaveNaCli: false` porque a chave vive no `.properties`, como no web: a linha do
  // scanner no buildspec só passa host, token e `scm.disabled`.
  'api-gateway': {
    buildspec: join(raiz, 'apps', 'api-gateway', 'buildspec.yml'),
    properties: join(raiz, 'apps', 'api-gateway', 'sonar-project.properties'),
    chaveRemota: 'Aira-Plataform-Dev-Api-Gateway',
    chaveNaCli: false,
    pacote: 'sonar-scanner',
    cd: 'cd apps/api-gateway',
    coberturaMarca: 'test:coverage',
    coberturaLabel: 'pnpm --filter api-gateway run test:coverage',
    reportPaths: ['sonar.javascript.lcov.reportPaths', 'coverage/lcov.info'],
  },
};

/**
 * Comandos de um buildspec: as linhas que são itens de lista. Comentários (`#`) e chaves
 * de mapa (`commands:`) não são itens, então caem fora sem precisar de caso especial.
 * Remove o `- ` e as aspas externas, que existem para o YAML e não para o shell.
 */
export function comandosDoBuildspec(texto) {
  return texto
    .split('\n')
    .map((linha) => linha.trim())
    .filter((linha) => linha.startsWith('- '))
    .map((linha) => linha.slice(2).trim())
    .map((cmd) =>
      (cmd.startsWith("'") && cmd.endsWith("'")) || (cmd.startsWith('"') && cmd.endsWith('"'))
        ? cmd.slice(1, -1)
        : cmd
    );
}

/**
 * Pares chave=valor ATIVOS de um .properties. Linha de comentário começa com `#` ou `!`.
 * Devolve um Map, para que a última definição vença — como o próprio Sonar faz.
 */
export function propriedadesAtivas(texto) {
  const mapa = new Map();
  for (const bruta of texto.split('\n')) {
    const linha = bruta.trim();
    if (!linha || linha.startsWith('#') || linha.startsWith('!')) continue;
    const i = linha.indexOf('=');
    if (i === -1) continue;
    mapa.set(linha.slice(0, i).trim(), linha.slice(i + 1).trim());
  }
  return mapa;
}

/**
 * Pin EXATO no install do scanner, para um pacote específico. Deliberadamente não aceita
 * `^`, `~`, `latest` nem ausência de versão: qualquer faixa devolve a escolha da versão ao
 * npm, e é isso que a checagem existe para impedir.
 *
 * ⚠️ O nome do pacote entra no padrão porque `sonar-scanner` e `sonarqube-scanner` são
 * pacotes diferentes: sem isso, o pin de um passaria como pin do outro.
 */
export function pinExato(pacote) {
  return new RegExp(`npm install -g ${pacote}@(\\d+\\.\\d+\\.\\d+)(?:\\s|$)`);
}

/**
 * Binários que uma versão de um pacote publica.
 *
 * POR QUE ESTA TABELA EXISTE: o pacote RENOMEOU o binário entre majors, e o buildspec chama
 * o binário pelo nome. Quando os dois discordam, o build morre com `exit 127` — "command
 * not found" —, que aponta para PATH e não para a versão. Custou um dia de deploy parado em
 * 31/07/2026 (build fdb802f8) e um commit de correção na hipótese errada.
 *
 * `sonarqube-scanner` (api-ai-squad), medido em `npm view`:
 *   <4.4.0   sonar, sonar-scanner
 *    4.4.0   sonar, sonar-scanner, sonar-scanner-npm   (ponte: publica os três)
 *   >=5.0.0  sonar-scanner-npm                          (dropou `sonar-scanner`)
 *
 * `sonar-scanner` (web) — outro pacote, outro histórico. Publicou só 4 versões:
 *   1.0.0, 1.0.1  NENHUM binário
 *   3.0.3, 3.1.0  sonar-scanner
 */
export function binariosPublicados(pacote, versao) {
  const [maior, menor] = versao.split('.').map(Number);
  if (pacote === 'sonarqube-scanner') {
    if (maior >= 5) return new Set(['sonar-scanner-npm']);
    if (maior === 4 && menor >= 4) return new Set(['sonar', 'sonar-scanner', 'sonar-scanner-npm']);
    return new Set(['sonar', 'sonar-scanner']);
  }
  if (pacote === 'sonar-scanner') {
    return maior >= 3 ? new Set(['sonar-scanner']) : new Set();
  }
  // Fail-loud: um pacote novo sem tabela cairia em "binário desconhecido" e a guarda
  // ficaria verde por não saber conferir — exatamente o modo de falha que ela evita.
  throw new Error(`binariosPublicados: pacote sem tabela conhecida: ${pacote}`);
}

/** Prova por mutação que a guarda distingue comentário de comando, e que não confunde os
 *  dois pacotes. Sem isto, a checagem poderia estar sempre verde por olhar no lugar errado
 *  — e ninguém saberia. */
function selfTest() {
  const casos = [
    {
      nome: 'comentario com a flag NAO vira comando',
      texto: [
        'phases:',
        '  pre_build:',
        '    commands:',
        '      # NAO acrescente -Dsonar.qualitygate.wait=true aqui',
        '      - sonar-scanner -Dsonar.projectKey=X',
      ].join('\n'),
      espera: (cmds) => cmds.length === 1 && !cmds[0].includes('qualitygate.wait'),
    },
    {
      nome: 'flag em COMANDO real e detectada',
      texto: ['    commands:', '      - sonar-scanner -Dsonar.qualitygate.wait=true'].join('\n'),
      espera: (cmds) => cmds.length === 1 && cmds[0].includes('qualitygate.wait'),
    },
    {
      nome: 'comando entre aspas simples perde as aspas',
      texto: `      - 'node x.mjs || echo "aviso: falhou"'`,
      espera: (cmds) => cmds[0] === 'node x.mjs || echo "aviso: falhou"',
    },
    {
      nome: 'propriedade comentada NAO conta como ativa',
      props: '# sonar.qualitygate.wait=true\nsonar.sources=src',
      espera: (p) => !p.has('sonar.qualitygate.wait') && p.get('sonar.sources') === 'src',
    },
    {
      nome: 'propriedade ATIVA e detectada',
      props: 'sonar.qualitygate.wait=true',
      espera: (p) => p.get('sonar.qualitygate.wait') === 'true',
    },
    // A regressão de 31/07: install sem pin. Sem este caso, a checagem do pin poderia
    // aceitar `latest` e continuar verde.
    {
      nome: 'install SEM pin nao casa com o pin exigido',
      texto: '      - npm install -g sonarqube-scanner',
      espera: (cmds) => !pinExato('sonarqube-scanner').test(cmds[0]),
    },
    {
      nome: 'install com faixa (^) NAO conta como pin',
      texto: '      - npm install -g sonarqube-scanner@^4.4.0',
      espera: (cmds) => !pinExato('sonarqube-scanner').test(cmds[0]),
    },
    {
      nome: 'install com versao exata conta como pin',
      texto: '      - npm install -g sonarqube-scanner@4.4.0',
      espera: (cmds) => pinExato('sonarqube-scanner').exec(cmds[0])?.[1] === '4.4.0',
    },
    // ⚠️ O par de pacotes: um pin NÃO pode valer pelo outro. Esta é a armadilha nova que a
    // cobertura do web introduz.
    {
      nome: 'pin de sonarqube-scanner NAO vale como pin de sonar-scanner',
      texto: '      - npm install -g sonarqube-scanner@4.4.0',
      espera: (cmds) => !pinExato('sonar-scanner').test(cmds[0]),
    },
    {
      nome: 'pin de sonar-scanner NAO vale como pin de sonarqube-scanner',
      texto: '      - npm install -g sonar-scanner@3.1.0',
      espera: (cmds) => !pinExato('sonarqube-scanner').test(cmds[0]),
    },
    // O par versão×binário: 5.0.0 chamando `sonar-scanner` é exatamente o build que morreu.
    {
      nome: 'sonarqube-scanner 5.0.0 NAO publica o binario sonar-scanner',
      espera: () => !binariosPublicados('sonarqube-scanner', '5.0.0').has('sonar-scanner'),
    },
    {
      nome: 'sonarqube-scanner 4.4.0 publica sonar-scanner e sonar-scanner-npm',
      espera: () =>
        binariosPublicados('sonarqube-scanner', '4.4.0').has('sonar-scanner') &&
        binariosPublicados('sonarqube-scanner', '4.4.0').has('sonar-scanner-npm'),
    },
    {
      nome: 'sonarqube-scanner 4.3.8 NAO publica sonar-scanner-npm',
      espera: () => !binariosPublicados('sonarqube-scanner', '4.3.8').has('sonar-scanner-npm'),
    },
    {
      nome: 'sonar-scanner 3.1.0 publica o binario sonar-scanner',
      espera: () => binariosPublicados('sonar-scanner', '3.1.0').has('sonar-scanner'),
    },
    {
      nome: 'sonar-scanner 1.0.1 NAO publica binario nenhum',
      espera: () => binariosPublicados('sonar-scanner', '1.0.1').size === 0,
    },
    {
      nome: 'pacote sem tabela falha alto em vez de passar verde',
      espera: () => {
        try {
          binariosPublicados('scanner-inventado', '1.0.0');
          return false;
        } catch {
          return true;
        }
      },
    },
    // A chave EFETIVA: a CLI vence o arquivo. É o que permite conferir os dois alvos com a
    // mesma regra, apesar de um manter a chave na CLI e o outro no .properties.
    {
      nome: 'chave efetiva vem da CLI quando ela existe',
      espera: () =>
        chaveEfetiva(
          'sonar-scanner -Dsonar.projectKey=REMOTA',
          new Map([['sonar.projectKey', 'LOCAL']])
        ) === 'REMOTA',
    },
    {
      nome: 'chave efetiva cai no .properties quando a CLI nao a declara',
      espera: () =>
        chaveEfetiva(
          'sonar-scanner -Dsonar.host.url=$X',
          new Map([['sonar.projectKey', 'LOCAL']])
        ) === 'LOCAL',
    },
  ];

  let ruim = 0;
  for (const caso of casos) {
    let obtido;
    if (caso.props) obtido = propriedadesAtivas(caso.props);
    else if (caso.texto) obtido = comandosDoBuildspec(caso.texto);
    const passou = caso.espera(obtido);
    console.log(`  ${passou ? 'OK  ' : 'FALHA'} ${caso.nome}`);
    if (!passou) ruim++;
  }
  console.log(
    ruim
      ? `\n[self-test] ${ruim} caso(s) falharam.`
      : `\n[self-test] ${casos.length}/${casos.length} OK.`
  );
  process.exit(ruim ? 1 : 0);
}

/** Valor de uma flag `-D<chave>=<valor>` na linha de comando do scanner. */
function flagCli(comando, chave) {
  return new RegExp(`-D${chave.replace(/\./g, '\\.')}=(\\S+)`).exec(comando)?.[1];
}

/**
 * A chave de projeto que o Sonar vai usar de fato. A linha de comando VENCE o
 * `sonar-project.properties` — é por isso que o api-ai-squad pode manter no arquivo uma
 * chave local diferente da remota sem que a análise do CI vá para o projeto errado.
 */
export function chaveEfetiva(comandoScanner, props) {
  return flagCli(comandoScanner, 'sonar.projectKey') ?? props.get('sonar.projectKey');
}

if (process.argv.includes('--self-test')) selfTest();

// ── Seleção de alvos ─────────────────────────────────────────────────────────────────
const pedido = process.argv.find((a) => a.startsWith('--target='))?.slice('--target='.length);
if (pedido && !ALVOS[pedido]) {
  console.error(
    `[sonar-buildspec-check] alvo desconhecido: ${pedido}\n` +
      `  Alvos: ${Object.keys(ALVOS).join(', ')}. Sem \`--target\`, confere todos.`
  );
  process.exit(1);
}
const alvos = pedido ? [pedido] : Object.keys(ALVOS);

// ── Checagem ─────────────────────────────────────────────────────────────────────────
let totalFalhas = 0;
let totalOk = 0;

for (const nomeAlvo of alvos) {
  const alvo = ALVOS[nomeAlvo];
  const falhas = [];
  const ok = [];
  const conferir = (nome, condicao, detalhe = '') =>
    (condicao ? ok : falhas).push(detalhe ? `${nome} — ${detalhe}` : nome);

  console.log(`\n[${nomeAlvo}] ${relative(raiz, alvo.buildspec)}`);

  if (!existsSync(alvo.buildspec)) {
    // 🔴 Não é hipótese: entre 31/07 e 03/08/2026 o `source.buildspec` do CodeBuild FRONTEND
    // apontava para um arquivo que não existia, e TODO build morreu em DOWNLOAD_SOURCE com
    // `YAML_FILE_ERROR`. Um buildspec ausente é a falha mais cara da lista.
    console.error(`  FALHA buildspec nao existe — o CodeBuild deste alvo morre em DOWNLOAD_SOURCE`);
    totalFalhas++;
    continue;
  }

  const comandos = comandosDoBuildspec(readFileSync(alvo.buildspec, 'utf8'));
  const scanner = comandos.find((c) => c.startsWith('sonar-scanner '));

  if (!scanner) {
    console.error('  FALHA nenhum comando `sonar-scanner` no buildspec');
    totalFalhas++;
    continue;
  }

  const props = existsSync(alvo.properties)
    ? propriedadesAtivas(readFileSync(alvo.properties, 'utf8'))
    : new Map();

  conferir('qualitygate.wait ausente do comando', !scanner.includes('qualitygate.wait'));

  // A cobertura é configuração de projeto, não de invocação: pertence ao .properties nos
  // dois alvos. Na CLI ela vira uma segunda fonte de verdade que ninguém revisa.
  conferir(
    'reportPaths de cobertura fora da linha de comando',
    !scanner.includes('coverage.reportPaths') && !scanner.includes('lcov.reportPaths')
  );

  // A chave EFETIVA (CLI vence o arquivo) tem de ser a remota — venha ela de onde vier.
  const chave = chaveEfetiva(scanner, props);
  conferir(
    'chave efetiva aponta para o projeto remoto',
    chave === alvo.chaveRemota,
    `efetiva=${chave ?? 'INDEFINIDA'} esperada=${alvo.chaveRemota}`
  );

  const fontes = flagCli(scanner, 'sonar.sources') ?? props.get('sonar.sources');
  const fontesEsperadas = alvo.fontes ?? 'src';
  conferir(`sonar.sources efetivo = ${fontesEsperadas}`, fontes === fontesEsperadas, `efetivo=${fontes ?? 'INDEFINIDO'}`);

  // Onde a chave vive é decisão POR ALVO, e trocá-la sem pensar é regressão nos dois
  // sentidos: tirar o -D do squad manda a análise para o projeto local; pôr um -D no web
  // cria uma segunda fonte de verdade fora do code review do .properties.
  const temFlagChave = flagCli(scanner, 'sonar.projectKey') !== undefined;
  conferir(
    alvo.chaveNaCli
      ? 'projectKey na CLI (o .properties tem a chave LOCAL)'
      : 'projectKey só no .properties',
    temFlagChave === alvo.chaveNaCli
  );

  // A ordem importa: `sonar.sources=src` nao existe na raiz do monorepo. Sem o `cd`, o
  // scanner falha duro.
  const iCd = comandos.indexOf(alvo.cd);
  const iScanner = comandos.indexOf(scanner);
  conferir(`\`${alvo.cd}\` antes do scanner`, iCd !== -1 && iCd < iScanner);

  // A cobertura tem de ser gerada ANTES da analise, senao o relatorio nao existe na hora
  // de publicar e o painel volta a 0,0% em silencio.
  const iCobertura = comandos.findIndex((c) => c.includes(alvo.coberturaMarca));
  conferir(
    'cobertura gerada antes do scanner',
    iCobertura !== -1 && iCobertura < iScanner,
    alvo.coberturaLabel
  );

  // ── Versão do scanner ──────────────────────────────────────────────────────────────
  // A guarda deu 8/8 OK no build fdb802f8 e o build morreu 60 s depois: ela cobria o quality
  // gate e não cobria a dependência flutuante. Estas duas fecham a lacuna.
  const instalacao = comandos.find((c) => c.includes(`npm install -g ${alvo.pacote}`));
  const versao = instalacao ? pinExato(alvo.pacote).exec(instalacao)?.[1] : undefined;

  conferir(
    `install de ${alvo.pacote} com versao fixa`,
    Boolean(versao),
    versao ?? 'sem pin — o npm escolhe a versao, e ela ja trocou o nome do binario'
  );

  // O `-D...` fica de fora: aqui interessa só o executável invocado.
  const binario = scanner.split(/\s+/)[0];
  const publicados = versao ? binariosPublicados(alvo.pacote, versao) : new Set();
  conferir(
    'binario invocado existe na versao fixada',
    publicados.has(binario),
    versao
      ? `${binario} × ${alvo.pacote}@${versao} (publica: ${[...publicados].join(', ') || 'nenhum'})`
      : `${binario} × versao indeterminada`
  );

  // ── sonar-project.properties ───────────────────────────────────────────────────────
  if (props.size) {
    conferir('qualitygate.wait ausente do .properties', !props.has('sonar.qualitygate.wait'));
    const [chaveReport, valorReport] = alvo.reportPaths;
    conferir(
      'reportPaths de cobertura declarado no .properties',
      props.get(chaveReport) === valorReport,
      `${chaveReport}=${props.get(chaveReport) ?? 'AUSENTE'} esperado=${valorReport}`
    );
  } else {
    conferir('sonar-project.properties existe e tem propriedades ativas', false, alvo.properties);
  }

  for (const nome of ok) console.log(`  OK    ${nome}`);
  for (const nome of falhas) console.error(`  FALHA ${nome}`);
  totalOk += ok.length;
  totalFalhas += falhas.length;
}

// ── Placar ───────────────────────────────────────────────────────────────────────────
if (totalFalhas) {
  console.error(
    `\n[sonar-buildspec-check] ${totalFalhas} verificacao(oes) falharam.\n` +
      '  Se a flag `qualitygate.wait` voltou: ela derruba a fase antes de a imagem ser\n' +
      '  construida e para o deploy. Ver .specs/features/buildspec-versionado-api-ai-squad/\n' +
      '  e .specs/features/buildspec-versionado-web/.\n' +
      '  Se o que falhou foi o pin ou o binario: sem versao fixa quem escolhe o pacote e o\n' +
      '  npm — a `sonarqube-scanner@5.0.0` dropou o binario `sonar-scanner` e o build morre\n' +
      '  com `exit 127`, que parece problema de PATH e nao e. Ver\n' +
      '  .specs/quick/012-sonar-scanner-127-bin-renomeado/.\n' +
      '  Se o que falhou foi a chave efetiva: a CLI VENCE o .properties. No api-ai-squad o\n' +
      '  arquivo tem a chave LOCAL de proposito, e tirar o `-Dsonar.projectKey` manda a\n' +
      '  analise do CI para o projeto errado.'
  );
  process.exit(1);
}

console.log(`\n[sonar-buildspec-check] ${totalOk}/${totalOk} OK em ${alvos.length} alvo(s).`);
