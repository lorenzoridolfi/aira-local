import { Fragment, type ReactNode } from "react";
import {
  SidebarStepItem,
  STEP_TRAIL_VARS,
  type SidebarStepItemState,
} from "@/components/shared/sidebar";
import { cn } from "@/lib/utils";
import { PLAN_NAV } from "./plan-nav";
import type { PlanBlockState } from "./plan-summary";

/**
 * O índice do plano na LATERAL — os cinco blocos da §6.5 como trilha de etapas.
 *
 * Era uma barra de abas no cabeçalho da seção até 2026-09-05, e o problema não
 * era o lugar: era o componente. Um `Tabs` promete "N painéis exclusivos,
 * clicar troca o painel"; naquele plano o painel nunca trocava — era UMA coluna
 * rolável, e clicar só movia o olho.
 *
 * ⚠ Desde 2026-09-09 o plano é uma FAIXA DE SLIDES (um bloco por tela), e com
 * isso clicar aqui passou a trocar o que está à vista — a promessa que o `Tabs`
 * faz. A trilha fica assim mesmo, e não por inércia: além de navegar, esta
 * lateral carrega ESTADO por bloco (`pending`, `completed`, `disabled` do
 * preenchimento ordenado), que é a metade do trabalho dela e que um `TabsList`
 * não sabe mostrar. Se um dia o estado sair, a pergunta se reabre.
 *
 * A peça é o `SidebarStepItem`, o mesmo que a pesquisa quali e a criação de
 * personas usam na lateral: círculo + conector + rótulo, com o resumo do passo
 * atrás do chevron. Ele ganha aqui o que a lista plana não dava — a TRILHA. Os
 * blocos são uma ordem de pensamento (§6.5), e a conectora desenha essa ordem
 * melhor do que o número solto que a versão anterior imprimia à esquerda; por
 * isso o número saiu, e não por ter deixado de importar.
 *
 * Os três estados dizem coisas diferentes, e nenhuma delas é "etapa vencida":
 *
 *   `active`     onde a leitura está agora — vem do scrollspy do `PlanContent`,
 *                não do último clique.
 *   `completed`  o bloco já tem resposta.
 *   `pending`    o bloco ainda não foi respondido e já pode ser.
 *   `disabled`   um bloco ANTERIOR ainda está pendente (`disponivel` falso em
 *                `planBlockStates`). Entrou em 2026-09-08 para o montar do
 *                zero: o plano se responde na ordem da §6.5, e o bloco que
 *                ainda não pode ser respondido some do plano e apaga aqui.
 *                Até então a regra era "nunca disabled, o plano não é wizard";
 *                para um squad da biblioteca continua valendo na prática,
 *                porque lá tudo já está respondido e nada apaga.
 *
 * **O Processo abre GALHO** (2026-09-09): as fases na ordem — a árvore de
 * arquivos do VS Code aplicada ao plano. É o único nó que ramifica, porque é o
 * único cujo conteúdo é uma lista ordenada de coisas com nome próprio; os
 * outros quatro são um assunto só, e ramificá-los seria recuo sem informação.
 *
 * **UM nível de galho, não dois** (2026-09-10): a fase que para com você tinha
 * um filho `Checkpoint` aqui, e ele saiu. O checkpoint deixou de ser um item
 * de índice quando entrou DENTRO do processo — o painel da fase é onde ele se
 * edita, e a fila do bloco 3 é onde ele se lê (`PARTICIPATION_ICON`, em cada fase).
 * Uma linha de árvore que só levava de volta à fase que a contém era recuo
 * sem destino próprio. Com isso saiu também a única palavra em inglês de um
 * índice cuja regra é PT-BR, exceção que estava aberta desde 09/09.
 *
 * **Sem `summary`** (2026-09-05): a etapa não abre accordion aqui. O status
 * ("3 agentes", "sem critério") já está no cabeçalho do card, a uma rolagem de
 * distância — repeti-lo atrás de um chevron era a mesma informação duas vezes,
 * e um chevron por linha em seis linhas é mais gesto que sumário. O que o
 * `planBlockStates` entrega ao sumário é só o ESTADO, que o card não dá de
 * relance: o que ainda falta responder.
 */
/** Uma fase do processo na árvore. */
export interface PlanOutlinePhase {
  phaseId: string;
  /** Nome autorado da fase — é o rótulo, e é dado, não copy. */
  name: string;
}

