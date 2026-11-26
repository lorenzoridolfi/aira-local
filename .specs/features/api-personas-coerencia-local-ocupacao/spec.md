# Geração de personas: cidade, bairro e ocupação coerentes depois da correção

Pedido (11/11/2026), a partir da geração do grupo do briefing «Velhinhos bradesco» (16 personas,
60+, "Região: oito no Sudeste, três no Sul, três no Nordeste, um no Centro-Oeste, um no Norte.
Cada participante numa cidade diferente… nenhum nome, cidade ou bairro se repete").
Branch `fix/api-personas-coerencia-local-ocupacao` (sobre `develop`).

## Problema (comprovado no código)

1. **Cidade trocada, bairro mantido** — `_corrigir_localizacao` (gerador_personas.py:835).
   A Fase 2 distribuiu as regiões como o briefing pede (bairros de Recife, Salvador, Fortaleza,
   Manaus, Goiânia, Brasília). Os chips de Localização eram só cidades do Sudeste e do Sul, então
   a correção trocou a cidade em rodízio (`_tag_da_vez`) e:
   - deixou o `bairro` da cidade original ("Rio de Janeiro / Setor Marista", "São Paulo / Boa Viagem");
   - só mexe no `estado` quando a tag traz ", UF" — chip "São Paulo" deixa "PE";
   - o rodízio repete cidades e ignora a região original: 13 no Sudeste, 6 cidades repetidas;
   - a Fase 3 escreve a narrativa sobre a cidade trocada.
   **Causa de fundo:** o schema da Fase 1 (`LocalizacoesV3`) manda "1 a 3 regiões" e "1 a 10
   cidades" — 5 regiões e 16 cidades distintas não cabem nos chips.
2. **Aposentada vira comerciante** — `_corrigir_por_substring` em `ocupacao` (:937). "Aposentado"
   não está contido em "Aposentada do INSS" nem o contrário: toda aposentada cai no rodízio (5 viram
   "Comerciante"/"Profissional liberal" com cargo "Aposentada do INSS"; 2 recebem "Aposentado", no
   masculino).

## Decisão do usuário (11/11)

| Tema | Decisão |
| --- | --- |
| Localização | Chips cobrem o briefing: a Fase 1 sugere até 5 regiões e cidades suficientes; o chip de cidade continua regra; quando a correção troca a cidade, troca o pacote cidade + UF + bairro. |
| Lambda | Corrigir junto (decisão de 09/11 vale aqui): `aira-persona-domain-layer` recebe as mesmas regras. |

## Requisitos

### Fase 1 (atributos)
- **CL-01** `LocalizacoesV3` SHALL aceitar de 1 a 5 regiões e de 1 a 20 cidades, e o prompt da
  Fase 1 SHALL mandar: quando o perfil distribuir o público por regiões, as cidades cobrem TODAS as
  regiões citadas; quando pedir cidades diferentes por participante, listar pelo menos
  `min(quantidade, 20)` cidades.

### Correção de localização
- **CL-02** Quando a cidade do perfil não casa com nenhum chip, a nova cidade SHALL ser escolhida
  nesta ordem: (a) com cota de porcentagem, a da cota (BG-05, inalterado); (b) chip ainda não usado
  por outra persona e da MESMA região da cidade/UF original; (c) chip não usado; (d) rodízio.
- **CL-03** Ao trocar a cidade, o `estado` SHALL virar a UF da nova cidade (", UF" da tag, senão a
  tabela de cidades conhecidas; desconhecida → vazio, nunca a UF antiga).
- **CL-04** Ao trocar a cidade, o `bairro` original SHALL ser descartado e substituído por um chip
  de Bairros sabidamente da nova cidade e ainda não usado; sem chip conhecido, vazio. O relatório
  registra a troca de bairro.

### Correção de ocupação
- **CL-05** A comparação de `profissao` (e dos campos B2B por substring) SHALL ignorar a flexão de
  gênero (aposentado/aposentada, servidor/servidora): "Aposentada do INSS" casa com "Aposentado".
- **CL-06** Se `profissao` não casa e o `cargo` casa com um chip, a profissão SHALL virar esse chip
  (coerente com o cargo), em vez do rodízio.
- **CL-07** Valor de chip gravado em persona do gênero feminino SHALL ir flexionado no feminino
  ("Servidor público aposentado" → "Servidora pública aposentada"), só nas palavras antes da
  primeira preposição.
- **CL-08** Se a profissão for trocada no rodízio e o `cargo` descrevia a profissão antiga, o
  `cargo` SHALL acompanhar a nova profissão.

### Lambda
- **CL-09** A layer SHALL aplicar CL-02..08 com o mesmo resultado para o mesmo input (teste de
  paridade da correção).

## Critério de sucesso (UAT do usuário)
Gerar de novo o grupo com o mesmo briefing e ter, no relatório: nenhuma troca de cidade que deixe
bairro de outra cidade; ocupação coerente com o cargo nas 16 personas; as 5 regiões presentes.

## Desenho (inline)
- Módulo puro novo `coerencia_perfil.py` (cópia idêntica na api e na layer; teste de paridade
  compara os dois arquivos): tabela cidade→UF, UF→região, bairro→cidade, `dobrar_genero`,
  `flexionar_feminino`, `regiao_de(cidade, uf)`, `cidade_do_bairro`.
- `_validar_e_corrigir_perfis` pré-calcula as cidades/bairros já usados pelos perfis que casam e
  passa esse estado às correções de localização.

## Tarefas
1. `coerencia_perfil.py` + testes (CL-03..07 nos helpers).
2. Api: `_corrigir_localizacao` (CL-02..04) e ocupação (CL-05..08); goldens revistos.
3. Api: Fase 1 (CL-01).
4. Layer: mesma correção + paridade (CL-09).
5. Só os testes tocados; commit.

## Fora do escopo
- Formato dos chips (sem ", UF" nos chips de cidade); front.
- Bairro gerado pela LLM quando não há chip da nova cidade (fica vazio).

## Adendo 11/11 — cidade aderente com bairro/UF de outra cidade (quick 047)
- **CL-10** Cidade que casa com o chip (ou chip genérico) e bairro sabidamente de outra cidade →
  bairro do chip da cidade, não usado; sem chip, vazio. Caso real: "Campinas / SP / Perdizes" (hml).
- **CL-11** Cidade que casa com o chip e UF-sigla de outra → UF da cidade.
