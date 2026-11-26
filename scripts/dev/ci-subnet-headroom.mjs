#!/usr/bin/env node
/**
 * Folga de endereços IP das subnets usadas pelos projetos CodeBuild.
 *
 * POR QUE EXISTE: em 02/09/2026 um merge `develop → homolog` disparou os 6 pipelines de
 * aplicação em rajada. FRONTEND, API-APP e API-SQUAD pegaram os 3 endereços livres da
 * `private1-1a`; o API-PERSONAS chegou 4 segundos depois e morreu em 0,6 s com
 * `CLIENT_ERROR / INSUFFICIENT_SUBNET`, ANTES de baixar o fonte. A retentativa automática
 * bateu na mesma parede. O API-PERSONAS não tinha defeito: foi o último a chegar.
 *
 * O modo de falha é cruel porque não se parece com o que é. O build vermelho aparece num
 * projeto sorteado pela ordem de chegada, sem tocar em log de compilação, teste ou Sonar —
 * e o instinto é procurar no buildspec, que está correto. Este script existe para que a
 * pergunta "quantos endereços sobram?" tenha resposta ANTES do pipeline vermelho.
 *
 * Spec: .specs/features/codebuild-subnet-esgotada/ (R5, critério A6).
 *
 * ⚠️ POR QUE `aws` CLI E NÃO O SDK: a raiz do monorepo tem 6 pacotes `@aws-sdk/client-*`
 * e NENHUM deles é `client-ec2` ou `client-codebuild`. Acrescentar dois pacotes mexe no
 * `pnpm-lock.yaml`, que é entrada de build dos Dockerfiles de `api-app` e `api-gateway` —
 * risco desproporcional para uma ferramenta de diagnóstico. A CLI já está instalada, já
 * foi o instrumento do diagnóstico, e os comandos abaixo são copiáveis para o time de
 * infra conferir por conta própria.
 *
 * ⚠️ O QUE ESTE SCRIPT **NÃO** PROVA: ele mede um INSTANTE. A folga oscila com o ciclo de
 * vida das tarefas ECS — foi medida em 3 às 13:45 e em 4 às 13:58 do mesmo dia. Passar
 * aqui com o cluster ocioso não é evidência de que a rajada cabe; por isso o critério A3
 * da spec manda medir com os builds EM EXECUÇÃO e um `--force-new-deployment` em curso.
 * Ver [[feedback_criterio_aceite_amostra_de_um]].
 *
 * Uso:
 *   pnpm ci:subnet-check                                  # todos os pools
 *   node scripts/dev/ci-subnet-headroom.mjs --pool=<id>    # um pool só
 *   node scripts/dev/ci-subnet-headroom.mjs --minimo=10    # sobrepõe o mínimo derivado
 *   node scripts/dev/ci-subnet-headroom.mjs --json         # saída para máquina
 *   node scripts/dev/ci-subnet-headroom.mjs --self-test    # prova por mutação, sem rede
 *
 * Onde roda: manualmente e em auditoria. O monorepo não tem CI próprio, então NÃO há
 * enforcement automático — o valor está em ser rodável antes de um merge em `homolog`, que
 * é o evento que dispara os 6 pipelines de uma vez.
 */

import { execFileSync } from 'node:child_process';

const PASS = '\x1b[32m✓\x1b[0m';
const FAIL = '\x1b[31m✗\x1b[0m';
const WARN = '\x1b[33m⚠\x1b[0m';
const INFO = '\x1b[36mℹ\x1b[0m';

const PERFIL_PADRAO = 'aws_aira_plataform';
const REGIAO_PADRAO = 'us-east-1';

/**
 * Um `/28` tem 16 endereços e a AWS reserva 5 (rede, roteador, DNS, futuro, broadcast).
 * Só 11 sobram. O número aparece no relatório porque a conta "16 - 5" é a primeira coisa
 * que alguém refaz ao duvidar do resultado.
 */
const RESERVADOS_PELA_AWS = 5;

