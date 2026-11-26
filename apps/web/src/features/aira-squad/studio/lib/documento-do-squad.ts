/**
 * O par que transforma as abas do entregável em DOCUMENTO: o layout que o
 * `ReadoutComposto` desenha e o dado de exemplo que ele lê.
 *
 * Saiu de dentro da vista Entregável em 2026-09-17, quando o bloco 4 do plano
 * passou a VISUALIZAR o mesmo documento (só leitura, no diálogo): eram as duas
 * linhas que a vista calculava para si, e a segunda cópia seria a que
 * divergiria no primeiro módulo novo do registro.
 *
 * Nada aqui roda nem chama rede: o conteúdo é o exemplo do contrato de cada
 * componente, o mesmo que o motor monta para si (`_exemplo_montado`).
 */

import type { DeliverableData } from "../../lib/squad-engine";
import { MODULOS } from "../../readout-modules/registro";
import type { Layout } from "../../readout-modules/types";
import { exemploMontado, type ModulosCorpus } from "./modulos";
import type { StudioDeliverableTab } from "./studio-types";

/**
 * O layout que o documento desenha: as abas do squad, só com módulos que o
 * registro sabe desenhar (o corpus garante isso; a tela não confia). `null` =
 * sem cabeçalho desenhável, e aí não há documento — é o template fechado, que
 * a sessão preenche inteiro.
 */
export function layoutDoDocumento(
  cabecalho: string | null,
  abas: readonly StudioDeliverableTab[],
): Layout | null {
  if (!cabecalho || !MODULOS[cabecalho]) return null;
  return {
    cabecalho,
    abas: abas.map((a) => ({
      value: a.value,
      label: a.label,
      modulos: a.modulos
        .map((item) =>
          Array.isArray(item) ? item.filter((s) => MODULOS[s]) : MODULOS[item] ? item : null,
        )
        .filter(
          (item): item is string | string[] =>
            item !== null && (!Array.isArray(item) || item.length > 0),
        ),
    })),
  };
}

/** O exemplo de cada contrato, na forma que o documento lê. */
export function dadosDeExemplo(
  slugs: readonly string[],
  corpus: ModulosCorpus,
): DeliverableData {
  return exemploMontado(slugs, corpus) as unknown as DeliverableData;
}
