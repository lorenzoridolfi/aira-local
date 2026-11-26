import { Moon, Sun } from "lucide-react";
import { ToggleIcon } from "@aira/ui/components/toggle-icon";
import { useTheme } from "@/providers/ThemeProvider";

/**
 * ThemeToggle — alterna claro/escuro num único toque (sun ↔ moon).
 *
 * Portado do aira-demo-febraban, onde substituiu o submenu "Tema" do UserMenu
 * (uma ação binária não precisa de dropdown). Aqui o UserMenu MANTÉM o submenu:
 * o único consumidor deste toggle é o rodapé do AppSidebarDemoFebraban, que
 * exibe os dois lado a lado — o toggle pelo atalho de um toque, o UserMenu pela
 * saída da conta, que o demo (totem sem login) não precisava ter.
 */
export function ThemeToggle() {
  const { isDarkMode, toggleTheme } = useTheme();
  return (
    <ToggleIcon
      variant="icon"
      size="lg"
      aria-label="Alternar tema"
      unpressedIcon={<Sun />}
      pressedIcon={<Moon />}
      pressed={isDarkMode}
      onPressedChange={() => toggleTheme()}
      // O bg "on" do Toggle marca estado selecionado (ex: bold ativo numa
      // toolbar) — aqui pressed=isDarkMode fica true o tempo todo no dark
      // mode, então esse bg ficaria permanentemente aceso (parece travado
      // em "ativo"). Neutraliza pra só o ícone trocar, com hover normal de
      // icon-button de sidebar. Os pares data-[state=on]:hover: (e a versão
      // dark:) são explícitos porque o seletor combinado empata em
      // especificidade com dark:data-[state=on]:bg-transparent (a própria
      // linha abaixo) e vem antes no stylesheet do Tailwind — sem o par
      // dark:, esse override "vazio" ganha e mata o hover só no dark mode.
      className="text-muted-foreground hover:bg-sidebar-accent hover:text-foreground data-[state=on]:bg-transparent dark:data-[state=on]:bg-transparent data-[state=on]:text-muted-foreground data-[state=on]:hover:bg-sidebar-accent data-[state=on]:hover:text-foreground dark:data-[state=on]:hover:bg-sidebar-accent dark:data-[state=on]:hover:text-foreground"
    />
  );
}
