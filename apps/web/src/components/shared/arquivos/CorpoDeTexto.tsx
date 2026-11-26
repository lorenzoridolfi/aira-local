import { CodeXml, Eye } from "lucide-react";
import { CodeSurface } from "@aira/ui/components/code-block";
import { ToggleGroup, ToggleGroupItem } from "@aira/ui/components/toggle-group";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import { Aviso } from "./CorpoDoArquivo";

/**
 * O corpo de texto do arquivo aberto (camada C2 da spec `2026-10-23-arquivos`): o `.md`
 * e o texto que o api-app extraiu do Office abrem formatados, e o código fica a um
 * clique no alternador, que mora na ponta direita da `BarraDoArquivo` (desde 23/10;
 * até então o contexto mostrava o texto cru; no meio até 05/11). Sem cabeçalho próprio: a barra
 * já é a barra de ferramentas do arquivo.
 */

export type Vista = "visualizar" | "codigo";

export function AlternadorDeVista({ vista, onChange }: { vista: Vista; onChange: (vista: Vista) => void }) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="xs"
      aria-label="Modo de visualização"
      value={vista}
      // O Radix manda "" ao clicar no ativo: a vista sempre tem um valor.
      onValueChange={(v) => v && onChange(v as Vista)}
    >
      <ToggleGroupItem value="visualizar" aria-label="Visualizar">
        <Eye />
      </ToggleGroupItem>
      <ToggleGroupItem value="codigo" aria-label="Código">
        <CodeXml />
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

export function CorpoDeTexto({ nome, texto, vista }: { nome: string; texto: string; vista: Vista }) {
  if (!texto.trim()) return <Aviso>Nenhum texto foi extraído deste arquivo.</Aviso>;
  if (vista === "codigo") {
    return (
      // O `CodeSurface` rola nos dois eixos dentro da altura da janela: rolando por fora,
      // a barra horizontal ficava no fim do texto e não na base da janela.
      <CodeSurface
        value={texto}
        language="markdown"
        size="md"
        readOnly
        maxHeight="100%"
        label={`Texto de ${nome}`}
        className="min-h-0 min-w-0 flex-1"
      />
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="p-6 text-sm leading-relaxed">
        <ChatMarkdown content={texto} />
      </div>
    </div>
  );
}
