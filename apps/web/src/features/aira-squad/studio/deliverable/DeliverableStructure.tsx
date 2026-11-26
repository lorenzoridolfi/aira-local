import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Blocks, Heading, PanelTop, Pencil, Plus, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@aira/ui/components/alert-dialog";
import { Button } from "@aira/ui/components/button";
import { Chip } from "@aira/ui/components/chip";
import { IconButton } from "@aira/ui/components/icon-button";
import { Input } from "@aira/ui/components/input";
import { Popover, PopoverContent, PopoverTrigger } from "@aira/ui/components/popover";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { ALTURA_DA_LINHA_DE_COMANDO } from "@/components/shared/ShelfCommandRow";
import { cn } from "@/lib/utils";
import type { Layout } from "../../readout-modules/types";
import type { ModuloDisponivel, ModulosCorpus } from "../lib/modulos";
import type { StudioDeliverableTab } from "../lib/studio-types";

/**
 * A ESTRUTURA do entregável, na barra à esquerda do documento na vista Entregável
 * (2026-09-10, noite): a árvore aba → componente, com tudo o que se edita
 * nela. É o painel de camadas do documento: quem passa o mouse num bloco do
 * documento acende a linha aqui, e quem passa aqui acende o bloco lá; clicar
 * numa linha abre a aba e rola até o bloco.
 *
 * O que se faz aqui, e onde:
 *   · aba: clicar abre; os dois botões da linha (no hover; sempre à vista
 *     na embutida) renomeiam
 *     (campo inline, `Enter` grava, `Esc` desiste) e excluem (com pergunta
 *     se ela tem componentes, porque eles saem do entregável junto);
 *   · componente: no hover da linha, que acende inteira, `Tirar` (lixeira) à
 *     direita; mover é ARRASTAR a linha (26/10): soltar sobre uma aba põe no
 *     fim dela, soltar sobre um componente põe antes dele, inclusive na mesma
 *     aba, que é como se reordena. Botão de mover não existe mais; `Adicionar componente` no pé de cada aba abre os Disponíveis
 *     (agrupados por quem traz, como a lista antiga do bloco 4);
 *   · `Adicionar aba` fecha a árvore, logo abaixo da última aba, e cria uma
 *     vazia já com o nome aberto para escrever. Rola junto com a lista
 *     (usuário, 17/09): antes ficava preso no rodapé da coluna, com um vão
 *     entre a última aba e ele.
 *
 * O cabeçalho é a primeira linha e não se mexe: é do template, e um
 * entregável sem título não é entregável (`lib/deliverable-tabs.ts`).
 *
 * Sem título nem chip no topo (usuário, 17/09: "não ajuda em nada"): o
 * cabeçalho do template, logo acima, já diz de quem é a estrutura, e quem
 * precisa do nome é o leitor de tela, que o tem no `aside` que a envolve
 * ("Estrutura do entregável", `TemplateDetail`). Por isso `herdadoDaForma`
 * não chega mais aqui: quem decide a herança é `abasDoEntregavel`, e ela
 * seguia só para acender esse chip.
 *
 * Legibilidade (usuário, 10/09, noite: "precisa ser mais claro o que é tab,
 * o que são componentes"): cada linha diz o que é pelo ícone E pela palavra.
 * A aba leva `PanelTop`, o prefixo "Aba ·" e a contagem à direita; o
 * componente leva `Blocks` e uma linha-guia à esquerda ligando ao pai; o
 * cabeçalho leva `Heading` e a palavra na frente. A Estrutura mora à esquerda
 * do documento, no detalhe do template (`TemplateDetail`), em 320px (usuário,
 * 15/09): antes ficava à direita, na largura do chat (470px). Por isso os
 * Disponíveis abrem para a direita, sobre o documento.
 *
 * As linhas são as mesmas na estrutura só de leitura dos outros templates
 * (`EstruturaDoTemplate`, abaixo): sem as ações, mas acendendo e levando ao
 * bloco do mesmo jeito.
 *
 * Mora também no bloco 4 do plano, `embutida` no card do documento, com as
 * mesmas ações: lá o topo é o nome do template, a linha do cabeçalho some e
 * não há rolagem própria, como na `EstruturaDoTemplate` embutida, porque
 * quem rola é o slide.
 *
 * Substitui as duas listas ("Escolhidos" e "Disponíveis") que o bloco 4 do
 * plano e o painel do canva mostravam: o usuário pediu o documento inteiro
 * na página, com a estrutura ao lado, em vez de uma lista de nomes com um
 * botão de prévia.
 */

