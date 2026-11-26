/**
 * Ranking das rotas de /canvas — a dinâmica `:sessionId?` não pode engolir as
 * estáticas.
 *
 * `/canvas/:sessionId?/:tab?` casa 1, 2 e 3 segmentos, e portanto colide em
 * forma com `/canvas/triage` (2) e `/canvas/library/<aba>` (3). O react-router
 * resolve por especificidade (segmento estático vence o dinâmico), mas isso é
 * comportamento de biblioteca sobre o qual a feature inteira se apoia: se um dia
 * mudar, `/canvas/library/squads` viraria "sessão de id library" e dispararia um
 * GET no motor. Este teste é o alarme.
 *
 * O bloco de rotas abaixo REPLICA o de `App.tsx` (mesma ordem). Ao mexer nas
 * rotas de canvas lá, mexa aqui.
 */

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes, useParams } from "react-router";

function Which({ name }: { name: string }) {
  return <div data-testid="matched">{name}</div>;
}

/* Réplica do redirect homônimo do App.tsx — a URL antiga do editor preserva o
   slug ao virar `/agents`. */
function LegacyAgentEditRedirect() {
  const { slug } = useParams<{ slug: string }>();
  return <Navigate to={`/canvas/library/agents/${slug}/edit`} replace />;
}

/* Réplica do redirect do compor — as URLs antigas (`/edit`, `/plan`) abrem o
   Squad Studio no squad. */
function LegacyComposeRedirect() {
  const { slug } = useParams<{ slug: string }>();
  return <Navigate to={`/canvas/studio/squads/${slug}`} replace />;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="canvas/:sessionId?/:tab?" element={<Which name="canvas" />} />
        <Route path="canvas/triage" element={<Which name="triage" />} />
        <Route path="canvas/library" element={<Which name="library" />} />
        <Route path="canvas/library/squads" element={<Which name="library" />} />
        <Route path="canvas/library/agents" element={<Which name="library" />} />
        {/* Perfis virou Agentes: o segmento antigo vira redirect. */}
        <Route
          path="canvas/library/profiles"
          element={<Navigate to="/canvas/library/agents" replace />}
        />
        <Route path="canvas/library/dossiers" element={<Which name="library" />} />
        <Route path="canvas/library/methods" element={<Which name="library" />} />
        <Route path="canvas/library/sessions" element={<Which name="library" />} />
        <Route path="canvas/library/sessions/:sessionId" element={<Which name="legacy" />} />
        <Route path="canvas/library/sessions/:sessionId/:tab" element={<Which name="legacy" />} />
        {/* Edição — mesmas rotas do App.tsx (guard e provider ficam fora do
            ranking; aqui o que se afirma é QUEM CASA cada URL). */}
        {/* O Squad Studio (11/09): o squad é opcional na URL. `squads/new` é
            estática de 4 segmentos, e o vizinho perigoso é `squads/:slug` —
            se um dia "novo" virar parâmetro, criar e editar trocam de lugar
            em silêncio. */}
        <Route path="canvas/studio" element={<Navigate to="/canvas/studio/squads" replace />} />
        <Route path="canvas/studio/squads/new" element={<Which name="criar" />} />
        <Route path="canvas/studio/squads/:slug/:tab?" element={<Which name="compose" />} />
        <Route path="canvas/studio/:tab" element={<Which name="studio" />} />
        {/* As URLs do compor na biblioteca, até 11/09, redirecionam. */}
        <Route
          path="canvas/library/squads/new"
          element={<Navigate to="/canvas/studio/squads/new" replace />}
        />
        <Route path="canvas/library/squads/:slug/plan" element={<LegacyComposeRedirect />} />
        <Route path="canvas/library/squads/:slug/edit" element={<LegacyComposeRedirect />} />
        <Route
          path="canvas/library/agents/:slug/edit"
          element={<Which name="agent-editor" />}
        />
        <Route
          path="canvas/library/profiles/:slug/edit"
          element={<LegacyAgentEditRedirect />}
        />
        <Route path="*" element={<Which name="catchall" />} />
      </Routes>
    </MemoryRouter>,
  );
}

