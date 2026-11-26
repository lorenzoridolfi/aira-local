import type { BuscaDoAgente, PhaseSpec, PhaseSpecInject } from "../../lib/studio-types";
import type { SeatRow } from "./phase-seats";

/**
 * A busca na web da FASE, como dado (spec 2026-10-19 §10.4 e §10.4.3, 21/10).
 *
 * `inject.web` tem três formas, e todas passam por aqui para o resto da tela não
 * reler a chave:
 *
 * - `true`: todos os participantes buscam, sem pergunta e em todos os sites do
 *   squad. É o que o cartão da fase e o modal Adicionar fase gravam, e o que o
 *   padrão do squad copia para a fase nova.
 * - mapa `{addr: BuscaDoAgente}`: só estes buscam, cada um com a pergunta (vazia =
 *   busca livre dentro da tarefa) e as fontes: qualquer fonte pública (o padrão) e os
 *   sites de pesquisa do squad que marcou. Sem fonte nenhuma, sai do mapa. O endereço
 *   é o mesmo de `tasks`: o slug de quem senta (`SeatRow.addr`), nunca o assento.
 * - ausente ou `null`: ninguém busca.
 *
 * **Quem busca é subconjunto de quem participa.** Quem sai da fase sai da busca
 * (`toggleSeatRow` chama `semBuscaDe`), e o mapa só nasce de quem está dentro.
 *
 * **`true` sobrevive enquanto ninguém ficar de fora e ninguém tiver pergunta nem
 * recorte de sites**, pela mesma régua do `all` de `participants`: `true` quer dizer
 * "todo mundo da fase, inclusive quem entrar depois"; trocá-lo por uma lista numa
 * marcação que não excluiu ninguém faria o próximo participante nascer sem busca.
 */

const INJECT_VAZIO: PhaseSpecInject = {
  dossier: null,
  methods: null,
  record: null,
  direct: null,
  prior: [],
  lens: null,
};

/** A busca de quem só liga o globo: qualquer fonte pública, sem pergunta. */
export const BUSCA_LIVRE: BuscaDoAgente = { pergunta: "", qualquerFonte: true, sites: [] };

/** A busca que não busca: nenhuma fonte marcada. É o que o formulário mostra para quem
    não busca, e o que a versão do cliente grava quando ele desliga a busca do squad. */
export const BUSCA_SEM_FONTE: BuscaDoAgente = { pergunta: "", qualquerFonte: false, sites: [] };

/** Duas buscas dizem o mesmo? `null` (não busca) só é igual a `null`; os sites valem
    como conjunto, e a pergunta sem os espaços das pontas. */
export function mesmaBusca(a: BuscaDoAgente | null, b: BuscaDoAgente | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.pergunta.trim() === b.pergunta.trim() &&
    a.qualquerFonte === b.qualquerFonte &&
    a.sites.length === b.sites.length &&
    a.sites.every((s) => b.sites.includes(s))
  );
}

/** A forma normalizada: `true`, um mapa com alguém, ou `null`. */
export function mapaDeBusca(spec: Pick<PhaseSpec, "inject">): true | Record<string, BuscaDoAgente> | null {
  const web = spec.inject?.web;
  if (web === true) return true;
  if (web && typeof web === "object" && Object.keys(web).length > 0) return web;
  return null;
}

/** A fase busca na web? Qualquer uma das duas formas ligadas. */
export function buscaNaWeb(spec: Pick<PhaseSpec, "inject">): boolean {
  return mapaDeBusca(spec) !== null;
}

/** Esta pessoa busca nesta fase? Com `true`, quem participa busca: o chamador já
    recorta por participação (as linhas da grade e da lista são só de quem está). */
export function buscaDe(spec: Pick<PhaseSpec, "inject">, addr: string): boolean {
  const mapa = mapaDeBusca(spec);
  if (mapa === null) return false;
  if (mapa === true) return true;
  return addr in mapa;
}

