/**
 * HomeView — landing do demo de totem.
 *
 * Entrada única: time de especialistas + PromptBar centralizados. Ao enviar,
 * abre a triagem pré-canvas do Flint Squad (o agente interpreta o desafio,
 * valida o time e cai no canvas). Sem chat inline. A navegação primária é o
 * sidebar (AppSidebarMVP) montado no AppLayout.
 *
 * Sem a tool AI Squads (revogada pelo admin), a home é a das Personas
 * Sintéticas: a órbita de avatares que era o hero até 13/07, com o convite
 * para rodar uma pesquisa e a barra no rodapé abrindo o /chat, sem o seletor
 * de modo nem o menu "/" de squads (feature-flags-tools.md, regra 7).
 *
 * O cliente roda uma sessão de squad por vez. Se já há uma em andamento, um aviso acima
 * do campo diz que o novo squad entra na fila, antes do envio: enviar continua criando a
 * sessão, e a pessoa só não descobre a fila depois, dentro da sala.
 *
 * O `mjv-admin` sem cliente escolhido cai nessa mesma home, e nela só ficam a
 * órbita e os dois textos: sem "Rodar pesquisa" e sem a barra do rodapé
 * (regra 9 — o recorte é o mesmo que a sidebar aplica às três tools).
 */

import { useMemo, useState, useRef } from "react";
import { useNavigate } from "react-router";
import { Avatar, AvatarImage, AvatarFallback } from "@aira/ui/components/avatar";
import { Button } from "@aira/ui/components/button";
import { PromptBar, type PromptBarHandle } from "@/features/workspaces/components/PromptBar";
import { ChallengeSuggestions } from "./ChallengeSuggestions";
import { HomeHeroOrbit } from "./components/HomeHeroOrbit";
import { RunModeToggle } from "@/components/shared/RunModeToggle";
import { useIsDemoFebraban, useIsFebrabanTenantSelected } from "@/providers/demo-profile";
import { useAuth, useCanUseFeature, useIsMjvAdmin } from "@/providers/AuthProvider";
import { useTenant, useTenantScope } from "@/providers/TenantProvider";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";
import { useHomeAttachments } from "./use-home-attachments";
import { AvisoDaFila } from "@/features/aira-squad/components/AvisoDaFila";
import { lerFila } from "@/features/aira-squad/lib/fila-do-cliente";
import { initialSessionTab, sessionTabPath } from "@/features/aira-squad/lib/session-route";
import { ABRIR_SESSAO_PAUSADA, avisoDaHome } from "@/features/aira-squad/lib/textos-da-fila";
import { useSessoesDoCliente } from "@/features/aira-squad/lib/use-sessoes-do-cliente";
import { MOCK_SQUADS } from "@/mocks"; // @mock

/* Barra "Pergunte algo à Flint" da home-órbita OCULTA por decisão de produto
   (25/09): o chat não será usado neste momento. O código fica — volta a
   aparecer, com todos os recortes abaixo, ao virar esta constante. */
const CHAT_BAR_OCULTA = true;

// Times escolhíveis pelo menu "/" da barra — alimenta a triagem (squadId).
const SLASH_SQUADS = MOCK_SQUADS.map((s) => ({
  id: s.id,
  label: s.name,
  description: s.mission,
}));

// Time de especialistas exibido na saudação da home — experts do Squad
// (fornada inovação) com ilustrações dedicadas por cargo. @mock
const SPECIALISTS = [
  { name: "Facilitador", src: "/assets/experts-aira-squad/webp/avatars/h-024-avatar.webp" },
  { name: "Pesquisador de Design", src: "/assets/experts-aira-squad/webp/avatars/m-024-avatar.webp" },
  { name: "Estrategista de Negócio", src: "/assets/experts-aira-squad/webp/avatars/m-020-avatar.webp" },
  { name: "Catalisador Criativo", src: "/assets/experts-aira-squad/webp/avatars/h-004-avatar.webp" },
  { name: "Avaliador Crítico", src: "/assets/experts-aira-squad/webp/avatars/m-004-avatar.webp" },
  { name: "Analisador de Padrões", src: "/assets/experts-aira-squad/webp/avatars/m-001-avatar.webp" },
];

