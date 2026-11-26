/**
 * As ABAS do entregável na autoria (2026-09-10, noite): o que a vista
 * Entregável edita e o que a barra lateral dela lista.
 *
 * O `/canvas` monta o documento por um layout `{cabecalho, abas: [{value,
 * label, modulos}]}` (`readout-modules/layouts.ts`, espelho do `layout.json`
 * do corpus). Até aqui o squad só possuía a lista PLANA (`deliverableModules`,
 * `entregavel.modulos:`), e as abas eram da forma: mesmo nome, mesmo
 * agrupamento para todo squad do processo. Agora o squad pode possuir as
 * abas também (`deliverableTabs`), e a regra é a mesma da lista: herdado da
 * forma até a primeira edição, depois é do squad.
 *
 * Duas chaves, UM escritor. Toda edição passa por `gravarAbas`, que reescreve
 * `deliverableTabs` e `deliverableModules` juntas — a lista plana continua
 * sendo o que o motor lê (`v2/engine/deliverable.py:2844`, a ordem do exemplo
 * da síntese), o que a revisão confere (`studio-validate`) e o que o bloco 4
 * do plano resume. As abas são só da tela, e por isso o motor pode ignorá-las
 * sem ninguém mentir.
 *
 * O cabeçalho NÃO é aba nem se tira: um entregável sem título não é
 * entregável. Ele entra na lista plana na frente, como o `layout.json` o põe.
 *
 * Desde 29/10 a ESTRUTURA É DO SQUAD, com nome próprio: "Usar neste squad"
 * copia as abas, o cabeçalho e o nome genérico do template para o rascunho
 * (`lib/templates.ts::usarTemplate`), e daí em diante o template é só o ponto
 * de partida. O cabeçalho (`deliverableCabecalho`) e o nome (`deliverableNome`)
 * moram no squad ao lado das abas; "herdado da forma" só vale sem declaração
 * nenhuma, o estado dos squads de antes. É o que deixa a Estrutura abrir e
 * gravar mesmo quando o front não conhece o template do squad.
 *
 * O que vai ao banco é `squad_version.deliverable_layout = {nome, cabecalho,
 * abas}` pelo `PUT /squad/v1/squads/{slug}` (`layoutParaOBanco`), e volta pela
 * ficha (`escolhaDoLayout`). A sala desenha por ele (`meta.forma`).
 */

import { slugify } from "@/lib/slugify";
import type { LayoutDaForma, ModulosCorpus } from "./modulos";
import type { StudioDeliverableTab, StudioSquad } from "./studio-types";

export interface AbasDoEntregavel {
  /** O nome que o autor deu à estrutura; `null` = o genérico do template. */
  nome: string | null;
  cabecalho: string | null;
  abas: StudioDeliverableTab[];
  /** As abas vieram do `layout.json` da forma, não do squad. */
  herdadoDaForma: boolean;
}

function planos(itens: readonly (string | string[])[]): string[] {
  return itens.flatMap((item) => (Array.isArray(item) ? item : [item]));
}

/** As abas do `layout.json` nas chaves do squad (`valor/rotulo` → `value/label`),
    com os grupos copiados: quem edita a cópia não mexe no corpus. */
export function abasDoLayout(layout: LayoutDaForma | undefined): StudioDeliverableTab[] {
  return (layout?.abas ?? []).map((a) => ({
    value: a.valor,
    label: a.rotulo,
    modulos: a.modulos.map((item) => (Array.isArray(item) ? [...item] : item)),
  }));
}

/** O squad declarou alguma estrutura: cabeçalho, abas ou componentes. Sem nada,
    o que a tela mostra é o desenho do template, e nada vai ao banco. */
export function temEscolhaDeEntregavel(squad: StudioSquad): boolean {
  return (
    squad.deliverableCabecalho != null ||
    (squad.deliverableTabs?.length ?? 0) > 0 ||
    (squad.deliverableModules?.length ?? 0) > 0
  );
}

