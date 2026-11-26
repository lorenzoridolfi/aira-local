import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Loader2, Pencil, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

import { Button } from "@aira/ui/components/button";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Textarea } from "@aira/ui/components/textarea";

import { StudioNotFound } from "../StudioNotFound";
import { loadModulosCorpus } from "../lib/modulos";
import { sugestoesDeValidacao } from "../lib/validacao-humana";
import { useStudioStore } from "../lib/studio-store";
import type { StudioRecipe, StudioSquad } from "../lib/studio-types";
import { faseParaFicha, receitaDoSquad, type FaseV3 } from "../lib/squad-ficha-v3";
import { mesaParaFicha, sobreParaFicha, type MesaV3, type SobreV3 } from "../lib/salvar-fases-v3";
import { useProporSquad } from "../lib/propor-context";
import { politicaDeFonte } from "../compose/sections/BuscaNaWebDoSquad";
import { CastSection } from "../compose/sections/CastSection";
import { ContextSection } from "../compose/sections/ContextSection";
import { DeliverableSummary } from "../deliverable/DeliverableSummary";
import { templateDoSquad } from "../lib/templates";
import { QualityGateSection } from "../compose/sections/QualityGateSection";
import { RoteiroDeChatSection } from "../compose/sections/RoteiroDeChatSection";
import type { EnsaioDoRoteiro, ProporRoteiro } from "./use-propor-roteiro";
import { aplicarElo } from "../compose/sections/objective-chain";
import { describePhase, facesByRole } from "../compose/page/phase-module";
import { PhaseSection } from "../compose/sections/PhaseSection";
import { DECISION_PLACEHOLDER, DECISION_QUESTION } from "../create/decision-question";
import { PlanBlock } from "./PlanBlock";
import { ProcessoEmAbas } from "./ProcessoEmAbas";
import { ProcessDoors } from "./ProcessDoors";
import { ProcessSelect } from "./ProcessSelect";
import { ProposalDialog } from "./ProposalDialog";
import { aplicarProposta, diffDaProposta } from "./aplicar-proposta";
import type { ProporSquad, SquadProposal } from "./proposal";
import { proporDoAcervo } from "./propose";
import { modoDaTela, squadDaTela } from "./squad-da-tela";
import { idDaFase } from "./propostos";
import { rankRecipes } from "./rank-recipes";
import type { RecipeOption } from "../compose/page/SwitchRecipeDialog";
import {
  PLAN_NAV,
  activePlanBlock,
  faseAbertaDoPlano,
  planBlockElementId,
  scrollToPlanBlock,
  type BlockOffset,
  type PlanNavItem,
} from "./plan-nav";
import { fasesEmOrdem, planBlockStates } from "./plan-summary";

/**
 * O CONTEÚDO do plano — as cinco perguntas da §6.5, sem saber de onde vem o
 * estado que ele edita.
 *
 * Desde 2026-09-04 o plano é a vista Plano da aba Workflows do compor, e
 * desde 11/09 a única: o canva saiu da v1. Recebendo o estado por prop, o
 * compor entrega o RASCUNHO — o mesmo das outras abas —, com o Ctrl+Z dele.
 *
 * A barra do workflow NÃO entra aqui desde 09/09: desde 14/09 ela mora no
 * topo da coluna do compor, acima do sumário.
 *
 * O terceiro caminho da §6.5 ("descrever o trabalho e deixar o assistente
 * propor") mora no pé do bloco 1 desde 2026-09-08: `Sugerir squad` lê a
 * decisão, o objetivo, a verdade e a descrição, e devolve mesa, processo e
 * entregável INTEIROS, no mesmo plano, cada peça com o selo "proposto" e o
 * motivo no `rationale`. Substitui, não completa (decisão do usuário: "a
 * versão completa"); por isso o diálogo quando há mesa ou processo a perder,
 * e o `aplicar` num passo só do desfazer. Era o "Gerar com IA" do card da
 * aba Squad (`ProposeDraft`), que só preenchia os três elos com um exemplo.
 */
