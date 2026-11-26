/**
 * Os módulos da PESQUISA QUALI (25/09): a síntese que `/quali/:id/research`
 * mostra, em componentes do entregável.
 *
 * Nenhum squad os preenche hoje. Eles existem por duas razões: a Pesquisa Quali
 * ganha apresentação pelo mesmo caminho dos outros entregáveis (o `layout.json`
 * declara os slides, `montarSlides` compõe), e as peças (a resposta ao
 * objetivo, os achados, os números, a citação, as divergências, a amostra)
 * servem a qualquer entregável que precise delas. Por isso os nomes dizem a
 * função, não a origem: `citacao-em-destaque`, nunca `citacao-do-quali`.
 *
 * O dado é `PesquisaQualiData`, o espelho do `SinteseGeral` da pesquisa com as
 * chaves em português do corpus (`achados`, `temas`); quem traduz a pesquisa
 * real para ele é `features/research/lib/apresentacao-da-pesquisa.ts`.
 *
 * Dois módulos se REPETEM por item no slide (`OpcoesDoModulo.indice`): a
 * leitura por tema (um slide por tema, o texto refinado à esquerda e as falas
 * à direita) e o perfil da amostra (um slide por grupo do dashboard, com os
 * gráficos adaptados ao quadro). No documento, sem índice, desenham a lista.
 *
 * Cor só por token. Tipografia da síntese da pesquisa (`SinteseGeralCard`),
 * para o entregável e a tela dizerem a mesma coisa com a mesma cara.
 */

