import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { AgentPerspective } from "../studio/lib/agent-persona";
import type { VinculoDeDossie } from "../lib/repertorio-em-edicao";
import type { AgentKind, Expert, ExpertSkill } from "../types";

/** O que a ficha devolve quando a pessoa salva: só o que o CORPUS modela.
    O arquétipo saiu da ficha em 15/09 (ver `AgentBadge`); a CLASSE voltou em
    16/09, e é ela que decide a aba em que o agente aparece. */
export interface AgentDraft {
  name: string;
  description: string;
  /** A classe das abas: Especialista ou Stakeholder (`AgentKindChoice`). */
  kind: AgentKind;
  /** A ilustração, da biblioteca de avatares prontos (16/09). Ausente quando o
      agente não tem ilustração e ninguém escolheu uma (cai no DiceBear). */
  avatarUrl?: string;
  /** Métodos do repertório, por slug, na ordem em que a ficha os mostra. */
  methodSlugs: string[];
  /** Em que modos o agente usa cada método (22/10, a coluna em edição). Método
      sem entrada usa os modos que o vínculo já tinha, ou os do card. */
  methodModes?: Record<string, string[]>;
  /** Os documentos de cada dossiê que o agente pode abrir (22/10). Ausente
      quando a ficha não conhece os vínculos, e aí quem salva não mexe neles. */
  dossiers?: VinculoDeDossie[];
  /** Ponto de vista e raciocínio (`AgentPerspective`). Ausente quando a ficha
      não conhece a prosa do agente, e aí quem salva não mexe nela. */
  perspective?: AgentPerspective;
}

/** Os vínculos do agente como a loja os guarda: o que a coluna em edição marca. */
export interface VinculosDoAgente {
  methodModes: Record<string, string[]>;
  dossiers: VinculoDeDossie[];
}

/** Os vínculos de um agente da loja como a edição os lê. Uma cópia: o rascunho
    se edita sem tocar no agente salvo. */
export function vinculosDoAgente(agente: {
  methodBindings: readonly { methodSlug: string; modes: readonly string[] }[];
  dossierBindings: readonly { dossierSlug: string; files: readonly string[]; ordinal: number }[];
}): VinculosDoAgente {
  return {
    methodModes: Object.fromEntries(agente.methodBindings.map((b) => [b.methodSlug, [...b.modes]])),
    dossiers: [...agente.dossierBindings]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((b) => ({ dossierSlug: b.dossierSlug, files: [...b.files] })),
  };
}

/** O estado inicial da edição: o que a ficha mostra hoje, campo a campo. */
export function rascunhoDe(
  expert: Expert,
  skills: ExpertSkill[],
  perspective: AgentPerspective | undefined,
  vinculos?: VinculosDoAgente,
): AgentDraft {
  return {
    name: expert.name,
    description: expert.description,
    kind: expert.kind ?? "expert",
    ...(expert.avatarUrl ? { avatarUrl: expert.avatarUrl } : {}),
    methodSlugs: skills.map((s) => s.id),
    ...(vinculos
      ? { methodModes: vinculos.methodModes, dossiers: vinculos.dossiers }
      : {}),
    ...(perspective ? { perspective } : {}),
  };
}

const mesmaLista = (a: readonly string[] = [], b: readonly string[] = []) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** Os modos guardados batem? Só os métodos do repertório contam (o modo de um
    método que saiu não é alteração de ninguém), como conjunto, e sem entrada é
    sem opinião: vale o que o vínculo já tinha. */
function mesmosModos(a: AgentDraft, b: AgentDraft): boolean {
  return a.methodSlugs.every((slug) => {
    const x = a.methodModes?.[slug];
    const y = b.methodModes?.[slug];
    return !x || !y || (x.length === y.length && x.every((m) => y.includes(m)));
  });
}

function mesmosDossies(a: AgentDraft, b: AgentDraft): boolean {
  const x = a.dossiers ?? [];
  const y = b.dossiers ?? [];
  return (
    x.length === y.length &&
    x.every((v, i) => v.dossierSlug === y[i].dossierSlug && mesmaLista(v.files, y[i].files))
  );
}

/** O rascunho é igual ao agente salvo? Comparação campo a campo: `AgentDraft`
    é raso (dois textos, uma classe, um avatar, os vínculos e o par da prosa), e
    uma igualdade estrutural genérica só esconderia isso. `undefined` e `""`
    contam como o mesmo vazio, porque a ficha zera campo digitando. */
export function mesmoRascunho(a: AgentDraft, b: AgentDraft): boolean {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.kind === b.kind &&
    (a.avatarUrl ?? "") === (b.avatarUrl ?? "") &&
    mesmaLista(a.methodSlugs, b.methodSlugs) &&
    mesmosModos(a, b) &&
    mesmosDossies(a, b) &&
    (a.perspective?.pointOfView ?? "") === (b.perspective?.pointOfView ?? "") &&
    (a.perspective?.reasoning ?? "") === (b.perspective?.reasoning ?? "")
  );
}

