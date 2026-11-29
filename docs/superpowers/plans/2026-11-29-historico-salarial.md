# Histórico salarial Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Salários por mudança com vigência mensal e migração explícita de produção.

**Architecture:** Entidade de remuneração separada, operações autenticadas e transacionais no servidor, leitura mensal no SSR. Migração libSQL versionada e interface de edição com mês de início e histórico.

**Tech Stack:** Svelte 5, SvelteKit, Remult, Turso/libSQL, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-historico-salarial-design.md`

## Global Constraints

- Manter ensureSchema desativado em produção; não executar migração remota.
- Vigências em YYYY-MM, entre 2000 e 2100; valores não negativos; porcentagens entre 0 e 1.
- Preservar isolamento por usuarioId e impedir escrita direta no histórico pela API CRUD.

## Review Focus

- Mudança futura não afeta o mês atual; correção retroativa para na próxima vigência.
- Mesmo mês não duplica registros; salário zero permite desemprego.
- Uma pessoa não pode acessar/alterar histórico de outra conta.
- Migração repetida não sobrescreve dados; banco existente continua compatível antes do deploy.
- Navegação de mês e seleção de vigência no modal devem usar os valores do período correto.

### Task 1: Domínio e operações

**Files:** `src/shared/remuneracao-pessoa.model.ts`, `src/shared/remuneracao.ts`, `src/server/pessoas.controller.ts`, `src/server/pessoas.controller.spec.ts`, registros em `entities.ts` e `remult.ts`, proteção em `pessoa.model.ts`.

**Interfaces:** `PessoasController.carregarPessoasDoMes(mesAno)` retorna pessoas projetadas e histórico JSON. `salvarPessoa(id, nome, inicio, valores)` cria/corrige vigência; `excluirPessoa(id)` remove pessoa e histórico em transação. `obterRemuneracaoVigente(historico, pessoaId, mesAno)` seleciona a mudança mais recente aplicável.

- [x] Escrever testes para as regras e segurança; rodar e observar falhas.
- [x] Implementar entidade, projeção mensal e operações; rodar testes até passar.

### Task 2: Migração

**Files:** `scripts/migrate.mjs`, `scripts/migrations/001-remuneracoes.mjs`, `src/server/migracao-remuneracoes.spec.ts`, `package.json`, `docs/migracoes.md`.

**Interfaces:** `migrar(client, { verificar })` cria histórico e base legada uma única vez; CLI `npm run db:migrate -- [--production] [--check]`.

- [x] Escrever testes SQLite para cópia fiel, idempotência, unicidade e verificação sem escrita; observar falhas.
- [x] Implementar migração transacional e CLI com opção explícita de produção.
- [x] Documentar backup, comando, ordem do deploy e retorno; verificar testes.

### Task 3: Tela e verificação

**Files:** `src/routes/app/+page.server.ts`, `src/routes/app/+page.svelte`, `src/routes/app/components/Pessoas.svelte`, seed local.

**Interfaces:** SSR passa `mesAnoSelecionado` e histórico ao componente; salvar invalida dados SSR para recalcular mês exibido sem aplicar remuneração futura antecipadamente.

- [x] Integrar leitura e gravação mensais; incluir seletor de início e lista de mudanças editáveis.
- [x] Atualizar seed para não deixar históricos órfãos e para executar migração após popular dados.
- [x] Rodar suíte completa, check, formatação/lint dos arquivos alterados e build.
- [x] Revisar diff e registrar evidências/limitações, sem publicar nem migrar produção.

## Registro de execução

- Implementação concluída no checkout existente, sem commit, push ou alteração no banco remoto.
- Decisão: transação explícita com contexto Remult próprio para abranger também chamadas diretas do SSR; desativar a transação automática do endpoint evita aninhamento.
- Decisão: histórico usa ID determinístico pessoa/mês e índice único; salário zero é permitido e períodos anteriores à primeira vigência de pessoas novas ficam sem renda.
- Correção de integração: `useFetch` do layout universal substituía o provedor SQL durante SSR. Restringido ao navegador, com teste de regressão que falhou antes da correção.
- Correção de integração: a seleção de histórico no componente deve ser inicializada depois do estado de edição para renderização no servidor. Teste de renderização reproduziu a falha antes da correção.
- Verificação: 27 testes aprovados, check Svelte/TypeScript sem erros/avisos, ESLint dos arquivos alterados aprovado. Build aprovado; aviso do adapter-auto sobre ambiente de hospedagem não detectado localmente.
- Verificação HTTP com banco descartável: login, criação, mudança futura preservando mês anterior, correção sem duplicidade, bloqueio do CRUD direto, isolamento de contas, página SSR e exclusão aprovados.
- CLI local: migração aplicada pelo seed, `--check` e reaplicação sem recópia aprovados. Testes SQLite também comprovam rollback e cópia fiel dos valores legados.
- Revisão independente sem achados relevantes; investigação adicional confirmou a causa e a correção do problema de SSR.
- Ambiente de validação: Node 25; instalação local com scripts desativados por incompatibilidade declarada de better-sqlite3. Produção deve usar Node 22/24 conforme documentação.

## Ajuste autorizado: migração no build da Vercel

- O usuário autorizou reutilizar a conexão configurada na Vercel e executar a migração antes do build apenas em produção, mantendo `ensureSchema` desligado.
- `npm run build` chama `scripts/migrate-on-vercel.mjs` antes do Vite. Exige `VERCEL=1` e `VERCEL_ENV=production`; propaga código de erro da migração para interromper a compilação.
- Testes reais em subprocessos confirmaram: local com `NODE_ENV=production`, Preview, Development e `VERCEL_ENV=production` sem `VERCEL=1` não migram; produção da Vercel sem conexão configurada falha e retorna código 1.
- Suíte ampliada para 32 testes aprovados; verificação de tipos e ESLint aprovados. Revisão independente do gatilho sem achados relevantes. Nenhuma migração remota executada nesta tarefa.
- Documentação atualizada para Build Command `npm run build`, disponibilidade das variáveis de sistema, idempotência e manutenção durante a primeira publicação.
