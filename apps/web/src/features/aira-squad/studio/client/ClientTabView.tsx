import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { Plus } from "lucide-react";

import { Button } from "@aira/ui/components/button";
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import { LibrarySectionHeader } from "../../library/LibrarySectionHeader";
import { SectionTabs } from "../../library/SectionTabs";
import { RascunhoSujoProvider, useConfirmaSairDoRascunho } from "../../lib/rascunho-sujo";
import type { GestosDoSquad } from "../shelf/ArvoreDeSquads";
import { CreateSquadDialog } from "../create/CreateSquadDialog";
import { agentesNaVisaoDoCliente } from "../lib/copia-do-cliente";
import { StudioVistaProvider, type StudioState } from "../lib/studio-store";
import { ClientAgentsView } from "./ClientAgentsView";
import { ClientContextView } from "./ClientContextView";
import { ClientDossiesView } from "./ClientDossiesView";
import { ClientSquadsView } from "./ClientSquadsView";

export type SecaoDoCliente = "squads" | "diretrizes" | "agentes" | "dossies";

/** O parâmetro da seção na URL (`?section=guidelines`): quem manda um link cai na seção
    certa, e o F5 não volta a Squads. Ausente ou desconhecido é Squads. A URL fala inglês,
    como toda rota de página (21/10); os nomes internos das seções seguem em português, e
    a tradução mora só aqui. */
export const PARAMETRO_DA_SECAO = "section";
const NA_URL: Record<Exclude<SecaoDoCliente, "squads">, string> = {
  diretrizes: "guidelines",
  agentes: "agents",
  dossies: "dossiers",
};
/* `library` foi a seção Dossiês do acervo, de 21/10 a 23/10: o link que circulou cai em
   Dossiês, que hoje mostra os dois. */
const LIBRARY_ANTIGA = "library";
/* O `?secao=` em português durou o 21/10 inteiro: o link que já circulou cai na mesma
   seção e a URL se reescreve em inglês. `acervo` cai em Dossiês, como o `library`. */
const PARAMETRO_ANTIGO = "secao";
const SECOES_ANTIGAS: Record<string, SecaoDoCliente> = {
  squads: "squads",
  diretrizes: "diretrizes",
  dossies: "dossies",
  acervo: "dossies",
};
const secaoDaUrl = (params: URLSearchParams): SecaoDoCliente => {
  const valor = params.get(PARAMETRO_DA_SECAO);
  if (valor === LIBRARY_ANTIGA) return "dossies";
  const daUrl = (Object.keys(NA_URL) as (keyof typeof NA_URL)[]).find((s) => NA_URL[s] === valor);
  if (daUrl) return daUrl;
  return SECOES_ANTIGAS[params.get(PARAMETRO_ANTIGO) ?? ""] ?? "squads";
};
/** A query com a seção, em inglês, sem o parâmetro antigo. */
function comSecao(atual: URLSearchParams, secao: SecaoDoCliente): URLSearchParams {
  const novo = new URLSearchParams(atual);
  novo.delete(PARAMETRO_ANTIGO);
  if (secao === "squads") novo.delete(PARAMETRO_DA_SECAO);
  else novo.set(PARAMETRO_DA_SECAO, NA_URL[secao]);
  return novo;
}

/**
 * A aba do cliente no Squad Studio, em quatro seções (spec 2026-10-20 §5.1): **Squads**,
 * aberta por padrão, com os squads associados a ele e a ficha de cada um para o cliente;
 * **Diretrizes**, como agir com ele (vai no prompt de todo agente), e o contexto do
 * cliente, o espaço que vale em todas as ferramentas dele (spec 2026-10-22, que tirou a
 * seção Anexos: o espaço faz o papel dela); **Agentes**, os dos squads dele, editáveis como
 * no Squad Studio, sempre na cópia do cliente (23/10); e **Dossiês**, os dele, em pastas
 * de documentos curados, e os do acervo que os squads dele leem, onde entra só o
 * complemento dele. De 21/10 a 23/10 os dossiês foram duas seções, do cliente e do
 * acervo, e não havia Agentes. As seções são as abas sublinhadas do cabeçalho, e a aberta
 * vai na URL. Trocar de cliente volta a Squads.
 *
 * A aba inteira lê a loja na visão do cliente (`StudioVistaProvider`): a cópia de cada
 * agente no lugar do agente do acervo, com o slug da origem, para a ficha do squad, a
 * grade do processo e a seção Agentes falarem da mesma coisa.
 *
 * Os editores das seções guardam rascunho em memória: trocar de seção com texto não salvo
 * pergunta antes (`RascunhoSujoProvider`).
 */