export interface EstruturaProps {
  cabecalho: string | null;
  abas: readonly StudioDeliverableTab[];
  corpus: ModulosCorpus;
  /** Os componentes que o elenco alcança e ainda não estão no entregável,
      agrupados por quem os traz. */
  disponiveis: readonly ModuloDisponivel[];
  abaAtiva: string | null;
  /** O componente aceso, de qualquer um dos dois lados. */
  aceso: string | null;
  onAcender: (slug: string | null) => void;
  onAbrirAba: (value: string) => void;
  onIrParaModulo: (slug: string) => void;
  onRenomearAba: (value: string, label: string) => void;
  onAdicionarAba: (label: string) => string;
  onRemoverAba: (value: string) => void;
  onTirarModulo: (slug: string) => void;
  onEscolherModulo: (value: string, slug: string) => void;
  /** `antesDe` é o componente sobre o qual se soltou; sem ele, o fim da aba. */
  onMoverModulo: (slug: string, paraValue: string, antesDe?: string) => void;
  /** Tira vários de uma vez: o componente e quem depende dele (26/10). */
  onTirarModulos: (slugs: string[]) => void;
  /** Os escolhidos que requerem `slug`: quem sai junto quando ele sai. */
  dependentesDe: (slug: string) => string[];
  /** Os nomes das fases que alimentam o componente, para o item de Disponíveis. */
  fasesQueAlimentam: (slug: string) => string[];
  /** No card do bloco 4 do plano: sem rolagem própria e sem a linha do
      cabeçalho, com `titulo` no topo. */
  embutida?: boolean;
  /** O nome da estrutura, que encabeça a coluna. Só a embutida usa. */
  titulo?: string;
  /** Renomeia a estrutura pelo título (o bloco 4 em edição, 05/11). Ausente =
      o título só se lê. */
  onRenomearTitulo?: (nome: string) => void;
}