// ─────────────────────────────────────────────────────────────────────────────
// Funções puras — é o que o --self-test exercita. Nenhuma delas fala com a rede.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Agrupa projetos CodeBuild por CONJUNTO de subnets, não por nome.
 *
 * ⚠️ O agrupamento é derivado do estado real, nunca de uma lista fixa de projetos. Se
 * amanhã a infra mover o API-AUTH para outra subnet, ele vira um pool próprio e aparece
 * no relatório — em vez de continuar somando numa constante desatualizada, que é como
 * um script de diagnóstico passa a mentir.
 *
 * Projeto sem `vpcConfig` é IGNORADO de propósito: build fora da VPC não consome ENI, e
 * incluí-lo no denominador inflaria o mínimo exigido de um pool do qual ele não participa.
 * Hoje é o caso de `AIRA-DEPS-LAYER` e `AIRA-PERSONA-DOMAIN-LAYER`.
 */
export function agruparPorPool(projetos) {
  const pools = new Map();
  for (const p of projetos) {
    const subnets = p?.vpcConfig?.subnets;
    if (!Array.isArray(subnets) || subnets.length === 0) continue;
    const assinatura = [...subnets].sort().join(',');
    if (!pools.has(assinatura))
      pools.set(assinatura, { subnets: [...subnets].sort(), projetos: [] });
    pools.get(assinatura).projetos.push(p.name);
  }
  for (const pool of pools.values()) pool.projetos.sort();
  return pools;
}

/**
 * O mínimo de um pool é o NÚMERO DE PROJETOS que o dividem — um build simultâneo por
 * projeto, que é exatamente o que um merge em `homolog` provoca: cada pipeline dispara o
 * seu. Derivar em vez de fixar mantém o critério verdadeiro quando um projeto entra ou sai.
 *
 * É um piso, não uma folga confortável: ele NÃO reserva nada para o rolling deploy do ECS,
 * que com `maximumPercent = 200` dobra as tarefas e pode consumir os mesmos endereços. Daí
 * o aviso de pool compartilhado com runtime, mais abaixo.
 */
export function minimoDerivado(pool) {
  return pool.projetos.length;
}

/**
 * Veredito de um pool. `livresPorSubnet` é um mapa subnetId → nº de endereços livres.
 *
 * Subnet ausente do mapa é ERRO, não zero: "não consegui medir" e "medi e deu zero" levam a
 * ações opostas, e confundir os dois é como um diagnóstico vira ficção.
 */
export function avaliarPool(pool, livresPorSubnet, minimo) {
  const faltando = pool.subnets.filter((s) => !(s in livresPorSubnet));
  if (faltando.length > 0) {
    return { ok: false, erro: `subnets não medidas: ${faltando.join(', ')}`, total: null, minimo };
  }
  const porSubnet = pool.subnets.map((s) => ({ subnet: s, livres: livresPorSubnet[s] }));
  const total = porSubnet.reduce((acc, s) => acc + s.livres, 0);
  return {
    ok: total >= minimo,
    erro: null,
    total,
    minimo,
    porSubnet,
    // Uma subnet zerada é notícia mesmo quando a soma do pool passa: ela some como destino
    // possível, e o pool inteiro passa a depender das outras.
    zeradas: porSubnet.filter((s) => s.livres === 0).map((s) => s.subnet),
  };
}

/**
 * Classifica uma ENI pelo campo `Description`, que é o único sinal disponível — a AWS não
 * expõe "quem é o dono" de forma estruturada para todos os tipos.
 *
 * Serve a UMA pergunta: esta subnet de CI é compartilhada com o RUNTIME? Se for, a folga
 * medida é ilusória, porque um deploy pode consumi-la entre a medição e o build.
 */
export function classificarEni(eni) {
  const tipo = eni?.InterfaceType ?? 'interface';
  const desc = eni?.Description ?? '';
  if (tipo === 'transit_gateway') return 'transit-gateway';
  if (tipo === 'vpc_endpoint') return 'vpc-endpoint';
  if (tipo === 'lambda' || desc.startsWith('AWS Lambda VPC ENI')) return 'lambda';
  if (tipo === 'aws_codestar_connections_managed') return 'codestar-connections';
  if (desc.startsWith('arn:aws:ecs:')) return 'ecs-task';
  if (desc.startsWith('RDSNetworkInterface')) return 'rds';
  if (desc.startsWith('ElastiCache')) return 'elasticache';
  return 'outro';
}