export function ClientTabView(props: {
  tenantId: string;
  squadSlug: string | null;
  /** Arquivar e excluir, os do ⋮ da aba Squads; ausentes para quem não cria squad. */
  gestosDoSquad?: GestosDoSquad;
  /** Criar squad liberado (só o mjv-admin): o botão do cabeçalho, o card fantasma da
      grade e o diálogo, que é o mesmo da aba Squads. O squad nasce do cliente escolhido. */
  podeCriarSquad?: boolean;
}) {
  return (
    <VisaoDoCliente tenantId={props.tenantId}>
      <RascunhoSujoProvider>
        <Secoes {...props} />
      </RascunhoSujoProvider>
    </VisaoDoCliente>
  );
}

/** A loja na visão do cliente, para a subárvore: o agente dele no lugar do acervo. */
export function VisaoDoCliente({ tenantId, children }: { tenantId: string; children: ReactNode }) {
  const ver = useCallback(
    (state: StudioState): StudioState => ({ ...state, agents: agentesNaVisaoDoCliente(state.agents, tenantId) }),
    [tenantId],
  );
  return <StudioVistaProvider ver={ver}>{children}</StudioVistaProvider>;
}

function Secoes({
  tenantId,
  squadSlug,
  gestosDoSquad,
  podeCriarSquad = false,
}: {
  tenantId: string;
  squadSlug: string | null;
  gestosDoSquad?: GestosDoSquad;
  podeCriarSquad?: boolean;
}) {
  const { tenants } = useTenants();
  const [criando, setCriando] = useState(false);
  const nome = tenants.find((t) => t.id === tenantId)?.name ?? "Cliente";
  const [params, setParams] = useSearchParams();
  const secao = secaoDaUrl(params);
  const confirmaSair = useConfirmaSairDoRascunho();
  const [busca, setBusca] = useState("");
  /* O link antigo (`?secao=`) se reescreve em inglês, sem sair da seção. */
  const temParametroAntigo = params.has(PARAMETRO_ANTIGO);
  useEffect(() => {
    if (temParametroAntigo) setParams((atual) => comSecao(atual, secaoDaUrl(atual)), { replace: true });
  }, [temParametroAntigo, setParams]);
  const trocar = useCallback(
    (proxima: SecaoDoCliente) => {
      if (proxima === secao || !confirmaSair()) return;
      setBusca("");
      setParams((atual) => comSecao(atual, proxima), { replace: true });
    },
    [secao, confirmaSair, setParams],
  );
  const clienteAnterior = useRef(tenantId);
  useEffect(() => {
    if (clienteAnterior.current === tenantId) return;
    clienteAnterior.current = tenantId;
    setBusca("");
    setParams((atual) => comSecao(atual, "squads"), { replace: true });
  }, [tenantId, setParams]);

  const header = (
    <LibrarySectionHeader
      /* A lupa nas seções que crescem: Squads (como na aba Squads), Agentes e Dossiês (um
         dossiê por assunto). Diretrizes é um texto só. */
      search={
        secao === "dossies"
          ? { label: "Buscar dossiê", placeholder: "Buscar por nome do dossiê ou do documento", value: busca, onChange: setBusca }
          : secao === "agentes"
            ? { label: "Buscar agente", placeholder: "Buscar por nome ou papel", value: busca, onChange: setBusca }
            : secao === "squads"
              ? { label: "Buscar squad", placeholder: "Buscar por nome ou descrição", value: busca, onChange: setBusca }
              : null
      }
      actions={
        secao === "squads" && podeCriarSquad ? (
          <Button variant="ghost" size="xs" onClick={() => setCriando(true)}>
            <Plus />
            Criar squad
          </Button>
        ) : undefined
      }
    >
      <SectionTabs<SecaoDoCliente>
        tabs={[
          { id: "squads", label: "Squads" },
          { id: "diretrizes", label: "Diretrizes" },
          { id: "agentes", label: "Agentes" },
          { id: "dossies", label: "Dossiês" },
        ]}
        value={secao}
        onChange={trocar}
        ariaLabel={`Seção de ${nome}`}
      />
    </LibrarySectionHeader>
  );

  if (secao === "dossies") return <ClientDossiesView tenantId={tenantId} header={header} busca={busca} />;
  if (secao === "agentes") {
    return <ClientAgentsView key={tenantId} tenantId={tenantId} nomeDoCliente={nome} header={header} busca={busca} />;
  }
  return secao === "squads" ? (
    <>
      <ClientSquadsView
        tenantId={tenantId}
        nomeDoCliente={nome}
        squadSlug={squadSlug}
        header={header}
        gestos={gestosDoSquad}
        busca={busca}
        onCriar={podeCriarSquad ? () => setCriando(true) : undefined}
      />
      {podeCriarSquad && <CreateSquadDialog aberto={criando} onClose={() => setCriando(false)} />}
    </>
  ) : (
    <ClientContextView tenantId={tenantId} header={header} />
  );
}
