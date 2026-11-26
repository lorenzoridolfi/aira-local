import { useState } from "react";
import { Plus, RefreshCw, X, Pencil } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import { IconButton } from "@aira/ui/components/icon-button";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { TableCell, TableRow } from "@aira/ui/components/table";
import { TableList, TableListRow } from "@aira/ui/components/table-list";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";
import { cn } from "@/lib/utils";
import { avatarSrcByName, expertAvatarSrc } from "../../../lib/expert-avatar";
import { BuscaNaWebDoSquad } from "./BuscaNaWebDoSquad";
import { PostureSection } from "./PostureSection";
import { ReasoningLevelMenu, rotuloDoNivel } from "./ReasoningLevelSelect";
import { studioAgentToExpert } from "../../lib/studio-to-vitrine";
import { AgentRepertoire } from "./AgentRepertoire";
import { PickAgentDialog } from "./PickAgentDialog";
import { ReplaceAgentDialog, type TrocaAlvo } from "./ReplaceAgentDialog";
import { assentoNovo, comAssento, comMembro, semAssento } from "../cast";
import {
  componentesMostrados,
  componentesQueTraz,
  listarNomes,
  ordenarParaAssento,
} from "../../lib/agentes-e-componentes";
import { loadModulosCorpus } from "../../lib/modulos";
import { OrchestratorMark } from "../page/Faces";
import { CrownBadge } from "../../../components/CrownBadge";
import {
  type ReasoningLevel,
  type StudioAgent,
  type StudioDossier,
  type StudioPhase,
  type StudioRecipe,
  type StudioRecipeRole,
  type StudioSquad,
} from "../../lib/studio-types";

/**
 * Elenco (B4): quem está na mesa deste squad, em UMA lista.
 *
 * Era um card por assento, com o id do assento (`sector-specialist`) e o
 * arquétipo cru (`expert`) impressos no cabeçalho de cada card. Nenhum dos dois
 * é vocabulário do produto — são endereços do processo — e o card por assento
 * transformava sete agentes em sete blocos. Virou a MESMA lista da tabela de
 * usuários do admin: uma linha por agente, que abre no repertório dele.
 *
 * O assento continua existindo no dado (`member.role` aponta para o
 * `RecipeRole`); ele só deixou de ser um agrupador visual.
 *
 * Enquadramento do PRD de 01/09 (§6.3, "elenco e fase"): o elenco é quem está
 * na mesa, e cada fase diz quem entra. A Onda A do plano-absorcao-n2 muda
 * vocabulário e gesto (substituir é uma ação só), nunca o schema.
 */
interface CastSectionProps {
  squad: StudioSquad;
  roles: StudioRecipeRole[];
  agents: StudioAgent[];
  dossiers: StudioDossier[];
  onChange: (updater: (atual: StudioSquad) => StudioSquad) => void;
  /** Escrita na RECEITA — o assento mora nela, não no manifesto. Sem isto um
      squad criado do zero (receita vazia) não teria onde escalar ninguém. */
  onChangeRecipe: (updater: (atual: StudioRecipe) => StudioRecipe) => void;
  /** Fases da receita — o alcance mostrado antes de confirmar uma substituição
      ("a troca alcança todas as fases", §6.3). */
  phases: StudioPhase[];
  /** O template do entregável (`templateDoSquad`): é por ele que o seletor
      diz o que cada agente traz, e o Trocar o que se perde. */
  template: string | null;
  /** Assento destacado (âncora do "Ir para o campo"). */
  highlightRole?: string;
  /** Título do orquestrador (`orchestratorTitle`) — ele abre a lista porque
      conduz as fases e fala nas que não têm assento. */
  orchestratorTitle: string;
  /** Ids de assento (`idDoAssento`) que a proposta do assistente escreveu e
      ninguém tocou. A mesa não desenha mais o selo `proposto` (usuário,
      11/09); a prop fica porque o plano continua passando o conjunto, e é
      onde ele volta se um dia a mesa quiser marcar. */
  propostos?: ReadonlySet<string>;
  /** O lápis da linha de um agente (Plataform, 05/09): abre a ficha dele em edição, e o
      Salvar volta à mesa ("Voltar ao Workflows"). Sem ele, a linha não tem o lápis. */
  onEditAgent?: (agentSlug: string) => void;
}

/** Alvo do seletor de agente: um assento existente (o id) ou um assento novo. */
const NOVO_ASSENTO = "\0novo";