/** ECS, RDS e ElastiCache são runtime: se aparecem numa subnet de CI, build e produção disputam. */
const CATEGORIAS_DE_RUNTIME = new Set(['ecs-task', 'rds', 'elasticache']);

export function compartilhadaComRuntime(enis) {
  const categorias = new Set(enis.map(classificarEni));
  return [...categorias].filter((c) => CATEGORIAS_DE_RUNTIME.has(c)).sort();
}

// ─────────────────────────────────────────────────────────────────────────────
// Self-test — prova por mutação. O monorepo não tem harness de teste para
// `scripts/dev/`, então a prova mora aqui, como no sonar-buildspec-check.
// ─────────────────────────────────────────────────────────────────────────────

function selfTest() {
  const casos = [];
  const checa = (nome, real, esperado) => {
    const ok = JSON.stringify(real) === JSON.stringify(esperado);
    casos.push({ nome, ok, real, esperado });
  };

  const P1 = 'subnet-0d460c6b6a2e2a3b5'; // private1-1a
  const P2 = 'subnet-0f5d54dd7c3216183'; // private2-1b
  const P3 = 'subnet-0d9e97a0a978638e5'; // private3-1c
  const P4 = 'subnet-0ac6546bedaf1e234'; // private4-1d

  // O estado real da conta em 02/09/2026, incluindo os dois projetos SEM vpcConfig.
  const projetos = [
    { name: 'API-PERSONAS', vpcConfig: { subnets: [P1] } },
    { name: 'API-APP', vpcConfig: { subnets: [P1] } },
    { name: 'API-AUTH', vpcConfig: { subnets: [P1] } },
    { name: 'API-GATEWAY', vpcConfig: { subnets: [P1] } },
    { name: 'API-SQUAD', vpcConfig: { subnets: [P1] } },
    { name: 'FRONTEND', vpcConfig: { subnets: [P1] } },
    { name: 'AIRA-ORCHESTRATION', vpcConfig: { subnets: [P4, P3] } },
    { name: 'AIRA-PERSONA-GENERATE', vpcConfig: { subnets: [P3, P4] } },
    { name: 'AIRA-DEPS-LAYER', vpcConfig: null },
    { name: 'AIRA-PERSONA-DOMAIN-LAYER' },
  ];

  const pools = agruparPorPool(projetos);
  checa('dois pools distintos (aplicação × lambda)', pools.size, 2);
  checa(
    'projeto sem vpcConfig fica de fora',
    [...pools.values()].flatMap((p) => p.projetos).length,
    8
  );
  checa(
    'a ordem das subnets não cria pool duplicado',
    pools.get([P3, P4].sort().join(','))?.projetos,
    ['AIRA-ORCHESTRATION', 'AIRA-PERSONA-GENERATE']
  );

  const poolApp = pools.get(P1);
  checa('mínimo derivado = nº de projetos do pool', minimoDerivado(poolApp), 6);

  // ── O caso que aconteceu. 3 livres, 6 projetos: TEM de reprovar. ────────────
  const em1345 = avaliarPool(poolApp, { [P1]: 3 }, minimoDerivado(poolApp));
  checa('02/09 13:45 — 3 livres para 6 projetos reprova', em1345.ok, false);
  checa('02/09 13:45 — total medido', em1345.total, 3);

  // Mutação: a mesma subnet com folga suficiente aprova. Sem isto, um script que
  // reprova SEMPRE passaria neste self-test parecendo correto.
  checa('mesma subnet com 6 livres aprova', avaliarPool(poolApp, { [P1]: 6 }, 6).ok, true);
  checa('exatamente no limite aprova (>=, não >)', avaliarPool(poolApp, { [P1]: 6 }, 6).total, 6);
  checa('um abaixo do limite reprova', avaliarPool(poolApp, { [P1]: 5 }, 6).ok, false);

  // A ponte da Opção A: somar private2-1b levaria o pool de 3 para 11.
  const poolPonte = { subnets: [P1, P2], projetos: poolApp.projetos };
  checa('Opção A soma as duas subnets', avaliarPool(poolPonte, { [P1]: 3, [P2]: 8 }, 6).total, 11);
  checa(
    'Opção A aprovaria o mínimo de 6',
    avaliarPool(poolPonte, { [P1]: 3, [P2]: 8 }, 6).ok,
    true
  );

  // ── private3-1c está em 0. A soma passa, mas a subnet zerada é notícia. ─────
  const poolLambda = pools.get([P3, P4].sort().join(','));
  const lambdaHoje = avaliarPool(poolLambda, { [P3]: 0, [P4]: 3 }, minimoDerivado(poolLambda));
  checa('pool de lambda: subnet zerada é reportada', lambdaHoje.zeradas, [P3]);
  checa('pool de lambda: soma 0+3 com mínimo 2 aprova', lambdaHoje.ok, true);

  // ── "Não medi" nunca pode virar "medi e deu zero". ──────────────────────────
  const semMedida = avaliarPool(poolApp, {}, 6);
  checa('subnet não medida é erro, não zero', semMedida.ok, false);
  checa('subnet não medida não inventa total', semMedida.total, null);
  checa('subnet não medida diz qual faltou', semMedida.erro, `subnets não medidas: ${P1}`);

  // ── Classificação de ENI, com as descrições reais da conta. ─────────────────
  checa(
    'ENI de tarefa ECS',
    classificarEni({
      InterfaceType: 'interface',
      Description: 'arn:aws:ecs:us-east-1:546494700342:attachment/019a1aad',
    }),
    'ecs-task'
  );
  checa(
    'ENI do RDS',
    classificarEni({ InterfaceType: 'interface', Description: 'RDSNetworkInterface' }),
    'rds'
  );
  checa(
    'ENI do ElastiCache',
    classificarEni({ InterfaceType: 'interface', Description: 'ElastiCache aira-redis-dev' }),
    'elasticache'
  );
  checa(
    'ENI do Transit Gateway',
    classificarEni({
      InterfaceType: 'transit_gateway',
      Description: 'Network Interface for Transit Gateway Attachment tgw-attach-02b7f37a4298fa7de',
    }),
    'transit-gateway'
  );
  checa(
    'ENI de Lambda',
    classificarEni({
      InterfaceType: 'lambda',
      Description: 'AWS Lambda VPC ENI-aira-persona-generate',
    }),
    'lambda'
  );
  checa(
    'ENI de VPC endpoint',
    classificarEni({
      InterfaceType: 'vpc_endpoint',
      Description: 'VPC Endpoint Interface vpce-07fd61b6f71f3e8e9',
    }),
    'vpc-endpoint'
  );
  checa(
    'ENI de descrição desconhecida não é chutada',
    classificarEni({
      InterfaceType: 'interface',
      Description: '9d9bfc51-a1d9-4b41-8c34-d7c4d0134170',
    }),
    'outro'
  );

  checa(
    'private1-1a é acusada de compartilhar com runtime',
    compartilhadaComRuntime([
      {
        InterfaceType: 'interface',
        Description: 'arn:aws:ecs:us-east-1:546494700342:attachment/a',
      },
      { InterfaceType: 'interface', Description: 'RDSNetworkInterface' },
      { InterfaceType: 'interface', Description: 'ElastiCache aira-redis-dev' },
      {
        InterfaceType: 'transit_gateway',
        Description: 'Network Interface for Transit Gateway Attachment tgw-x',
      },
    ]),
    ['ecs-task', 'elasticache', 'rds']
  );
  checa(
    'subnet só de lambda/endpoint NÃO é acusada',
    compartilhadaComRuntime([
      { InterfaceType: 'lambda', Description: 'AWS Lambda VPC ENI-Generator' },
      { InterfaceType: 'vpc_endpoint', Description: 'VPC Endpoint Interface vpce-x' },
    ]),
    []
  );

  const ruim = casos.filter((c) => !c.ok).length;
  for (const c of casos) {
    if (c.ok) console.log(`  ${PASS} ${c.nome}`);
    else
      console.log(
        `  ${FAIL} ${c.nome}\n      esperado: ${JSON.stringify(c.esperado)}\n      obtido:   ${JSON.stringify(c.real)}`
      );
  }
  console.log(
    ruim
      ? `\n[self-test] ${ruim} caso(s) falharam.`
      : `\n[self-test] ${casos.length}/${casos.length} OK.`
  );
  process.exit(ruim ? 1 : 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// Coleta — a partir daqui há rede.
// ─────────────────────────────────────────────────────────────────────────────

const perfil =
  process.argv.find((a) => a.startsWith('--perfil='))?.slice('--perfil='.length) ??
  process.env.AWS_PROFILE ??
  PERFIL_PADRAO;
const regiao = process.env.AWS_REGION ?? REGIAO_PADRAO;

/**
 * `stdio` do stderr é herdado de propósito: quando a credencial expira, a mensagem da CLI
 * ("The SSO session has expired") é a informação mais útil da execução inteira, e engoli-la
 * transformaria uma sessão vencida num relatório de zero endereços livres.
 */
function aws(args) {
  const saida = execFileSync(
    'aws',
    [...args, '--output', 'json', '--profile', perfil, '--region', regiao],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] }
  );
  return JSON.parse(saida);
}

