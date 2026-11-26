/**
 * Os módulos da CONSULTA COM FONTE (28/09): o caderno de respostas de um squad
 * que responde dúvidas só com o dossiê. Nasceu para o Consulta de cobrança
 * (PoC Bradesco, Case 3), mas as peças dizem a função e servem a qualquer squad
 * de consulta: a resposta com fonte, a divergência entre documentos, a lacuna,
 * o escalonamento e as fontes consultadas.
 *
 * A regra de leitura é a da consulta: a resposta curta vem antes do passo a
 * passo, a fonte fica colada na resposta, e o que foi escalado aparece como
 * escalado, nunca como respondido. Confiança e natureza são crachás do DS, com
 * a cor pelo estado (alta = sucesso, média = atenção, baixa = erro).
 *
 * Cor só por token; tamanho de texto pela escala do DS.
 */

import { ArrowUpRight, BookOpen, CircleHelp, FileWarning, GitCompareArrows, type LucideIcon } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { ReadoutHeader, TextoComFontes } from "../components/readout-blocks";
import { has, list, plural, readoutTitle, text } from "../lib/readout";
import type {
  ConsultaData,
  ConsultaDivergencia,
  ConsultaEscalonamento,
  ConsultaFonte,
  ConsultaLacuna,
  ConsultaResposta,
} from "../lib/squad-engine";
import { SecaoDeItens } from "./secao-de-itens";
import { modulo, topo } from "./types";

type Dados = ConsultaData;
type HeaderProps = Parameters<typeof ReadoutHeader>[0];

/** Título de seção do caderno: ícone e nome, na escala do DS. */
function Titulo({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <h2 className="text-body font-semibold text-foreground">{children}</h2>
    </div>
  );
}

export const NATUREZA: Record<string, string> = {
  negocio: "Negócio",
  tecnica: "Técnica",
  ambas: "Negócio e técnica",
  fora_de_escopo: "Fora do escopo",
};

export const CONFIANCA: Record<string, { rotulo: string; variant: "success" | "warning" | "error" }> = {
  alta: { rotulo: "Confiança alta", variant: "success" },
  media: { rotulo: "Confiança média", variant: "warning" },
  baixa: { rotulo: "Confiança baixa", variant: "error" },
};

/* ── cabeçalho ───────────────────────────────────────────────────────────── */

export const cabecalhoDaConsulta = modulo<Dados, HeaderProps>({
  rotulo: "Cabeçalho da consulta",
  secao: "titulo + consulta",
  aba: "cabecalho",
  componente: ReadoutHeader,
  // A linha menor é a conta que o gerente lê primeiro: quantas perguntas,
  // quantas com fonte, quantas escaladas.
  adapter: ({ limpo }) => {
    const c = limpo.consulta ?? {};
    const conta = [
      typeof c.perguntas === "number" ? plural(c.perguntas, "pergunta", "perguntas") : undefined,
      typeof c.respondidas_com_fonte === "number" ? `${c.respondidas_com_fonte} com fonte` : undefined,
      typeof c.escaladas === "number" ? plural(c.escaladas, "escalada", "escaladas") : undefined,
    ].filter(has);
    return {
      title: readoutTitle(limpo),
      lead: text(c.lead),
      leadNote: conta.join(" · ") || undefined,
      meta: limpo.meta,
    };
  },
});

/* ── respostas com fonte ─────────────────────────────────────────────────── */

/* Lê do `raw`: a resposta e os passos trazem `[fonte: …]`, e é o
   `TextoComFontes` que transforma a tag no chip ao lado da frase. */