export function DeliverableStructure({
  cabecalho,
  abas,
  corpus,
  disponiveis,
  abaAtiva,
  aceso,
  onAcender,
  onAbrirAba,
  onIrParaModulo,
  onRenomearAba,
  onAdicionarAba,
  onRemoverAba,
  onTirarModulo,
  onEscolherModulo,
  onMoverModulo,
  onTirarModulos,
  dependentesDe,
  fasesQueAlimentam,
  embutida = false,
  titulo,
  onRenomearTitulo,
}: EstruturaProps) {
  /* A aba com o nome aberto para edição. Uma por vez. */
  const [editando, setEditando] = useState<string | null>(null);
  /* A aba que pediu confirmação para sair. */
  const [excluindo, setExcluindo] = useState<StudioDeliverableTab | null>(null);
  /* O componente que pediu confirmação para sair, com quem depende dele (26/10). */
  const [tirando, setTirando] = useState<{ slug: string; dependentes: string[] } | null>(null);
  /* O arrastar e soltar (26/10). O slug arrastado mora aqui, e não só no
     `dataTransfer`: o jsdom não o tem, e o gesto precisa ser testável. `alvo`
     é onde o mouse está: a aba (fim) ou um componente (antes dele). */
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<{ aba: string; antesDe?: string } | null>(null);
  const soltar = (aba: string, antesDe?: string) => {
    if (arrastando && arrastando !== antesDe) onMoverModulo(arrastando, aba, antesDe);
    setArrastando(null);
    setAlvo(null);
  };

  const nomeDe = (slug: string) => corpus.modulos[slug]?.nome ?? slug;
  const grupos = agruparPorQuemTraz(disponiveis);

  const adicionarAba = () => {
    const value = onAdicionarAba("Nova aba");
    setEditando(value);
  };

  /* Na biblioteca os botões da aba só aparecem no hover. Embutida, ela só
     existe com o `Editar` do bloco 4 ligado, e aí eles ficam sempre à vista:
     quem ligou a edição veio para usá-los. Os do componente ficam no hover
     nos dois lugares: são muitas linhas, e à vista viravam ruído. */
  const acaoDaAba = embutida
    ? undefined
    : "opacity-0 focus-visible:opacity-100 group-hover/aba:opacity-100";
  const acaoDoModulo = "opacity-0 focus-visible:opacity-100 group-hover/mod:opacity-100";

  const linhas = (
    <div className={cn("flex flex-col gap-1 px-2 pb-3", embutida ? "pt-1" : "pt-3")}>
      {cabecalho && !embutida && (
        <LinhaDoModulo
          slug={cabecalho}
          nome={nomeDe(cabecalho)}
          aceso={aceso === cabecalho}
          fixo
          onAcender={onAcender}
          onIr={onIrParaModulo}
        />
      )}

      {abas.map((aba) => {
        const slugs = aba.modulos.flatMap((m) => (Array.isArray(m) ? m : [m]));
        const alvoDaAba = alvo?.aba === aba.value && !alvo.antesDe;
        return (
          <section
            key={aba.value}
            aria-label={`Aba ${aba.label}`}
            className={cn(
              "flex flex-col gap-0.5 rounded-md pt-2 transition-colors",
              alvoDaAba && "bg-accent/10",
            )}
            onDragOver={(e) => {
              if (!arrastando) return;
              e.preventDefault();
              if (!alvoDaAba) setAlvo({ aba: aba.value });
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              setAlvo((a) => (a?.aba === aba.value ? null : a));
            }}
            onDrop={(e) => {
              e.preventDefault();
              soltar(aba.value);
            }}
          >
            <LinhaDaAba
              rotulo={aba.label}
              contagem={slugs.length}
              ativa={abaAtiva === aba.value}
              onAbrir={() => onAbrirAba(aba.value)}
              onRenomear={() => setEditando(aba.value)}
              editor={
                editando === aba.value ? (
                  <NomeDaAba
                    inicial={aba.label}
                    onGravar={(label) => {
                      if (label.trim()) onRenomearAba(aba.value, label.trim());
                      setEditando(null);
                    }}
                    onDesistir={() => setEditando(null)}
                  />
                ) : undefined
              }
              acoes={
                /* Dois botões na linha, e não um menu: o campo do nome
                   grava no `blur`, e o menu do Radix devolve o foco ao
                   gatilho ao fechar, o que fechava o campo antes de se
                   escrever uma letra. */
                <>
                  <IconButton
                    size="xs"
                    label={`Renomear a aba ${aba.label}`}
                    tooltip={false}
                    className={acaoDaAba}
                    onClick={() => setEditando(aba.value)}
                  >
                    <Pencil />
                  </IconButton>
                  <IconButton
                    size="xs"
                    label={`Excluir a aba ${aba.label}`}
                    tooltip={false}
                    className={acaoDaAba}
                    onClick={() => {
                      if (slugs.length === 0) onRemoverAba(aba.value);
                      else setExcluindo(aba);
                    }}
                  >
                    <Trash2 />
                  </IconButton>
                </>
              }
            />

            <RamoDaAba>
              {slugs.map((slug) => (
                <li
                  key={slug}
                  /* A linha inteira acende, com os botões dentro do realce,
                     como a da aba; e o mouse em qualquer ponto dela acende o
                     bloco no documento. Arrastável: é assim que se move. */
                  draggable
                  className={cn(
                    "group/mod flex h-9 cursor-grab items-center gap-1 rounded-md pr-1 transition-colors active:cursor-grabbing",
                    aceso === slug
                      ? "bg-accent/10 text-accent-foreground"
                      : "hover:bg-accent/10",
                    arrastando === slug && "opacity-50",
                    alvo?.antesDe === slug && "ring-1 ring-accent",
                  )}
                  onMouseEnter={() => onAcender(slug)}
                  onMouseLeave={() => onAcender(null)}
                  onDragStart={(e) => {
                    setArrastando(slug);
                    if (e.dataTransfer) {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", slug);
                    }
                  }}
                  onDragEnd={() => {
                    setArrastando(null);
                    setAlvo(null);
                  }}
                  onDragOver={(e) => {
                    if (!arrastando || arrastando === slug) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (alvo?.antesDe !== slug) setAlvo({ aba: aba.value, antesDe: slug });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    soltar(aba.value, slug);
                  }}
                >
                  <LinhaDoModulo
                    slug={slug}
                    nome={nomeDe(slug)}
                    aceso={aceso === slug}
                    onAcender={onAcender}
                    onIr={onIrParaModulo}
                    naLinha
                  />
                  <IconButton
                    size="xs"
                    label={`Tirar ${nomeDe(slug)}`}
                    tooltip={false}
                    className={acaoDoModulo}
                    onClick={() => {
                      const dependentes = dependentesDe(slug);
                      if (dependentes.length === 0) onTirarModulo(slug);
                      else setTirando({ slug, dependentes });
                    }}
                  >
                    <Trash2 />
                  </IconButton>
                </li>
              ))}
              {slugs.length === 0 && (
                <li className="px-2 py-1 text-caption text-muted-foreground">
                  Aba vazia · não aparece no entregável.
                </li>
              )}
              <li className="pt-1">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      size="xs"
                      variant="dashed"
                      className={cn("w-full justify-center gap-1.5", ALTURA_DA_LINHA_DE_COMANDO)}
                    >
                      <Plus className="size-3.5" />
                      Adicionar componente
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" side="right" className="w-80 p-0">
                    <Disponiveis
                      grupos={grupos}
                      vazio={disponiveis.length === 0}
                      fasesQueAlimentam={fasesQueAlimentam}
                      onEscolher={(slug) => onEscolherModulo(aba.value, slug)}
                    />
                  </PopoverContent>
                </Popover>
              </li>
            </RamoDaAba>
          </section>
        );
      })}

      <div className="pt-2">
        <Button size="xs" variant="outline" className="w-full" onClick={adicionarAba}>
          <Plus className="size-3.5" />
          Adicionar aba
        </Button>
      </div>
    </div>
  );

  return (
    <div className={cn("flex w-full flex-col", !embutida && "h-full min-h-0")}>
      {embutida ? (
        <>
          {titulo &&
            (onRenomearTitulo ? (
              <div className="px-3 pb-1 pt-2">
                <NomeRenomeavel nome={titulo} onRenomear={onRenomearTitulo}>
                  <p className="truncate text-caption font-medium text-foreground">{titulo}</p>
                </NomeRenomeavel>
              </div>
            ) : (
              <TituloDaEstrutura>{titulo}</TituloDaEstrutura>
            ))}
          {linhas}
        </>
      ) : (
        <ScrollArea className="min-h-0 flex-1">{linhas}</ScrollArea>
      )}

      <AlertDialog open={excluindo !== null} onOpenChange={(open) => !open && setExcluindo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir a aba {excluindo?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              {contagem(excluindo)} dela {excluindo && planos(excluindo).length === 1 ? "sai" : "saem"} do
              entregável. Dá para escolhê-los de novo em outra aba.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (excluindo) onRemoverAba(excluindo.value);
                setExcluindo(null);
              }}
            >
              Excluir aba
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Tirar um componente de que outros dependem (26/10): a pergunta nomeia quem sai
          junto, e a ação tira todos de uma vez. Sem dependentes não há pergunta. */}
      <AlertDialog open={tirando !== null} onOpenChange={(open) => !open && setTirando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tirar {tirando ? nomeDe(tirando.slug) : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              {tirando && listaDeNomes(tirando.dependentes.map(nomeDe))}{" "}
              {tirando && tirando.dependentes.length === 1
                ? "depende dele e sai junto."
                : "dependem dele e saem juntos."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (tirando) onTirarModulos([tirando.slug, ...tirando.dependentes]);
                setTirando(null);
              }}
            >
              Tirar {tirando ? tirando.dependentes.length + 1 : 0} componentes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** "A", "A e B", "A, B e C". */
function listaDeNomes(nomes: readonly string[]): string {
  if (nomes.length <= 1) return nomes[0] ?? "";
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

/**
 * A estrutura de um template, só para ler: as mesmas linhas da Estrutura
 * editável, sem as ações. Continua sendo o painel de camadas do documento ao
 * lado, e por isso as linhas acendem o bloco e levam até ele (usuário, 15/09:
 * pareciam botões e não respondiam ao mouse).
 *
 * Dois lugares, e o `embutida` é a diferença entre eles: na biblioteca da aba
 * Entregável ela é uma COLUNA de painel (o nome do template no topo, posto
 * pelo `TemplateDetail` desde 18/09, a frase
 * que manda usar o template para editar, e rolagem própria); no bloco 4 do
 * plano ela é EMBUTIDA no card do documento (2026-09-17), e aí muda três
 * coisas, todas pedido do usuário: o topo é o NOME DO TEMPLATE (`titulo`) em
 * vez da palavra "Estrutura", a linha do CABEÇALHO não aparece (ele é fixo, não
 * se escolhe, e o documento já o mostra) e não há rolagem própria, porque quem
 * rola é o slide. No plano ela só aparece onde não há quem grave (as fichas
 * só de leitura); o Workflows usa a `DeliverableStructure` embutida.
 */
export function EstruturaDoTemplate({
  layout,
  corpus,
  abaAtiva,
  aceso,
  onAcender,
  onAbrirAba,
  onIrParaModulo,
  embutida = false,
  titulo,
}: Pick<EstruturaProps, "corpus" | "abaAtiva" | "aceso" | "onAcender" | "onAbrirAba" | "onIrParaModulo"> & {
  layout: Layout;
  embutida?: boolean;
  /** O nome que encabeça a coluna. Só a embutida usa. */
  titulo?: string;
}) {
  const nomeDe = (slug: string) => corpus.modulos[slug]?.nome ?? slug;
  const linhas = (
    <div className={cn("flex flex-col gap-1 px-2 pb-3", embutida && "pt-1")}>
      {!embutida && (
        <LinhaDoModulo
          slug={layout.cabecalho}
          nome={nomeDe(layout.cabecalho)}
          aceso={aceso === layout.cabecalho}
          fixo
          onAcender={onAcender}
          onIr={onIrParaModulo}
        />
      )}
      {layout.abas.map((aba) => {
        const slugs = aba.modulos.flat();
        return (
          <section key={aba.value} aria-label={`Aba ${aba.label}`} className="flex flex-col gap-0.5 pt-2">
            <LinhaDaAba
              rotulo={aba.label}
              contagem={slugs.length}
              ativa={abaAtiva === aba.value}
              onAbrir={() => onAbrirAba(aba.value)}
            />
            <RamoDaAba>
              {slugs.map((slug) => (
                <li key={slug} className="flex">
                  <LinhaDoModulo
                    slug={slug}
                    nome={nomeDe(slug)}
                    aceso={aceso === slug}
                    onAcender={onAcender}
                    onIr={onIrParaModulo}
                  />
                </li>
              ))}
            </RamoDaAba>
          </section>
        );
      })}
    </div>
  );

  if (embutida)
    return (
      <div className="flex w-full flex-col">
        {titulo && <TituloDaEstrutura>{titulo}</TituloDaEstrutura>}
        {linhas}
      </div>
    );

  /* Sem título próprio desde 18/09: o nome do template encabeça a coluna,
     posto pelo `TemplateDetail`, e "Estrutura · do template" repetia o que a
     coluna já é. A linha "Use este template neste squad para editar a
     estrutura." saiu em 26/10: o nome se renomeia em toda estrutura, e o
     "Usar neste squad" já está na trilha. */
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <ScrollArea className="min-h-0 flex-1">{linhas}</ScrollArea>
    </div>
  );
}

/** O nome do template no topo da Estrutura embutida, a editável e a só de
    leitura. */
function TituloDaEstrutura({ children }: { children: ReactNode }) {
  return <p className="truncate px-3 pb-1 pt-3 text-caption font-medium text-foreground">{children}</p>;
}

/** O nome da estrutura que se renomeia: a linha acende no hover com o lápis
    "Renomear a estrutura", e o duplo clique também abre o campo "Nome da
    estrutura" (Enter ou sair grava, Esc desiste, em branco volta ao genérico).
    Nasceu no topo da ficha da biblioteca (26/10) e desde 05/11 serve também ao
    bloco 4 do plano em edição, onde o nome não se trocava. `children` é o nome
    como cada lugar o mostra. */
export function NomeRenomeavel({
  nome,
  onRenomear,
  children,
}: {
  nome: string;
  onRenomear: (nome: string) => void;
  children: ReactNode;
}) {
  const [renomeando, setRenomeando] = useState(false);
  if (renomeando) {
    return (
      <div className="flex h-9 w-full items-center">
        <NomeDaAba
          inicial={nome}
          rotulo="Nome da estrutura"
          onGravar={(novo) => {
            if (novo.trim() !== nome) onRenomear(novo.trim());
            setRenomeando(false);
          }}
          onDesistir={() => setRenomeando(false)}
        />
      </div>
    );
  }
  return (
    <div
      onDoubleClick={() => setRenomeando(true)}
      className="group/titulo -mx-2 flex h-9 w-[calc(100%+1rem)] items-center gap-1 rounded-md pl-2 pr-1 transition-colors hover:bg-accent/10"
    >
      <div className="min-w-0 flex-1">{children}</div>
      <IconButton
        size="xs"
        label="Renomear a estrutura"
        tooltip={false}
        className="opacity-0 focus-visible:opacity-100 group-hover/titulo:opacity-100"
        onClick={() => setRenomeando(true)}
      >
        <Pencil />
      </IconButton>
    </div>
  );
}

/** A linha da aba, a mesma nas duas estruturas: clicar abre a aba no
    documento, e a linha inteira responde ao mouse. `editor` troca o rótulo
    pelo campo do nome; `acoes` são os botões que só a editável tem, e
    aparecem no hover (`group/aba`). */
function LinhaDaAba({
  rotulo,
  contagem,
  ativa,
  onAbrir,
  onRenomear,
  editor,
  acoes,
}: {
  rotulo: string;
  contagem: number;
  ativa: boolean;
  onAbrir: () => void;
  /** Duplo clique no rótulo. */
  onRenomear?: () => void;
  editor?: ReactNode;
  acoes?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "group/aba flex h-9 items-center gap-1.5 rounded-md pl-3 pr-1 transition-colors",
        ativa ? "bg-accent/10 text-accent-foreground" : "text-foreground hover:bg-accent/10",
      )}
    >
      <PanelTop className="size-3.5 shrink-0 text-muted-foreground" />
      {editor ?? (
        <button
          type="button"
          className="flex min-w-0 flex-1 items-baseline gap-1.5 truncate text-left text-caption font-medium"
          aria-current={ativa ? "true" : undefined}
          onClick={onAbrir}
          onDoubleClick={onRenomear}
        >
          <span className="shrink-0 font-normal text-muted-foreground">Aba ·</span>
          <span className="truncate">{rotulo}</span>
        </button>
      )}
      <span className="shrink-0 px-1 text-tiny tabular-nums text-muted-foreground">{contagem}</span>
      {acoes}
    </div>
  );
}