function coletar() {
  const { projects: nomes } = aws(['codebuild', 'list-projects']);
  if (!nomes?.length)
    throw new Error('nenhum projeto CodeBuild retornado — confira o perfil e a região.');

  // `batch-get-projects` aceita no máximo 100 nomes; a conta tem 16. O lote é único e o
  // limite está aqui declarado para quem vier depois com uma conta maior.
  const projetos = [];
  for (let i = 0; i < nomes.length; i += 100) {
    projetos.push(
      ...aws(['codebuild', 'batch-get-projects', '--names', ...nomes.slice(i, i + 100)]).projects
    );
  }
  return projetos.map((p) => ({ name: p.name, vpcConfig: p.vpcConfig ?? null }));
}

function medirSubnets(ids) {
  const { Subnets } = aws(['ec2', 'describe-subnets', '--subnet-ids', ...ids]);
  const porId = {};
  for (const s of Subnets) {
    porId[s.SubnetId] = {
      livres: s.AvailableIpAddressCount,
      cidr: s.CidrBlock,
      az: s.AvailabilityZone,
      nome: s.Tags?.find((t) => t.Key === 'Name')?.Value ?? s.SubnetId,
      utilizaveis: Math.pow(2, 32 - Number(s.CidrBlock.split('/')[1])) - RESERVADOS_PELA_AWS,
    };
  }
  return porId;
}

