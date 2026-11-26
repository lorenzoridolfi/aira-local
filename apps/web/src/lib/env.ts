// Centraliza acesso ao Vite env — evita `(import.meta as any).env` espalhado
// e dá um único ponto para tipagem/mock em testes.
//
// Vite faz tree-shake do código quando IS_DEV é falso em build de prod (a
// constante é resolvida estaticamente via import.meta.env.DEV).

export const IS_DEV: boolean = import.meta.env.DEV;
export const IS_PROD: boolean = import.meta.env.PROD;

export const API_BASE: string =
  import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

export const GOOGLE_CLIENT_ID: string =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';

// Chave pública do reCAPTCHA v3 — obtida em google.com/recaptcha/admin.
// Deve ser a "Site Key" (não a Secret Key, que fica no api-auth).
export const RECAPTCHA_SITE_KEY: string =
  import.meta.env.VITE_RECAPTCHA_SITE_KEY ?? '';

// Mock de endpoints HTTP para dev local sem backend (ligado por VITE_USE_MOCKS=1
// no .env.local). Gated por IS_DEV → impossível ligar em build de produção; e
// desligado em modo de teste (unit tests mockam o fetch por conta própria).
export const USE_MOCKS: boolean =
  IS_DEV &&
  import.meta.env.MODE !== 'test' &&
  import.meta.env.VITE_USE_MOCKS === '1';

export const WEBSOCKET_URL: string =
  import.meta.env.VITE_WEBSOCKET_URL ?? '';

// Lab/dev apenas, via VITE_AI_SQUAD=1 no .env.local. Liga o caminho de triagem
// real (/squad/sessions/analyze) e a execução do squad no api-ai-squad. As
// chamadas vão SEMPRE pela api-gateway (API_BASE / VITE_API_URL): o front nunca
// fala com o serviço :5803 direto — o gateway faz o proxy de /squad/*.
export const AI_SQUAD_ENABLED: boolean =
  IS_DEV && import.meta.env.VITE_AI_SQUAD === '1';

// Rollout do fluxo ASSÍNCRONO de geração de personas (POST /personas/orquestracao
// -> SQS -> lambdas -> Redis), no lugar do SSE síncrono de /personas/gerar-direto.
// Os dois caminhos coexistem: esta flag escolhe qual a tela de criação usa.
//
// NÃO é gated por IS_DEV, ao contrário de AI_SQUAD_ENABLED: o objetivo é
// justamente poder ligar em homolog antes de produção. Default OFF.
export const PERSONAS_ASYNC_ENABLED: boolean =
  import.meta.env.VITE_PERSONAS_ASYNC === '1';

// Base RELATIVA (para o `apiFetch`) das TRÊS rotas versionadas do motor: criar a sessão,
// emitir o ticket do SSE e abrir o stream. Aponta para a v2 — o motor portado do
// aira-demo-febraban. Ver .specs/features/squad-endpoints-v2/.
//
// ⚠ CONSTANTE, não variável de ambiente. A versão do motor é decisão de CÓDIGO: um build
// do front fala com uma versão, e trocar de versão é um commit revisável, não uma variável
// que diverge entre ambientes sem deixar rastro no diff.
//
// ⚠ SÓ ESTAS TRÊS mudam de prefixo. Ler, listar, renomear, excluir, conversar e aprovar
// continuam nas rotas da v1, porque as duas versões gravam nas MESMAS tabelas — as rotas de
// leitura da v1 servem as sessões das duas. Catálogo e triagem idem: nem existem na v2.
//
// ⚠ A v2 roda SEMPRE em modo autônomo (sem gate HITL): o `approve` é rota da v1 e
// relançaria o motor da v1 na retomada. Por isso `createSquadSession` não envia `hitl`.
export const SQUAD_RUN_BASE = '/squad/v2';

// Base do api-ai-squad (Crew Engine) vista pelo front: SEMPRE via api-gateway
// (API_BASE), que faz proxy de `/squad/*` ÍNTEGRO ao serviço (o serviço serve as
// rotas sob `/squad`, não `/api`). Logo as chamadas ficam `${CREW_ENGINE_URL}/sessions`,
// `.../{id}/stream`, etc. O front nunca fala com o serviço :5803 direto.
//
// URL ABSOLUTA, usada pelo `EventSource` (que não passa pelo `apiFetch`) — por isso ela
// segue a versão: o stream é uma das três rotas versionadas.
export const CREW_ENGINE_URL: string = `${API_BASE}${SQUAD_RUN_BASE}`;

// Motor real (Crew Engine) SEMPRE ligado: o front fala com o backend
// (via api-gateway) em qualquer ambiente. Antes era gated por
// `IS_DEV && VITE_CREW_ENGINE === '1'` (dev/lab apenas); a regra foi
// removida para que os fluxos mock deixem de ser o caminho de produção.
export const CREW_ENGINE_ENABLED = true;

// O seletor Manual/Auto da sessão (`RunModeToggle`, no composer da home, da
// triagem e da sala) fica FORA da tela na V1 (16/10): toda sessão nasce em
// Manual, e quem decide onde o squad para é o autor, no Squad Studio ("A fase
// tem validação humana (HITL)?"). O motor não muda: `mode` segue no contrato
// e o `PATCH /mode` segue respondendo, só fica sem chamador. Sem o Auto, a
// validação opcional e a obrigatória param igual, então o checkbox "A validação
// é obrigatória para o usuário" do cartão da fase também fica fora, atrás desta
// mesma chave: ligar devolve os dois (V2).
export const RUN_MODE_TOGGLE_ENABLED = false;

// Liga as squads preview ("Em breve") na vitrine da biblioteca, junto das
// squads live do motor. Desligadas por padrão; VITE_PREVIEW_SQUADS=1 no
// .env.local (ou no ambiente do build da demo) para exibi-las.
export const PREVIEW_SQUADS_ENABLED: boolean =
  import.meta.env.VITE_PREVIEW_SQUADS === '1';

// Item "Baixar auditoria" no card de sessão. Portado do
// aira-demo-febraban, onde pareia com CREW_AUDIT_LOG=1 no motor do demo.
//
// ⚠️ DESLIGADO E ASSIM DEVE FICAR até o backend publicar a rota. O api-ai-squad
// (`src/routes/sessions.py`) expõe sessions, stream, chat, approve e hitl —
// `/sessions/{id}/logs.md` NÃO existe lá. Ligar esta env antes disso troca o
// item ausente por um 404 na cara do usuário. O default-off está travado por
// teste em SquadSessionsActivity.audit.test.tsx.
export const AUDIT_EXPORT: boolean = import.meta.env.VITE_AUDIT_EXPORT === '1';
