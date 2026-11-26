import { useMemo, useState } from "react";
import { Button } from "@aira/ui/components/button";
import { SOB_A_TRILHA } from "../../components/Moldura";
import { LibrarySectionHeader } from "../../library/LibrarySectionHeader";
import { SectionTabs } from "../../library/SectionTabs";
import { ReadoutComposto } from "../../readout-modules/ReadoutComposto";
import { dadosDeExemplo, layoutDoDocumento } from "../lib/documento-do-squad";
import type { ModulosCorpus } from "../lib/modulos";
import type { StudioAgent, StudioRecipe, StudioSquad } from "../lib/studio-types";
import { nomeDoTemplate, renomearEstrutura, templateDoSquad, templatesDaBiblioteca } from "../lib/templates";
import { ComponentesLibrary, TemplatesLibrary } from "./DeliverableLibrary";
import { DeliverableStructure } from "./DeliverableStructure";
import { SeletorDeSquadDaEstrutura, type SquadDaEstrutura } from "./SeletorDeSquadDaEstrutura";
import { TemplateDetail } from "./TemplateDetail";
import { useTemplatesDoBanco } from "../lib/use-templates-do-banco";
import { useAcesoDoDocumento } from "./use-aceso-do-documento";
import { useEdicaoDaEstrutura } from "./use-edicao-da-estrutura";

/**
 * A aba ENTREGÁVEL do compor (2026-09-10, noite): o documento inteiro, como
 * a sala o desenha, com a estrutura editável ao lado.
 *
 * Aba do header, ao lado de Workflows, Code, Agentes, Dossiês e Métodos
 * (ícone `LayoutTemplate` desde 15/09): é a biblioteca dos componentes do entregável, como
 * Dossiês e Métodos são bibliotecas, e não uma leitura do processo. Nasceu
 * como terceira vista do Workflows na mesma noite e subiu a pedido do
 * usuário. Antes disso era o bloco 4 do plano: uma lista de nomes
 * ("Escolhidos" / "Disponíveis") com um botão de prévia, e o usuário pediu
 * "o visual exatamente como aparece o entregável" na sala, com uma barra à
 * direita para navegar, tirar e adicionar blocos, e as abas editáveis. Tem a
 * mesma casca do `/canvas`: documento em toda a largura, painel à direita
 * onde a sala põe o chat.
 *
 * O documento é o `ReadoutComposto` REAL (o mesmo da sessão), sobre o
 * exemplo montado dos contratos dos componentes escolhidos, na ordem das
 * abas — o mesmo que o motor monta para si (`_exemplo_montado`). Nada roda:
 * o conteúdo é o exemplo de cada contrato, e a linha acima do documento diz
 * isso. Sem forma (processo sem `readout_template`) não há documento a
 * desenhar, e a vista diz o que o motor vai entregar em vez dele.
 *
 * A única linha acima do documento é a nota de que o conteúdo é exemplo; o
 * header do compor já é o nav fixo.
 *
 * Três SEÇÕES desde a noite de 10/09, nas abas do cabeçalho (o mesmo
 * `LibrarySectionHeader` + `SectionTabs` do Agentes), todas na MESMA
 * moldura de Dossiês (`Moldura`): coluna da esquerda de 260px e conteúdo
 * com o canto arredondado, o cabeçalho em cima do conteúdo. São DUAS
 * seções, `Templates` e `Componentes`: não existe "Deste squad" (usuário,
 * 10/09, ainda mais tarde: "devo navegar pelo template e poder editar o
 * template; o Deste squad é como se fosse o módulo de edição"). O template
 * EM USO é o editor: a aba abre nele, com o documento do squad (as abas
 * dele, o aceso da Estrutura) e a Estrutura editável à esquerda do
 * documento, abaixo do cabeçalho do detalhe. As outras estruturas se mostram
 * só para ler. A busca do cabeçalho atravessa as duas bibliotecas. A
 * estrutura é do SQUAD (`templateDoSquad`), e desde 05/11 a biblioteca não a
 * troca: o "Usar neste squad" e a pergunta "Substituir a estrutura pela de…?"
 * saíram. O squad ganha a de partida pelo
 * Sugerir squad do bloco 1.
 *
 * O que se edita, e onde grava: tudo passa por `useEdicaoDaEstrutura`, a
 * mesma edição do bloco 4 do plano, que grava pelo `gravarAbas`
 * (`lib/deliverable-tabs.ts`).
 *
 * Aceso dos dois lados, pelo `useAcesoDoDocumento`: a linha da barra sob o
 * mouse acende o bloco no documento, e o inverso acende a linha. Clicar na
 * linha abre a aba certa e rola até o bloco.
 */
