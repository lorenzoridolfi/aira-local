/**
 * Os processos do acervo vêm do banco (item 7.3, 31/10): `GET /squad/v1/processes`
 * devolve a ficha publicada de cada squad ativo, e a loja é hidratada com elas — o
 * mesmo `fichaParaStudio` do squad aberto pelo compor. Antes, squads e receitas da
 * loja vinham da fixture estática, e a lista de processos mostrava o que o repositório
 * tinha, não o que o banco tem.
 *
 * Só para quem gerencia squad: a rota é `mjv-admin`, e o mjv-member que entra pela aba
 * do cliente não lista processos. Falha da leitura não quebra a tela: a lista fica com
 * o que a loja já tem, e o compor segue lendo o squad aberto pela própria ficha.
 */

import { useEffect } from 'react';

import { apiFetch } from '@/lib/api';
import { useCanManageSquad } from '@/providers/app-role';
import { useAuth } from '@/providers/AuthProvider';

import { fichaParaStudio, versaoDaFicha, type SquadFichaV3 } from './squad-ficha-v3';
import { useStudioStore } from './studio-store';

export const PROCESSOS_DO_BANCO = '/squad/v1/processes';

export function useProcessosDoBanco(): void {
  const { accessToken } = useAuth();
  const gerencia = useCanManageSquad();
  const { dispatch } = useStudioStore();

  useEffect(() => {
    if (!gerencia || !accessToken) return;
    let vivo = true;
    apiFetch<SquadFichaV3[]>(PROCESSOS_DO_BANCO, { token: accessToken })
      .then((fichas) => {
        if (!vivo) return;
        const itens = fichas.map((ficha) => ({ ...fichaParaStudio(ficha), versao: versaoDaFicha(ficha) }));
        dispatch({ type: 'processos/loaded', itens });
      })
      .catch(() => {
        /* A lista fica com o que a loja tem; o compor lê o squad aberto pela ficha. */
      });
    return () => {
      vivo = false;
    };
  }, [gerencia, accessToken, dispatch]);
}
