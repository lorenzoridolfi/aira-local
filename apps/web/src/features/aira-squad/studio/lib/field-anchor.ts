/**
 * fieldPath → nó da árvore do compor — a âncora do "Ir para o campo" (pin 22).
 *
 * O vocabulário de `fieldPath` é o mesmo dos achados (`studio-validate.ts` hoje;
 * `corpus.conformidade.Achado.field_path` quando a rota real chegar) e os ids
 * de nó são os de `compose-tree.ts`. Mapear AQUI, num módulo puro, é o que
 * mantém a promessa "todo achado ancora": um fieldPath novo sem regra cai no
 * nó de grupo mais próximo, nunca em lugar nenhum.
 */

import type { ComposeNodeId } from "../compose/compose-tree";

export function anchorForFieldPath(fieldPath: string): ComposeNodeId {
  const partes = fieldPath.split(".");

  if (partes[0] === "elenco") {
    // elenco.<roleId>[...]: o nó do papel — agente/dossiê abrem o mesmo slot.
    return partes[1] ? `cast:${partes[1]}` : "group:cast";
  }
  if (partes[0] === "fases") {
    // fases.participacao é achado do squad inteiro → grupo Processo;
    // fases.<phaseId>.* → o nó da fase.
    if (!partes[1] || partes[1] === "participacao") return "group:process";
    return `phase:${partes[1]}`;
  }
  // "processo" é o achado do processo VAZIO (2026-09-08): não há fase para onde
  // apontar, e o grupo é o nó que a árvore desenha mesmo sem filhos. Sem esta
  // linha ele caía no `def:identity` do fim, mandando quem clica em "Ir para o
  // campo" para a Definição.
  if (partes[0] === "processo") return "group:process";
  if (partes[0] === "verificacao" || partes[0].startsWith("quality_gate")) {
    return "result:gate";
  }
  if (partes[0] === "entregavel" || partes[0] === "readout") {
    return "result:deliverable";
  }
  if (partes[0] === "contexto" || partes[0] === "context") return "def:context";
  if (partes[0] === "postura" || partes[0] === "posture") return "def:posture";
  // identidade.*, name, description, language, orchestrator… e o resto do
  // manifesto: o formulário de identidade é o nó default da Definição.
  return "def:identity";
}