/* As duas colunas da direita, iguais em toda linha para o texto do nível e os
   ícones alinharem de cima a baixo. A das ações cabe quatro `IconButton` xs
   (28px cada) com o respiro entre eles. */
const COLUNA_DO_NIVEL = "w-24 px-2 py-2 text-right text-caption text-muted-foreground";
const COLUNA_DAS_ACOES = "w-36 px-2 py-2";

export function CastSection({
  squad,
  roles,
  agents,
  dossiers,
  onChange,
  onChangeRecipe,
  phases,
  template,
  highlightRole,
  onEditAgent,
  orchestratorTitle,
}: CastSectionProps) {
  /** Assento que o seletor vai preencher; `null` = seletor fechado. */
  const [alvo, setAlvo] = useState<string | null>(null);
  /** Substituição em uma ação (§6.3): quem sai e de que assento. O dialog é o
      MESMO que o menu ⋮ da raia abre — ver `ReplaceAgentDialog`. */
  const [troca, setTroca] = useState<TrocaAlvo | null>(null);

  /* O NÍVEL de raciocínio de cada linha da mesa, orquestrador incluído
     (reunião técnica de 2026-09-14). Até 15/09 a coluna escolhia o MODELO, um
     spec `provider:modelo` que o motor honra em `elenco[].motor`; o time
     decidiu esconder o modelo e deixar o backend traduzir esforço em modelo e
     segurar o custo. O nível continua morando no assento, pelo mesmo motivo
     do modelo (decisão de 10/09): é escolha do squad sobre o especialista, e
     por fase repetiria a escolha em toda fase em que ele senta.

     `members[].level` e `orchestratorLevel` são rascunho local: não saem no
     YAML e o motor não lê. O `motor:` que o arquivo já declara continua valendo
     e muda pela aba Code. O aviso disso na mesa saiu (usuário, 15/09, à
     tarde); o que falta no backend está em
     `docs/superpowers/specs/2026-09-10-modelo-por-especialista.md`. */
  const mudarNivel = (roleId: string, agentSlug: string, nivel: ReasoningLevel | null) =>
    onChange((s) => ({
      ...s,
      members: s.members.map((m) =>
        m.role === roleId && m.agentSlug === agentSlug ? { ...m, level: nivel } : m,
      ),
    }));

  /* Por `ordinal`, que é a ordem do arquivo — o serializador do manifesto lê
     assim ("`ordinal` é posição, não conteúdo", em `paresDosMembros`). Percorrer
     o array cru dava o mesmo enquanto ninguém reordenava; desde que a raia do
     canvas se arrasta, a mesa ficaria mostrando a ordem velha. */
  const ocupantes = (roleId: string) =>
    squad.members.filter((m) => m.role === roleId).sort((a, b) => a.ordinal - b.ordinal);

  /** Uma linha por agente, na ordem dos assentos do processo. Sem agente, sem
      assento (usuário, 26/10): o rascunho tira o papel vazio do processo
      (`assentos-vagos.ts`), e a mesa não desenha linha de assento vago. */
  const linhas = roles.flatMap((role) =>
    ocupantes(role.roleId).map((membro) => ({ role, membro })),
  );

  const escalar = (roleId: string, agentSlug: string) => {
    if (!agentSlug) return;
    onChange((s) => comMembro(s, roleId, agentSlug));
  };

  /** Escolher um agente no seletor. Para assento novo, o assento nasce junto:
      o membro não existe sem um `role` que as fases possam citar. */
  const escolherAgente = (agente: StudioAgent) => {
    if (alvo === null) return;
    if (alvo === NOVO_ASSENTO) {
      const role = assentoNovo(agente, roles);
      onChangeRecipe((r) => comAssento(r, role));
      escalar(role.roleId, agente.slug);
    } else {
      escalar(alvo, agente.slug);
    }
    setAlvo(null);
  };

  /* Tirar o último agente de um assento tira o assento (Daily de 22/10): a
     linha "Assento vago" que sobrava parecia obrigatória, e um squad menor que o
     processo ficava cheio de linhas em branco. Quem divide o assento com outros
     sai só da mesa, como sempre. */
  const remover = (roleId: string, agentSlug: string) => {
    const esvazia = ocupantes(roleId).every((m) => m.agentSlug === agentSlug);
    onChange((s) => ({
      ...s,
      members: s.members.filter((m) => !(m.role === roleId && m.agentSlug === agentSlug)),
    }));
    if (esvazia) onChangeRecipe((r) => semAssento(r, roleId, agentSlug));
  };

  /* Quem já está na mesa não volta ao seletor — escalar duas vezes o mesmo
     agente no mesmo assento é o único caso que o dado não distingue. A ordem
     é a afinidade com o assento (23/09); num assento novo não há com o que
     casar, e fica o nome. */
  const assentoAlvo = alvo === null || alvo === NOVO_ASSENTO
    ? null
    : (roles.find((r) => r.roleId === alvo) ?? null);
  const disponiveis =
    alvo === null
      ? []
      : ordenarParaAssento(
          agents.filter(
            (a) => !(alvo === NOVO_ASSENTO ? squad.members : ocupantes(alvo)).some(
              (m) => m.agentSlug === a.slug,
            ),
          ),
          assentoAlvo,
        );
  /* A segunda linha do seletor: o que o agente traz para o entregável DESTE
     squad. Só os componentes que a mesa mostra — o que ele gera e o template
     não usa não ajuda a escolher. */
  const corpus = loadModulosCorpus();
  const mostrados = componentesMostrados(squad, template, corpus);
  const oQueTraz = (a: StudioAgent) => {
    const traz = componentesQueTraz(a, mostrados, corpus);
    return traz.length > 0 ? `Traz ${listarNomes(traz.map((m) => m.nome))}` : null;
  };

  const orquestradorAvatar = avatarSrcByName(orchestratorTitle);

  return (
    /* `minmax(0,1fr)` e não `1fr`: o mínimo automático de uma faixa de grid é o
       conteúdo dela, então numa coluna estreita do trilho a prosa não quebrava
       linha — empurrava a seção inteira para além da medida da coluna. */
    /* `gap-6` (desde 21/10): a mesa, as regras e os sites
       são três assuntos, e com `gap-3` as regras grudavam no cartão da mesa. */
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      {/* A lista e o "entra mais gente" são um bloco só — o botão solto lá fora
          parecia ação da página, não da mesa.

          `table-fixed`: com a largura das colunas vinda do conteúdo, um nome
          longo ("Especialista em Parcerias & Ecossistema") empurrava a tabela
          para além do trilho e o embrulho do `Table` abria barra horizontal. Com
          as colunas fixas o nome trunca e nada transborda — daí a coluna do
          nome levar `w-full` e as outras duas, largura própria.

          `bg-popover` sobrescreve o `bg-card` do `Card`: o `--card` do DS é
          translúcido de propósito, e o fundo vazaria entre as linhas da
          lista. */}
      {/* Sem sombra: a mesa não flutua sobre nada — ela é o conteúdo do bloco,
          e a borda já a delimita. Sombra aqui prometia uma camada acima da
          página que não existe. */}
      <Card className="gap-2 border-border bg-popover p-2">
        <TableList columnCount={3} className="table-fixed">
          <tbody className="[&>tr:last-child]:border-0">
            {/* O orquestrador abre a lista: ele conduz as fases e duas das três
                do comitê de crise são só dele. Não é elenco — não tem assento,
                não troca, não sai — então a linha não abre e o crachá dele é o
                do orquestrador, nunca uma lente. */}
            <TableRow data-orchestrator className="group bg-card">
              <TableCell className="w-8 p-2" />
              <td className="w-full px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {/* A coroinha é a MESMA do `SquadCard` (quem lidera o squad):
                      a pessoa reconhece na mesa o que já viu na prateleira.
                      `flex size-6`, e não `inline`: um span inline ganha a
                      altura da linha de texto, e a coroa, ancorada nele,
                      flutuava acima e à direita do rosto (usuário, 11/09). */}
                  <span className="relative flex size-6 shrink-0">
                    {orquestradorAvatar ? (
                      <img
                        src={orquestradorAvatar}
                        alt=""
                        className="size-6 shrink-0 rounded-full bg-muted"
                      />
                    ) : (
                      <OrchestratorMark size="md" />
                    )}
                    <CrownBadge aria-hidden className="absolute -right-0.5 -top-0.5" />
                  </span>
                  {/* O título do orquestrador se edita AQUI, na linha dele, e não
                      mais num campo da Definição (revisão de 2026-09-03). Ele
                      chega ao motor — `_ORCH_SYSTEM.format(title=…)` — e é o nome
                      pelo qual o orquestrador responde; o lugar de editá-lo é onde
                      ele aparece. Sem borda até o foco: a linha continua uma
                      lista de nomes, e não um formulário. */}
                  <Input
                    aria-label="Título do orquestrador"
                    value={orchestratorTitle}
                    placeholder="Orquestrador"
                    onChange={(e) =>
                      onChange((s) => ({ ...s, orchestratorTitle: e.target.value }))
                    }
                    className="h-7 min-w-0 border-transparent bg-transparent px-1.5 text-sm hover:border-border"
                  />
                </div>
              </td>
              {/* O nível do ORQUESTRADOR (usuário, 2026-09-10: "incluindo o
                  orquestrador"), no mesmo ⋮ das outras linhas. Sem as ações de
                  elenco: ele não tem assento, não troca e não sai. */}
              <td className={COLUNA_DO_NIVEL}>{rotuloDoNivel(squad.orchestratorLevel)}</td>
              <td className={COLUNA_DAS_ACOES}>
                <div className="flex items-center justify-end gap-1.5">
                  {/* O crachá foi da coluna do nome para cá (usuário, 15/09,
                      à noite: "coloque o label do orquestrador do lado do
                      moreButton") — sempre visível, ao contrário do ⋮. */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex shrink-0">
                        <Badge
                          variant="custom"
                          tone="amber"
                          className="h-4 px-1.5 py-0 text-tiny font-medium"
                        >
                          Orquestrador
                        </Badge>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">Conduz as fases</TooltipContent>
                  </Tooltip>
                  {/* Só no hover/foco da linha (usuário, 15/09, à noite): a
                      ação não precisa competir com o nome o tempo todo. */}
                  <span className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <ReasoningLevelMenu
                      value={squad.orchestratorLevel}
                      onChange={(nivel) => onChange((s) => ({ ...s, orchestratorLevel: nivel }))}
                    />
                  </span>
                </div>
              </td>
            </TableRow>

            {linhas.map(({ role, membro }) => {
              const destaque = highlightRole === role.roleId;

              const agente = agents.find((a) => a.slug === membro.agentSlug);
              const nome = agente?.name ?? membro.agentSlug;
              const vitrine = agente ? studioAgentToExpert(agente) : null;
              return (
                <TableListRow
                  key={`${role.roleId}:${membro.agentSlug}`}
                  value={`${role.roleId}:${membro.agentSlug}`}
                  data-role={role.roleId}
                  /* Sem arrasto desde 2026-09-11: a linha era a ORIGEM do
                     arrasto de um assento para uma fase do canva, e o canva
                     saiu da v1. Pôr alguém numa fase é o interruptor da pessoa
                     em "Quem participa". */
                  className={cn("group bg-card", destaque && "ring-2 ring-inset ring-ring/50")}
                  detail={<AgentRepertoire agente={agente} dossiers={dossiers} />}
                >
                  <td className="w-full px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {/* O rosto: a mesma ilustração do card da vitrine. */}
                      {vitrine ? (
                        <img
                          src={expertAvatarSrc(vitrine)}
                          alt=""
                          className="size-6 shrink-0 rounded-full bg-muted"
                        />
                      ) : (
                        <span aria-hidden className="size-6 shrink-0 rounded-full bg-muted" />
                      )}
                      <span className="min-w-0 truncate text-sm">{nome}</span>
                      {/* O selo `proposto` SAIU da linha (usuário, 11/09):
                          três chips iguais numa mesa recém-sugerida diziam o
                          que o `Sugerir de novo` e a nota da proposta já
                          dizem. O rascunho continua sabendo quais peças a
                          proposta escreveu (`propostos`), só não desenha. */}
                    </div>
                  </td>
                  {/* O nível escolhido, em texto, só quando não é o da
                      sessão (15/09): com a escolha dentro do ⋮, a linha
                      precisa dizer quem roda diferente sem abrir menu nenhum.
                      Com todos no padrão, a coluna fica vazia. */}
                  <td className={COLUNA_DO_NIVEL}>{rotuloDoNivel(membro.level)}</td>
                  {/* A hierarquia se inverteu em 15/09 (usuário: "os
                      IconButtons ghost vêm expostos na linha e os níveis são
                      presetados no ⋮"). De 11/09 a 15/09 as três ações moravam
                      no ⋮, e o nível era um Select exposto. Substituir e
                      Remover são o ASSENTO; Editar, que era o AGENTE, saiu em
                      22/09 (usuário): montando o squad não se edita o agente,
                      isso é na aba Agentes. Remover segue sem confirmação, decisão do usuário
                      no mesmo dia. O rótulo NÃO leva mais o nome (usuário,
                      15/09, à tarde: tooltip curto em tudo, mesmo perdendo a
                      distinção por leitor de tela entre as linhas). O X, não
                      a lixeira, é o ícone de Remover (usuário, 15/09, à
                      noite: "você só tira do time, não exclui") — Remover
                      continua tirando o agente da MESA, nunca apagando o
                      agente do catálogo. */}
                  <td className={COLUNA_DAS_ACOES}>
                    {/* Só no hover/foco da linha, como no orquestrador —
                        exceto o nível escolhido (COLUNA_DO_NIVEL), que é
                        dado, não ação. */}
                    <div className="flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      {onEditAgent && (
                        <IconButton label="Editar" size="xs" onClick={() => onEditAgent(membro.agentSlug)}>
                          <Pencil />
                        </IconButton>
                      )}
                      <IconButton
                        label="Substituir"
                        size="xs"
                        onClick={() =>
                          setTroca({ roleId: role.roleId, agentSlug: membro.agentSlug })
                        }
                      >
                        <RefreshCw />
                      </IconButton>
                      <IconButton
                        label="Remover"
                        size="xs"
                        onClick={() => remover(role.roleId, membro.agentSlug)}
                      >
                        <X />
                      </IconButton>
                      <ReasoningLevelMenu
                        value={membro.level}
                        onChange={(nivel) => mudarNivel(role.roleId, membro.agentSlug, nivel)}
                      />
                    </div>
                  </td>
                </TableListRow>
              );
            })}
          </tbody>
        </TableList>

        {/* Um botão só para "entra mais gente" — o seletor por assento dizia a
            mesma coisa mais acima e mais vezes. Tracejado e na largura do
            bloco: é a linha que ainda não existe. `variant="dashed"` é a pele
            única desse gesto no DS; `outline` + `border-dashed` à mão era a
            mesma intenção com outro hover. */}
        <Button
          variant="dashed"
          size="sm"
          className="w-full justify-center"
          onClick={() => setAlvo(NOVO_ASSENTO)}
        >
          <Plus className="size-3.5" />
          Adicionar assento
        </Button>
      </Card>

      {/* As REGRAS DA MESA, abaixo de quem senta (2026-09-11): a postura do
          squad, que o motor injeta em todo mundo desta lista, orquestrador
          incluído. Era o bloco 5 do plano, "Como o orquestrador conduz", e o
          usuário a mandou para cá: as regras são de quem está à mesa, e a
          lista de quem está à mesa é esta. Ver o cabeçalho do `PostureSection`. */}
      <PostureSection squad={squad} onChange={onChange} />

      {/* A busca na web do SQUAD (spec 2026-10-19 §10.4.1, 21/10), abaixo das
          regras: o padrão das fases novas e os sites permitidos. Mora aqui
          pelo mesmo motivo da postura: é do squad inteiro, e o bloco 2 é onde
          o squad inteiro se descreve. Ver o cabeçalho do `BuscaNaWebDoSquad`. */}
      <BuscaNaWebDoSquad squad={squad} onChange={onChange} />

      {/* A lista de agentes é a MESMA linha da mesa — rosto, nome, crachá — e o
          MESMO dialog que o botão "Adicionar assento" do card da fase abre.
          Aqui ele escala num assento (ou cria um); lá, cria o assento já dentro
          da fase. A lista é a mesma; o que se faz com a escolha, não. */}
      <PickAgentDialog
        aberto={alvo !== null}
        titulo={alvo === NOVO_ASSENTO ? "Adicionar assento" : "Escalar agente"}
        /* Sem o "o assento novo aparece em todos" desde a Daily de 22/10: o
           processo é cópia do squad, e o assento novo fica só nele. */
        descricao="Quem entrar senta à mesa deste squad."
        agents={disponiveis}
        meta={oQueTraz}
        onPick={escolherAgente}
        onClose={() => setAlvo(null)}
      />

      {/* O MESMO dialog que o menu ⋮ da raia abre, no canvas (2026-09-04):
          duas superfícies, uma ação — e o alcance da troca dito uma vez só. */}
      <ReplaceAgentDialog
        alvo={troca}
        squad={squad}
        roles={roles}
        template={template}
        agents={agents}
        phases={phases}
        onChange={onChange}
        onClose={() => setTroca(null)}
      />

      <Label className="sr-only">Elenco</Label>
    </div>
  );
}