/** A edição do agente aberto: o modo, o rascunho e os três gestos. */
export interface EdicaoDoAgente {
  editando: boolean;
  rascunho: AgentDraft;
  setRascunho: Dispatch<SetStateAction<AgentDraft>>;
  /** O rascunho difere do agente salvo. */
  sujo: boolean;
  /** Sem nome o Salvar fica inativo (`aria-disabled`, com o motivo no tooltip). */
  podeSalvar: boolean;
  abrir: () => void;
  salvar: () => void;
  descartar: () => Promise<void>;
}

const SEM_RASCUNHO: AgentDraft = { name: "", description: "", kind: "expert", methodSlugs: [] };

/**
 * O modo edição da ficha do agente, fora dela (22/10).
 *
 * Morava no `AgentDetailCard`, e por isso tudo que se editava tinha de caber no
 * card. Com o Como pensa, os Métodos e os Dossiês na coluna, o rascunho precisa
 * sobreviver à troca entre o Perfil e o Como pensa, que desmonta a ficha: ele
 * sobe para o explorador, que o entrega à ficha, à coluna e ao Como pensa. A
 * ficha montada sozinha (sem explorador) segue chamando este hook por dentro.
 *
 * Trocar de agente FECHA a edição (ou a ABRE, quando o agente novo chega com
 * `editarAoAbrir`). O rascunho é do agente que estava na tela, e levá-lo para o
 * próximo escreveria o nome de um em cima do outro.
 */
export function useEdicaoDoAgente({
  expert,
  skills,
  perspective,
  vinculos,
  onSaveAgent,
  onEditingEnd,
  confirmarDescarte,
  editarAoAbrir,
}: {
  /** `null` = nada aberto, ou aberto sem autoria: o hook fica parado. */
  expert: Expert | null;
  skills: ExpertSkill[];
  perspective?: AgentPerspective;
  vinculos?: VinculosDoAgente;
  /** `false` recusa a gravação e mantém a edição. */
  onSaveAgent?: (rascunho: AgentDraft) => boolean | void;
  onEditingEnd?: (salvou: boolean) => void;
  confirmarDescarte?: () => Promise<boolean>;
  editarAoAbrir?: boolean;
}): EdicaoDoAgente {
  const [editando, setEditando] = useState(Boolean(editarAoAbrir && expert));
  const [rascunho, setRascunho] = useState<AgentDraft>(() =>
    expert ? rascunhoDe(expert, skills, perspective, vinculos) : SEM_RASCUNHO,
  );

  const reabrir = () => {
    if (expert) setRascunho(rascunhoDe(expert, skills, perspective, vinculos));
  };

  const expertId = expert?.id ?? null;
  useEffect(() => {
    setEditando(Boolean(editarAoAbrir && expertId));
    if (editarAoAbrir) reabrir();
    // `expert`/`skills` de propósito fora: o rascunho só se reabre quando o
    // AGENTE troca, não a cada re-render da lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expertId]);
  /* O pedido de abrir em edição chega também com o agente já na tela. O pedido
     que SAI não fecha nada: ele é da seleção do Perfil, e ir ao Como pensa no
     meio da edição troca a seleção sem querer sair dela. */
  useEffect(() => {
    if (!editarAoAbrir || !expertId) return;
    setEditando(true);
    reabrir();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editarAoAbrir]);

  /* A régua do "tem alteração na tela": o rascunho contra o agente como ele
     está salvo. O salvo é o próprio `expert`/`skills` que chegam por prop, e
     depois de gravar os dois voltam a coincidir sozinhos. */
  const salvo = useMemo(
    () => (expert ? rascunhoDe(expert, skills, perspective, vinculos) : SEM_RASCUNHO),
    [expert, skills, perspective, vinculos],
  );
  const sujo = !mesmoRascunho(rascunho, salvo);
  const nomeLimpo = rascunho.name.trim();
  const podeSalvar = nomeLimpo.length > 0;

  const terminar = (salvou: boolean) => {
    setEditando(false);
    onEditingEnd?.(salvou);
  };

  return {
    editando: editando && Boolean(onSaveAgent),
    rascunho,
    setRascunho,
    sujo,
    podeSalvar,
    abrir: () => {
      reabrir();
      setEditando(true);
    },
    salvar: () => {
      /* Guarda de fundo: com `aria-disabled` o `Button` do DS já barra o
         clique antes daqui, e o tooltip do motivo fica alcançável. */
      if (!podeSalvar) return;
      const gravou = onSaveAgent?.({
        ...rascunho,
        name: nomeLimpo,
        description: rascunho.description.trim(),
      });
      /* Quem grava pode RECUSAR (`false`), e aí a edição fica onde está, com
         o rascunho na tela. */
      if (gravou === false) return;
      terminar(true);
    },
    /* Descartar PERGUNTA quando há alteração na tela (21/09): o rascunho não
       tem onde ser recuperado. Sem `confirmarDescarte` (a biblioteca e os
       testes que montam a ficha sozinha) o descarte segue direto. */
    descartar: async () => {
      if (sujo && confirmarDescarte && !(await confirmarDescarte())) return;
      terminar(false);
    },
  };
}
