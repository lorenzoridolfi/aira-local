import { Fragment } from "react";
import { Trash2, X } from "lucide-react";

import { Button } from "@aira/ui/components/button";
import { Chip } from "@aira/ui/components/chip";
import { IconButton } from "@aira/ui/components/icon-button";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Separator } from "@aira/ui/components/separator";
import { Textarea } from "@aira/ui/components/textarea";
import { ehTriagem } from "../phase-block";
import { execucaoLabel } from "../phase-execution";
import { pausaDaFase, setPausa } from "../phase-run-mode";
import { slugParaFamilia } from "../primitives";
import { seatInPhase, type ModuleFace } from "../page/phase-module";
import { OrchestratorMark } from "../page/Faces";
import { avatarSrcByName } from "../../../lib/expert-avatar";
import type { SugestaoDeValidacao } from "../../lib/validacao-humana";
import { FormaChoice } from "./FormaChoice";
import { HumanInteractionChoice } from "./HumanInteractionChoice";
import { MethodsCutChoice } from "./MethodsCutChoice";
import { PhaseSeats } from "./PhaseSeats";
import type {
  PhaseSpec,
  SquadSourcePolicy,
  StudioPhase,
  StudioRecipeRole,
} from "../../lib/studio-types";

/**
 * A fase (telas 3+4) no FORMULÁRIO. A outra vista do MESMO `spec` — o arquivo
 * da receita, na aba Code — é uma aba do header, do mesmo jeito que Entregável
 * é uma aba do canvas (pin 17: formulário e código não são duas coisas). Chave
 * que o form não expõe sobrevive intacta no objeto (o espírito do
 * `extra="forbid"`: a forma de autoria não se perde).
 *
 * Invariante da tela: o NÚMERO exibido é posição (`ordinal`); `phaseId` é
 * identidade e nunca muda — `inject.prior`/`lens` apontam para ids.
 */


interface PhaseSectionProps {
  phase: StudioPhase;
  /** Posição de exibição (1-based) — ordinal, nunca o id. */
  index: number;
  roles: StudioRecipeRole[];
  /** Rostos por assento — quem senta em cada `roleId` deste squad. A fase fala
      com assentos; os rostos mostram quem isso significa hoje. */
  occupants?: Record<string, ModuleFace[]>;
  /** As fases ANTERIORES a esta, em ordem de exibição — o "recebe de". */
  priorPhases?: { phaseId: string; index: number; name: string }[];
  /** Como o orquestrador se chama NESTE squad (`orquestrador.titulo`). Serve
      para dizer quem escreve o documento da fase; vazio cai em "Orquestrador",
      o mesmo default do corpus. */
  orchestratorTitle?: string;
  /** Os pares agente × método desta fase que pedem o usuário
      (`lib/validacao-humana.ts`): o cartão HITL avisa quando a fase não para. */
  sugestoesDeValidacao?: readonly SugestaoDeValidacao[];
  /** A política de fonte do squad (bloco 2): os sites que o popup da busca de
      cada pessoa oferece em checkboxes. */
  sourcePolicy?: SquadSourcePolicy | null;
  /** Esta fase no squad do acervo, quando o Workflows edita para um cliente. */
  specOriginal?: PhaseSpec | null;
  onChangeSpec: (updater: (atual: PhaseSpec) => PhaseSpec) => void;
  onRemove: () => void;
  /** Quando a fase é um inspector aberto na página, fechar é ação dela. */
  onClose?: () => void;
}

/** Os campos de `fields.per_unit`, achatados para uma linha só de chips.
    A chave chega das duas formas no corpus: LISTA de campos (o caso comum,
    e aí o índice do array não é informação — a ordem já está na ordem dos
    chips) ou MAPA de assento → campos, onde a chave diz de quem é o campo e
    volta como rótulo ao lado do grupo dela. */
function gruposDeCampos(
  perUnit: unknown,
): { roleId: string | null; campos: string[] }[] {
  const nomes = (v: unknown) =>
    (Array.isArray(v) ? v : [v]).map(String).filter((c) => c.trim() !== "");
  if (Array.isArray(perUnit)) return [{ roleId: null, campos: nomes(perUnit) }];
  if (perUnit == null || typeof perUnit !== "object") return [];
  return Object.entries(perUnit as Record<string, unknown>)
    .map(([roleId, campos]) => ({ roleId, campos: nomes(campos) }))
    .filter((g) => g.campos.length > 0);
}

