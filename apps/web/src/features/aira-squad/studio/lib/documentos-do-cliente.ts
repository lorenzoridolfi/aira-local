import { useCallback, useSyncExternalStore } from "react";

/**
 * A cópia do cliente de um documento do acervo (23/10): o texto inteiro, editado na seção
 * Dossiês da aba do cliente, no lugar do texto da MJV. Como a cópia do squad e a do
 * agente, é **só tela, em memória**: some no F5 e não chega ao motor, que segue mandando
 * ao agente o texto do acervo e o complemento. Gravar de verdade pede a rota e o motor
 * lendo a versão do cliente no lugar da slice (backend, fora desta fase).
 *
 * Mora fora da loja do estúdio porque a seção Dossiês lê tudo da API, e a cópia é a única
 * peça dela sem rota: por `useSyncExternalStore`, sobrevive à troca de seção e de cliente.
 */

const copias = new Map<string, string>();
const ouvintes = new Set<() => void>();

const chave = (tenantId: string, ref: string) => `${tenantId}\u0000${ref}`;
const avisar = () => ouvintes.forEach((o) => o());
const ouvir = (ouvinte: () => void) => {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
};

/** A cópia que o cliente tem deste documento (`null` = lê o do acervo), e os gestos. */
export function useCopiaDoDocumento(tenantId: string, ref: string) {
  const copia = useSyncExternalStore(ouvir, () => copias.get(chave(tenantId, ref)) ?? null);
  const gravar = useCallback(
    (texto: string) => {
      copias.set(chave(tenantId, ref), texto);
      avisar();
    },
    [tenantId, ref],
  );
  const voltarAoOriginal = useCallback(() => {
    copias.delete(chave(tenantId, ref));
    avisar();
  }, [tenantId, ref]);
  return { copia, gravar, voltarAoOriginal };
}

/** Os testes começam sem cópia nenhuma. */
export function esquecerCopiasDeDocumento() {
  copias.clear();
  avisar();
}
