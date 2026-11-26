import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AgentCard } from "./AgentCard";
import type { Expert, ExpertSkill } from "../types";

/**
 * A ficha do agente quando ela AUTORA (variante `detail` com `onSaveAgent`).
 *
 * O que estes testes seguram é o que faltava em 21/09: a ficha fechava e
 * devolvia a mesa em toda saída — Salvar, Cancelar, ou um Salvar que o
 * chamador nem gravou —, e do lugar de quem usa os três eram o mesmo gesto.
 * Aqui cada saída tem de se distinguir da outra.
 */

const skill = (id: string, name: string): ExpertSkill => ({
  id,
  name,
  description: `descrição de ${name}`,
  icon: "ideation",
  files: ["Habilidade.md"],
  folders: [],
});

const expert = (extra: Partial<Expert> = {}): Expert => ({
  id: "analisador",
  name: "Analisador de Padrões",
  role: "Clusters e síntese",
  description: "Lente de síntese temática.",
  traits: [],
  sexo: "Feminino",
  idade: 34,
  tone: "blue",
  avatarUrl: "/assets/analisador.webp",
  skills: [skill("s1", "Clusterização")],
  ...extra,
});

/** A ficha aberta já em edição, que é como a mesa e o "Criar agente" a abrem. */
function fichaEmEdicao(props: Partial<Parameters<typeof AgentCard>[0]> = {}) {
  const onSaveAgent = vi.fn();
  const onEditingEnd = vi.fn();
  const utils = render(
    <AgentCard
      expert={expert()}
      variant="detail"
      onSaveAgent={onSaveAgent}
      onEditingEnd={onEditingEnd}
      editarAoAbrir
      {...props}
    />,
  );
  return { ...utils, onSaveAgent, onEditingEnd };
}

const campoDoNome = () => screen.getByRole("textbox", { name: "Nome do agente" });
const botao = (name: string) => screen.getByRole("button", { name });

