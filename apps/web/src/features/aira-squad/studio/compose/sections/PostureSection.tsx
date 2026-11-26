import { Label } from "@aira/ui/components/label";
import type { StudioSquad } from "../../lib/studio-types";
import { LabelHint } from "./LabelHint";
import { ListaComAdicionar } from "./ListaComAdicionar";

/**
 * Postura (B6): as regras sempre ativas do squad, uma frase por linha. Na
 * tela, **"Regras do squad"** (2026-09-15; era "Regras da mesa", 11/09 a
 * 15/09 — o bloco e o índice deixaram de falar de "mesa" no mesmo turno).
 *
 * Quem lê: o orquestrador (`runner._squad_system_extras`) E cada agente, em
 * todo spawn (`runner._agent_system`, desde 08d0333b). A tela dizia "regras de
 * condução do orquestrador" e o vazio prometia "o orquestrador conduz só com o
 * contexto", enquanto o corpus escreve aqui contrato de formato para as LENTES
 * ("cada especialista entrega Impacto / Efeito / Recomendação como listas").
 * Desde 2026-09-10 (fim do dia) o helper diz quem lê, visível, pela regra de
 * 03/09: a regra de um campo não se esconde atrás de hover.
 *
 * Mora no bloco 2 desde 11/09, abaixo da lista de quem senta (`CastSection`).
 * Era o bloco 5 do plano, "Como o orquestrador conduz", e o título mentia: o
 * motor injeta a postura em todo mundo da mesa, não só em quem conduz. O
 * nome "Regras do squad" nomeia o leitor certo — todo mundo à mesa, squad
 * inteiro — e a lista fica visível em vez de atrás de um botão, pela regra
 * de 03/09.
 *
 * **Reordenar saiu em 2026-09-03.** Cada regra tinha subir e descer ao lado do
 * remover, com o argumento de que "o orquestrador as lê em sequência". Na tela
 * isso não se sustentou: são frases independentes — "nunca prometa prazo",
 * "sempre nomeie quem decide" —, nenhuma delas condicionada à anterior, e três
 * botões por linha pesavam mais do que a ordem vale. Ficou o remover, e ele só
 * aparece quando o ponteiro (ou o foco) está na linha.
 */
interface PostureSectionProps {
  squad: StudioSquad;
  onChange: (updater: (atual: StudioSquad) => StudioSquad) => void;
}

export function PostureSection({ squad, onChange }: PostureSectionProps) {
  /* `?? []`: a chave é do squad do corpus, mas fixture de teste e squad
     recém-criado podem chegar sem ela. */
  const regras = squad.posture ?? [];

  return (
    <div className="grid gap-3">
      {/* Quem lê fica na dica do rótulo (usuário, 10/09, noite): é explicação
          de leitura, não instrução de preenchimento. */}
      <div className="flex items-center gap-1.5">
        <Label>Regras do squad</Label>
        <LabelHint texto="Valem em toda fase. O orquestrador e todos os agentes leem." />
      </div>
      {/* A lista e o campo são a `ListaComAdicionar` (extraída em 21/10 para os
          sites da busca na web usarem a mesma). Vazia, não há frase: "Nenhuma
          regra ainda · o squad trabalha só com o contexto." saiu em 21/10. */}
      <ListaComAdicionar
        itens={regras}
        onChange={(posture) => onChange((s) => ({ ...s, posture }))}
        rotuloDoCampo="Nova regra do squad"
        placeholder="Ex.: nunca prometa prazo em nome do cliente"
        rotuloDoRemover={(_, i) => `Remover regra ${i + 1}`}
        rotuloDoAdicionar="Adicionar regra"
      />
    </div>
  );
}
