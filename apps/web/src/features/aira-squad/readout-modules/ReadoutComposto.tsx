/**
 * ReadoutComposto — o entregável montado a partir de um LAYOUT e do REGISTRO.
 *
 * É o que substitui os quatro `*Readout.tsx`: em vez de cada forma decidir em
 * JSX qual bloco, alimentado por qual chave do JSON, em qual aba, o layout
 * lista módulos e o registro diz como cada um lê o dado e o desenha.
 *
 * O contrato de leitura que os readouts fixaram continua valendo aqui:
 *   · seção sem fonte some — módulo cujo adapter devolve `null` não renderiza;
 *   · aba sem módulo vivo some (é o `available` do `ReadoutTabs`);
 *   · os adapters rodam UMA vez por `data` (memo), não a cada render de aba;
 *   · a procedência é RENDER-LEVEL: o dado chega cru e limpo (`Entrada`), e
 *     cada módulo escolhe de qual lado lê;
 *   · o inventário de fontes (`data.fontes`) vai ao contexto dos chips, para
 *     qualquer bloco de texto, em qualquer forma.
 *
 * Modo print (`ReadoutPrintContext`): nada muda aqui — `ReadoutTabs` vira
 * capítulos e renderiza os painéis uma vez por capítulo, como antes.
 */

import { Fragment, createElement, useMemo, type ReactNode } from "react";
import type { DeliverableData } from "../lib/squad-engine";
import { deepCleanRefs } from "../lib/readout";
import {
  ReadoutSectionGroup,
  ReadoutShell,
  ReadoutTabPanel,
  ReadoutTabs,
  type ReadoutTab,
} from "../components/readout-blocks";
import { AccordionList } from "../components/ExpandableCard";
import { FontesProvider } from "../components/SourceChips";
import { MODULOS } from "./registro";
import type { Entrada, ItemDeAba, Layout } from "./types";

/** As props resolvidas de cada módulo do layout, ou `null` quando o módulo
    não tem o que mostrar. Calculado uma vez por `data`. */
function resolver(layout: Layout, entrada: Entrada): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const slugs = [layout.cabecalho, ...layout.abas.flatMap((a) => a.modulos.flat())];
  for (const slug of slugs) {
    const mod = MODULOS[slug];
    if (!mod) throw new Error(`layout aponta para módulo desconhecido: "${slug}"`);
    const rotulos = layout.rotulos?.[slug];
    out.set(slug, mod.adapter(entrada, rotulos ? { rotulos } : undefined));
  }
  return out;
}

/** Como a vista Entregável do estúdio envolve cada módulo desenhado (para
    acender, rolar até ele e nomeá-lo por `data-modulo`). A sala não envolve. */
export type EnvolverModulo = (slug: string, node: ReactNode) => ReactNode;

function renderizar(
  slug: string,
  resolvidos: Map<string, unknown>,
  envolver?: EnvolverModulo,
): ReactNode {
  const props = resolvidos.get(slug);
  if (props === null || props === undefined) return null;
  const node = createElement(MODULOS[slug].componente, { key: slug, ...(props as object) });
  return envolver ? envolver(slug, node) : node;
}

function vivo(item: ItemDeAba, resolvidos: Map<string, unknown>): boolean {
  const slugs = Array.isArray(item) ? item : [item];
  return slugs.some((s) => resolvidos.get(s) != null);
}

export function ReadoutComposto({
  data,
  layout,
  aba,
  onAbaChange,
  envolver,
  fluxo,
}: {
  data: DeliverableData;
  layout: Layout;
  /** Aba controlada (a vista Entregável do estúdio a espelha na barra
      lateral). Sem os dois, o `ReadoutTabs` cuida sozinho, como na sala. */
  aba?: string;
  onAbaChange?: (value: string) => void;
  envolver?: EnvolverModulo;
  /** Documento em FLUXO, sem rolagem própria — quem rola é o container de
      fora. É a prévia do bloco 4 do plano; ver `ReadoutShell`. */
  fluxo?: boolean;
}) {
  const entrada = useMemo<Entrada>(() => ({ raw: data, limpo: deepCleanRefs(data) }), [data]);
  const resolvidos = useMemo(() => resolver(layout, entrada), [layout, entrada]);

  const tabs: ReadoutTab[] = layout.abas.map((a) => ({
    value: a.value,
    label: a.label,
    available: a.modulos.some((item) => vivo(item, resolvidos)),
  }));

  return (
    <FontesProvider fontes={"fontes" in data ? data.fontes : undefined}>
      <ReadoutShell fluxo={fluxo}>
        {renderizar(layout.cabecalho, resolvidos, envolver)}
        <ReadoutTabs tabs={tabs} value={aba} onValueChange={onAbaChange}>
          {layout.abas.map((aba) => (
            <ReadoutTabPanel key={aba.value} value={aba.value} className={aba.className}>
              {aba.modulos.map((item, i) => {
                if (!vivo(item, resolvidos)) return null;
                if (Array.isArray(item)) {
                  const Grupo = aba.grupos === "lista" ? AccordionList : ReadoutSectionGroup;
                  return (
                    <Grupo key={`grupo-${i}`}>
                      {item.map((slug) => (
                        <Fragment key={slug}>{renderizar(slug, resolvidos, envolver)}</Fragment>
                      ))}
                    </Grupo>
                  );
                }
                return <Fragment key={item}>{renderizar(item, resolvidos, envolver)}</Fragment>;
              })}
            </ReadoutTabPanel>
          ))}
        </ReadoutTabs>
      </ReadoutShell>
    </FontesProvider>
  );
}
