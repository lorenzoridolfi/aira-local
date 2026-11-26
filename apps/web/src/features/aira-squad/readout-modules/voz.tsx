/**
 * Os módulos da LEITURA DE VOZ COM PROPOSTA: o entregável de um squad que lê o
 * que o cliente diz num conjunto de registros (ligações, mensagens,
 * reclamações) com uma régua de categorias, volta ao ponto em que a jornada
 * quebra, prioriza o que mudar e fecha com a estimativa de cada mudança.
 *
 * A forma é a do diagnóstico com proposta com uma aba na frente, e por isso
 * este arquivo só traz o que ela tem de próprio: o cabeçalho com a conta dos
 * registros lidos, a leitura por dimensão da régua e o título da seção dos
 * pontos de quebra. O card do ponto, a matriz, as oportunidades, a estimativa
 * e a aba Processo são os do diagnóstico, sem cópia.
 *
 * Toda prosa lê do `raw`, porque a fonte fica colada na frase
 * (`TextoComFontes`); nome, código, contagem e fala vêm do `limpo`. Cor só por
 * token; tamanho de texto pela escala do DS.
 */

import { Quote } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { ExpandableCard } from "../components/ExpandableCard";
import { ReadoutHeader, TextoComFontes } from "../components/readout-blocks";
import { has, list, num, plural, readoutTitle, text } from "../lib/readout";
import type { DiagnosticoPropostaData } from "../lib/squad-engine";
import { CONFIANCA } from "./consulta";
import { Participacao, pontosDeErroDaJornada, Titulo, type PontosProps } from "./diagnostico";
import { Citacao } from "./pesquisa";
import { modulo, topo } from "./types";

/** Uma categoria da régua dentro de uma dimensão: quantos registros caíram
    nela, que parcela isso é, uma fala que a mostra e onde ela pesa mais. */
export interface VozCategoria {
  nome: string;
  registros?: string;
  participacao?: number;
  verbatim?: string;
  concentra?: string;
  confianca?: string;
}

/** Uma dimensão da régua de leitura (motivo, objeção, percepção…). */
export interface VozDimensao {
  id?: string;
  nome: string;
  pergunta?: string;
  categorias: VozCategoria[];
  nota?: string;
}

export interface VozLeitura {
  sintese?: string;
  base?: string;
  dimensoes: VozDimensao[];
  sem_classificacao?: string;
}

/** Espelho de `readout-voz-da-cobranca.context.json` no corpus: o diagnóstico
    com proposta mais a leitura e a conta dos registros no resumo. O tipo mora
    aqui, ao lado de quem o desenha, e continua sendo um diagnóstico para os
    módulos que as duas formas dividem. */
export interface VozDaCobrancaData extends DiagnosticoPropostaData {
  resumo: DiagnosticoPropostaData["resumo"] & {
    registros_lidos?: number;
    pontos_de_quebra?: number;
    acoes?: number;
  };
  leitura: VozLeitura;
}

type Dados = VozDaCobrancaData;
type HeaderProps = Parameters<typeof ReadoutHeader>[0];

/* ── cabeçalho ───────────────────────────────────────────────────────────── */

export const cabecalhoDaVoz = modulo<Dados, HeaderProps>({
  rotulo: "Cabeçalho da leitura da voz",
  secao: "titulo + resumo",
  aba: "cabecalho",
  componente: ReadoutHeader,
  // A linha menor é a conta do documento: quanto foi lido, em quantos pontos a
  // jornada quebra, quantas ações passaram pela matriz e quantas saem
  // recomendadas.
  adapter: ({ limpo }) => {
    const r = limpo.resumo ?? {};
    const conta = [
      typeof r.registros_lidos === "number" ? plural(r.registros_lidos, "registro lido", "registros lidos") : undefined,
      typeof r.pontos_de_quebra === "number"
        ? plural(r.pontos_de_quebra, "ponto de quebra", "pontos de quebra")
        : undefined,
      typeof r.acoes === "number" ? plural(r.acoes, "ação avaliada", "ações avaliadas") : undefined,
      typeof r.recomendadas === "number" ? plural(r.recomendadas, "recomendada", "recomendadas") : undefined,
    ].filter(has);
    return {
      title: readoutTitle(limpo),
      lead: text(r.lead),
      leadNote: conta.join(" · ") || undefined,
      meta: limpo.meta,
    };
  },
});

/* ── leitura da voz ──────────────────────────────────────────────────────── */

/** A categoria é uma linha: o nome à esquerda, a contagem e a parcela à
    direita. Aberta a dimensão, a linha ganha a fala que mostra a categoria,
    onde ela pesa mais e a confiança da leitura. */
function Categoria({ c, open, rotuloConcentra }: { c: VozCategoria; open: boolean; rotuloConcentra: string }) {
  const parcela = num(c.participacao);
  const conf = CONFIANCA[c.confianca ?? ""];
  return (
    <li className="flex flex-col gap-2 border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="min-w-0 text-small font-medium text-foreground">{c.nome}</span>
        <div className="flex flex-wrap items-center gap-2">
          {has(c.registros) && <span className="text-caption tabular-nums text-muted-foreground">{c.registros}</span>}
          {parcela !== null && <Participacao valor={parcela} />}
        </div>
      </div>
      {open && (
        <>
          {has(c.verbatim) && <Citacao texto={c.verbatim} />}
          {(has(c.concentra) || conf) && (
            <div className="flex flex-wrap items-center gap-2">
              {conf && <Badge variant={conf.variant}>{conf.rotulo}</Badge>}
              {has(c.concentra) && (
                <span className="text-caption text-muted-foreground">
                  {rotuloConcentra}: {c.concentra}
                </span>
              )}
            </div>
          )}
        </>
      )}
    </li>
  );
}

