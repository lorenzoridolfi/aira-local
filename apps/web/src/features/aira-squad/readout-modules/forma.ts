/**
 * A FORMA que veio na sessão → o layout que o `ReadoutComposto` desenha (26/10).
 *
 * Até aqui a sala adivinhava a forma pela receita ou pela chave do JSON
 * (`deliverableKind`) e pegava as abas de `LAYOUTS[forma]`, escrito à mão: cada
 * template novo exigia código novo no front, e esquecer não dava erro, o entregável
 * caía no HTML do motor num iframe. Agora o motor grava em `deliverable.data.meta.forma`
 * o cabeçalho e as abas que ESTA sessão usou (as do squad, `entregavel.abas`, ou as do
 * `layout.json` do template), copiadas no momento da sessão, e é por elas que a sala
 * desenha.
 *
 * O que é do squad vem da forma: cabeçalho, abas, módulos e grupos. O que é só de tela
 * (`rotulos` por módulo, `grupos: "lista"`, `className` do mural) vem do layout do front
 * da mesma forma, quando ele existe, casado por `value` da aba. Módulo que o front não
 * conhece (novo no corpus, sem bloco em `MODULOS`) fica de fora, e a aba que ficou vazia
 * também: o `resolver` do `ReadoutComposto` lança para slug desconhecido, e um módulo a
 * mais no corpus não pode derrubar o documento inteiro.
 *
 * Sem `meta.forma` (sessão gravada antes de 26/10), o caminho é o de sempre.
 */

import { deliverableKind } from "../lib/readout";
import type { DeliverableData, FormaDoEntregavel, ReadoutMeta } from "../lib/squad-engine";
import { LAYOUTS } from "./layouts";
import { MODULOS } from "./registro";
import type { AbaDoLayout, ItemDeAba, Layout } from "./types";

/** O layout da forma, herdando de `base` só o que é de tela. `null` quando o cabeçalho
    não existe no registro do front: sem ele não há documento. */
export function layoutDaForma(forma: FormaDoEntregavel, base?: Layout): Layout | null {
  if (!forma?.cabecalho || !MODULOS[forma.cabecalho]) return null;
  const conhecido = (slug: string) => Boolean(MODULOS[slug]);
  const daTela = new Map((base?.abas ?? []).map((a) => [a.value, a]));
  const abas: AbaDoLayout[] = [];
  for (const aba of forma.abas ?? []) {
    const modulos: ItemDeAba[] = [];
    for (const item of aba.modulos ?? []) {
      if (Array.isArray(item)) {
        const grupo = item.filter(conhecido);
        // Grupo de um vira item solto; grupo vazio some.
        if (grupo.length > 1) modulos.push(grupo);
        else if (grupo.length === 1) modulos.push(grupo[0]);
      } else if (conhecido(item)) {
        modulos.push(item);
      }
    }
    if (modulos.length === 0) continue;
    const vizinha = daTela.get(aba.valor);
    abas.push({
      value: aba.valor,
      label: aba.rotulo,
      modulos,
      ...(vizinha?.className ? { className: vizinha.className } : {}),
      ...(vizinha?.grupos ? { grupos: vizinha.grupos } : {}),
    });
  }
  return { cabecalho: forma.cabecalho, abas, ...(base?.rotulos ? { rotulos: base.rotulos } : {}) };
}

/** O layout do entregável de uma sessão: a forma que veio nela vence; sem forma, o
    layout da receita ou da chave do JSON; sem nenhum, `null` (a sala cai no HTML). */
export function layoutDoEntregavel(data: DeliverableData | null | undefined): Layout | null {
  if (!data) return null;
  const kind = deliverableKind(data);
  const base = kind === "unknown" ? undefined : LAYOUTS[kind];
  const forma = (data as { meta?: ReadoutMeta }).meta?.forma;
  if (forma) {
    const daForma = layoutDaForma(forma, base);
    if (daForma) return daForma;
  }
  return base ?? null;
}