function Resposta({ id, pergunta, natureza, resposta_curta, passos, fontes, confianca, lacuna, escalar }: ConsultaResposta) {
  const conf = CONFIANCA[confianca ?? ""];
  const nat = NATUREZA[natureza ?? ""];
  return (
    <li className="flex flex-col gap-3 border-t border-border/60 pt-5 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        {has(id) && <span className="text-caption font-medium text-muted-foreground">{id}</span>}
        {nat && <Badge variant="outline">{nat}</Badge>}
        {conf && !escalar && <Badge variant={conf.variant}>{conf.rotulo}</Badge>}
        {escalar && <Badge variant="info">Escalada</Badge>}
      </div>
      <h3 className="text-body font-semibold text-foreground">{pergunta}</h3>
      <p className="max-w-prose text-body leading-relaxed text-foreground/90">
        <TextoComFontes>{resposta_curta}</TextoComFontes>
      </p>
      {list(passos).length > 0 && (
        <ol className="flex max-w-prose list-decimal flex-col gap-1.5 pl-5 text-small text-muted-foreground">
          {list(passos).map((p, i) => (
            <li key={`${i}-${p}`} className="leading-relaxed">
              <TextoComFontes>{p}</TextoComFontes>
            </li>
          ))}
        </ol>
      )}
      {list(fontes).length > 0 && (
        <p className="text-caption text-muted-foreground">Fontes: {list(fontes).join(" · ")}</p>
      )}
      {has(lacuna) && <p className="text-caption text-warning">Não está nos documentos: {lacuna}</p>}
    </li>
  );
}

function RespostasComFonte({ respostas }: { respostas: ConsultaResposta[] }) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={CircleHelp}>Respostas com fonte</Titulo>
      <ol className="flex flex-col gap-5">
        {respostas.map((r, i) => (
          <Resposta key={r.id || i} {...r} />
        ))}
      </ol>
    </section>
  );
}

export const respostasComFonte = modulo<Dados, { respostas: ConsultaResposta[] }>({
  rotulo: "Respostas com fonte",
  secao: "respostas",
  aba: "respostas",
  componente: RespostasComFonte,
  adapter: ({ raw }, opcoes) => {
    const respostas = list(raw.respostas).filter((r) => has(r.pergunta) && has(r.resposta_curta));
    return respostas.length > 0 ? { respostas: topo(respostas, opcoes?.limite) } : null;
  },
});

/* ── divergências entre documentos ───────────────────────────────────────── */

