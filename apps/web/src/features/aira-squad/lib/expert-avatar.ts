import { generateAvatar } from "@/lib/avatar";
import { MOCK_EXPERTS_ALL } from "@/mocks/aira-squad-mock-data";
import type { Expert } from "../types";
import { ARTES, avatarDoId, corpoDoId, nomeDaArte } from "./avatar-library";

/** Ilustração oficial do expert quando existir; DiceBear como fallback
    (experts criados pelo usuário não têm ilustração).
    Servido em /assets/experts-aira-squad/webp/avatars/, versionado em
    apps/web/public/assets/experts-aira-squad (não é mais junção). */
export function expertAvatarSrc(expert: Expert): string {
  return (
    expert.avatarUrl ??
    generateAvatar({ seed: expert.name, sexo: expert.sexo, idade: expert.idade })
  );
}

/** Imagem de corpo inteiro do expert (usada no detalhe). Derivada do
    `avatarUrl` — mesmo basename, sem o sufixo `-avatar`, em /webp/ ou /png/.
    Padrão: assets/experts-aira-squad/webp/ e assets/experts-aira-squad/png/
    Retorna null quando não há ilustração oficial (expert criado pelo usuário). */
export function expertBodySrc(expert: Expert): string | null {
  if (!expert.avatarUrl) return null;
  return corpoDoAvatar(expert.avatarUrl);
}

/** O corpo inteiro de um avatar, pelo mesmo basename: avatarUrl aponta para
    /webp/avatars/, e o corpo está em /webp/.
    assets/experts-aira-squad/webp/avatars/h-001-avatar.webp
    → assets/experts-aira-squad/webp/h-001.webp */
export function corpoDoAvatar(avatarUrl: string): string {
  return avatarUrl.replace("/webp/avatars/", "/webp/").replace(/-avatar\.webp$/, ".webp");
}

/** Uma ilustração pronta: o avatar (rosto) e, pelo mesmo basename, o corpo. */
export interface AvatarDaBiblioteca {
  /** O código da arte (`h-001`, `m-001`), o basename dos arquivos. */
  id: string;
  /** Como a arte se apresenta: o nome do agente dono, ou o código quando não há
      dono (`nomeDaArte`, desde 05/10). */
  nome: string;
  avatarUrl: string;
  /** Como a figura se apresenta, para o filtro de gênero da biblioteca
      (17/09). Vem do manifesto (`avatar-library.ts`). */
  sexo: Expert["sexo"];
  /** O id do agente dono, quando há um. Uma arte, um agente. */
  agenteId?: string;
}

/**
 * A biblioteca de avatares prontos: as artes do manifesto (`ARTES`), uma por
 * cara, em ordem de nome. É o que o modal de troca de imagem da ficha oferece.
 * Todas têm corpo inteiro ao lado do rosto (`expertBodySrc`), então escolher
 * uma dá a ficha completa.
 */
export const AVATAR_LIBRARY: readonly AvatarDaBiblioteca[] = ARTES.map((arte) => ({
  id: arte.id,
  nome: nomeDaArte(arte),
  avatarUrl: avatarDoId(arte.id),
  sexo: arte.sexo,
  agenteId: arte.agente?.id,
})).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

/** O corpo de uma arte do manifesto, pelo id — o caminho direto, sem passar pela URL. */
export { corpoDoId };

/* ── Resolução por nome (entregável do motor) ──────────────────────────────
   O readout do motor real expõe apenas { name, lens } por membro — sem caminho
   de imagem. Como os nomes dos membros são os nomes canônicos dos agentes da
   base (ex.: "Estrategista de Negócio"), casamos pelo nome contra o catálogo
   para reaproveitar a ilustração oficial. Sem match → o avatar cai nas iniciais. */

const normalizeName = (s: string) => s.trim().toLowerCase();

/* O dono de cada arte no manifesto. Resolver pelo nome é lookup puro e não
   depende da flag de vitrine; só o que a biblioteca LISTA muda. Arte sem dono
   não entra: o código (`h-007`) não é nome de agente. */
const AVATAR_BY_NAME = new Map<string, string>(
  ARTES.flatMap((arte) =>
    arte.agente ? [[normalizeName(arte.agente.nome), avatarDoId(arte.id)] as const] : [],
  ),
);

/* Títulos de orquestrador por time: o MESMO agente (`facilitador`, id de dado
   persistido) com o título que cada squad declara, então não fere a regra de
   uma arte por agente. "Facilitador" fica: era o default até 2026-09-10 e ainda
   é título válido que um squad pode declarar.

   ⚠ Não é lugar para emprestar a arte de um agente a OUTRO (05/10): o
   "Regulador / Compliance" e o "Líder de Operações" saíram daqui por isso, e
   ganharam arte própria no manifesto (`m-029` e `m-032`). */
const TITULOS_DO_ORQUESTRADOR = [
  "Orquestrador",
  "Facilitador",
  "Facilitador Estratégico",
  "Coordenador do Comitê",
  "Coordenador da Simulação",
  "Coordenador do diagnóstico",
];

const ARTE_DO_ORQUESTRADOR = ARTES.find((arte) => arte.agente?.id === "facilitador");
/* Sem arte do facilitador no manifesto, os títulos voltam às iniciais em vez de
   quebrar o módulo. */
if (ARTE_DO_ORQUESTRADOR) {
  for (const titulo of TITULOS_DO_ORQUESTRADOR) {
    AVATAR_BY_NAME.set(normalizeName(titulo), avatarDoId(ARTE_DO_ORQUESTRADOR.id));
  }
}

/** Ilustração de avatar a partir do nome exibido de um agente (ex.: o membro do
    entregável do motor). Retorna null quando não há expert correspondente. */
export function avatarSrcByName(name: string | undefined | null): string | null {
  if (!name) return null;
  return AVATAR_BY_NAME.get(normalizeName(name)) ?? null;
}
