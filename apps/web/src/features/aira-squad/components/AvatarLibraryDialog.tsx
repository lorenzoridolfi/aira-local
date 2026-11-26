import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from "@/components/shared/responsive-modal";
import { cn } from "@/lib/utils";
import { LibrarySectionHeader } from "../library/LibrarySectionHeader";
import { AVATAR_LIBRARY, corpoDoAvatar, type AvatarDaBiblioteca } from "../lib/expert-avatar";

type Uso = "livre" | "em-uso" | "todos";
type Genero = "todos" | AvatarDaBiblioteca["sexo"];
type Vista = "avatar" | "corpo";

const USOS: { id: Uso; rotulo: string }[] = [
  { id: "livre", rotulo: "Livre" },
  { id: "em-uso", rotulo: "Em uso" },
  { id: "todos", rotulo: "Todos" },
];

/* O valor é o próprio `sexo` do avatar, não um id paralelo: o filtro compara
   direto, sem tabela de tradução no meio. */
const GENEROS: { id: Genero; rotulo: string }[] = [
  { id: "todos", rotulo: "Todos" },
  { id: "Feminino", rotulo: "Feminino" },
  { id: "Masculino", rotulo: "Masculino" },
];

const VISTAS: { id: Vista; rotulo: string }[] = [
  { id: "avatar", rotulo: "Avatar" },
  { id: "corpo", rotulo: "Corpo" },
];

/** O vazio quando só o uso recorta: ele nomeia o recorte que esvaziou. Com
    gênero ou busca em cima, a frase seria uma lista de condições, e quem lê
    quer o caminho de volta, que é o botão. */
const VAZIO: Record<Uso, string> = {
  livre: "Nenhum avatar livre.",
  "em-uso": "Nenhum avatar em uso.",
  todos: "Nenhum avatar na biblioteca.",
};

/* Referência estável para "ninguém usa nada": um `new Set()` no parâmetro
   seria outro a cada render e refaria o filtro sempre. */
const SEM_USO: ReadonlySet<string> = new Set<string>();

/** A altura do `LibrarySectionHeader` (48px): o topo da coluna e o do painel
    alinham, como nas bibliotecas. */
const ALTURA_DO_HEADER = "h-12";

/* Busca sem caixa e sem acento: "analise" acha "Análise". Mesmo preparo do
   slug de método (`PickMethodDialog`). */
const normalizar = (texto: string) =>
  texto
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/**
 * A biblioteca de avatares prontos, aberta pela imagem da ficha do agente em
 * edição (usuário, 16/09). Mesma anatomia do `SquadExplorerModal`: a coluna de
 * 240px à esquerda com a contagem no topo, o painel com o cabeçalho e o X, e o
 * rodapé de ações. O acervo é o manifesto (`AVATAR_LIBRARY`), uma arte por agente.
 *
 * **Todas as escolhas moram na COLUNA** (usuário, 17/09), um grupo rotulado por
 * eixo, nas mesmas abas ghost: `Uso` (`Livre · Em uso · Todos`, abrindo em
 * Livre, porque a regra do acervo é "expert novo, cara nova" e reusar uma cara
 * é a exceção), `Gênero` (`Todos · Feminino · Masculino`, pelo `sexo` da arte)
 * e `Vista` (`Avatar · Corpo`). Até 16/09 a vista morava no `SectionTabs`, a
 * barra de RECORTE das bibliotecas, e era a única no cabeçalho: duas barras de
 * aba parecidas fazendo coisas diferentes, e nenhuma delas com lugar para o
 * eixo seguinte. O cabeçalho ficou com o título e a busca por nome.
 *
 * Em uso é a arte que tem dono no manifesto (`agenteId`), a de algum agente da
 * lista (`emUso`) ou a da própria ficha. Até 05/10 só contavam os da lista, e a
 * arte de um expert que só existe na vitrine aparecia como Livre.
 * A arte de OUTRO agente aparece, com o selo, mas não se escolhe: cada arte tem
 * um agente só, e quem precisa de cara nova pede arte nova.
 *
 * A escolha só vale no "Usar avatar": fechar ou cancelar não muda a ficha. E a
 * ficha só grava no Salvar dela, como qualquer outro campo em edição.
 */
