# 047 — Resumo

- `coerencia_perfil.py` (api e layer, idênticos): `alinhar_uf_e_bairro` + `bairro_de_outra_cidade`;
  `corrigir_localizacao` chama o alinhamento quando a cidade fica; `UsoLocal.dos_perfis` não reserva
  bairro de outra cidade.
- Testes: 5 novos em `test_coerencia_local_ocupacao.py`; 75 + 81 (goldens api) + 11 (layer) passando.
- Simulação com os 8 perfis reais do grupo b7375a4f: única correção = "Perdizes não é de Campinas → ''".
- Não corrige retroativamente as personas já gravadas (a narrativa da Fase 3 já cita o bairro).
