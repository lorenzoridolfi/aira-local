import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

/**
 * O cliente do seletor do header do Squad Studio. É do Studio (usuário, 15/10): só recorta a
 * lista de squads e abre a aba Cliente, sem mexer no cliente da plataforma (a combo da
 * sidebar). Começa no cliente em que a MJV já está atuando, e daí em diante é independente.
 *
 * Mora acima do `ComposeView`, que desmonta a cada troca de squad (o "Carregando squad…" de
 * `useSquadDoBanco`). No estado dele, abrir a ficha de um squad na aba Cliente voltava ao
 * cliente da plataforma, e a aba, sem cliente, ia para o Workflows (01/11). O
 * `StudioProvider` monta este provider, então a escolha vive onde a loja vive: acima de
 * todas as rotas do Studio, e nova a cada F5. Ela vale enquanto o cliente da plataforma for
 * o de quando foi feita: trocar na sidebar recomeça dele.
 */

type Escolha = { daPlataforma: string | null; cliente: string | null };
type Guardada = [Escolha | null, (escolha: Escolha) => void];

const EscolhaContext = createContext<Guardada | null>(null);

export function ClienteDoStudioProvider({ children }: { children: ReactNode }) {
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  return <EscolhaContext.Provider value={[escolha, setEscolha]}>{children}</EscolhaContext.Provider>;
}

/** `[cliente, escolher]`, como o `useState` que substitui. `null` é Visão geral. Fora de um
    provider, a escolha é do componente, como era antes. */
export function useClienteDoStudio(
  daPlataforma: string | null,
): [string | null, (cliente: string | null) => void] {
  const guardada = useContext(EscolhaContext);
  const local = useState<Escolha | null>(null);
  const [escolha, guardar] = guardada ?? local;
  const cliente = escolha && escolha.daPlataforma === daPlataforma ? escolha.cliente : daPlataforma;
  const escolher = useCallback(
    (novo: string | null) => guardar({ daPlataforma, cliente: novo }),
    [guardar, daPlataforma],
  );
  return [cliente, escolher];
}