export function AvatarLibraryDialog({
  open,
  onOpenChange,
  atual,
  agenteId,
  emUso = SEM_USO,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** O avatar que a ficha mostra agora (selo "Atual"). */
  atual?: string;
  /** O agente da ficha: a arte que o manifesto dá a ele continua escolhível. */
  agenteId?: string;
  /** Os `avatarUrl` que algum agente da lista usa. */
  emUso?: ReadonlySet<string>;
  onPick: (avatar: AvatarDaBiblioteca) => void;
}) {
  const [uso, setUso] = useState<Uso>("livre");
  const [genero, setGenero] = useState<Genero>("todos");
  const [busca, setBusca] = useState("");
  const [vista, setVista] = useState<Vista>("avatar");
  const [escolhido, setEscolhido] = useState<string | undefined>(atual);

  /* Reabrir começa do avatar da ficha e dos filtros de entrada, não da busca
     nem do recorte abandonados. A vista não zera: é preferência de leitura,
     não recorte do acervo. */
  useEffect(() => {
    if (open) {
      setEscolhido(atual);
      setUso("livre");
      setGenero("todos");
      setBusca("");
    }
  }, [open, atual]);

  /* A arte é de OUTRO agente quando um da lista a usa ou quando o manifesto a dá
     a alguém que não é o desta ficha. Uma arte, um agente (05/10): essa aparece
     em Em uso e Todos, mas não se escolhe. A atual da ficha nunca é "de outro". */
  const deOutroAgente = useCallback(
    (a: AvatarDaBiblioteca) =>
      a.avatarUrl !== atual &&
      (emUso.has(a.avatarUrl) || (a.agenteId !== undefined && a.agenteId !== agenteId)),
    [atual, agenteId, emUso],
  );

  /* O avatar da própria ficha conta como em uso: é a cara deste agente. */
  const avatares = useMemo(() => {
    const termo = normalizar(busca);
    const usado = (a: AvatarDaBiblioteca) => a.avatarUrl === atual || deOutroAgente(a);
    return AVATAR_LIBRARY.filter(
      (a) =>
        (uso === "todos" || (uso === "livre" ? !usado(a) : usado(a))) &&
        (genero === "todos" || a.sexo === genero) &&
        (termo === "" || normalizar(a.nome).includes(termo)),
    );
  }, [uso, genero, busca, deOutroAgente, atual]);

  const podeUsar = escolhido !== undefined && escolhido !== atual;
  /* O escolhido como arte da biblioteca, para a prévia da coluna. O avatar
     atual da ficha pode não ser dela (o DiceBear de um agente sem arte): aí
     não há o que mostrar. */
  const arteEscolhida = AVATAR_LIBRARY.find((a) => a.avatarUrl === escolhido);
  const filtrando = uso !== "todos" || genero !== "todos" || busca !== "";

  /* A contagem só vira fração quando há recorte: "57 de 57" seria ruído. */
  const contagem =
    avatares.length === AVATAR_LIBRARY.length
      ? `${AVATAR_LIBRARY.length} avatares`
      : `${avatares.length} de ${AVATAR_LIBRARY.length} avatares`;

  const limpar = () => {
    setUso("todos");
    setGenero("todos");
    setBusca("");
  };

  const usar = () => {
    const avatar = AVATAR_LIBRARY.find((a) => a.avatarUrl === escolhido);
    if (!podeUsar || !avatar) return;
    onPick(avatar);
    onOpenChange(false);
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} mobileDirection="right">
      <ResponsiveDialogContent
        /* A janela é MAIOR que a dos outros modais (usuário, 17/09): quem
           escolhe uma cara compara várias, e a rolagem mostrava pouco mais de
           uma fileira de corpos. A medida vive aqui, no `className` deste
           diálogo: o `DialogContent` do DS não declara altura nenhuma, então
           nada disto vaza para quem herda o componente. */
        className="flex h-[88vh] max-h-[880px] max-w-[1000px] gap-0 overflow-hidden p-0 sm:max-w-[1000px]"
        mobileClassName="!w-full !max-w-none sm:!max-w-none !flex-row gap-0 p-0 overflow-hidden"
        /* O Radix foca o primeiro focável, e o tooltip do DS abre no foco: o
           mesmo motivo do `SquadExplorerModal`. */
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <aside
          aria-label="Filtros e vista dos avatares"
          className="hidden w-[240px] shrink-0 flex-col overflow-hidden border-r border-border sm:flex"
        >
          {/* Vazio de propósito: a contagem subiu para o lado do título
              (17/09), e esta faixa é o que mantém o primeiro grupo no mesmo y
              em que a grade começa. */}
          <div className={cn("shrink-0", ALTURA_DO_HEADER)} />
          {/* Os três eixos na mesma pele (usuário, 17/09): abas ghost, sem
              borda em repouso. A vista fecha a lista porque não recorta nada,
              e é a única que sobrevive a fechar o diálogo. */}
          <div className="flex flex-col gap-4 px-3">
            <GrupoDaColuna<Uso> rotulo="Uso" opcoes={USOS} value={uso} onChange={setUso} />
            <GrupoDaColuna<Genero>
              rotulo="Gênero"
              opcoes={GENEROS}
              value={genero}
              onChange={setGenero}
            />
            <GrupoDaColuna<Vista>
              rotulo="Vista"
              opcoes={VISTAS}
              value={vista}
              onChange={setVista}
            />
          </div>
          {/* A prévia mostra a OUTRA vista do escolhido: na
              grade de rostos, o corpo inteiro; na de corpos, o rosto. É o que
              a grade não deixa ver sem trocar de vista e perder a fileira. */}
          {arteEscolhida && (
            <div className="flex min-h-0 flex-1 items-center justify-center px-6 py-6">
              {vista === "avatar" ? (
                <img
                  src={corpoDoAvatar(arteEscolhida.avatarUrl)}
                  alt={arteEscolhida.nome}
                  className="max-h-full w-auto max-w-full object-contain"
                />
              ) : (
                <span className="flex size-40 shrink-0 overflow-hidden rounded-full bg-muted">
                  <img src={arteEscolhida.avatarUrl} alt={arteEscolhida.nome} className="size-full object-cover" />
                </span>
              )}
            </div>
          )}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* O cabeçalho das bibliotecas com o TÍTULO na zona da esquerda
              (usuário, 17/09): as escolhas todas desceram para a coluna, e a
              linha ficou com o nome do diálogo e a busca. O título é visível e
              é também o nome acessível, então aparece uma vez só. */}
          <LibrarySectionHeader
            /* `border-b-0`: num modal a linha corta o cabeçalho do que ele
               nomeia sem separar seção nenhuma (usuário, 17/09). `pr-12`: o X
               do `DialogContent` é absoluto em `top-4 right-4` e ocupa até 40px
               da borda; sem esta folga a lupa nasce debaixo dele. */
            className="border-b-0 pr-12"
            search={{
              label: "Buscar avatar",
              placeholder: "Buscar por nome",
              value: busca,
              onChange: setBusca,
            }}
          >
            {/* A contagem ao LADO do título (usuário, 17/09): ela diz quanto
                do acervo a coluna deixou passar, e no topo da coluna estava
                longe da grade que ela conta. `items-end` alinha a base das
                duas linhas, que têm tamanhos diferentes. */}
            <div className="mb-2 flex min-w-0 items-end gap-2">
              <ResponsiveDialogTitle>Defina o novo avatar</ResponsiveDialogTitle>
              <span className="text-caption tabular-nums text-muted-foreground">{contagem}</span>
            </div>
          </LibrarySectionHeader>

          <ScrollArea className="min-h-0 flex-1">
            {avatares.length === 0 ? (
              /* O vazio devolve o caminho: com três torneiras (uso, gênero,
                 busca), dizer só que não há nada faz o acervo parecer pobre. */
              <div className="flex flex-col items-center gap-3 px-6 py-8">
                <p className="text-center text-small text-muted-foreground">
                  {genero === "todos" && busca === "" ? VAZIO[uso] : "Nenhum avatar com esses filtros."}
                </p>
                {filtrando && (
                  <Button variant="outline" size="sm" onClick={limpar}>
                    Limpar filtros
                  </Button>
                )}
              </div>
            ) : (
              <div
                role="radiogroup"
                aria-label="Avatares"
                className={cn(
                  "grid gap-3 px-6 pb-6 pt-4",
                  vista === "avatar"
                    ? "grid-cols-[repeat(auto-fill,minmax(120px,1fr))]"
                    : "grid-cols-[repeat(auto-fill,minmax(150px,1fr))]",
                )}
              >
                {avatares.map((a) => {
                  const marcado = escolhido === a.avatarUrl;
                  const deOutro = deOutroAgente(a);
                  return (
                    <button
                      key={a.avatarUrl}
                      type="button"
                      role="radio"
                      aria-checked={marcado}
                      aria-label={a.nome}
                      disabled={deOutro}
                      onClick={() => setEscolhido(a.avatarUrl)}
                      /* Borda TRANSPARENTE em repouso (usuário, 17/09): com
                         `border-border` a grade virava uma malha de caixas em
                         volta de figuras que já se separam pelo espaço. A
                         borda continua no layout, então acender no hover ou na
                         escolha não desloca nada. */
                      className={cn(
                        "relative flex flex-col items-center gap-2 rounded-lg border p-3 text-center outline-none transition-colors",
                        "focus-visible:ring-2 focus-visible:ring-ring/50",
                        deOutro
                          ? "cursor-not-allowed opacity-50"
                          : "hover:border-primary/50 hover:bg-accent/10",
                        marcado ? "border-primary bg-accent/10" : "border-transparent",
                      )}
                    >
                      {a.avatarUrl === atual ? (
                        <Badge variant="default" size="2xs" className="absolute right-2 top-2">
                          Atual
                        </Badge>
                      ) : (
                        uso === "todos" &&
                        deOutro && (
                          <Badge variant="default" size="2xs" className="absolute right-2 top-2">
                            Em uso
                          </Badge>
                        )
                      )}
                      {vista === "avatar" ? (
                        /* A arte preenche o círculo: com a
                           imagem de 56px num círculo de 64px, o fundo pastel
                           dela virava um quadrado dentro de um anel cinza. */
                        <span className="flex size-16 overflow-hidden rounded-full bg-muted">
                          <img src={a.avatarUrl} alt="" className="size-full object-cover" loading="lazy" />
                        </span>
                      ) : (
                        /* O corpo é 268×660 e transparente: a moldura fixa a
                           proporção da folha de contato do acervo, e o
                           `object-contain` mantém a figura inteira. */
                        <span className="flex aspect-[268/440] w-full items-center justify-center overflow-hidden">
                          <img src={corpoDoAvatar(a.avatarUrl)} alt="" className="h-full w-auto object-contain" loading="lazy" />
                        </span>
                      )}
                      <span className="line-clamp-2 text-caption text-foreground">{a.nome}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </ScrollArea>

          {/* Sem linha acima (17/09), como no cabeçalho: os botões no canto já
              se leem como rodapé, e a régua fechava o modal em faixas. */}
          <div className="flex shrink-0 items-center justify-end gap-2 px-6 py-3">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button size="sm" aria-disabled={!podeUsar} onClick={usar}>
              Usar avatar
            </Button>
          </div>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

/**
 * Um eixo da coluna: o rótulo dele e as opções em abas ghost, sem borda em
 * repouso (usuário, 17/09).
 *
 * É um componente e não markup repetido porque os três eixos chegaram no mesmo
 * dia, e é a razão de a coluna existir: cada eixo novo é uma chamada, não uma
 * barra disputando o cabeçalho. O `px-2` do rótulo é o padding do `TabsTrigger`
 * ghost `xs`, e alinha o rótulo com os nomes das opções.
 */
function GrupoDaColuna<T extends string>({
  rotulo,
  opcoes,
  value,
  onChange,
}: {
  rotulo: string;
  opcoes: ReadonlyArray<{ id: T; rotulo: string }>;
  value: T;
  onChange: (valor: T) => void;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="px-2 text-caption font-medium text-foreground">{rotulo}</span>
      <Tabs value={value} onValueChange={(v) => onChange(v as T)}>
        <TabsList variant="ghost" size="xs" aria-label={rotulo}>
          {opcoes.map((opcao) => (
            <TabsTrigger key={opcao.id} value={opcao.id}>
              {opcao.rotulo}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}