import {
  BarChart3,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  Percent,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { generateAvatar } from "@/lib/avatar";
import { ReadoutHeader } from "../components/readout-blocks";
import { VizHeading } from "../components/readout-viz";
import { GraficoDaDistribuicao } from "../components/readout-viz-amostra";
import { has, list, readoutTitle, text } from "../lib/readout";
import type {
  PesquisaQualiAchado,
  PesquisaQualiCitacao,
  PesquisaQualiData,
  PesquisaQualiGrupoDaAmostra,
  PesquisaQualiNumero,
  PesquisaQualiPersona,
  PesquisaQualiSintese,
  PesquisaQualiTema,
} from "../lib/squad-engine";
import { modulo, topo, type Entrada } from "./types";

type Dados = PesquisaQualiData;
type HeaderProps = Parameters<typeof ReadoutHeader>[0];

function sinteseDe({ limpo }: Entrada<Dados>): Partial<PesquisaQualiSintese> {
  return limpo.sintese_geral ?? {};
}

/** O rótulo acima de um título de seção: quem assina ou de que parte se
    trata. É o `Label` do DS: peso e cor, mesmo tamanho do apoio. */
function Rotulo({ children }: { children: string }) {
  return <p className="text-caption font-medium text-primary">{children}</p>;
}

/* ── cabeçalho ───────────────────────────────────────────────────────────── */

export const cabecalhoDaPesquisa = modulo<Dados, HeaderProps>({
  rotulo: "Cabeçalho da pesquisa",
  secao: "titulo",
  aba: "cabecalho",
  componente: ReadoutHeader,
  // Só o título; o objetivo abre a síntese como bloco próprio. Público e
  // amostra ficam na linha menor, que é onde quem chega sem contexto lê quem
  // foi ouvido.
  adapter: ({ limpo }) => ({
    title: readoutTitle(limpo),
    leadNote: [text(limpo.pesquisa?.publico), text(limpo.pesquisa?.amostra)].filter(has).join(" · ") || undefined,
    meta: limpo.meta,
  }),
});

/* ── objetivo da pesquisa ────────────────────────────────────────────────── */

interface ObjetivoProps {
  /** Quem assina (o `meta.squad`): "Pesquisa qualitativa". */
  rotulo?: string;
  objetivo: string;
  amostra?: string;
}

function ObjetivoDaPesquisa({ rotulo, objetivo, amostra }: ObjetivoProps) {
  return (
    <section className="flex flex-col gap-3">
      {has(rotulo) && <Rotulo>{rotulo}</Rotulo>}
      <h2 className="text-2xl font-semibold tracking-tight text-foreground">Objetivo</h2>
      <p className="max-w-prose text-base leading-relaxed text-foreground/85">{objetivo}</p>
      {has(amostra) && <p className="text-caption text-muted-foreground">{amostra}</p>}
    </section>
  );
}

export const objetivoDaPesquisa = modulo<Dados, ObjetivoProps>({
  rotulo: "Objetivo da pesquisa",
  secao: "pesquisa.objetivo + pesquisa.amostra",
  aba: "sintese",
  componente: ObjetivoDaPesquisa,
  adapter: ({ limpo }) => {
    const objetivo = text(limpo.pesquisa?.objetivo);
    if (!objetivo) return null;
    return { rotulo: text(limpo.meta?.squad), objetivo, amostra: text(limpo.pesquisa?.amostra) };
  },
});

/* ── personas ouvidas ────────────────────────────────────────────────────── */

/** O rosto de uma persona: o mesmo da lateral da pesquisa, determinístico por
    nome, gênero e idade. Serve à lista de quem foi ouvido e a quem disse cada
    fala. */
function RostoDaPersona({ nome, genero, idade, className }: { nome: string; genero?: string; idade?: number; className?: string }) {
  return (
    <img
      src={generateAvatar({ seed: nome, sexo: genero ?? "", idade: idade ?? 0 })}
      alt=""
      className={cn("shrink-0 rounded-full", className)}
    />
  );
}

/* Em caption e tiny, de propósito: são vinte numa coluna do slide, e a linha
   precisa caber sem cortar o nome. */
function PersonaOuvida({ nome, ocupacao, idade, genero }: PesquisaQualiPersona) {
  const linha = [ocupacao, idade ? `${idade} anos` : undefined].filter(has).join(" · ");
  return (
    <li className="flex min-w-0 items-center gap-2">
      <RostoDaPersona nome={nome} genero={genero} idade={idade} className="size-6" />
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-caption font-medium leading-tight text-foreground">{nome}</span>
        {linha && <span className="truncate text-tiny leading-tight text-muted-foreground">{linha}</span>}
      </div>
    </li>
  );
}

/** Quem foi ouvido, em duas colunas de até dez: a mesma lista da lateral da
    pesquisa (rosto, nome, ocupação e idade). */
function PersonasOuvidas({ personas }: { personas: PesquisaQualiPersona[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-6 gap-y-2.5">
      {personas.map((p, i) => (
        <PersonaOuvida key={`${p.nome}-${i}`} {...p} />
      ))}
    </ul>
  );
}

export const personasOuvidas = modulo<Dados, { personas: PesquisaQualiPersona[] }>({
  rotulo: "Personas ouvidas",
  secao: "pesquisa.personas",
  aba: "amostra",
  componente: PersonasOuvidas,
  adapter: ({ limpo }, opcoes) => {
    const personas = list(limpo.pesquisa?.personas).filter((p) => has(p.nome));
    return personas.length > 0 ? { personas: topo(personas, opcoes?.limite) } : null;
  },
});

/* ── resposta ao objetivo ────────────────────────────────────────────────── */

function RespostaAoObjetivo({ texto }: { texto: string }) {
  return (
    <div className="relative max-w-3xl pl-5">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-primary" />
      <p className="text-xl font-medium leading-snug tracking-tight text-foreground">{texto}</p>
    </div>
  );
}

export const respostaAoObjetivo = modulo<Dados, { texto: string }>({
  rotulo: "Resposta ao objetivo",
  secao: "sintese_geral.resposta_objetivo",
  aba: "sintese",
  componente: RespostaAoObjetivo,
  adapter: (entrada) => {
    const texto = text(sinteseDe(entrada).resposta_objetivo);
    return texto ? { texto } : null;
  },
});

/* ── achados principais ──────────────────────────────────────────────────── */

function AchadosPrincipais({ achados }: { achados: PesquisaQualiAchado[] }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-px overflow-hidden rounded-xl border border-border/60 bg-border/60">
      {achados.map((a) => (
        <li key={a.texto} className="flex min-w-0 gap-2.5 bg-card p-5">
          <span aria-hidden="true" className="shrink-0 select-none text-sm leading-snug text-primary/60">
            ›
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-sm leading-snug text-foreground/85">{a.texto}</p>
            {has(a.tema) && <span className="text-xs text-primary">{a.tema}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export const achadosPrincipais = modulo<Dados, { achados: PesquisaQualiAchado[] }>({
  rotulo: "Achados principais",
  secao: "sintese_geral.achados",
  aba: "sintese",
  componente: AchadosPrincipais,
  adapter: (entrada, opcoes) => {
    const achados = list(sinteseDe(entrada).achados).filter((a) => has(a.texto));
    /* No slide, os primeiros: a síntese já os entrega por força. */
    return achados.length > 0 ? { achados: topo(achados, opcoes?.limite) } : null;
  },
});

/* ── números em destaque ─────────────────────────────────────────────────── */

/** O nome fechado do contrato → o ícone. A tela da pesquisa lê o mesmo mapa
    (`SinteseGeralCard`), para o ícone do número ser um só nos dois lugares. */
export const ICONE_DO_NUMERO: Record<string, LucideIcon> = {
  clock: Clock,
  users: Users,
  percent: Percent,
  currency: CircleDollarSign,
  chart: BarChart3,
  check: CheckCircle2,
};

/* Exportado: os números do problema, no diagnóstico com proposta, são a mesma
   faixa de números com outro dado (`diagnostico.tsx`). */
export function NumerosEmDestaque({ numeros }: { numeros: PesquisaQualiNumero[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-px overflow-hidden rounded-xl border border-border/60 bg-border/60">
      {numeros.map((n) => {
        const Icone = n.icone ? ICONE_DO_NUMERO[n.icone] : undefined;
        return (
          /* `items-start`: o ícone acompanha o NÚMERO, que tem quase a altura
             dele, e não o meio do bloco, que desce conforme o rótulo quebra. */
          <div key={`${n.valor}-${n.rotulo}`} className="flex items-start gap-4 bg-card px-6 py-5">
            {Icone && <Icone className="size-8 shrink-0 text-primary/70" strokeWidth={1.5} />}
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-3xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
                {n.valor}
              </span>
              <span className="text-xs leading-tight text-muted-foreground">{n.rotulo}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const numerosEmDestaque = modulo<Dados, { numeros: PesquisaQualiNumero[] }>({
  rotulo: "Números em destaque",
  secao: "sintese_geral.numeros",
  aba: "sintese",
  componente: NumerosEmDestaque,
  adapter: (entrada, opcoes) => {
    const numeros = list(sinteseDe(entrada).numeros).filter((n) => has(n.valor) && has(n.rotulo));
    return numeros.length > 0 ? { numeros: topo(numeros, opcoes?.limite) } : null;
  },
});

/* ── citação em destaque ─────────────────────────────────────────────────── */

export function Citacao({ texto, autor, descricao, genero, idade, className }: PesquisaQualiCitacao & { className?: string }) {
  return (
    <figure className={cn("flex items-start gap-3", className)}>
      {has(autor) && <RostoDaPersona nome={autor} genero={genero} idade={idade} className="size-6 ring-2 ring-background" />}
      <div className="flex min-w-0 flex-col gap-1">
        <blockquote className="text-sm italic leading-relaxed text-foreground/90">"{texto}"</blockquote>
        {has(autor) && (
          <figcaption className="text-xs text-muted-foreground">
            {[autor, descricao].filter(has).join(", ")}
          </figcaption>
        )}
      </div>
    </figure>
  );
}

export const citacaoEmDestaque = modulo<Dados, PesquisaQualiCitacao>({
  rotulo: "Citação em destaque",
  secao: "sintese_geral.citacao_destaque",
  aba: "sintese",
  componente: Citacao,
  adapter: (entrada) => {
    const c = sinteseDe(entrada).citacao_destaque;
    const texto = text(c?.texto);
    return texto
      ? { texto, autor: text(c?.autor), descricao: text(c?.descricao), genero: text(c?.genero), idade: c?.idade }
      : null;
  },
});

/* ── divergências ────────────────────────────────────────────────────────── */

function Divergencias({ itens }: { itens: string[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-primary/80">
        {itens.length === 1 ? "Divergência" : "Divergências"}
      </span>
      {itens.map((d) => (
        <p key={d} className="max-w-prose text-sm leading-relaxed text-foreground/80">
          {d}
        </p>
      ))}
    </div>
  );
}

export const divergencias = modulo<Dados, { itens: string[] }>({
  rotulo: "Divergências",
  secao: "sintese_geral.divergencias",
  aba: "sintese",
  componente: Divergencias,
  adapter: (entrada, opcoes) => {
    const itens = list(sinteseDe(entrada).divergencias).filter(has);
    return itens.length > 0 ? { itens: topo(itens, opcoes?.limite) } : null;
  },
});

/* ── leitura por tema ────────────────────────────────────────────────────── */

/** Os parágrafos de um texto do motor, separados por linha em branco. */
function paragrafos(texto: string): string[] {
  return texto
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function Falas({ citacoes }: { citacoes: PesquisaQualiCitacao[] }) {
  return (
    <div className="flex flex-col gap-3">
      {citacoes.map((c) => (
        <Citacao key={c.texto} {...c} />
      ))}
    </div>
  );
}

interface LeituraProps {
  temas: PesquisaQualiTema[];
  /** Um tema só, no slide dele: o título é o do tema e o texto é o refinado. */
  unico: boolean;
}

/** A leitura de um tema. No slide (`unico`), o texto refinado à esquerda e as
    falas à direita, com o título do tema no topo; no documento, um cartão por
    tema com o texto inteiro. */
function LeituraPorTema({ temas, unico }: LeituraProps) {
  return (
    <div className="flex flex-col gap-4">
      {temas.map((t) => {
        const citacoes = list(t.citacoes).filter((c) => has(c.texto));
        const corpo = unico ? [text(t.resumo) ?? paragrafos(t.texto)[0] ?? t.texto] : paragrafos(t.texto);
        return (
          <section
            key={t.titulo}
            className={cn("flex flex-col gap-3", !unico && "rounded-xl border border-border/60 p-5")}
          >
            <div className="flex flex-col gap-1">
              {unico ? (
                <h2 className="text-2xl font-semibold tracking-tight text-foreground">{t.titulo}</h2>
              ) : (
                <VizHeading>{t.titulo}</VizHeading>
              )}
              {has(t.subtitulo) && <p className="text-caption text-muted-foreground">{t.subtitulo}</p>}
            </div>
            <div className={cn("grid gap-8", citacoes.length > 0 && "md:grid-cols-[3fr_2fr]")}>
              <div className={cn("flex flex-col gap-3", unico && "text-base")}>
                {corpo.map((p) => (
                  <p key={p} className={cn("leading-relaxed text-foreground/85", unico ? "text-base" : "text-sm")}>
                    {p}
                  </p>
                ))}
              </div>
              {citacoes.length > 0 && <Falas citacoes={citacoes} />}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export const leituraPorTema = modulo<Dados, LeituraProps>({
  rotulo: "Leitura por tema",
  secao: "temas",
  aba: "temas",
  componente: LeituraPorTema,
  adapter: ({ limpo }, opcoes) => {
    const temas = list(limpo.temas).filter((t) => has(t.titulo) && has(t.texto));
    if (temas.length === 0) return null;
    return { temas: topo(temas, opcoes?.limite), unico: false };
  },
});

/* ── perfil da amostra ───────────────────────────────────────────────────── */

interface PerfilProps {
  grupos: PesquisaQualiGrupoDaAmostra[];
  /** Um grupo só, no slide dele, com o título do grupo no topo. */
  unico: boolean;
}

/** As distribuições da amostra em BENTO GRID, duas colunas de cartões com a
    altura de cada gráfico: os mesmos gráficos e cores do dashboard da pesquisa
    (`readout-viz-amostra`), a rosca do gênero, as barras da faixa etária, as
    colunas, as barras de progresso, a régua do intervalo. */
function PerfilDaAmostra({ grupos, unico }: PerfilProps) {
  return (
    <div className="flex flex-col gap-6">
      {grupos.map((g) => (
        <section key={g.titulo} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            {unico && <Rotulo>Quem respondeu</Rotulo>}
            {unico ? (
              <h2 className="text-2xl font-semibold tracking-tight text-foreground">{g.titulo}</h2>
            ) : (
              <VizHeading>{g.titulo}</VizHeading>
            )}
          </div>
          <div className="grid auto-rows-min grid-cols-2 items-start gap-4">
            {list(g.distribuicoes)
              .filter((d) => has(d.titulo))
              .map((d) => (
                <GraficoDaDistribuicao key={d.titulo} {...d} />
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export const perfilDaAmostra = modulo<Dados, PerfilProps>({
  rotulo: "Perfil da amostra",
  secao: "amostra.grupos",
  aba: "amostra",
  componente: PerfilDaAmostra,
  adapter: ({ limpo }, opcoes) => {
    const grupos = list(limpo.amostra?.grupos).filter((g) => has(g.titulo) && list(g.distribuicoes).length > 0);
    if (grupos.length === 0) return null;
    return { grupos, unico: false };
  },
});
