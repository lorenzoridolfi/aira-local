import { useState } from "react";

import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Textarea } from "@aira/ui/components/textarea";

import { VoltarAoOriginal } from "./BuscaDoAgenteDialog";
import { writeSeatTask, type SeatRow } from "./phase-seats";
import type { PhaseSpec } from "../../lib/studio-types";

/** Que linha se está detalhando, e com que nome a lista a mostra. */
export interface SeatTaskAlvo {
  /** O endereço da linha em `participants`/`tasks` — o slug de quem senta, ou
      o assento enquanto ele está vago. Ver `phase-seats.ts`. */
  addr: string;
  /** O nome de quem senta — o mesmo que a linha mostra. */
  nome: string;
}

/**
 * O que esta fase pede a UMA pessoa, num popup (2026-09-10).
 *
 * Era uma coluna de campos à direita da lista de participantes, desde 09/09.
 * A coluna funcionava, mas cobrava a largura: o painel da fase tem espaço para
 * uma coisa de cada vez, e metade dele ficava reservada para caixas de texto
 * que na maioria das fases estão vazias — porque vazio é o default e significa
 * "herda a tarefa da fase".
 *
 * O popup era do ASSENTO até a tarde de 10/09, e por isso o texto de uma das
 * três painelistas era o texto das três. Agora é da PESSOA, endereçada pelo
 * slug dela (`SeatRow.addr`); `writeSeatTask` cuida de desfazer a herança do
 * assento no arquivo, na primeira edição.
 *
 * **Grava no Salvar, não ao vivo.** É a exceção do painel, onde todo o resto
 * escreve a cada tecla. Duas razões: o botão da linha muda de "Definir tarefa"
 * para "Tarefa específica" conforme o campo, e ao vivo ele viraria na primeira
 * letra, atrás do modal, sem ninguém ver; e um popup com "Cancelar" que mesmo
 * assim já escreveu é uma promessa quebrada.
 *
 * **Salvar vazio APAGA a chave**, não grava `""`. O arquivo da receita não deve
 * carregar tarefa em branco: ausência é o que o motor lê como "herda a fase", e
 * é o mesmo que `toggleSeatRow` faz ao desmarcar a linha.
 *
 * O formulário é o `TarefaForm`, que a aba do cliente também monta (21/10): lá
 * o mesmo popup edita a versão do cliente da tarefa, e a gravação é a rota.
 *
 * `linhasOriginais` são as da mesma fase no squad do acervo, quando o Workflows edita
 * para um cliente (a cópia do cliente, 23/10): com elas, o popup ganha o **Voltar ao
 * original**, que traz a tarefa que o acervo define para a pessoa.
 */
export function SeatTaskDialog({
  alvo,
  linhas,
  linhasOriginais,
  onChangeSpec,
  onClose,
}: {
  /** `null` fecha — quem abriu a linha é que controla. */
  alvo: SeatTaskAlvo | null;
  /** As linhas como a lista as mostra: é delas que sai o texto atual, e é com
      elas que a escrita sabe quem mais divide o assento. */
  linhas: SeatRow[];
  linhasOriginais?: SeatRow[] | null;
  onChangeSpec: (updater: (atual: PhaseSpec) => PhaseSpec) => void;
  onClose: () => void;
}) {
  const linha = alvo ? linhas.find((l) => l.addr === alvo.addr) : undefined;
  return (
    <Dialog
      open={alvo !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {/* `aria-describedby={undefined}` porque este popup não tem mais
          descrição: a instrução virou placeholder do campo (2026-09-10). Sem
          isto o Radix avisa no console a cada abertura, procurando a descrição
          que ele espera de todo `DialogContent`. */}
      <DialogContent className="max-w-lg" aria-describedby={undefined}>
        {alvo && linha && (
          /* O rascunho nasce da linha e morre com o popup. A `key` garante
             isso: reabrir a mesma pessoa remonta o formulário e relê o texto,
             em vez de trazer de volta o que o Cancelar acabou de descartar. */
          <TarefaForm
            key={alvo.addr}
            campo={`seat-task-${alvo.addr}`}
            nome={alvo.nome}
            inicial={linha.task}
            original={linhasOriginais ? (linhasOriginais.find((l) => l.addr === alvo.addr)?.task ?? "") : undefined}
            placeholder="Escreva só o que muda para quem senta aqui. Vazio, o assento herda a tarefa da fase."
            onSalvar={(texto) => {
              onChangeSpec((s) => writeSeatTask(s, linhas, alvo.addr, texto));
              onClose();
            }}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * O formulário do popup da tarefa: título, o campo e Cancelar · Salvar. É o mesmo
 * no Workflows (a tarefa do squad) e na aba do cliente (a versão do cliente, com a
 * linha "Fase N · nome · cliente" sob o título, `subtitulo`). `onSalvar` pode ser
 * assíncrono: enquanto espera, o botão diz "Salvando…" e trava. Com `original`, o
 * rodapé ganha o **Voltar ao original**, que repõe o texto e só grava no Salvar.
 */
export function TarefaForm({
  campo,
  nome,
  subtitulo,
  inicial,
  original,
  placeholder,
  onSalvar,
  onClose,
}: {
  /** O id do campo. */
  campo: string;
  nome: string;
  subtitulo?: string;
  inicial: string;
  /** O texto do original; vazio é "herda a tarefa da fase". */
  original?: string;
  placeholder: string;
  onSalvar: (texto: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const [texto, setTexto] = useState(inicial);
  const [salvando, setSalvando] = useState(false);

  const salvar = async () => {
    setSalvando(true);
    try {
      await onSalvar(texto);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      {/* `pr-8` porque o botão de fechar do `DialogContent` é `absolute` e não
          reserva espaço: o título ia por baixo do X assim que o nome era
          comprido, e "O que esta fase pede a Especialista de Setor Financeiro"
          é o caso normal aqui, não o extremo. A folga é a largura do botão
          (`size-4` mais o `p-1`) contada a partir do `p-6` do popup. */}
      <DialogHeader className="pr-8">
        <DialogTitle>O que esta fase pede a {nome}</DialogTitle>
        {subtitulo && <p className="text-caption text-muted-foreground">{subtitulo}</p>}
      </DialogHeader>
      {/* Sem `Label` visível: o título do popup já nomeia o campo, e repeti-lo
          seria a mesma frase duas vezes numa caixa que só tem um campo. O nome
          acessível vem do `aria-label`, como na coluna.

          A instrução desceu do `DialogDescription` para o PLACEHOLDER
          (2026-09-10). Ela só serve enquanto a caixa está vazia, que é
          exatamente quando o placeholder aparece; escrita acima do campo, ela
          continuava ocupando duas linhas do popup depois de já ter sido lida e
          obedecida. */}
      <Textarea
        id={campo}
        aria-label={`Tarefa de ${nome}`}
        placeholder={placeholder}
        autoFocus
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        className="min-h-40 text-small"
      />
      <DialogFooter>
        {original !== undefined && (
          <VoltarAoOriginal disabled={texto.trim() === original.trim()} onClick={() => setTexto(original)} />
        )}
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
