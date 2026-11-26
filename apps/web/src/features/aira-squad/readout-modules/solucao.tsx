/**
 * Os módulos da IDEAÇÃO DA SOLUÇÃO (15/10): o entregável do squad que pega a
 * ideia escolhida no diagnóstico e a escreve como projeto, na forma do rito do
 * cliente. Nasceu para a vigência em branco com faixa de dias na cotação de
 * seguro auto, mas as peças dizem a função e servem a qualquer ideia que vá ao
 * rito: o objetivo com os KRs e o BP, o cenário atual contra o escopo
 * proposto, as premissas do projeto com o estado de cada uma, o checklist de
 * itens funcionais percorrido inteiro, os requisitos verificáveis, um cartão
 * por componente tocado e os custos e prazos por área com a conta à vista.
 *
 * A ordem de leitura é a do documento que o rito recebe: por que, o que, como,
 * onde, quanto. O fluxo funcional é a jornada da solução do case, o fora do
 * escopo e a aba Processo são os do diagnóstico: este arquivo só traz o que a
 * forma tem de próprio.
 *
 * Toda prosa lê do `raw`, porque a fonte fica colada na frase
 * (`TextoComFontes`); nome, rótulo, célula e número vêm do `limpo`, porque
 * casam por nome. Cor só por token; tamanho de texto pela escala do DS.
 */

import type { ReactNode } from "react";
import { Blocks, Coins, History, ListChecks, ListOrdered, Rocket, ShieldCheck, Target, TrendingUp } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { ColumnBands, ReadoutHeader, TextoComFontes } from "../components/readout-blocks";
import { has, list, plural, readoutTitle, text } from "../lib/readout";
import type {
  IdeacaoDaSolucaoData,
  SolucaoBp,
  SolucaoChecklistGrupo,
  SolucaoChecklistItem,
  SolucaoComponente,
  SolucaoCustoCapex,
  SolucaoCustoOpex,
  SolucaoKr,
  SolucaoPrazoPorFrente,
  SolucaoPremissaDoProjeto,
  SolucaoRequisitoGrupo,
  SolucaoTriade,
} from "../lib/squad-engine";
import { Campo, Titulo } from "./diagnostico";
import { SecaoDeItens } from "./secao-de-itens";
import { modulo, topo } from "./types";

type Dados = IdeacaoDaSolucaoData;
type HeaderProps = Parameters<typeof ReadoutHeader>[0];

/** A linha do cabeçalho de toda tabela deste arquivo: a mesma da estimativa do
    diagnóstico, para as tabelas do documento terem uma cara só. */
