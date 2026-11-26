// @mock — remove when real API is connected
import type { AttributeChip, Cluster } from "@/features/review/types";

// Fallback alinhado com o schema da etapa 1 (1.gerar-briefing.md):
// demográficos cobrem todos os campos do prompt (sem teto de 5);
// comportamentais ficam em 5 espectros. Audience b2b agrega +4 chips
// com category="b2b" no seed do grupo (bloco Profissional).
export const MOCK_ATTRIBUTES: AttributeChip[] = [
  // Demográficos — 1:1 com o schema do prompt.
  { id: "idade", label: "Faixa etária", value: "25-55", type: "range", category: "demographic", source: "schema" },
  { id: "sexo", label: "Gênero", value: "Feminino, Masculino", type: "list", category: "demographic", source: "schema" },
  { id: "geracao", label: "Geração", value: "Millennial, Geração X", type: "list", category: "demographic", source: "ai" },
  { id: "classe", label: "Classe social", value: "B1, B2, C1, C2", type: "list", category: "demographic", source: "schema" },
  { id: "renda", label: "Renda familiar", value: "R$ 8.100 a R$ 25.200", type: "range", category: "demographic", source: "schema" },
  { id: "cidade", label: "Região", value: "Capitais brasileiras", type: "freetext", category: "demographic", source: "schema" },
  { id: "escolaridade", label: "Escolaridade", value: "Superior completo, Pós-graduação", type: "list", category: "demographic", source: "schema" },
  { id: "estado-civil", label: "Estado civil", value: "Solteiro(a), Casado(a), União estável", type: "list", category: "demographic", source: "schema" },
  { id: "filhos", label: "Presença de filhos", value: "Com filhos, Sem filhos", type: "list", category: "demographic", source: "ai" },
  // Comportamentais (5)
  { id: "decisao", label: "Estilo de decisão", value: "Impulsivo, Analítico", type: "list", category: "behavioral", source: "schema" },
  { id: "risco", label: "Tolerância a risco", value: "Moderada", type: "freetext", category: "behavioral", source: "schema" },
  { id: "motivadores", label: "Motivadores de decisão", value: "Tempo, conveniência, confiança", type: "list", category: "behavioral", source: "ai" },
  { id: "adocao-tecnologica", label: "Adoção tecnológica", value: "Pioneiro, Adepto, Pragmático", type: "list", category: "behavioral", source: "ai" },
  { id: "estilo-vida", label: "Estilo de vida", value: "Workaholic, Família ativa, Premium", type: "list", category: "behavioral", source: "ai" },
];

/**
 * Chips adicionais B2B — sincronizados pelo `ReviewAttributesView` quando
 * `briefing.audience === "b2b"`. Refletem os 4 campos exclusivos do schema
 * da etapa 1 (`1.gerar-briefing.md` → `class B2B`):
 *   setor_atividade, porte_empresa, cargos, autoridade_decisao.
 *
 * Renderizados no bloco "Profissional" via `category: "b2b"`. Trocar para
 * b2c remove esses chips (ver useEffect em ReviewAttributesView).
 */
export const MOCK_B2B_ATTRIBUTES: AttributeChip[] = [
  { id: "setor-atividade", label: "Setor de atividade", value: "Serviços corporativos, Tecnologia, Indústria", type: "list", category: "b2b", source: "schema" },
  { id: "porte-empresa", label: "Porte da empresa", value: "Pequena, Média, Grande", type: "list", category: "b2b", source: "schema" },
  { id: "cargo", label: "Cargo", value: "Analista, Gerente, Diretor(a), Sócio(a)", type: "list", category: "b2b", source: "schema" },
  { id: "autoridade-decisao", label: "Autoridade de decisão", value: "Influenciador, Recomendador, Decisor", type: "list", category: "b2b", source: "schema" },
];

export const MOCK_REVIEW_CLUSTERS: Cluster[] = [
  {
    id: "g1", label: "Grupo 1", count: 2,
    attributes: { idade: "25-35", classe: "B1", sexo: "Feminino", cidade: "São Paulo", escolaridade: "Pós-graduação", decisao: "Analítico", risco: "Baixa", "consumo-digital": "Alto", pagamento: "Cartão" },
  },
  {
    id: "g2", label: "Grupo 2", count: 2,
    attributes: { idade: "36-45", classe: "C1", sexo: "Masculino", cidade: "Rio de Janeiro", escolaridade: "Superior completo", decisao: "Impulsivo", risco: "Alta", "consumo-digital": "Médio", pagamento: "Pix" },
  },
  {
    id: "g3", label: "Grupo 3", count: 1,
    attributes: { idade: "46-55", classe: "B2", sexo: "Feminino", cidade: "Belo Horizonte", escolaridade: "Superior completo", decisao: "Analítico", risco: "Moderada", "consumo-digital": "Frequente", pagamento: "Pix" },
  },
];