const matched = () => screen.getByTestId("matched").textContent;

describe("rotas de /canvas — quem casa o quê", () => {
  it.each([
    ["/canvas", "canvas"],
    ["/canvas/abc-123", "canvas"],
    ["/canvas/abc-123/arquivos", "canvas"],
    ["/canvas/abc-123/entregavel", "canvas"],
    // Estáticas de 2 e 3 segmentos vencem a dinâmica — este é o ponto do teste.
    ["/canvas/triage", "triage"],
    ["/canvas/library", "library"],
    ["/canvas/library/squads", "library"],
    ["/canvas/library/dossiers", "library"],
    ["/canvas/library/agents", "library"],
    ["/canvas/library/sessions", "library"],
    ["/canvas/library/methods", "library"],
    // Formato antigo da sessão (4 segmentos) → redirect.
    ["/canvas/library/sessions/abc-123", "legacy"],
    ["/canvas/library/sessions/abc-123/arquivos", "legacy"],
    /* O Squad Studio: a rota-base redireciona para a lista; sem slug a aba é
       o 3º segmento; com slug o squad vem depois de `squads`. `studio` é
       estático e vence `:sessionId` na dinâmica de 2 e 3 segmentos. */
    ["/canvas/studio", "studio"],
    ["/canvas/studio/squads", "studio"],
    ["/canvas/studio/agents", "studio"],
    ["/canvas/studio/deliverable", "studio"],
    ["/canvas/studio/squads/comite-de-oportunidades", "compose"],
    ["/canvas/studio/squads/comite-de-oportunidades/agents", "compose"],
    /* As URLs antigas do compor (5 segmentos) redirecionam para o estúdio. O
       vizinho de 5 segmentos — `library/sessions/:sessionId/:tab` — tem slug
       na mesma posição, e só o 3º segmento (estático) os separa. */
    ["/canvas/library/squads/comite-de-oportunidades/edit", "compose"],
    ["/canvas/library/squads/comite-de-oportunidades/plan", "compose"],
    ["/canvas/library/agents/analista-de-mercado/edit", "agent-editor"],
    /* Rename Perfis→Agentes: as URLs antigas redirecionam em vez de morrer no
       catch-all — são links já compartilhados e bookmarks. */
    ["/canvas/library/profiles", "library"],
    ["/canvas/library/profiles/analista-de-mercado/edit", "agent-editor"],
    // Na biblioteca, sem o `/edit` a URL NÃO é nada: 4 segmentos caem no
    // catch-all. Abrir um squad é a prateleira + ficha, não uma rota própria.
    ["/canvas/library/squads/comite-de-oportunidades", "catchall"],
    // A porta sem pergunta de criar: estática, vence `:slug`. A antiga
    // redireciona para ela.
    ["/canvas/studio/squads/new", "criar"],
    ["/canvas/library/squads/new", "criar"],
    // E um squad chamado "new" não a sequestra ao contrário: com aba no fim
    // quem casa é o compor, e a rota estática só cobre o segmento sozinho.
    ["/canvas/studio/squads/new/agents", "compose"],
  ])("%s → %s", (path, expected) => {
    renderAt(path);
    expect(matched()).toBe(expected);
  });

  it("/canvas/squads casa a rota do canvas — quem barra é a lista de reservados", () => {
    // Documenta o hazard: `squads` não tem rota estática (links mortos de
    // library-nav.ts), então cai na dinâmica. O CanvasView NÃO o trata como id
    // (RESERVED_CANVAS_SEGMENTS) e redireciona para "/", como o catch-all fazia.
    renderAt("/canvas/squads");
    expect(matched()).toBe("canvas");
  });
});