export function PlanContent({
  squad,
  recipe,
  savedAt,
  setSquad,
  setRecipe,
  propostos,
  aplicar,
  propor,
  opcoesDeProcesso,
  onSwitchRecipe,
  onAddPhase,
  onRemovePhase,
  onBack,
  onOpenMethods,
  proporRoteiro = null,
  ensaioDoRoteiro = null,
  onActiveBlockChange,
  faseEscolhida,
  onEscolherFase,
  assentoDestacado,
  outrosNoProcesso,
  onEditAgent,
  onSalvarProcesso,
  onSalvarSobre,
  onPersistirSquadNovo,
  onSalvarAgentes,
  onSalvarEntregavel,
  componentesDoBanco,
  gera,
  processoOriginal = null,
}: {
  squad: StudioSquad | null;
  recipe: StudioRecipe | null;
  savedAt: string | null;
  setSquad: (updater: (atual: StudioSquad) => StudioSquad) => void;
  setRecipe: (updater: (atual: StudioRecipe) => StudioRecipe) => void;
  /** As peças que a proposta escreveu e ninguém tocou (o selo "proposto"). */
  propostos: ReadonlySet<string>;
  /** Grava squad e processo num passo do desfazer e liga o selo. */
  aplicar: (squad: StudioSquad, recipe: StudioRecipe, propostos: string[]) => void;
  /** Quem produz a proposta. Default: o stub sobre o acervo; o teste injeta. */
  propor?: ProporSquad;
  /** A chamada à Flint pelo roteiro de chat do bloco 5 (29/10), com o token de quem
      autora (`useProporRoteiroDeChat`, no `ComposeView`). `null` = sem sessão: o cartão
      não propõe sozinho e o autor escreve as linhas à mão. */
  proporRoteiro?: ProporRoteiro | null;
  /** O ensaio do roteiro contra uma sessão concluída (`useEnsaioDoRoteiro`, no
      `ComposeView`). `null` = sem token ou sem cliente: a seção Ensaio não aparece. */
  ensaioDoRoteiro?: EnsaioDoRoteiro | null;
  /** Os OUTROS processos do acervo (sem o próprio), para o bloco 3 em branco. */
  opcoesDeProcesso: RecipeOption[];
  onSwitchRecipe: (slug: string) => void;
  /** Abre o diálogo de primeira fase de quem embute o plano. */
  onAddPhase: () => void;
  /** Apagar a fase aberta no bloco 3. Quem confirma é o chamador — o diálogo
      de "e o que aponta para ela?" é do compor, não deste formulário. */
  onRemovePhase: (phaseId: string) => void;
  /** Volta para a prateleira. Ausente = embutido, e o header de fora já volta. */
  onBack?: () => void;
  /** Leva à aba Métodos, onde os critérios da verificação (as rubricas) se
      criam e editam: o bloco 5 só escolhe entre eles (21/09). */
  onOpenMethods: () => void;
  /** Diz qual bloco a leitura alcançou — é o que acende o `PlanOutline` da
      lateral. Ausente quando o plano roda sem índice ao lado. */
  onActiveBlockChange?: (id: string) => void;
  /** A fase escolhida, quando quem manda nela é de fora — o galho do Processo
      no `PlanOutline` e esta fila são a MESMA escolha (usuário, 10/09).
      Ausente: a fila guarda a escolha sozinha, como no plano embutido. */
  faseEscolhida?: string | null;
  /** Avisa que a fila trocou de fase, para o galho da lateral acompanhar.
      `null` é o que sobra ao apagar a fase aberta: a fila cai para a primeira,
      e o galho tem de cair junto. */
  onEscolherFase?: (phaseId: string | null) => void;
  /** O assento que o "Ir para o campo" da revisão apontou: a linha dele na
      mesa acende (`CastSection.highlightRole`). Quem acendia era o canva, até
      11/09. */
  assentoDestacado?: string;
  /** Os OUTROS squads que rodam o mesmo processo (sem este). Aceito para o chamador do
      Plataform; a nota do processo do PC não o usa. */
  outrosNoProcesso?: { slug: string; name: string }[];
  /** O lápis da linha de um agente na mesa (Plataform): abre a ficha dele em edição. */
  onEditAgent?: (agentSlug: string) => void;
  /** Grava as fases no squad da v4 antes do `Continuar` do Processo sair do bloco
      (spec `studio-salvar-fases-v3`, 28/09). Devolve se deu certo: só então a faixa
      rola. Ausente (squad desta aba, que nunca foi ao banco), o `Continuar` só rola. */
  onSalvarProcesso?: (fases: FaseV3[]) => Promise<boolean>;
  /** Grava o bloco Sobre no squad da v4 quando se clica em `Sugerir squad` (28/09). */
  onSalvarSobre?: (sobre: SobreV3) => Promise<boolean>;
  /** O squad desta aba que o banco ainda não tem: o `Sugerir squad` o cria (`POST`) e
      devolve o par com o slug do banco, ou `null` se não gravou (07/10). */
  onPersistirSquadNovo?: (
    squad: StudioSquad,
    recipe: StudioRecipe,
  ) => Promise<{ squad: StudioSquad; recipe: StudioRecipe } | null>;
  /** Grava os agentes da mesa antes do `Continuar` dos Agentes (28/09). */
  onSalvarAgentes?: (mesa: MesaV3) => Promise<boolean>;
  /** Grava o template e a estrutura do entregável antes do `Continuar` do Entregável
      (22/10; a estrutura inteira desde 29/10). */
  onSalvarEntregavel?: (template: string | null) => Promise<boolean>;
  /** Os componentes publicados no banco e o `gera` dos métodos do banco (29/10), para o
      Editar do bloco 4 (`DeliverableSummary`). Ausentes, vale o catálogo do front. */
  componentesDoBanco?: ReadonlySet<string> | null;
  gera?: Record<string, string[]>;
  /** O processo do squad do acervo, quando o Workflows edita para um cliente (a cópia
      do cliente): cada popup da tarefa e da busca de "Quem participa" ganha o "Voltar
      ao original", com o que o acervo define naquela fase (23/10). */
  processoOriginal?: StudioRecipe | null;
}) {
  const { state, dispatch } = useStudioStore();
  /* A faixa de slides. Quem rola é ela, então é dela o `scrollLeft` que o
     índice lê e o `clientWidth` que a roda usa como passo. */
  const trilhaRef = useRef<HTMLDivElement>(null);
  const agentsBySlug = useMemo(
    () => new Map(state.agents.map((a) => [a.slug, a])),
    [state.agents],
  );

  const fases = useMemo(() => (recipe ? fasesEmOrdem(recipe) : []), [recipe]);
  /* A fase escolhida na fila do bloco 3, quando alguém escolheu uma. Quem
     manda na tela é o `faseAtiva` abaixo, que sempre resolve para alguma.

     A escolha vem de FORA quando há índice ao lado (2026-09-10): o galho do
     Processo no `PlanOutline` e esta fila mostram a mesma coisa, e enquanto
     eram dois estados clicar num não movia o outro — a árvore acendia a fase 2
     com o formulário ainda na 1. O estado local fica como o caso do plano
     embutido, que roda sem índice. */
  const [faseLocal, setFaseLocal] = useState<string | null>(null);
  const faseAberta = faseEscolhida !== undefined ? faseEscolhida : faseLocal;
  const escolherFase = (phaseId: string | null) => {
    setFaseLocal(phaseId);
    onEscolherFase?.(phaseId);
  };
  /* Fase que acaba de nascer abre sozinha. Criar e preencher são o mesmo
     gesto — é o motivo desta mudança existir: antes, criar uma fase no plano
     obrigava a ir ao canva para nomear o que se acabou de criar.

     Só quando aparece UMA: aplicar uma proposta traz o processo inteiro de
     uma vez, e abrir "a primeira das cinco" seria escolher por quem chegou. */
  const idsDasFases = useRef<string[] | null>(null);
  useEffect(() => {
    const ids = fases.map((f) => f.phaseId);
    const antes = idsDasFases.current;
    idsDasFases.current = ids;
    if (antes === null) return;
    const novas = ids.filter((id) => !antes.includes(id));
    if (novas.length === 1) escolherFase(novas[0]);
  }, [fases]);
  /* SEMPRE uma fase marcada (2026-09-09). A fila virou `tablist`, e "nenhuma
     marcada" não é um estado que exista em abas: o painel da direita é o
     conteúdo daquela aba, e sem escolha ele viraria uma coluna vazia ao lado
     de uma lista — a mesma coisa que a lateral de Agentes já tinha aprendido a
     não fazer. A regra mora no `plan-nav` porque o galho da lateral resolve a
     mesma pergunta e tem de dar a mesma resposta. */
  const faseAtiva = useMemo(
    () => faseAbertaDoPlano(fases, faseAberta),
    [faseAberta, fases],
  );
  /* Os rostos por assento — quem senta em cada `roleId` hoje. Mesma conta do
     canvas (`facesByRole`): a fase fala com assentos, e o formulário mostra o
     que isso significa em gente. */
  const rostosPorAssento = useMemo(
    () => (squad ? facesByRole(squad, agentsBySlug) : {}),
    [squad, agentsBySlug],
  );
  const resumoDasFases = useMemo(
    () =>
      recipe && squad
        ? fases.map((phase, i) =>
            describePhase({ phase, index: i + 1, roles: recipe.roles, squad, agentsBySlug }),
          )
        : [],
    [fases, recipe, squad, agentsBySlug],
  );

  /* Em que slide a faixa está. Desde 2026-09-10 a faixa só se move por
     COMANDO (clique no sumário, `Continuar`, seta do teclado), então isto não
     é mais "onde a pessoa rolou": é o efeito do último comando, medido no
     lugar onde ele de fato aconteceu. Fica em estado local porque a seta
     precisa saber de onde parte, e não só o sumário de fora. */
  const [blocoAtivo, setBlocoAtivo] = useState<string | null>(null);

  /* O scrollspy do índice: quem desliza é esta faixa, então é ela quem sabe em
     que slide a leitura está. O `PlanOutline` da lateral só recebe a resposta.

     `requestAnimationFrame` coalesce o evento: `scroll` dispara dezenas de
     vezes por gesto, e medir seis `getBoundingClientRect` em cada um faz
     layout thrash. Uma medição por quadro basta para o olho.

     Remede a cada quadro em vez de guardar os offsets: slides entram e saem da
     faixa enquanto se edita (o `mostra(i)` do preenchimento ordenado), e
     offsets cacheados na montagem apontariam para o lugar errado depois da
     primeira resposta. */
  useEffect(() => {
    const trilha = trilhaRef.current;
    if (!trilha) return;

    let quadro = 0;
    const medir = () => {
      quadro = 0;
      /* Sem layout (jsdom, ou antes do primeiro quadro) TODO slide mede zero, e
         uma faixa em que todos começam no mesmo ponto acende o ÚLTIMO pela
         régua do meio. Não saber é o estado honesto: `blocoAtivo` fica `null`,
         o sumário não acende ninguém e a seta parte do primeiro bloco. */
      if (!trilha.clientWidth) return;
      const base = trilha.getBoundingClientRect().left - trilha.scrollLeft;
      const blocos: BlockOffset[] = [];
      for (const item of PLAN_NAV) {
        const el = document.getElementById(planBlockElementId(item.id));
        const slide = el?.closest<HTMLElement>("[data-plan-slide]");
        if (slide) {
          blocos.push({ id: item.id, left: slide.getBoundingClientRect().left - base });
        }
      }
      const aceso = activePlanBlock(blocos, {
        left: trilha.scrollLeft,
        viewport: trilha.clientWidth,
      });
      if (aceso) setBlocoAtivo(aceso);
    };
    const agendar = () => {
      if (quadro) return;
      quadro = requestAnimationFrame(medir);
    };

    medir();
    trilha.addEventListener("scroll", agendar, { passive: true });
    return () => {
      trilha.removeEventListener("scroll", agendar);
      if (quadro) cancelAnimationFrame(quadro);
    };
  }, []);

  /* O sumário de fora recebe a resposta, e só. Separado da medição porque a
     medição agora serve a dois leitores (ele e a seta do teclado), e nem toda
     superfície que monta o plano tem índice ao lado. */
  useEffect(() => {
    if (blocoAtivo && onActiveBlockChange) onActiveBlockChange(blocoAtivo);
  }, [blocoAtivo, onActiveBlockChange]);

  /* As quatro setas viram a página do plano: ← e ↑ voltam, → e ↓ avançam.
     O eixo do gesto é o horizontal, mas o do PLANO é a ordem da §6.5, que se
     lê de cima para baixo — quem pensa "próxima pergunta" alcança ↓ tanto
     quanto →, e as duas levam ao mesmo lugar.

     A faixa deixou de virar sozinha na rolagem (2026-09-10): quem manda nela é
     o COMANDO — clicar no sumário, clicar em `Continuar`, ou estas teclas.
     A roda do mouse voltou a fazer o que faz em qualquer página, rolar o
     conteúdo do bloco que está à vista, e é por isso que ela saiu daqui: com
     um bloco por tela, "rolar" e "trocar de bloco" são dois gestos, e juntá-los
     fazia o plano andar quando a pessoa só queria ler o fim do Processo.

     A guarda do alvo é o que separa navegar de digitar. O bloco 1 é um
     formulário inteiro, e ali a seta pertence ao cursor; o mesmo vale para a
     fila de fases do bloco 3, que é um `tablist` com navegação por seta
     própria, e para qualquer diálogo aberto por cima. Com modificador a tecla
     é do navegador (voltar/avançar no histórico), nunca nossa. */
  useEffect(() => {
    /* Quem já usa seta para outra coisa. `dialog` cobre o popup do assento e o
       de escalar agente: com um deles aberto, o plano atrás não anda. */
    const COME_SETA =
      'input, textarea, select, [contenteditable=""], [contenteditable="true"],' +
      ' [role="tablist"], [role="tab"], [role="radiogroup"], [role="listbox"],' +
      ' [role="combobox"], [role="slider"], [role="menu"], [role="dialog"]';

    /* ↑ e ↓ entram no mesmo mapa que ← e →, e não como rolagem: a faixa é o
       único rolável da tela e o eixo dela é o X, então sem isto as duas teclas
       não faziam nada. Quem rola na vertical é o slide, e ele responde à roda,
       que é o gesto de quem está lendo. */
    const PASSO: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    };

    const naTecla = (e: KeyboardEvent) => {
      const passo = PASSO[e.key];
      if (!passo) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.target instanceof HTMLElement && e.target.closest(COME_SETA)) return;

      /* Os blocos MONTADOS, na ordem do plano: o preenchimento é ordenado, e a
         seta não pula para um bloco que ainda não se pode responder. Lê o DOM
         em vez de `mostra(i)` pelo mesmo motivo do `medir` acima, e porque é a
         mesma pergunta que o `irPara` já faz antes de deslizar. */
      const ids = PLAN_NAV.map((n) => n.id).filter((id) =>
        document.getElementById(planBlockElementId(id)),
      );
      const daqui = ids.indexOf(blocoAtivo ?? ids[0]);
      const destino = ids[daqui + passo];
      if (!destino) return;

      e.preventDefault();
      setIrPara(destino);
    };

    window.addEventListener("keydown", naTecla);
    return () => window.removeEventListener("keydown", naTecla);
  }, [blocoAtivo]);

  /* O bloco 3 em branco lista os processos pela decisão, e não por ordem
     alfabética: a barra listava "concept-ideation-sprint" primeiro porque
     começa com C. Lê a decisão do squad direto porque roda antes do early
     return, como todo hook aqui. */
  const decisaoParaRanking = squad?.objectiveChain?.decision ?? "";
  const portas = useMemo(() => {
    const porSlug = new Map(opcoesDeProcesso.map((o) => [o.slug, o]));
    return rankRecipes(
      state.recipes.filter((r) => porSlug.has(r.slug)),
      state.squads,
      decisaoParaRanking,
    ).map((r) => porSlug.get(r.recipe.slug)!);
  }, [opcoesDeProcesso, state.recipes, state.squads, decisaoParaRanking]);

  /* O processo do acervo de onde a cópia do squad veio, para a nota do bloco 3. */
  const processoDeOrigem =
    recipe?.origem && recipe.origem !== recipe.slug
      ? (state.recipes.find((r) => r.slug === recipe.origem) ?? null)
      : null;

  /* Sugerir squad. `pendente` é a proposta esperando o "Substituir" do
     diálogo; `ultimaOrigem` diz se a que entrou era exemplo (o stub), para a
     tela declarar isso. */
  /* O `Editar` do bloco 4: liga as ações da Estrutura ali mesmo. */
  const [editandoEntregavel, setEditandoEntregavel] = useState(false);
  const [sugerindo, setSugerindo] = useState(false);
  const [pendente, setPendente] = useState<SquadProposal | null>(null);
  const [ultimaOrigem, setUltimaOrigem] = useState<SquadProposal["origem"] | null>(null);

  /* Para onde a faixa deve deslizar assim que o bloco existir.
     Quem responde um bloco não deveria ter de procurar o próximo: o plano se
     lê na ORDEM da §6.5, e com um slide por tela o passo seguinte está fora
     da vista. `Sugerir squad` é o caso extremo — ele escreve mesa e processo
     de uma vez e deixava a pessoa parada no bloco 1, olhando um campo que já
     tinha respondido.

     Um estado, e não um `scrollToPlanBlock` direto no handler: o slide de
     destino pode não existir ainda no clique (a mesa só aparece com a decisão
     respondida), e rolar para um `id` que não montou é não rolar. O efeito
     depende de `squad`/`recipe` porque são eles que abrem os blocos: se o
     destino ainda não estava lá, a próxima escrita do rascunho traz o efeito
     de volta. */
  const [irPara, setIrPara] = useState<string | null>(null);
  useEffect(() => {
    if (!irPara) return;
    if (!document.getElementById(planBlockElementId(irPara))) return;
    scrollToPlanBlock(irPara);
    setIrPara(null);
  }, [irPara, squad, recipe]);

  /* O rascunho de AGORA, e não o do clique. A proposta do motor leva segundos (~11 s com
     a LLM real, 01/11), e o que se edita na espera (o nome, o Salvar) é do rascunho: a
     proposta entrava sobre o squad capturado no clique e apagava essas edições. */
  const rascunhoRef = useRef({ squad, recipe });
  useEffect(() => {
    rascunhoRef.current = { squad, recipe };
  });

  const entrarComProposta = (proposta: SquadProposal) => {
    const { squad: atual, recipe: receitaAtual } = rascunhoRef.current;
    if (!atual || !receitaAtual) return;
    const r = aplicarProposta(proposta, atual, receitaAtual, state.recipes, {
      agents: state.agents,
      methods: state.methods,
    });
    /* Os agentes novos nascem no acervo ANTES do rascunho apontar para eles:
       assento para agente inexistente é erro na revisão. Ficam em rascunho
       (§4.5) mesmo que a pessoa depois tire o assento. */
    for (const agente of r.agentesNovos) dispatch({ type: "agent/create", agent: agente });
    aplicar(r.squad, r.recipe, r.propostos);
    setUltimaOrigem(proposta.origem);
    setPendente(null);
    /* A proposta preencheu o bloco 1 inteiro; o que ela produziu está no 2. */
    setIrPara(PLAN_NAV[1].id);
    if (proposta.modo === "completar") {
      toast.success("Assentos vagos preenchidos", {
        description: "Cada agente diz o motivo. Tire o que não serve.",
      });
      return;
    }
    toast.success("Agentes e processo propostos", {
      description: "Cada peça diz o motivo. Tire o que não serve.",
    });
  };

  /* Quem produz a proposta: a injeção explícita (os testes), senão o motor que a
     `AuthoringBoundary` publicou, senão o stub sobre o acervo. */
  const proporPublicado = useProporSquad();
  const proporEfetivo = propor ?? proporPublicado ?? proporDoAcervo;

  const sugerir = async () => {
    if (!squad || !recipe) return;
    setSugerindo(true);
    /* O squad da tela vai junto (AD-49): com processo, o motor completa os assentos
       vagos e não mexe no resto; sem processo, compõe mantendo quem já senta. */
    let completando = false;
    try {
      /* O squad vai ao banco ANTES da sugestão (28/09): o squad desta aba é CRIADO
         (POST, slug = nome); o que já está no banco tem o Sobre regravado (PUT).
         Falhou, para aqui: o toast é de quem grava. */
      let alvo = { squad, recipe };
      if (onPersistirSquadNovo) {
        const gravado = await onPersistirSquadNovo(squad, recipe);
        if (!gravado) return;
        alvo = gravado;
      } else if (onSalvarSobre && !(await onSalvarSobre(sobreParaFicha(squad)))) {
        return;
      }
      const daTela = squadDaTela(
        alvo.squad,
        alvo.recipe,
        state.recipes,
        receitaDoSquad(alvo.squad.slug),
      );
      completando = modoDaTela(daTela) === "completar";
      const [proposta] = await proporEfetivo(
        {
          objectiveChain: squad.objectiveChain ?? { goal: "", decision: "", truth: "" },
          description: squad.description,
          context: squad.context,
          /* Sempre vazio desde que `Anexar` saiu do bloco 1 (2026-09-10): o
             contrato da proposta ainda tem o campo, e o stub nunca o leu. */
          anexos: [],
          squad: daTela,
        },
        {
          agents: state.agents,
          recipes: state.recipes,
          squads: state.squads,
          modulos: loadModulosCorpus(),
        },
        alvo,
      );
      if (!proposta) throw new Error("sem proposta");
      if (proposta.modo === "completo") {
        toast.info("Não há assento vago para sugerir", {
          description: "Todo assento do processo já tem agente.",
        });
        return;
      }
      /* Completar só acrescenta: nada some, então não há o que confirmar. */
      if (proposta.modo === "completar") {
        entrarComProposta(proposta);
        return;
      }
      /* Só há diálogo quando há o que perder, no rascunho de quando a proposta chegou. */
      const agora = rascunhoRef.current;
      const haOQuePerder =
        (agora.squad?.members.length ?? 0) > 0 || (agora.recipe?.phases.length ?? 0) > 0;
      if (haOQuePerder) setPendente(proposta);
      else entrarComProposta(proposta);
    } catch {
      toast.error("A sugestão não veio", {
        description: completando ? "O rascunho ficou como estava. Tente de novo." : "Tente de novo.",
      });
    } finally {
      setSugerindo(false);
    }
  };

  /* Chegou sem decisão? Decidido UMA vez, na montagem: enquanto se responde,
     o rótulo do campo é a pergunta inteira — e ele não pode trocar de texto
     no primeiro caractere digitado. */
  const [chegouSemDecisao] = useState(
    () => !(squad?.objectiveChain?.decision ?? "").trim(),
  );
  if (!squad || !recipe) return <StudioNotFound kind="squad" />;

  const decisao = squad.objectiveChain?.decision ?? "";
  /* O status/pendência dos cinco blocos vem da MESMA função que o sumário da
     lateral lê — inline aqui, as duas contas divergiriam na primeira regra que
     mudasse. */
  const estados = planBlockStates(squad, recipe);
  const bloco = (i: number) => estados[i];
  /* Só o bloco que já pode ser respondido aparece (2026-09-08): o plano em
     branco cresce conforme se responde, na ordem da §6.5. Num squad da
     biblioteca tudo está disponível e nada some. */
  const mostra = (i: number) => estados[i]?.disponivel !== false;

  const escreverElo = (campo: "goal" | "decision" | "truth", valor: string) =>
    setSquad((s) => ({ ...s, ...aplicarElo(s, campo, valor) }));

  /* A estrutura do entregável decide o CTA do bloco 4: com uma, `Editar` liga
     a edição dela no próprio bloco, sem sair do Workflows, e vira `Concluir
     edição` enquanto ela está ligada; sem nenhuma, não há CTA (05/11: o
     `Escolher template` saiu com o "Usar neste squad" da biblioteca). */
  const templateDoEntregavel = templateDoSquad(squad, recipe);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* A faixa. Os DOIS eixos ficam escondidos aqui: o Y porque quem rola na
          vertical é o bloco alto, dentro do seu slide; o X porque a faixa não
          se arrasta, ela obedece (`overflow-x-hidden` continua rolável por
          `scrollTo`, que é o único jeito de ela andar desde 2026-09-10). Foi o
          que tirou a barra de rolagem horizontal do pé da tela, que convidava
          a um gesto cujo resultado ninguém pedia.

          `snap-mandatory` fica: mesmo com a rolagem sendo só nossa, é ele que
          realinha a faixa num slide inteiro quando a janela muda de tamanho. */}
      <div
        ref={trilhaRef}
        data-plan-track
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-hidden overflow-y-hidden"
      >
        <Slide id={PLAN_NAV[0].id}>
        {/* O cabeçalho mora no topo do PRIMEIRO slide e rola com ele (usuário,
            14/09). Até ali ficava acima da faixa, fixo, porque valia para o
            plano inteiro e guardava a saída para o canva; o canva saiu em 11/09,
            e fixo ele ficava parado enquanto o Processo rolava por baixo. Nos
            outros slides não há título: o seletor do header já diz o squad.
            `pt-2` completa os 24px do topo que ele tinha fora da faixa. */}
        <div className="flex flex-col gap-4 pt-2">
          {onBack && (
            <Button variant="ghost" size="xs" className="-ml-2 w-fit" onClick={onBack}>
              <ArrowLeft className="size-3.5" />
              Voltar para squads
            </Button>
          )}

          {/* O nome é campo, e não título: o squad em branco chega aqui sem nome,
              e nomear é a primeira coisa que se faz. É o `Input` do DS em forma
              fantasma — borda e fundo transparentes, e o padding de sempre puxado
              para fora com a margem negativa, para o texto alinhar com os blocos
              em repouso e ter respiro quando a borda aparece no hover e no foco.
              Antes o padding era zero, e o texto encostava na borda. */}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Nome do squad"
              placeholder="Nome do squad"
              value={squad.name}
              onChange={(e) => setSquad((s) => ({ ...s, name: e.target.value }))}
              className="-mx-2 h-9 min-w-0 flex-1 border-transparent bg-transparent px-2 text-lg font-semibold shadow-none"
            />
            {/* Sem chip de Rascunho/Ativa aqui: a situação do squad é do header
                do compor, na mesma tela, e repetida no título eram dois chips
                iguais (usuário, 2026-09-11). */}
            {savedAt && (
              <span className="text-xs text-muted-foreground">
                Salvo às{" "}
                {new Date(savedAt).toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
          </div>
        </div>
        <PlanBlock
          id={planBlockElementId(PLAN_NAV[0].id)}
          numero={1}
          titulo="Objetivo central"
          status={bloco(0)?.status}
          acao={
            /* `secondary`, como o Continuar e o Editar dos outros blocos
               (21/10): o primário da tela é o Salvar do header. O giro é o
               `isLoading` do DS, o mesmo do Gerar personas. */
            <Button
              size="sm"
              variant="secondary"
              disabled={!decisao.trim()}
              isLoading={sugerindo}
              onClick={sugerir}
            >
              {sugerindo ? "Sugerindo…" : ultimaOrigem ? "Sugerir de novo" : "Sugerir squad"}
            </Button>
          }
          pendente={bloco(0)?.pendente}
        >
          <div className="grid gap-5">
            {/* A primeira pergunta da §6.5 é feita em /new e, se ficou sem
                resposta, de novo AQUI — no lugar onde a decisão mora. É o
                mesmo campo em dois momentos: chegando sem decisão, o rótulo é
                a pergunta inteira, com o texto de /new (uma fonte,
                `create/decision-question.ts`); com decisão, é o rótulo curto
                de quem já sabe o que o campo é. */}
            <div className="grid gap-2">
              {chegouSemDecisao ? (
                <Label htmlFor="plano-decisao" className="text-base font-semibold">
                  {DECISION_QUESTION}
                </Label>
              ) : (
                <Label htmlFor="plano-decisao">Decisão que esta sessão apoia</Label>
              )}
              <Textarea
                id="plano-decisao"
                rows={2}
                value={decisao}
                placeholder={DECISION_PLACEHOLDER}
                onChange={(e) => escreverElo("decision", e.target.value)}
              />
            </div>

            {/* Os outros dois elos do Alvo da sessão. O bloco 1 é só o
                objetivo desde 09/09: "o que a sessão entrega" saiu daqui
                porque o entregável ganhou seção própria no compor
                (`sections/DeliverableSection`), e listá-lo também aqui era a
                mesma coisa dita em dois lugares que divergem. */}
            {/* Os rótulos da tela são do Edu (21/10): "Objetivo final" e
                "Resultado esperado". Os de `ELOS` (`objective-chain.ts`) NÃO
                acompanham: são o formato do texto que o orquestrador lê, e é
                por eles que `ehDerivado` reconhece o que saiu daqui. */}
            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="plano-objetivo">Objetivo final</Label>
                <Input
                  id="plano-objetivo"
                  value={squad.objectiveChain?.goal ?? ""}
                  placeholder="Ex: crescer em receita recorrente no varejo alimentar"
                  onChange={(e) => escreverElo("goal", e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="plano-verdade">Resultado esperado</Label>
                <Input
                  id="plano-verdade"
                  value={squad.objectiveChain?.truth ?? ""}
                  placeholder="Ex: saber qual segmento sustenta a operação, e a que custo"
                  onChange={(e) => escreverElo("truth", e.target.value)}
                />
              </div>
            </div>

            {/* ONDE o squad está (2026-09-10, fim do dia). O contexto só se
                editava no canva (nó Definição), e um squad montado só pelo
                plano nascia sem ele no prompt; é a chave de squad mais lida do
                motor (system de TODO agente e do orquestrador, `runner.py:692`,
                `:762`).

                A Descrição entrou aqui junto e saiu na mesma noite (usuário:
                "nada é redundante?"): ela pedia "o que este squad faz, para
                quem", que é a decisão dita de outro jeito, e o único leitor
                dela é o subtítulo do card. Desde 11/09, com o canva fora, ela
                só se edita na aba Code. Quem lê o contexto vai na DICA do rótulo,
                como as duas frases do bloco 5. */}
            <ContextSection
              squad={squad}
              onChange={setSquad}
              hint="Todos os agentes e o orquestrador leem, em toda fase."
            />

            {/* O assistente subiu para o cabeçalho do bloco em 17/09 (`acao`
                do `PlanBlock`), com os `Continuar` dos outros: aqui sobra a
                nota da proposta de exemplo, que é sobre o que ele acabou de
                fazer. O botão só ativa com a decisão porque é ela que ele lê;
                sem ela o bloco já diz "sem decisão".

                `Anexar` saiu em 2026-09-10 (fim do dia): o arquivo não subia
                para lugar nenhum, só o NOME ficava no rascunho, e nem o
                assistente lia a lista. Campo sem leitor não existe. O caminho
                de volta é o do PRD §6.9 (E13): documento que entra vira peça
                de acervo por extração com promoção humana, e aí o botão volta
                como porta desse fluxo, não como lista de nomes. Registrado em
                `docs/superpowers/specs/2026-09-04-plano-do-squad-o-que-o-motor-precisa.md`. */}
            {ultimaOrigem === "exemplo" && (
              <p className="text-right text-caption text-muted-foreground">
                Proposta de exemplo · o assistente não respondeu agora, então ela saiu das palavras do bloco 1.
              </p>
            )}
          </div>
        </PlanBlock>
        </Slide>

        {mostra(1) && (
        <Slide id={PLAN_NAV[1].id}>
        <PlanBlock
          id={planBlockElementId(PLAN_NAV[1].id)}
          numero={2}
          titulo="Agentes"
          status={bloco(1)?.status}
          pendente={bloco(1)?.pendente}
          acao={
            <Avancar
              destino={PLAN_NAV[2]}
              disponivel={mostra(2)}
              /* O Continuar dos Agentes GRAVA a mesa (28/09). */
              antes={
                onSalvarAgentes && squad && recipe
                  ? () => onSalvarAgentes(mesaParaFicha(squad, recipe))
                  : undefined
              }
            />
          }
        >
          <CastSection
            squad={squad}
            roles={recipe.roles}
            agents={state.agents}
            dossiers={state.dossiers}
            phases={recipe.phases}
            template={templateDoEntregavel}
            orchestratorTitle={squad.orchestratorTitle}
            highlightRole={assentoDestacado}
            propostos={propostos}
            onChange={setSquad}
            onChangeRecipe={setRecipe}
            onEditAgent={onEditAgent}
          />
        </PlanBlock>
        </Slide>
        )}

        {mostra(2) && (
        <Slide id={PLAN_NAV[2].id} largo>
        <PlanBlock
          id={planBlockElementId(PLAN_NAV[2].id)}
          numero={3}
          titulo="O processo"
          status={bloco(2)?.status}
          pendente={bloco(2)?.pendente}
          acao={
            <Avancar
              destino={PLAN_NAV[3]}
              disponivel={mostra(3)}
              /* O Continuar do Processo GRAVA as fases (28/09): é o bloco em que elas
                 se editam. */
              antes={
                onSalvarProcesso && squad
                  ? () =>
                      onSalvarProcesso(
                        fases.map((f) => faseParaFicha(f, rostosPorAssento, squad.orchestratorTitle)),
                      )
                  : undefined
              }
            />
          }
        >
          <div className="grid gap-3">
            {/* Qual processo o squad roda: o select que era da barra do
                workflow (até 11/09) mora no bloco que pergunta "como". Só
                com processo; em branco, as portas abaixo fazem a escolha. */}
            {fases.length > 0 && recipe && (
              <ProcessSelect
                recipe={recipe}
                outros={opcoesDeProcesso}
                onSwitchRecipe={onSwitchRecipe}
              />
            )}
            {fases.length === 0 ? (
              <ProcessDoors
                opcoes={portas}
                onSwitchRecipe={onSwitchRecipe}
                onAddPhase={onAddPhase}
              />
            ) : (
              /* A fase se EDITA aqui, no plano, desde 2026-09-09. Era uma
                 lista só de leitura, e quem criasse uma fase tinha de sair
                 para o canva só para nomear o que acabou de criar — o plano
                 pedia a decisão e mandava responder em outro lugar.

                 O formulário é o `PhaseSection` (era também o inspector do
                 canva, até 11/09). Aberta uma por vez, porque são
                 quinze campos e duas abertas viram uma parede. */
              /* Duas colunas: a fila de fases à esquerda, como abas, e o
                 formulário da escolhida à direita. As fases chegaram a ficar
                 lado a lado numa faixa horizontal (09/09) e não coube — com o
                 formulário embaixo, a página virava uma torre, e a medida de
                 leitura do slide espremia as duas coisas. Empilhadas na
                 esquerda, a ordem continua legível de cima para baixo (é como
                 o índice do plano já desenha as fases) e o formulário ganha a
                 largura que ele precisa. */
              /* `md:gap-x-0`: empilhadas, as duas colunas ainda respiram; lado
                 a lado, a fila ENCOSTA no formulário, porque é a borda dele
                 que a barra da fase marcada tem de tocar. Com calha entre as
                 duas, a marca ficava boiando no meio do vão. */
              <ProcessoEmAbas
                fases={fases}
                resumoDasFases={resumoDasFases}
                faseAtiva={faseAtiva}
                onEscolherFase={escolherFase}
                proposta={(phaseId) => propostos.has(idDaFase(phaseId))}
                /* Acrescentar fase mora no pé da FILA: é a última linha da lista que
                   ela aumenta. O afastamento lateral é do invólucro, para o botão não
                   encostar no painel como se fosse mais uma aba. */
                rodapeDaFila={
                  <div className="px-3">
                    <Button variant="dashed" size="sm" className="w-full justify-center" onClick={onAddPhase}>
                      <Plus className="size-3.5" />
                      Adicionar fase
                    </Button>
                  </div>
                }
                painel={(fase, index) => (
                  <PhaseSection
                    phase={fase}
                    index={index}
                    roles={recipe.roles}
                    occupants={rostosPorAssento}
                    orchestratorTitle={squad.orchestratorTitle}
                    /* Os sites são do squad (bloco 2): o popup da busca de cada
                       pessoa os oferece em checkboxes. */
                    sourcePolicy={politicaDeFonte(squad)}
                    specOriginal={processoOriginal?.phases.find((p) => p.phaseId === fase.phaseId)?.spec ?? null}
                    sugestoesDeValidacao={sugestoesDeValidacao(
                      fase.spec,
                      squad.members,
                      state.agents,
                      state.methods,
                    )}
                    priorPhases={fases.slice(0, index - 1).map((p, j) => ({
                      phaseId: p.phaseId,
                      index: j + 1,
                      name: p.spec.name || p.phaseId,
                    }))}
                    onChangeSpec={(updater) =>
                      setRecipe((r) => ({
                        ...r,
                        phases: r.phases.map((p) =>
                          p.phaseId === fase.phaseId ? { ...p, spec: updater(p.spec) } : p,
                        ),
                      }))
                    }
                    /* Sem `onClose` (2026-09-10): a fila é um `tablist`, há SEMPRE uma
                       fase aberta, e "Fechar" prometia um estado que não existe. */
                    onRemove={() => {
                      escolherFase(null);
                      onRemovePhase(fase.phaseId);
                    }}
                  />
                )}
              />
            )}


          </div>
        </PlanBlock>
        {/* De quem o processo é: FORA do card, na faixa do pé, à esquerda do
            `Continuar` (usuário, 2026-09-10). Um processo compartilhado por
            quatro squads e um próprio não podem ser lidos igual — editar o
            primeiro alcança gente que não está nesta tela —, mas isso não é
            conteúdo do bloco: é o alcance do que se acabou de editar, e a
            faixa onde se decide seguir é exatamente onde essa ressalva pesa.
            Dentro do card ela virava mais uma linha do formulário.

            Sem "Abrir no canva" ao lado desde 09/09: o processo se edita AQUI
            agora, e uma saída para outra vista no pé do bloco que acabou de
            ganhar o formulário inteiro convidava a sair de onde o trabalho é.
            A porta continua no pé do plano e na barra de vistas, que é onde
            trocar de vista é o assunto. */}
        {/* Desde a Daily de 22/10 o processo é sempre uma cópia do squad
            (`copiarProcesso`), e a nota diz de onde ela veio. Até então dizia "X
            também roda este processo. Editar aqui muda lá também.", e quem criava
            um squad parava de editar com medo de mexer nos outros. A origem só
            aparece quando é um processo do acervo que a loja conhece: a de um
            squad em branco é a própria receita dele. */}
        <NotaDoSlide>
          {/* Aqui o processo é COMPARTILHADO entre os squads que o rodam (quick 032):
              a nota diz o alcance da edição. A cópia do PC (`origem`) aparece quando houver. */}
          {processoDeOrigem
            ? `Cópia de ${processoDeOrigem.name || processoDeOrigem.slug}. Editar aqui não muda o original.`
            : (outrosNoProcesso ?? []).length === 0
              ? "Só deste squad."
              : `${listar((outrosNoProcesso ?? []).map((s) => s.name))} também ${
                  (outrosNoProcesso ?? []).length === 1 ? "roda" : "rodam"
                } este processo. Editar aqui muda lá também.`}
        </NotaDoSlide>
        </Slide>
        )}

        {mostra(3) && (
        /* `largo` desde 17/09: o bloco desenha o documento do template, e o
           documento é composto para `max-w-6xl`. Em `max-w-3xl` a matriz de
           impacto e a tabela de ações se espremiam. */
        <Slide id={PLAN_NAV[3].id} largo>
        <PlanBlock
          id={planBlockElementId(PLAN_NAV[3].id)}
          numero={4}
          titulo="O que a sessão entrega"
          /* SEM `status` (usuário, 17/09): o "pelo template" dizia de onde vem
             a forma, e o nome do template agora encabeça a Estrutura, dentro
             do bloco. O resumo do bloco segue no sumário da lateral. */
          acao={
            <>
              {templateDoEntregavel && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-pressed={editandoEntregavel}
                  onClick={() => setEditandoEntregavel((v) => !v)}
                >
                  {editandoEntregavel ? (
                    <>
                      <Check className="size-3.5" />
                      Concluir edição
                    </>
                  ) : (
                    <>
                      <Pencil className="size-3.5" />
                      Editar
                    </>
                  )}
                </Button>
              )}
              {/* Em edição, seguir para o bloco 5 deixaria a Estrutura aberta
                  atrás: o `Continuar` espera o `Concluir edição` (05/11). */}
              <Avancar
                destino={PLAN_NAV[4]}
                disponivel={mostra(4) && !editandoEntregavel}
                /* O Continuar do Entregável GRAVA o template e a estrutura do squad (22/10). */
                antes={onSalvarEntregavel ? () => onSalvarEntregavel(templateDoEntregavel) : undefined}
              />
            </>
          }
        >
          {/* O bloco É o entregável desenhado: a Estrutura e o documento, as
              mesmas peças da vista Entregável. Com o `Editar` ligado, a
              Estrutura ganha as ações de lá (abas e componentes, gravando no
              squad), sem sair do Workflows. */}
          <DeliverableSummary
            squad={squad}
            recipe={recipe}
            corpus={loadModulosCorpus()}
            agents={state.agents}
            onChangeSquad={editandoEntregavel ? setSquad : undefined}
            componentesDoBanco={componentesDoBanco}
            gera={gera}
          />
        </PlanBlock>
        </Slide>
        )}

        {/* O bloco "Como o orquestrador conduz" morou entre o Entregável e a
            Verificação de 2026-09-10 a 11/09. Tinha a Postura e o roteiro por
            fase, e os dois foram para onde o dado mora: a postura é "Regras
            da mesa" no bloco 2 (`CastSection`), porque o motor a injeta em
            todo mundo da mesa; o roteiro é a linha do orquestrador em "Quem
            participa" de cada fase (`PhaseSeats`), porque é uma entrada do
            mesmo `tarefa_por_especialista` das outras linhas. Os direitos de
            desvio, que o bloco trouxe de antes, continuam sem chave nem
            leitor; `orchestrator-rights.ts` guarda o contrato, e a spec
            `docs/superpowers/specs/2026-09-04-plano-do-squad-o-que-o-motor-precisa.md`
            diz o que o motor precisa para eles voltarem. */}

        {mostra(4) && (
        <Slide id={PLAN_NAV[4].id}>
        <PlanBlock
          id={planBlockElementId(PLAN_NAV[4].id)}
          numero={5}
          titulo="Quem confere o entregável"
          status={bloco(4)?.status}
          pendente={bloco(4)?.pendente}
        >
          <div className="grid gap-3">
            {/* O aviso "Sem verificação, ninguém confere…" SAIU daqui
                (2026-09-10, fim do dia, pedido do usuário): ele aparecia e
                sumia conforme o estado, empurrando o controle para baixo a
                cada troca, e dizia com uma frase o que o interruptor da
                `QualityGateSection` agora diz sozinho (desde 10/09, noite,
                um `CardItemToggle`).

                Antes disso ele já tinha errado de condição: era `semCriterio`,
                que acendia também com "Ligada" e "Dimensões padrão" — a tela
                dizia "sem verificação" para uma verificação que ia rodar nas
                seis dimensões canônicas (`verification.py:160`). */}
            <QualityGateSection squad={squad} onChange={setSquad} onOpenMethods={onOpenMethods} />
            {/* A régua do chat mora no mesmo bloco que a do entregável (29/10): a
                Flint propõe pelas fases do bloco 3, o autor valida linha a linha. */}
            <RoteiroDeChatSection
              squad={squad}
              recipe={recipe}
              onChange={setSquad}
              propor={proporRoteiro}
              ensaio={ensaioDoRoteiro}
            />
          </div>
        </PlanBlock>
        </Slide>
        )}
      </div>

      {/* Fora da faixa: é portal, e um slide não é o dono dele. */}
      <ProposalDialog
        open={pendente !== null}
        onOpenChange={(aberto) => {
          if (!aberto) setPendente(null);
        }}
        diff={pendente ? diffDaProposta(pendente, squad, recipe, state.agents, state.recipes) : null}
        onConfirm={() => pendente && entrarComProposta(pendente)}
      />
    </div>
  );
}

/**
 * Um bloco do plano ocupando a tela inteira — a unidade que desliza.
 *
 * `w-full shrink-0` dentro da faixa flex é o que dá a todos os slides a MESMA
 * largura, que é a da área de leitura: é isso que faz o passo da roda e o
 * `scroll-snap` coincidirem sem ninguém calcular nada. O `overflow-y-auto` é
 * daqui, e não da faixa, porque quem é mais alto que a tela é o bloco (o
 * Processo com todas as fases), não a faixa.
 */
function Slide({
  id,
  largo = false,
  children,
}: {
  id: string;
  /** Abre a medida de leitura. É do PROCESSO e, desde 17/09, do ENTREGÁVEL:
      os outros três blocos são formulário e prosa, que a `max-w-3xl` existe
      para segurar (linha longa demais se lê pior). O processo não é leitura: é
      uma lista de fases ao lado do formulário de uma delas, e nessa largura as
      duas colunas se espremiam. O entregável desenha o documento do template,
      composto para `max-w-6xl`. */
  largo?: boolean;
  children: ReactNode;
}) {
  return (
    <div data-plan-slide={id} className="w-full shrink-0 snap-start overflow-y-auto">
      <div
        className={cn(
          "mx-auto flex w-full flex-col gap-4 px-6 pb-16 pt-4",
          /* O largo é uma MEDIDA FIXA, não um hug do conteúdo (2026-09-10, fim
             do dia). Ele nasceu `max-w-[128rem]` ("use o que a tela der"), o
             que deixou 1000px de vão dentro do card quando o `PhaseSection`
             ganhou `max-w-3xl`; virou `md:w-fit` no mesmo dia, e aí o bloco
             passou a MEDIR PELO CONTEÚDO da fase aberta. Isso pisca: a frase
             do checkpoint tem três comprimentos, a triagem não desenha "Forma
             de interação", o botão `Definir tarefa` só existe em quem
             participa, e o nome da fase na fila varia — trocar de fase ou de
             checkpoint reposicionava a borda do card e tudo dentro dele.

             A conta da medida: fila 15rem + formulário 48rem = 63rem de
             colunas, mais o `px-6` do `CardContent` (3rem) e o `px-6` daqui
             (3rem) = **69rem**. Nessa largura as colunas dão exatamente 15 e
             48; abaixo dela o `minmax(0,1fr)` do formulário encolhe junto com
             a tela. Ou seja: a largura é função da JANELA, nunca do conteúdo. */
          largo ? "max-w-[69rem]" : "max-w-3xl",
        )}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * A passagem para o bloco seguinte, no CANTO DIREITO do cabeçalho do bloco
 * (`acao` do `PlanBlock`, desde 2026-09-17, pedido do usuário com print dos
 * quatro blocos; antes era o pé do slide, abaixo do card).
 *
 * Com um bloco por tela, terminar de responder deixava a pessoa sem saída à
 * vista — o próximo slide existe, mas fora do campo de visão, e chegar nele
 * dependia de saber que a roda vira a página ou de mirar a linha certa do
 * sumário. O botão é a mesma âncora que o sumário usa (`scrollToPlanBlock`).
 * No cabeçalho ele não depende de rolar o bloco inteiro para aparecer, que era
 * o problema do pé num bloco alto como o Entregável.
 *
 * **`Continuar`, e não "Confirmar" nem "Seguir":** nada é confirmado aqui — o
 * plano grava no rascunho a cada tecla, e um "Confirmar" prometeria um passo
 * que não existe (a mesma razão de o verde do assento ser estado, e não
 * confirmação). É o rótulo de progresso do guia de UX writing, sem seta no
 * texto: a seta é o ícone.
 *
 * O nome acessível diz PARA ONDE se vai, com o rótulo visível dentro dele
 * (WCAG 2.5.3), e o destino é o mesmo nome que o sumário da lateral acende.
 *
 * Desabilitado enquanto o próximo bloco não está disponível: no montar do
 * zero o plano cresce conforme se responde, e o botão acompanha a etapa que o
 * índice ainda mostra travada — a resposta que falta está NESTE bloco.
 *
 * **Dois blocos não têm este pé, e por motivos opostos.** O 1 já tem o seu:
 * `Sugerir squad` responde o bloco E leva ao seguinte, e um `Continuar` ao
 * lado seria um segundo botão para o mesmo passo — pior, ele ficava ativo
 * justamente quando o outro estava inativo (sem decisão), convidando a pular
 * a única pergunta que o bloco faz. O 5 é o fim do plano, e não tem pé desde
 * que o canva saiu (11/09): era `Abrir no canva`.
 */
function Avancar({
  destino,
  disponivel,
  antes,
}: {
  destino: PlanNavItem;
  disponivel: boolean;
  /** Um passo que precisa dar certo antes de sair do bloco: a gravação no banco
      (28/09). `false` fica no bloco: quem grava já avisou do erro. */
  antes?: () => Promise<boolean>;
}) {
  const [salvando, setSalvando] = useState(false);
  const avancar = async () => {
    if (antes) {
      setSalvando(true);
      let ok = false;
      try {
        ok = await antes();
      } finally {
        setSalvando(false);
      }
      if (!ok) return;
    }
    scrollToPlanBlock(destino.id);
  };
  return (
    <Button
      size="sm"
      variant="secondary"
      aria-label={`Continuar para ${destino.label}`}
      aria-busy={salvando || undefined}
      disabled={!disponivel || salvando}
      onClick={() => void avancar()}
    >
      Continuar
      {salvando ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
    </Button>
  );
}

/**
 * A nota sobre o alcance do que se editou no bloco, no pé do slide (hoje só o
 * Processo a tem: "outros squads também rodam este processo"). Continuou no pé
 * quando o `Continuar` subiu para o cabeçalho (17/09): não é CTA, é o aviso do
 * que a edição atinge, e ele se lê depois do bloco, não antes.
 */
function NotaDoSlide({ children }: { children: ReactNode }) {
  return <p className="min-w-0 text-caption text-muted-foreground">{children}</p>;
}

/** "A", "A e B", "A, B e C". */
function listar(nomes: string[]): string {
  if (nomes.length <= 1) return nomes.join("");
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}
