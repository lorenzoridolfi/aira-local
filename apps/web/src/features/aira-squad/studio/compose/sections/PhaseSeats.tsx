import { useRef, useState } from "react";

import { Globe } from "lucide-react";
import { Card } from "@aira/ui/components/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";
import type { ModuleFace } from "../page/phase-module";
import { buscaDe, perguntaDe, sitesDe } from "./busca-na-web";
import { BuscaDoAgenteDialog } from "./BuscaDoAgenteDialog";
import { BotaoDaLinha, LinhaDaPessoa } from "./LinhaDaPessoa";
import { OrchestratorMark } from "../page/Faces";
import { paraComVoce, participationOf } from "../phase-run-mode";
import { CrownBadge } from "../../../components/CrownBadge";
import { avatarSrcByName } from "../../../lib/expert-avatar";
import { seatRows, toggleSeatRow, type SeatRow } from "./phase-seats";
import { SeatTaskDialog, type SeatTaskAlvo } from "./SeatTaskDialog";
import {
  OrchestratorTaskDialog,
  temConducao,
  type OrchestratorTaskAlvo,
} from "./OrchestratorTaskDialog";
import { IconeDeInstrucao } from "../../lib/icone-de-instrucao";
import type { PhaseSpec, StudioRecipeRole } from "../../lib/studio-types";

/**
 * Quem participa da fase — uma lista de pessoas, e por pessoa um botão que
 * abre o que a fase pede a ela.
 *
 * Uma linha por PESSOA (2026-09-04): a lista de chips por assento dizia
 * `panelist · 3` e escondia quem eram os três, e a "Nuance por assento" vivia
 * num bloco separado, longe de quem ela descrevia.
 *
 * Era um acordeão (`TableList` do DS, a linha que abre no chevron) até
 * 2026-09-09. A linha tinha então DOIS gestos independentes — a caixa dizia se
 * o assento entra na fase, a chevron abria o texto dele —, e quem estava fora
 * ganhava um campo desabilitado com uma frase explicando a própria
 * inutilidade. Ligar passou a ser um gesto só.
 *
 * **O texto abre num POPUP, e não mais na coluna ao lado** (2026-09-10). Entre
 * 09/09 e 10/09 marcar o assento trazia o campo dele para uma coluna à direita
 * da lista, e essa coluna cobrava metade da largura do painel para caixas que
 * na maioria das fases estão vazias: vazio é o default e quer dizer "herda a
 * tarefa da fase". Agora a linha carrega um botão que diz o estado do texto —
 * `Definir tarefa` quando não há, `Tarefa específica` (verde) quando há — e o
 * texto se edita no `SeatTaskDialog`.
 *
 * **O botão leva um lápis à direita do rótulo** (2026-09-14). Verde, o
 * `Tarefa específica` lia como crachá de estado, não como algo que se abre
 * para editar. O ícone fica dentro do botão, parte do alvo; o nome acessível
 * continua o do `aria-label`. Desde 20/10 o ícone é o `IconeDeInstrucao`, o
 * mesmo das regras do cliente na aba dele: um círculo tracejado com check sem
 * texto, cheio com texto. O lápis lia como editar.
 *
 * **Com o campo foi-se também a largura fixa da lista.** O `sm:w-96` mais
 * `shrink-0` do card existia por um motivo só: sem ele a grade era
 * `sm:grid-cols-2`, a lista ocupava a linha inteira enquanto ninguém estivesse
 * marcado e encolhia para metade no instante em que a primeira caixa era
 * marcada — conteúdo inserido em volta do ponto de interação, com o alvo do
 * próximo clique mudando de lugar. Não há mais nada a entrar ao lado, então não
 * há mais o que reservar: a lista ocupa a largura da seção. Quem a limita agora
 * é o `max-w-3xl` do `PhaseSection` (2026-09-10), a mesma medida dos outros
 * blocos do plano — sem ele, no slide largo do Processo a linha punha o nome
 * numa ponta e o interruptor na outra.
 *
 * **Um interruptor e um botão por PESSOA** (2026-09-10, tarde). Eram por
 * assento: no comitê de crise os três painelistas dividem o `panelist`, e a
 * lista mostrava três linhas que se acendiam juntas, com um botão só na
 * primeira, abrindo o texto das três. Quem compõe não vê assento na lista, vê
 * gente, e esperava mexer numa de cada vez. Agora `participants` e `tasks` são
 * endereçados pelo SLUG do agente (`SeatRow.addr`) — que é o que
 * `corpus/graph.py` já valida do outro lado —, e o assento só endereça a si
 * mesmo enquanto está vago. A leitura continua entendendo a forma antiga, então
 * nenhuma receita precisa ser reescrita para abrir certo. Ver `phase-seats.ts`.
 *
 * **A linha tem altura fixa.** O botão só aparece em quem participa, e sem
 * `min-h` a linha crescia 4px ao ser marcada — a lista inteira dançava embaixo
 * do dedo, e o alvo do próximo clique mudava de lugar. A medida é a da linha
 * COM botão (`h-7` do `size="xs"` mais o `py-1.5`), que é o estado final.
 *
 * **O orquestrador é a primeira linha** (2026-09-11). Ele conduz toda fase,
 * então não tem interruptor: o lugar dele era um chip `conduz` e, desde
 * 14/09, é só a coroa (`CrownBadge`), a mesma do rosto dele na mesa, com
 * "Conduz as fases" no tooltip e no nome acessível. O botão da linha
 * abre o `OrchestratorTaskDialog`, que edita as duas chaves de
 * `tarefa_por_especialista` que são dele (`orchestrator` e
 * `orchestrator_auto`). Até 10/09 elas viviam num bloco próprio do plano, o
 * "Roteiro por fase", uma lista das mesmas fases que o bloco 3 já lista; o
 * usuário viu contradição com a tarefa da fase, e o que havia era o mesmo
 * mapa editado em dois lugares. A linha diz `Definir condução` / `Condução
 * específica`, e não "tarefa": no motor o texto dele é "Orientação de
 * condução" (`runner._phase_guidance`), lido na consolidação, não como tarefa
 * de quem produz.
 *
 * **O controle é um interruptor na ponta direita, e o chip do assento saiu**
 * (2026-09-09). A linha ficou "nome à esquerda, estado à direita", que é a
 * disposição do `CardItemToggle` do DS e a mesma que o plano usa nos direitos
 * do orquestrador. O chip carregava o `roleId` e, quando o assento era
 * partilhado, o `· N` de quantas pessoas o dividem; o popup herdou esse aviso
 * em 10/09 e o perdeu no mesmo dia, a pedido do usuário. Quantos dividem o
 * assento não se lê mais na tela — e desde a tarde de 10/09 também não muda
 * mais nada, porque cada uma responde por si.
 */
