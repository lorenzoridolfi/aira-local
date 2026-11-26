/**
 * Os módulos da DESCOBERTA DE INICIATIVA e do BUSINESS CASE DO EXPERIMENTO: os
 * entregáveis de um squad que acompanha uma iniciativa de inovação antes de
 * haver dado. O primeiro diz onde o problema quebra, para quem, e se a solução
 * candidata serve; o segundo diz o que o experimento prova, com que indicador,
 * e se a conta fecha.
 *
 * As duas formas são o diagnóstico com proposta com outra frente, e por isso
 * este arquivo só traz o que elas têm de próprio: os dois cabeçalhos, os
 * perfis do cliente, a jornada da solução e os indicadores de sucesso. Os
 * perfis reusam o desenho da leitura da voz e a jornada reusa o card do ponto
 * de erro: muda o contrato no corpus e o texto dos rótulos, não o bloco. A
 * matriz, os cards, a estimativa, os riscos e a aba Processo são os do
 * diagnóstico, sem cópia.
 *
 * Toda prosa lê do `raw`, porque a fonte fica colada na frase
 * (`TextoComFontes`); nome, rótulo e contagem vêm do `limpo`. Cor só por
 * token; tamanho de texto pela escala do DS.
 */

import { LayoutTemplate, Target } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { ReadoutHeader, TextoComFontes } from "../components/readout-blocks";
import { has, list, plural, readoutTitle, text } from "../lib/readout";
import type { DiagnosticoPontoDeErro, DiagnosticoPropostaData } from "../lib/squad-engine";
import { Campo, pontosDeErroDaJornada, Titulo, type PontosProps } from "./diagnostico";
import { modulo, topo } from "./types";
import { leituraDaVoz, type LeituraProps } from "./voz";

type HeaderProps = Parameters<typeof ReadoutHeader>[0];

/* ── descoberta de iniciativa ────────────────────────────────────────────── */

/** Um perfil dentro de um público: como a pessoa fala, onde o perfil aparece
    mais e quanto se confia no retrato. */
export interface PerfilDoCliente {
  nome: string;
  como_fala?: string;
  onde_aparece?: string;
  confianca?: string;
}

/** Um público da iniciativa: quem deve, quem cobra, quem decide. */
export interface PublicoDoCliente {
  id?: string;
  nome: string;
  pergunta?: string;
  perfis: PerfilDoCliente[];
  nota?: string;
}

/** Espelho de `readout-descoberta-de-iniciativa.context.json` no corpus: o
    diagnóstico com proposta, com as alternativas no lugar das oportunidades,
    mais os perfis do cliente e a conta da descoberta no resumo. */
export interface DescobertaData extends DiagnosticoPropostaData {
  resumo: DiagnosticoPropostaData["resumo"] & {
    hipoteses?: number;
    alternativas?: number;
    a_confirmar?: number;
  };
  cliente: {
    sintese?: string;
    base?: string;
    publicos: PublicoDoCliente[];
    lacuna?: string;
  };
  prototipo?: Prototipo;
}

/** A linha menor do cabeçalho é a conta do documento. Ela diz quanto do que
    está escrito ainda é premissa, que é o que o leitor de uma descoberta
    precisa saber antes de ler o resto. */
function conta(partes: (string | undefined)[]): string | undefined {
  return partes.filter(has).join(" · ") || undefined;
}

const numero = (n: unknown, um: string, muitos: string) => (typeof n === "number" ? plural(n, um, muitos) : undefined);

export const cabecalhoDaDescoberta = modulo<DescobertaData, HeaderProps>({
  rotulo: "Cabeçalho da descoberta",
  secao: "titulo + resumo",
  aba: "cabecalho",
  componente: ReadoutHeader,
  adapter: ({ limpo }) => {
    const r = limpo.resumo ?? {};
    return {
      title: readoutTitle(limpo),
      lead: text(r.lead),
      leadNote: conta([
        numero(r.hipoteses, "hipótese de quebra", "hipóteses de quebra"),
        numero(r.alternativas, "alternativa avaliada", "alternativas avaliadas"),
        numero(r.a_confirmar, "premissa a confirmar", "premissas a confirmar"),
      ]),
      meta: limpo.meta,
    };
  },
});