/** Os componentes da aba: a linha-guia à esquerda diz que são DA aba acima,
    sem precisar de recuo maior. */
function RamoDaAba({ children }: { children: ReactNode }) {
  return <ul className="ml-[15px] flex flex-col gap-0.5 border-l border-border pl-2">{children}</ul>;
}

function planos(aba: StudioDeliverableTab): string[] {
  return aba.modulos.flatMap((m) => (Array.isArray(m) ? m : [m]));
}

function contagem(aba: StudioDeliverableTab | null): string {
  const n = aba ? planos(aba).length : 0;
  return n === 1 ? "O componente" : `Os ${n} componentes`;
}

/** Uma linha de componente: o nome, que acende de um lado e do outro, e leva
    ao bloco no documento. `fixo` é o cabeçalho, sem ações. */
/**
 * A linha de um componente na coluna. Exportada desde 2026-09-17 para o segundo
 * nível da aba Componentes (`DeliverableLibrary`) usar a MESMA linha desta
 * árvore, a pedido do usuário ("eu queria os mesmos styles do sidebar
 * secundario de template"): as duas colunas da vista Entregável são a mesma
 * coisa vista de dois lados, e duas linhas parecidas mas diferentes eram o
 * defeito.
 *
 * `onAcender` é opcional: a Estrutura acende o bloco do documento ao lado, e
 * quem não tem documento para acender fica com o hover do CSS. `selecionado`
 * é o realce de "esta é a que está aberta à direita" (a Estrutura não usa: lá
 * quem acende é a linha da aba).
 */
