# Baseline (T0): develop 7d25b1f6, worktree limpo, 25/09/2026

Medida antes de qualquer mudança desta entrega. A comparação é por NÓ (`comm`), não por contagem.

- **Default:** 17 failed, 1653 passed, 360 skipped (68 s).
  - Os 2 de `tests/v2/test_config_ancoras.py` falham também no checkout principal (conferido na T10): são da baseline, não do worktree.
- **`-m pg`:** 59 failed, 302 passed (9 min 55 s), banco `aira_ai_squad_test_mig`.

## Default
```
FAILED tests/test_llm_usage_payload.py::test_identidade_usa_slots
FAILED tests/test_llm_usage_triagem.py::test_catalogo_vazio_e_502_sem_gastar_llm_nem_publicar[v1]
FAILED tests/test_llm_usage_triagem.py::test_catalogo_vazio_e_502_sem_gastar_llm_nem_publicar[v2]
FAILED tests/test_llm_usage_triagem.py::test_coleta_desligada_nao_muda_a_resposta[v1]
FAILED tests/test_llm_usage_triagem.py::test_coleta_desligada_nao_muda_a_resposta[v2]
FAILED tests/test_llm_usage_triagem.py::test_correlation_e_proprio_de_cada_chamada[v1]
FAILED tests/test_llm_usage_triagem.py::test_correlation_e_proprio_de_cada_chamada[v2]
FAILED tests/test_llm_usage_triagem.py::test_o_escopo_vive_na_thread_do_pool[v1]
FAILED tests/test_llm_usage_triagem.py::test_o_escopo_vive_na_thread_do_pool[v2]
FAILED tests/test_llm_usage_triagem.py::test_provider_fora_e_502_com_mensagem_opaca_e_zero_eventos[v1]
FAILED tests/test_llm_usage_triagem.py::test_provider_fora_e_502_com_mensagem_opaca_e_zero_eventos[v2]
FAILED tests/test_llm_usage_triagem.py::test_sub_fora_do_formato_publica_o_evento_sem_autor[v1]
FAILED tests/test_llm_usage_triagem.py::test_sub_fora_do_formato_publica_o_evento_sem_autor[v2]
FAILED tests/test_llm_usage_triagem.py::test_triagem_publica_um_evento[v1]
FAILED tests/test_llm_usage_triagem.py::test_triagem_publica_um_evento[v2]
FAILED tests/v2/test_config_ancoras.py::test_as_ancoras_de_diretorio_resolvem_na_raiz_do_app
FAILED tests/v2/test_config_ancoras.py::test_o_timing_grava_em_data_do_app
```

## -m pg
```
FAILED tests/test_api_flow.py::test_approve_requires_awaiting
FAILED tests/test_api_flow.py::test_async_session_flow_and_sse
FAILED tests/test_api_flow.py::test_chat_about_session
FAILED tests/test_api_flow.py::test_create_session_429_when_full
FAILED tests/test_api_flow.py::test_create_threads_run_mode_to_runner
FAILED tests/test_api_flow.py::test_gate_event_published_to_stream
FAILED tests/test_api_flow.py::test_hitl_two_gates_flow
FAILED tests/test_api_flow.py::test_live_switch_auto_to_manual_pauses_next_gate
FAILED tests/test_api_flow.py::test_live_switch_manual_to_auto_runs_through
FAILED tests/test_api_flow.py::test_patch_hitl_toggles_mode
FAILED tests/test_api_flow.py::test_rename_and_delete_session
FAILED tests/test_api_flow.py::test_sessions_list_shape
FAILED tests/test_api_flow.py::test_v3_quality_gate_verdict_in_api_payload
FAILED tests/test_create_idempotency.py::test_same_client_key_reuses_alive_session
FAILED tests/test_create_idempotency.py::test_same_key_after_done_creates_new_session
FAILED tests/test_create_idempotency.py::test_without_client_key_behavior_unchanged
FAILED tests/test_pg_corpus_ingest.py::test_arquivo_removido_da_fonte_some_do_banco
FAILED tests/test_pg_corpus_ingest.py::test_auditoria_registra_execucao_bem_sucedida
FAILED tests/test_pg_corpus_ingest.py::test_cli_completa_e_idempotente
FAILED tests/test_pg_corpus_ingest.py::test_mudanca_em_um_arquivo_atualiza_so_aquela_linha
FAILED tests/test_pg_corpus_ingest.py::test_plano_contra_banco_vazio_insere_o_corpus_inteiro
FAILED tests/test_pg_corpus_ingest.py::test_primeira_ingestao_popula_o_corpus_inteiro
FAILED tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[comite-de-crise-comportamento-do-consumidor]
FAILED tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[comite-de-crise-pensadores]
FAILED tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[comite-de-crise-risco]
FAILED tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[innovation-crew-v3]
FAILED tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[squad-inteligencia-estrategica-claro]
FAILED tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[comite-de-crise-comportamento-do-consumidor]
FAILED tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[comite-de-crise-pensadores]
FAILED tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[comite-de-crise-risco]
FAILED tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[innovation-crew-v3]
FAILED tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[squad-inteligencia-estrategica-claro]
FAILED tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[comite-de-crise-comportamento-do-consumidor]
FAILED tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[comite-de-crise-pensadores]
FAILED tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[comite-de-crise-risco]
FAILED tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[innovation-crew-v3]
FAILED tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[squad-inteligencia-estrategica-claro]
FAILED tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[comite-de-crise-comportamento-do-consumidor]
FAILED tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[comite-de-crise-pensadores]
FAILED tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[comite-de-crise-risco]
FAILED tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[innovation-crew-v3]
FAILED tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[squad-inteligencia-estrategica-claro]
FAILED tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[comite-de-crise-comportamento-do-consumidor]
FAILED tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[comite-de-crise-pensadores]
FAILED tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[comite-de-crise-risco]
FAILED tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[innovation-crew-v3]
FAILED tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[squad-inteligencia-estrategica-claro]
FAILED tests/test_pg_loader.py::test_o_agente_avaliador_mantem_arquetipo_e_persona
FAILED tests/test_pg_loader.py::test_o_bundle_traz_receita_agentes_e_manifesto_de_uma_vez
FAILED tests/test_pg_loader.py::test_o_synthesizer_do_manifesto_entra_no_bundle
FAILED tests/test_pg_loader.py::test_o_template_do_readout_vem_no_bundle
FAILED tests/test_pg_loader.py::test_recipe_declares_gates
FAILED tests/test_pg_loader.py::test_squad_without_quality_gate_defaults_none
FAILED tests/test_pg_loader.py::test_uma_run_nova_nao_consulta_sessao
FAILED tests/test_pg_loader.py::test_v3_recipe_has_gates_and_hardened_tasks
FAILED tests/test_pg_loader.py::test_v3_squad_enables_quality_gate_e_carrega_a_rubrica
FAILED tests/test_pg_store_corpus.py::test_manifesto_com_papel_repetido_mantem_todas_as_ocorrencias
FAILED tests/test_pg_store_corpus.py::test_manifesto_preserva_a_ordem_dos_membros
FAILED tests/test_pg_store_corpus.py::test_time_sem_quality_gate_fica_none
```
