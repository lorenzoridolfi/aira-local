/**
 * Lê os arquivos de squads e de agentes do banco e os despacha na loja
 * (`arquivados/loaded`, `agentes-arquivados/loaded`) assim que a fronteira da autoria
 * monta. Sem isto a carga só acontecia no `ComposeView`, e a biblioteca aberta direto
 * (F5 em `/canvas/library/squads`) listava como ativo o que estava arquivado no banco.
 * Não renderiza nada; os hooks já guardam o resultado na loja.
 *
 * Desde 31/10 (item 7.3) também traz os processos do banco, que antes vinham da fixture.
 */

import { useArquivoDeAgentes } from "./use-arquivo-de-agentes";
import { useArquivoDeSquads } from "./use-arquivo-de-squads";
import { useProcessosDoBanco } from "./use-processos-do-banco";

export function CargaDosArquivos() {
  useArquivoDeSquads();
  useArquivoDeAgentes();
  useProcessosDoBanco();
  return null;
}
