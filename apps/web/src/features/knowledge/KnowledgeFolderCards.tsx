import type { ReactNode } from "react";
import { BookMarked, FileText } from "lucide-react";
import { CatalogCard, CatalogCount, CatalogCreateCard, CatalogGrid } from "@aira/ui/components/catalog-card";
import { SOB_A_TRILHA } from "@/features/aira-squad/components/Moldura";
import { cn } from "@/lib/utils";
import type { KnowledgeDoc } from "./knowledge-nav";

/**
 * A grade de DOSSIÊS da seção Dossiês — o primeiro andar do conteúdo.
 *
 * Espelha a grade de modos da estante de métodos (`MethodModeCards`), e pela
 * mesma razão: sem ela o conteúdo abria numa lista plana de todos os
 * documentos de todas as pastas, que é a tela onde não se acha nada. A pasta é
 * o primeiro corte que a pessoa faz — a lateral já organiza por ela —, então
 * começar pela pasta é começar pela pergunta que ela já está fazendo.
 *
 * O card diz o nome do dossiê, os primeiros documentos e quantos são. Não há
 * descrição por pasta no dado (nem no acervo do cliente, nem no corpus), e
 * escrever uma frase por dossiê aqui seria inventar conteúdo que ninguém
 * curou: os nomes dos documentos são o resumo mais honesto que o dado permite.
 *
 * Vocabulário: a pasta é o **dossiê** e a unidade é o **documento** (KNOWLEDGE
 * do `aira-ux-writing`, 2026-09-04). Nunca "slice", que é endereço do corpus.
 * A mesma grade serve às pastas dos Anexos da aba do cliente (21/10), com os
 * textos e o ícone dela em `textos` e `icon`; sem eles, os do dossiê.
 */

/** O que a grade precisa saber de um dossiê. Montado por quem já agrupa. */
export interface KnowledgeFolderCard {
  id: string;
  label: string;
  /** Documentos da subárvore — os próprios mais os das subpastas. Só o nome entra no
      card, e é por isso que a aba Dossiês do cliente o monta com os documentos dela. */
  docs: Pick<KnowledgeDoc, "name">[];
}

export interface TextosDaGrade {
  criar: string;
  vazia: string;
  singular: string;
  plural: string;
}

const TEXTOS_DO_DOSSIE: TextosDaGrade = {
  criar: "Criar dossiê",
  vazia: "Dossiê vazio",
  singular: "documento",
  plural: "documentos",
};

export function KnowledgeFolderCards({
  folders,
  onOpen,
  onCreate,
  icon = <BookMarked />,
  textos = TEXTOS_DO_DOSSIE,
  className,
}: {
  folders: KnowledgeFolderCard[];
  onOpen: (folderId: string) => void;
  /** Card fantasma de criar, primeiro da grade; ausente = grade só de leitura. */
  onCreate?: () => void;
  /** O ícone do card (o da seção). */
  icon?: ReactNode;
  /** O que o card de criar, a pasta vazia e a contagem dizem. */
  textos?: TextosDaGrade;
  /** Quem monta a grade dentro de um bloco que já tem respiro troca o `p-6`. */
  className?: string;
}) {
  /* Com o card de criar a grade nunca está vazia: ele é o começo. */
  if (folders.length === 0 && !onCreate) {
    return (
      <p className="p-6 py-12 text-center text-small text-muted-foreground">
        Nenhum dossiê por aqui. Crie uma pasta ou envie um arquivo.
      </p>
    );
  }

  return (
    <CatalogGrid className={cn("p-6", SOB_A_TRILHA, className)}>
      {/* Card fantasma — o "+ Criar" tracejado do wireframe (11/09), primeiro
          da grade como na prateleira de squads e na galeria de agentes: criar
          é a ação da tela, e só na linha de comando da lateral ela ficava
          longe do acervo que ela estende. */}
      {onCreate && <CatalogCreateCard onClick={onCreate}>{textos.criar}</CatalogCreateCard>}
      {folders.map((dossie) => {
        const total = dossie.docs.length;
        const amostra = dossie.docs.slice(0, 4).map((d) => d.name);
        return (
          /* Os nomes no lugar da descrição: dois deles bastam para saber se é
             este o dossiê que se procura. O ícone é o da seção (`library-nav`),
             e o documento conta com o `FileText` da folha da árvore. */
          <CatalogCard
            key={dossie.id}
            icon={icon}
            name={dossie.label}
            description={
              <>
                {total === 0 ? textos.vazia : amostra.join(" · ")}
                {total > amostra.length && " …"}
              </>
            }
            footer={<CatalogCount icon={FileText} n={total} singular={textos.singular} plural={textos.plural} />}
            onClick={() => onOpen(dossie.id)}
          />
        );
      })}
    </CatalogGrid>
  );
}
