import { useState } from "react";

import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Label } from "@aira/ui/components/label";
import { Textarea } from "@aira/ui/components/textarea";

import type { PhaseSpec } from "../../lib/studio-types";

/**
 * Como o orquestrador conduz ESTA fase, num popup (2026-09-11).
 *
 * São as duas chaves de `tarefa_por_especialista` que não pertencem a assento
 * nenhum, `orchestrator` e `orchestrator_auto`. Até 10/09 elas se editavam
 * como "Roteiro por fase" no bloco 5 do plano, uma lista paralela das mesmas
 * fases que o bloco 3 já lista, com um seletor `Sessão sem você · Sessão com
 * você` para escolher qual das duas se estava lendo. O usuário (11/09) achou
 * o bloco contraditório com a tarefa da fase, e tinha razão na metade: não é
 * contradição, é o mesmo mapa (`priorizacao.yaml` tem a tarefa de cinco
 * assentos e `orchestrator:` logo abaixo), mas o lugar de editar é o mesmo
 * das outras linhas do mapa, a lista "Quem participa" da fase. O orquestrador
 * é a primeira linha dela, e este é o popup do botão dessa linha, gêmeo do
 * `SeatTaskDialog`.
 *
 * O seletor de modo SAIU. No motor (`runner._orch_task`, 2639-2650)
 * `orchestrator` é lido nos dois modos de sessão; `orchestrator_auto` só entra
 * na sessão sem você e, quando existe, vence. A diferença só pesa na fase COM
 * checkpoint: ali, sem você, o motor ignora `orchestrator` e cai na orientação
 * genérica de "não pare", então é a única fase em que vale escrever a segunda.
 * O corpus confirma: as 5 fases que declaram `orchestrator_auto` são todas
 * `participacao: gate`. Por isso o segundo campo aparece só na fase com
 * checkpoint, ou quando a chave já tem texto (o que o corpus escreveu não some
 * da tela por causa de uma regra da tela).
 *
 * Grava no Salvar, e vazio APAGA a chave, pelas mesmas razões do
 * `SeatTaskDialog`: o botão da linha muda de estado conforme o texto, e
 * ausência é o que o motor lê como "conduz pelo que a fase pede".
 */
export interface OrchestratorTaskAlvo {
  /** Como o orquestrador se chama neste squad, para o título do popup. */
  nome: string;
}

export const CHAVE_CONDUCAO = "orchestrator";
export const CHAVE_CONDUCAO_SEM_VOCE = "orchestrator_auto";

export function textoDaConducao(spec: Pick<PhaseSpec, "tasks">): string {
  return spec.tasks[CHAVE_CONDUCAO] ?? "";
}

export function textoDaConducaoSemVoce(spec: Pick<PhaseSpec, "tasks">): string {
  return spec.tasks[CHAVE_CONDUCAO_SEM_VOCE] ?? "";
}

/** A linha do orquestrador tem condução própria quando qualquer das duas
    chaves tem texto: é o que acende o botão em verde. */
export function temConducao(spec: Pick<PhaseSpec, "tasks">): boolean {
  return textoDaConducao(spec).trim() !== "" || textoDaConducaoSemVoce(spec).trim() !== "";
}

export function writeConducao(
  spec: PhaseSpec,
  texto: string,
  semVoce: string | null,
): PhaseSpec {
  const tasks = { ...spec.tasks };
  const grava = (chave: string, valor: string | null) => {
    const limpo = (valor ?? "").trim();
    if (limpo) tasks[chave] = limpo;
    else delete tasks[chave];
  };
  grava(CHAVE_CONDUCAO, texto);
  /* `null` é "o campo não estava na tela": a chave fica como estava. */
  if (semVoce !== null) grava(CHAVE_CONDUCAO_SEM_VOCE, semVoce);
  return { ...spec, tasks };
}

export function OrchestratorTaskDialog({
  alvo,
  spec,
  comCheckpoint,
  onChangeSpec,
  onClose,
}: {
  /** `null` fecha — quem abriu a linha é que controla. */
  alvo: OrchestratorTaskAlvo | null;
  spec: PhaseSpec;
  /** A fase para com você (`gate`, `contribute` ou `collaborate`): é onde o texto sem você pesa. */
  comCheckpoint: boolean;
  onChangeSpec: (updater: (atual: PhaseSpec) => PhaseSpec) => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={alvo !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {/* `aria-describedby={undefined}` pela mesma razão do `SeatTaskDialog`:
          a instrução é placeholder, e o Radix avisaria a cada abertura. */}
      <DialogContent className="max-w-lg" aria-describedby={undefined}>
        {alvo && (
          /* A `key` remonta o formulário a cada abertura: o rascunho que o
             Cancelar descartou não volta. */
          <OrchestratorTaskForm
            key={`${alvo.nome}:${textoDaConducao(spec)}:${textoDaConducaoSemVoce(spec)}`}
            alvo={alvo}
            inicial={textoDaConducao(spec)}
            inicialSemVoce={textoDaConducaoSemVoce(spec)}
            comCheckpoint={comCheckpoint}
            onChangeSpec={onChangeSpec}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function OrchestratorTaskForm({
  alvo,
  inicial,
  inicialSemVoce,
  comCheckpoint,
  onChangeSpec,
  onClose,
}: {
  alvo: OrchestratorTaskAlvo;
  inicial: string;
  inicialSemVoce: string;
  comCheckpoint: boolean;
  onChangeSpec: (updater: (atual: PhaseSpec) => PhaseSpec) => void;
  onClose: () => void;
}) {
  const [texto, setTexto] = useState(inicial);
  const [semVoce, setSemVoce] = useState(inicialSemVoce);
  /* O segundo campo só existe onde pesa (ver o cabeçalho do arquivo), mas
     texto que o corpus já escreveu continua na tela. */
  const mostraSemVoce = comCheckpoint || inicialSemVoce.trim() !== "";

  const salvar = () => {
    onChangeSpec((s) => writeConducao(s, texto, mostraSemVoce ? semVoce : null));
    onClose();
  };

  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle>Como {alvo.nome} conduz esta fase</DialogTitle>
      </DialogHeader>
      <div className="grid gap-4">
        {/* Sem `Label` visível no primeiro campo: o título do popup já o
            nomeia, como no popup do assento. O placeholder diz o que o vazio
            faz, e é a frase que o bloco 5 usava. */}
        <Textarea
          aria-label={`Condução de ${alvo.nome}`}
          placeholder="Vazio: o orquestrador conduz pelo que a fase pede."
          autoFocus
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className="min-h-32 text-small"
        />
        {mostraSemVoce && (
          <div className="grid gap-1.5">
            {/* O rótulo diz QUANDO este texto vale, e o texto de apoio diz por
                que a fase o pede: esta fase para com você, e sem você o motor
                não lê o campo de cima. */}
            <Label htmlFor="conducao-sem-voce">Quando a sessão roda sem você</Label>
            <Textarea
              id="conducao-sem-voce"
              placeholder="Vazio: entra a orientação genérica do modo autônomo."
              value={semVoce}
              onChange={(e) => setSemVoce(e.target.value)}
              className="min-h-24 text-small"
            />
            <p className="text-caption text-muted-foreground">
              Esta fase para com você. Sem você, o orquestrador segue por este texto.
            </p>
          </div>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" size="sm" onClick={onClose}>
          Cancelar
        </Button>
        <Button size="sm" onClick={salvar}>
          Salvar
        </Button>
      </DialogFooter>
    </>
  );
}
