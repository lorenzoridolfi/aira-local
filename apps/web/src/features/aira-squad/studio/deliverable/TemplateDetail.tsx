import { useMemo, type ReactNode } from "react";
import { Chip } from "@aira/ui/components/chip";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";
import { ReadoutComposto } from "../../readout-modules/ReadoutComposto";
import { MODULOS } from "../../readout-modules/registro";
import type { Layout } from "../../readout-modules/types";
import { dadosDeExemplo } from "../lib/documento-do-squad";
import { SOB_A_TRILHA } from "../../components/Moldura";
import { type ModulosCorpus } from "../lib/modulos";
import { templateInfo } from "../lib/templates";
import { EstruturaDoTemplate, NomeRenomeavel } from "./DeliverableStructure";
import { useAcesoDoDocumento } from "./use-aceso-do-documento";
import { ContagemDoTemplate } from "./ContagemDoTemplate";

/**
 * Um TEMPLATE da biblioteca (10/09, noite): nome genérico, o que ele mostra,
 * e o documento com o exemplo de cada componente, do jeito que a sala vai
 * desenhar. Sem chip "Template" nem o nome do arquivo (usuário, 10/09, fim):
 * a aba já diz que é template, e o arquivo é endereço, não nome. Composto (com `layout.json`) desenha inteiro; fechado (HTML
 * Jinja monolítico) não tem como ser desenhado aqui, e a tela diz isso em
 * vez de fingir.
 *
 * A ficha não troca a estrutura do squad: o "Usar neste squad" saiu em 05/11
 * (a estrutura é do squad e se edita nele), e com ele o aviso de quando o banco não tinha a
 * estrutura, que só explicava por que o botão faltava. A coluna da esquerda
 * marca a "em uso".
 *
 * O cabeçalho é só o nome (usuário, 11/09): a contagem de abas e componentes
 * e a descrição aparecem no tooltip do nome, não em linha.
 *
 * Dois SLOTS (10/09, ainda mais tarde): `documento` substitui o documento
 * padrão (o template em uso desenha o do squad, com as abas dele e o aceso
 * da Estrutura), e `lateral` é a coluna à esquerda do documento, abaixo do
 * cabeçalho, onde a Estrutura mora (editável no template em uso, só leitura
 * nos outros). É a régua do usuário: o template em uso É o módulo de edição.
 * Sem `lateral`, o composto que não está em uso mostra a própria estrutura,
 * só de leitura, ligada ao documento padrão pelo mesmo aceso do editor
 * (`useAcesoDoDocumento`). A coluna tem o fundo do painel do chat
 * (`bg-muted/30`), 320px e fica à esquerda do documento (usuário, 15/09):
 * de 10/09 a 15/09 esteve à direita, na largura do chat (470px), larga
 * demais para uma árvore de nomes.
 */
