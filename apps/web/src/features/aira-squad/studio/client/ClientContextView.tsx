/**
 * **Diretrizes**: as diretrizes gerais do cliente (spec 2026-10-20 §5.2) e os sites de
 * pesquisa dele (spec 2026-10-19 §10.4.4), num cartão só, em duas colunas, com UM
 * Reverter e UM Salvar para tudo (desde 21/10). À esquerda, o texto das diretrizes e
 * "Como o agente vê"; à direita, a lista de sites que os squads novos copiam. O
 * alcance e a régua que separa diretriz de fato e de comportamento ficam no ⓘ ao
 * lado do título, como a descrição do squad na ficha dele: o que se lê uma vez não
 * ocupa linha.
 *
 * Os documentos moram na seção Dossiês (`ClientDossiesView`), ao lado dos dossiês do
 * acervo; o que muda numa fase é o comportamento do agente, na ficha do squad
 * (`FichaDoSquadParaOCliente`, spec 2026-10-19 §10.7).
 *
 * Nada aqui lê a loja do estúdio: o alcance vem de `resumo`, e a camada de `GET /layer`.
 */

import { useMemo, useState, type ReactNode } from "react";
import { Label } from "@aira/ui/components/label";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { cn } from "@/lib/utils";
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import {
  CampoComTeto,
  CardDaCamada,
  DIRETRIZES_MAX_CHARS,
  PLACEHOLDER_DAS_DIRETRIZES,
  useClientLayerView,
} from "../../components/ClientLayerEditor";
import { Moldura, SOB_A_TRILHA, Trilha } from "../../components/Moldura";
import { LibrarySectionHeader } from "../../library/LibrarySectionHeader";
import { useClientLayerResumo, type ClientBuscaWeb, type ClientLayerCamada } from "../../lib/use-client-layer";
import { fraseDeAlcance } from "./alcance";
import {
  BuscaNaWebDoCliente,
  SEM_POLITICA_DO_CLIENTE,
  buscaWebMudou,
  politicaDoClienteLimpa,
} from "./BuscaNaWebDoCliente";
import { ComoOAgenteVe } from "./ComoOAgenteVe";
import { RECURSOS_DA_CAMADA } from "./recursos-da-camada";

const CAMADA_DO_CLIENTE: ClientLayerCamada = {};

/** A régua das três camadas, dita onde a pessoa escreve (a spec 2026-10-20 §5.2 e o
    §10.7 de 2026-10-19): a diretriz vale em toda fase e em todo squad; o fato é dossiê;
    o que muda só numa fase é comportamento. */
export const REGUA_DAS_DIRETRIZES =
  "Diretriz diz como agir, em todo squad e em toda fase. Fatos vão em Dossiês; o que muda só numa fase vai no comportamento do agente, na ficha do squad.";