/** O mesmo desenho da leitura da voz: uma seção por público, uma linha por
    perfil, e aberta a seção a fala e onde o perfil aparece. O que muda é o
    contrato no corpus, que pede perfil e vocabulário em vez de categoria e
    contagem, e os rótulos da seção. */
export const perfisDoCliente = modulo<DescobertaData, LeituraProps>({
  rotulo: "Perfis do cliente",
  secao: "cliente",
  aba: "cliente",
  componente: leituraDaVoz.componente,
  adapter: ({ raw, limpo }, opcoes) => {
    const cru = raw.cliente ?? ({} as DescobertaData["cliente"]);
    const notas = list(cru.publicos);
    const dimensoes = list(limpo.cliente?.publicos)
      .map((p, i) => ({
        id: p.id,
        nome: p.nome,
        pergunta: p.pergunta,
        // A nota é prosa e vem crua, com as tags; o casamento é por índice.
        nota: notas[i]?.nota ?? p.nota,
        categorias: list(p.perfis)
          .filter((x) => has(x.nome))
          .map((x) => ({ nome: x.nome, verbatim: x.como_fala, concentra: x.onde_aparece, confianca: x.confianca })),
      }))
      .filter((d) => has(d.nome) && d.categorias.length > 0);
    if (dimensoes.length === 0) return null;
    return {
      titulo: "Quem é o cliente, comportamento e preferências",
      rotuloConcentra: "Onde aparece",
      rotuloNota: "O que limita o retrato",
      rotuloResto: "O que falta saber",
      sintese: text(cru.sintese),
      base: text(cru.base),
      dimensoes: topo(dimensoes, opcoes?.limite),
      semClassificacao: text(cru.lacuna),
    };
  },
});

/* ── protótipo de baixa resolução ────────────────────────────────────────── */

/** Um bloco de uma tela: o tipo diz o desenho, a largura quantas colunas da
    grade de seis ele ocupa, e os itens são os exemplos que aparecem dentro. */
export interface BlocoDoPrototipo {
  tipo?: string;
  largura?: string;
  rotulo: string;
  conteudo?: string;
  itens?: string[];
}

/** Uma tela do protótipo, com os blocos de cima para baixo. */
export interface TelaDoPrototipo {
  id?: string;
  nome: string;
  para_quem?: string;
  objetivo?: string;
  blocos: BlocoDoPrototipo[];
}

export interface Prototipo {
  sintese?: string;
  telas: TelaDoPrototipo[];
  o_que_testar?: string[];
}

const COLUNAS: Record<string, string> = {
  inteira: "col-span-6",
  metade: "col-span-6 md:col-span-3",
  terco: "col-span-6 md:col-span-2",
};

/** A linha cinza que faz as vezes de texto no wireframe. */
function Traco({ largura = "w-full" }: { largura?: string }) {
  return <span className={`block h-2 rounded-full bg-muted-foreground/20 ${largura}`} aria-hidden="true" />;
}

/** O miolo de cada tipo de bloco. É desenho de baixa resolução de propósito:
    caixa, traço e o texto de exemplo, nunca o componente real da tela. */