/** O que esta pessoa busca; a busca livre quando `true`, ou quando ninguém busca. */
export function buscaDoAgente(spec: Pick<PhaseSpec, "inject">, addr: string): BuscaDoAgente {
  const mapa = mapaDeBusca(spec);
  if (mapa === null || mapa === true) return BUSCA_LIVRE;
  return mapa[addr] ?? BUSCA_LIVRE;
}

/** A pergunta de busca desta pessoa; vazia = busca livre, ou ninguém busca. */
export function perguntaDe(spec: Pick<PhaseSpec, "inject">, addr: string): string {
  return buscaDoAgente(spec, addr).pergunta;
}

/** Os sites que esta pessoa marcou, além de qualquer fonte pública ou no lugar dela. */
export function sitesDe(spec: Pick<PhaseSpec, "inject">, addr: string): string[] {
  return buscaDoAgente(spec, addr).sites;
}

/** As fontes de uma busca, na ordem em que a tela as diz: "qualquer fonte pública"
    primeiro, depois os sites marcados. */
export function fontesDa(busca: BuscaDoAgente): string[] {
  return [...(busca.qualquerFonte ? ["qualquer fonte pública"] : []), ...busca.sites];
}

/** Uma busca sem nenhuma fonte marcada não busca: é o "desligar" do popup. */
export function temFonte(busca: BuscaDoAgente): boolean {
  return busca.qualquerFonte || busca.sites.length > 0;
}

/** Liga (`true`, todos) ou desliga (`null`). Desligada grava `null`, que o Code não
    escreve; criar o `inject` com as outras torneiras em branco quando a fase não
    tinha nenhum. */
export function comBuscaNaWeb(spec: PhaseSpec, ligada: boolean): PhaseSpec {
  const inject = spec.inject ?? INJECT_VAZIO;
  return { ...spec, inject: { ...inject, web: ligada ? true : null } };
}

function livre(b: BuscaDoAgente): boolean {
  return b.pergunta === "" && b.sites.length === 0 && b.qualquerFonte;
}

function limpa(b: BuscaDoAgente): BuscaDoAgente {
  return {
    pergunta: (b.pergunta ?? "").trim(),
    qualquerFonte: b.qualquerFonte !== false,
    sites: [...new Set((b.sites ?? []).map((s) => s.trim()).filter((s) => s !== ""))],
  };
}

/** O mapa como a fase o guarda, já normalizado: vazio vira `null`, e "todo mundo da
    fase, livre" volta a ser `true`. */
function comMapa(spec: PhaseSpec, mapa: Record<string, BuscaDoAgente>, participando: readonly string[]): PhaseSpec {
  const inject = spec.inject ?? INJECT_VAZIO;
  const quem = Object.keys(mapa);
  if (quem.length === 0) return { ...spec, inject: { ...inject, web: null } };
  const todos =
    participando.length > 0 &&
    quem.length === participando.length &&
    participando.every((a) => a in mapa) &&
    quem.every((a) => livre(mapa[a]));
  return { ...spec, inject: { ...inject, web: todos ? true : mapa } };
}

/** O mapa editável a partir do que a fase tem: `true` abre em "todos os que
    participam, livres"; `null` em vazio. */
function mapaEditavel(spec: PhaseSpec, participando: readonly string[]): Record<string, BuscaDoAgente> {
  const atual = mapaDeBusca(spec);
  if (atual === null) return {};
  if (atual === true) return Object.fromEntries(participando.map((a) => [a, BUSCA_LIVRE]));
  return { ...atual };
}

/** Os endereços de quem participa, na ordem da lista. */
function quemParticipa(linhas: readonly SeatRow[]): string[] {
  return linhas.filter((r) => r.participates).map((r) => r.addr);
}

/** Quem busca nesta fase, só entre quem participa, na ordem da lista. */
export function quemBusca(spec: Pick<PhaseSpec, "inject">, linhas: readonly SeatRow[]): string[] {
  return quemParticipa(linhas).filter((addr) => buscaDe(spec, addr));
}

/** Entra ou sai da busca, UMA pessoa por vez, livre. Só quem participa pode entrar. */
export function alternaBuscaDe(spec: PhaseSpec, linhas: readonly SeatRow[], addr: string): PhaseSpec {
  return comBuscaDoAgente(spec, linhas, addr, buscaDe(spec, addr) ? null : BUSCA_LIVRE);
}

