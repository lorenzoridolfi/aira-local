import { useCallback } from "react";
import { useNavigate } from "react-router";
import { useTenant } from "@/providers/TenantProvider";
import { toast } from "sonner";
import { aplicarElo } from "../compose/sections/objective-chain";
import { freeSquadSlug, useStudioStore } from "./studio-store";
import type { StudioRecipe, StudioSquad } from "./studio-types";
import { studioPath } from "../studio-routes";

/** Slug base do squad em branco — o autor renomeia na Identidade, e o slug é
    identidade estável (não acompanha o nome depois de criado). */
const BASE = "squad-novo";

/**
 * Criar do zero → rascunho vazio → compor. Irmão do `useDuplicateSquad`: mesmo
 * formato (toast, slug único, navegação) para que os dois caminhos de criação
 * não divirjam em silêncio.
 *
 * O squad nasce com RECEITA PRÓPRIA e vazia. Um manifesto sem receita não
 * existe — `recipeSlug` é obrigatório e o compor resolve papéis e fases por
 * ele. Como a receita é nova, ela não é compartilhada com ninguém: adicionar
 * papel ou fase aqui não mexe em squad alheio, ao contrário do que acontece
 * quando se edita a receita de um squad duplicado.
 *
 * Tudo o mais nasce VAZIO de propósito: nome, descrição, contexto, postura,
 * elenco. O `qualityGate` inteiro em `null` é o tri-estado "não declarada" —
 * não é `enabled: false`, que seria uma decisão que ninguém tomou.
 *
 * **Sem backend (usuário, 07/10).** Criar só põe o squad na loja e abre o
 * Workflows — nenhuma requisição. O squad vai ao banco no primeiro `Sugerir
 * squad`, já com o nome que a pessoa deu, e é o nome que vira o slug
 * (`persistir-squad-novo.ts`, spec `studio-criar-squad-persiste-no-sugerir`).
 * Até 07/10 o criar fazia `POST` aqui ("banco primeiro", 06/10) e o `Sugerir`
 * reescrevia o mesmo squad por `PUT`.
 */
/** `replace` troca a entrada do histórico em vez de empilhar: é o que a rota
    /new precisa, para o Voltar não cair nela de novo e criar outro squad. */
export interface CreateSquadOptions {
  replace?: boolean;
  /** O cliente de quem o squad nasce (22/10): o do seletor do Studio, que desde 15/10 não
      muda o da sidebar. Ausente = o cliente da sidebar, como antes; `null` = Interno. */
  tenantId?: string | null;
}

export interface CriarSquad {
  /** Cria na loja e abre o Workflows. Devolve se criou. */
  criar: (decisao?: string, opts?: CreateSquadOptions) => boolean;
}

/** O squad em branco e a receita própria dele, para um slug. */
function squadEmBranco(
  slug: string,
  decisao: string,
  tenantId: string | null | undefined,
): { squad: StudioSquad; recipe: StudioRecipe } {
  const recipeSlug = `${slug}-receita`;

  const recipe: StudioRecipe = {
    slug: recipeSlug,
    name: "",
    backbone: "",
    readoutTemplate: null,
    roles: [],
    phases: [],
  };

  const squad: StudioSquad = {
    slug,
    /* O nome nasce vazio: o plano o pede, e o `Sugerir squad` só acende com
       ele — é dele que sai o slug do banco. */
    name: "",
    recipeSlug,
    description: "",
    language: "pt-BR",
    /* "Facilitador" por padrão (usuário, 05/09): é o nome pelo qual ele
       responde no motor, e um squad novo não precisa decidir isso antes de
       qualquer outra coisa — o título é editável na linha dele, na mesa. */
    orchestratorTitle: "Orquestrador",
    orchestratorType: null,
    lifecycle: "draft",
    origin: "panel",
    synthesizerAgent: null,
    qualityGate: {
      enabled: null,
      rubric: null,
      grounding: null,
      judgeModel: null,
      samples: null,
    },
    context: "",
    posture: [],
    rationale: {},
    members: [],
    /* Com um cliente escolhido, o squad novo nasce DELE (usuário, 23/09): o
       Studio recorta pelo cliente, e um squad Interno sumiria da lista no
       instante em que foi criado. Em Visão geral ele nasce Interno, como
       antes. A audiência mora na loja, como a da cópia: o corpo da v3 não a
       carrega (o acervo é compartilhado). */
    ...(tenantId ? { audience: { tenantIds: [tenantId], allClients: false } } : {}),
  };

  /* A resposta da primeira pergunta da tela de criar entra como o elo
     `decision` do Alvo da sessão — o único campo que o squad em branco já
     nasce preenchido. Não é conveniência: a §6.5 chama essa de a primeira
     pergunta "porque é o norte", e perguntá-la na criação para jogá-la fora
     faria a tela pedir duas vezes a mesma coisa. `aplicarElo` mantém os elos
     e o texto do alvo em sintonia, que é o mesmo ciclo do formulário — e o
     POST do `Sugerir` leva os dois (`objective_decision`, `context_strategic`). */
  if (decisao) {
    const { objectiveChain, contextStrategic } = aplicarElo(squad, "decision", decisao);
    squad.objectiveChain = objectiveChain;
    squad.contextStrategic = contextStrategic;
  }

  return { squad, recipe };
}

export function useCreateSquad(): CriarSquad {
  const navigate = useNavigate();
  const { state, dispatch } = useStudioStore();
  const { currentTenantId } = useTenant();

  const criar = useCallback(
    (decisaoBruta?: string, opts?: CreateSquadOptions): boolean => {
      const decisao = decisaoBruta?.trim() ?? "";
      /* Slug PROVISÓRIO, livre na loja e no arquivo: o do banco é o nome do squad, e o
         nome só existe quando a pessoa o escreve no plano. O `Sugerir squad`
         troca este pelo definitivo ao gravar (`persistir-squad-novo.ts`). */
      const slug = freeSquadSlug(state, BASE);
      const cliente = opts && "tenantId" in opts ? opts.tenantId : currentTenantId;
      const { squad, recipe } = squadEmBranco(slug, decisao, cliente);
      dispatch({ type: "squad/create", squad, recipe });
      /* A descrição só promete a decisão quando houve uma: a rota /new (o Squad
         Studio da sidebar) cria sem pergunta. */
      toast.success(
        "Squad em branco criado",
        decisao ? { description: "O plano abre com a decisão que você escreveu." } : undefined,
      );
      /* O Workflows do squad novo, no estúdio: é onde as cinco perguntas da
         §6.5 são feitas na ordem em que se pensa, e desde 2026-09-11 é a única
         vista dele (o canva saiu da v1). */
      navigate(studioPath(slug), { replace: opts?.replace });
      return true;
    },
    [state, currentTenantId, dispatch, navigate],
  );

  return { criar };
}
