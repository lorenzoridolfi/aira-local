
---

## Regras de Qualidade

Ao criar as specs, siga estas regras:

1. Cada spec deve ter um objetivo único.
2. Cada spec deve ser compreensível isoladamente.
3. Não misture requisitos funcionais com decisões técnicas sem separação.
4. Não transforme uma explicação conceitual em implementação sem necessidade.
5. Se o conteúdo for muito amplo, crie specs por domínio.
6. Se o conteúdo for muito técnico, crie specs por camada ou componente.
7. Se o conteúdo for voltado a produto, crie specs por jornada, funcionalidade ou história.
8. Se houver regras de negócio espalhadas, consolide-as na spec correta.
9. Se houver repetição no conteúdo, normalize a informação.
10. Se existirem conflitos, registre-os em “Pontos de Dúvida”.

---

## Classificação das Specs

Classifique cada spec usando uma destas categorias:

- **Produto**
- **Negócio**
- **Funcional**
- **Técnica**
- **Arquitetural**
- **Dados**
- **API**
- **Integração**
- **Segurança**
- **UX/UI**
- **Testes**
- **DevOps**
- **Observabilidade**
- **Documentação**
- **Operacional**

---

## Priorização

Atribua uma prioridade para cada spec:

- **Alta**: essencial para funcionamento, entendimento ou entrega inicial.
- **Média**: importante, mas pode vir após a base.
- **Baixa**: complementar, melhoria ou refinamento futuro.

Explique brevemente o motivo da prioridade.

---

## Exemplo de Quebra Esperada

Caso o conteúdo fale sobre uma plataforma de chatbot com IA, a saída poderia gerar specs como:

- SPEC-001 — Visão Geral da Plataforma
- SPEC-002 — Cadastro de Fluxos Conversacionais
- SPEC-003 — Integração com WhatsApp Cloud API
- SPEC-004 — Orquestração com LLM
- SPEC-005 — Integração com APIs Externas
- SPEC-006 — Persistência de Conversas
- SPEC-007 — Segurança e Autenticação
- SPEC-008 — Observabilidade e Logs
- SPEC-009 — Testes Funcionais e Técnicos
- SPEC-010 — Deploy e Infraestrutura

---

## Conteúdo para Análise

Analise o conteúdo abaixo e quebre-o em diversas specs seguindo exatamente o template definido.

```text
[COLE AQUI O CONTEÚDO COMPLETO]
```


## Saída Final Esperada

Ao final, entregue:

- Índice geral das specs;
- Todas as specs detalhadas;
- Lista consolidada de lacunas;
- Lista consolidada de perguntas em aberto;
- Sugestão de ordem de implementação;
- Sugestão de quais specs devem virar histórias de usuário;
- Sugestão de quais specs devem virar tarefas técnicas;
- Sugestão de quais specs precisam de validação com negócio antes de implementação.