describe("AgentCard — a ficha que autora", () => {
  /* O caminho em que a edição sumia sem sintoma: quem grava desistia (agente
     sem card no corpus), a ficha fechava assim mesmo e a tela voltava como se
     tivesse salvo. Devolvendo `false`, a ficha fica onde está. */
  it("Salvar recusado mantém a ficha em edição, com o rascunho na tela", async () => {
    const user = userEvent.setup();
    const { onEditingEnd } = fichaEmEdicao({ onSaveAgent: vi.fn(() => false) });

    await user.clear(campoDoNome());
    await user.type(campoDoNome(), "Nome novo");
    await user.click(botao("Salvar"));

    expect(onEditingEnd).not.toHaveBeenCalled();
    expect(campoDoNome()).toHaveValue("Nome novo");
  });

  it("Salvar aceito fecha a edição e avisa que salvou", async () => {
    const user = userEvent.setup();
    const { onSaveAgent, onEditingEnd } = fichaEmEdicao();

    await user.clear(campoDoNome());
    await user.type(campoDoNome(), "Nome novo");
    await user.click(botao("Salvar"));

    expect(onSaveAgent).toHaveBeenCalledWith(expect.objectContaining({ name: "Nome novo" }));
    expect(onEditingEnd).toHaveBeenCalledWith(true);
  });

  /* Sem nome o Salvar fica INATIVO, não desabilitado: o `Button` do DS barra
     o clique (e o Enter e o Espaço) e mantém o botão focável, para o tooltip
     com o motivo ser alcançado por mouse e por teclado. */
  it("Salvar sem nome fica inativo e não grava", async () => {
    const user = userEvent.setup();
    const { onSaveAgent, onEditingEnd } = fichaEmEdicao();

    await user.clear(campoDoNome());
    await user.click(botao("Salvar"));

    expect(botao("Salvar")).toHaveAttribute("aria-disabled", "true");
    expect(onSaveAgent).not.toHaveBeenCalled();
    expect(onEditingEnd).not.toHaveBeenCalled();
  });

  /* A ressalva "Salvar vale nesta sessão do navegador" saiu (ASM-20). Ela dizia a verdade
     enquanto a escrita do painel não tinha rota; agora tem (`PUT /squad/v1/agents/{slug}`),
     e avisar de uma limitação que deixou de existir é pior do que não avisar nada. */
  it("a ficha não ressalva mais que o Salvar só vale nesta sessão", async () => {
    const user = userEvent.setup();
    fichaEmEdicao();
    expect(screen.queryByText(/Salvar vale nesta sessão/)).not.toBeInTheDocument();

    await user.click(botao("Cancelar"));
    expect(screen.queryByText(/Salvar vale nesta sessão/)).not.toBeInTheDocument();
  });

  /* Descartar é irreversível — o rascunho não tem de onde voltar. */
  it("Cancelar com alteração pergunta antes, e o não mantém a edição", async () => {
    const user = userEvent.setup();
    const confirmarDescarte = vi.fn(() => Promise.resolve(false));
    const { onEditingEnd } = fichaEmEdicao({ confirmarDescarte });

    await user.clear(campoDoNome());
    await user.type(campoDoNome(), "Nome que talvez não valha");
    await user.click(botao("Cancelar"));

    await waitFor(() => expect(confirmarDescarte).toHaveBeenCalled());
    expect(onEditingEnd).not.toHaveBeenCalled();
    expect(campoDoNome()).toHaveValue("Nome que talvez não valha");
  });

  it("Cancelar com alteração e o sim descarta", async () => {
    const user = userEvent.setup();
    const confirmarDescarte = vi.fn(() => Promise.resolve(true));
    const { onEditingEnd } = fichaEmEdicao({ confirmarDescarte });

    await user.clear(campoDoNome());
    await user.type(campoDoNome(), "Nome que não vai valer");
    await user.click(botao("Cancelar"));

    await waitFor(() => expect(onEditingEnd).toHaveBeenCalledWith(false));
  });

  /* Sem alteração não há o que perder: perguntar viraria ruído em todo
     Cancelar, e o gesto de desistir é o mais comum da ficha. */
  it("Cancelar sem ter mexido em nada não pergunta", async () => {
    const user = userEvent.setup();
    const confirmarDescarte = vi.fn(() => Promise.resolve(true));
    const { onEditingEnd } = fichaEmEdicao({ confirmarDescarte });

    await user.click(botao("Cancelar"));

    expect(confirmarDescarte).not.toHaveBeenCalled();
    expect(onEditingEnd).toHaveBeenCalledWith(false);
  });

  /* Sem `onSaveAgent` a ficha é consulta: é assim que a biblioteca a monta. */
  it("sem quem grave, a ficha não oferece Editar conteúdo", () => {
    render(<AgentCard expert={expert()} variant="detail" />);
    expect(screen.queryByRole("button", { name: "Editar conteúdo" })).not.toBeInTheDocument();
  });

  /* 23/10: a lente e as tensões só se editam no editor completo, que não tinha porta. */
  it("quem passa onOpenEditor ganha o ícone do editor completo", async () => {
    const onOpenEditor = vi.fn();
    render(
      <AgentCard expert={expert()} variant="detail" onSaveAgent={vi.fn()} onOpenEditor={onOpenEditor} />,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Abrir editor completo" }));
    expect(onOpenEditor).toHaveBeenCalledOnce();
  });

  it("sem onOpenEditor, nada de ícone do editor completo", () => {
    render(<AgentCard expert={expert()} variant="detail" onSaveAgent={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Abrir editor completo" })).not.toBeInTheDocument();
  });

  /* O agente do corpus chega com o papel igual à descrição (23/09): a ficha diz o
     parágrafo uma vez só, em leitura e em edição. Papel próprio continua aparecendo. */
  it("o papel que repete a descrição não aparece duas vezes", () => {
    const texto = "Agente de biblioteca: Analista de Mercado.";
    const { unmount } = render(
      <AgentCard expert={expert({ role: texto, description: texto })} variant="detail" />,
    );
    expect(screen.getAllByText(texto)).toHaveLength(1);
    unmount();

    render(<AgentCard expert={expert()} variant="detail" />);
    expect(screen.getByText("Clusters e síntese")).toBeInTheDocument();
    expect(screen.getByText("Lente de síntese temática.")).toBeInTheDocument();
  });
});
