import { Label } from "@aira/ui/components/label";

import type { ClientBuscaWeb } from "../../lib/use-client-layer";
import { ListaDeSites, politicaLimpa } from "../compose/sections/BuscaNaWebDoSquad";
import { LabelHint } from "../compose/sections/LabelHint";

/**
 * Os **sites de pesquisa** do CLIENTE, na seção Diretrizes (spec 2026-10-19 §10.4.4,
 * 21/10): os sites que costumam servir às pesquisas dele, um por linha, com o campo e
 * o **Adicionar** das Regras do squad (`ListaDeSites`). É uma lista de sugestões, não
 * um bloqueio (desde 21/10: Diretrizes lista os sites comuns de pesquisa do cliente e não
 * o impede de buscar na web): sem interruptor e sem a
 * citação da URL, que são do squad. Os squads novos do cliente nascem com a lista
 * copiada nos sites permitidos (`useCreateSquad`), e depois cada um segue o seu
 * caminho; os que já existem não mudam.
 *
 * É a coluna da direita do cartão **Diretrizes** (`ClientContextView`), com o rascunho
 * e o Salvar de lá. `web` e `citarUrl` da linha gravada passam intactos: nenhuma tela
 * os escreve mais, e o Salvar não os apaga em silêncio.
 */
export const SEM_POLITICA_DO_CLIENTE: ClientBuscaWeb = { web: false, dominios: [], citarUrl: false };

/** A política como vai ao banco: hosts normalizados, sem vazio nem repetição. */
export function politicaDoClienteLimpa(b: ClientBuscaWeb): ClientBuscaWeb {
  const limpa = politicaLimpa({ domains: b.dominios, citeUrl: b.citarUrl });
  return { web: b.web, dominios: limpa.domains, citarUrl: limpa.citeUrl };
}

export function buscaWebMudou(a: ClientBuscaWeb, b: ClientBuscaWeb): boolean {
  return a.web !== b.web || a.citarUrl !== b.citarUrl || a.dominios.join("\n") !== b.dominios.join("\n");
}

export function BuscaNaWebDoCliente({
  nomeDoCliente,
  valor,
  onChange,
}: {
  nomeDoCliente: string;
  valor: ClientBuscaWeb;
  onChange: (proxima: ClientBuscaWeb) => void;
}) {
  return (
    <div className="grid content-start gap-3">
      <div className="flex items-center gap-1.5">
        <Label asChild>
          <h3>Sites de pesquisa</h3>
        </Label>
        <LabelHint
          texto={`Sites que costumam servir às pesquisas de ${nomeDoCliente}. Os squads novos dele já nascem com estes sites, e cada squad pode mudar a lista.`}
        />
      </div>
      <ListaDeSites
        sites={valor.dominios}
        rotuloDoCampo="Novo site de pesquisa"
        onChange={(dominios) => onChange({ ...valor, dominios })}
      />
    </div>
  );
}