/** Fechada, a dimensão é o nome e, sob ele, as categorias com a contagem e a
    parcela: a distribuição inteira cabe na dobra. Aberta traz a pergunta que a
    dimensão responde, a fala de cada categoria e o que limita a leitura. O
    código da régua (D1, D2) abre a linha de identificação, porque é por ele
    que o squad e a área se referem à dimensão. */
function Dimensao({
  id,
  nome,
  pergunta,
  categorias,
  nota,
  rotuloConcentra,
  rotuloNota,
}: VozDimensao & { rotuloConcentra: string; rotuloNota: string }) {
  return (
    <ExpandableCard header={<h3 className="text-body font-semibold text-foreground">{nome}</h3>}>
      {(open) => (
        <div className="flex flex-col gap-3">
          {(has(id) || (open && has(pergunta))) && (
            <div className="flex flex-wrap items-center gap-2">
              {has(id) && <Badge variant="default">{id}</Badge>}
              {open && has(pergunta) && <span className="text-caption text-muted-foreground">{pergunta}</span>}
            </div>
          )}
          <ul className="flex flex-col gap-3">
            {categorias.map((c, i) => (
              <Categoria key={`${i}-${c.nome}`} c={c} open={open} rotuloConcentra={rotuloConcentra} />
            ))}
          </ul>
          {open && has(nota) && (
            <p className="text-caption leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground/80">{rotuloNota}:</span>{" "}
              <TextoComFontes>{nota}</TextoComFontes>
            </p>
          )}
        </div>
      )}
    </ExpandableCard>
  );
}

export interface LeituraProps {
  /** O título e os rótulos da seção. A peça serve a outra forma de entregável
      com outro vocabulário para o mesmo desenho (os perfis do cliente). */
  titulo?: string;
  rotuloConcentra?: string;
  rotuloNota?: string;
  rotuloResto?: string;
  sintese?: string;
  base?: string;
  dimensoes: VozDimensao[];
  semClassificacao?: string;
}

function LeituraDaVoz({
  titulo = "O que o devedor diz",
  rotuloConcentra = "Pesa mais em",
  rotuloNota = "O que limita a leitura",
  rotuloResto = "Sem classificação",
  sintese,
  base,
  dimensoes,
  semClassificacao,
}: LeituraProps) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Titulo icon={Quote}>{titulo}</Titulo>
        {has(base) && (
          <p className="pl-6 text-caption text-muted-foreground">
            <TextoComFontes>{base}</TextoComFontes>
          </p>
        )}
      </div>
      {has(sintese) && (
        <p className="text-body leading-relaxed text-foreground/90">
          <TextoComFontes>{sintese}</TextoComFontes>
        </p>
      )}
      <div className="flex flex-col gap-4">
        {dimensoes.map((d, i) => (
          <Dimensao key={d.id || i} {...d} rotuloConcentra={rotuloConcentra} rotuloNota={rotuloNota} />
        ))}
      </div>
      {has(semClassificacao) && (
        <p className="text-caption leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground/80">{rotuloResto}:</span>{" "}
          <TextoComFontes>{semClassificacao}</TextoComFontes>
        </p>
      )}
    </section>
  );
}

/** Maior parcela primeiro; a categoria sem parcela fica no fim, na ordem em
    que veio. A ordem é da tela: a régua lista as categorias pelo código, e
    quem lê a distribuição quer ver primeiro o que pesa. */
function porParcela(categorias: VozCategoria[]): VozCategoria[] {
  return categorias
    .map((c, i) => ({ c, i, p: num(c.participacao) }))
    .sort((a, b) => (b.p ?? -1) - (a.p ?? -1) || a.i - b.i)
    .map(({ c }) => c);
}

export const leituraDaVoz = modulo<Dados, LeituraProps>({
  rotulo: "Leitura da voz",
  secao: "leitura",
  aba: "voz",
  componente: LeituraDaVoz,
  adapter: ({ raw, limpo }, opcoes) => {
    const crua = raw.leitura ?? ({} as VozLeitura);
    const notas = list(crua.dimensoes);
    // A nota da dimensão é prosa e vem crua, com as tags; o casamento com a
    // limpa é por índice e por isso acontece antes do filtro.
    const dimensoes = list(limpo.leitura?.dimensoes)
      .map((d, i) => ({
        ...d,
        nota: notas[i]?.nota ?? d.nota,
        categorias: porParcela(list(d.categorias).filter((c) => has(c.nome))),
      }))
      .filter((d) => has(d.nome) && d.categorias.length > 0);
    if (dimensoes.length === 0) return null;
    return {
      sintese: text(crua.sintese),
      base: text(crua.base),
      dimensoes: topo(dimensoes, opcoes?.limite),
      semClassificacao: text(crua.sem_classificacao),
    };
  },
});

/* ── pontos de quebra da jornada ─────────────────────────────────────────── */

/** O mesmo card e o mesmo adapter do ponto de erro do diagnóstico: o que muda
    é o contrato no corpus (o que cada campo pede a um squad que lê a voz) e o
    título da seção. */
export const pontosDeQuebraDaJornada = modulo<Dados, PontosProps>({
  rotulo: "Pontos de quebra da jornada",
  secao: "diagnostico.pontos + sintese + achados",
  aba: "causa-raiz",
  componente: pontosDeErroDaJornada.componente,
  adapter: (entrada, opcoes) => {
    const props = pontosDeErroDaJornada.adapter(entrada, opcoes);
    const r = opcoes?.rotulos;
    return props ? { ...props, titulo: r?.titulo ?? "Onde a recuperação quebra", rotuloAchados: r?.achados } : null;
  },
});