export function DeliverableView({
  squad,
  recipe,
  agents,
  corpus,
  onChangeSquad,
  onSalvar,
  componentesDoBanco,
  gera,
  squads = [],
  recipes = [],
  onTrocarDeSquad,
}: {
  /** `null` = o estúdio sem squad aberto (11/09): a aba é a biblioteca de
      estruturas e componentes, só leitura, sem "em uso". */
  squad: StudioSquad | null;
  recipe: StudioRecipe | null;
  agents: readonly StudioAgent[];
  corpus: ModulosCorpus;
  onChangeSquad: (updater: (atual: StudioSquad) => StudioSquad) => void;
  /** Grava a estrutura do squad no banco (29/10): o **Salvar estrutura** do cabeçalho do
      estrutura em uso, pelo mesmo caminho do `Continuar` do bloco 4. Ausente = sem botão
      (o estúdio sem squad, ou quem monta a vista sem banco). */
  onSalvar?: () => Promise<boolean>;
  /** Os componentes publicados no banco e o `gera` dos métodos do banco (29/10), para os
      Disponíveis (`useEdicaoDaEstrutura`). Ausentes, vale o catálogo do front. */
  componentesDoBanco?: ReadonlySet<string> | null;
  gera?: Record<string, string[]>;
  /** Os squads do seletor do canto da trilha, na ordem em que ele os lista. */
  squads?: readonly StudioSquad[];
  /** As receitas, para achar a estrutura de cada squad (`templateDoSquad`). */
  recipes?: readonly StudioRecipe[];
  /** Leva à estrutura de outro squad, na mesma aba. Ausente = sem seletor. */
  onTrocarDeSquad?: (slug: string) => void;
}) {
  const { template, nome, cabecalho, abas, escolhidos, edicao } = useEdicaoDaEstrutura({
    squad,
    recipe,
    agents,
    corpus,
    onChangeSquad,
    componentesDoBanco,
    gera,
  });
  const [secao, setSecao] = useState<Secao>("estrutura");
  const [busca, setBusca] = useState("");
  /* O nome é da ESTRUTURA DO SQUAD (29/10, `deliverableNome`): só o template em uso o
     leva; os outros são pontos de partida e ficam com o nome genérico. Até 29/10 toda
     estrutura se renomeava, e o nome morava na loja pelo caminho do template. */
  const nomeDe = (path: string) => (path === template ? (nome ?? nomeDoTemplate(path)) : nomeDoTemplate(path));
  const renomear = (novo: string) => onChangeSquad((atual) => renomearEstrutura(atual, novo));
  /* A aba abre no template em uso: é o editor. */
  const [templateAberto, setTemplateAberto] = useState<string | null>(template);
  /* O layout que o documento desenha e o exemplo que ele lê: as duas linhas
     mudaram de casa em 17/09 (`lib/documento-do-squad.ts`), quando o bloco 4
     do plano passou a desenhar o mesmo documento num diálogo de leitura. */
  const layout = useMemo(() => layoutDoDocumento(cabecalho, abas), [cabecalho, abas]);
  const data = useMemo(() => dadosDeExemplo([...escolhidos], corpus), [escolhidos, corpus]);

  const { abaCorrente, setAbaAtiva, aceso, setAceso, irParaModulo, envolver } = useAcesoDoDocumento(abas, corpus);

  /* O Salvar estrutura (29/10): desabilitado enquanto grava, para não gravar duas
     vezes; quem avisa (toast) é quem passa o `onSalvar`. */
  const [salvando, setSalvando] = useState(false);
  const salvar = async () => {
    if (!onSalvar) return;
    setSalvando(true);
    try {
      await onSalvar();
    } finally {
      setSalvando(false);
    }
  };

  const header = (
    <LibrarySectionHeader
      search={{
        label: secao === "estrutura" ? "Buscar estrutura" : "Buscar componente",
        placeholder: "Buscar por nome ou descrição",
        value: busca,
        onChange: setBusca,
      }}
    >
      <SectionTabs<Secao> tabs={SECOES} value={secao} onChange={setSecao} ariaLabel="Seção do entregável" />
    </LibrarySectionHeader>
  );

  /* O squad aberto entra no seletor com a estrutura do rascunho. */
  const squadsDaEstrutura = useMemo<SquadDaEstrutura[]>(
    () =>
      squads.map((s) => ({
        squad: s,
        template:
          s.slug === squad?.slug
            ? template
            : templateDoSquad(s, recipes.find((r) => r.slug === s.recipeSlug) ?? null),
      })),
    [squads, recipes, squad?.slug, template],
  );
  const seletor = onTrocarDeSquad ? (
    <SeletorDeSquadDaEstrutura
      squads={squadsDaEstrutura}
      squadAberto={squad?.slug ?? null}
      estruturaAberta={templateAberto}
      onTrocar={onTrocarDeSquad}
    />
  ) : undefined;

  /* O squad sem estrutura: a grade abre com esta linha em cima, e a linha é o
     primeiro bloco sob a trilha. */
  const aviso = squad && !template ? (
    <p className={`border-b border-border px-6 py-3 text-caption text-muted-foreground ${SOB_A_TRILHA}`}>
      Sem estrutura, o entregável sai como os documentos das fases, em ordem.
    </p>
  ) : undefined;

  /* O documento do SQUAD (as abas dele, o aceso da Estrutura), para o
     detalhe do template em uso. Fechado não tem documento a desenhar. */
  const documentoDoSquad = layout ? (
    <>
      <div className="min-h-0 min-w-0 flex-1">
        <ReadoutComposto
          data={data}
          layout={layout}
          aba={abaCorrente ?? undefined}
          onAbaChange={setAbaAtiva}
          envolver={envolver}
        />
      </div>
    </>
  ) : undefined;

  const estruturaDoSquad = layout ? (
    <DeliverableStructure
      cabecalho={cabecalho}
      abas={abas}
      corpus={corpus}
      abaAtiva={abaCorrente}
      aceso={aceso}
      onAcender={setAceso}
      onAbrirAba={setAbaAtiva}
      onIrParaModulo={irParaModulo}
      {...edicao}
      onAdicionarAba={(label) => {
        const nova = edicao.onAdicionarAba(label);
        setAbaAtiva(nova);
        return nova;
      }}
    />
  ) : undefined;

  /* O detalhe de um template: no em uso, o documento e a Estrutura do
     squad; nos outros, o `TemplateDetail` desenha o documento do template e
     a estrutura só de leitura (só nos compostos). Toda estrutura se renomeia
     (26/10), e o nome vale na coluna, na trilha, no card e no bloco 4. */
  /* Desde 02/11 a biblioteca lista só as estruturas que o banco tem (mais a em uso);
     sem a lista (carregando ou falha), vale o catálogo do front. */
  const doBanco = useTemplatesDoBanco();
  const templates = useMemo(() => templatesDaBiblioteca(doBanco, template), [doBanco, template]);
  const renderDetalhe = (path: string) => {
    const emUso = path === template;
    return (
      <TemplateDetail
        path={path}
        corpus={corpus}
        emUso={emUso}
        documento={emUso ? documentoDoSquad : undefined}
        lateral={emUso ? estruturaDoSquad : undefined}
        nome={nomeDe(path)}
        /* O lápis só na estrutura do squad: sem squad, ou noutra estrutura, só se lê. */
        onRenomear={emUso && squad ? renomear : undefined}
        /* O Salvar estrutura no cabeçalho da em uso. */
        acoes={
          emUso && squad && onSalvar ? (
            <Button size="sm" disabled={salvando} onClick={() => void salvar()}>
              Salvar estrutura
            </Button>
          ) : undefined
        }
      />
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {secao === "estrutura" ? (
        <TemplatesLibrary
          header={header}
          corpus={corpus}
          busca={busca}
          templateAtual={template}
          aberto={templateAberto}
          onAbrir={setTemplateAberto}
          seletor={seletor}
          aviso={aviso}
          renderDetalhe={renderDetalhe}
          nomeDe={nomeDe}
          templates={templates}
        />
      ) : (
        <ComponentesLibrary header={header} corpus={corpus} busca={busca} nomeDe={nomeDe} />
      )}

    </div>
  );
}

type Secao = "estrutura" | "componentes";

/* A seção dos templates se chama Estrutura desde 26/10: o que a pessoa abre ali
   é a estrutura de um squad, e o seletor do canto diz de qual. O id acompanha o
   rótulo desde 29/10 (vocabulário fixado: Estrutura, template, componente, aba). */
const SECOES: ReadonlyArray<{ id: Secao; label: string }> = [
  { id: "estrutura", label: "Estrutura" },
  { id: "componentes", label: "Componentes" },
];