export function LinhaDoModulo({
  slug,
  nome,
  aceso,
  fixo = false,
  selecionado = false,
  onAcender,
  onIr,
  naLinha = false,
}: {
  slug: string;
  nome: string;
  aceso: boolean;
  fixo?: boolean;
  selecionado?: boolean;
  onAcender?: (slug: string | null) => void;
  onIr: (slug: string) => void;
  /** Dentro de uma linha com botões (a Estrutura editável): quem acende e
      responde ao mouse é a linha, e o botão só leva o nome. */
  naLinha?: boolean;
}) {
  return (
    <button
      type="button"
      data-modulo={slug}
      aria-current={selecionado ? "true" : undefined}
      className={cn(
        /* `h-9 px-3` desde 17/09 (usuário, com print da linha do cabeçalho):
           em `h-8 px-2` o texto ficava colado na borda do realce. A linha da
           aba tem a mesma medida, para os ícones dos dois níveis continuarem
           alinhados entre si. O `min-h-9` é para a linha do headline, que é
           filha direta da coluna flex: ali o `flex-1` vira `flex-basis: 0`,
           que vence o `h-9`, e a linha encolhia ao texto (usuário, 18/09,
           "corrija as paddings superiores e inferiores"). */
        "flex h-9 min-h-9 min-w-0 flex-1 items-center rounded-md px-3 text-left text-caption transition-colors",
        naLinha
          ? "text-inherit"
          : aceso
            ? "bg-accent/10 text-accent-foreground"
            : "text-foreground hover:bg-accent/10",
        fixo && "font-medium",
        selecionado && "bg-accent/10 text-accent-foreground",
      )}
      onMouseEnter={naLinha ? undefined : () => onAcender?.(slug)}
      onMouseLeave={naLinha ? undefined : () => onAcender?.(null)}
      onFocus={() => onAcender?.(slug)}
      onBlur={() => onAcender?.(null)}
      onClick={() => onIr(slug)}
    >
      {fixo ? (
        <Heading className="mr-1.5 size-3.5 shrink-0 text-muted-foreground" />
      ) : (
        <Blocks className="mr-1.5 size-3.5 shrink-0 text-muted-foreground" />
      )}
      {fixo && <span className="mr-1.5 shrink-0 font-normal text-muted-foreground">Headline ·</span>}
      <span className="truncate">{nome}</span>
    </button>
  );
}