export function PhaseSeats({
  phaseId,
  spec,
  roles,
  occupants,
  orchestratorTitle = "",
  sites = [],
  specOriginal,
  onChangeSpec,
}: {
  /** De que fase é esta lista — a chave do rascunho guardado ao desmarcar. */
  phaseId: string;
  spec: PhaseSpec;
  roles: StudioRecipeRole[];
  occupants: Record<string, ModuleFace[]>;
  /** Como o orquestrador se chama neste squad; vazio cai em "Orquestrador". */
  orchestratorTitle?: string;
  /** Os sites permitidos do squad (bloco 2), que o popup da busca oferece em
      checkboxes; vazio = qualquer site. */
  sites?: readonly string[];
  /** A mesma fase no squad do acervo, quando o Workflows edita para um cliente: os
      popups da tarefa e da busca ganham o "Voltar ao original" (23/10). */
  specOriginal?: PhaseSpec | null;
  onChangeSpec: (updater: (atual: PhaseSpec) => PhaseSpec) => void;
}) {
  const linhas = seatRows(spec, roles, occupants);
  const linhasOriginais = specOriginal ? seatRows(specOriginal, roles, occupants) : null;
  const [detalhando, setDetalhando] = useState<SeatTaskAlvo | null>(null);
  /* A busca na web de uma pessoa (21/10): o globo ao lado do botão da tarefa. */
  const [buscando, setBuscando] = useState<SeatTaskAlvo | null>(null);
  const [conduzindo, setConduzindo] = useState<OrchestratorTaskAlvo | null>(null);
  const orquestrador = orchestratorTitle.trim() || "Orquestrador";
  const avatarDoOrquestrador = avatarSrcByName(orquestrador);
  const conducaoDefinida = temConducao(spec);

  /* Desmarcar não é apagar. `toggleSeatRow` limpa a tarefa de quem sai de
     propósito: o arquivo da receita não deve carregar tarefa de quem não
     participa. Só que, desde que o campo passou a SUMIR junto com a marca, a
     perda deixou de ter testemunha — antes o texto sumia de um campo que
     continuava na tela. Então o texto sai do spec e fica aqui, em memória,
     até a pessoa remarcar. Nada disso chega ao arquivo.

     A chave leva o `phaseId` porque o `PhaseSection` NÃO é remontado ao trocar
     de fase (o plano não passa `key`): sem ele, o rascunho de uma
     pessoa na fase 2 voltaria dentro da fase 3. */
  const rascunhos = useRef<Record<string, string>>({});

  const alterna = (linha: SeatRow) => {
    const chave = `${phaseId}:${linha.addr}`;
    if (linha.participates) {
      if (linha.task) rascunhos.current[chave] = linha.task;
      onChangeSpec((s) => toggleSeatRow(s, linhas, linha.addr));
      return;
    }
    const guardado = rascunhos.current[chave];
    onChangeSpec((s) => {
      const proximo = toggleSeatRow(s, linhas, linha.addr);
      if (!guardado || proximo.tasks[linha.addr]) return proximo;
      return { ...proximo, tasks: { ...proximo.tasks, [linha.addr]: guardado } };
    });
  };

  return (
    <>
      {/* `bg-popover` e não `bg-card`: o `--card` do DS é translúcido de
          propósito e isto também aparece sobre o canvas — a mesma nota do
          `CastSection`. */}
      <Card className="gap-0 overflow-hidden border-border bg-popover p-0 shadow-none">
        <ul className="divide-y divide-border">
          {/* O orquestrador, sempre em primeiro e sem interruptor: ele conduz
              toda fase, e a lista diz isso com a coroa no lugar do Switch. O
              rosto é o mesmo da mesa (`avatarSrcByName`), com o anel duplo
              como reserva. */}
          <li
            data-orchestrator
            className="flex min-h-10 items-center gap-2 px-3 py-1.5 transition-colors hover:bg-accent/10"
          >
            <span className="flex min-w-0 flex-1 items-center gap-2">
              {avatarDoOrquestrador ? (
                <img
                  src={avatarDoOrquestrador}
                  alt=""
                  className="size-6 shrink-0 rounded-full bg-muted"
                />
              ) : (
                <OrchestratorMark size="md" />
              )}
              <span title={orquestrador} className="min-w-0 flex-1 truncate text-small">
                {orquestrador}
              </span>
            </span>
            {/* Botão de ícone com tooltip (desde 21/10), como os das linhas. */}
            <BotaoDaLinha
              icone={<IconeDeInstrucao definida={conducaoDefinida} className={conducaoDefinida ? "text-success" : undefined} />}
              definida={conducaoDefinida}
              rotulo="Definir condução"
              rotuloDefinido="Condução específica"
              nome={orquestrador}
              onClick={() => setConduzindo({ nome: orquestrador })}
            />
            {/* A coluna do globo, vazia: o orquestrador conduz e não busca, e sem este
                vão o botão da condução caía na coluna do globo das linhas de baixo
                (desde 21/10). `size-7` é o do
                `IconButton` `xs`. */}
            <span aria-hidden className="size-7 shrink-0" />
            {/* A coroa na coluna do interruptor (`w-7`, a largura do Switch
                `xs`), para alinhar com os das linhas de baixo. */}
            <span className="flex w-7 shrink-0 justify-center">
              <Tooltip>
                <TooltipTrigger asChild>
                  <CrownBadge size="md" role="img" aria-label="Conduz as fases" />
                </TooltipTrigger>
                <TooltipContent side="top">Conduz as fases</TooltipContent>
              </Tooltip>
            </span>
          </li>
          {/* A linha é a `LinhaDaPessoa` (extraída em 21/10): fora da fase vai
              para o `bg-background` com o rosto em preto e branco (usuário,
              2026-09-14), o `label` cobre rosto e nome e aponta para o
              interruptor, e o interruptor fica na ponta direita (2026-09-09).
              Os dois botões de ícone (desde 21/10), só em quem participa: a
              tarefa (`IconeDeInstrucao`) e a busca na web (`Globe`, aceso quando
              ela busca), cada um abrindo o seu popup. */}
          {linhas.map((linha) => {
            const nome = linha.face?.name ?? `assento ${linha.roleId}`;
            const tarefaDefinida = linha.task.trim() !== "";
            const busca = buscaDe(spec, linha.addr);
            const alvo = { addr: linha.addr, nome };
            return (
              <LinhaDaPessoa
                key={linha.key}
                controleId={`seat-toggle-${linha.key}`}
                face={linha.face}
                nome={nome}
                ligada={linha.participates}
                dataSeat={linha.roleId}
                dataAddr={linha.addr}
                acoes={
                  <>
                    <BotaoDaLinha
                      icone={<IconeDeInstrucao definida={tarefaDefinida} className={tarefaDefinida ? "text-success" : undefined} />}
                      definida={tarefaDefinida}
                      rotulo="Definir tarefa"
                      rotuloDefinido="Tarefa específica"
                      nome={nome}
                      onClick={() => setDetalhando(alvo)}
                    />
                    <BotaoDaLinha
                      icone={<Globe className={busca ? "text-info" : undefined} />}
                      definida={busca}
                      rotulo="Definir busca na web"
                      rotuloDefinido="Busca na web"
                      nome={nome}
                      onClick={() => setBuscando(alvo)}
                    />
                  </>
                }
                rotuloDoInterruptor={`${nome} participa desta fase`}
                onToggle={() => alterna(linha)}
              />
            );
          })}
        </ul>
      </Card>
      {linhas.length === 0 && (
        <p className="text-tiny text-muted-foreground">
          O elenco ainda não tem assentos · esta fase corre só com o orquestrador.
        </p>
      )}

      <SeatTaskDialog
        alvo={detalhando}
        linhas={linhas}
        linhasOriginais={linhasOriginais}
        onChangeSpec={onChangeSpec}
        onClose={() => setDetalhando(null)}
      />
      <BuscaDoAgenteDialog
        alvo={buscando}
        spec={spec}
        specOriginal={specOriginal}
        linhas={linhas}
        sites={sites}
        onChangeSpec={onChangeSpec}
        onClose={() => setBuscando(null)}
      />
      <OrchestratorTaskDialog
        alvo={conduzindo}
        spec={spec}
        comCheckpoint={paraComVoce(participationOf(spec))}
        onChangeSpec={onChangeSpec}
        onClose={() => setConduzindo(null)}
      />
    </>
  );
}