/** O que UMA pessoa busca: `null` a tira da busca; uma `BuscaDoAgente` a põe (ou
    atualiza) com a pergunta e os sites dela. Só quem participa pode entrar. */
export function comBuscaDoAgente(
  spec: PhaseSpec,
  linhas: readonly SeatRow[],
  addr: string,
  busca: BuscaDoAgente | null,
): PhaseSpec {
  const participando = quemParticipa(linhas);
  if (!participando.includes(addr)) return spec;
  const mapa = mapaEditavel(spec, participando);
  const nova = busca === null ? null : limpa(busca);
  /* Sem fonte nenhuma marcada, a pessoa não busca: sai do mapa. */
  if (nova === null || !temFonte(nova)) delete mapa[addr];
  else mapa[addr] = nova;
  return comMapa(spec, mapa, participando);
}

/** Só a pergunta de UMA pessoa; mantém os sites dela. Escrever liga a busca. */
export function comPerguntaDeBusca(
  spec: PhaseSpec,
  linhas: readonly SeatRow[],
  addr: string,
  texto: string,
): PhaseSpec {
  return comBuscaDoAgente(spec, linhas, addr, { ...buscaDoAgente(spec, addr), pergunta: texto });
}

/** Quem sai da fase sai da busca. Com `true` nada muda: "todos" já não a inclui. */
export function semBuscaDe(spec: PhaseSpec, addr: string): PhaseSpec {
  const atual = mapaDeBusca(spec);
  if (atual === null || atual === true || !(addr in atual)) return spec;
  const mapa = { ...atual };
  delete mapa[addr];
  const inject = spec.inject ?? INJECT_VAZIO;
  return { ...spec, inject: { ...inject, web: Object.keys(mapa).length > 0 ? mapa : null } };
}

/**
 * O mapa como vai ao ARQUIVO e como volta dele: uma lista de quem busca, cada item o
 * slug (busca livre), `{slug: pergunta}` (só a pergunta) ou `{slug: {pergunta, sites}}`
 * (com recorte de sites). É lista, e não mapa, porque o emissor do Code omite valor
 * vazio por regra (`yaml-phase-doc.vazio`), e `{slug: ""}` perderia quem busca sem
 * pergunta.
 */
/** A forma de objeto no arquivo. `qualquer_fonte` ausente quer dizer "só os sites"
    quando há sites e "qualquer fonte" quando não há, que é o que a forma de 21/10
    (tarde), sem a chave, já dizia. */
export interface BuscaNoArquivo {
  pergunta?: string;
  sites?: string[];
  qualquer_fonte?: boolean;
}
export type ItemDeBuscaNoArquivo = string | Record<string, string | BuscaNoArquivo>;

export function paraOArquivo(mapa: Record<string, BuscaDoAgente>): ItemDeBuscaNoArquivo[] {
  return Object.entries(mapa).map(([addr, b]) => {
    if (b.sites.length > 0) {
      return {
        [addr]: { pergunta: b.pergunta, sites: b.sites, ...(b.qualquerFonte ? { qualquer_fonte: true } : {}) },
      };
    }
    if (b.pergunta) return { [addr]: b.pergunta };
    return addr;
  });
}

export function doArquivo(itens: readonly ItemDeBuscaNoArquivo[]): Record<string, BuscaDoAgente> {
  const mapa: Record<string, BuscaDoAgente> = {};
  for (const item of itens) {
    if (typeof item === "string") mapa[item] = BUSCA_LIVRE;
    else {
      for (const [addr, valor] of Object.entries(item)) {
        if (typeof valor === "string") {
          mapa[addr] = { pergunta: valor, qualquerFonte: true, sites: [] };
          continue;
        }
        const sites = valor.sites ?? [];
        mapa[addr] = limpa({
          pergunta: valor.pergunta ?? "",
          sites,
          qualquerFonte: typeof valor.qualquer_fonte === "boolean" ? valor.qualquer_fonte : sites.length === 0,
        });
      }
    }
  }
  return mapa;
}
