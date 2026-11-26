#!/usr/bin/env node
/**
 * eks-local — emula o uso do EKS localmente via kind (Kubernetes-in-Docker).
 *
 * Sobe um cluster `aira-local` rodando os mesmos serviços do EKS de staging
 * (api-gateway, api-app, api-auth, api-personas + Job de migration) a partir dos
 * manifestos em infra/k8s/, com o overlay local de infra/k8s/local/.
 *
 * Emula o ECR com um registry local real (registry:2 em kind-registry:5000): o build
 * faz `docker push` das imagens e o containerd do kind espelha o hostname do ECR
 * (465004565677.dkr.ecr.us-east-1.amazonaws.com) para esse registry — fluxo real
 * build -> push -> pull. (A ministack só emula o control-plane do ECR, não o
 * data-plane do Docker Registry, por isso o registry dedicado.)
 *
 * As dependências (Postgres, Redis, Mailhog, ministack) continuam no
 * docker-compose; os pods as alcançam via host.docker.internal.
 *
 * Uso:
 *   node scripts/dev/eks-local.mjs up        # registry + cluster + build/push + apply + migrate
 *   node scripts/dev/eks-local.mjs images    # só (re)builda e empurra as imagens pro registry
 *   node scripts/dev/eks-local.mjs apply     # só re-aplica o overlay (sem rebuildar)
 *   node scripts/dev/eks-local.mjs status    # estado do cluster e dos pods
 *   node scripts/dev/eks-local.mjs down       # remove o cluster kind (registry e compose ficam)
 *
 * Opcional: `up`/`images` aceitam lista de serviços (ex.: `up api-app api-gateway`).
 */
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '../..');
const CLUSTER = 'aira-local';
const OVERLAY = 'infra/k8s/local';

// Registry local que emula o ECR.
const REGISTRY = 'kind-registry';
const REGISTRY_PORT = 5000;
// Hostname do ECR usado nos manifestos de staging — espelhado para o registry local.
const ECR_HOST = '465004565677.dkr.ecr.us-east-1.amazonaws.com';

// serviço -> { dockerfile, repo }. A imagem é empurrada como localhost:5000/<repo>:latest
// e os manifestos a referenciam como <ECR_HOST>/<repo>:latest (resolvido pelo mirror).
const SERVICES = {
  'api-gateway': { dockerfile: 'apps/api-gateway/Dockerfile', repo: 'aira/api-gateway' },
  'api-app': { dockerfile: 'apps/api-app/Dockerfile', repo: 'aira/api-app' },
  'api-auth': { dockerfile: 'apps/api-auth/Dockerfile', repo: 'aira/api-auth' },
  'api-personas': {
    dockerfile: 'apps/api-personas-sinteticas-quali/Dockerfile',
    repo: 'aira/api-personas',
    // O Dockerfile do personas faz `COPY ./requirements.txt` relativo à pasta do
    // app (não ao monorepo). Builda com contexto = pasta do app (os apps Node usam
    // contexto = raiz para enxergar o workspace pnpm).
    context: 'apps/api-personas-sinteticas-quali',
  },
};
const pushTag = (repo) => `localhost:${REGISTRY_PORT}/${repo}:latest`;

const log = (m) => console.log(`\x1b[36m[eks-local]\x1b[0m ${m}`);
const warn = (m) => console.warn(`\x1b[33m[eks-local]\x1b[0m ${m}`);
const die = (m) => {
  console.error(`\x1b[31m[eks-local] ${m}\x1b[0m`);
  process.exit(1);
};

