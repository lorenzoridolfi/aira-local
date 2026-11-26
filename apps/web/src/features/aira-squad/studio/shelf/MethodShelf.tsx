import { useEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import { Download, FolderInput, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import {
  Empty,
  EmptyAction,
  EmptyDescription,
  EmptyTitle,
} from "@aira/ui/components/empty";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Textarea } from "@aira/ui/components/textarea";
import { slugDeMetodo } from "../../components/metodo-slug";
import { ArtifactTree, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import type { ArtifactRowAction } from "@aira/ui/components/artifact-row";
import { folderIcon, leafIcon } from "@/components/shared/tree-icons";
import { ShelfCommandRow } from "@/components/shared/ShelfCommandRow";
import { ColunaDoAberto, Moldura, SOB_A_TRILHA, Trilha } from "../../components/Moldura";
import { plural } from "../../lib/readout";
import { useStudioStore } from "../lib/studio-store";
import type { StudioMethod } from "../lib/studio-types";
import type { Bloqueador } from "../lib/methods-api";
import type { EstanteDeMetodos } from "../lib/use-studio-methods";
import { MethodDetailPanel } from "./MethodDetailPanel";
import { MethodModeCards, MethodModeStack } from "./MethodModeCards";

/**
 * Estante de métodos — o repertório de técnicas que os agentes usam.
 *
 * A `Moldura` das outras bibliotecas (15/09; até então esta tela copiava o
 * grid de Agentes): o `header` entra sobre a coluna do conteúdo, a coluna de
 * 260px começa abaixo dele, à esquerda, e recolhe num rail.
 *
 * O `header` é um `LibrarySectionHeader`, montado
 * pelo chamador. Hoje ele carrega só a busca; a zona de `children` é onde uma
 * barra de abas entra quando houver, sem mexer nesta estrutura — é a mesma
 * anatomia que Agentes usa para Experts/Stakeholders/Personas.
 *
 * A linha do chevron leva a `Trilha` (N métodos / modo aberto); a linha de
 * comando (`ShelfCommandRow`) abre a árvore, logo abaixo. A árvore agrupa por
 * MODO — no corpus os 43 cards são arquivos planos (`library/knowledge/methods/*.md`), e `modes` é o
 * facetamento que o motor usa para escolher método. Um método com dois modos
 * aparece nas duas pastas: é faceta, não pasta de disco.
 *
 * A lista vem do banco desde 01/10 (`GET /squad/v1/methods`, pelo `acervo` que o
 * `ComposeView` monta): os métodos do tenant da tela mais os do acervo compartilhado.
 * CRIAR também grava (`POST`), e só aparece para quem cura (`canCreate`, mjv-admin).
 * APAGAR também (`DELETE`, que ARQUIVA): o diálogo consulta antes quem usa o método
 * (`GET /{slug}/usage`) e, se algum agente ou squad o usa, nomeia-os e não deixa seguir.
 *
 * ⚠ As outras ações de ESCRITA existem e RECUSAM, com o motivo: mover,
 * baixar, enviar e os gestos de modo ainda não têm rota. Esconder os botões faria a
 * tela parecer completa e a dependência sumir; eles ficam, dizendo o que falta. O
 * Editar abre o detalhe no código, e o Salvar dele ainda grava só na loja do
 * estúdio, em memória — a próxima recarga da estante o desfaz.
 *
 * A navegação tem dois níveis, como em Agentes (usuário, 18/09): a coluna da
 * esquerda lista os MODOS, um nível só, e o modo aberto desdobra os métodos
 * dele na `ColunaDoAberto`, ao lado. Clicar num modo o abre no conteúdo (a
 * pilha dos cards); clicar num MÉTODO abre o detalhe (`MethodDetailPanel`), que
 * toma o lugar da pilha como nos Dossiês. Até 18/09 o modo abria no lugar, em
 * acordeão, e clicar de novo nele fechava o filtro; a volta para a grade de
 * modos agora é a trilha.
 */

/** Modos do motor na ordem em que uma sessão os percorre, com o rótulo PT-BR.
    Modo que o corpus ganhar e não estiver aqui entra no fim, com o id cru — a
    pasta aparece, e a tradução vira uma linha nesta tabela. */
const METHOD_MODES: Array<{ id: string; label: string }> = [
  { id: "opening", label: "Abertura" },
  { id: "inquiry", label: "Investigação" },
  { id: "divergence", label: "Divergência" },
  { id: "convergence", label: "Convergência" },
  { id: "critique", label: "Crítica" },
  { id: "synthesis", label: "Síntese" },
  { id: "verification", label: "Verificação" },
  { id: "sequence", label: "Sequência" },
];

/** Pasta dos métodos sem `modes` no frontmatter — some quando não há nenhum. */
const SEM_MODO = "__sem-modo__";

const MODE_FOLDER = (mode: string) => `mode:${mode}`;
const MODE_METHOD = (mode: string, slug: string) => `mode:${mode}/method:${slug}`;

/** Recusa nomeada de ação de escrita — ver o ⚠ do cabeçalho. Uma função só pra
    a mensagem ser a MESMA em toda a tela: o que muda é a ação citada. */
function aindaNao(acao: string, motivo: string) {
  toast.info(`${acao} ainda não está disponível.`, { description: motivo });
}

const MOTIVO_METODO = "Os cards de método vêm do repositório do motor.";
const MOTIVO_MODO = "Os modos vêm do frontmatter dos cards, não de uma pasta.";

/** Modos de um método, sempre com ao menos um balde (o `SEM_MODO`). */
function modesOf(method: StudioMethod): string[] {
  return method.modes.length > 0 ? method.modes : [SEM_MODO];
}


/** Casa nome + descrição com a busca (mesma regra da lista e da árvore). */
function matches(method: StudioMethod, query: string): boolean {
  return `${method.name} ${method.description}`.toLowerCase().includes(query);
}

export function MethodShelf({
  acervo,
  canCreate = false,
  query = "",
  header,
  metodoPedido,
  onMetodoPedidoConsumido,
  createTriggerRef,
}: {
  /** A estante ligada ao banco (`useEstanteDeMetodos`). Chega por PROP, como o
      acervo do `KnowledgeExplorer`: quem monta o hook é o `ComposeView`, que também
      precisa dele para as rubricas do quality gate. A LISTA continua lida do store
      (`state.methods`), que é onde o hook a despacha. */
  acervo: Pick<
    EstanteDeMetodos,
    | "loading"
    | "error"
    | "salvando"
    | "criarMetodo"
    | "salvarMetodo"
    | "consultarUso"
    | "apagarMetodo"
    | "baixarMetodo"
  >;
  /** Mostra o "Criar método". Escondido, e não desabilitado, para quem não cura. */
  canCreate?: boolean;
  query?: string;
  /** Slug que alguém de fora pediu para abrir — o "Editar em Métodos" do
      repertório do agente. Abre no CÓDIGO, que é onde se escreve, e é
      devolvido por `onMetodoPedidoConsumido`. Mesmo idiom do
      `pendingCategoryId` do detalhe de dossiê. */
  metodoPedido?: string | null;
  onMetodoPedidoConsumido?: () => void;
  /** "Criar método" mora no CABEÇALHO (o `LibrarySectionHeader` que o
      `ComposeView` monta); o diálogo é daqui. A estante publica o gatilho neste
      ref — o mesmo arranjo do "Criar squad" da `AuthoredSquadShelf`. */
  createTriggerRef?: RefObject<(() => void) | null>;
  /** O cabeçalho da seção, renderizado sobre a coluna do CONTEÚDO — não acima
      das duas. Mesma prop e mesmo motivo do `AgentsExplorer`: a navegação da
      esquerda tem largura própria, e uma célula reservada aqui em cima ora
      sobraria ora faltaria. Ausente, a estante fica só com as duas colunas. */
  header?: ReactNode;
}) {
  const { state, dispatch } = useStudioStore();
  // Modo em foco (null = todos) e método destacado na lista.
  const [activeMode, setActiveMode] = useState<string | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  /* A vista do card no detalhe: o nome abre no preview, e o Editar (o ícone da
     linha e o item do ⋮) abre no código, que é onde se escreve (18/09). */
  const [vistaDoDetalhe, setVistaDoDetalhe] = useState<"preview" | "code">("preview");
  const abrirMetodo = (slug: string, vista: "preview" | "code" = "preview") => {
    setVistaDoDetalhe(vista);
    setSelectedSlug(slug);
  };
  /* Método novo do card fantasma (null = diálogo fechado). */
  const [novoMetodo, setNovoMetodo] = useState<{ nome: string; descricao: string } | null>(
    null,
  );

  useEffect(() => {
    if (!metodoPedido) return;
    abrirMetodo(metodoPedido, "code");
    onMetodoPedidoConsumido?.();
    // Só o pedido dispara: `abrirMetodo` e o consumidor são estáveis o
    // bastante, e depender deles reabriria o card a cada render da estante.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metodoPedido]);

  const abrirCriacao = () => setNovoMetodo({ nome: "", descricao: "" });

  /* O "Apagar" do ⋮. `quem: null` = ainda consultando quem usa; lista vazia = livre;
     lista cheia = bloqueado, e o diálogo nomeia quem impede. */
  const [apagar, setApagar] = useState<{ method: StudioMethod; quem: Bloqueador[] | null } | null>(
    null,
  );

  const pedirApagar = async (method: StudioMethod) => {
    setApagar({ method, quem: null });
    const quem = await acervo.consultarUso(method.slug);
    /* Fechado ou trocado enquanto a consulta corria: a resposta é de outro diálogo. */
    setApagar((atual) =>
      atual?.method.slug !== method.slug ? atual : quem === null ? null : { method, quem },
    );
  };

  const confirmarApagar = async () => {
    if (!apagar || apagar.quem === null || apagar.quem.length > 0 || acervo.salvando) return;
    const { method } = apagar;
    const quem = await acervo.apagarMetodo(method.slug);
    if (quem === null) return; // o toast já disse o motivo; o diálogo fica
    if (quem.length > 0) {
      /* O servidor achou um vínculo que a consulta não viu (criado no meio): o método
         PERMANECE na estante, e o diálogo passa a nomeá-lo. */
      setApagar({ method, quem });
      return;
    }
    setApagar(null);
    setSelectedSlug((atual) => (atual === method.slug ? null : atual));
  };

  /* Publica/limpa o gatilho do cabeçalho. A limpeza importa: sem ela o header
     guardaria a função de uma estante desmontada, e o botão abriria um diálogo
     órfão ao voltar para a aba. */
  useEffect(() => {
    if (!createTriggerRef || !canCreate) return;
    createTriggerRef.current = () => setNovoMetodo({ nome: "", descricao: "" });
    return () => {
      createTriggerRef.current = null;
    };
  }, [createTriggerRef, canCreate]);

  const busca = query.trim().toLowerCase();
  const searching = busca.length > 0;

  /** Todos os métodos que casam com a busca, por nome. */
  const encontrados = useMemo(() => {
    const lista = searching ? state.methods.filter((m) => matches(m, busca)) : state.methods;
    return [...lista].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [state.methods, busca, searching]);

  /** Métodos por modo, na ordem de METHOD_MODES; modo desconhecido entra no fim. */
  const porModo = useMemo(() => {
    const baldes = new Map<string, StudioMethod[]>();
    for (const method of encontrados) {
      for (const mode of modesOf(method)) {
        const balde = baldes.get(mode);
        if (balde) balde.push(method);
        else baldes.set(mode, [method]);
      }
    }
    const conhecidos = METHOD_MODES.filter((m) => baldes.has(m.id));
    const novos = [...baldes.keys()]
      .filter((id) => id !== SEM_MODO && !METHOD_MODES.some((m) => m.id === id))
      .sort((a, b) => a.localeCompare(b, "pt-BR"))
      .map((id) => ({ id, label: id }));
    const semModo = baldes.has(SEM_MODO) ? [{ id: SEM_MODO, label: "Sem modo" }] : [];
    return [...conhecidos, ...novos, ...semModo].map((modo) => ({
      ...modo,
      methods: baldes.get(modo.id) ?? [],
    }));
  }, [encontrados]);

  /* Menu ⋮ da linha — as MESMAS ações dos Dossiês. Editar abre o detalhe no
     código, Baixar baixa o card `.md` (corpo incluído) e Apagar arquiva; Mover diz por
     que ainda não age. É o que mantém a linha com o
     mesmo comportamento de hover (contagem em repouso, ⋮ ao passar o ponteiro)
     sem fingir escrita. */
  const methodActions = (method: StudioMethod): ArtifactRowAction[] => [
    {
      id: "edit",
      label: "Editar",
      icon: <Pencil className="size-3.5" />,
      onSelect: () => abrirMetodo(method.slug, "code"),
    },
    {
      id: "move",
      label: "Mover",
      icon: <FolderInput className="size-3.5" />,
      onSelect: () => aindaNao("Mover método de modo", MOTIVO_METODO),
    },
    {
      id: "download",
      label: "Baixar",
      icon: <Download className="size-3.5" />,
      onSelect: () => void acervo.baixarMetodo(method.slug),
    },
    /* Apagar é escrita: some para quem não cura, como o "Criar método" — a rota
       recusaria (403). */
    ...(canCreate
      ? [
          {
            id: "delete",
            label: "Apagar",
            icon: <Trash2 className="size-3.5" />,
            tone: "destructive" as const,
            onSelect: () => void pedirApagar(method),
          },
        ]
      : []),
  ];

  const modeActions = (label: string): ArtifactRowAction[] => [
    {
      id: "edit",
      label: "Editar",
      icon: <Pencil className="size-3.5" />,
      onSelect: () => aindaNao(`Renomear o modo "${label}"`, MOTIVO_MODO),
    },
    {
      id: "delete",
      label: "Apagar",
      icon: <Trash2 className="size-3.5" />,
      tone: "destructive",
      onSelect: () => aindaNao(`Apagar o modo "${label}"`, MOTIVO_MODO),
    },
  ];

  /* O modo em foco só vale enquanto ele existir no resultado da busca — senão a
     lista ficaria vazia por um filtro que a árvore nem mostra mais. */
  const modoEmFoco = porModo.find((modo) => modo.id === activeMode) ?? null;

  /* A coluna da esquerda: os modos como linhas, sem seta. O modo aberto não se
     expande no lugar; os métodos dele vão para a coluna ao lado. */
  const nosDosModos: TreeNode[] = porModo.map((modo) => ({
    id: MODE_FOLDER(modo.id),
    name: modo.label,
    kind: "folder" as const,
    icon: folderIcon(modo.id === modoEmFoco?.id),
    // Contagem no slot do ⋮: em repouso mostra o número; hover vira o menu.
    actionsIdle: String(modo.methods.length),
    actions: modeActions(modo.label),
    source: modo,
  }));

  /* A coluna ao lado: os métodos do modo aberto (os que casam com a busca). */
  const nosDoModo: TreeNode[] = (modoEmFoco?.methods ?? []).map((method) => ({
    id: MODE_METHOD(modoEmFoco.id, method.slug),
    name: method.name,
    kind: "file" as const,
    // O card do método é um `.md` — o ícone diz o FORMATO do anexo, como
    // na árvore de dossiês, e não o `kind` (que é assunto do conteúdo).
    icon: leafIcon,
    actions: methodActions(method),
    source: method,
  }));

  /* Busca em `state.methods`, não em `encontrados`: digitar na busca depois de
     abrir um método fecharia o detalhe do que se estava lendo. */
  /* O método novo vai para a ROTA, e a estante abre nele depois que ela responde
     (a recarga traz o card). Recusado, o diálogo fica aberto com o que a pessoa
     escreveu — o toast do hook diz o motivo. Sem `modes` — o modo vem do card e
     ninguém o escolhe aqui —, então ele cai no balde "Sem modo". `kind` é
     `technique`, o de 40 dos 43 cards do corpus: a tela não pergunta a classe, e
     inventar uma aqui seria criar taxonomia por acidente. O slug é derivado contra
     a estante VISÍVEL, que é o mesmo recorte em que o servidor recusa colisão. */
  const criarMetodo = async () => {
    const nome = novoMetodo?.nome.trim();
    if (!nome || acervo.salvando) return;
    const slug = slugDeMetodo(
      nome,
      state.methods.map((m) => m.slug),
    );
    const criado = await acervo.criarMetodo({
      slug,
      name: nome,
      kind: "technique",
      modes: [],
      description: novoMetodo?.descricao.trim() || null,
    });
    if (!criado) return;
    setNovoMetodo(null);
    setActiveMode(SEM_MODO);
    setSelectedSlug(criado.slug);
  };

  /* Carregando e erro são DIFERENTES de vazio: uma estante vazia por falha de rede
     diz à pessoa que os métodos foram apagados. Mesma régua do `KnowledgeExplorer`. */
  const avisoDaEstante =
    acervo.loading && state.methods.length === 0
      ? "Carregando os métodos…"
      : acervo.error
        ? `Não foi possível carregar os métodos: ${acervo.error}`
        : null;

  const emDetalhe = useMemo(
    () => (selectedSlug ? (state.methods.find((m) => m.slug === selectedSlug) ?? null) : null),
    [state.methods, selectedSlug],
  );

  /** Agentes que declaram cada método — o "Usado por" do detalhe. */
  const agentesPorMetodo = useMemo(() => {
    const mapa = new Map<string, string[]>();
    for (const agent of state.agents) {
      for (const vinculo of agent.methodBindings) {
        const lista = mapa.get(vinculo.methodSlug);
        if (lista) lista.push(agent.name);
        else mapa.set(vinculo.methodSlug, [agent.name]);
      }
    }
    return mapa;
  }, [state.agents]);

  return (
    <>
      {/* Os modos na coluna; os métodos do modo aberto na coluna ao lado. */}
      <Moldura
        header={header}
        arvoreLabel="Modos dos métodos"
        trilha={
          /* Métodos, o modo aberto e o método aberto. O primeiro passo volta à
             grade de modos, o segundo à lista do modo. */
          <Trilha
            passos={[
              {
                rotulo: plural(state.methods.length, "método", "métodos"),
                onClick: () => {
                  setActiveMode(null);
                  setSelectedSlug(null);
                },
              },
              ...(modoEmFoco ? [{ rotulo: modoEmFoco.label, onClick: () => setSelectedSlug(null) }] : []),
              ...(emDetalhe ? [{ rotulo: emDetalhe.name }] : []),
            ]}
          />
        }
        arvore={
          <>
            <ShelfCommandRow
              className="mb-1"
              uploadLabel="Enviar método"
              onUpload={() => aindaNao("Enviar método", MOTIVO_METODO)}
              newFolderLabel="Novo modo"
              onNewFolder={() => aindaNao("Criar modo", MOTIVO_MODO)}
              /* Sem `onToggleEditMode`: o lápis some. Seleção em lote só serve
                 pra apagar e mover, e as duas recusam aqui: um botão a mais
                 que não age tirava espaço dos que agem. As ações de
                 escrita por MÉTODO seguem no ⋮ da linha, dizendo o que falta. */
            />
            {/* Clicar num modo o abre, e clicar de novo no aberto fecha o
                método e devolve a pilha dele, como o agente aceso devolve o
                Perfil. */}
            {avisoDaEstante ? (
              <p className="px-3 py-6 text-small text-muted-foreground">{avisoDaEstante}</p>
            ) : (
              <ArtifactTree
                nodes={nosDosModos}
                mode="navigate"
                size="xs"
                selectedId={modoEmFoco ? MODE_FOLDER(modoEmFoco.id) : undefined}
                onActivate={(node: TreeNode) => {
                  setActiveMode((node.source as { id: string }).id);
                  setSelectedSlug(null);
                }}
              />
            )}
          </>
        }
        aberto={
          modoEmFoco && (
            <ColunaDoAberto label={modoEmFoco.label}>
              <ArtifactTree
                nodes={nosDoModo}
                mode="navigate"
                size="xs"
                selectedId={selectedSlug ? MODE_METHOD(modoEmFoco.id, selectedSlug) : undefined}
                onActivate={(node: TreeNode) => abrirMetodo((node.source as StudioMethod).slug)}
              />
            </ColunaDoAberto>
          )
        }
      >
        {emDetalhe ? (
          <MethodDetailPanel
            method={emDetalhe}
            usedBy={agentesPorMetodo.get(emDetalhe.slug)}
            onDownload={() => void acervo.baixarMetodo(emDetalhe.slug)}
            /* Salvar grava na biblioteca (22/10; até ali só na loja, em memória): a loja
               só muda se o banco aceitou, e o toast sai do hook. Sem `onClose`: a Trilha
               já volta um nível (o mesmo gesto de Dossiês). */
            onSave={(next) => {
              void acervo.salvarMetodo(next).then((ok) => {
                if (ok) dispatch({ type: "method/update", method: next });
              });
            }}
            view={vistaDoDetalhe}
            onViewChange={setVistaDoDetalhe}
            onCreateKind={() => aindaNao("Criar tipo", MOTIVO_METODO)}
          />
        ) : modoEmFoco ? (
          /* O modo ABERTO: os cards `.md` daquele modo, empilhados, cada um
             abrindo onde está. Método é sempre `.md` — é o que faz a pilha
             funcionar aqui e não nos Dossiês, que misturam pdf e xlsx. */
          <ScrollArea className="min-h-0 flex-1">
            <MethodModeStack
              mode={modoEmFoco}
              onOpenMethod={(slug) => abrirMetodo(slug)}
              onEditMethod={(slug) => abrirMetodo(slug, "code")}
              onDownload={(m) => void acervo.baixarMetodo(m.slug)}
              methodActions={methodActions}
              agentsUsing={(slug) => agentesPorMetodo.get(slug)}
            />
          </ScrollArea>
        ) : avisoDaEstante ? (
          <p className="p-6 py-12 text-center text-small text-muted-foreground">
            {avisoDaEstante}
          </p>
        ) : state.methods.length === 0 ? (
          /* A estante VAZIA (não a busca sem resultado, que a grade já diz): sem
             isto a grade sai sem cards, e o card fantasma de criar some junto. */
          <div className={`p-6 ${SOB_A_TRILHA}`}>
            <Empty className="rounded-lg border-2 border-dashed border-border">
              <EmptyTitle>Nenhum método na biblioteca ainda</EmptyTitle>
              <EmptyDescription>
                {canCreate
                  ? "Crie o primeiro: ele passa a valer para os agentes que o usarem."
                  : "Os métodos aparecem aqui quando a curadoria da MJV os cadastra."}
              </EmptyDescription>
              {canCreate && (
                <EmptyAction>
                  <Button variant="outline" size="sm" onClick={abrirCriacao}>
                    <Plus />
                    Criar método
                  </Button>
                </EmptyAction>
              )}
            </Empty>
          </div>
        ) : (
          /* Sem modo aberto: a grade de MODOS. O modo é a pasta do método, e
             é por ele que o motor escolhe — começar pela grade é começar pela
             mesma pergunta que o motor faz. */
          <ScrollArea className="min-h-0 flex-1">
            <MethodModeCards
              modes={porModo}
              onCreate={canCreate ? abrirCriacao : undefined}
              onOpen={(id) => {
                setActiveMode(id);
                setSelectedSlug(null);
              }}
            />
          </ScrollArea>
        )}
      </Moldura>

      {/* Criar método (card fantasma da grade). Só nome e descrição: o slug é
          derivado, `kind` e `modes` têm default, e perguntar o resto aqui
          pediria à pessoa o que o card do motor preenche. */}
      <Dialog open={novoMetodo !== null} onOpenChange={(open) => !open && setNovoMetodo(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Criar método</DialogTitle>
            <DialogDescription>
              O método fica na biblioteca, então descreva o que ele faz.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="metodo-novo-nome">Nome do método</Label>
              <Input
                id="metodo-novo-nome"
                autoFocus
                value={novoMetodo?.nome ?? ""}
                onChange={(e) =>
                  setNovoMetodo((prev) => (prev ? { ...prev, nome: e.target.value } : prev))
                }
                onKeyDown={(e) => e.key === "Enter" && void criarMetodo()}
                placeholder="Ex: Mapa de tensões"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="metodo-novo-descricao">Descrição</Label>
              <Textarea
                id="metodo-novo-descricao"
                rows={3}
                value={novoMetodo?.descricao ?? ""}
                onChange={(e) =>
                  setNovoMetodo((prev) => (prev ? { ...prev, descricao: e.target.value } : prev))
                }
                placeholder="Ex: Cruza as forças que puxam a decisão para lados opostos."
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" size="sm" onClick={() => setNovoMetodo(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={!novoMetodo?.nome.trim() || acervo.salvando}
              onClick={criarMetodo}
            >
              Criar método
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Apagar: primeiro o aviso de quem usa, depois a confirmação. Em uso, o botão
          some e a lista diz onde desfazer o vínculo — um "está em uso por 3" num toast
          deixaria a pessoa sem saber por onde começar. */}
      <Dialog open={apagar !== null} onOpenChange={(aberto) => !aberto && setApagar(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {apagar?.quem?.length
                ? `"${apagar.method.name}" está em uso`
                : `Apagar "${apagar?.method.name ?? ""}"?`}
            </DialogTitle>
            <DialogDescription>
              {apagar?.quem === null
                ? "Verificando onde o método é usado…"
                : apagar?.quem?.length
                  ? "Tire-o dos agentes e squads abaixo antes de apagar."
                  : "Ele sai da estante e dos seletores. O método fica arquivado — não é apagado do banco."}
            </DialogDescription>
          </DialogHeader>
          {apagar?.quem?.length ? (
            <ul className="flex flex-col gap-1 text-sm">
              {apagar.quem.map((b) => (
                <li key={`${b.tipo}:${b.slug}`} className="text-foreground">
                  {b.name}
                  <span className="text-muted-foreground">
                    {b.tipo === "squad" ? " · squad" : " · agente"}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <DialogFooter className="gap-2">
            {apagar?.quem?.length ? (
              <Button size="sm" onClick={() => setApagar(null)}>
                Entendi
              </Button>
            ) : (
              <>
                <Button variant="ghost" size="sm" onClick={() => setApagar(null)}>
                  Cancelar
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={apagar?.quem === null || acervo.salvando}
                  onClick={() => void confirmarApagar()}
                >
                  Apagar
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
