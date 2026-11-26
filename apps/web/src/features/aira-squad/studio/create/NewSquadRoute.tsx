import { useEffect, useRef } from "react";
import { Navigate, useNavigate } from "react-router";
import { useCanCreateSquad } from "@/providers/app-role";
import { useCreateSquad } from "../lib/use-create-squad";
import { studioPath } from "../studio-routes";

/**
 * `/canvas/studio/squads/new`: cria um squad em branco e troca a URL pelo
 * Workflows dele. É a porta sem pergunta; o diálogo "Criar squad" da
 * prateleira continua pedindo a decisão antes de criar.
 *
 * Foi o destino do Squad Studio na sidebar de 11/09 (manhã) até a tarde do
 * mesmo dia, quando o estúdio ganhou o estado sem squad
 * (`/canvas/studio/squads`, a lista): entrar pela sidebar não pode criar
 * nada. A rota fica para link direto e para quem quiser um atalho.
 *
 * Vive dentro da AuthoringBoundary, onde a loja existe, e atrás do
 * StudioGuard. O `replace` impede o Voltar de cair aqui de novo e criar outro
 * squad. A guarda por ref segura o StrictMode (main.tsx), que em dev roda o
 * efeito duas vezes e criaria `squad-novo` e `squad-novo-2` de um clique só.
 *
 * Criar squad é só do mjv-admin (`canCreateSquad`, 16/09). Desde 23/09/2026 o
 * StudioGuard também só deixa passar o mjv-admin, então quem chega aqui já
 * pode criar — a guarda abaixo fica como defesa em profundidade, não como
 * caminho esperado: se os dois gates divergirem de novo, a URL volta à lista
 * com `replace`, sem criar nada.
 */
export function NewSquadRoute() {
  const podeCriar = useCanCreateSquad();
  const { criar } = useCreateSquad();
  const navigate = useNavigate();
  const criou = useRef(false);

  useEffect(() => {
    if (!podeCriar || criou.current) return;
    criou.current = true;
    /* Sem isto, um criar que falhasse deixaria a rota numa tela vazia. Volta
       à lista, com `replace` como o caminho feliz. */
    if (!criar(undefined, { replace: true })) navigate(studioPath(null), { replace: true });
  }, [criar, podeCriar, navigate]);

  if (!podeCriar) return <Navigate to={studioPath(null)} replace />;
  return null;
}
