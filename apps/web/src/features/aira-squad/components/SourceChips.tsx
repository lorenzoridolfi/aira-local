/**
 * SourceChips — a procedência de um trecho, como chip inline no fim dele.
 *
 * Por que existe (2026-08-10): a síntese preserva `[fonte: dossie/arquivo.md]`
 * no `deliverable_data` — é a trilha de grounding do quality-gate —, mas o
 * render tira a tag da prosa, porque caminho interno no meio do texto tem cara
 * de debug. Sem consumidor, o leitor não via em que o time se apoiou.
 *
 * Refeito em 2026-08-12, com a leitura do Edu sobre o desenho anterior:
 *  · O chip é ÍCONE, não nome. O nome inteiro do documento ("Renovação e
 *    portabilidade de apólices no momento do vencimento, researcher") ocupava a
 *    largura de uma linha e empurrava o texto para longe; uma lista deles ao pé
 *    da página lia como despejo de debug. Ícone + contagem quando é mais de um.
 *  · O chip vive NO TEXTO, ao lado da frase que ele sustenta — não numa seção
 *    "Fontes consultadas" no fim. Procedência longe da afirmação não é
 *    procedência, é apêndice: obriga a decorar a frase e ir procurar.
 *  · Clicar abre POPOVER, não painel lateral. Abrir a slice inteira do dossiê
 *    (um documento de dezenas de milhares de caracteres) cobria o entregável
 *    para responder uma pergunta pequena — "de onde saiu isto?". O popover
 *    responde no lugar: o nome da fonte, o caminho e a abertura do documento.
 *  · Só documento vira chip (ver `refsDoTexto`): citação de registro da sessão
 *    não tem o que abrir.
 *
 * O trecho é a ABERTURA da slice, e o rótulo diz isso ("Início do documento") —
 * o motor não guarda casamento entre a afirmação e o parágrafo que a sustenta
 * (`verificacao.claims` guarda a afirmação, não a passagem). Mostrar a abertura
 * rotulada é honesto; escolher um parágrafo "parecido" por semelhança de texto
 * seria inventar uma precisão que o dado não tem.
 */

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { FileText, Loader2 } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@aira/ui/components/popover";
import { cn } from "@aira/ui/lib/utils";

import { useAuth } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";

import { getKnowledgeSlice, type ReadoutFonte } from "../lib/squad-engine";
import { DocumentoDoClienteContext } from "../lib/documentos-do-cliente";
import { AnexoDaSessaoContext, eRefDeAnexo } from "../lib/anexos-da-sessao";
import { useReadoutPrint } from "./readout-print-context";

/** O que o popover mostra para UMA fonte: carregando, o trecho, ou o motivo de
    não ter. Uma entrada por ref — o popover de um chip com N fontes empilha N. */
type Trecho =
  | { estado: "carregando" }
  | { estado: "pronto"; titulo: string; texto: string }
  | { estado: "ausente" }
  /** `cliente/…`: o documento saiu da pasta do cliente, ou a pasta não pôde ser lida. */
  | { estado: "ausente-do-cliente"; motivo: "saiu" | "falhou" }
  /** `anexos/…`: o anexo da sessão. `texto` nulo quando o arquivo não está neste
      navegador (a sessão aberta do histórico só traz o nome). */
  | { estado: "anexo"; texto: string | null };

/** Primeiro parágrafo de prosa da slice: pula frontmatter, título e tabela, que
    não dizem nada fora de contexto. Corta em ~320 chars sem partir palavra. */
function abertura(markdown: string): string {
  const corpo = markdown.replace(/^---[\s\S]*?---/, "");
  for (const bloco of corpo.split(/\n{2,}/)) {
    const p = bloco.trim();
    if (!p || p.startsWith("#") || p.startsWith("|") || p.startsWith("<!--")) continue;
    if (p.startsWith("sources:") || p.startsWith("- ") || p.startsWith("* ")) continue;
    if (p.length <= 320) return p;
    const corte = p.slice(0, 320);
    return `${corte.slice(0, corte.lastIndexOf(" "))}…`;
  }
  return "";
}

/** O inventário de fontes do entregável, disponível a qualquer bloco de texto
    sem atravessar dez níveis de props. É só uma tabela ref → rótulo: fora de um
    entregável a lista é vazia e o chip cai no nome do arquivo. */
const FontesContext = createContext<ReadoutFonte[]>([]);

export function FontesProvider({
  fontes,
  children,
}: {
  fontes?: ReadoutFonte[];
  children: ReactNode;
}) {
  return <FontesContext.Provider value={fontes ?? []}>{children}</FontesContext.Provider>;
}

interface SourceChipsProps {
  /** As refs (`dossie/arquivo.md`) citadas pelo trecho — de `refsDoTexto`. */
  refs: string[];
  /** Sobrescreve o inventário do contexto (testes e previews). */
  fontes?: ReadoutFonte[];
  className?: string;
}