export function TemplateDetail({
  path,
  corpus,
  emUso,
  documento,
  lateral,
  nome: nomeDoSquad,
  onRenomear,
  acoes,
}: {
  path: string;
  corpus: ModulosCorpus;
  emUso: boolean;
  /** As ações do cabeçalho na estrutura em uso (29/10: o **Salvar estrutura** da aba). */
  acoes?: ReactNode;
  documento?: ReactNode;
  lateral?: ReactNode;
  /** O nome da estrutura do squad (`deliverableNome`, 29/10) quando este é o template
      em uso; ausente, o nome genérico do template. */
  nome?: string;
  /** Renomeia a estrutura do squad. Ausente = o nome só se lê (o template que não está
      em uso, ou o estúdio sem squad). Vazio volta ao genérico. */
  onRenomear?: (nome: string) => void;
}) {
  const info = templateInfo(path);
  const layoutDaForma = corpus.layouts[path];

  const layout = useMemo<Layout | null>(() => {
    if (!layoutDaForma?.cabecalho || !MODULOS[layoutDaForma.cabecalho]) return null;
    return {
      cabecalho: layoutDaForma.cabecalho,
      abas: (layoutDaForma.abas ?? []).map((a) => ({
        value: a.valor,
        label: a.rotulo,
        modulos: a.modulos,
      })),
    };
  }, [layoutDaForma]);
  const data = useMemo(
    () => (layoutDaForma ? dadosDeExemplo(layoutDaForma.modulos, corpus) : null),
    [layoutDaForma, corpus],
  );
  const leitura = useAcesoDoDocumento(layout?.abas ?? [], corpus);
  const estrutura =
    lateral ??
    (!emUso && layout ? (
      <EstruturaDoTemplate
        layout={layout}
        corpus={corpus}
        abaAtiva={leitura.abaCorrente}
        aceso={leitura.aceso}
        onAcender={leitura.setAceso}
        onAbrirAba={leitura.setAbaAtiva}
        onIrParaModulo={leitura.irParaModulo}
      />
    ) : undefined);

  const nome = nomeDoSquad || (info?.nome ?? path.split("/").pop() ?? path);

  /* O NOME encabeça a coluna da Estrutura (usuário, 18/09, com o print do
     bloco 4 do plano: "esse title vai para a área do sidebar, assim como
     fizemos em workflow → entregável"), na mesma medida do `titulo` da
     embutida. Só sem estrutura de abas (a fechada) ele volta ao cabeçalho do
     conteúdo, que fora isso guarda só o `Salvar estrutura` da em uso.

     Desde 26/10 o nome pesa mais (`font-semibold`, um passo acima das linhas
     das abas) e se renomeia como a aba: a linha acende no hover com o lápis, e
     o duplo clique também abre o campo. Desde 29/10 o nome é da ESTRUTURA DO
     SQUAD (`deliverableNome`), então só o template em uso o renomeia (quem
     passa `onRenomear` decide), e ele vale na coluna da esquerda, na trilha,
     no card e no bloco 4 do plano. */
  const nomeComDica = (
    <Tooltip>
      <TooltipTrigger asChild>
        <h2
          tabIndex={0}
          className="w-fit max-w-full cursor-default truncate rounded-sm text-small font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {nome}
        </h2>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-80">
        <div className="flex flex-col items-start gap-1.5">
          <Chip variant="outline" size="xs">
            <ContagemDoTemplate path={path} corpus={corpus} />
          </Chip>
          {info?.descricao && <p>{info.descricao}</p>}
        </div>
      </TooltipContent>
    </Tooltip>
  );
  const titulo = onRenomear ? (
    <NomeRenomeavel nome={nome} onRenomear={onRenomear}>
      {nomeComDica}
    </NomeRenomeavel>
  ) : (
    nomeComDica
  );
  return (
    <div className="flex h-full min-h-0 flex-col">
      {(!estrutura || acoes) && (
        <header
          className={`flex shrink-0 flex-wrap items-center justify-end gap-3 border-b border-border px-6 py-4 ${SOB_A_TRILHA}`}
        >
          {!estrutura && <div className="min-w-0 flex-1">{titulo}</div>}
          {acoes}
        </header>
      )}

      <div className="flex min-h-0 flex-1">
        {estrutura && (
          <aside
            aria-label="Estrutura do entregável"
            className="flex h-full min-h-0 w-80 shrink-0 flex-col border-r border-border/50 bg-muted/30"
          >
            <div className="flex shrink-0 px-3 pb-1 pt-3">{titulo}</div>
            {estrutura}
          </aside>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {documento ??
            (layout && data ? (
              <ReadoutComposto
                data={data}
                layout={layout}
                aba={leitura.abaCorrente ?? undefined}
                onAbaChange={leitura.setAbaAtiva}
                envolver={leitura.envolver}
              />
            ) : (
              <div className="flex flex-1 items-center justify-center p-6">
                <div className="max-w-md text-center">
                  <p className="text-small text-foreground">
                    Esta estrutura é um documento fechado: a sessão a preenche inteira, sem abas
                    nem componentes para escolher.
                  </p>
                  <p className="mt-1 text-caption text-muted-foreground">
                    A sala a mostra como documento. Só as estruturas compostas se editam.
                  </p>
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