function MioloDoBloco({ tipo, itens }: { tipo: string; itens: string[] }) {
  const exemplos = itens.length > 0 ? itens : ["", "", ""];
  switch (tipo) {
    case "cabecalho":
      return (
        <div className="flex items-center justify-between gap-3">
          <Traco largura="w-1/3" />
          <span className="h-6 w-20 rounded-md border border-dashed border-border" aria-hidden="true" />
        </div>
      );
    case "filtros":
    case "botoes":
      return (
        <div className="flex flex-wrap gap-2">
          {exemplos.map((x, i) => (
            <span
              key={i}
              className={`rounded-md border px-2.5 py-1 text-caption text-muted-foreground ${
                tipo === "botoes" && i === 0 ? "border-foreground/40 bg-muted" : "border-dashed border-border"
              }`}
            >
              {x || "Opção"}
            </span>
          ))}
        </div>
      );
    case "numeros":
      return (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {exemplos.map((x, i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-md border border-dashed border-border p-2.5">
              <span className="text-body font-semibold text-muted-foreground">000</span>
              <span className="text-caption text-muted-foreground">{x}</span>
            </div>
          ))}
        </div>
      );
    case "tabela":
      return (
        <div className="flex flex-col">
          <div className="flex gap-3 border-b border-border pb-1.5">
            {[0, 1, 2].map((i) => (
              <Traco key={i} largura="w-1/4" />
            ))}
          </div>
          {exemplos.map((x, i) => (
            <div key={i} className="flex items-center gap-3 border-b border-dashed border-border py-1.5 last:border-b-0">
              <span className="flex-1 text-caption text-muted-foreground">{x}</span>
              <Traco largura="w-1/5" />
            </div>
          ))}
        </div>
      );
    case "grafico":
      return (
        <div className="flex h-20 items-end gap-2" aria-hidden="true">
          {[40, 70, 55, 90, 30, 65].map((h, i) => (
            <span key={i} className="flex-1 rounded-t-sm bg-muted-foreground/20" style={{ height: `${h}%` }} />
          ))}
        </div>
      );
    case "alerta":
      return (
        <div className="flex flex-col gap-1.5 rounded-md border border-foreground/30 bg-muted p-2.5">
          {exemplos.map((x, i) => (
            <span key={i} className="text-caption text-foreground">
              {x}
            </span>
          ))}
        </div>
      );
    case "formulario":
      return (
        <div className="flex flex-col gap-2">
          {exemplos.map((x, i) => (
            <div key={i} className="flex flex-col gap-1">
              <span className="text-caption text-muted-foreground">{x || "Campo"}</span>
              <span className="h-7 rounded-md border border-dashed border-border" aria-hidden="true" />
            </div>
          ))}
        </div>
      );
    case "texto":
      return (
        <div className="flex flex-col gap-1.5">
          <Traco />
          <Traco largura="w-5/6" />
          <Traco largura="w-2/3" />
        </div>
      );
    default:
      // lista e cartão: uma linha por exemplo, com o traço de apoio
      return (
        <ul className="flex flex-col gap-2">
          {exemplos.map((x, i) => (
            <li key={i} className="flex flex-col gap-1 border-b border-dashed border-border pb-2 last:border-b-0 last:pb-0">
              {x ? <span className="text-caption text-muted-foreground">{x}</span> : <Traco largura="w-3/4" />}
              <Traco largura="w-1/2" />
            </li>
          ))}
        </ul>
      );
  }
}

/** Uma tela em moldura de janela: o nome e para quem em cima, a grade de seis
    colunas embaixo. O que o bloco mostra fica abaixo da tela, em texto, para
    o wireframe não precisar carregar a explicação. */
