/**
 * Os cinco blocos do plano como LISTA — a fonte única do índice e das âncoras.
 *
 * Os blocos são uma ordem de pensamento (§6.5) e já eram numerados; o que
 * faltava era um endereço para cada um. Com a barra de vistas do compor
 * (2026-09-05), a linha de cima do cabeçalho passou a navegar pelo plano, e
 * duas listas — uma no índice, outra nos `PlanBlock` — divergiriam na primeira
 * renumeração.
 *
 * Seis de 2026-09-10 (fim do dia) a 11/09: o Entregável entrou entre o
 * Processo e o Orquestrador. A §6.5 pergunta "o que a sessão entrega" logo
 * depois de "como", e a chave (`entregavel.modulos`, ✅ no motor) só se
 * editava no canva — o bloco 5 conferia um entregável que o plano nunca
 * tinha escolhido.
 *
 * Cinco desde 2026-09-11: o bloco Orquestrador saiu. Ele tinha duas coisas,
 * e nenhuma era dele: a Postura, que o motor injeta em todo mundo da mesa
 * ("Regras da mesa" de 11/09 a 15/09, hoje "Regras do squad", no bloco 2), e
 * o roteiro por fase, que é uma linha
 * do mapa de tarefas de cada fase (virou a linha do orquestrador em "Quem
 * participa", no bloco 3). O usuário viu o bloco como contraditório com a
 * tarefa da fase; era o mesmo dado em dois lugares.
 *
 * ⚠ Os rótulos AQUI são curtos porque são de índice; o título do bloco nomeia o
 * assunto por inteiro ("Objetivo central", "O processo"). O bloco 2 é a
 * exceção desde 2026-09-15: índice e título dizem a mesma palavra, "Agentes"
 * — o usuário achou "na mesa" redundante no título de quem já está debaixo
 * do rótulo "Agentes" no índice.
 */

import type { ComposeNodeId } from "../compose/compose-tree";

export interface PlanNavItem {
  /** Sufixo do `id` do `<section>` — a âncora para onde a aba rola. */
  id: string;
  /** Rótulo da aba. */
  label: string;
  /** O número do bloco, que é a ordem em que o plano se pensa. */
  numero: number;
}

export const PLAN_NAV: PlanNavItem[] = [
  { id: "sobre", label: "Sobre", numero: 1 },
  /* "Agentes" desde 2026-09-15 (era "Mesa", 04/09 a 15/09, para não colidir
     com a seção Agentes da biblioteca). O usuário decidiu que o índice fala
     de QUEM está no bloco, como o título ("Agentes", antes "Agentes na
     mesa"); o `id` continua "mesa" — é endereço interno, não texto de tela,
     e mudá-lo quebraria toda âncora e teste que aponta para o bloco. */
  { id: "mesa", label: "Agentes", numero: 2 },
  { id: "processo", label: "Processo", numero: 3 },
  /* "Pausas" era o bloco 4 e saiu em 2026-09-10: virou o ícone de checkpoint
     na fila do bloco 3 (ef7b7a33) mais a contagem no resumo dele. Um bloco só
     de leitura, listando as mesmas fases que o bloco acima já lista, cobrava
     uma parada da rolagem para dizer o que agora se lê na própria linha.

     Em português corrente, e não "HITLoop"/"Guardrails" (2026-09-04): o
     índice é a primeira coisa que se lê, e sigla de engenharia ali é o P13
     falhando na porta. */
  { id: "entregavel", label: "Entregável", numero: 4 },
  /* O id `guardrails` virou `verificacao` em 2026-09-10 (fim do dia): id é
     âncora, mas âncora que nomeia um conteúdo que não existe mais confunde
     quem lê o DOM. Nenhuma URL apontava para ele. O `orquestrador` que
     ficava entre os dois saiu em 11/09 (ver o cabeçalho). */
  { id: "verificacao", label: "Verificação", numero: 5 },
];

/** O `id` do elemento do bloco no DOM — o alvo do `scrollIntoView`. */
export function planBlockElementId(id: string): string {
  return `plano-bloco-${id}`;
}

/**
 * Em que bloco do plano mora um nó da árvore do compor, e em que fase, quando
 * é uma. É o destino do "Ir para o campo" da revisão (`anchorForFieldPath` dá
 * o nó; daqui sai para onde a faixa desliza).
 *
 * Substitui o `page-nav.ts` do canva (2026-09-11), que dizia qual BLOCO DO
 * CANVAS enquadrar. Com o canva fora da v1, o campo apontado por um achado
 * mora num slide do plano, e a fase apontada é a que a fila do bloco 3 abre.
 *
 * `def:posture` vai para a Mesa, e não para o Sobre: a postura é "Regras da
 * mesa" desde 11/09, abaixo da lista de quem senta.
 */