/**
 * As abas que o entregável do squad mostra. Declaradas vencem; sem
 * declaração, as da forma — filtradas pela lista plana quando o squad JÁ
 * escolheu componentes sem ter tocado nas abas (o estado de todo squad que
 * escolheu antes de 10/09). O que a lista plana escolheu fora do layout (um
 * componente que um método do elenco trouxe e a forma não conhece) entra na
 * última aba, no fim, como a prévia antiga o punha.
 *
 * O cabeçalho e o nome são os do squad (29/10); o do template só vale sem
 * declaração.
 */
export function abasDoEntregavel(
  squad: StudioSquad,
  template: string | null,
  corpus: ModulosCorpus,
): AbasDoEntregavel {
  const layout = template ? corpus.layouts[template] : undefined;
  const cabecalho = squad.deliverableCabecalho ?? layout?.cabecalho ?? null;
  const nome = squad.deliverableNome ?? null;
  /* Declarou = tem abas próprias (mesmo nenhuma: tirar a última aba não devolve as do
     template) ou cabeçalho próprio (29/10). Sem nada, herda do template. */
  const declarou = squad.deliverableTabs !== undefined || (squad.deliverableCabecalho ?? null) !== null;
  if (declarou) return { nome, cabecalho, abas: squad.deliverableTabs ?? [], herdadoDaForma: false };

  let abas = abasDoLayout(layout);
  const escolhidos = squad.deliverableModules ?? [];
  if (escolhidos.length > 0 && abas.length > 0) abas = recortarAbas(abas, escolhidos, cabecalho);
  return { nome, cabecalho, abas, herdadoDaForma: true };
}

/** As abas recortadas por uma escolha de componentes: em cada aba fica só o que a escolha
    nomeia (grupo de um vira item solto, grupo vazio some), e o que a escolha traz de fora
    das abas entra no fim da última. É o recorte da lista plana sobre o template, e o que a
    proposta do motor aplica sobre as abas do squad (29/10). */
export function recortarAbas(
  abas: readonly StudioDeliverableTab[],
  escolhidos: readonly string[],
  cabecalho: string | null,
): StudioDeliverableTab[] {
  if (abas.length === 0) return [];
  const escolha = new Set(escolhidos);
  let out = abas.map((a) => ({ ...a, modulos: filtrar(a.modulos, (s) => escolha.has(s)) }));
  const nasAbas = new Set([cabecalho, ...out.flatMap((a) => planos(a.modulos))]);
  const fora = escolhidos.filter((s) => !nasAbas.has(s) && s !== cabecalho);
  if (fora.length > 0) {
    const ultima = out[out.length - 1];
    out = [...out.slice(0, -1), { ...ultima, modulos: [...ultima.modulos, ...fora] }];
  }
  return out;
}

/** A lista plana que o motor lê: o cabeçalho na frente, depois as abas na
    ordem, sem repetição. É a ordem de LEITURA, não a de montagem do
    `layout.json` (que é a do exemplo da síntese): o motor trata a escolha do
    squad como conjunto (`corpus/graph.py:501`, `serializer.py:399`) e monta o
    exemplo pela ordem do layout, então a ordem daqui não muda prompt nenhum. */
export function modulosDasAbas(cabecalho: string | null, abas: readonly StudioDeliverableTab[]): string[] {
  const out: string[] = [];
  const visto = new Set<string>();
  for (const slug of [...(cabecalho ? [cabecalho] : []), ...abas.flatMap((a) => planos(a.modulos))]) {
    if (visto.has(slug)) continue;
    visto.add(slug);
    out.push(slug);
  }
  return out;
}

/** O ÚNICO escritor: grava as abas, o cabeçalho e a lista plana juntos. */
export function gravarAbas(
  squad: StudioSquad,
  cabecalho: string | null,
  abas: readonly StudioDeliverableTab[],
): StudioSquad {
  return {
    ...squad,
    deliverableTabs: abas.map((a) => ({ ...a, modulos: [...a.modulos] })),
    deliverableModules: modulosDasAbas(cabecalho, abas),
    /* Desde 29/10 o cabeçalho é do squad: a primeira edição o copia do template, e a
       estrutura deixa de depender de o front conhecer o template. */
    deliverableCabecalho: cabecalho,
  };
}

