/**
 * Os módulos do DIAGNÓSTICO COM PROPOSTA (02/10): o entregável de um squad que
 * parte de um problema medido, volta ao passo em que ele nasce, prioriza o que
 * mudar e fecha com a estimativa de cada mudança. Nasceu para o squad de bônus
 * e vigência na cotação de seguro auto, mas as peças dizem a função e servem a
 * qualquer squad de diagnóstico: o ponto de erro, a oportunidade com o que ela
 * ataca, a matriz por lente de impacto, a estimativa com a conta à vista, a
 * premissa com o estado dela e a validação humana com o efeito que teve.
 *
 * A ordem de leitura é a do pedido: onde erra, o que mudar, quanto vale. O
 * veredito, o risco por oportunidade e a dispersão impacto × esforço são os do
 * comitê de oportunidades, e as lacunas e as fontes são as da consulta: este
 * arquivo só traz o que a forma tem de próprio.
 *
 * Toda prosa lê do `raw`, porque a fonte fica colada na frase
 * (`TextoComFontes`); nome, id e número vêm do `limpo`, porque casam por nome.
 * Cor só por token; tamanho de texto pela escala do DS.
 */

import type { ReactNode } from "react";
import {
  Ban,
  Circle,
  CircleCheck,
  ClipboardCheck,
  ClipboardList,
  Coins,
  Globe,
  Lightbulb,
  ListChecks,
  ListTodo,
  MapPinned,
  Scale,
  TrendingUp,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { cn } from "@/lib/utils";
import { ExpandableCard } from "../components/ExpandableCard";
import { ColumnBands, LabeledBlock, ReadoutHeader, TermPair, TextoComFontes } from "../components/readout-blocks";
import { CatDot, PriorityMatrix } from "../components/readout-viz";
import { cleanRefs, has, list, num, plural, readoutTitle, text } from "../lib/readout";
import type {
  DiagnosticoBriefingItem,
  DiagnosticoCenarioLinha,
  DiagnosticoCenarios,
  DiagnosticoComite,
  DiagnosticoDetalhe,
  DiagnosticoEstimativa,
  DiagnosticoEstimativaItem,
  DiagnosticoNumero,
  DiagnosticoOportunidade,
  DiagnosticoPontoDeErro,
  DiagnosticoPremissa,
  DiagnosticoPropostaData,
  DiagnosticoReferencia,
  DiagnosticoValidacao,
  ReadoutCriterio,
  ReadoutEliminado,
  ReadoutMatrizRow,
} from "../lib/squad-engine";
import { NumerosEmDestaque } from "./pesquisa";
import { SecaoDeItens } from "./secao-de-itens";
import { modulo, topo } from "./types";

type Dados = DiagnosticoPropostaData;
type HeaderProps = Parameters<typeof ReadoutHeader>[0];

/** Título de seção do documento: ícone e nome, na escala do DS. */
export function Titulo({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <h2 className="text-body font-semibold text-foreground">{children}</h2>
    </div>
  );
}

/** Um par rótulo e texto dentro de um card, com a fonte ao lado da frase. */
export function Campo({ rotulo, children }: { rotulo: string; children?: string }) {
  if (!has(children)) return null;
  return (
    <p className="text-small leading-relaxed text-foreground/90">
      <span className="font-medium text-foreground">{rotulo}:</span> <TextoComFontes>{children}</TextoComFontes>
    </p>
  );
}

/* ── cabeçalho ───────────────────────────────────────────────────────────── */

export const cabecalhoDoDiagnostico = modulo<Dados, HeaderProps>({
  rotulo: "Cabeçalho do diagnóstico",
  secao: "titulo + resumo",
  aba: "cabecalho",
  componente: ReadoutHeader,
  // A linha menor é a conta do documento: quantos pontos de erro, quantas
  // oportunidades passaram pela matriz e quantas saem recomendadas. A forma que
  // reaproveita o cabeçalho conta outra coisa com o mesmo bloco: a leitura do
  // canal (08/10) conta sinais lidos e ações avaliadas. A conta segue as chaves
  // que o `resumo` traz, na ordem de leitura.
  adapter: ({ limpo }) => {
    const r = (limpo.resumo ?? {}) as Record<string, unknown>;
    const contagem = (chave: string, um: string, muitos: string) => {
      const n = r[chave];
      return typeof n === "number" ? plural(n, um, muitos) : undefined;
    };
    const conta = [
      contagem("pontos_de_erro", "ponto de erro", "pontos de erro"),
      contagem("sinais_lidos", "sinal lido", "sinais lidos"),
      contagem("oportunidades", "oportunidade avaliada", "oportunidades avaliadas"),
      contagem("acoes", "ação avaliada", "ações avaliadas"),
      contagem("recomendadas", "recomendada", "recomendadas"),
    ].filter(has);
    return {
      title: readoutTitle(limpo),
      lead: text(r.lead),
      leadNote: conta.join(" · ") || undefined,
      meta: limpo.meta,
    };
  },
});

/* ── números do problema ─────────────────────────────────────────────────── */

export const numerosDoProblema = modulo<Dados, { numeros: DiagnosticoNumero[] }>({
  rotulo: "Números do problema",
  secao: "diagnostico.numeros",
  aba: "diagnostico",
  componente: NumerosEmDestaque,
  adapter: ({ limpo }, opcoes) => {
    const numeros = list(limpo.diagnostico?.numeros).filter((n) => has(n.valor) && has(n.rotulo));
    return numeros.length > 0 ? { numeros: topo(numeros, opcoes?.limite) } : null;
  },
});

/* ── pontos de erro da jornada ───────────────────────────────────────────── */

/** A fatia do problema que o ponto explica, em barra. A régua é 0 a 100: a
    soma dos pontos fecha o problema inteiro, e a barra mostra a parte de cada. */
export function Participacao({ valor }: { valor: number }) {
  const largura = Math.min(100, Math.max(0, valor));
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-28 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${largura}%` }} />
      </div>
      <span className="text-caption tabular-nums text-muted-foreground">{valor}%</span>
    </div>
  );
}

/** Fechado, o ponto de erro é o dado que entra errado e, sob ele, a linha de
    identificação: a etapa da jornada à esquerda, o peso e a fatia do problema à
    direita. Os cinco cabem na dobra e o leitor escolhe onde descer. Aberto traz
    o que acontece, a causa e a consequência. O código do ponto (Erro 1, Erro 2)
    abre a linha de identificação, com o ícone de alerta: é por ele que a
    oportunidade diz o que ataca. */
function PontoDeErro({
  id,
  passo,
  dado,
  o_que_acontece,
  causa,
  consequencia,
  peso,
  participacao,
  rotuloCausa = "Causa",
  rotuloConsequencia = "Consequência",
  neutro = false,
}: DiagnosticoPontoDeErro & VariacaoDoPonto) {
  const fatia = num(participacao);
  return (
    <ExpandableCard
      header={
        <h3 className="text-body font-semibold text-foreground">{dado}</h3>
      }
    >
      {(open) => (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {has(id) && (
                <span
                  className={cn(
                    "flex items-center gap-1 text-xs font-medium",
                    neutro ? "text-muted-foreground" : "text-warning",
                  )}
                >
                  {!neutro && <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />}
                  {id}
                </span>
              )}
              {has(passo) && <Badge variant="default">{passo}</Badge>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {has(peso) && <span className="text-caption text-muted-foreground">{peso}</span>}
              {fatia !== null && <Participacao valor={fatia} />}
            </div>
          </div>
          {open && (
            <>
              <p className="text-body leading-relaxed text-foreground/90">
                <TextoComFontes>{o_que_acontece}</TextoComFontes>
              </p>
              <Campo rotulo={rotuloCausa}>{causa}</Campo>
              <Campo rotulo={rotuloConsequencia}>{consequencia}</Campo>
            </>
          )}
        </div>
      )}
    </ExpandableCard>
  );
}

/** O que muda no card quando outra forma o reaproveita: o nome dos dois campos
    do corpo e o tom do código. Neutro, o código perde o alerta: a etapa de uma
    solução não é um erro. */
interface VariacaoDoPonto {
  rotuloCausa?: string;
  rotuloConsequencia?: string;
  neutro?: boolean;
}

export interface PontosProps extends VariacaoDoPonto {
  /** O título da lista que fecha a seção, quando não são achados dos dados. */
  rotuloAchados?: string;
  /** O título da seção. A peça serve a outra forma de entregável com outro
      nome para o mesmo desenho (o ponto em que a jornada quebra). */
  titulo?: string;
  sintese?: string;
  pontos: DiagnosticoPontoDeErro[];
  /** Um parágrafo com título entre os cards e a lista do fim: o produto
      mínimo da jornada da solução (14/10), o que vai ao teste primeiro. */
  fecho?: { rotulo: string; texto: string };
  achados: string[];
}

function PontosDeErroDaJornada({
  titulo = "Onde o dado entra errado",
  sintese,
  pontos,
  fecho,
  achados,
  rotuloAchados = "O que os dados mostram",
  rotuloCausa,
  rotuloConsequencia,
  neutro,
}: PontosProps) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={MapPinned}>{titulo}</Titulo>
      {has(sintese) && (
        <p className="text-body leading-relaxed text-foreground/90">
          <TextoComFontes>{sintese}</TextoComFontes>
        </p>
      )}
      <div className="flex flex-col gap-4">
        {pontos.map((p, i) => (
          <PontoDeErro
            key={p.id || i}
            {...p}
            rotuloCausa={rotuloCausa}
            rotuloConsequencia={rotuloConsequencia}
            neutro={neutro}
          />
        ))}
      </div>
      {fecho && has(fecho.texto) && (
        <div className="flex flex-col gap-2">
          <h3 className="text-small font-semibold text-foreground">{fecho.rotulo}</h3>
          <p className="text-small leading-relaxed text-foreground/90">
            <TextoComFontes>{fecho.texto}</TextoComFontes>
          </p>
        </div>
      )}
      {achados.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-small font-semibold text-foreground">{rotuloAchados}</h3>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-small text-muted-foreground">
            {achados.map((a, i) => (
              <li key={`${i}-${a.slice(0, 24)}`} className="leading-relaxed">
                <TextoComFontes>{a}</TextoComFontes>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export const pontosDeErroDaJornada = modulo<Dados, PontosProps>({
  rotulo: "Pontos de erro da jornada",
  secao: "diagnostico.pontos + sintese + achados",
  aba: "diagnostico",
  componente: PontosDeErroDaJornada,
  adapter: ({ raw }, opcoes) => {
    const d = raw.diagnostico ?? ({} as Dados["diagnostico"]);
    const pontos = list(d.pontos).filter((p) => has(p.dado) && has(p.o_que_acontece));
    if (pontos.length === 0) return null;
    return {
      sintese: text(d.sintese),
      pontos: topo(pontos, opcoes?.limite),
      achados: list(d.achados).filter(has),
      titulo: opcoes?.rotulos?.titulo,
    };
  },
});

/* ── matriz de impacto ───────────────────────────────────────────────────── */

interface MatrizProps {
  criterios: ReadoutCriterio[];
  matriz: ReadoutMatrizRow[];
  /** O nome da coluna das linhas, quando o layout dá outro. */
  linha?: string;
  /** O título da seção, quando o layout dá outro. */
  titulo?: string;
}

/** A matriz é a conta que ordena as oportunidades: uma nota por lente de
    impacto, com o mesmo peso. As lentes são as que o squad declarou, na ordem
    em que vieram; nada aqui as renomeia ou reordena. */
export const matrizDeImpacto = modulo<Dados, MatrizProps>({
  rotulo: "Matriz de impacto",
  secao: "decisao.criterios + decisao.matriz",
  aba: "oportunidades",
  componente: ({ criterios, matriz, linha = "Oportunidade", titulo = "Priorização por lente de impacto" }) => (
    <PriorityMatrix title={titulo} rowLabel={linha} criterios={criterios} matriz={matriz} />
  ),
  adapter: ({ limpo }, opcoes) => {
    const criterios = list(limpo.decisao?.criterios).filter((c) => has(c.nome));
    const matriz = list(limpo.decisao?.matriz).filter((m) => has(m.ideia));
    // A grade só diz algo com pelo menos duas oportunidades pontuadas.
    const pontuadas = matriz.filter((m) => list(m.celulas).some((c) => num(c) !== null));
    if (criterios.length === 0 || pontuadas.length < 2) return null;
    return {
      criterios,
      matriz: topo(matriz, opcoes?.limite),
      linha: opcoes?.rotulos?.linha,
      titulo: opcoes?.rotulos?.titulo,
    };
  },
});

/* ── oportunidades de melhoria ───────────────────────────────────────────── */

/** A oportunidade é o card de conceito do comitê (`ConceptCard`, em
    `comite.tsx`): o mesmo accordion, o mesmo bullet do ranking e da matriz.
    Fechada mostra nome, nota, a mudança em duas linhas e o próximo passo;
    aberta traz a mudança inteira, o porquê e os pontos de erro que ela ataca. */
function Oportunidade({ o, posicao, recomendada }: { o: DiagnosticoOportunidade; posicao: number; recomendada: boolean }) {
  const score = num(o.score);
  const ataca = list(o.ataca);
  return (
    <ExpandableCard
      marker="dot"
      header={
        <div className="flex items-start gap-2">
          <CatDot index={posicao - 1} className="mt-0.5" />
          <h3 className="min-w-0 flex-1 text-body font-semibold text-foreground">{o.nome}</h3>
          {recomendada && (
            <Badge variant="success" size="2xs" className="shrink-0">
              Recomendada
            </Badge>
          )}
          {score !== null && (
            <Badge variant="secondary" size="2xs" className="shrink-0">
              Nota {score}
            </Badge>
          )}
        </div>
      }
    >
      {(open) => (
        <div className="flex flex-col gap-2.5">
          <p className={cn("text-small leading-relaxed text-muted-foreground", !open && "line-clamp-2")}>
            {/* Fechada, sem chip: o texto está cortado em duas linhas e o chip
                apontaria para a fonte de um trecho que o leitor não chegou a ler. */}
            {open ? <TextoComFontes>{o.conceito}</TextoComFontes> : cleanRefs(text(o.conceito) ?? "")}
          </p>
          {has(o.justificativa) && (
            <TermPair term="Por que" className={cn(!open && "hidden")}>
              <TextoComFontes>{o.justificativa}</TextoComFontes>
            </TermPair>
          )}
          {ataca.length > 0 && (
            <p className={cn("text-caption text-muted-foreground", !open && "hidden")}>Ataca: {ataca.join(" · ")}</p>
          )}
          {has(o.proximo_passo) && (
            <LabeledBlock layout="side" label="Próximo passo">
              {cleanRefs(text(o.proximo_passo) ?? "")}
            </LabeledBlock>
          )}
        </div>
      )}
    </ExpandableCard>
  );
}

interface OportunidadesProps {
  oportunidades: DiagnosticoOportunidade[];
  recomendadas: string[];
  /** O título da seção, quando o layout dá outro. */
  titulo?: string;
}

function OportunidadesDeMelhoria({ oportunidades, recomendadas, titulo = "Oportunidades de melhoria" }: OportunidadesProps) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={Lightbulb}>{titulo}</Titulo>
      <div className="flex flex-col gap-4">
        {oportunidades.map((o, i) => (
          <Oportunidade
            key={`${o.nome}-${i}`}
            o={o}
            posicao={num(o.rank) ?? i + 1}
            recomendada={recomendadas.includes(o.nome)}
          />
        ))}
      </div>
    </section>
  );
}

export const oportunidadesDeMelhoria = modulo<Dados, OportunidadesProps>({
  rotulo: "Oportunidades de melhoria",
  secao: "conceitos",
  aba: "oportunidades",
  componente: OportunidadesDeMelhoria,
  adapter: ({ raw, limpo }, opcoes) => {
    // A prosa vem crua, com as tags; o nome vem limpo, porque casa com a
    // matriz, com o ranking e com a lista de recomendadas. O casamento é por
    // índice e por isso acontece antes do filtro.
    const crus = list(raw.conceitos);
    const oportunidades = list(limpo.conceitos)
      .map((c, i) => ({
        ...c,
        conceito: crus[i]?.conceito ?? c.conceito,
        justificativa: crus[i]?.justificativa ?? c.justificativa,
        proximo_passo: crus[i]?.proximo_passo ?? c.proximo_passo,
      }))
      .filter((c) => has(c.nome) && has(c.conceito));
    if (oportunidades.length === 0) return null;
    const recomendadas = list(limpo.recomendacao?.recomendados)
      .map((r) => r.conceito)
      .filter(has);
    return { oportunidades: topo(oportunidades, opcoes?.limite), recomendadas, titulo: opcoes?.rotulos?.titulo };
  },
});

/* ── fora do escopo ──────────────────────────────────────────────────────── */

function ForaDoEscopo({ itens }: { itens: ReadoutEliminado[] }) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={Ban}>Fora do escopo</Titulo>
      <ul className="flex flex-col gap-2.5">
        {itens.map((e, i) => (
          <li key={`${i}-${e.conceito}`} className="flex flex-col gap-0.5">
            <span className="text-small font-medium text-foreground">{e.conceito}</span>
            {has(e.motivo) && <span className="text-caption text-muted-foreground">{e.motivo}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export const foraDoEscopo = modulo<Dados, { itens: ReadoutEliminado[] }>({
  rotulo: "Fora do escopo",
  secao: "decisao.eliminados",
  aba: "oportunidades",
  componente: ForaDoEscopo,
  adapter: ({ limpo }) => {
    const itens = list(limpo.decisao?.eliminados).filter((e) => has(e.conceito));
    return itens.length > 0 ? { itens } : null;
  },
});

/* ── estimativa por melhoria ─────────────────────────────────────────────── */

function LinhaDaEstimativa({ ordem, melhoria, beneficio, custo, prazo, como_se_chega, risco }: DiagnosticoEstimativaItem) {
  return (
    <>
      <tr className="align-top">
        <td className="px-3 pt-3 text-small font-medium text-foreground">
          {has(ordem) && <span className="text-muted-foreground">{ordem}. </span>}
          {melhoria}
        </td>
        <td className="px-3 pt-3 text-small tabular-nums text-foreground/90">{beneficio}</td>
        <td className="px-3 pt-3 text-small tabular-nums text-foreground/90">{custo}</td>
        <td className="px-3 pt-3 text-small text-foreground/90">{prazo}</td>
      </tr>
      {/* A conta e o risco ficam sob a linha, na largura inteira: é o que
          deixa cada número com a premissa à vista, e não numa nota de rodapé. */}
      <tr className="border-b border-border/40 align-top">
        <td colSpan={4} className="px-3 pb-3 pt-1.5">
          <div className="flex flex-col gap-1">
            {has(como_se_chega) && (
              <p className="text-caption leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground/80">Como se chega:</span>{" "}
                <TextoComFontes>{como_se_chega}</TextoComFontes>
              </p>
            )}
            {has(risco) && (
              <p className="text-caption leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground/80">O que pode reduzir:</span>{" "}
                <TextoComFontes>{risco}</TextoComFontes>
              </p>
            )}
          </div>
        </td>
      </tr>
    </>
  );
}

/** Os textos da estimativa que mudam com o vocabulário da forma: o título da
    seção, o nome do item, o nome do ganho na coluna e no total. O total tem
    rótulo à parte porque divide a grade com o efeito no indicador, e o efeito
    leva o nome que o cliente dá ao indicador (no diagnóstico, o KR). */
interface RotulosDaEstimativa {
  titulo?: string;
  item?: string;
  ganho?: string;
  ganhoTotal?: string;
  colunaPrazo?: string;
  efeito?: string;
}

/** O KR em números (14/10): aonde o cenário base leva o indicador, em destaque,
    e numa linha o nome do indicador, de onde ele sai e a meta. A frase do
    `efeito`, quando vem, fica embaixo como leitura: o volume por trás e o que
    falta, que os números não dizem. Sem `kr`, o `efeito` é o valor do bloco. */
function KrDaProposta({ kr, efeito }: { kr: NonNullable<DiagnosticoEstimativa["kr"]>; efeito?: string }) {
  const linha = [kr.indicador, has(kr.de) ? `de ${kr.de}` : undefined, has(kr.meta) ? `meta ${kr.meta}` : undefined]
    .filter(has)
    .join(" · ");
  return (
    <div className="flex flex-col gap-1">
      <span className="text-2xl font-semibold leading-none tracking-tight tabular-nums text-foreground">{kr.para}</span>
      <span className="text-caption text-muted-foreground">{linha}</span>
      {has(efeito) && <span className="text-caption leading-relaxed text-foreground/80">{efeito}</span>}
    </div>
  );
}

function EstimativaPorMelhoria({
  horizonte,
  itens,
  total,
  kr,
  cenario_conservador,
  titulo = "Benefício, custo e prazo",
  item = "Melhoria",
  ganho = "Benefício",
  ganhoTotal = ganho,
  colunaPrazo = "Prazo",
  efeito = "Efeito",
}: DiagnosticoEstimativa & RotulosDaEstimativa) {
  const efeitoEmProsa = text(total?.efeito);
  const totais: { rotulo: string; valor: ReactNode }[] = [
    { rotulo: ganhoTotal, valor: text(total?.beneficio) },
    { rotulo: "Custo", valor: text(total?.custo) },
    { rotulo: "Retorno", valor: text(total?.retorno) },
    kr && has(kr.indicador) && has(kr.para)
      ? { rotulo: efeito, valor: <KrDaProposta kr={kr} efeito={efeitoEmProsa} /> }
      : { rotulo: efeito, valor: efeitoEmProsa },
  ].filter((t) => t.valor !== undefined);
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Titulo icon={Coins}>{titulo}</Titulo>
        {has(horizonte) && <p className="pl-6 text-caption text-muted-foreground">{horizonte}</p>}
      </div>
      <div className="overflow-x-auto rounded-lg">
        <table className="w-full border-collapse">
          <ColumnBands count={4} />
          <thead>
            <tr className="border-b border-border/60 text-left align-bottom text-caption">
              <th className="min-w-[180px] px-3 py-2.5 font-medium text-muted-foreground">{item}</th>
              <th className="px-3 py-2.5 font-medium text-muted-foreground">{ganho}</th>
              <th className="px-3 py-2.5 font-medium text-muted-foreground">Custo</th>
              <th className="px-3 py-2.5 font-medium text-muted-foreground">{colunaPrazo}</th>
            </tr>
          </thead>
          <tbody>
            {itens.map((item, i) => (
              <LinhaDaEstimativa key={`${i}-${item.melhoria}`} {...item} />
            ))}
          </tbody>
        </table>
      </div>
      {totais.length > 0 && (
        <dl className="grid gap-3 sm:grid-cols-2">
          {totais.map((t) => (
            <div key={t.rotulo} className="flex flex-col gap-0.5 rounded-lg border border-border/60 p-4">
              <dt className="text-caption text-muted-foreground">{t.rotulo}</dt>
              <dd className="text-small font-medium text-foreground">{t.valor}</dd>
            </div>
          ))}
        </dl>
      )}
      {has(cenario_conservador) && (
        <p className="text-small leading-relaxed text-foreground/90">
          <span className="font-medium text-foreground">Cenário conservador:</span>{" "}
          <TextoComFontes>{cenario_conservador}</TextoComFontes>
        </p>
      )}
    </section>
  );
}

export const estimativaPorMelhoria = modulo<Dados, DiagnosticoEstimativa & RotulosDaEstimativa>({
  rotulo: "Estimativa por melhoria",
  secao: "estimativa",
  aba: "proposta",
  componente: EstimativaPorMelhoria,
  adapter: ({ raw }, opcoes) => {
    const e = raw.estimativa ?? ({} as DiagnosticoEstimativa);
    const itens = list(e.itens).filter((i) => has(i.melhoria) && (has(i.beneficio) || has(i.custo) || has(i.prazo)));
    if (itens.length === 0) return null;
    const r = opcoes?.rotulos;
    return {
      ...e,
      itens: topo(itens, opcoes?.limite),
      titulo: r?.titulo,
      item: r?.item,
      ganho: r?.ganho,
      ganhoTotal: r?.ganhoTotal,
      colunaPrazo: r?.prazo,
      efeito: r?.efeito,
    };
  },
});

/* ── premissas da estimativa ─────────────────────────────────────────────── */

const ESTADO_DA_PREMISSA: Record<string, { rotulo: string; variant: "success" | "info" | "warning" }> = {
  confirmada: { rotulo: "Confirmada", variant: "success" },
  ajustada: { rotulo: "Ajustada na validação", variant: "info" },
  a_confirmar: { rotulo: "A confirmar", variant: "warning" },
};

function PremissasDaEstimativa({ itens }: { itens: DiagnosticoPremissa[] }) {
  return (
    <SecaoDeItens
      icon={ListChecks}
      titulo="Premissas da estimativa"
      cabecalho={<Titulo icon={ListChecks}>Premissas da estimativa</Titulo>}
      itens={itens}
      className="flex flex-col gap-3"
    >
      {(p, i) => {
        const estado = ESTADO_DA_PREMISSA[p.estado ?? ""];
        return (
          <li key={p.id || i} className="flex flex-col gap-1 border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-2">
              {has(p.id) && <span className="text-caption font-medium text-muted-foreground">{p.id}</span>}
              <span className="text-small font-medium text-foreground">{p.premissa}</span>
              {estado && <Badge variant={estado.variant}>{estado.rotulo}</Badge>}
            </div>
            {has(p.valor) && (
              <p className="text-small leading-relaxed text-foreground/90">
                <TextoComFontes>{p.valor}</TextoComFontes>
              </p>
            )}
            {has(p.origem) && <p className="text-caption text-muted-foreground">Origem: {p.origem}</p>}
          </li>
        );
      }}
    </SecaoDeItens>
  );
}

export const premissasDaEstimativa = modulo<Dados, { itens: DiagnosticoPremissa[] }>({
  rotulo: "Premissas da estimativa",
  secao: "premissas",
  aba: "processo",
  componente: PremissasDaEstimativa,
  adapter: ({ raw }) => {
    const itens = list(raw.premissas).filter((p) => has(p.premissa));
    return itens.length > 0 ? { itens } : null;
  },
});

/* ── validações humanas ──────────────────────────────────────────────────── */

function ValidacoesHumanas({ itens }: { itens: DiagnosticoValidacao[] }) {
  return (
    <SecaoDeItens
      icon={ClipboardCheck}
      titulo="Validações humanas da sessão"
      cabecalho={<Titulo icon={ClipboardCheck}>Validações humanas da sessão</Titulo>}
      itens={itens}
      className="flex flex-col gap-3"
    >
      {(v, i) => (
        // Sem caixa própria: numa linha de accordion ela seria um card dentro de
        // outro, e o filete entre os itens já separa.
        <li
          key={`${i}-${v.fase}`}
          className="flex flex-col gap-1.5 border-t border-border/60 pt-3 first:border-t-0 first:pt-0"
        >
          <span className="text-caption font-medium text-muted-foreground">{v.fase}</span>
          <p className="text-small font-semibold text-foreground">{v.pergunta}</p>
          <p className="flex items-start gap-1.5 text-small leading-relaxed text-foreground/90">
            <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
            <span>
              <span className="font-medium text-foreground">Respondido:</span> {v.resposta}
            </span>
          </p>
          {has(v.efeito) && (
            <p className="text-caption leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground/80">O que mudou:</span> {v.efeito}
            </p>
          )}
        </li>
      )}
    </SecaoDeItens>
  );
}

export const validacoesHumanas = modulo<Dados, { itens: DiagnosticoValidacao[] }>({
  rotulo: "Validações humanas",
  secao: "validacoes",
  aba: "processo",
  componente: ValidacoesHumanas,
  adapter: ({ limpo }) => {
    const itens = list(limpo.validacoes).filter((v) => has(v.pergunta) && has(v.resposta));
    return itens.length > 0 ? { itens } : null;
  },
});

/* ── referências de mercado (13/10) ──────────────────────────────────────── */

interface MercadoProps {
  referencias: DiagnosticoReferencia[];
  lacuna?: string;
  titulo?: string;
}

/** O que o mercado faz com o mesmo problema: uma linha por referência (par,
    concorrente, norma, serviço), o que ela faz e o que isso diz da hipótese
    de causa. A lacuna de oferta fecha: o que ninguém faz e a área poderia. */
function ReferenciasDeMercado({ referencias, lacuna, titulo = "O que o mercado faz" }: MercadoProps) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={Globe}>{titulo}</Titulo>
      <ul className="flex flex-col gap-3">
        {referencias.map((r, i) => (
          <li key={r.id || i} className="flex flex-col gap-1 border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-2">
              {has(r.id) && <span className="text-caption font-medium text-muted-foreground">{r.id}</span>}
              <span className="text-small font-medium text-foreground">{r.referencia}</span>
            </div>
            <p className="text-small leading-relaxed text-foreground/90">
              <TextoComFontes>{r.o_que_faz}</TextoComFontes>
            </p>
            <Campo rotulo="O que diz da hipótese">{r.o_que_diz}</Campo>
          </li>
        ))}
      </ul>
      {has(lacuna) && <Campo rotulo="Lacuna de oferta">{lacuna}</Campo>}
    </section>
  );
}

export const referenciasDeMercado = modulo<Dados, MercadoProps>({
  rotulo: "Referências de mercado",
  secao: "mercado",
  aba: "diagnostico",
  componente: ReferenciasDeMercado,
  adapter: ({ raw, limpo }, opcoes) => {
    // A prosa vem crua, com as tags; o nome da referência vem limpo.
    const crus = list(raw.mercado?.referencias);
    const referencias = list(limpo.mercado?.referencias)
      .map((r, i) => ({ ...r, o_que_faz: crus[i]?.o_que_faz ?? r.o_que_faz, o_que_diz: crus[i]?.o_que_diz ?? r.o_que_diz }))
      .filter((r) => has(r.referencia) && has(r.o_que_faz));
    if (referencias.length === 0) return null;
    return { referencias: topo(referencias, opcoes?.limite), lacuna: text(raw.mercado?.lacuna_de_oferta), titulo: opcoes?.rotulos?.titulo };
  },
});

/* ── leitura para o comitê (13/10) ───────────────────────────────────────── */

/** A ideia nos critérios do rito de priorização do cliente, um por coluna. É
    tradução das notas da matriz, e por isso é texto curto, nunca nota nova. */
function LeituraParaOComite({ criterios, linhas }: DiagnosticoComite) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={Scale}>Leitura para o comitê</Titulo>
      <div className="overflow-x-auto rounded-lg">
        <table className="w-full border-collapse">
          <ColumnBands count={criterios.length + 1} />
          <thead>
            <tr className="border-b border-border/60 text-left align-bottom text-caption">
              <th className="min-w-[160px] px-3 py-2.5 font-medium text-muted-foreground">Ideia</th>
              {criterios.map((c) => (
                <th key={c} className="px-3 py-2.5 font-medium text-muted-foreground">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={`${i}-${l.ideia}`} className="border-b border-border/40 align-top">
                <td className="px-3 py-2.5 text-small font-medium text-foreground">{l.ideia}</td>
                {criterios.map((c, j) => (
                  <td key={c} className="px-3 py-2.5 text-caption leading-relaxed text-foreground/90">
                    {l.valores[j] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export const leituraParaOComite = modulo<Dados, DiagnosticoComite>({
  rotulo: "Leitura para o comitê",
  secao: "comite",
  aba: "proposta",
  componente: LeituraParaOComite,
  adapter: ({ limpo }, opcoes) => {
    const criterios = list(limpo.comite?.criterios).filter(has);
    const linhas = list(limpo.comite?.linhas).filter((l) => has(l.ideia) && list(l.valores).some(has));
    if (criterios.length === 0 || linhas.length === 0) return null;
    return { criterios, linhas: topo(linhas, opcoes?.limite) };
  },
});

/* ── cenários por ideia (13/10) ──────────────────────────────────────────── */

const COLUNAS_DO_CENARIO: { chave: keyof DiagnosticoCenarioLinha; rotulo: string }[] = [
  { chave: "conservador", rotulo: "Conservador" },
  { chave: "base", rotulo: "Base" },
  { chave: "otimista", rotulo: "Otimista" },
];

/** Custo e prazo saíram do contrato em 14/10 (a estimativa por melhoria, que
    este módulo exige, já os traz, e as duas tabelas repetiam a coluna). A
    sessão gravada antes disso ainda pode trazê-los: a coluna só aparece quando
    alguma linha a tem. */
const COLUNAS_DE_CUSTO: typeof COLUNAS_DO_CENARIO = [
  { chave: "custo", rotulo: "Custo" },
  { chave: "prazo", rotulo: "Prazo" },
];

function colunasDoCenario(linhas: DiagnosticoCenarioLinha[], total?: DiagnosticoCenarioLinha) {
  const todas = total ? [...linhas, total] : linhas;
  return [...COLUNAS_DO_CENARIO, ...COLUNAS_DE_CUSTO.filter((c) => todas.some((l) => has(l[c.chave])))];
}

/** O benefício de cada ideia nos três cenários, com custo e prazo, e o total
    na última linha. A condição de cada cenário vem embaixo, com a fonte. */
/** O título e o nome da linha vêm do layout quando a forma reaproveita o
    bloco com outro vocabulário (no business case a linha é a hipótese). */
interface CenariosProps extends DiagnosticoCenarios {
  titulo?: string;
  linha?: string;
}

function CenariosPorIdeia({ condicoes, linhas, total, titulo, linha }: CenariosProps) {
  const condicao = [
    { rotulo: "Conservador", valor: condicoes?.conservador },
    { rotulo: "Base", valor: condicoes?.base },
    { rotulo: "Otimista", valor: condicoes?.otimista },
  ].filter((c) => has(c.valor));
  const colunas = colunasDoCenario(linhas, total);
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={TrendingUp}>{titulo ?? "Cenários por ideia"}</Titulo>
      <div className="overflow-x-auto rounded-lg">
        <table className="w-full border-collapse">
          <ColumnBands count={colunas.length + 1} />
          <thead>
            <tr className="border-b border-border/60 text-left align-bottom text-caption">
              <th className="min-w-[160px] px-3 py-2.5 font-medium text-muted-foreground">{linha ?? "Ideia"}</th>
              {colunas.map((c) => (
                <th key={c.chave} className="px-3 py-2.5 font-medium text-muted-foreground">
                  {c.rotulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={`${i}-${l.ideia}`} className="border-b border-border/40 align-top">
                <td className="px-3 py-2.5 text-small font-medium text-foreground">{l.ideia}</td>
                {colunas.map((c) => (
                  <td key={c.chave} className="px-3 py-2.5 text-small tabular-nums text-foreground/90">
                    {text(l[c.chave]) ?? ""}
                  </td>
                ))}
              </tr>
            ))}
            {total && (
              <tr className="align-top">
                <td className="px-3 py-2.5 text-small font-semibold text-foreground">Total</td>
                {colunas.map((c) => (
                  <td key={c.chave} className="px-3 py-2.5 text-small font-semibold tabular-nums text-foreground">
                    {text(total[c.chave]) ?? ""}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {condicao.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {condicao.map((c) => (
            <Campo key={c.rotulo} rotulo={c.rotulo}>
              {c.valor}
            </Campo>
          ))}
        </div>
      )}
    </section>
  );
}

export const cenariosPorIdeia = modulo<Dados, CenariosProps>({
  rotulo: "Cenários por ideia",
  secao: "cenarios",
  aba: "proposta",
  componente: CenariosPorIdeia,
  adapter: ({ raw, limpo }, opcoes) => {
    const linhas = list(limpo.cenarios?.linhas).filter((l) => has(l.ideia) && (has(l.base) || has(l.conservador) || has(l.otimista)));
    if (linhas.length === 0) return null;
    const total = limpo.cenarios?.total;
    return {
      // As condições são prosa com fonte; as células são número e casam limpas.
      condicoes: raw.cenarios?.condicoes,
      linhas: topo(linhas, opcoes?.limite),
      total: total && has(total.ideia ?? total.base) ? total : undefined,
      titulo: opcoes?.rotulos?.titulo,
      linha: opcoes?.rotulos?.linha,
    };
  },
});

/* ── ficha de ideação (13/10) ────────────────────────────────────────────── */

function Itens({ rotulo, itens }: { rotulo: string; itens: string[] }) {
  if (itens.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-small font-medium text-foreground">{rotulo}</span>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-small text-foreground/90">
        {itens.map((r, i) => (
          <li key={`${i}-${r.slice(0, 24)}`} className="leading-relaxed">
            <TextoComFontes>{r}</TextoComFontes>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A ficha de uma ideia escolhida, no formato que o rito de priorização do
    cliente recebe: regras de negócio, escopo e o que fica fora dele,
    requisitos funcionais, as premissas (o que precisa estar de pé para a ideia
    andar; na amostra do cliente, de 14/10, "premissas" é isso, e por isso o
    campo `dependencias` leva esse nome), implantação e como medir.
    Fechada mostra o escopo em duas linhas; aberta, a ficha inteira. A primeira
    entra aberta (14/10): numa apresentação a seção lia só três escopos, e o
    que o rito recebe (regras, requisitos, premissas) ficava atrás do clique. */
function FichaDeIdeacao({
  aberta = false,
  ideia,
  regras_de_negocio,
  escopo,
  fora_desta_ideia,
  requisitos_funcionais,
  dependencias,
  implantacao,
  como_medir,
}: DiagnosticoDetalhe & { aberta?: boolean }) {
  return (
    <ExpandableCard defaultOpen={aberta} header={<h3 className="text-body font-semibold text-foreground">{ideia}</h3>}>
      {(open) => (
        <div className="flex flex-col gap-3">
          {has(escopo) && (
            <p className={cn("text-small leading-relaxed text-foreground/90", !open && "line-clamp-2")}>
              {open ? <TextoComFontes>{escopo}</TextoComFontes> : cleanRefs(text(escopo) ?? "")}
            </p>
          )}
          {open && (
            <>
              <Itens rotulo="Regras de negócio" itens={list(regras_de_negocio).filter(has)} />
              <Itens rotulo="Requisitos funcionais" itens={list(requisitos_funcionais).filter(has)} />
              <Campo rotulo="Fora do escopo">{fora_desta_ideia}</Campo>
              <Campo rotulo="Premissas">{dependencias}</Campo>
              <Campo rotulo="Implantação">{implantacao}</Campo>
              <Campo rotulo="Como medir">{como_medir}</Campo>
            </>
          )}
        </div>
      )}
    </ExpandableCard>
  );
}

function FichasDeIdeacao({ fichas }: { fichas: DiagnosticoDetalhe[] }) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={ClipboardList}>Ficha de ideação</Titulo>
      <div className="flex flex-col gap-4">
        {fichas.map((f, i) => (
          <FichaDeIdeacao key={`${i}-${f.ideia}`} aberta={i === 0} {...f} />
        ))}
      </div>
    </section>
  );
}

export const fichaDeIdeacao = modulo<Dados, { fichas: DiagnosticoDetalhe[] }>({
  rotulo: "Ficha de ideação",
  secao: "detalhamento",
  aba: "proposta",
  componente: FichasDeIdeacao,
  adapter: ({ raw }, opcoes) => {
    const fichas = list(raw.detalhamento).filter(
      (f) => has(f.ideia) && (has(f.escopo) || list(f.regras_de_negocio).some(has) || list(f.requisitos_funcionais).some(has)),
    );
    return fichas.length > 0 ? { fichas: topo(fichas, opcoes?.limite) } : null;
  },
});

/* ── briefing da sessão (13/10) ──────────────────────────────────────────── */

/** O briefing da área, pergunta a pergunta: o que foi respondido e o que
    ficou em branco. A pergunta em branco volta para a área, nunca é suposta. */
function BriefingDaSessao({ itens }: { itens: DiagnosticoBriefingItem[] }) {
  const emBranco = itens.filter((i) => i.respondida === false).length;
  const titulo = emBranco > 0 ? `Briefing da área · ${plural(emBranco, "pergunta em branco", "perguntas em branco")}` : "Briefing da área";
  return (
    <SecaoDeItens
      icon={ListTodo}
      titulo={titulo}
      cabecalho={<Titulo icon={ListTodo}>{titulo}</Titulo>}
      itens={itens}
      className="flex flex-col gap-3"
    >
      {(b, i) => {
        const respondida = b.respondida !== false;
        return (
          <li key={`${i}-${b.pergunta}`} className="flex flex-col gap-1 border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
            <p className="flex items-start gap-1.5 text-small font-medium text-foreground">
              {respondida ? (
                <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
              ) : (
                <Circle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
              )}
              <span>{b.pergunta}</span>
              {!respondida && (
                <Badge variant="warning" size="2xs" className="shrink-0">
                  Em branco
                </Badge>
              )}
            </p>
            {has(b.o_que_veio) && (
              <p className="pl-5 text-small leading-relaxed text-foreground/90">
                <TextoComFontes>{b.o_que_veio}</TextoComFontes>
              </p>
            )}
          </li>
        );
      }}
    </SecaoDeItens>
  );
}

export const briefingDaSessao = modulo<Dados, { itens: DiagnosticoBriefingItem[] }>({
  rotulo: "Briefing da sessão",
  secao: "briefing",
  aba: "processo",
  componente: BriefingDaSessao,
  adapter: ({ raw }) => {
    const itens = list(raw.briefing).filter((b) => has(b.pergunta));
    return itens.length > 0 ? { itens } : null;
  },
});
