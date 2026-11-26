/**
 * A seção **Agentes** da aba do cliente (23/10, a fase 2 da spec
 * `2026-10-22-copia-do-cliente`): os agentes dos squads associados ao cliente, na mesma
 * ficha da aba Agentes do Squad Studio, editável do mesmo jeito. A diferença é onde o
 * Salvar grava: sempre na cópia do cliente (`gravacaoDoAgenteDoCliente`), nunca no agente
 * do acervo. A primeira gravação cria a cópia; as seguintes a atualizam; **Voltar ao
 * original** a apaga, e o cliente volta a ler o agente do acervo.
 *
 * A loja chega aqui já na visão do cliente (`StudioVistaProvider` no `ClientTabView`):
 * a cópia ocupa o lugar do agente do acervo com o slug da origem, e por isso a lista, a
 * ficha e o "Squads que usam" falam da cópia sem saber dela. Criar, arquivar, excluir e
 * duplicar são do acervo e ficam no Squad Studio.
 */

import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { useConfirm } from "@/hooks/use-confirm";
import { AgentsExplorer } from "../../components/AgentsExplorer";
import { useCorpusAgents } from "../../lib/corpus-agents";
import type { ExplorerSelection } from "../../types";
import { perspectivaDoAgente } from "../lib/agent-persona";
import { agenteComRascunho } from "../lib/agente-do-rascunho";
import { gravacaoDoAgenteDoCliente, slugDaCopiaDoAgente } from "../lib/copia-do-cliente";
import { useStudioStore } from "../lib/studio-store";
import { expertsParaFicha } from "../lib/studio-to-vitrine";
import { useSquadsDaAbaDoCliente } from "./use-visao-do-cliente";

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function ClientAgentsView({
  tenantId,
  nomeDoCliente,
  header,
  busca = "",
}: {
  tenantId: string;
  nomeDoCliente: string;
  /** O cabeçalho da seção (as abas da aba do cliente), de quem monta a aba. */
  header: ReactNode;
  /** O termo da lupa do cabeçalho: recorta a lista. */
  busca?: string;
}) {
  const { state, dispatch } = useStudioStore();
  const confirm = useConfirm();
  const corpusAgents = useCorpusAgents();
  const squads = useSquadsDaAbaDoCliente(tenantId);
  const [aberto, setAberto] = useState<ExplorerSelection | null>(null);

  /* Só os agentes que os squads do cliente escalam, na ordem em que aparecem neles. */
  const doCliente = useMemo(() => {
    const slugs = new Set(squads.flatMap((s) => s.members.map((m) => m.agentSlug)));
    return expertsParaFicha(corpusAgents.agents, state.agents, state.methods).filter((e) => slugs.has(e.id));
  }, [squads, corpusAgents.agents, state.agents, state.methods]);
  const buscados = useMemo(() => {
    const termo = semAcento(busca.trim());
    if (!termo) return doCliente;
    return doCliente.filter((e) => semAcento(`${e.name} ${e.role} ${e.description}`).includes(termo));
  }, [doCliente, busca]);

  const agenteDaLoja = (slug: string) => state.agents.find((a) => a.slug === slug) ?? null;
  const metodosCadastrados = useMemo(
    () => state.methods.map((m) => ({ slug: m.slug, name: m.name, description: m.description, modes: m.modes })),
    [state.methods],
  );

  const abertoNaLoja = aberto?.kind === "expert" ? agenteDaLoja(aberto.expertId) : null;
  const abertoEhCopia = abertoNaLoja?.doCliente === tenantId;

  const voltarAoOriginal = async () => {
    if (!abertoNaLoja?.originSlug) return;
    const ok = await confirm({
      title: "Voltar ao original?",
      description: `${nomeDoCliente} passa a usar o agente do acervo, e a personalização sai. As mudanças feitas para ${nomeDoCliente} se perdem.`,
      confirmLabel: "Voltar ao original",
      tone: "destructive",
    });
    if (!ok) return;
    dispatch({ type: "agent/remove", slug: slugDaCopiaDoAgente(abertoNaLoja.originSlug, tenantId) });
    toast.success("Personalização desfeita", {
      description: `${nomeDoCliente} volta a usar o agente do acervo.`,
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <AgentsExplorer
        header={header}
        experts={buscados}
        agentTab="agent-all"
        selection={aberto}
        onSelect={setAberto}
        onResetSelection={() => setAberto(null)}
        acoesDaTrilha={
          abertoEhCopia ? (
            <div className="flex items-center gap-2">
              <Badge className="shrink-0">Personalizado para {nomeDoCliente}</Badge>
              <Button size="xs" variant="ghost" onClick={() => void voltarAoOriginal()}>
                Voltar ao original
              </Button>
            </div>
          ) : undefined
        }
        /* O mesmo Salvar da aba Agentes do Squad Studio (`agenteComRascunho`), gravado na
           cópia do cliente: a primeira vez a cria, depois a atualiza. */
        onSaveAgent={(expert, rascunho) => {
          const atual = agenteDaLoja(expert.id);
          if (!atual) return false;
          const { agente, criar } = gravacaoDoAgenteDoCliente(
            agenteComRascunho(atual, rascunho, state.methods),
            tenantId,
          );
          dispatch({ type: criar ? "agent/create" : "agent/update", agent: agente });
          toast.success(criar ? `Agente personalizado para ${nomeDoCliente}` : "Agente salvo");
          return true;
        }}
        podeAutorarAgente={(expert) => agenteDaLoja(expert.id) !== null}
        confirmarDescarte={() =>
          confirm({
            title: "Descartar as alterações?",
            description: "As alterações neste agente serão perdidas.",
            confirmLabel: "Descartar",
            tone: "destructive",
          })
        }
        methodCatalog={metodosCadastrados}
        perspectiveOf={(id) => {
          const agente = agenteDaLoja(id);
          return agente ? perspectivaDoAgente(agente.persona) : undefined;
        }}
        /* Só os squads deste cliente: os outros não são assunto da aba dele. */
        squadsUsing={(id) => squads.filter((s) => s.members.some((m) => m.agentSlug === id)).map((s) => s.name)}
        /* `emptyState` toma o lugar da grade de cards inteira, não só da lista vazia: entra
           carregando, ou quando não sobra agente nenhum. Com agentes, a grade de sempre. */
        emptyState={
          corpusAgents.loading && doCliente.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Carregando agentes…</p>
          ) : buscados.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {busca.trim() ? "Nenhum agente com esse termo." : `Os squads de ${nomeDoCliente} ainda não têm agentes.`}
            </p>
          ) : undefined
        }
      />
    </div>
  );
}