function inventariarEnis(subnetId) {
  const { NetworkInterfaces } = aws([
    'ec2',
    'describe-network-interfaces',
    '--filters',
    `Name=subnet-id,Values=${subnetId}`,
  ]);
  return NetworkInterfaces;
}

// ─────────────────────────────────────────────────────────────────────────────

if (process.argv.includes('--self-test')) selfTest();

const comoJson = process.argv.includes('--json');
const poolPedido = process.argv.find((a) => a.startsWith('--pool='))?.slice('--pool='.length);
const minimoForcado = process.argv
  .find((a) => a.startsWith('--minimo='))
  ?.slice('--minimo='.length);

if (minimoForcado !== undefined && !/^\d+$/.test(minimoForcado)) {
  console.error(`✗ --minimo precisa ser um inteiro. Recebido: "${minimoForcado}"`);
  process.exit(1);
}

let projetos;
try {
  projetos = coletar();
} catch (erro) {
  // Falha alto e nomeia a causa. O modo de falha proibido aqui é o silencioso: relatar
  // "0 livres" quando o que houve foi credencial vencida ou permissão negada.
  console.error(
    `\n✗ não foi possível ler os projetos CodeBuild (perfil=${perfil}, região=${regiao}).`
  );
  console.error(`  ${erro.message.split('\n')[0]}`);
  console.error('  Confira: aws sts get-caller-identity --profile ' + perfil);
  process.exit(1);
}

const pools = agruparPorPool(projetos);
if (pools.size === 0) {
  console.error('\n✗ nenhum projeto CodeBuild tem vpcConfig. Nada a medir — e isso é suspeito.');
  process.exit(1);
}