export function PlanOutline({
  active,
  estados,
  fases,
  faseAtiva,
  onSelect,
  onSelectFase,
}: {
  /** O bloco aceso — vem do scrollspy do `PlanContent`, não do último clique. */
  active: string;
  /** Status e pendência dos cinco blocos, na ordem de `PLAN_NAV`. */
  estados: PlanBlockState[];
  /** As fases do processo, na ordem. Vazio = processo em branco, e o nó
      Processo não abre galho nenhum. */
  fases: PlanOutlinePhase[];
  /** A fase escolhida no galho, quando há uma. */
  faseAtiva: string | null;
  onSelect: (id: string) => void;
  onSelectFase: (phaseId: string) => void;
}) {
  const estadoDe = (id: string) => estados.find((e) => e.id === id);
  const processoDisponivel = estadoDe("processo")?.disponivel !== false;

  return (
    /* Sem recuo lateral próprio: quem o dá é a coluna da `Moldura` (`px-3`),
       e o círculo alinha com a borda das abas `Plano · Code` logo acima. */
    <nav aria-label="Índice do plano" className="flex flex-col py-1">
      {PLAN_NAV.map((item, i) => {
        const estado = estadoDe(item.id);
        const state: SidebarStepItemState =
          estado && !estado.disponivel
            ? "disabled"
            : item.id === active
              ? "active"
              : estado?.pendente
                ? "pending"
                : "completed";
        /* O galho do Processo: as fases, na ordem. Só aqui — é o único nó do
           plano cujo conteúdo é uma LISTA ordenada de coisas com nome
           próprio; os outros quatro são um assunto só. */
        const galho =
          item.id === "processo" && fases.length > 0 && processoDisponivel;
        return (
          <Fragment key={item.id}>
            <SidebarStepItem
              label={item.label}
              state={state}
              onEdit={() => onSelect(item.id)}
              isFirst={i === 0}
              isLast={i === PLAN_NAV.length - 1 && !galho}
            />
            {galho && (
              <SubTrilha>
                {fases.map((fase, f) => (
                  <SidebarStepItem
                    key={fase.phaseId}
                    label={fase.name}
                    /* Fase não tem "respondida": ela existe ou não existe.
                       `pending` é o estado honesto — visitável, sem o disco
                       cheio que afirme uma aprovação que ninguém deu. */
                    state={fase.phaseId === faseAtiva ? "active" : "pending"}
                    onEdit={() => onSelectFase(fase.phaseId)}
                    isFirst={f === 0}
                    isLast={f === fases.length - 1}
                  />
                ))}
              </SubTrilha>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}

/**
 * Um nível de galho — o recuo da árvore, com o tronco do nível de cima
 * passando atrás.
 *
 * O `SidebarStepItem` desenha a conectora DENTRO da própria linha, então entre
 * o nó pai e o próximo irmão dele sobraria um buraco do tamanho do galho. Esta
 * casca fecha esse buraco com uma linha absoluta, no mesmo x do círculo do
 * pai. É o MESMO trilho, então as medidas e a cor vêm do mesmo lugar que as do
 * item, o `STEP_TRAIL_VARS`: `--step-dot` centra o tronco, `--step-line` dá a
 * espessura e `--step-track` a cor. O recuo é o círculo mais o `gap-2.5` do
 * grid — é o que alinha o filho com o RÓTULO do pai, e não com o círculo, como
 * faz a árvore de arquivos do VS Code.
 *
 * ⚠ Sem cotovelo curvo. Teve um, do meio-dia de 2026-09-10 até a tarde do
 * mesmo dia: um `border-l` + `border-b` com raio, saindo do tronco e virando
 * para dentro do primeiro filho, como a curva do grafo do Git no VS Code. Com
 * as medidas reais desta trilha (14px de queda para 16px de avanço) a curva
 * não tem espaço para se ler como curva — vira um degrau borrado que só suja
 * o canto. O galho começa direto, na vertical. Não retome a ideia sem mudar
 * antes o recuo e a altura da linha.
 */
function SubTrilha({ children }: { children: ReactNode }) {
  return (
    <div className={cn("relative", STEP_TRAIL_VARS)}>
      <div
        aria-hidden="true"
        className="absolute bottom-0 left-[calc((var(--step-dot)-var(--step-line))/2)] top-0 w-(--step-line) bg-(--step-track)"
      />
      <div className="pl-[calc(var(--step-dot)+0.625rem)]">{children}</div>
    </div>
  );
}