/** Todos os módulos das abas, planos e na ordem (sem o cabeçalho). */
export function modulosNasAbas(abas: readonly StudioDeliverableTab[]): string[] {
  return abas.flatMap((a) => planos(a.modulos));
}

/** Em que aba um módulo mora, ou null. */
export function abaDoModulo(abas: readonly StudioDeliverableTab[], slug: string): StudioDeliverableTab | null {
  return abas.find((a) => planos(a.modulos).includes(slug)) ?? null;
}

function filtrar(
  itens: readonly (string | string[])[],
  fica: (slug: string) => boolean,
): (string | string[])[] {
  const out: (string | string[])[] = [];
  for (const item of itens) {
    if (Array.isArray(item)) {
      const grupo = item.filter(fica);
      // Grupo de um vira item solto; grupo vazio some.
      if (grupo.length > 1) out.push(grupo);
      else if (grupo.length === 1) out.push(grupo[0]);
    } else if (fica(item)) {
      out.push(item);
    }
  }
  return out;
}

export function renomearAba(
  abas: readonly StudioDeliverableTab[],
  value: string,
  label: string,
): StudioDeliverableTab[] {
  return abas.map((a) => (a.value === value ? { ...a, label } : a));
}

/** Uma aba nova, vazia, no fim. O `value` sai do rótulo e nunca repete. */
export function adicionarAba(abas: readonly StudioDeliverableTab[], label: string): StudioDeliverableTab[] {
  const base = slugify(label) || "aba";
  const usados = new Set(abas.map((a) => a.value));
  let value = base;
  for (let n = 2; usados.has(value); n += 1) value = `${base}-${n}`;
  return [...abas, { value, label, modulos: [] }];
}

/** Apaga a aba; os componentes dela saem do entregável (voltam a Disponíveis). */
export function removerAba(abas: readonly StudioDeliverableTab[], value: string): StudioDeliverableTab[] {
  return abas.filter((a) => a.value !== value);
}

/** Tira o componente de onde estiver. */
export function tirarModulo(abas: readonly StudioDeliverableTab[], slug: string): StudioDeliverableTab[] {
  return abas.map((a) => ({ ...a, modulos: filtrar(a.modulos, (s) => s !== slug) }));
}

/** Põe o componente no fim da aba. Se já estava em alguma, sai de lá antes:
    um componente mora numa aba só.

    Com `opcoes.corpus` (26/10), traz ANTES dele o que ele `requer` e ainda não
    está em aba nenhuma, na ordem de dependência; com `opcoes.disponiveis`, só
    o que o squad alcança (o resto não teria quem o preenchesse). */
export function escolherModulo(
  abas: readonly StudioDeliverableTab[],
  value: string,
  slug: string,
  opcoes?: { corpus: ModulosCorpus; disponiveis?: ReadonlySet<string> },
): StudioDeliverableTab[] {
  const novos = opcoes
    ? fechoDeDependencias(slug, opcoes.corpus).filter(
        (dep) => !abaDoModulo(abas, dep) && (!opcoes.disponiveis || opcoes.disponiveis.has(dep)),
      )
    : [];
  return tirarModulo(abas, slug).map((a) =>
    a.value === value ? { ...a, modulos: [...a.modulos, ...novos, slug] } : a,
  );
}

/** O que `slug` requer, transitivo, sem o próprio: a dependência mais funda
    primeiro, que é a ordem em que entram numa aba. */
export function fechoDeDependencias(slug: string, corpus: ModulosCorpus): string[] {
  const out: string[] = [];
  const visto = new Set<string>([slug]);
  const visita = (s: string) => {
    for (const dep of corpus.modulos[s]?.requer ?? []) {
      if (visto.has(dep)) continue;
      visto.add(dep);
      visita(dep);
      out.push(dep);
    }
  };
  visita(slug);
  return out;
}

/** Os componentes escolhidos que requerem `slug`, transitivo, na ordem das
    abas: é quem sai junto quando `slug` sai. */