const todasAsSubnets = [...new Set([...pools.values()].flatMap((p) => p.subnets))];
let dadosSubnet;
let enisPorSubnet;
try {
  dadosSubnet = medirSubnets(todasAsSubnets);
  enisPorSubnet = Object.fromEntries(todasAsSubnets.map((s) => [s, inventariarEnis(s)]));
} catch (erro) {
  console.error(`\n✗ não foi possível medir as subnets: ${erro.message.split('\n')[0]}`);
  process.exit(1);
}

const livresPorSubnet = Object.fromEntries(
  Object.entries(dadosSubnet).map(([id, d]) => [id, d.livres])
);

const relatorio = [];
let exitCode = 0;

const selecionados = [...pools.entries()].filter(
  ([assinatura]) => !poolPedido || assinatura.includes(poolPedido)
);
if (poolPedido && selecionados.length === 0) {
  console.error(
    `\n✗ nenhum pool casa com --pool=${poolPedido}. Pools: ${[...pools.keys()].join(' | ')}`
  );
  process.exit(1);
}

if (!comoJson) {
  console.log(`\n🔍 Folga de IP das subnets de CI (perfil: ${perfil}, região: ${regiao})\n`);
}

for (const [assinatura, pool] of selecionados) {
  const minimo = minimoForcado !== undefined ? Number(minimoForcado) : minimoDerivado(pool);
  const v = avaliarPool(pool, livresPorSubnet, minimo);
  const runtime = pool.subnets.flatMap((s) => compartilhadaComRuntime(enisPorSubnet[s] ?? []));
  const compartilha = [...new Set(runtime)].sort();

  relatorio.push({
    pool: assinatura,
    projetos: pool.projetos,
    minimo,
    total: v.total,
    ok: v.ok,
    erro: v.erro,
    zeradas: v.zeradas ?? [],
    compartilhaComRuntime: compartilha,
    subnets: pool.subnets.map((s) => ({ id: s, ...dadosSubnet[s] })),
  });

  if (!v.ok) exitCode = 1;
  if (comoJson) continue;

  console.log(`  Pool: ${pool.projetos.length} projeto(s) — ${pool.projetos.join(', ')}`);
  for (const s of pool.subnets) {
    const d = dadosSubnet[s];
    console.log(
      d
        ? `    · ${d.nome} (${s})  ${d.cidr} ${d.az}  livres ${d.livres}/${d.utilizaveis}`
        : `    · ${s}  NÃO MEDIDA`
    );
  }
  if (v.erro) {
    console.log(`  ${FAIL} ${v.erro}`);
  } else if (v.ok) {
    console.log(`  ${PASS} folga ${v.total} ≥ mínimo ${minimo} (1 build simultâneo por projeto)`);
  } else {
    console.log(
      `  ${FAIL} folga ${v.total} < mínimo ${minimo} — uma rajada de ${minimo} builds perde ${minimo - v.total}`
    );
  }
  for (const z of v.zeradas ?? []) {
    console.log(
      `  ${WARN} ${dadosSubnet[z]?.nome ?? z} está com ZERO endereços livres: deixou de ser destino possível.`
    );
  }
  if (compartilha.length > 0) {
    console.log(
      `  ${WARN} pool compartilhado com runtime (${compartilha.join(', ')}) — um rolling deploy do ECS`
    );
    console.log(
      `    (maximumPercent=200) dobra as tarefas e pode consumir esta folga entre a medição e o build.`
    );
  }
  console.log('');
}

if (comoJson) {
  console.log(JSON.stringify({ perfil, regiao, pools: relatorio, ok: exitCode === 0 }, null, 2));
} else {
  console.log(
    `  ${INFO} A folga oscila com o ciclo das tarefas ECS. Para o critério A3 da spec, rode este`
  );
  console.log(
    `    comando com os builds EM EXECUÇÃO e um deploy em curso — não com o cluster ocioso.\n`
  );
  console.log(
    exitCode === 0
      ? `${PASS} Todos os pools acima do mínimo.\n`
      : `${FAIL} Há pool abaixo do mínimo. Ver .specs/features/codebuild-subnet-esgotada/\n`
  );
}

process.exit(exitCode);
