# Fronteiras — o que pode ser tocado

**Princípio:** quanto mais gente depende do arquivo, menos ele pode mudar sem revisão.
Componente de feature afeta uma tela. Provider afeta o app. Design system afeta todos os
produtos MJV.

Classifique antes de editar. Na dúvida entre dois níveis, escolha o mais restritivo.

---

## 🟢 Livre

Código que serve **um único domínio** e não é consumido de fora dele:

- `src/features/<dominio>/**` — telas, componentes, hooks e serviços da própria feature
- `src/mocks/**`
- qualquer `*.test.ts(x)`
- `src/lib/ui/copy.ts`

Duas conferências mesmo aqui:

```bash
grep -rn "NomeDoComponente" apps/web/src   # usado por outra feature? então é 🟡
```

E: está copiando código de outro arquivo? Então não é uma edição, é uma extração — ver DRY
em `padroes.md`.

---

## 🟡 Só com revisão de um desenvolvedor

Leia, proponha, mostre o diff — **não entregue sem revisão**. Reconhece-se pela pergunta:
*"se isto quebrar, quantas telas caem?"* Se a resposta for "mais de uma", é 🟡.

| Área | O que está em jogo |
|---|---|
| `src/providers/**` | autenticação, tenant, tema, planos — estado global |
| `src/lib/api*.ts`, `auth-session.ts`, `env.ts`, `mock-config.ts` | transporte de **todas** as chamadas e a escolha entre backend e mock |
| `src/hooks/**` | todo carregamento de dados passa por aqui |
| `src/layouts/**`, `src/App.tsx`, `src/main.tsx` | navegação e mapa de rotas |
| `src/index.css` | CSS global — ver a regra do `@layer` em `padroes.md` |
| `vite.config.js`, `vitest.config.ts`, `tsconfig.json` | build e testes |
| `src/test/setup.ts`, `providers.tsx`, `transport.ts` | infraestrutura de toda a suíte |

Ao propor, diga o risco em uma frase sem jargão: *"isso muda o carregamento de dados de
todas as telas, não só a de personas."*

Os arquivos de configuração acima têm comentários extensos explicando decisões já pagas
com bug. **Leia o comentário antes de mudar a linha.**

---

## 🔴 Proibido

| Área | Por quê |
|---|---|
| `apps/web/packages/**` | design system e tokens compartilhados com outros produtos MJV. Consumido **como fonte**: o que se salva ali entra no próximo bundle direto, sem build, sem versão, sem revisão intermediária |
| `src/components/ui/**` vendorizado (ex.: editor de terceiro) | alterações se perdem na próxima atualização |
| `buildspec.yml`, `.gitlab-ci.yml`, `sonar-project.properties` | pipeline e análise |
| `.env*`, `pnpm-lock.yaml` | segredos e resolução de dependências |
| **qualquer caminho fora de `apps/web/`** | backend, infra, scripts — não é o seu escopo |

### Quando a solução exigir cruzar a linha

**Pare e ofereça escolha**, não contorne:

> *"Para resolver do jeito certo seria preciso alterar `<caminho>`, que é
> [design system / backend / pipeline] — fora do frontend. Posso (a) fazer uma solução
> local na feature, com a limitação X, ou (b) você abre a demanda com o time responsável."*

**Nunca:** copiar componente do DS para dentro de `src/` para editá-lo; sobrescrever o DS
com `!important` ou CSS global; criar variável de ambiente sem alinhar com o backend;
"ajustar" o backend para o front funcionar.

Atenção especial a **variável de ambiente nova**: a configuração de runtime do front nasce
no pipeline, não em arquivo versionado. Uma `VITE_*` que funciona local e não foi
registrada lá **quebra só em produção**.

---

## Fronteira de tamanho

**Um assunto por branch, um assunto por MR.** O histórico tem reverts de entregas que
juntaram assuntos demais — quando quebram, não dá para isolar a causa e se perde também a
parte que funcionava (`git log --oneline --grep="^revert" -- apps/web`).

- plano com muitos arquivos costuma ser dois assuntos
- refatoração e correção de bug não viajam juntas
- mudança de comportamento e mudança de CI, nunca

---

## Antes de editar

- [ ] Sei em qual nível este arquivo está
- [ ] Rodei o `grep` e sei quem mais consome isso
- [ ] 🟡: expliquei o risco e tenho aprovação · 🔴: parei e ofereci alternativas
- [ ] A entrega trata de um assunto só
