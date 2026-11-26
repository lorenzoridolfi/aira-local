/**
 * O aviso de que a sessão saiu da fila e começou, para quem não está olhando a sala.
 *
 * Duas partes. O título da aba do navegador troca para "Começou · <sessão>" quando a
 * sessão começa com a aba em segundo plano, e volta quando a pessoa retorna. A notificação
 * do navegador só sai para quem clicou em "Avisar quando começar" nesta sala e deu a
 * permissão: ninguém recebe pedido de permissão sem ter pedido o aviso.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { SESSAO_COMECOU } from "./textos-da-fila";

/** `a-pedir`: o botão aparece. `ativado`: a pessoa aceitou. `indisponivel`: o navegador
    não tem notificação ou a permissão foi negada, e o botão some. */
export type EstadoDoAviso = "a-pedir" | "ativado" | "indisponivel";

export interface AvisoDeInicio {
  estado: EstadoDoAviso;
  /** O clique em "Avisar quando começar": pede a permissão do navegador. */
  pedir: () => void;
  /** A sessão começou: troca o título da aba em segundo plano e notifica quem pediu. */
  avisar: (nomeDaSessao: string) => void;
}

const notificacoes = (): typeof Notification | null =>
  typeof Notification === "undefined" ? null : Notification;

export function useAvisoDeInicio(): AvisoDeInicio {
  const [estado, setEstado] = useState<EstadoDoAviso>(() =>
    !notificacoes() || notificacoes()?.permission === "denied" ? "indisponivel" : "a-pedir",
  );
  const estadoRef = useRef(estado);
  estadoRef.current = estado;
  /* O título de antes do aviso, enquanto o "Começou" está na aba. */
  const tituloAnteriorRef = useRef<string | null>(null);

  const restaurarTitulo = useCallback(() => {
    if (tituloAnteriorRef.current === null) return;
    document.title = tituloAnteriorRef.current;
    tituloAnteriorRef.current = null;
  }, []);

  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState === "visible") restaurarTitulo();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      restaurarTitulo();
    };
  }, [restaurarTitulo]);

  const pedir = useCallback(() => {
    const api = notificacoes();
    if (!api) return;
    void Promise.resolve(api.requestPermission())
      .then((permissao) => setEstado(permissao === "granted" ? "ativado" : "indisponivel"))
      .catch(() => setEstado("indisponivel"));
  }, []);

  const avisar = useCallback((nomeDaSessao: string) => {
    if (document.visibilityState !== "visible" && tituloAnteriorRef.current === null) {
      tituloAnteriorRef.current = document.title;
      document.title = SESSAO_COMECOU.tituloDaAba(nomeDaSessao);
    }
    const api = notificacoes();
    if (estadoRef.current !== "ativado" || api?.permission !== "granted") return;
    try {
      new api(SESSAO_COMECOU.notificacao.titulo, { body: SESSAO_COMECOU.notificacao.corpo });
    } catch {
      // Navegador que só notifica pelo service worker: o toast e o título da aba já avisaram.
    }
  }, []);

  return { estado, pedir, avisar };
}