export function blocoDoCampo(id: ComposeNodeId): { bloco: string; fase: string | null } {
  if (id.startsWith("phase:")) return { bloco: "processo", fase: id.slice("phase:".length) };
  if (id === "group:process") return { bloco: "processo", fase: null };
  if (id === "def:posture" || id === "group:cast" || id.startsWith("cast:")) {
    return { bloco: "mesa", fase: null };
  }
  if (id === "result:deliverable") return { bloco: "entregavel", fase: null };
  if (id === "group:result" || id.startsWith("result:")) return { bloco: "verificacao", fase: null };
  return { bloco: "sobre", fase: null };
}

/**
 * O nó do Code que um bloco do plano acende: o inverso de `blocoDoCampo`,
 * para o sumário servir às duas vistas do Workflows (2026-09-11). Cada bloco
 * tem UM nó de entrada; a fase, quando escolhida no galho, é `phase:<id>` e
 * não passa por aqui.
 */
export function campoDoBloco(bloco: string): ComposeNodeId {
  if (bloco === "mesa") return "group:cast";
  if (bloco === "processo") return "group:process";
  if (bloco === "entregavel") return "result:deliverable";
  if (bloco === "verificacao") return "result:gate";
  return "def:identity";
}

/**
 * Qual fase está aberta, dada a escolha e as fases que existem.
 *
 * SEMPRE uma (2026-09-09): a fila do bloco 3 é um `tablist`, e "nenhuma
 * marcada" não é estado que exista em abas. Sem escolha explícita, ou com a
 * escolhida apagada (proposta aplicada por cima, fase removida), vale a
 * primeira.
 *
 * Mora aqui, e não dentro do `PlanContent`, porque a resposta é lida em DOIS
 * lugares — a fila do bloco 3 e o galho do Processo no `PlanOutline` — e as
 * duas são a MESMA escolha (usuário, 10/09). Duas cópias da regra divergiriam
 * justamente no caso da fase apagada: a fila cai para a primeira e o galho
 * ficaria apontando para um id que não existe mais, apagando a marca da árvore
 * enquanto o formulário ao lado mostra uma fase.
 */
export function faseAbertaDoPlano(
  fases: readonly { phaseId: string }[],
  escolhida: string | null,
): string | null {
  if (escolhida && fases.some((f) => f.phaseId === escolhida)) return escolhida;
  return fases[0]?.phaseId ?? null;
}

/**
 * O plano é uma FAIXA de slides desde 2026-09-09, e não mais uma coluna.
 *
 * Cada bloco ocupa a largura inteira da área de leitura, e o índice da lateral
 * diz em qual slide a pessoa está — nunca dois blocos na tela ao mesmo tempo.
 * Era uma coluna rolável até aqui, com o índice acendendo pela "linha de
 * leitura" (uma folga abaixo do topo); com um bloco por tela essa régua deixou
 * de existir, porque não há mais "o bloco que cruzou a linha".
 *
 * A faixa NÃO se arrasta desde 2026-09-10: ela só anda por comando (o sumário,
 * o `Continuar` do pé, e as setas ← →), sempre por `scrollToPlanBlock`. O
 * `overflow-x` é `hidden`, que barra o gesto e mantém o `scrollTo`.
 *
 * `data-plan-track` (a faixa) e `data-plan-slide` (cada slide) são o contrato
 * entre o `PlanContent`, que os escreve, e as funções daqui, que os leem: sem
 * eles a navegação teria de conhecer as classes do layout para se achar.
 */
const TRILHA = "[data-plan-track]";
const SLIDE = "[data-plan-slide]";

/**
 * Desliza a faixa até o slide do bloco.
 *
 * `scrollIntoView` NÃO serve aqui, e foi medido na tela em 2026-09-05, quando
 * o plano ainda era coluna: o elemento ficava com o container em `scroll: 0`
 * depois da chamada. Quem precisa se mexer é o container rolável, e é nele que
 * se escreve — o que continua valendo agora que o eixo é o horizontal.
 *
 * O delta sai de `getBoundingClientRect`, e não de `offsetLeft`: o
 * `offsetParent` do slide não é a faixa, então `offsetLeft` mediria a partir
 * de outra coisa.
 */