/** O campo do nome da aba, aberto no lugar do rótulo. O nome da estrutura, no
    topo da coluna, usa o mesmo campo (`TemplateDetail`, 26/10). */
export function NomeDaAba({
  inicial,
  onGravar,
  onDesistir,
  rotulo = "Nome da aba",
}: {
  inicial: string;
  onGravar: (label: string) => void;
  onDesistir: () => void;
  /** O nome acessível do campo. */
  rotulo?: string;
}) {
  const [valor, setValor] = useState(inicial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const teclas = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") onGravar(valor);
    if (e.key === "Escape") onDesistir();
  };
  return (
    <Input
      ref={ref}
      aria-label={rotulo}
      value={valor}
      onChange={(e) => setValor(e.target.value)}
      onKeyDown={teclas}
      onBlur={() => onGravar(valor)}
      className="h-7 flex-1 text-caption"
    />
  );
}

/** Os componentes que ainda não estão no entregável, agrupados por quem traz. */
function Disponiveis({
  grupos,
  vazio,
  fasesQueAlimentam,
  onEscolher,
}: {
  grupos: ReturnType<typeof agruparPorQuemTraz>;
  vazio: boolean;
  fasesQueAlimentam: (slug: string) => string[];
  onEscolher: (slug: string) => void;
}) {
  if (grupos.length === 0) {
    return (
      <p className="p-3 text-caption text-muted-foreground">
        {vazio
          ? "Nenhum componente disponível. Escale agentes cujos métodos preencham componentes."
          : "Tudo o que o elenco alcança já está no entregável."}
      </p>
    );
  }
  /* O teto mora na viewport, não na raiz: a viewport do DS é `size-full`, e 100% de uma
     raiz só com `max-height` não resolve, então a lista longa vazava do menu por cima da
     prévia. Também não passa da altura que o popover tem na tela. */
  return (
    <ScrollArea className="[&>[data-radix-scroll-area-viewport]]:max-h-[min(20rem,var(--radix-popover-content-available-height))]">
      <div className="flex flex-col gap-3 p-2">
        {grupos.map((g) => (
          <div key={g.chave} className="flex flex-col gap-1">
            <p className="px-2 text-tiny text-muted-foreground">{g.rotulo}</p>
            <ul className="flex flex-col gap-0.5">
              {g.itens.map((d) => (
                <li key={d.modulo.slug}>
                  <button
                    type="button"
                    className="flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-accent/10"
                    onClick={() => onEscolher(d.modulo.slug)}
                  >
                    <span className="flex w-full items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-caption text-foreground">
                        {d.modulo.nome}
                      </span>
                      {d.trazidoPor[0]?.metodos.slice(0, 1).map((m) => (
                        <Chip key={m} variant="muted" size="xs">
                          {m}
                        </Chip>
                      ))}
                    </span>
                    {d.modulo.descricao && (
                      <span className="line-clamp-2 text-tiny text-muted-foreground">
                        {d.modulo.descricao}
                      </span>
                    )}
                    <FaseQueAlimenta fases={fasesQueAlimentam(d.modulo.slug)} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </ScrollArea>
  );
}

/** Qual fase alimenta o componente (26/10): quem adiciona um componente que nenhuma
    fase alimenta vai vê-lo gerado da síntese inteira, sem foco. A revisão já avisa;
    aqui o aviso vem antes do clique. */
function FaseQueAlimenta({ fases }: { fases: readonly string[] }) {
  return (
    <span className={cn("text-tiny", fases.length === 0 ? "text-warning" : "text-muted-foreground")}>
      {textoDaFaseQueAlimenta(fases)}
    </span>
  );
}

/** O texto do item de Disponíveis, concordando em número com as fases. */
export function textoDaFaseQueAlimenta(fases: readonly string[]): string {
  if (fases.length === 0) return "Nenhuma fase alimenta";
  return `Alimentado ${fases.length === 1 ? "pela fase" : "pelas fases"} ${listaDeNomes(fases)}`;
}

/** Os disponíveis agrupados por quem os traz: um grupo por agente, na ordem
    em que aparecem, e um último para o que vem da síntese e do sistema. Um
    componente que dois agentes trazem entra no grupo do primeiro. (Veio da
    `DeliverableSection` de 07/09, que esta barra substituiu.) */
export function agruparPorQuemTraz(itens: readonly ModuloDisponivel[]) {
  const grupos = new Map<string, { chave: string; rotulo: string; itens: ModuloDisponivel[] }>();
  for (const d of itens) {
    const primeiro = d.trazidoPor[0];
    const chave = primeiro ? primeiro.agentSlug : "forma";
    const rotulo = primeiro ? `Trazidos por ${primeiro.agentName}` : "Da síntese e do sistema";
    const g = grupos.get(chave) ?? { chave, rotulo, itens: [] };
    g.itens.push(d);
    grupos.set(chave, g);
  }
  const lista = [...grupos.values()];
  return [...lista.filter((g) => g.chave !== "forma"), ...lista.filter((g) => g.chave === "forma")];
}
