import { ToggleGroup, ToggleGroupItem } from "@aira/ui/components/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";
import {
  FAMILY_HINT,
  FAMILY_ICON,
  FAMILY_LABEL,
  formasOferecidas,
  primitiveFamily,
  type PrimitiveFamily,
} from "../primitives";

/**
 * A forma de interação da fase — as famílias do PRD §4.1 como um grupo de
 * segmentos, do mesmo feitio que o seletor de checkpoint ao lado.
 *
 * Era um `NativeSelect` até 2026-09-09, de quando a tela oferecia os oito slugs
 * do corpus. Com a lista reduzida a DUAS famílias (`FAMILIAS_V1`: `fanout` e
 * `converge`), o select passou a ser o gesto errado: um popup do sistema para
 * escolher entre dois, com o valor escondido até abrir. O grupo mostra as
 * opções todas de uma vez e resolve em um clique.
 *
 * **O nome fica NO segmento, visível.** Por meio dia o grupo foi só de ícones,
 * com o nome no tooltip e o da opção ativa repetido numa frase ao lado. Ícone
 * sem rótulo é ambíguo por definição, e a régua clássica é que o rótulo tem de
 * estar visível sem interação nenhuma — hover cobra um gesto para ler, e em
 * toque não existe. Aqui era pior que o caso médio: `formasOferecidas` devolve
 * normalmente DOIS itens, e com dois desenhos mudos não há nem comparação de
 * onde tirar o sentido. Com o rótulo dentro (num `<span>`, ver a nota no JSX),
 * o `ToggleGroupItem` do DS troca o quadrado só-ícone pelo item com `px-3`,
 * a frase ao lado sai por redundante.
 *
 * **O tooltip voltou em 2026-09-15, com outro papel** (usuário: "adicione
 * tooltips nesses buttons pra ficar mais claro o que é"). Não carrega o nome,
 * que continua no segmento: diz o que a forma PRETENDE (`FAMILY_HINT`), abrir ou
 * fechar. E embaixo do grupo fica a `execucao`, como a fase RODA na sessão,
 * porque as duas coisas divergem: "Convergir" com cinco agentes roda cinco
 * lentes ao mesmo tempo (`phase-execution.ts`).
 *
 * `formasOferecidas` inclui a família que a fase JÁ TEM, mesmo fora da v1: uma
 * fase `round-robin` mostra "Em turnos" e continua podendo voltar para ela. Se
 * um dia a v1 crescer para as seis famílias, aí o select volta a ser a peça
 * certa — com rótulo, seis segmentos não cabem na linha.
 */
export function FormaChoice({
  primitive,
  label,
  execucao,
  onChange,
}: {
  /** O slug da fase — dele saem a família marcada e a lista oferecida. */
  primitive: string;
  /** Nome acessível do grupo: quem lê tela precisa saber de que fase é. */
  label: string;
  /** Como a fase roda na sessão (`execucaoLabel`): a frase debaixo do grupo. */
  execucao: string;
  /** Recebe a FAMÍLIA escolhida; quem grava o slug é o chamador. */
  onChange: (familia: PrimitiveFamily) => void;
}) {
  return (
    <div className="grid gap-2">
      <ToggleGroup
        type="single"
        variant="outline"
        size="xs"
        value={primitiveFamily(primitive)}
        /* `type="single"` do Radix desmarca no segundo clique (value vazio), e
           uma fase sem forma não existe: o vazio é ignorado. */
        onValueChange={(v) => {
          if (v) onChange(v as PrimitiveFamily);
        }}
        aria-label={label}
      >
        {formasOferecidas(primitive).map((familia) => {
          const Icone = FAMILY_ICON[familia];
          return (
            <Tooltip key={familia}>
              <TooltipTrigger asChild>
                {/* O `TooltipTrigger asChild` escreve o `data-state` DELE
                    (`closed`, `delayed-open`) por cima do `on`/`off` do item, e o
                    DS pinta o ativo por `data-[state=on]`. O espelho em
                    `aria-checked:` devolve a cor: no grupo `single` o item é um
                    `radio` e o `aria-checked` não passa pelo trigger. É o mesmo
                    contorno que este grupo usou quando os segmentos eram mudos. */}
                <ToggleGroupItem
                  value={familia}
                  className="aria-checked:bg-accent/20 aria-checked:text-accent-foreground dark:aria-checked:bg-accent/30"
                >
                  <Icone className="size-3.5" />
                  {/* `<span>` obrigatório: o DS escolhe a forma do item por
                      `[&:has(>svg:only-child)]`, e `:only-child` ignora nó de texto.
                      Rótulo solto mantém o item quadrado de 28px com `px-0` e o nome
                      vaza para fora dele. Ver a mesma nota no `HumanInteractionChoice`. */}
                  <span>{FAMILY_LABEL[familia]}</span>
                </ToggleGroupItem>
              </TooltipTrigger>
              <TooltipContent className="max-w-64">{FAMILY_HINT[familia]}</TooltipContent>
            </Tooltip>
          );
        })}
      </ToggleGroup>
      <p className="text-caption text-muted-foreground">{execucao}</p>
    </div>
  );
}
