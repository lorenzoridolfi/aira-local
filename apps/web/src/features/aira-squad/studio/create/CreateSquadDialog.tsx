import { useMemo, useState } from "react";
import { Astroid } from "@/components/icons/astroid";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Label } from "@aira/ui/components/label";
import { ListItem } from "@aira/ui/components/list-item";
import { Textarea } from "@aira/ui/components/textarea";
import { useCreateSquad } from "../lib/use-create-squad";
import { useDuplicateSquad } from "../lib/use-duplicate-squad";
import { useStudioStore } from "../lib/studio-store";
import { rankSquads } from "./create-squad-ranking";
import { DECISION_PLACEHOLDER, DECISION_QUESTION } from "./decision-question";

/**
 * Criar squad — um diálogo de dois passos sobre a prateleira.
 *
 * Passo 1 é a primeira das cinco perguntas da §6.5 ("que decisão este squad
 * ajuda a tomar?"), que a própria seção chama de a primeira "porque é o norte".
 * Ela trabalha DUAS vezes, e é isso que a paga: vira o elo `decision` do Alvo da
 * sessão do squad novo e ordena a lista do passo 2. Foi o que dispensou uma
 * busca separada.
 *
 * As duas saídas ficam desabilitadas enquanto a pergunta não tem resposta: as
 * duas gravam a decisão no squad que nasce, e deixar passar em branco seria
 * perguntar para jogar fora.
 *
 * Passo 2 é a lista do que já roda, e nada além dela — a mesma anatomia do
 * `PickAgentDialog`: `ListItem` dentro de uma lista com divisor, sem grupo de
 * avatares. Copiar arrasta elenco, processo e entregável, então a linha diz o
 * que a pessoa precisa saber antes de escolher: o que o squad decide, quantos
 * sentam à mesa e se está no ar.
 *
 * Isto era a tela `/canvas/library/squads/new` até 2026-09-09. A rota virou
 * redirect para a prateleira: com o passo 2 sendo uma lista de linhas, e não uma
 * grade de cards, a decisão coube no diálogo — e duas superfícies fazendo a
 * mesma pergunta divergiriam no primeiro ajuste de tom.
 */
export function CreateSquadDialog({
  aberto,
  onClose,
  cliente,
}: {
  aberto: boolean;
  onClose: () => void;
  /** O cliente escolhido no seletor do Studio: o squad nasce dele. Ausente = o da sidebar. */
  cliente?: string | null;
}) {
  const { state } = useStudioStore();
  const [decisao, setDecisao] = useState("");
  const [passo, setPasso] = useState<"decisao" | "copiar">("decisao");
  const duplicar = useDuplicateSquad();
  const { criar: criarDoZero } = useCreateSquad();

  /* A ordem da lista continua saindo da pergunta: o parecido sobe, o resto segue
     por nome. Sem pergunta o rank devolve alfabético — mas aqui ele nunca roda
     vazio, porque o passo 2 só é alcançável com a decisão escrita. */
  const rank = useMemo(() => rankSquads(state.squads, decisao), [state.squads, decisao]);

  const respondeu = decisao.trim().length > 0;

  /* Fechar é desistir: o passo e o texto voltam ao início. Um diálogo que
     reabre no passo 2 com a decisão de ontem promete uma continuação que a loja
     não guarda. */
  const fechar = () => {
    setPasso("decisao");
    setDecisao("");
    onClose();
  };

  return (
    <Dialog
      open={aberto}
      onOpenChange={(open) => {
        if (!open) fechar();
      }}
    >
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        {passo === "decisao" ? (
          <>
            <DialogHeader>
              <DialogTitle>Novo squad</DialogTitle>
            </DialogHeader>

            <div className="flex flex-col gap-2">
              <Label htmlFor="squad-novo-decisao" className="font-semibold">
                {DECISION_QUESTION}
              </Label>
              <Textarea
                id="squad-novo-decisao"
                value={decisao}
                onChange={(e) => setDecisao(e.target.value)}
                rows={4}
                placeholder={DECISION_PLACEHOLDER}
              />
            </div>

            {/* Duas portas do mesmo tamanho, empilhadas: o Figma de 09/09 não
                elege uma primária, e a hierarquia entre montar e copiar passou a
                ser a ordem, não o peso. */}
            <div className="flex flex-col gap-2">
              <Button
                variant="outline"
                className="w-full justify-center"
                /* Sem backend (07/10): cria na loja e navega. O squad vai ao
                   banco no `Sugerir squad` do plano. */
                disabled={!respondeu}
                onClick={() => {
                  criarDoZero(decisao, cliente === undefined ? undefined : { tenantId: cliente });
                }}
              >
                Montar do zero
              </Button>
              <Button
                variant="outline"
                className="w-full justify-center"
                disabled={!respondeu}
                onClick={() => setPasso("copiar")}
              >
                Copiar e adaptar squads
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Qual squad quer copiar?</DialogTitle>
            </DialogHeader>

            <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
              {rank.length === 0 ? (
                <p className="px-3 py-6 text-center text-small text-muted-foreground">
                  Nenhum squad na biblioteca para copiar.
                </p>
              ) : (
                <ul>
                  {rank.map(({ squad }) => (
                    <li key={squad.slug} className="border-b border-border last:border-0">
                      <button
                        type="button"
                        /* A decisão vai junto: as duas saídas gravam a
                           mesma resposta, como o topo deste arquivo promete. */
                        onClick={() => duplicar(squad, decisao)}
                        className="flex w-full items-center px-3 py-2 text-left hover:bg-accent/10 focus-visible:bg-accent/10 focus-visible:outline-none"
                      >
                        <ListItem
                          className="min-w-0 flex-1"
                          title={<span className="text-small font-medium">{squad.name}</span>}
                          subtitle={squad.description}
                          /* Largura fixa à direita: é o que faz a descrição
                             truncar mais cedo e a situação de cada squad cair
                             na mesma coluna, legível de relance. */
                          trailing={
                            <span className="flex w-24 items-center justify-end gap-2">
                              <span className="flex items-center gap-1 text-tiny text-muted-foreground">
                                <Astroid className="size-3 shrink-0" />
                                {squad.members.length}
                              </span>
                              <Badge
                                variant={squad.lifecycle === "published" ? "success" : "warning"}
                                className="h-4 px-1.5 py-0 text-tiny font-medium"
                              >
                                {squad.lifecycle === "published" ? "Ativa" : "Rascunho"}
                              </Badge>
                            </span>
                          }
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* A volta preserva o que foi escrito: sem ela, trocar de ideia sobre
                copiar custaria digitar a decisão de novo. */}
            <DialogFooter>
              <Button variant="ghost" size="sm" onClick={() => setPasso("decisao")}>
                Voltar
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
