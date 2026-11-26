import type { ReactNode } from "react";
import { Download, FileText, FileType, Folder, LayoutTemplate, X } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { IconButton } from "@aira/ui/components/icon-button";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import type { JanelaDoCanvas } from "@/components/shared/arquivos/CanvasComJanela";
import type { HubTab } from "../types";
import { ALVO_DO_TOTEM } from "./HeaderDaSessao";

/**
 * A janela da sessão (`/canvas/:sessionId`, spec `2026-10-23-arquivos` §4.1): a barra
 * de 40px no topo do cartão, com as abas **Arquivos · Entregável**, o
 * **Baixar** com os formatos e o X que fecha a janela; abaixo, o conteúdo da aba. Com o
 * chat recolhido, a barra hospeda o que era do header (`janela.cabecalho`): o logo, o
 * nome, o histórico e o mostrar do chat, nessa ordem, antes das abas, e o X some. Até
 * 26/10 os botões iam à ponta, no lugar do X, e trocavam de lado ao recolher. Sem aba (idle) não
 * há abas nem Baixar. O Compartilhar saiu daqui em 23/10: o `SendByEmailModal`
 * segue na pesquisa quali.
 */
export function JanelaDaSessao({
  tab,
  onTabChange,
  onDownload,
  downloadDisabled = false,
  janela,
  children,
}: {
  /** A aba aberta; `null` é a sessão ociosa, sem abas nem Baixar. */
  tab: HubTab | null;
  onTabChange: (tab: HubTab) => void;
  /** Baixa o que a aba mostra. */
  onDownload?: (format: "pdf" | "md") => void;
  /** Trava o Baixar enquanto a sessão processa. */
  downloadDisabled?: boolean;
  janela: JanelaDoCanvas;
  children: ReactNode;
}) {
  const { cabecalho } = janela;
  return (
    // `min-w-0`: sem ele, a linha longa do código alarga a janela e o cartão corta a ponta da direita.
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border pr-2 pl-3">
        {cabecalho?.inicio}
        {cabecalho && <div className="flex min-w-0 shrink items-center">{cabecalho.titulo}</div>}
        {/* Os botões do header seguem o nome, à esquerda, como estavam na coluna do chat;
            o fio os separa das abas, que são da janela. */}
        {cabecalho && <div className="flex shrink-0 items-center gap-0.5">{cabecalho.fim}</div>}
        {cabecalho && tab !== null && <span aria-hidden className="mx-1.5 h-4 w-px bg-border" />}
        {tab !== null && (
          <Tabs value={tab} onValueChange={(value) => onTabChange(value as HubTab)} className="shrink-0">
            <TabsList variant="reveal" size="xs">
              <TabsTrigger value="files">
                <Folder className="size-3.5" />
                Arquivos
              </TabsTrigger>
              {/* O mesmo ícone da aba Entregável do Squad Studio (desde 23/10). */}
              <TabsTrigger value="deliverable">
                <LayoutTemplate className="size-3.5" />
                Entregável
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {tab !== null && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="xs" disabled={downloadDisabled} aria-label="Baixar" className={ALVO_DO_TOTEM}>
                  <Download className="size-3.5" />
                  Baixar
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" size="xs" className="w-44">
                <DropdownMenuItem onClick={() => onDownload?.("md")}>
                  <FileType className="size-4" />
                  Baixar .md
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onDownload?.("pdf")}>
                  <FileText className="size-4" />
                  Baixar PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {/* O X fica atrás de um fio, como na barra do arquivo. Com o chat recolhido a
              janela não fecha, e o X some. */}
          {!cabecalho && (
            <>
              {tab !== null && <span aria-hidden className="mx-1.5 h-4 w-px bg-border" />}
              <IconButton label="Fechar" size="xs" className="text-muted-foreground" onClick={janela.fechar}>
                <X />
              </IconButton>
            </>
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