function Cabecalho({ colunas }: { colunas: string[] }) {
  return (
    <thead>
      <tr className="border-b border-border/60 text-left align-bottom text-caption">
        {colunas.map((c, i) => (
          <th key={c} className={i === 0 ? "min-w-[160px] px-3 py-2.5 font-medium text-muted-foreground" : "px-3 py-2.5 font-medium text-muted-foreground"}>
            {c}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** A conta sob a linha, na largura inteira: é o que deixa cada número com a
    premissa à vista, e não numa nota de rodapé. */
function ContaSobALinha({ colunas, rotulo = "Como se chega", children }: { colunas: number; rotulo?: string; children?: string }) {
  if (!has(children)) return null;
  return (
    <tr className="border-b border-border/40 align-top">
      <td colSpan={colunas} className="px-3 pb-3 pt-1.5">
        <p className="text-caption leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground/80">{rotulo}:</span> <TextoComFontes>{children}</TextoComFontes>
        </p>
      </td>
    </tr>
  );
}

/* ── cabeçalho ───────────────────────────────────────────────────────────── */

export const cabecalhoDaSolucao = modulo<Dados, HeaderProps>({
  rotulo: "Cabeçalho da ideação da solução",
  secao: "titulo + resumo",
  aba: "cabecalho",
  componente: ReadoutHeader,
  // A linha menor é a conta do documento: quantos itens funcionais o checklist
  // percorreu, quantos requisitos saíram e quantos componentes o projeto toca.
  adapter: ({ limpo }) => {
    const r = limpo.resumo ?? {};
    const contagem = (n: unknown, um: string, muitos: string) => (typeof n === "number" ? plural(n, um, muitos) : undefined);
    const conta = [
      contagem(r.itens_funcionais, "item funcional", "itens funcionais"),
      contagem(r.requisitos, "requisito", "requisitos"),
      contagem(r.componentes_tocados, "componente tocado", "componentes tocados"),
    ].filter(has);
    return {
      title: readoutTitle(limpo),
      lead: text(r.lead),
      leadNote: conta.join(" · ") || undefined,
      meta: limpo.meta,
    };
  },
});

/* ── objetivo e motivador ────────────────────────────────────────────────── */

interface ObjetivoProps {
  frase?: string;
  motivador?: string;
  origem?: string;
}

/** O objetivo em destaque, na forma do rito (implementar o quê, por qual
    meio, movendo qual indicador), e embaixo o motivador e de onde a ideia
    veio, com a fonte ao lado da frase. */
function ObjetivoEMotivador({ frase, motivador, origem }: ObjetivoProps) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={Target}>Objetivo</Titulo>
      {has(frase) && (
        <p className="text-body font-semibold leading-relaxed text-foreground">
          <TextoComFontes>{frase}</TextoComFontes>
        </p>
      )}
      <div className="flex flex-col gap-2">
        <Campo rotulo="Motivador">{motivador}</Campo>
        <Campo rotulo="Origem da ideia">{origem}</Campo>
      </div>
    </section>
  );
}

export const objetivoEMotivador = modulo<Dados, ObjetivoProps>({
  rotulo: "Objetivo e motivador",
  secao: "objetivo",
  aba: "objetivo",
  componente: ObjetivoEMotivador,
  adapter: ({ raw }) => {
    const o = raw.objetivo ?? ({} as Dados["objetivo"]);
    if (!has(o.frase) && !has(o.motivador)) return null;
    return { frase: text(o.frase), motivador: text(o.motivador), origem: text(o.origem_da_ideia) };
  },
});

/* ── OKRs e BC ────────────────────────────────────────────────────────────── */

interface KrsProps {
  itens: SolucaoKr[];
  bp?: SolucaoBp;
}

/** O volume do BP em destaque, como o KR da proposta no diagnóstico: o número
    grande, o horizonte em caption e a conta embaixo. */
function Bp({ volume, horizonte, como_se_chega }: SolucaoBp) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/60 p-4">
      <span className="text-caption text-muted-foreground">BP</span>
      <div className="flex flex-col gap-1">
        {has(volume) && (
          <span className="text-2xl font-semibold leading-none tracking-tight tabular-nums text-foreground">{volume}</span>
        )}
        {has(horizonte) && <span className="text-caption text-muted-foreground">{horizonte}</span>}
      </div>
      {has(como_se_chega) && (
        <p className="text-caption leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground/80">Como se chega:</span> <TextoComFontes>{como_se_chega}</TextoComFontes>
        </p>
      )}
    </div>
  );
}

/** Os KRs que o projeto move, um por linha: onde está e o efeito esperado,
    com a conta sob a linha; o BP fecha a seção. */
function KrsEBc({ itens, bp }: KrsProps) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={TrendingUp}>OKRs e BC</Titulo>
      {itens.length > 0 && (
        <div className="overflow-x-auto rounded-lg">
          <table className="w-full border-collapse">
            <ColumnBands count={3} />
            <Cabecalho colunas={["KR", "Hoje", "Efeito"]} />
            <tbody>
              {itens.map((k, i) => (
                <LinhaDoKr key={`${i}-${k.kr}`} {...k} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {bp && <Bp {...bp} />}
    </section>
  );
}

function LinhaDoKr({ kr, hoje, efeito, como_se_chega }: SolucaoKr) {
  return (
    <>
      <tr className="align-top">
        <td className="px-3 pt-3 text-small font-medium text-foreground">{kr}</td>
        <td className="px-3 pt-3 text-small tabular-nums text-foreground/90">{hoje}</td>
        <td className="px-3 pt-3 text-small tabular-nums text-foreground/90">{efeito}</td>
      </tr>
      {has(como_se_chega) ? (
        <ContaSobALinha colunas={3}>{como_se_chega}</ContaSobALinha>
      ) : (
        <tr className="border-b border-border/40">
          <td colSpan={3} className="pb-3" />
        </tr>
      )}
    </>
  );
}

export const krsEBc = modulo<Dados, KrsProps>({
  rotulo: "OKRs e BC",
  secao: "krs",
  aba: "objetivo",
  componente: KrsEBc,
  adapter: ({ raw, limpo }, opcoes) => {
    // O nome do KR e os números vêm limpos; a conta é prosa com fonte e vem
    // crua. O casamento é por índice, antes do filtro.
    const crus = list(raw.krs?.itens);
    const itens = list(limpo.krs?.itens)
      .map((k, i) => ({ ...k, como_se_chega: crus[i]?.como_se_chega ?? k.como_se_chega }))
      .filter((k) => has(k.kr));
    const bpCru = raw.krs?.bp;
    const bp =
      bpCru && (has(bpCru.volume) || has(bpCru.horizonte))
        ? { volume: text(limpo.krs?.bp?.volume), horizonte: text(limpo.krs?.bp?.horizonte), como_se_chega: text(bpCru.como_se_chega) }
        : undefined;
    if (itens.length === 0 && !bp) return null;
    return { itens: topo(itens, opcoes?.limite), bp };
  },
});

/* ── cenário atual e escopo proposto ─────────────────────────────────────── */

/** A tríade do rito do cliente, na ordem em que ele a lê. */
const TRIADE: { chave: keyof SolucaoTriade; rotulo: string }[] = [
  { chave: "caracteristicas", rotulo: "Características do produto" },
  { chave: "impacto", rotulo: "Impacto pro negócio" },
  { chave: "oportunidades", rotulo: "Oportunidades e necessidade de evoluções" },
];

interface TriadeLimpa {
  caracteristicas: string[];
  impacto: string[];
  oportunidades: string[];
}

interface CenarioProps {
  atual: TriadeLimpa;
  proposto: TriadeLimpa;
}

function Triade({ icon, titulo, listas }: { icon: typeof History; titulo: string; listas: TriadeLimpa }) {
  return (
    <div className="flex flex-col gap-4">
      <Titulo icon={icon}>{titulo}</Titulo>
      {TRIADE.map(({ chave, rotulo }) => {
        const itens = listas[chave];
        if (itens.length === 0) return null;
        return (
          <div key={chave} className="flex flex-col gap-1.5">
            <h3 className="text-small font-semibold text-foreground">{rotulo}</h3>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-small text-foreground/90">
              {itens.map((t, i) => (
                <li key={`${i}-${t.slice(0, 24)}`} className="leading-relaxed">
                  <TextoComFontes>{t}</TextoComFontes>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** O cenário atual e o escopo proposto lado a lado, na mesma tríade: é a
    comparação que o rito do cliente faz, coluna contra coluna. */
function CenarioEEscopo({ atual, proposto }: CenarioProps) {
  return (
    <section className="grid gap-6 sm:grid-cols-2">
      <Triade icon={History} titulo="Cenário atual" listas={atual} />
      <Triade icon={Rocket} titulo="Escopo proposto" listas={proposto} />
    </section>
  );
}

function triade(t: SolucaoTriade | undefined): TriadeLimpa {
  return {
    caracteristicas: list(t?.caracteristicas).filter(has),
    impacto: list(t?.impacto).filter(has),
    oportunidades: list(t?.oportunidades).filter(has),
  };
}

export const cenarioEEscopo = modulo<Dados, CenarioProps>({
  rotulo: "Cenário atual e escopo proposto",
  secao: "cenario",
  aba: "escopo",
  componente: CenarioEEscopo,
  adapter: ({ raw }) => {
    // Tudo cru: as seis listas são prosa com a fonte colada.
    const atual = triade(raw.cenario?.atual);
    const proposto = triade(raw.cenario?.proposto);
    const vazio = [atual, proposto].every((t) => TRIADE.every(({ chave }) => t[chave].length === 0));
    return vazio ? null : { atual, proposto };
  },
});

/* ── premissas do projeto ────────────────────────────────────────────────── */

const ESTADO_DA_PREMISSA_DO_PROJETO: Record<string, { rotulo: string; variant: "success" | "info" | "warning" }> = {
  a_abrir: { rotulo: "A abrir", variant: "warning" },
  em_andamento: { rotulo: "Em andamento", variant: "info" },
  cumprida: { rotulo: "Cumprida", variant: "success" },
};

/** As condições para o projeto andar, no sentido que o rito dá à palavra:
    cada uma com quem aprova, o estado, o prazo e o que trava se falhar. */
function PremissasDoProjeto({ itens }: { itens: SolucaoPremissaDoProjeto[] }) {
  return (
    <SecaoDeItens
      icon={ShieldCheck}
      titulo="Premissas do projeto"
      cabecalho={<Titulo icon={ShieldCheck}>Premissas do projeto</Titulo>}
      itens={itens}
      className="flex flex-col gap-3"
    >
      {(p, i) => {
        const estado = ESTADO_DA_PREMISSA_DO_PROJETO[p.estado ?? ""];
        return (
          <li key={p.id || i} className="flex flex-col gap-1 border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-2">
              {has(p.id) && <span className="text-caption font-medium text-muted-foreground">{p.id}</span>}
              <span className="text-small font-medium text-foreground">{p.premissa}</span>
              {estado && <Badge variant={estado.variant}>{estado.rotulo}</Badge>}
            </div>
            {has(p.quem_aprova) && <p className="text-caption text-muted-foreground">Quem aprova: {p.quem_aprova}</p>}
            <Campo rotulo="Prazo">{p.prazo}</Campo>
            <Campo rotulo="Se falhar">{p.se_falhar}</Campo>
          </li>
        );
      }}
    </SecaoDeItens>
  );
}

export const premissasDoProjeto = modulo<Dados, { itens: SolucaoPremissaDoProjeto[] }>({
  rotulo: "Premissas do projeto",
  secao: "premissas_do_projeto",
  aba: "escopo",
  componente: PremissasDoProjeto,
  adapter: ({ raw, limpo }, opcoes) => {
    // O id, a premissa, quem aprova e o estado vêm limpos; o prazo e o que
    // trava são prosa com fonte, e vêm crus. O casamento é por índice.
    const cruas = list(raw.premissas_do_projeto);
    const itens = list(limpo.premissas_do_projeto)
      .map((p, i) => ({ ...p, prazo: cruas[i]?.prazo ?? p.prazo, se_falhar: cruas[i]?.se_falhar ?? p.se_falhar }))
      .filter((p) => has(p.premissa));
    return itens.length > 0 ? { itens: topo(itens, opcoes?.limite) } : null;
  },
});

/* ── checklist de itens funcionais ───────────────────────────────────────── */

const RESPOSTA_DO_CHECKLIST: Record<string, { rotulo: string; variant: "info" | "secondary" }> = {
  muda: { rotulo: "Muda", variant: "info" },
  sem_alteracao: { rotulo: "Sem alteração", variant: "secondary" },
  nao_se_aplica: { rotulo: "N/A", variant: "secondary" },
};

function RespostaDoChecklist({ resposta }: { resposta?: string }) {
  const r = RESPOSTA_DO_CHECKLIST[resposta ?? ""];
  if (!r) return null;
  return <Badge variant={r.variant}>{r.rotulo}</Badge>;
}

/** O checklist da área, grupo a grupo, percorrido inteiro: cada item com a
    resposta em crachá, o que muda (ou a razão de não mudar) e quem assina. */
function ChecklistFuncional({ grupos }: { grupos: SolucaoChecklistGrupo[] }) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={ListChecks}>Itens funcionais</Titulo>
      <div className="flex flex-col gap-6">
        {grupos.map((g, i) => (
          <div key={`${i}-${g.grupo}`} className="flex flex-col gap-2">
            <h3 className="text-small font-semibold text-foreground">{g.grupo}</h3>
            <div className="overflow-x-auto rounded-lg">
              <table className="w-full border-collapse">
                <ColumnBands count={4} />
                <Cabecalho colunas={["Item", "Resposta", "O que muda ou razão", "Quem assina"]} />
                <tbody>
                  {g.itens.map((item, j) => (
                    <LinhaDoChecklist key={`${j}-${item.item}`} {...item} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function LinhaDoChecklist({ item, resposta, o_que_muda, dono }: SolucaoChecklistItem) {
  return (
    <tr className="border-b border-border/40 align-top">
      <td className="px-3 py-2.5 text-small font-medium text-foreground">{item}</td>
      <td className="px-3 py-2.5">
        <RespostaDoChecklist resposta={resposta} />
      </td>
      <td className="px-3 py-2.5 text-small leading-relaxed text-foreground/90">
        {has(o_que_muda) && <TextoComFontes>{o_que_muda}</TextoComFontes>}
      </td>
      <td className="px-3 py-2.5 text-caption text-muted-foreground">{dono}</td>
    </tr>
  );
}

export const checklistFuncional = modulo<Dados, { grupos: SolucaoChecklistGrupo[] }>({
  rotulo: "Checklist de itens funcionais",
  secao: "checklist",
  aba: "requisitos",
  componente: ChecklistFuncional,
  adapter: ({ raw, limpo }) => {
    // O item, a resposta e quem assina vêm limpos; o que muda é prosa com
    // fonte, e vem cru. O casamento é por índice, nos dois níveis.
    const crus = list(raw.checklist?.grupos);
    const grupos = list(limpo.checklist?.grupos)
      .map((g, i) => ({
        grupo: g.grupo,
        itens: list(g.itens)
          .map((item, j) => ({ ...item, o_que_muda: list(crus[i]?.itens)[j]?.o_que_muda ?? item.o_que_muda }))
          .filter((item) => has(item.item)),
      }))
      .filter((g) => has(g.grupo) && g.itens.length > 0);
    return grupos.length > 0 ? { grupos } : null;
  },
});

/* ── requisitos funcionais ───────────────────────────────────────────────── */

/** Os requisitos em grupos, numerados pelo id que o documento dá (RF1, RF2…),
    cada um com a forma de conferir. */
function RequisitosFuncionais({ grupos }: { grupos: SolucaoRequisitoGrupo[] }) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={ListOrdered}>Requisitos funcionais</Titulo>
      <div className="flex flex-col gap-5">
        {grupos.map((g, i) => (
          <div key={`${i}-${g.grupo}`} className="flex flex-col gap-2">
            <h3 className="text-small font-semibold text-foreground">{g.grupo}</h3>
            <ol className="flex flex-col gap-2.5">
              {g.itens.map((r, j) => (
                <li key={r.id || j} className="flex gap-2">
                  {has(r.id) && <span className="shrink-0 text-caption font-medium tabular-nums text-muted-foreground">{r.id}</span>}
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <p className="text-small leading-relaxed text-foreground">
                      <TextoComFontes>{r.requisito}</TextoComFontes>
                    </p>
                    <Campo rotulo="Como conferir">{r.verificacao}</Campo>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

export const requisitosFuncionais = modulo<Dados, { grupos: SolucaoRequisitoGrupo[] }>({
  rotulo: "Requisitos funcionais",
  secao: "requisitos",
  aba: "requisitos",
  componente: RequisitosFuncionais,
  adapter: ({ raw, limpo }) => {
    // O id e o nome do grupo vêm limpos; o requisito e a verificação são
    // prosa com fonte, e vêm crus. O casamento é por índice, nos dois níveis.
    const crus = list(raw.requisitos?.grupos);
    const grupos = list(limpo.requisitos?.grupos)
      .map((g, i) => ({
        grupo: g.grupo,
        itens: list(g.itens)
          .map((r, j) => {
            const cru = list(crus[i]?.itens)[j];
            return { ...r, requisito: cru?.requisito ?? r.requisito, verificacao: cru?.verificacao ?? r.verificacao };
          })
          .filter((r) => has(r.requisito)),
      }))
      .filter((g) => has(g.grupo) && g.itens.length > 0);
    return grupos.length > 0 ? { grupos } : null;
  },
});

/* ── componentes impactados ──────────────────────────────────────────────── */

/** Um cartão por componente da plataforma: o nome com o crachá, o que ele faz
    hoje, o que muda nele (ou a razão de não mudar) e quem assina. */
function Componente({ componente, o_que_faz, muda, o_que_muda, dono }: SolucaoComponente) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-small font-semibold text-foreground">{componente}</h3>
        {muda === true && <Badge variant="info">Muda</Badge>}
        {muda === false && <Badge variant="secondary">N/A</Badge>}
      </div>
      {has(o_que_faz) && <p className="text-caption text-muted-foreground">{o_que_faz}</p>}
      {has(o_que_muda) && (
        <p className="text-small leading-relaxed text-foreground/90">
          <TextoComFontes>{o_que_muda}</TextoComFontes>
        </p>
      )}
      {has(dono) && <p className="text-caption text-muted-foreground">Quem assina: {dono}</p>}
    </div>
  );
}

function ComponentesImpactados({ componentes }: { componentes: SolucaoComponente[] }) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={Blocks}>Componentização</Titulo>
      <div className="grid gap-4 sm:grid-cols-2">
        {componentes.map((c, i) => (
          <Componente key={`${i}-${c.componente}`} {...c} />
        ))}
      </div>
    </section>
  );
}

export const componentesImpactados = modulo<Dados, { componentes: SolucaoComponente[] }>({
  rotulo: "Componentes impactados",
  secao: "componentes",
  aba: "componentes",
  componente: ComponentesImpactados,
  adapter: ({ raw, limpo }, opcoes) => {
    // O nome, o que faz hoje e quem assina vêm limpos; o que muda é prosa com
    // fonte, e vem cru. O casamento é por índice.
    const crus = list(raw.componentes);
    const componentes = list(limpo.componentes)
      .map((c, i) => ({ ...c, o_que_muda: crus[i]?.o_que_muda ?? c.o_que_muda }))
      .filter((c) => has(c.componente));
    return componentes.length > 0 ? { componentes: topo(componentes, opcoes?.limite) } : null;
  },
});

/* ── custos e prazos por área ────────────────────────────────────────────── */

interface CustosProps {
  capex: SolucaoCustoCapex[];
  totalCapex?: string;
  prazo?: string;
  prazoPorFrente: SolucaoPrazoPorFrente[];
  opex: SolucaoCustoOpex[];
  totalOpexMensal?: string;
  contraOBp?: string;
}

function LinhaDoCapex({ area, custo, como_se_chega }: SolucaoCustoCapex) {
  return (
    <>
      <tr className="align-top">
        <td className="px-3 pt-3 text-small font-medium text-foreground">{area}</td>
        <td className="px-3 pt-3 text-small tabular-nums text-foreground/90">{custo}</td>
      </tr>
      {has(como_se_chega) ? (
        <ContaSobALinha colunas={2}>{como_se_chega}</ContaSobALinha>
      ) : (
        <tr className="border-b border-border/40">
          <td colSpan={2} className="pb-3" />
        </tr>
      )}
    </>
  );
}

/** O Capex por área com a conta sob cada linha e o total fechando a tabela;
    os quatro totais em grade, como os da estimativa; e, quando vêm, o prazo
    por frente com o que pode esticar e o Opex por item. */
function CustosEPrazosPorArea({ capex, totalCapex, prazo, prazoPorFrente, opex, totalOpexMensal, contraOBp }: CustosProps) {
  const totais: { rotulo: string; valor: ReactNode }[] = [
    { rotulo: "Capex total", valor: totalCapex },
    { rotulo: "Prazo", valor: prazo },
    { rotulo: "Opex mensal", valor: totalOpexMensal },
    { rotulo: "Contra o BP", valor: has(contraOBp) ? <TextoComFontes>{contraOBp}</TextoComFontes> : undefined },
  ].filter((t) => t.valor !== undefined);
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={Coins}>Custos e prazos</Titulo>
      <div className="overflow-x-auto rounded-lg">
        <table className="w-full border-collapse">
          <ColumnBands count={2} />
          <Cabecalho colunas={["Sigla / área", "Custo"]} />
          <tbody>
            {capex.map((c, i) => (
              <LinhaDoCapex key={`${i}-${c.area}`} {...c} />
            ))}
            {has(totalCapex) && (
              <tr className="align-top">
                <td className="px-3 py-2.5 text-small font-semibold text-foreground">Total</td>
                <td className="px-3 py-2.5 text-small font-semibold tabular-nums text-foreground">{totalCapex}</td>
              </tr>
            )}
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
      {prazoPorFrente.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-small font-semibold text-foreground">Prazo por frente</h3>
          <div className="overflow-x-auto rounded-lg">
            <table className="w-full border-collapse">
              <ColumnBands count={3} />
              <Cabecalho colunas={["Frente", "Prazo", "O que atrasa"]} />
              <tbody>
                {prazoPorFrente.map((f, i) => (
                  <tr key={`${i}-${f.frente}`} className="border-b border-border/40 align-top">
                    <td className="px-3 py-2.5 text-small font-medium text-foreground">{f.frente}</td>
                    <td className="px-3 py-2.5 text-small text-foreground/90">{f.prazo}</td>
                    <td className="px-3 py-2.5 text-small leading-relaxed text-foreground/90">
                      {has(f.o_que_atrasa) && <TextoComFontes>{f.o_que_atrasa}</TextoComFontes>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {opex.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-small font-semibold text-foreground">Opex</h3>
          <div className="overflow-x-auto rounded-lg">
            <table className="w-full border-collapse">
              <ColumnBands count={2} />
              <Cabecalho colunas={["Item", "Custo mensal"]} />
              <tbody>
                {opex.map((o, i) => (
                  <tr key={`${i}-${o.item}`} className="border-b border-border/40 align-top">
                    <td className="px-3 py-2.5 text-small font-medium text-foreground">{o.item}</td>
                    <td className="px-3 py-2.5 text-small tabular-nums text-foreground/90">{o.custo_mensal}</td>
                  </tr>
                ))}
                {has(totalOpexMensal) && (
                  <tr className="align-top">
                    <td className="px-3 py-2.5 text-small font-semibold text-foreground">Total</td>
                    <td className="px-3 py-2.5 text-small font-semibold tabular-nums text-foreground">{totalOpexMensal}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export const custosEPrazosPorArea = modulo<Dados, CustosProps>({
  rotulo: "Custos e prazos por área",
  secao: "custos",
  aba: "custos",
  componente: CustosEPrazosPorArea,
  adapter: ({ raw, limpo }, opcoes) => {
    // A área, o custo e os totais vêm limpos; a conta, o que atrasa e o custo
    // contra o BP são prosa com fonte, e vêm crus. O casamento é por índice.
    const c = limpo.custos ?? ({} as Dados["custos"]);
    const cru = raw.custos ?? ({} as Dados["custos"]);
    const capexCru = list(cru.capex);
    const capex = list(c.capex)
      .map((l, i) => ({ ...l, como_se_chega: capexCru[i]?.como_se_chega ?? l.como_se_chega }))
      .filter((l) => has(l.area) && has(l.custo));
    if (capex.length === 0) return null;
    const frentesCruas = list(cru.prazo_por_frente);
    return {
      capex: topo(capex, opcoes?.limite),
      totalCapex: text(c.total_capex),
      prazo: text(c.prazo),
      prazoPorFrente: list(c.prazo_por_frente)
        .map((f, i) => ({ ...f, o_que_atrasa: frentesCruas[i]?.o_que_atrasa ?? f.o_que_atrasa }))
        .filter((f) => has(f.frente) && has(f.prazo)),
      opex: list(c.opex).filter((o) => has(o.item) && has(o.custo_mensal)),
      totalOpexMensal: text(c.total_opex_mensal),
      contraOBp: text(cru.contra_o_bp),
    };
  },
});
