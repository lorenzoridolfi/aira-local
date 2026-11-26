import { useState } from "react";
import { Globe } from "lucide-react";

import { Button } from "@aira/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@aira/ui/components/dialog";
import { Textarea } from "@aira/ui/components/textarea";

import type { CelulaDoCliente, MudancaDaCelula } from "../../lib/use-comportamentos";
import { BUSCA_SEM_FONTE, mesmaBusca, temFonte } from "../compose/sections/busca-na-web";
import { CamposDaBusca, VoltarAoOriginal } from "../compose/sections/BuscaDoAgenteDialog";
import type { BuscaDoAgente } from "../lib/studio-types";
import type { AlvoDaCelula } from "./ProcessoEmGrade";

/**
 * O popup da célula da grade do cliente (spec §10.7): a versão do cliente das DUAS
 * coisas que a fase configura por agente no "Quem participa" do Workflows, a tarefa e a
 * busca na web, num popup só (23/10). Até então eram dois, um pelo rosto e outro pelo
 * globo ao lado dele, e a grade carregava um globo em toda célula; agora o rosto é o
 * único gesto, e a célula só marca o que o cliente mudou (o check) e quem busca (o
 * globo pequeno). Os campos da busca são os do popup do Workflows (`CamposDaBusca`).
 *
 * O popup abre com o que vale para o cliente: a versão dele, se há; senão a do squad,
 * copiada. Salvar igual ao squad não registra nada (a célula volta ao squad), e a
 * tarefa vazia também: "apagar o texto volta ao do squad" foi a decisão. O **Voltar ao
 * original** repõe as duas coisas do squad, e só grava no Salvar.
 */

/** O que o Salvar da tarefa grava: a tarefa do cliente, ou vazio quando ela é a do squad. */
export function mudancaDaTarefa(alvo: AlvoDaCelula, texto: string): MudancaDaCelula {
  return { tarefa: texto.trim() === alvo.tarefaDoSquad.texto.trim() ? "" : texto };
}

/** O que o Salvar da busca grava: `null` quando é a do squad; senão a do cliente, e a
    que não busca quando não ficou fonte nenhuma. */
export function mudancaDaBusca(alvo: AlvoDaCelula, busca: BuscaDoAgente | null): MudancaDaCelula {
  const doSquad = alvo.buscaDoSquad && temFonte(alvo.buscaDoSquad) ? alvo.buscaDoSquad : null;
  if (mesmaBusca(busca, doSquad)) return { busca: null };
  return { busca: busca ?? BUSCA_SEM_FONTE };
}

/** A busca como ela conta: sem fonte nenhuma, a pergunta não importa, e é "não busca". */
const comoConta = (busca: BuscaDoAgente | null): BuscaDoAgente => (busca && temFonte(busca) ? busca : BUSCA_SEM_FONTE);

export function CelulaDoClienteDialog({
  alvo,
  cliente,
  celula,
  sites,
  onSalvar,
  onClose,
}: {
  alvo: AlvoDaCelula | null;
  cliente: string;
  /** O registrado para o agente nesta fase. */
  celula: CelulaDoCliente;
  /** Os sites de pesquisa do squad (`sourcePolicy.domains`), as opções das checkboxes. */
  sites: readonly string[];
  onSalvar: (mudanca: MudancaDaCelula) => Promise<boolean>;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={alvo !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto" aria-describedby={undefined}>
        {alvo && (
          /* A `key` remonta o formulário a cada célula: reabrir relê o registrado, em vez
             de trazer de volta o que o Cancelar descartou. O registrado entra nela porque
             a lista pode chegar depois de a célula abrir. */
          <CelulaDoClienteForm
            key={`${alvo.faseId}|${alvo.face.slug}|${celula.tarefa}|${JSON.stringify(celula.busca)}`}
            alvo={alvo}
            cliente={cliente}
            celula={celula}
            sites={sites}
            onSalvar={async (mudanca) => {
              if (await onSalvar(mudanca)) onClose();
            }}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CelulaDoClienteForm({
  alvo,
  cliente,
  celula,
  sites,
  onSalvar,
  onClose,
}: {
  alvo: AlvoDaCelula;
  cliente: string;
  celula: CelulaDoCliente;
  sites: readonly string[];
  onSalvar: (mudanca: MudancaDaCelula) => Promise<void>;
  onClose: () => void;
}) {
  const nome = alvo.face.name;
  const campo = `${alvo.faseId}-${alvo.face.slug}`;
  const buscaDoSquad = comoConta(alvo.buscaDoSquad);
  const [texto, setTexto] = useState(celula.tarefa || alvo.tarefaDoSquad.texto);
  /* Quem não busca no squad abre sem fonte marcada: ligar a busca é marcar uma. */
  const [busca, setBusca] = useState<BuscaDoAgente>(celula.busca ?? buscaDoSquad);
  const [salvando, setSalvando] = useState(false);
  const igualAoSquad =
    texto.trim() === alvo.tarefaDoSquad.texto.trim() && mesmaBusca(comoConta(busca), buscaDoSquad);

  const salvar = async () => {
    setSalvando(true);
    try {
      await onSalvar({
        ...mudancaDaTarefa(alvo, texto),
        ...mudancaDaBusca(alvo, temFonte(busca) ? busca : null),
      });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      {/* `pr-8`: o X do `DialogContent` é `absolute`, ver o `TarefaForm`. */}
      <DialogHeader className="pr-8">
        <DialogTitle>O que esta fase pede a {nome}</DialogTitle>
        <p className="text-caption text-muted-foreground">
          {alvo.fase} · {cliente}
        </p>
      </DialogHeader>
      <div className="grid gap-5">
        <Textarea
          id={`tarefa-do-cliente-${campo}`}
          aria-label={`Tarefa de ${nome}`}
          placeholder={`Escreva o que ${nome} faz nesta fase para ${cliente}. Vazio, vale a tarefa do squad.`}
          autoFocus
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className="min-h-28 text-small"
        />
        <section aria-labelledby={`busca-do-cliente-${campo}`} className="grid gap-4 border-t border-border/60 pt-4">
          <h3 id={`busca-do-cliente-${campo}`} className="flex items-center gap-1.5 text-small font-medium text-foreground">
            <Globe aria-hidden className="size-3.5 text-muted-foreground" />
            Busca na web
          </h3>
          <CamposDaBusca campo={`busca-do-cliente-${campo}-pergunta`} nome={nome} valor={busca} sites={sites} onChange={setBusca} />
        </section>
      </div>
      <DialogFooter>
        <VoltarAoOriginal
          disabled={igualAoSquad}
          onClick={() => {
            setTexto(alvo.tarefaDoSquad.texto);
            setBusca(buscaDoSquad);
          }}
        />
        <Button variant="outline" size="sm" onClick={onClose}>
          Cancelar
        </Button>
        <Button size="sm" disabled={salvando} onClick={() => void salvar()}>
          {salvando ? "Salvando…" : "Salvar"}
        </Button>
      </DialogFooter>
    </>
  );
}