export function PhaseSection({
  phase,
  index,
  roles,
  occupants = {},
  priorPhases = [],
  orchestratorTitle = "",
  sugestoesDeValidacao = [],
  sourcePolicy = null,
  specOriginal = null,
  onChangeSpec,
  onRemove,
  onClose,
}: PhaseSectionProps) {
  const spec = phase.spec;

  const pausa = pausaDaFase(spec);
  const triagem = ehTriagem(spec.primitive, spec.participants.length > 0);

  /* De onde a fase recebe: 50 das 53 fases do corpus não declaram
     `inject.prior` — recebem da anterior, pela ordem. As que declaram
     apontam ids; resolvemos para "número · nome" porque id é endereço, não
     rótulo (a invariante da tela 4). */
  const priorIds = Array.isArray(spec.inject?.prior)
    ? spec.inject.prior.map((p) => String(p))
    : [];
  const recebeDe =
    priorIds.length > 0
      ? priorPhases.filter((p) => priorIds.includes(p.phaseId))
      : priorPhases.slice(-1);

  /* QUEM escreve o documento desta fase. Não há chave para isso, e não deve
     haver: sai de `consolidacao` e de `participantes`, que é exatamente a conta
     que o motor faz.

     - `participantes` vazio: é fase do orquestrador (triagem, síntese), e o que
       ele escreve JÁ É o documento.
     - `consolidacao` diferente de `none`: o orquestrador consolida — reescreve
       num registro novo (`synthesize`) ou assina só o cabeçalho (`record`,
       `transpose`).
     - `consolidacao: none` com UM participante: não há chamada de modelo, e o
       documento é a contribuição dele, como escrita.

     Quem responde se a pessoa está na fase é o `seatInPhase`, que é a MESMA
     regra que o `describePhase` usa para desenhar as raias: `participants`
     endereça por `all`, por slug de agente ou por `roleId` legado, e as três
     formas convivem no corpus. Repetir a conta aqui era garantir que um dia as
     duas telas discordassem sobre quem participa. */
  const participando = Object.entries(occupants)
    .flatMap(([roleId, faces]) => faces.map((face) => ({ roleId, face })))
    .filter(({ roleId, face }) => seatInPhase(spec.participants, roleId, face));
  const tituloDoOrquestrador = orchestratorTitle.trim() || "Orquestrador";
  const soUmaContribuicao = spec.consolidate === "none" && participando.length === 1;
  const quemEscreve = soUmaContribuicao
    ? {
        nome: participando[0].face.name,
        avatarSrc: participando[0].face.avatarSrc ?? null,
      }
    : {
        nome: tituloDoOrquestrador,
        avatarSrc: avatarSrcByName(tituloDoOrquestrador),
      };
  const camposDaFase = gruposDeCampos(spec.fields?.perUnit);

  /* Quantos agentes o motor põe para rodar nesta fase: os sentados nela. O
     `sintetizador` é símbolo do manifesto, fora da mesa, e o motor só o chama
     quando ninguém da mesa casou (`runner._binda_synthesizer`) — por isso ele
     conta 1 só no vazio. */
  const agentesNaSessao =
    participando.length || (spec.participants.includes("sintetizador") ? 1 : 0);



  return (
    /* `max-w-3xl`, a MESMA medida dos outros blocos do plano (2026-09-10).
       Este formulário monta no slide do Processo, que
       é a exceção `largo` do plano (`max-w-[69rem]`, medida fixa). A exceção existe
       para caber a FILA de fases ao lado do formulário, não para esticar o
       formulário: sem teto, num monitor largo a "Tarefa da fase" virava uma
       linha de 1600px e a lista de participantes punha o nome numa ponta e o
       interruptor na outra. Até 11/09 ele montava também no painel lateral do
       canva, com 470px fixos.

       Sem `mx-auto` de propósito: no plano o formulário encosta na coluna das
       fases, e centrá-lo o descolaria dela. */
    <div className="grid w-full max-w-3xl gap-4">
      {/* O cabeçalho É o campo do nome (2026-09-10, fim do dia). O `nome` da
          fase entra no prompt ("Sua tarefa nesta fase ({phase.name})",
          `runner.py:2465`) e o dialog de criar o pede; só que aqui ele não se
          editava ("renomear é pela aba Code"), e os sete squads do corpus
          ainda chamam a fase 1 de "Setup & Enquadramento" onde a tela diz
          triagem. A régua de 04/09 continua valendo (campo que repete o título
          ao lado dele não nomeia nada): por isso o título vira o campo, em
          `Input` fantasma, o mesmo feitio do "Nome do squad" no topo do plano.

          O chip `id <phaseId>` saiu junto: id é endereço, e endereço mora na
          aba Code (regra de 04/09 para slug e slice). */}
      <div className="flex items-center gap-2">
        <h2 className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-semibold">
          <span className="shrink-0">Fase {index} ·</span>
          <Input
            aria-label={`Nome da fase ${index}`}
            placeholder={spec.primitive}
            value={spec.name}
            onChange={(e) => onChangeSpec((s) => ({ ...s, name: e.target.value }))}
            className="-mx-1.5 h-7 min-w-0 flex-1 border-transparent bg-transparent px-1.5 text-sm font-semibold shadow-none hover:border-border"
          />
        </h2>
        {/* O par ↑/↓ saiu (2026-09-03): reordenar é do canvas — arrastar a fase
            pela alça, ou o menu ⋮ do node. Aqui fica o que é da fase aberta. */}
        <span className="ml-auto flex items-center gap-1">
          <IconButton label="Remover fase" size="xs" onClick={onRemove}>
            <Trash2 />
          </IconButton>
          {onClose && (
            <Button variant="ghost" size="xs" onClick={onClose} className="ml-1">
              <X className="size-3.5" />
              Fechar
            </Button>
          )}
        </span>
      </div>

      {/* O que a fase RECEBE fica logo abaixo do título, antes de qualquer
          campo, e o divisor separa as duas metades do painel: acima, de onde
          esta fase parte; abaixo, o que se decide nela.

          Estava no meio do formulário, entre "O que esta fase produz" e as
          torneiras de leitura, onde se lia como mais um campo a preencher e só
          era encontrado por quem rolava até lá. Não é campo: é o contexto de
          entrada, e a ordem natural de leitura de uma fase é o que ela recebe,
          depois o que ela faz. A ordem dos campos editáveis não muda com isto
          (tarefa · quem participa · forma · checkpoint).

          A frase ao lado do chip saiu (2026-09-10, fim do dia): dizia
          "· automático, pela ordem · declare só quando a fase pula uma etapa"
          ou "· declarado na fase", conforme `inject.prior`. Explicava a
          MECÂNICA da chave a quem só precisa saber de onde a fase parte, e o
          chip já responde isso — nomeando a fase, no mesmo lugar, seja a
          anterior por ordem ou a declarada. Instrução de como declarar é da
          aba Code, que é onde se declara.

          NA MESMA LINHA do rótulo, não embaixo (2026-09-15, print do Figma):
          é uma frase curta, não um bloco, e a resposta cabe ao lado da
          pergunta. A frase da primeira fase encurtou para "Contexto do
          squad.": "É a primeira fase" já está dito pelo cabeçalho ("Fase 1 ·
          ..."), e "recebe o" é o verbo que o próprio rótulo já carrega. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Label className="shrink-0">Recebe da fase anterior</Label>
        <span aria-hidden className="text-caption text-muted-foreground">
          :
        </span>
        {index === 1 ? (
          <span className="text-caption text-muted-foreground">Contexto do squad.</span>
        ) : (
          recebeDe.map((p) => (
            <Chip key={p.phaseId} variant="muted" size="xs">
              {p.index} · {p.name}
            </Chip>
          ))
        )}
      </div>

      <Separator />

      <div className="grid gap-5">
        {/* O NOME da fase saiu daqui (2026-09-04): o cabeçalho do painel já diz
            "Fase 2 · Deliberação do comitê", e campo que repete o título ao
            lado dele não nomeia nada — é a mesma regra do "Contexto" dentro de
            "Definição". Desde 10/09 o próprio cabeçalho é o campo (ver acima);
            o id, que é o nome do arquivo, continua sendo da aba Code. */}
        {/* A tarefa da FASE vem antes de quem participa: é a instrução geral, e
            a de cada pessoa mora na linha dela, logo abaixo, para dizer só o
            que muda. O painel se lê de cima para baixo — o que a fase pede, de
            quem, como essa gente interage, e quando a fase para. */}
        <div className="grid gap-1.5">
          <Label htmlFor={`phase-task-${phase.phaseId}`}>Tarefa da fase</Label>
          <Textarea
            id={`phase-task-${phase.phaseId}`}
            value={spec.task ?? ""}
            placeholder="O que esta fase pede a quem participa dela"
            onChange={(e) => onChangeSpec((s) => ({ ...s, task: e.target.value }))}
            className="min-h-16 text-small"
          />
        </div>

        {/* Quem participa: uma linha por PESSOA, que abre no que se pede a ela
            (2026-09-04). Era uma fila de chips por assento mais um bloco de
            "Nuance por assento" logo abaixo — duas listas para a mesma gente. */}
        <div className="grid gap-1.5">
          <Label>Quem participa</Label>
          <PhaseSeats
            phaseId={phase.phaseId}
            spec={spec}
            roles={roles}
            occupants={occupants}
            orchestratorTitle={orchestratorTitle}
            sites={sourcePolicy?.domains ?? []}
            specOriginal={specOriginal}
            onChangeSpec={onChangeSpec}
          />
          {/* A torneira `leitura.web` (spec 2026-10-19 §10.4) não tem cartão próprio
              desde a noite de 21/10, porque o controle é do agente: quem busca, com que fontes e que
              pergunta é o globo de cada linha acima. */}
        </div>

        {/* A TRIAGEM não tem forma de interação a escolher: não há ninguém em
            paralelo, é o orquestrador com você (2026-09-04). */}
        {!triagem && (
        <div className="grid gap-1.5">
          {/* Sem `htmlFor`: o grupo de segmentos não é um campo com id, e quem
              o nomeia para o leitor de tela é o `aria-label` do grupo. */}
          <Label>Forma de interação</Label>
          {/* Grupo de segmentos, e não select (09/09): com duas famílias
              escolhíveis, um popup do sistema escondia as opções e cobrava dois
              gestos para trocar entre duas. É o mesmo feitio do seletor de
              checkpoint logo abaixo — as duas decisões da fase, ditas igual.

              DEPOIS de quem participa desde 2026-09-10, e não mais no topo do
              painel. A forma diz como as pessoas da lista interagem entre si:
              escolhê-la antes de saber quem senta era responder na ordem
              errada, e a lista inteira separava dois controles gêmeos. Encostada
              no checkpoint, as duas decisões da fase se leem juntas.

              A frase que repetia aqui o nome da forma ativa saiu junto: ela só
              existia enquanto os segmentos eram mudos, e agora cada um diz o
              seu nome.

              A escolha fala a FAMÍLIA (PRD §4.1) e grava um slug do corpus;
              escolher a forma que a fase já tem não escreve nada, porque o slug
              dela é mais específico e é ele que o motor lê.

              Desde 15/09 cada segmento tem tooltip com o que a forma pretende,
              e o grupo diz embaixo como a fase RODA: a forma não decide quantos
              agentes trabalham ao mesmo tempo (`phase-execution.ts`). */}
          <FormaChoice
            primitive={spec.primitive}
            label={`Forma de interação da fase ${index} · ${spec.name || phase.phaseId}`}
            execucao={execucaoLabel(spec.primitive, agentesNaSessao)}
            onChange={(familia) => {
              const slug = slugParaFamilia(spec.primitive, familia);
              if (slug) onChangeSpec((s) => ({ ...s, primitive: slug }));
            }}
          />
        </div>
        )}

        {/* O CHECKPOINT da fase — escolhido aqui, dentro dela, desde 09/09.
            Era um interruptor binário (`Fase automática`, liga/desliga) desde
            04/09, e o binário não alcançava a Escuta: o `collaborate` entrou
            como terceiro modo no mesmo dia e só se ligava no bloco 4 do plano,
            de modo que editar a fase pelo canva não chegava nele — e mexer no
            interruptor apagava a Escuta de quem já a tinha. O trio é o mesmo
            controle que o bloco 4 usava, agora componente próprio. */}
        {/* Só o Checkpoint desde 2026-09-10 (fim do dia). A "Condução do
            orquestrador" morou ao lado dele por um dia, e a vizinhança
            insinuava que o modo da FASE escolhia entre `orchestrator` e
            `orchestrator_auto`; quem escolhe é o modo da SESSÃO
            (`runner._orch_task`). Desde 11/09 as duas chaves se editam na
            linha do orquestrador de "Quem participa", acima
            (`OrchestratorTaskDialog`), e o segundo campo só aparece na fase
            com checkpoint, que é onde ele pesa. */}
        {/* "HITL (human in the loop)" e não "Checkpoint" desde 14/09 (usuário):
            a sigla é o nome que o time usa para quando o humano entra. */}
        {/* Desde 14/09 (tarde) o HITL é "Tem interação humana na fase?", não
            por padrão. Desde 23/09 é "A fase pausa para o usuário?" com três
            respostas (Não para · Só no Manual · Sempre); o porquê está no
            `HumanInteractionChoice`. A pergunta É o rótulo, com a sigla no
            fim (um nó de texto só: a sigla sozinha cairia na guarda de CAPSLOCK), e o seletor fica sem cartão, como a Forma de interação acima
            (o cartão e o rótulo repetiam a mesma pergunta). */}
        {/* Depois da reunião de 23/09 o seletor confundia o time, e o cartão
            voltou: "A fase tem validação humana (HITL)?" é o título do
            interruptor, então não há rótulo solto em cima. */}
        <HumanInteractionChoice
          value={pausa}
          label={`HITL da fase ${index} · ${spec.name || phase.phaseId}`}
          sugestoes={sugestoesDeValidacao}
          onChange={(p) => onChangeSpec((s) => setPausa(s, p))}
        />

        {/* Quanto do repertório de cada agente entra na fase (MET-16, 21/10, do
            Plataform): `inject_methods`, coluna do banco, gravada pelo `Continuar`
            do Processo. Só com participantes: fase só do orquestrador não abre
            lente, e o corte não teria a quem valer. */}
        {spec.participants.length > 0 && (
          <div className="grid gap-1.5">
            <Label>Métodos que as lentes recebem</Label>
            <MethodsCutChoice
              value={spec.injectMethods}
              label={`Métodos da fase ${index} · ${spec.name || phase.phaseId}`}
              onChange={(injectMethods) => onChangeSpec((s) => ({ ...s, injectMethods }))}
            />
          </div>
        )}


        {/* O campo "Documento gerado" (`artefato`) SAIU daqui (2026-09-15).
            Pedia um nome de arquivo, `NN-nome`, que só o juiz lê: é o cabeçalho
            `00-briefing.md · Briefing` do material que a verificação confere
            (`runner._corpus_do_grounding`), e nem chega ao banco. Não passa na
            régua de 03/09: vazio, o motor usa o id da fase, e o `NN` digitado à
            mão fica errado quando as fases se reordenam. Ao lado de "O que esta
            fase produz" o rótulo ainda se lia como repetição, e o motivo de ele
            dizer "documento" era a aresta do canva, que saiu em 11/09. A chave
            segue na aba Code, como as torneiras de leitura desde 10/09.

            Sobram na linha o TETO e QUEM escreve, cada um com o seu rótulo: o
            rosto era o rodapé do campo do documento e, sem ele, ficaria sem
            dizer a que se refere. */}
        <div className="flex flex-wrap items-end gap-4">
          {/* `placeholder="—"` (2026-09-15), o mesmo idioma das torneiras de
              leitura que saíram do painel em 10/09: vazio não é "sem teto", é
              "calculado pela primitiva" — `budget_per_unit × unidades`, que
              varia de 40 por ideia em `parallel-diverge` a 800 em `synthesis`
              (`runner._phase_word_cap`). Um número fixo aqui (era `200`, saiu
              no mesmo dia) sugeria um padrão que nem o corpus segue: das 34
              fases, só 4 declaram teto, e nenhuma usa 200. */}
          <div className="grid gap-1.5">
            <Label htmlFor={`phase-budget-${phase.phaseId}`}>Teto (palavras)</Label>
            <Input
              id={`phase-budget-${phase.phaseId}`}
              type="number"
              min={0}
              className="w-28"
              value={spec.budget ?? ""}
              placeholder="—"
              onChange={(e) =>
                onChangeSpec((s) => ({
                  ...s,
                  budget: e.target.value === "" ? null : Number(e.target.value),
                }))
              }
            />
          </div>
          {/* QUEM escreve o registro da fase: leitura, não escolha. Sai de
              `consolidacao` e de `participantes`, e não tem chave própria (a
              conta está em `quemEscreve`, acima). Fica no FIM da linha, depois
              do teto (usuário, 2026-09-10, pelo print do Figma).

              "Quem escreve" desde 15/09, irmão de "Quem participa": sem o campo
              do documento ao lado, o rosto precisou do próprio rótulo. Sem
              `htmlFor`, como os outros grupos de leitura deste painel.

              `h-9` para centrar com o input do teto: o `items-end` da linha
              alinha pela base, e um bloco de 24px encostaria na borda de
              baixo. */}
          <div className="grid min-w-0 gap-1.5">
            <Label>Quem escreve</Label>
            <span className="flex h-9 min-w-0 items-center gap-1.5 text-small text-muted-foreground">
              {quemEscreve.avatarSrc ? (
                <img
                  src={quemEscreve.avatarSrc}
                  alt=""
                  className="size-6 shrink-0 rounded-full bg-muted"
                />
              ) : (
                <OrchestratorMark size="md" />
              )}
              <span className="truncate">{quemEscreve.nome}</span>
            </span>
          </div>
        </div>

        {/* Os campos, todos na MESMA linha (2026-09-10). Eram uma linha por
            entrada, numeradas `0:` a `3:`, porque `per_unit` costuma chegar
            como lista e o código iterava as chaves do objeto sem olhar a
            forma: o índice do array virava rótulo e empilhava quatro chips
            que cabem em uma. A ordem continua sendo a do corpus, e agora é a
            ordem dos chips. Chip `muted`, como o resto do painel (id da fase,
            fases anteriores, métodos do agente); `outline` era o único com
            borda aqui, e borda aqui pedia leitura de campo editável.

            A frase de ajuda saiu: os campos não se editam nesta vista, e
            mandar o leitor para a aba Code num rodapé de 11px não é oferta,
            é ruído — o mesmo motivo que tirou o `RationaleHint` em 03/09. */}
        {camposDaFase.length > 0 && (
          <div className="grid gap-1.5">
            <Label>O que esta fase produz</Label>
            <div className="flex flex-wrap items-center gap-1.5">
              {camposDaFase.map(({ roleId, campos }) => (
                <Fragment key={roleId ?? "(lista)"}>
                  {roleId != null && (
                    <span className="text-caption text-muted-foreground">
                      {roleId}:
                    </span>
                  )}
                  {campos.map((campo) => (
                    <Chip key={`${roleId ?? ""}·${campo}`} variant="muted" size="xs">
                      {campo}
                    </Chip>
                  ))}
                </Fragment>
              ))}
            </div>
          </div>
        )}

        {/* "Dossiês por agente" e "Métodos por agente" SAÍRAM daqui no mesmo
            dia em que entraram (2026-09-10). Eram dois campos de número para
            `leitura.dossie` e `leitura.metodos`, e não passam na régua de
            03/09 ("campo só existe se tem leitor, só você responde e precisa
            ser respondido agora"): o card do agente já responde — 49 das 53
            fases não declaram — e o número corta os N PRIMEIROS na ordem do
            card, que esta tela não mostra e não deixa reordenar. Era pedir
            "quantos" sem dizer "quais".

            Somado a isso, "Dossiês" contava a coisa errada: o corte é por
            ARQUIVO da tabela do card (`resolve_dossier`), e os 9 agentes que
            declaram apontam todos para a mesma pasta, `setor-financeiro` — o
            campo mostraria 1 para sempre se contasse dossiê. E o corpus usa
            `metodos: false`, que o motor lê como 0 (`loader._inject`) e um
            input de número não sabe exibir: a fase `refinamento-e-viabilidade`
            aparecia com "—", que nesta tela quer dizer o contrário, tudo.

            As duas chaves seguem vivas e editáveis pela aba Code, e o valor
            que o corpus já traz atravessa a loja intacto (`inject.dossier` e
            `inject.methods` em `corpus-files.ts` → `yaml-phase-doc.ts`): é a
            invariante do topo deste arquivo, chave que o form não expõe não se
            perde. Ver `20-chaves/chaves-da-fase.md`, "Leitura".

            "Consolida" saiu com elas, e o teto subiu para a linha do documento:
            a linha final do painel não existe mais. `consolidacao` era texto
            read-only (`none` · `record` · `synthesize` · `transpose`, e "não"
            quando ausente) que ficava embaixo sem dizer o que muda — e o que
            ela decide o painel JÁ mostra em cima, no rosto de quem escreve o
            documento, que sai justamente dela. Duas leituras da mesma chave,
            uma em prosa e uma em jargão do motor. Segue na aba Code. */}
      </div>
    </div>
  );
}
