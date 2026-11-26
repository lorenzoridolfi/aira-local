import { useNavigate } from "react-router";
import { toast } from "sonner";
import type { Audience } from "@/lib/audience";
import { uniqueSquadSlug, useStudioStore } from "./studio-store";
import type { StudioSquad } from "./studio-types";
import { studioPath } from "../studio-routes";

/**
 * Duplicar → rascunho → compor. Um só caminho, chamado de dois lugares (o card
 * da prateleira e o dialog de criar): a ação tem toast, slug único e navegação,
 * e duas cópias dela divergiriam calado.
 *
 * A cópia nasce SEM linhagem — `origin_id` não existe no banco e a UI não
 * promete o que não pode guardar.
 */
/** O destino da cópia, quando não é "aqui mesmo". */
export interface DuplicarPara {
  /** A audiência que a cópia recebe. Grava no RASCUNHO: audiência de squad do
      corpus é estado do banco (`lib/use-squad-audience.ts`), e o `PUT` da API
      responde 404 para slug que ela nunca viu, que é o caso de toda cópia. */
  audience: Audience;
  /** Só para o toast dizer o nome, não o id. */
  clienteNome: string;
}

export function useDuplicateSquad(): (
  origem: StudioSquad,
  decisao?: string,
  para?: DuplicarPara,
) => void {
  const navigate = useNavigate();
  const { state, dispatch } = useStudioStore();

  /* `decisao` é a resposta da primeira pergunta do diálogo de criar, quando a
     cópia nasce dele; a prateleira duplica sem ela. O mesmo elo que
     `useCreateSquad` grava: a pergunta é uma, nas duas portas. */
  return (origem, decisao, para) => {
    const newSlug = uniqueSquadSlug(state, origem.slug);
    dispatch({
      type: "squad/duplicate",
      sourceSlug: origem.slug,
      newSlug,
      name: `${origem.name} (cópia)`,
      decisao,
      audience: para?.audience,
    });
    /* A descrição diz o que mudou em 04/09 e é o que a pessoa precisa saber
       antes de editar: o processo veio junto. Antes ela prometia só que a cópia
       não recebe atualizações — verdade para os campos do squad, e falsa
       justamente para as fases, que era o que a cópia continuava dividindo. */
    if (para) {
      /* Duplicar PARA um cliente não navega: quem escolhe um destino está
         despachando a cópia, não abrindo-a. O toast nomeia o cliente porque é
         a única confirmação de que foi para o certo. */
      toast.success(`Squad duplicado para ${para.clienteNome}`, {
        description: "A cópia é um rascunho, e só esse cliente vê.",
      });
      return;
    }
    toast.success("Squad duplicado como rascunho", {
      description: "O processo veio junto e é só dele.",
    });
    /* A cópia abre no Workflows dela, no estúdio (mesma razão do criar do
       zero): quem copia um squad vai primeiro conferir o que ele decide e quem
       está na mesa. */
    navigate(studioPath(newSlug));
  };
}