function DivergenciasEntreDocumentos({ itens }: { itens: ConsultaDivergencia[] }) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={GitCompareArrows}>Onde os documentos divergem</Titulo>
      <ul className="flex flex-col gap-4">
        {itens.map((d, i) => (
          <li key={`${i}-${d.assunto}`} className="flex flex-col gap-1.5 rounded-lg border border-border/60 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-small font-semibold text-foreground">{d.assunto}</span>
              {d.escalar && <Badge variant="info">Escalada</Badge>}
            </div>
            {list(d.documentos).length > 0 && (
              <p className="text-caption text-muted-foreground">{list(d.documentos).join(" × ")}</p>
            )}
            <p className="text-small leading-relaxed text-foreground/90">
              <TextoComFontes>{d.o_que_diverge}</TextoComFontes>
            </p>
            {has(d.qual_vale) && (
              <p className="text-small leading-relaxed text-foreground/90">
                <span className="font-medium">Vale:</span> <TextoComFontes>{d.qual_vale}</TextoComFontes>
                {has(d.por_que) && <span className="text-muted-foreground"> {d.por_que}</span>}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export const divergenciasEntreDocumentos = modulo<Dados, { itens: ConsultaDivergencia[] }>({
  rotulo: "Divergências entre documentos",
  secao: "divergencias_documentais",
  aba: "fontes",
  componente: DivergenciasEntreDocumentos,
  adapter: ({ raw }) => {
    const itens = list(raw.divergencias_documentais).filter((d) => has(d.assunto) && has(d.o_que_diverge));
    return itens.length > 0 ? { itens } : null;
  },
});

/* ── lacunas de conhecimento ─────────────────────────────────────────────── */

interface LacunasProps {
  itens: ConsultaLacuna[];
  /** O título da seção, quando o layout que reaproveita o bloco o troca (as
      perguntas ao cliente, na leitura do canal). */
  titulo?: string;
}

function LacunasDeConhecimento({ itens, titulo = "O que não está nos documentos" }: LacunasProps) {
  return (
    <SecaoDeItens
      icon={FileWarning}
      titulo={titulo}
      cabecalho={<Titulo icon={FileWarning}>{titulo}</Titulo>}
      itens={itens}
      className="flex flex-col gap-2.5"
    >
      {(l, i) => (
        <li key={`${i}-${l.o_que_falta}`} className="flex flex-col gap-0.5">
          <span className="text-small text-foreground/90">
            {has(l.pergunta_id) && <span className="font-medium text-muted-foreground">{l.pergunta_id} · </span>}
            {l.o_que_falta}
          </span>
          {has(l.onde_deveria_estar) && (
            <span className="text-caption text-muted-foreground">Onde deveria estar: {l.onde_deveria_estar}</span>
          )}
        </li>
      )}
    </SecaoDeItens>
  );
}

export const lacunasDeConhecimento = modulo<Dados, LacunasProps>({
  rotulo: "Lacunas de conhecimento",
  secao: "lacunas",
  aba: "escalonamento",
  componente: LacunasDeConhecimento,
  adapter: ({ limpo }, opcoes) => {
    const itens = list(limpo.lacunas).filter((l) => has(l.o_que_falta));
    return itens.length > 0 ? { itens, titulo: opcoes?.rotulos?.titulo } : null;
  },
});

/* ── escalonamento ───────────────────────────────────────────────────────── */

function Escalonamento({ itens }: { itens: ConsultaEscalonamento[] }) {
  return (
    <section className="flex flex-col gap-4">
      <Titulo icon={ArrowUpRight}>Para quem escalar</Titulo>
      <ul className="flex flex-col gap-4">
        {itens.map((e, i) => (
          <li key={`${i}-${e.para_quem}`} className="flex flex-col gap-1.5 rounded-lg border border-border/60 p-4">
            <div className="flex flex-wrap items-center gap-2">
              {has(e.pergunta_id) && <span className="text-caption font-medium text-muted-foreground">{e.pergunta_id}</span>}
              <span className="text-small font-semibold text-foreground">{e.para_quem}</span>
            </div>
            <p className="text-small leading-relaxed text-foreground/90">{e.motivo}</p>
            {has(e.o_que_ja_se_sabe) && (
              <p className="text-caption leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground/80">O que já se sabe:</span>{" "}
                <TextoComFontes>{e.o_que_ja_se_sabe}</TextoComFontes>
              </p>
            )}
            {has(e.o_que_falta) && (
              <p className="text-caption leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground/80">O que falta:</span> {e.o_que_falta}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export const escalonamento = modulo<Dados, { itens: ConsultaEscalonamento[] }>({
  rotulo: "Escalonamento",
  secao: "escalonamento",
  aba: "escalonamento",
  componente: Escalonamento,
  adapter: ({ raw }) => {
    const itens = list(raw.escalonamento).filter((e) => has(e.para_quem) && has(e.motivo));
    return itens.length > 0 ? { itens } : null;
  },
});

/* ── fontes consultadas ──────────────────────────────────────────────────── */

function FontesConsultadas({ itens }: { itens: ConsultaFonte[] }) {
  return (
    <SecaoDeItens
      icon={BookOpen}
      titulo="Documentos consultados"
      cabecalho={<Titulo icon={BookOpen}>Documentos consultados</Titulo>}
      itens={itens}
      className="flex flex-col gap-2"
    >
      {(f, i) => {
        const linha = [f.documento, f.versao].filter(has).join(" · ");
        return (
          <li key={`${i}-${f.recorte}`} className="flex flex-col gap-0.5">
            <span className="text-small font-medium text-foreground">{f.recorte}</span>
            {linha && <span className="text-caption text-muted-foreground">{linha}</span>}
            {has(f.localizador) && /^https?:\/\//.test(f.localizador) && (
              <a
                href={f.localizador}
                target="_blank"
                rel="noreferrer"
                // O link não abre nem fecha a linha de accordion que o contém.
                onClick={(e) => e.stopPropagation()}
                className="w-fit break-all text-caption text-primary underline-offset-2 hover:underline"
              >
                {f.localizador}
              </a>
            )}
          </li>
        );
      }}
    </SecaoDeItens>
  );
}

export const fontesConsultadas = modulo<Dados, { itens: ConsultaFonte[] }>({
  rotulo: "Fontes consultadas",
  secao: "fontes_consultadas",
  aba: "fontes",
  componente: FontesConsultadas,
  adapter: ({ limpo }) => {
    const itens = list(limpo.fontes_consultadas).filter((f) => has(f.recorte));
    return itens.length > 0 ? { itens } : null;
  },
});
