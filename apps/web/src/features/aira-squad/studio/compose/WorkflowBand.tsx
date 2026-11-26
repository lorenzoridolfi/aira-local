import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";

/**
 * As abas do Workflows: QUAL vista do mesmo rascunho está aberta.
 *
 * `Plano` é o formulário em cinco blocos; `Code` são os dois arquivos do
 * corpus (manifesto e processo) que o mesmo rascunho escreve. O Code foi aba
 * do header até 2026-09-11 e desceu para cá a pedido do usuário: "code não
 * entra no navBar, a ideia é que ele exponha os prompts dos campos
 * preenchidos". É uma leitura do plano, não uma biblioteca como Agentes ou
 * Dossiês, e o sumário lateral serve às duas vistas: no plano desliza até o
 * bloco, no Code acende as linhas do YAML daquele bloco.
 *
 * **Sem cartão, no topo da coluna** (2026-09-14). Entre 09/09 e 14/09 a
 * barra flutuava sobre a vista, num cartão com sombra, e o sumário flutuava
 * logo abaixo dela. O usuário pediu a coluna de volta, com as abas direto
 * nela: agora quem desenha o limite é a `Moldura`, e aqui sobra só a escolha.
 *
 * A barra já teve este par uma vez (`Plano · Canva`, 2026-09-05 a 11/09) e
 * teve o select de processo, que mora no bloco 3 do plano desde 11/09
 * (`plan/ProcessSelect`).
 */
export type WorkflowView = "plano" | "code";

export function WorkflowBand({
  view,
  onViewChange,
}: {
  view: WorkflowView;
  onViewChange: (view: WorkflowView) => void;
}) {
  return (
    <section aria-label="Workflow">
      <Tabs value={view} onValueChange={(v) => onViewChange(v as WorkflowView)} className="w-fit">
        <TabsList variant="outline" size="xs">
          <TabsTrigger value="plano">Plano</TabsTrigger>
          <TabsTrigger value="code">Code</TabsTrigger>
        </TabsList>
      </Tabs>
    </section>
  );
}
