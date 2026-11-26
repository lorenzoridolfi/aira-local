import { seatAddress, seatInPhase, seatTask, type ModuleFace } from "../page/phase-module";
import type { PhaseSpec, StudioRecipeRole } from "../../lib/studio-types";
import { semBuscaDe } from "./busca-na-web";

/**
 * Quem participa da fase, uma PESSOA por linha — a mesma leitura da mesa,
 * que é onde o autor conhece o elenco.
 *
 * O nó do meio ERA o assento partilhado. A fase falava com ASSENTOS
 * (`participants` e `tasks` chaveados por `roleId`) e em 4 dos 7 squads do
 * corpus todos os agentes sentam no mesmo assento — `panelist · 3`, `· 4`,
 * `· 6`. A lista mostrava gente e o gesto mexia no assento: marcar um dos três
 * painelistas marcava os três, e o texto de um era o texto dos três.
 *
 * **A linha passou a ser a unidade** (2026-09-10). Cada linha tem o seu
 * interruptor e o seu texto, e o endereço com que a fase fala com ela é o
 * `addr`: o slug de quem senta, o assento só enquanto ninguém senta nele. O
 * motor já lê assim (`corpus/graph.py` valida `participantes` contra o elenco
 * do squad), então isto não é adiantamento de esquema: é o front alcançando o
 * que está do outro lado.
 *
 * A leitura continua entendendo a forma antiga — `participants: [panelist]`
 * abre os três marcados —, e é o que permite migrar sem tocar no corpus: o
 * arquivo só muda de forma quando alguém mexe naquela fase. Ver `seatInPhase`.
 */
export interface SeatRow {
  /** Assento + agente. É o que distingue duas linhas do mesmo assento. */
  key: string;
  roleId: string;
  /** Com que chave a fase endereça ESTA linha em `participants` e `tasks`.
      É por ele que se marca e se escreve, nunca pelo `roleId`. */
  addr: string;
  /** Quem senta. Ausente = assento declarado e vago. */
  face?: ModuleFace;
  /** Quantas pessoas dividem este assento (0 = vago, 1 = só ela). Não vira
      mais aviso na tela; sobrou como o que decide se editar o texto de uma
      precisa espalhar o texto do assento pelas outras. */
  shared: number;
  /** A fase fala com esta pessoa. */
  participates: boolean;
  /** O texto que vale para ela — o dela, ou o do assento enquanto ela não
      tiver o seu. Vazio quer dizer "herda a tarefa da fase". */
  task: string;
}

/** A ordem é a do elenco (`roles`) e, dentro do assento, a de quem senta. */
export function seatRows(
  spec: Pick<PhaseSpec, "participants"> & Partial<Pick<PhaseSpec, "tasks">>,
  roles: StudioRecipeRole[],
  occupants: Record<string, ModuleFace[]>,
): SeatRow[] {
  const tasks = spec.tasks ?? {};
  return roles.flatMap((role) => {
    const rostos = occupants[role.roleId] ?? [];
    if (rostos.length === 0) {
      return [
        {
          key: role.roleId,
          roleId: role.roleId,
          addr: role.roleId,
          shared: 0,
          participates: seatInPhase(spec.participants, role.roleId),
          task: seatTask(tasks, role.roleId),
        },
      ];
    }
    return rostos.map((face) => ({
      key: `${role.roleId}:${face.slug}`,
      roleId: role.roleId,
      addr: seatAddress(role.roleId, face),
      face,
      shared: rostos.length,
      participates: seatInPhase(spec.participants, role.roleId, face),
      task: seatTask(tasks, role.roleId, face),
    }));
  });
}

/**
 * Entrar ou sair da fase, UMA linha por vez.
 *
 * Escrever exige o que ler não exigia: `participants` sai daqui na forma nova,
 * a lista dos endereços que estão dentro. Um assento citado por `roleId` vira
 * os slugs de quem continua nele — é o preço de a marca ser por pessoa, e é o
 * mesmo que o motor já lê. O que não é linha desta lista fica intacto:
 * `sintetizador` é símbolo do motor, não gente da mesa, e some-lo aqui seria
 * apagar um participante que a tela nem mostra.
 *
 * **`all` sobrevive enquanto ninguém ficar de fora.** Ele quer dizer "todo o
 * elenco, inclusive quem entrar depois"; trocá-lo por uma lista explícita numa
 * marcação que não excluiu ninguém faria a fase deixar de acolher o próximo
 * agente, em silêncio. Excluir alguém, aí sim, obriga a lista.
 *
 * Sair leva a tarefa junto — tarefa órfã de participante não executa. Quem
 * guarda o texto para a volta é a tela (`PhaseSeats`), em memória.
 */
export function toggleSeatRow(spec: PhaseSpec, rows: SeatRow[], addr: string): PhaseSpec {
  if (!rows.some((r) => r.addr === addr)) return spec;

  const dentro = new Set(rows.filter((r) => r.participates).map((r) => r.addr));
  if (dentro.has(addr)) dentro.delete(addr);
  else dentro.add(addr);

  const daLista = new Set(rows.flatMap((r) => [r.addr, r.roleId]));
  const simbolos = spec.participants.filter((p) => p !== "all" && !daLista.has(p));
  const todos = rows.length > 0 && rows.every((r) => dentro.has(r.addr));

  const participants =
    todos && spec.participants.includes("all")
      ? spec.participants
      : [...rows.filter((r) => dentro.has(r.addr)).map((r) => r.addr), ...simbolos];

  const tasks = { ...spec.tasks };
  if (!dentro.has(addr)) delete tasks[addr];
  const proximo = { ...spec, participants, tasks };
  /* Quem sai da fase sai da busca na web (21/10): busca órfã de participante não
     executa, como a tarefa órfã. */
  return dentro.has(addr) ? proximo : semBuscaDe(proximo, addr);
}

/**
 * O que a fase pede a UMA linha. Vazio APAGA a chave, não grava `""`: ausência
 * é o que o motor lê como "herda a tarefa da fase".
 *
 * **Escrever para uma pessoa desfaz a herança do assento inteiro.** Quando o
 * assento ainda carrega o texto na forma antiga (`tasks[panelist]`), esse texto
 * passa a ser o texto de cada um que senta nele e a chave do assento sai — só
 * então a edição de uma para de mexer nas outras. É a migração acontecendo no
 * arquivo, uma fase por vez, no momento em que alguém a edita.
 */
export function writeSeatTask(
  spec: PhaseSpec,
  rows: SeatRow[],
  addr: string,
  texto: string,
): PhaseSpec {
  const alvo = rows.find((r) => r.addr === addr);
  if (!alvo) return spec;

  const tasks = { ...spec.tasks };
  const doAssento = alvo.face ? tasks[alvo.roleId] : undefined;
  if (doAssento !== undefined && doAssento.trim() !== "") {
    delete tasks[alvo.roleId];
    for (const r of rows) {
      if (r.roleId === alvo.roleId && r.face && tasks[r.addr] === undefined) {
        tasks[r.addr] = doAssento;
      }
    }
  }

  const limpo = texto.trim();
  if (limpo) tasks[addr] = limpo;
  else delete tasks[addr];
  return { ...spec, tasks };
}