export function SourceChips({ refs, fontes, className }: SourceChipsProps) {
  const print = useReadoutPrint();

  /* No papel o chip não existe: ele é um botão que abre um popover, e nenhuma
     das duas coisas sobrevive à impressão — sobraria um ícone morto no meio da
     frase. A procedência da superfície IMPRESSA é a numeração da macro
     `sources` do template do motor, que é a forma que funciona sem clique.

     ⚠ O corte vem ANTES do chip por um segundo motivo: o chip lê o token e o
     tenant (`useAuth`/`useTenant`), e o `printDeliverable` monta o entregável
     num root à parte, FORA do `AuthProvider` e do `TenantProvider` — os dois
     hooks levantariam lá e derrubariam a impressão. */
  if (refs.length === 0 || print) return null;
  return <SourceChip refs={refs} fontes={fontes} className={className} />;
}

function SourceChip({ refs, fontes: fontesProp, className }: SourceChipsProps) {
  const doContexto = useContext(FontesContext);
  const fontes = fontesProp ?? doContexto;
  /* A rota do v4 exige JWT e lê a slice no acervo do tenant do principal: o chip
     busca como as outras chamadas da feature, com o token da sessão e o cliente
     selecionado. Sem o token, toda fonte aparecia como "não encontrada". */
  const { accessToken } = useAuth();
  const { currentTenantId } = useTenant();
  const print = useReadoutPrint();
  const abrirDoCliente = useContext(DocumentoDoClienteContext);
  const anexoDaRef = useContext(AnexoDaSessaoContext);
  const [trechos, setTrechos] = useState<Record<string, Trecho>>({});

  const carregar = useCallback(async (ref: string) => {
    const [dossie, arquivo] = ref.split("/");
    if (!dossie || !arquivo) return;
    setTrechos((t) => (t[ref] ? t : { ...t, [ref]: { estado: "carregando" } }));
    /* O anexo da sessão não é documento do acervo nem do cliente: o motor o põe no
       catálogo sob `anexos/` só para o agente abri-lo quando precisar. Pelo leitor de
       slice ele apareceria como fonte inexistente "no acervo". O texto vem da sala. */
    if (eRefDeAnexo(ref)) {
      const anexo = anexoDaRef?.(ref) ?? null;
      const texto = anexo ? await anexo.texto() : null;
      setTrechos((t) => ({ ...t, [ref]: { estado: "anexo", texto: texto ? abertura(texto) : null } }));
      return;
    }
    /* O documento do cliente mora no banco, e o leitor de slice só lê o disco do acervo:
       por ele, a fonte que o agente leu apareceria como inexistente. Vai pela pasta do
       cliente, quando a sala a oferece (`DocumentosDoClienteProvider`). */
    if (dossie === "cliente") {
      try {
        /* Com dossiês do cliente o caminho tem mais um nível (`cliente/<dossie>/<doc>.md`). */
        const doCliente = ref.slice("cliente/".length);
        const doc = abrirDoCliente ? await abrirDoCliente(doCliente) : undefined;
        setTrechos((t) => ({
          ...t,
          [ref]: doc
            ? { estado: "pronto", titulo: doc.titulo, texto: abertura(doc.markdown) }
            : { estado: "ausente-do-cliente", motivo: doc === null ? "saiu" : "falhou" },
        }));
      } catch {
        setTrechos((t) => ({ ...t, [ref]: { estado: "ausente-do-cliente", motivo: "falhou" } }));
      }
      return;
    }
    try {
      const slice = await getKnowledgeSlice(dossie, arquivo, accessToken, currentTenantId);
      setTrechos((t) => ({
        ...t,
        [ref]: { estado: "pronto", titulo: slice.titulo, texto: abertura(slice.markdown) },
      }));
    } catch {
      // Fonte citada que não existe no acervo é resultado possível e conhecido
      // (a régua de fonte do gate mede exatamente isso). Dizer o que houve é
      // informação sobre a qualidade da resposta, não erro a esconder.
      setTrechos((t) => ({ ...t, [ref]: { estado: "ausente" } }));
    }
  }, [accessToken, currentTenantId, abrirDoCliente, anexoDaRef]);

  /* No papel o chip não existe: ele é um botão que abre um popover, e nenhuma
     das duas coisas sobrevive à impressão — sobraria um ícone morto no meio da
     frase. A procedência da superfície IMPRESSA é a numeração da macro
     `sources` do template do motor, que é a forma que funciona sem clique. */
  if (refs.length === 0 || print) return null;

  const rotuloDe = (ref: string) =>
    fontes?.find((f) => f.ref === ref || f.ref.includes(ref))?.rotulo ??
    (eRefDeAnexo(ref) ? anexoDaRef?.(ref)?.nome : undefined) ??
    ref.split("/").pop() ??
    ref;

  return (
    <Popover
      onOpenChange={(open) => {
        if (open) refs.forEach((r) => void carregar(r));
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={
            refs.length === 1
              ? `Fonte: ${rotuloDe(refs[0])}`
              : `${refs.length} fontes deste trecho`
          }
          /* O chip vive DENTRO de um `ExpandableCard`, que é um `role="button"`
             com onClick de alternância no elemento inteiro. Sem parar a
             propagação, clicar na fonte fechava o card: a linha que hospeda o
             chip está sob `!open && "hidden"`, então o gatilho sumia no mesmo
             tique e o Radix, sem âncora para medir, jogava o popover no canto
             superior da página. Os dois defeitos eram este um. */
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") e.stopPropagation();
          }}
          className={cn(
            /* Inline e alinhado à linha de base do texto: o chip pertence à
               frase, não é bloco à parte. `align-text-bottom` em vez de
               `middle` — com `middle` o ícone sobe e descola do fim da frase. */
            /* Altura: o ícone acompanha a caixa do texto (10px de `text-[10px]`
               com `leading-none`), não a ultrapassa — a 12px ele era mais alto
               que a linha que acompanha e puxava o olho.
               Respiro: 2px na vertical e 3px nas laterais. O par começou em
               1px/6px, e o problema não era só o aperto de cima: um chip que
               vive DENTRO de uma frase compete com o espaço entre palavras, e
               6px de lateral o afastavam da palavra que ele qualifica. Perto de
               1:1, ele lê como parte da linha e não como caixa avulsa. */
            "ml-1 inline-flex max-w-[14rem] shrink-0 translate-y-px items-center gap-1 rounded",
            "border border-border/70 bg-muted/40 px-[3px] py-0.5 align-text-bottom",
            "text-[10px] font-medium leading-none text-muted-foreground",
            "transition-colors hover:border-border hover:bg-muted hover:text-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          <FileText className="size-2.5 shrink-0" aria-hidden />
          {/* O começo do título, cortado por LARGURA e não por número de
              caracteres: "Mercado Segurador Brasileiro e Open Insurance" não
              cabe numa linha de texto sem empurrar a frase, e contar caracteres
              erraria em toda fonte proporcional. O `min-w-0` é o que deixa o
              `truncate` funcionar dentro de um flex. */}
          <span className="min-w-0 truncate">{rotuloDe(refs[0])}</span>
          {refs.length > 1 && (
            <span className="shrink-0 opacity-70">+{refs.length - 1}</span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0 text-sm">
        <ul className="flex flex-col divide-y divide-border">
          {refs.map((ref) => {
            const t = trechos[ref];
            const deAnexo = eRefDeAnexo(ref);
            return (
              <li key={ref} className="flex flex-col gap-1 p-3">
                <p className="flex items-start gap-1.5 font-medium leading-snug text-foreground">
                  <FileText className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  {rotuloDe(ref)}
                </p>
                {/* O anexo não mostra o caminho: `anexos/…` leria como um dossiê. */}
                {deAnexo ? (
                  <p className="text-[10px] leading-tight text-muted-foreground">Anexo da sessão</p>
                ) : (
                  <p className="font-mono text-[10px] leading-tight text-muted-foreground">{ref}</p>
                )}
                {(!t || t.estado === "carregando") && (
                  <p className="flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
                    <Loader2 className="size-3 animate-spin" aria-hidden />
                    {deAnexo ? "Abrindo o anexo…" : "Abrindo o dossiê…"}
                  </p>
                )}
                {t?.estado === "anexo" &&
                  (t.texto ? (
                    <>
                      <p className="pt-1 text-[10px] font-medium tracking-wide text-muted-foreground">
                        Início do anexo
                      </p>
                      <p className="text-xs leading-relaxed text-muted-foreground">{t.texto}</p>
                    </>
                  ) : (
                    <p className="pt-1 text-xs text-muted-foreground">
                      O texto do anexo não está neste navegador. A citação ficou no texto.
                    </p>
                  ))}
                {t?.estado === "ausente" && (
                  <p className="pt-1 text-xs text-muted-foreground">
                    O motor não encontrou esta fonte no acervo. A citação ficou no texto, mas não há
                    documento para consultar.
                  </p>
                )}
                {t?.estado === "ausente-do-cliente" && (
                  <p className="pt-1 text-xs text-muted-foreground">
                    {t.motivo === "saiu"
                      ? "Este documento não está mais nos documentos do cliente. A citação ficou no texto."
                      : "Não foi possível abrir este documento do cliente. A citação ficou no texto."}
                  </p>
                )}
                {t?.estado === "pronto" && t.texto && (
                  <>
                    {/* Sem `uppercase`: regra do DS (AGENTS.md), sentence case
                        em todo texto de UI. */}
                    <p className="pt-1 text-[10px] font-medium tracking-wide text-muted-foreground">
                      Início do documento
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">{t.texto}</p>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