export function scrollToPlanBlock(id: string): void {
  const el = document.getElementById(planBlockElementId(id));
  const slide = el?.closest<HTMLElement>(SLIDE);
  const trilha = slide?.closest<HTMLElement>(TRILHA);
  if (!slide || !trilha) {
    el?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
    return;
  }
  const delta = slide.getBoundingClientRect().left - trilha.getBoundingClientRect().left;
  trilha.scrollTo({ left: trilha.scrollLeft + delta, behavior: "smooth" });
}

const CAMPO = "input:not([type=hidden]):not(:disabled), textarea:not(:disabled), [role='combobox']";
const FOCAVEL = `${CAMPO}, button:not(:disabled)`;

/** Onde mora, na tela do plano, o campo que um achado aponta. `null` é "o bloco
    inteiro": vale o primeiro campo de digitar dele. */
function alvoDoCampo(fieldPath: string): (() => Element | null) | null {
  const [raiz, sub, resto] = fieldPath.split(".");
  const q = (sel: string) => () => document.querySelector(sel);
  const botao = (bloco: string, texto: string) => () =>
    Array.from(document.getElementById(planBlockElementId(bloco))?.querySelectorAll("button") ?? []).find(
      (b) => b.textContent?.trim() === texto,
    ) ?? null;
  if (raiz === "identidade" && sub === "nome") return q("input[aria-label='Nome do squad']");
  if (raiz === "contexto" || raiz === "context") return q("#studio-squad-context");
  if (raiz === "elenco") return sub ? q(`[data-role="${CSS.escape(sub)}"]`) : botao("mesa", "Adicionar assento");
  if (raiz === "processo") return q("[aria-label='Processo do squad']");
  if (raiz === "fases" && sub && sub !== "participacao") {
    return resto === "nome" ? q("[aria-label^='Nome da fase']") : q(`#phase-task-${CSS.escape(sub)}`);
  }
  if (raiz === "verificacao") return q("#studio-gate-rubric");
  /* "entregavel" não tem campo desde 05/11 (o `Escolher template` saiu): vale
     o primeiro campo do bloco. */
  return null;
}

/**
 * Põe o foco no campo que um achado aponta (21/10): o "Ir para o campo" só
 * deslizava até o bloco, e a pessoa ainda tinha de achar o campo nele. Roda
 * depois de `scrollToPlanBlock`, com `preventScroll` para não brigar com a
 * rolagem suave da faixa. Sem o campo na tela (assento sem botão, template já
 * escolhido), vale o primeiro campo de digitar do bloco, e depois o primeiro
 * botão.
 */
export function focarCampo(fieldPath: string, bloco: string): void {
  const alvo = alvoDoCampo(fieldPath)?.();
  const doBloco = document.getElementById(planBlockElementId(bloco));
  const el =
    (alvo?.matches(FOCAVEL) ? alvo : alvo?.querySelector(FOCAVEL)) ??
    doBloco?.querySelector(CAMPO) ??
    doBloco?.querySelector(FOCAVEL);
  (el as HTMLElement | null | undefined)?.focus({ preventScroll: true });
}

/**
 * Qual bloco o índice acende, dada a posição da faixa.
 *
 * Regra: o slide ativo é o que ocupa o MEIO da área de leitura. Parada, a
 * faixa deixa o meio dentro de um slide inteiro; durante a animação do
 * `scrollTo` o índice troca na metade do caminho, que é quando o olho já
 * mudou de bloco.
 *
 * Some daqui tudo o que a coluna exigia: não há mais "linha de leitura" (um
 * bloco por tela não cruza nada) nem caso especial de "chegou ao fim" (o
 * último slide tem a mesma largura dos outros, então o snap o entrega inteiro,
 * ao contrário do último bloco curto, que nunca alcançava a linha).
 *
 * Função pura para poder ser testada sem DOM: quem mede é o `PlanContent`.
 */
export interface BlockOffset {
  id: string;
  /** Início do slide relativo ao início do conteúdo rolável da faixa. */
  left: number;
}

export function activePlanBlock(
  blocos: readonly BlockOffset[],
  scroll: { left: number; viewport: number },
): string | null {
  if (blocos.length === 0) return null;

  /* Viewport ainda sem medida (jsdom, ou antes do primeiro layout) degrada
     para o começo da faixa, que acende o primeiro slide — nunca o último. */
  const meio = scroll.left + scroll.viewport / 2;
  let ativo = blocos[0].id;
  for (const bloco of blocos) {
    if (bloco.left <= meio) ativo = bloco.id;
    else break;
  }
  return ativo;
}
