/**
 * Tipos da feature "synthetic-users" (jornada de criação de personas).
 *
 * A jornada começa em /personas (listagem), passa por /personas/briefing
 * (BriefingStep — Nome + Perfil via textarea livre → AttributesStep) e
 * termina em /personas/selection (visualização do grupo gerado).
 * Não confundir com pesquisa qualitativa (/quali/*).
 */

import type { AttributeChip } from "@/features/review/types";

/**
 * Grupo de personas sintéticas — cada card em /personas representa um.
 *
 * Os campos `label` e `description` correspondem aos inputs "Nome" e
 * "Perfil das personas" do BriefingStep em /personas/briefing.
 */
export interface PersonaGroup {
  /** Identificador único do grupo. */
  id: string;
  /** Nome do grupo (input "Nome" do modal). */
  label: string;
  /** Perfil/descrição do grupo (input "Perfil das personas" do modal). */
  description: string;
  /** Quantidade de participantes solicitada no slider do modal. */
  participantes?: number;
  /** IDs das personas (PersonaProfile.id) geradas para este grupo. */
  persona_ids?: string[];
  /** Override opcional da contagem exibida no card (default: persona_ids.length). */
  sample_count?: number;
  /** Timestamps de criação/atualização do grupo. */
  generated_at?: string;
  created_at?: string;
  updated_at?: string;
  /**
   * Briefing consolidado exibido em /personas/briefing (sidebar).
   * Representa o estado completo mantido no ReviewContext após o usuário
   * passar pelo BriefingStep.
   */
  briefing?: {
    /** Nome do projeto/briefing (quando distinto do label do grupo). */
    name?: string;
    /** Objetivos da pesquisa/geração (campo livre). */
    objetivos?: string;
    /** Template utilizado na geração, se houver. */
    template?: string;
    /** Nomes dos arquivos de contexto anexados. */
    contextFileNames?: string[];
    /** "Contexto do produto ou serviço" do briefing, gravado na criação do grupo. */
    contexto?: string;
  };
  /**
   * Atributos pré-preenchidos para esta persona group em /attributes.
   * Quando ausente, a página inicia com a lista vazia.
   */
  attributes?: AttributeChip[];
  /**
   * Tag única do grupo (catálogo compartilhado via `lib/tags-store`).
   * Herdada pela pesquisa quali ao selecionar o grupo em /quali/setup.
   */
  tags?: string[];
  /** Tipo de público-alvo do grupo. */
  tipo?: 'b2b' | 'b2c';
}
