import { useMemo, useState } from "react";
import { Label } from "@aira/ui/components/label";
import { ArtifactTree, toggleOpen, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import { folderIcon, leafIcon } from "@/components/shared/tree-icons";
import type { StudioAgent, StudioDossier } from "../../lib/studio-types";

/**
 * O repertório de um agente — Métodos e Dossiês, nas MESMAS pastas da
 * biblioteca de agentes, com ícone de pasta que segue o aberto/fechado e ícone
 * de arquivo nas folhas. Só leitura: o repertório vem do corpus do agente, não
 * do squad que o escala.
 *
 * Morava dentro do `CastSection`, onde nasceu como o detalhe da linha do
 * elenco. Saiu de lá em 2026-09-04 porque ganhou um SEGUNDO leitor: a raia de
 * uma fase em paralelo abre a ficha de quem a corre, e o painel lateral precisa
 * do mesmo bloco. Duas cópias divergiriam no primeiro ajuste.
 */

/** Nome do dossiê quando ele está no corpus carregado; senão, o slug. */
function nomeDeDossie(slug: string, dossiers: StudioDossier[]): string {
  return dossiers.find((d) => d.slug === slug)?.name ?? slug;
}

function repertorioNodes(
  agente: StudioAgent | undefined,
  dossiers: StudioDossier[],
  abertos: ReadonlySet<string>,
): TreeNode[] {
  const raiz = `rep:${agente?.slug ?? "sem-agente"}`;
  const metodos = `${raiz}/metodos`;
  const dossies = `${raiz}/dossies`;
  return [
    {
      id: metodos,
      name: "Métodos",
      kind: "folder",
      icon: folderIcon(abertos.has(metodos)),
      children: (agente?.methodBindings ?? [])
        .map((b) => b.methodSlug)
        .sort((a, b) => a.localeCompare(b, "pt-BR"))
        .map((slug) => ({
          id: `${metodos}/${slug}`,
          name: slug,
          kind: "file" as const,
          icon: leafIcon,
        })),
    },
    {
      id: dossies,
      name: "Dossiês",
      kind: "folder",
      icon: folderIcon(abertos.has(dossies)),
      /* UM nó por DOSSIÊ, e não por vínculo. Um `StudioDossierBinding` é
         (dossiê, arquivos, propósito): o Especialista de Setor Financeiro tem
         seis vínculos ao MESMO `setor-financeiro`, e a árvore desenhava seis
         linhas idênticas — com o id vindo do nome, eram também seis chaves
         iguais, que o React recusa ("two children with the same key") e pode
         omitir. Seis vezes a mesma palavra não informa nada; o que a pasta
         promete é quais dossiês o agente lê. */
      children: [...new Set((agente?.dossierBindings ?? []).map((b) => b.dossierSlug))]
        .map((slug) => ({ slug, nome: nomeDeDossie(slug, dossiers) }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
        .map(({ slug, nome }) => ({
          id: `${dossies}/${slug}`,
          name: nome,
          kind: "file" as const,
          icon: leafIcon,
        })),
    },
  ];
}

/** "Repertório" é o RÓTULO do bloco, não uma pasta — havia um clique a mais só
    para chegar ao que a linha já prometia. A expansão é local porque o ícone de
    pasta precisa saber o estado. */
export function AgentRepertoire({
  agente,
  dossiers,
}: {
  agente: StudioAgent | undefined;
  dossiers: StudioDossier[];
}) {
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(() => new Set<string>());
  const alternar = (id: string) => setAbertos((atual) => toggleOpen(atual, id));
  const nodes = useMemo(
    () => repertorioNodes(agente, dossiers, abertos),
    [agente, dossiers, abertos],
  );
  return (
    <div className="grid gap-1.5">
      <Label className="text-tiny text-muted-foreground">Repertório</Label>
      <ArtifactTree
        size="sm"
        mode="navigate"
        nodes={nodes}
        openIds={abertos}
        onToggleOpen={alternar}
      />
    </div>
  );
}