function run(cmd, opts = {}) {
  execSync(cmd, { cwd: REPO, stdio: 'inherit', ...opts });
}
function out(cmd) {
  return execSync(cmd, { cwd: REPO, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
}
function quiet(cmd) {
  try {
    execSync(cmd, { cwd: REPO, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
function has(bin) {
  try {
    execFileSync('command', ['-v', bin], { shell: '/bin/sh', stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function requireTooling() {
  for (const bin of ['docker', 'kubectl', 'kind']) {
    if (!has(bin)) {
      if (bin === 'kind') {
        die(
          'kind não encontrado. Instale o binário direto (brew quebrado nesta máquina):\n' +
            '  curl -fsSL -o /usr/local/bin/kind \\\n' +
            '    https://github.com/kubernetes-sigs/kind/releases/download/v0.31.0/kind-darwin-amd64 \\\n' +
            '  && chmod +x /usr/local/bin/kind',
        );
      }
      die(`${bin} não encontrado no PATH.`);
    }
  }
}

function clusterExists() {
  try {
    return out('kind get clusters').split('\n').includes(CLUSTER);
  } catch {
    return false;
  }
}

function ensureDeps() {
  log('garantindo dependências do docker-compose (postgres/redis/mailhog/ministack)...');
  run('docker compose up -d postgres redis mailhog ministack');
}

function ensureRegistry() {
  const state = (() => {
    try {
      return out(`docker inspect -f '{{.State.Running}}' ${REGISTRY}`);
    } catch {
      return 'absent';
    }
  })();
  if (state === 'true') {
    log(`registry ${REGISTRY} já rodando.`);
  } else if (state === 'false') {
    log(`iniciando registry ${REGISTRY}...`);
    run(`docker start ${REGISTRY}`);
  } else {
    log(`criando registry local ${REGISTRY} (registry:2) em localhost:${REGISTRY_PORT}...`);
    run(
      `docker run -d --restart=unless-stopped -p 127.0.0.1:${REGISTRY_PORT}:5000 --name ${REGISTRY} registry:2`,
    );
  }
}

function ensureCluster() {
  if (clusterExists()) {
    log(`cluster ${CLUSTER} já existe.`);
    return;
  }
  log(`criando cluster kind ${CLUSTER}...`);
  run(`kind create cluster --config ${OVERLAY}/kind-cluster.yaml`);
}

// Liga o registry à rede do kind (para os nós resolverem `kind-registry`) e escreve
// o hosts.toml em cada nó espelhando o hostname do ECR para o registry local.
function wireRegistryToCluster() {
  log(`conectando ${REGISTRY} à rede do kind...`);
  quiet(`docker network connect kind ${REGISTRY}`); // idempotente

  const nodes = out(`kind get nodes --name ${CLUSTER}`).split('\n').filter(Boolean);
  const hostsToml = `[host."http://${REGISTRY}:5000"]\n  capabilities = ["pull", "resolve"]\n`;
  for (const node of nodes) {
    const dir = `/etc/containerd/certs.d/${ECR_HOST}`;
    run(`docker exec ${node} mkdir -p ${dir}`);
    // grava o hosts.toml via stdin (cp /dev/stdin) para evitar problemas de quoting
    execSync(`docker exec -i ${node} cp /dev/stdin ${dir}/hosts.toml`, {
      cwd: REPO,
      input: hostsToml,
      stdio: ['pipe', 'inherit', 'inherit'],
    });
  }
  log(`mirror ECR -> ${REGISTRY}:5000 configurado em ${nodes.length} nó(s).`);
}

function buildAndPush(names) {
  for (const name of names) {
    const svc = SERVICES[name];
    if (!svc) die(`serviço desconhecido: ${name} (válidos: ${Object.keys(SERVICES).join(', ')})`);
    const tag = pushTag(svc.repo);
    const buildContext = svc.context ?? '.';
    log(`build ${tag} (${svc.dockerfile}, contexto: ${buildContext})...`);
    run(`docker build -f ${svc.dockerfile} -t ${tag} ${buildContext}`);
    log(`push ${tag} -> registry local...`);
    run(`docker push ${tag}`);
  }
}

const RENDER = `kubectl kustomize --load-restrictor LoadRestrictionsNone ${OVERLAY}`;

function applyOverlay() {
  log('aplicando overlay local...');
  run('kubectl delete job aira-migrate -n aira --ignore-not-found');
  run(`${RENDER} | kubectl apply -f -`);
}

function waitRollout() {
  for (const name of Object.keys(SERVICES)) {
    log(`aguardando rollout de ${name}...`);
    if (!quiet(`kubectl rollout status deploy/${name} -n aira --timeout=180s`)) {
      warn(`${name} não ficou Ready em 180s — verifique:  kubectl -n aira describe deploy/${name}`);
    }
  }
  log('aguardando Job de migration (aira-migrate)...');
  if (!quiet('kubectl wait --for=condition=complete job/aira-migrate -n aira --timeout=300s')) {
    warn('migration não concluiu — logs:  kubectl -n aira logs job/aira-migrate');
  }
}

function info() {
  console.log('');
  log('cluster pronto. Acessos:');
  console.log('  • api-gateway:  http://localhost:8088  (NodePort 30080)');
  console.log(`  • registry:     localhost:${REGISTRY_PORT}  (espelha ${ECR_HOST})`);
  console.log('  • pods:         kubectl -n aira get pods');
  console.log('  • logs:         kubectl -n aira logs deploy/api-app -f');
}

const [, , cmd, ...rest] = process.argv;
const targets = rest.length ? rest : Object.keys(SERVICES);

switch (cmd) {
  case 'up':
    requireTooling();
    ensureDeps();
    ensureRegistry();
    ensureCluster();
    wireRegistryToCluster();
    buildAndPush(targets);
    applyOverlay();
    waitRollout();
    info();
    break;
  case 'images':
    requireTooling();
    if (!clusterExists()) die(`cluster ${CLUSTER} não existe — rode "up" primeiro.`);
    ensureRegistry();
    buildAndPush(targets);
    log('imagens no registry. Reinicie os pods:  kubectl -n aira rollout restart deploy');
    break;
  case 'apply':
    requireTooling();
    if (!clusterExists()) die(`cluster ${CLUSTER} não existe — rode "up" primeiro.`);
    applyOverlay();
    waitRollout();
    info();
    break;
  case 'status':
    requireTooling();
    console.log('cluster kind:', clusterExists() ? CLUSTER : '(nenhum aira-local)');
    if (clusterExists()) run('kubectl -n aira get pods,svc,jobs');
    break;
  case 'down':
    requireTooling();
    if (clusterExists()) run(`kind delete cluster --name ${CLUSTER}`);
    else log('nada a remover.');
    log(`(registry ${REGISTRY} e deps do compose permanecem; remova com "docker rm -f ${REGISTRY}")`);
    break;
  default:
    console.log('uso: node scripts/dev/eks-local.mjs <up|images|apply|status|down> [serviços...]');
    process.exit(1);
}
