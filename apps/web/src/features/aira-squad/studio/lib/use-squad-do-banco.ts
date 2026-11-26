/**
 * O squad aberto no compor vem do banco (spec `studio-compor-via-v3`, 25/09):
 * lê `GET /squad/v1/squad/{slug}` e hidrata a loja com a ficha (D-1), que o
 * compor inteiro já sabe ler. A fixture nunca é fonte do squad aberto (CV3-02).
 *
 * A exceção é o squad desta aba (D-3): criado ou duplicado aqui, está na loja,
 * fora da fixture e nunca veio do banco — a escrita do Estúdio ainda não passa
 * pela v3, então buscá-lo daria 404 e "Criar squad" abriria em NotFound.
 *
 * O `useFetch` não serve aqui: ele devolve só a mensagem do erro, e o compor
 * precisa separar 404 (o squad não existe) de falha (o banco não respondeu).
 */

import { useEffect, useState } from 'react';

import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';

import { fichaParaStudio, v3SquadFichaPath, versaoDaFicha, type SquadFichaV3 } from './squad-ficha-v3';
import { loadStudioCorpus } from './studio-fixture';
import { useStudioStore, type StudioState } from './studio-store';

export type EstadoDoSquadDoBanco =
  | { estado: 'sem-slug' }
  | { estado: 'local' }
  | { estado: 'carregando' }
  | { estado: 'pronto' }
  | { estado: 'nao-encontrado' }
  | { estado: 'erro'; mensagem: string };

/** Na loja, fora da fixture e nunca hidratado do banco = nasceu nesta aba. */
export function ehSquadDaSessao(state: StudioState, slug: string): boolean {
  if (slug in state.versaoDoBancoPorSquad) return false;
  if (!state.squads.some((s) => s.slug === slug)) return false;
  return !loadStudioCorpus().squads.some((s) => s.slug === slug);
}

type Resultado = { slug: string } & EstadoDoSquadDoBanco;

export function useSquadDoBanco(slug: string | undefined): EstadoDoSquadDoBanco {
  const { accessToken } = useAuth();
  const { state, dispatch } = useStudioStore();
  const local = !!slug && ehSquadDaSessao(state, slug);
  /* Gravado pelo `Sugerir squad` nesta aba: a loja tem o que o banco tem, e um
     GET agora poria o compor em "carregando" no meio da sugestão. */
  const persistido = !!slug && slug in state.persistidosNaAba;
  const [resultado, setResultado] = useState<Resultado | null>(null);

  useEffect(() => {
    if (!slug || local || persistido || !accessToken) return;
    let vivo = true;
    apiFetch<SquadFichaV3>(v3SquadFichaPath(slug), { token: accessToken })
      .then((ficha) => {
        if (!vivo) return;
        const { squad, recipe } = fichaParaStudio(ficha);
        dispatch({ type: 'squad/hydrate', squad, recipe, versao: versaoDaFicha(ficha) });
        setResultado({ slug, estado: 'pronto' });
      })
      .catch((err: unknown) => {
        if (!vivo) return;
        if (err instanceof ApiError && err.status === 404) {
          setResultado({ slug, estado: 'nao-encontrado' });
        } else {
          setResultado({
            slug,
            estado: 'erro',
            mensagem: err instanceof Error ? err.message : 'Erro desconhecido',
          });
        }
      });
    return () => {
      vivo = false;
    };
    // `local` fica de fora: hidratar tira o slug de "local", e isso não pede nova leitura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, accessToken, dispatch]);

  if (!slug) return { estado: 'sem-slug' };
  if (local) return { estado: 'local' };
  if (persistido) return { estado: 'pronto' };
  /* O resultado de OUTRO slug não vale: trocar de squad volta a "carregando"
     já no primeiro render, sem um frame do squad anterior. */
  if (!resultado || resultado.slug !== slug) return { estado: 'carregando' };
  const { slug: _slug, ...estado } = resultado;
  return estado;
}
