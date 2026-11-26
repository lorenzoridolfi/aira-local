/**
 * O comportamento do agente em cada fase de um squad, para um cliente, em memória: a
 * tela roda sem o motor. O contrato é o de `routes/comportamentos.py` (spec
 * `2026-10-19-contexto-do-cliente-design.md` §10.7): a célula é a versão do cliente da
 * tarefa e da busca na web do agente naquela fase, e o PUT manda só o que mudou.
 *
 *   GET    /squad/clients/{tenant}/squads/{squad}/comportamentos
 *          → { comportamentos: [{ faseId, agente, tarefa, busca, atualizadoEm }] }
 *   PUT    /squad/clients/{tenant}/squads/{squad}/comportamentos/{faseId}/{agente}
 *          { tarefa?, busca? } → a célula gravada (ou nada, 204, quando ficou vazia)
 *   DELETE /squad/clients/{tenant}/squads/{squad}/comportamentos/{faseId}/{agente}
 *   POST   /squad/comportamentos/copiar  { deSquad, paraSquad } → { copiados }
 *
 * Cópia, e não herança: duplicar um squad leva o que cada cliente tinha registrado no
 * original naquele momento, e depois cada um segue o seu caminho. Sem nada registrado,
 * a cópia nasce sem nada.
 */

import type { BuscaDoAgente } from "../studio/lib/studio-types";

export interface MockComportamento {
  faseId: string;
  agente: string;
  tarefa: string;
  busca: BuscaDoAgente | null;
  atualizadoEm: string;
}

interface Linha extends MockComportamento {
  tenant: string;
  squad: string;
}

type Corpo = Record<string, unknown> | undefined;

const store = new Map<string, Linha>();
const chave = (tenant: string, squad: string, faseId: string, agente: string) =>
  `${tenant}|${squad}|${faseId}|${agente}`;

function buscaDoCorpo(valor: unknown): BuscaDoAgente | null {
  if (!valor || typeof valor !== "object") return null;
  const b = valor as Partial<BuscaDoAgente>;
  return {
    pergunta: String(b.pergunta ?? "").trim(),
    qualquerFonte: b.qualquerFonte !== false,
    sites: Array.isArray(b.sites) ? b.sites.map((s) => String(s).trim()).filter(Boolean) : [],
  };
}

/** Troca o que veio e guarda o resto; sem tarefa e sem busca a célula some. */
function gravar(
  tenant: string,
  squad: string,
  faseId: string,
  agente: string,
  mudanca: { tarefa?: string; busca?: BuscaDoAgente | null },
): MockComportamento | null {
  const k = chave(tenant, squad, faseId, agente);
  const atual = store.get(k);
  const tarefa = "tarefa" in mudanca ? (mudanca.tarefa ?? "") : (atual?.tarefa ?? "");
  const busca = "busca" in mudanca ? (mudanca.busca ?? null) : (atual?.busca ?? null);
  if (!tarefa.trim() && busca === null) {
    store.delete(k);
    return null;
  }
  const linha: Linha = { tenant, squad, faseId, agente, tarefa, busca, atualizadoEm: new Date().toISOString() };
  store.set(k, linha);
  return dto(linha);
}

const dto = ({ faseId, agente, tarefa, busca, atualizadoEm }: Linha): MockComportamento => ({
  faseId,
  agente,
  tarefa,
  busca,
  atualizadoEm,
});

/* A semente de Autocompara (o mesmo tenant de `AUTOCOMPARA` em `lib/api-mocks.ts`). A
   regra do CFO era da camada do agente, que valia em todo squad do cliente; com o
   comportamento por fase, ela virou a tarefa dele para Autocompara em cada fase em que
   ele participa nos dois squads dela, como a migração faria com o que já estava gravado. */
const AUTOCOMPARA = "b7a4c1e2-5d3f-4a6b-9c8d-2e1f0a9b8c7d";
const TAREFA_DO_CFO =
  "Traga o retorno em R$ por ano e o payback em meses; o comitê de Autocompara decide por payback abaixo de 12 meses. " +
  "Separe custo evitado de receita nova.";
const SEMENTE: [squad: string, fases: string[]][] = [
  ["bonus-e-vigencia-na-cotacao", ["4", "5", "6"]],
  ["ideacao-da-solucao", ["1", "4", "8"]],
];

/** Volta ao estado inicial, com a semente. Os testes chamam entre um caso e outro. */
export function reiniciarComportamentosDoMock(): void {
  store.clear();
  for (const [squad, fases] of SEMENTE) {
    for (const faseId of fases) gravar(AUTOCOMPARA, squad, faseId, "diretor-financeiro", { tarefa: TAREFA_DO_CFO });
  }
}
reiniciarComportamentosDoMock();

const DO_SQUAD = /^\/squad\/clients\/([^/]+)\/squads\/([^/]+)\/comportamentos$/;
const DA_CELULA = /^\/squad\/clients\/([^/]+)\/squads\/([^/]+)\/comportamentos\/([^/]+)\/([^/]+)$/;
const COPIAR = "/squad/comportamentos/copiar";

/** `{ data }` quando a requisição é desta camada; senão `null`, e o `resolveMock` segue. */
export function resolverComportamentosNoMock(pathname: string, method: string, corpo: Corpo): { data: unknown } | null {
  const d = decodeURIComponent;
  const doSquad = DO_SQUAD.exec(pathname);
  if (doSquad && method === "GET") {
    const [, tenant, squad] = doSquad.map(d);
    const comportamentos = [...store.values()].filter((l) => l.tenant === tenant && l.squad === squad).map(dto);
    return { data: { comportamentos } };
  }
  const daCelula = DA_CELULA.exec(pathname);
  if (daCelula && method === "PUT") {
    const [, tenant, squad, faseId, agente] = daCelula.map(d);
    const mudanca: { tarefa?: string; busca?: BuscaDoAgente | null } = {};
    if (corpo && "tarefa" in corpo) mudanca.tarefa = String(corpo.tarefa ?? "");
    if (corpo && "busca" in corpo) mudanca.busca = buscaDoCorpo(corpo.busca);
    return { data: gravar(tenant, squad, faseId, agente, mudanca) };
  }
  if (daCelula && method === "DELETE") {
    const [, tenant, squad, faseId, agente] = daCelula.map(d);
    store.delete(chave(tenant, squad, faseId, agente));
    return { data: null };
  }
  if (pathname === COPIAR && method === "POST") {
    const de = String(corpo?.deSquad ?? "");
    const para = String(corpo?.paraSquad ?? "");
    const doOriginal = [...store.values()].filter((l) => l.squad === de);
    for (const l of doOriginal) gravar(l.tenant, para, l.faseId, l.agente, { tarefa: l.tarefa, busca: l.busca });
    return { data: { copiados: doOriginal.length } };
  }
  return null;
}