export function ClientContextView({
  tenantId,
  header,
}: {
  tenantId: string;
  /** O cabeçalho da seção (as abas Squads · Diretrizes · Dossiês), de quem monta a aba. */
  header?: ReactNode;
}) {
  const { tenants } = useTenants();
  const nome = tenants.find((t) => t.id === tenantId)?.name ?? "Cliente";
  const resumo = useClientLayerResumo(tenantId);

  /* O preview segue o que foi salvo. */
  const [revisao, setRevisao] = useState(0);
  const view = useClientLayerView(tenantId, nome, CAMADA_DO_CLIENTE, () => {
    setRevisao((n) => n + 1);
    resumo.recarregar();
  });
  const { layer } = view;

  const squads = useMemo(() => resumo.data?.squads ?? [], [resumo.data]);
  const dica = `${fraseDeAlcance("cliente", { cliente: nome, squads })} ${REGUA_DAS_DIRETRIZES}`;

  /* Os dois rascunhos do cartão, com um Salvar só: cada um grava o que mudou. `null` é
     "ninguém mexeu" e mostra o salvo: a seção monta antes de a camada chegar, e um
     rascunho que nascesse do vazio fingia texto não salvo (e o Salvar apagaria o gravado). */
  const textoSalvo = layer.data.diretrizes?.corpoMd ?? "";
  const [rascunhoDoTexto, setTexto] = useState<string | null>(null);
  const texto = rascunhoDoTexto ?? textoSalvo;
  const buscaSalva = layer.data.buscaWeb ?? SEM_POLITICA_DO_CLIENTE;
  const [rascunhoDaBusca, setBusca] = useState<ClientBuscaWeb | null>(null);
  const busca = rascunhoDaBusca ?? buscaSalva;
  const longo = texto.length > DIRETRIZES_MAX_CHARS;
  const textoMudou = texto !== textoSalvo;
  /* A v4 ainda não guarda a busca na web do cliente (`recursos-da-camada.ts`). */
  const comBusca = RECURSOS_DA_CAMADA.buscaNaWeb;
  const buscaMudou = comBusca && buscaWebMudou(busca, buscaSalva);

  const salvar = async () => {
    const limpa = politicaDoClienteLimpa(busca);
    const [, buscaOk] = await Promise.all([
      textoMudou ? layer.salvarDiretrizes(texto) : Promise.resolve(true),
      buscaMudou ? (layer.salvarBuscaWeb?.(limpa) ?? Promise.resolve(false)) : Promise.resolve(true),
    ]);
    if (buscaMudou && buscaOk) setBusca(limpa);
  };

  return (
    <Moldura
      header={header ?? <LibrarySectionHeader />}
      arvoreLabel={`Diretrizes de ${nome}`}
      /* Um editor só, sem lista: a coluna fica vazia, aberta ou no rail como a pessoa
         a deixou na aba de onde veio. O nome do cliente na trilha não é botão: não há
         para onde voltar dentro da seção. */
      trilha={<Trilha passos={[{ rotulo: nome }, { rotulo: "Diretrizes" }]} />}
    >
      <ScrollArea className="min-h-0 flex-1">
        <div className={cn("w-full px-6 pb-6 pt-4", SOB_A_TRILHA)}>
          <CardDaCamada
            titulo="Diretrizes"
            dica={dica}
            mudou={textoMudou || buscaMudou}
            podeSalvar={(textoMudou || buscaMudou) && !longo}
            onReverter={() => {
              setTexto(null);
              setBusca(null);
            }}
            onSalvar={salvar}
            moldura
          >
            {/* Duas colunas (desde 21/10): o texto e o preview à esquerda, a busca
                na web à direita; abaixo de 64rem uma embaixo da outra. */}
            <div className={cn("grid gap-6", comBusca && "lg:grid-cols-2")}>
              <div className="grid content-start gap-4">
                {/* O rótulo equilibra as duas colunas: o mesmo feitio do
                    "Sites de pesquisa" da direita, e ligado ao campo pelo `id`, então o
                    nome acessível é o que se vê. "Tom e regras" diz o que se escreve
                    aqui; "prompt" é termo de motor e fica fora da tela. */}
                <div className="grid gap-3">
                  <Label htmlFor="diretrizes-do-cliente">Tom e regras</Label>
                  {/* O placeholder mostra o formato: tópicos curtos, um por linha, em
                      markdown se quiser. É um texto só, sem lista nem ordem na tela. */}
                  <CampoComTeto
                    id="diretrizes-do-cliente"
                    value={texto}
                    onChange={setTexto}
                    placeholder={PLACEHOLDER_DAS_DIRETRIZES}
                    max={DIRETRIZES_MAX_CHARS}
                  />
                </div>
                <ComoOAgenteVe
                  tenantId={tenantId}
                  camada={CAMADA_DO_CLIENTE}
                  rotulo={`O que todo agente recebe nas sessões de ${nome}`}
                  nonce={revisao}
                  mudou={textoMudou}
                />
              </div>
              {comBusca && <BuscaNaWebDoCliente nomeDoCliente={nome} valor={busca} onChange={setBusca} />}
            </div>
          </CardDaCamada>
        </div>
      </ScrollArea>
    </Moldura>
  );
}