function TelaWireframe({ tela }: { tela: TelaDoPrototipo }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {has(tela.id) && <span className="text-caption text-muted-foreground">{tela.id}</span>}
        <h3 className="text-small font-semibold text-foreground">{tela.nome}</h3>
        {has(tela.para_quem) && <span className="text-caption text-muted-foreground">{tela.para_quem}</span>}
      </div>
      {has(tela.objetivo) && (
        <p className="text-small text-muted-foreground">
          <TextoComFontes>{tela.objetivo}</TextoComFontes>
        </p>
      )}
      <div className="overflow-hidden rounded-lg border border-border bg-background">
        <div className="flex items-center gap-1.5 border-b border-border bg-muted px-3 py-2" aria-hidden="true">
          <span className="size-2 rounded-full bg-muted-foreground/30" />
          <span className="size-2 rounded-full bg-muted-foreground/30" />
          <span className="size-2 rounded-full bg-muted-foreground/30" />
        </div>
        <div className="grid grid-cols-6 gap-3 p-4">
          {tela.blocos.map((b, i) => (
            <div
              key={`${i}-${b.rotulo}`}
              className={`flex flex-col gap-2 rounded-md border border-dashed border-border p-3 ${COLUNAS[b.largura ?? ""] ?? COLUNAS.inteira}`}
            >
              <span className="text-caption font-medium text-foreground">{b.rotulo}</span>
              <MioloDoBloco tipo={b.tipo ?? "lista"} itens={list(b.itens).filter(has)} />
            </div>
          ))}
        </div>
      </div>
      <dl className="grid gap-1.5">
        {tela.blocos
          .filter((b) => has(b.conteudo))
          .map((b, i) => (
            <div key={`${i}-${b.rotulo}`} className="text-small text-muted-foreground">
              <dt className="inline font-medium text-foreground">
                {b.rotulo}
                {/[?!:]$/.test(b.rotulo) ? "" : ":"}
              </dt>{" "}
              <dd className="inline">
                <TextoComFontes>{b.conteudo!}</TextoComFontes>
              </dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

function PrototipoDeBaixaResolucao({ sintese, telas, oQueTestar }: { sintese?: string; telas: TelaDoPrototipo[]; oQueTestar: string[] }) {
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Titulo icon={LayoutTemplate}>Protótipo de baixa resolução</Titulo>
        {has(sintese) && (
          <p className="text-small text-muted-foreground">
            <TextoComFontes>{sintese}</TextoComFontes>
          </p>
        )}
      </div>
      {telas.map((t, i) => (
        <TelaWireframe key={`${i}-${t.nome}`} tela={t} />
      ))}
      {oQueTestar.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-border/60 p-4">
          <span className="text-small font-medium text-foreground">O que o pré-teste responde</span>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-small text-muted-foreground">
            {oQueTestar.map((q, i) => (
              <li key={i}>
                <TextoComFontes>{q}</TextoComFontes>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export const prototipoDeBaixaResolucao = modulo<DescobertaData, Parameters<typeof PrototipoDeBaixaResolucao>[0]>({
  rotulo: "Protótipo de baixa resolução",
  secao: "prototipo",
  aba: "prototipo",
  componente: PrototipoDeBaixaResolucao,
  adapter: ({ raw }) => {
    // Tudo cru: rótulo e exemplo são curtos, e a prosa leva a fonte colada.
    const p = raw.prototipo;
    const telas = list(p?.telas)
      .map((t) => ({ ...t, blocos: list(t.blocos).filter((b) => has(b.rotulo)) }))
      .filter((t) => has(t.nome) && t.blocos.length > 0);
    if (telas.length === 0) return null;
    return { sintese: text(p?.sintese), telas, oQueTestar: list(p?.o_que_testar).filter(has) };
  },
});

/* ── business case do experimento ────────────────────────────────────────── */

/** Uma etapa da solução, do dado de entrada à decisão que muda. */
export interface EtapaDaSolucao {
  id?: string;
  quem?: string;
  etapa: string;
  o_que_acontece: string;
  quem_decide?: string;
  o_que_pode_falhar?: string;
}

/** Um indicador do experimento. O tipo separa o que se quer mover (resultado),
    o que não pode piorar (guarda) e o que diz se a solução lê certo
    (qualidade). */
export interface IndicadorDeSucesso {
  nome: string;
  tipo?: string;
  linha_de_base?: string;
  meta?: string;
  como_medir?: string;
}

/** Espelho de `readout-case-do-experimento.context.json` no corpus. As chaves
    que o case divide com o diagnóstico (matriz, cards, estimativa, riscos e a
    aba Processo) são lidas pelos módulos de lá; `plano` é lido pelo plano de
    teste da ideação. O tipo estende o diagnóstico para caber em
    `DeliverableData`, mas o case não traz `diagnostico`: no lugar dos pontos
    de erro ele tem a jornada da solução. */
export interface CaseData extends DiagnosticoPropostaData {
  resumo: DiagnosticoPropostaData["resumo"] & {
    hipoteses?: number;
    indicadores?: number;
    a_confirmar?: number;
  };
  solucao: {
    sintese?: string;
    etapas: EtapaDaSolucao[];
    /** O recorte que vai ao teste primeiro e o roteiro do que fica para
        depois (14/10): o produto mínimo que o gate 3 pede. */
    produto_minimo?: string;
    dependencias?: string[];
  };
  indicadores: IndicadorDeSucesso[];
}

export const cabecalhoDoCase = modulo<CaseData, HeaderProps>({
  rotulo: "Cabeçalho do case",
  secao: "titulo + resumo",
  aba: "cabecalho",
  componente: ReadoutHeader,
  adapter: ({ limpo }) => {
    const r = limpo.resumo ?? {};
    return {
      title: readoutTitle(limpo),
      lead: text(r.lead),
      leadNote: conta([
        numero(r.hipoteses, "hipótese escolhida", "hipóteses escolhidas"),
        numero(r.indicadores, "indicador", "indicadores"),
        numero(r.a_confirmar, "premissa a confirmar", "premissas a confirmar"),
      ]),
      meta: limpo.meta,
    };
  },
});

/** O card é o do ponto de erro, em tom neutro: a etapa não é um alerta. O
    selo diz quem atua, e aberto o card traz o que acontece, quem decide e o
    que pode falhar. As dependências fecham a seção, onde o diagnóstico põe os
    achados. */
export const jornadaDaSolucao = modulo<CaseData, PontosProps>({
  rotulo: "Jornada da solução",
  secao: "solucao",
  aba: "solucao",
  componente: pontosDeErroDaJornada.componente,
  adapter: ({ raw }, opcoes) => {
    const s = raw.solucao ?? ({} as CaseData["solucao"]);
    const pontos: DiagnosticoPontoDeErro[] = list(s.etapas)
      .filter((e) => has(e.etapa) && has(e.o_que_acontece))
      .map((e) => ({
        id: e.id ?? "",
        passo: e.quem ?? "",
        dado: e.etapa,
        o_que_acontece: e.o_que_acontece,
        causa: e.quem_decide ?? "",
        consequencia: e.o_que_pode_falhar ?? "",
      }));
    if (pontos.length === 0) return null;
    // O título, o rótulo da lista do fim e o do produto mínimo vêm do layout
    // quando outra forma reaproveita o bloco (a ideação da solução, 15/10, o
    // chama de fluxo funcional).
    const r = opcoes?.rotulos;
    return {
      titulo: r?.titulo ?? "Jornada da solução",
      rotuloCausa: "Quem decide",
      rotuloConsequencia: "O que pode falhar",
      rotuloAchados: r?.achados ?? "Do que a solução depende",
      neutro: true,
      sintese: text(s.sintese),
      pontos: topo(pontos, opcoes?.limite),
      fecho: has(s.produto_minimo)
        ? { rotulo: r?.fecho ?? "O que vai ao teste primeiro", texto: s.produto_minimo }
        : undefined,
      achados: list(s.dependencias).filter(has),
    };
  },
});

const TIPO_DO_INDICADOR: Record<string, { rotulo: string; variant: "success" | "warning" | "info" }> = {
  resultado: { rotulo: "Resultado", variant: "success" },
  guarda: { rotulo: "Guarda", variant: "warning" },
  qualidade: { rotulo: "Qualidade", variant: "info" },
};

/** Uma linha por indicador, com o tipo ao lado do nome. A linha de base vem
    antes da meta de propósito: meta sobre base que ninguém levantou é o erro
    que o case existe para evitar, e o texto "a levantar" precisa aparecer. */
interface IndicadoresProps {
  indicadores: IndicadorDeSucesso[];
  /** O título da seção, quando o layout que reaproveita o bloco o troca (os
      indicadores do ciclo, na leitura do canal). */
  titulo?: string;
}

function IndicadoresDeSucesso({ indicadores, titulo }: IndicadoresProps) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={Target}>{titulo ?? "Definição dos indicadores de sucesso (KPIs)"}</Titulo>
      <ul className="flex flex-col gap-3 rounded-lg border border-border/60 p-4">
        {indicadores.map((i, n) => {
          const tipo = TIPO_DO_INDICADOR[i.tipo ?? ""];
          return (
            <li
              key={`${n}-${i.nome}`}
              className="flex flex-col gap-1.5 border-t border-border/60 pt-3 first:border-t-0 first:pt-0"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-small font-medium text-foreground">{i.nome}</span>
                {tipo && <Badge variant={tipo.variant}>{tipo.rotulo}</Badge>}
              </div>
              <Campo rotulo="Linha de base">{i.linha_de_base}</Campo>
              <Campo rotulo="Meta">{i.meta}</Campo>
              <Campo rotulo="Como medir">{i.como_medir}</Campo>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export const indicadoresDeSucesso = modulo<CaseData, IndicadoresProps>({
  rotulo: "Indicadores de sucesso",
  secao: "indicadores",
  aba: "experimento",
  componente: IndicadoresDeSucesso,
  adapter: ({ raw, limpo }, opcoes) => {
    // O nome vem limpo; a linha de base, a meta e a medida são prosa com
    // fonte, e vêm cruas. O casamento é por índice.
    const crus = list(raw.indicadores);
    const indicadores = list(limpo.indicadores)
      .map((i, n) => ({ ...crus[n], nome: i.nome, tipo: i.tipo }))
      .filter((i) => has(i.nome) && (has(i.meta) || has(i.linha_de_base)));
    return indicadores.length > 0
      ? { indicadores: topo(indicadores, opcoes?.limite), titulo: opcoes?.rotulos?.titulo }
      : null;
  },
});
