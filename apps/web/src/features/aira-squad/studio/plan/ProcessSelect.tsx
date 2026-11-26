import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import type { RecipeOption } from "../compose/page/SwitchRecipeDialog";
import type { StudioRecipe } from "../lib/studio-types";
import { PROCESSO_DO_ZERO } from "../lib/use-studio-draft";

/**
 * Qual processo o squad roda, no bloco 3 do plano.
 *
 * Era o select da `WorkflowBand`, a barra que flutuava sobre o Workflows. Em
 * 2026-09-11 o usuário pediu que o dropdown do canto saísse de dentro do
 * workflow e o header ganhasse o seletor de SQUAD; o que sobrava na barra era
 * este select, e o lugar dele é o bloco que pergunta "como" (§6.5): é onde o
 * squad em branco já escolhia o processo (`ProcessDoors`). Aqui ele aparece
 * quando há processo, e as portas quando não há.
 *
 * Sem rótulo visível: o valor É o nome do processo, e um "Processo:" ao lado
 * repetiria o que o próprio nome diz. O nome acessível carrega a palavra.
 */
export function ProcessSelect({
  recipe,
  outros,
  onSwitchRecipe,
}: {
  recipe: StudioRecipe;
  /** Os OUTROS processos do acervo, sem o atual. */
  outros: RecipeOption[];
  onSwitchRecipe: (slug: string) => void;
}) {
  return (
    <Select value={recipe.slug} onValueChange={onSwitchRecipe}>
      <SelectTrigger size="sm" aria-label="Processo do squad" className="w-fit min-w-44 text-xs">
        {/* Children explícito: sem eles o Radix espelha no gatilho o texto
            INTEIRO do item escolhido, e a contagem de fases — que serve na
            hora de comparar — viraria ruído permanente. */}
        <SelectValue>{recipe.name || recipe.slug}</SelectValue>
      </SelectTrigger>
      <SelectContent align="start" className="w-72">
        <SelectGroup>
          {/* A consequência que o diálogo dizia, no lugar onde a escolha é
              feita: trocar de processo troca as fases, e a mesa fica como
              está (quick 032). */}
          <SelectLabel>Troca as fases. A mesa continua com os agentes que já estão nela.</SelectLabel>
          {/* "Do zero" primeiro (Daily de 22/10): quem cria um squad novo não deve
              precisar achá-lo no fim da lista para não partir de um processo. */}
          <SelectItem value={PROCESSO_DO_ZERO}>Do zero</SelectItem>
          <SelectItem value={recipe.slug}>
            {recipe.name || recipe.slug}
            <span className="text-muted-foreground">· {recipe.phases.length} fases</span>
          </SelectItem>
          {outros.map((opcao) => (
            <SelectItem key={opcao.slug} value={opcao.slug}>
              {opcao.name || opcao.slug}
              <span className="text-muted-foreground">· {opcao.phases} fases</span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