export function dependentesEscolhidos(
  abas: readonly StudioDeliverableTab[],
  slug: string,
  corpus: ModulosCorpus,
): string[] {
  const escolhidos = modulosNasAbas(abas);
  const alvo = new Set<string>([slug]);
  let cresceu = true;
  while (cresceu) {
    cresceu = false;
    for (const s of escolhidos) {
      if (alvo.has(s)) continue;
      if ((corpus.modulos[s]?.requer ?? []).some((dep) => alvo.has(dep))) {
        alvo.add(s);
        cresceu = true;
      }
    }
  }
  return escolhidos.filter((s) => s !== slug && alvo.has(s));
}

/** Tira vários componentes de uma vez, de onde estiverem. */
export function tirarModulos(
  abas: readonly StudioDeliverableTab[],
  slugs: readonly string[],
): StudioDeliverableTab[] {
  const fora = new Set(slugs);
  return abas.map((a) => ({ ...a, modulos: filtrar(a.modulos, (s) => !fora.has(s)) }));
}

/** Mover é arrastar e soltar (26/10): sem `antesDe`, o componente vai para o
    fim da aba de destino; com, entra antes daquele componente (se ele está num
    grupo, antes do grupo). Na mesma aba, é como se reordena. */
export function moverModulo(
  abas: readonly StudioDeliverableTab[],
  slug: string,
  paraValue: string,
  antesDe?: string,
): StudioDeliverableTab[] {
  if (!antesDe || antesDe === slug) return escolherModulo(abas, paraValue, slug);
  const sem = tirarModulo(abas, slug);
  return sem.map((a) => {
    if (a.value !== paraValue) return a;
    const posicao = a.modulos.findIndex((item) =>
      Array.isArray(item) ? item.includes(antesDe) : item === antesDe,
    );
    if (posicao < 0) return { ...a, modulos: [...a.modulos, slug] };
    return { ...a, modulos: [...a.modulos.slice(0, posicao), slug, ...a.modulos.slice(posicao)] };
  });
}

/** O layout do entregável como o v4 o guarda (`squad_version.deliverable_layout`, 22/10,
    com o `nome` desde 29/10): o mesmo `{cabecalho, abas}` que o `ReadoutComposto`
    desenha na sala, mais o nome da estrutura. */
export interface LayoutDoEntregavelV3 {
  /** O nome da estrutura; `null` ou ausente = o genérico do template. */
  nome?: string | null;
  cabecalho: string;
  abas: StudioDeliverableTab[];
}

/**
 * O que vai ao banco quando o squad declarou a estrutura (cabeçalho, abas ou
 * componentes). `null` quando não declarou nada (a sala segue com o desenho do template)
 * ou quando não há cabeçalho de lugar nenhum, nem do squad nem do template (o template
 * fechado: a sala mostra o documento dele inteiro). Com o cabeçalho declarado no squad,
 * vai mesmo sem template reconhecido (29/10): a estrutura é dele.
 */
export function layoutParaOBanco(
  squad: StudioSquad,
  template: string | null,
  corpus: ModulosCorpus,
): LayoutDoEntregavelV3 | null {
  if (!temEscolhaDeEntregavel(squad)) return null;
  const { nome, cabecalho, abas } = abasDoEntregavel(squad, template, corpus);
  if (!cabecalho) return null;
  return { nome, cabecalho, abas: abas.map((a) => ({ value: a.value, label: a.label, modulos: a.modulos })) };
}

/** O caminho de volta: o layout do banco nas quatro chaves do rascunho, com o cabeçalho
    na frente da lista plana, como `gravarAbas` o põe. Sem abas, o cabeçalho e o nome
    ainda são do squad. */
export function escolhaDoLayout(
  layout: LayoutDoEntregavelV3 | null | undefined,
): Pick<StudioSquad, "deliverableTabs" | "deliverableModules" | "deliverableCabecalho" | "deliverableNome"> {
  if (!layout) return {};
  const abas = layout.abas.map((a) => ({ value: a.value, label: a.label, modulos: a.modulos }));
  return {
    deliverableTabs: abas,
    deliverableModules: modulosDasAbas(layout.cabecalho, abas),
    deliverableCabecalho: layout.cabecalho,
    deliverableNome: layout.nome ?? null,
  };
}
