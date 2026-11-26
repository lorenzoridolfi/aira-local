# 047 — Bairro de outra cidade com a cidade do chip

Pedido (11/11/2026): no grupo "Cliente Bradesco 60+" (hml, b7375a4f, gerado às 11:50 com o fix
!647/!648 já deployado às 11:30), a persona Roberto Azevedo ficou "Campinas / SP / Perdizes".

## Causa (comprovada no log do ECS e no código)
- A Fase 2 (LLM) devolveu Campinas + Perdizes. O log da geração diz
  "✅ Validação de aderência: todos os perfis já respeitavam os atributos."
- `coerencia_perfil.corrigir_localizacao` saía cedo quando a cidade casava com um chip (ou chips
  genéricos): bairro e UF só eram conferidos quando a cidade era TROCADA (CL-02..04).
- Mesmo buraco explica o grupo 31b34e12 (10/11): "Campinas / BA / Graça", "Vitória / AM / Adrianópolis".

## Requisitos
- **CL-10** Cidade mantida + bairro sabidamente de outra cidade → bairro vira chip de Bairros da
  cidade ainda não usado; sem chip, vazio. Bairro fora da tabela não muda.
- **CL-11** Cidade mantida + UF (sigla) que não é da cidade conhecida → UF certa. UF por extenso não muda.
- Layer `aira-persona-domain-layer` recebe a cópia idêntica (CL-09).

## Verificação
`pytest tests/unit/test_coerencia_local_ocupacao.py` (+5 testes, inclusive o caso real) e os goldens
de `_validar_e_corrigir_perfis` (api + layer).