/** Enriquece o ref de arquivo com o id do documento já enviado ao RAG, se houver. */
function withDocumentId(ref: AttachmentRef, documentIdByRef: Record<string, string>): AttachmentRef {
  if (ref.kind !== "file") return ref;
  const documentId = documentIdByRef[ref.id];
  return documentId ? { ...ref, documentId } : ref;
}

export function HomeView() {
  const navigate = useNavigate();
  // Time escolhido via "/" na barra — repassado à triagem como squadId.
  const [pickedSquadId, setPickedSquadId] = useState<string | null>(null);
  // Preenche o PromptBar a partir das sugestões de desafio.
  const promptRef = useRef<PromptBarHandle>(null);
  // Sugestões de desafio são exclusivas do perfil demo-febraban; a home padrão
  // segue com o PromptBar limpo.
  const isDemoFebraban = useIsDemoFebraban();
  // …e também quando o MJV escolhe o cliente Febraban no seletor de clientes.
  const isFebrabanTenant = useIsFebrabanTenantSelected();
  /* Regra 9 de feature-flags-tools.md: o `mjv-admin` que ainda não escolheu
     cliente não opera as tools em nome de ninguém — o primeiro passo dele é
     escolher em "Clientes". A sidebar já recorta as três tools por esta
     condição (`AppSidebarMVP`, `semClienteEscolhido`), e aqui ela recorta as
     DUAS flags da home: sem cliente, a home é a órbita das Personas, sem o
     convite "Rodar pesquisa" e sem a barra do rodapé — que seria a única
     entrada de chat dele depois de a regra 10 tirar "Novo chat" do menu.

     O predicado sai de `useTenantScope().deferred` em vez de uma terceira
     cópia de `isMjvAdmin && currentTenantId === null`: é o mesmo recorte, e o
     `deferred` é documentado como "o cliente ainda não foi escolhido por quem
     PRECISA escolher — o mjv-admin". Só ele; `mjv-member` tem escopo de
     clientes atribuído e `customer-*` tem tenant próprio.

     ⚠ Recorte de TELA, não de acesso: `useCanUseFeature` segue com o escape do
     `CLIENT_TOOLS` de propósito (ver o comentário no `AuthProvider`), senão as
     rotas fecham junto e levam embora as telas "Escolha um cliente". */
  const { deferred: semClienteEscolhido } = useTenantScope();
  /* A barra é a entrada principal do AI Squad (abre a triagem) e NÃO passa pela
     sidebar: esconder só o menu deixaria o cliente com a tool revogada chegando
     ao squad pelo caminho mais usado — e tomando o redirect do `RequireFeature`
     no meio do envio. Com a tool revogada a home inteira troca: em vez de
     desabilitar a barra do squad, ela vira a home das Personas. */
  const canUseAiSquad = useCanUseFeature("ai_squad") && !semClienteEscolhido;
  /* O convite "Rodar pesquisa" abre `/quali/setup`, que está atrás do
     `RequireFeature feature="personas_sinteticas"`: sem a tool de Personas o
     botão só levaria ao redirect do guard, então ele não aparece. Pela regra 6
     as duas tools não caem juntas no nível do cliente, mas o override
     individual do membro pode derrubar as duas. */
  const canUsePersonas = useCanUseFeature("personas_sinteticas") && !semClienteEscolhido;
  /* A barra do rodapé da órbita é a conversa com a Flint (/chat), e o
     `mjv-admin` nunca a vê — com ou sem cliente escolhido. Sem cliente, o
     `canUsePersonas` acima já a tirava (regra 9); com um cliente sem
     `ai_squad`, a regra 10 tira "Novo chat" do menu dele, e a barra devolveria
     o chat por outra porta. "Rodar pesquisa" não entra neste recorte: segue a
     tool de Personas do cliente. */
  const isMjvAdmin = useIsMjvAdmin();
  const showChatBar = !CHAT_BAR_OCULTA && canUsePersonas && !isMjvAdmin;

  /* Recurso de Personas que o mjv-admin desliga por cliente: sem ele o convite
     "Rodar pesquisa" some da home (25/09) — antes ficava desabilitado com o
     motivo no tooltip, como os botões de /quali. */
  const canUseQuali = useCanUseFeature("pesquisa_quali");

  /* Anexos da barra do squad sobem para o RAG do cliente já na home (spec
     `home-anexos-resumo-no-desafio`): a triagem recebe só os ids prontos. Mesmo
     token e cliente da TriageView, que é quem carimba a sessão. */
  const { accessToken, user } = useAuth();
  const { currentTenantId } = useTenant();
  const homeAttachments = useHomeAttachments({ token: accessToken, customerId: currentTenantId });
  // Dicas abaixo da barra: anexos indisponíveis (503) e avisos da fila (teto).
  const attachHints = [homeAttachments.attachDisabledReason, homeAttachments.notice].filter(
    (hint): hint is string => !!hint,
  );

  /* A fila do cliente, lida da mesma lista da biblioteca e só na home do squad. O aviso
     não bloqueia nada: sem a lista (rede, motor anterior) a home fica como sempre foi. */
  const sessoesDoCliente = useSessoesDoCliente({ ativo: canUseAiSquad, intervalMs: 15_000 });
  const avisoDaFila = useMemo(
    () => avisoDaHome(lerFila(sessoesDoCliente.sessoes), user?.name),
    [sessoesDoCliente.sessoes, user?.name],
  );
  const pausadaPropriaId = avisoDaFila?.pausadaPropriaId ?? null;

  if (!canUseAiSquad) {
    return (
      <div className="h-full bg-background flex flex-col font-sans overflow-hidden relative">
        {/* O padding inferior é a reserva de espaço para a barra do rodapé, que
            é `absolute`. Sem barra ele viraria um vão morto que empurra a órbita
            para cima do centro. */}
        <div
          className={`relative flex-1 w-full overflow-y-auto ${showChatBar ? "pb-[140px]" : ""}`}
        >
          <main className="relative flex min-h-full w-full items-center justify-center px-5 py-8">
            <HomeHeroOrbit className="absolute inset-0 m-auto" />
            <div className="relative z-10 flex max-w-[480px] flex-col items-center gap-8 text-center">
              <div className="flex flex-col gap-3">
                <h1 className="font-dm-sans font-bold text-3xl sm:text-[40px] leading-tight text-foreground text-balance">
                  Conheça seu público e teste conceitos
                </h1>
                <p className="text-body text-muted-foreground text-pretty">
                  Seja preditivo e acelere a tomada de decisões com base em evidências.
                </p>
              </div>
              {canUsePersonas && canUseQuali && (
                <Button size="default" onClick={() => navigate("/quali/setup")}>
                  Rodar pesquisa
                </Button>
              )}
            </div>
          </main>
        </div>

        {/* A barra fica no rodapé, como na home original: sem squad ela é a
            conversa com a Flint (abre o /chat com o prompt), então não tem o
            seletor de modo de execução nem o menu "/" de squads.

            Com as DUAS tools revogadas ela some: o que sobraria na tela seria um
            convite a conversar sobre personas que este usuário não pode gerar
            nem entrevistar. Quem ainda quiser o chat tem "Novo chat" na sidebar,
            que não é tool e não é revogável (regra 4). */}
        {showChatBar && (
          <div className="absolute bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-background via-background/95 to-transparent px-4 pb-6 pt-10">
            <div className="mx-auto max-w-3xl">
              <PromptBar
                onSubmit={(text, attachments) => {
                  const prompt = text.trim();
                  if (prompt) navigate("/chat", { state: { initialPrompt: prompt, attachments } });
                }}
                placeholder="Pergunte algo à Flint"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="h-full bg-background flex flex-col font-sans overflow-hidden relative">
      {/* Glow decorativo de marca atrás do hero */}
      <div className="pointer-events-none absolute left-1/2 top-1/3 h-[420px] w-[80%] -translate-x-1/2 -translate-y-1/2 bg-[radial-gradient(ellipse_at_center,_var(--primary)_0%,_transparent_70%)] opacity-30 blur-3xl" />

      <div className="relative flex-1 w-full overflow-y-auto">
        <main className="mx-auto flex h-full w-full max-w-3xl flex-col items-center justify-center gap-8 px-5 py-8 text-center">
          <div className="flex flex-col items-center gap-4">
            <div className="flex -space-x-2">
              {SPECIALISTS.map((s) => (
                <Avatar
                  key={s.name}
                  className="size-14 border-2 border-background bg-muted shadow-sm"
                >
                  <AvatarImage src={s.src} alt={s.name} />
                  <AvatarFallback>{s.name[0]}</AvatarFallback>
                </Avatar>
              ))}
            </div>
            <h1 className="font-dm-sans font-bold text-2xl sm:text-3xl leading-tight text-foreground text-balance">
              Especialistas a postos para te ajudar
            </h1>
          </div>

          {/* Envio abre a triagem pré-canvas do Squad. */}
          <div className="flex w-full flex-col items-stretch gap-3">
            {avisoDaFila && (
              <AvisoDaFila
                texto={avisoDaFila.texto}
                acao={
                  pausadaPropriaId
                    ? {
                        label: ABRIR_SESSAO_PAUSADA,
                        onClick: () => navigate(sessionTabPath(pausadaPropriaId, initialSessionTab("paused"))),
                      }
                    : undefined
                }
                className="rounded-lg"
              />
            )}
            <PromptBar
              ref={promptRef}
              onSubmit={(text, attachments) => {
                const prompt = text.trim();
                // A barra já trava o envio; a guarda aqui é a mesma regra (ANX-06).
                if (!prompt || homeAttachments.blocking) return;
                navigate("/canvas/triage", {
                  /* `submissionId`: cada envio é uma sessão nova, mesmo repetindo
                     desafio e squad de uma que está na fila (FILA-19). Vive no
                     history.state, então o reload da triagem repete o id. */
                  state: {
                    prompt,
                    // A sala segue recebendo os refs; o arquivo já enviado leva o id do RAG.
                    attachments: attachments?.map((ref) =>
                      withDocumentId(ref, homeAttachments.documentIdByRef),
                    ),
                    attachmentIds: homeAttachments.readyIds,
                    squadId: pickedSquadId ?? undefined,
                    submissionId: crypto.randomUUID(),
                  },
                });
              }}
              placeholder="Qual desafio vamos trabalhar?"
              slashCommands={SLASH_SQUADS}
              slashSelectedId={pickedSquadId}
              onSlashSelect={setPickedSquadId}
              richSlash
              toolbarSlot={<RunModeToggle />}
              onAttach={homeAttachments.add}
              attachmentStatus={homeAttachments.statusById}
              onRemoveAttachment={homeAttachments.remove}
              submitBlockedReason={homeAttachments.blockReason}
              attachAccept=".pdf,.docx,.md,.txt"
              canAttach={!homeAttachments.attachDisabledReason}
            />

            {attachHints.map((hint) => (
              <p key={hint} role="status" className="text-xs text-muted-foreground">
                {hint}
              </p>
            ))}

            {/* Sugestões de desafio — tocar preenche o PromptBar. */}
            {(isDemoFebraban || isFebrabanTenant) && (
              <ChallengeSuggestions onPick={(prompt) => promptRef.current?.setText(prompt)} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
