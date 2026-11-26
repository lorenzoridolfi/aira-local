import type { ComponentProps } from "react";
import { MoreVertical } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { IconButton } from "@aira/ui/components/icon-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { REASONING_LEVELS, type ReasoningLevel } from "../../lib/studio-types";

/**
 * O nível de raciocínio de quem roda uma peça: assento, orquestrador ou juiz.
 *
 * Substituiu o seletor de MODELO (10/09 a 15/09), que listava specs técnicos
 * (`openai:gpt-5.4`). Na reunião técnica de 14/09 o time decidiu que quem monta
 * o squad escolhe o esforço, e o backend decide o modelo e segura o custo. O
 * spec que o YAML já declara não some: continua no arquivo e muda pela aba Code.
 *
 * Duas formas, uma escolha: o `ReasoningLevelSelect` onde há rótulo visível (o
 * juiz, no bloco da verificação) e o `ReasoningLevelMenu` na linha da mesa, onde
 * o nível é preset do menu ⋮ e as ações do assento ficam expostas (15/09).
 *
 * O nível é rascunho local (ver `ReasoningLevel`), então quem usa um dos dois
 * mostra `AVISO_DO_NIVEL` quando algum nível estiver escolhido. Onde o motor não
 * acompanha, a tela não promete.
 */

/** O valor do controle para o `null`. A string vazia não serve: o Select do
    Radix a reserva para "nada escolhido". O id interno segue `"sessao"`
    (endereço, não texto de tela) mesmo depois do rótulo virar "Padrão". */
const NIVEL_DA_SESSAO = "sessao";

/** "Padrão", não "Nível da sessão" (usuário, 15/09, à noite): mais curto,
    mesmo significado — é o nível que roda quando ninguém escolheu outro. */
const ROTULO_PADRAO = "Padrão";

export const AVISO_DO_NIVEL =
  "O nível ainda não chega ao motor: roda o modelo da sessão ou o da aba Code.";

/** O rótulo de um nível escolhido; `null` para o da sessão, que a linha da mesa
    não escreve (só o que mudou aparece). */
export function rotuloDoNivel(nivel: ReasoningLevel | null | undefined): string | null {
  if (!nivel) return null;
  return REASONING_LEVELS.find((n) => n.value === nivel)?.label ?? null;
}

const paraNivel = (v: string): ReasoningLevel | null =>
  v === NIVEL_DA_SESSAO ? null : (v as ReasoningLevel);

interface ReasoningLevelSelectProps {
  value: ReasoningLevel | null | undefined;
  onChange: (nivel: ReasoningLevel | null) => void;
  /** Nome acessível, quando não há `<Label htmlFor>` visível. */
  "aria-label"?: string;
  /** Para um `<Label htmlFor>` visível, como no bloco da verificação. */
  id?: string;
  size?: ComponentProps<typeof SelectTrigger>["size"];
  align?: ComponentProps<typeof SelectContent>["align"];
}

export function ReasoningLevelSelect({
  value,
  onChange,
  "aria-label": ariaLabel,
  id,
  size,
  align,
}: ReasoningLevelSelectProps) {
  return (
    <Select value={value ?? NIVEL_DA_SESSAO} onValueChange={(v) => onChange(paraNivel(v))}>
      <SelectTrigger id={id} size={size} aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align={align}>
        <SelectItem value={NIVEL_DA_SESSAO}>{ROTULO_PADRAO}</SelectItem>
        {REASONING_LEVELS.map((n) => (
          <SelectItem key={n.value} value={n.value}>
            {n.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface ReasoningLevelMenuProps {
  value: ReasoningLevel | null | undefined;
  onChange: (nivel: ReasoningLevel | null) => void;
}

/**
 * O menu ⋮ da linha da mesa, com os níveis como presets (usuário, 15/09: "os
 * níveis da sessão são presetados no moreButton"). Um grupo de rádio, e não
 * itens soltos: a escolha é uma entre quatro, e o item marcado diz qual vale.
 *
 * O rótulo do ⋮ NÃO leva mais o nome (usuário, 15/09, à tarde: tooltip curto
 * em tudo, mesmo perdendo a distinção por leitor de tela entre as linhas).
 */
export function ReasoningLevelMenu({ value, onChange }: ReasoningLevelMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="Nível de raciocínio" size="xs">
          <MoreVertical />
        </IconButton>
      </DropdownMenuTrigger>
      {/* `data-no-row-toggle`: o conteúdo é portalado para fora da linha, e o
          `TableList` só ignora por si o clique vindo de `button`. */}
      <DropdownMenuContent align="end" data-no-row-toggle>
        {/* Fonte mínima da escala + cor esmaecida (usuário, 15/09, à noite:
            "não tem hierarquia nas tipografias, o label deveria ter fonte
            mínima"): o rótulo do grupo recua, os quatro presets ficam com o
            peso de item de menu — só assim a lista se lê antes do título. */}
        <DropdownMenuLabel className="text-tiny text-muted-foreground">
          Nível de raciocínio
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={value ?? NIVEL_DA_SESSAO}
          onValueChange={(v) => onChange(paraNivel(v))}
        >
          <DropdownMenuRadioItem value={NIVEL_DA_SESSAO}>{ROTULO_PADRAO}</DropdownMenuRadioItem>
          {REASONING_LEVELS.map((n) => (
            <DropdownMenuRadioItem key={n.value} value={n.value}>
              {n.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
