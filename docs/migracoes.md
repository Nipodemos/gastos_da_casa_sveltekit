# Migrações do banco

O schema é atualizado automaticamente pelo Remult apenas no servidor de desenvolvimento (`dev`). Em build e em produção, `ensureSchema` fica desativado. Não é necessário reativá-lo para publicar o histórico salarial.

Use Node 22 ou 24, conforme as versões aceitas pelas dependências do projeto. Os comandos devem ser executados na raiz do projeto com as dependências instaladas (`npm ci`).

## Histórico salarial: `001-remuneracoes`

Esta migração cria `remuneracoesPessoas`, seu índice único por usuário/pessoa/mês e o controle `_migrations`. Copia os dados salariais atuais de cada pessoa sem histórico para uma vigência inicial em **2000-01**, preservando o resultado que o sistema já apresentava em todos os meses consultáveis. Salário, bônus, ticket, descontos e regime CLT são copiados. As tabelas/colunas existentes não são apagadas ou alteradas.

`2000-01` é apenas a base dos valores anteriores às mudanças; aparece na edição como “Valores iniciais”. Não representa a data real de contratação. Salários antigos já sobrescritos não podem ser recuperados automaticamente: cadastre as correções e seus meses de início manualmente.

A aplicação usa somente o histórico para calcular a remuneração mensal. Por isso, é obrigatório aplicar a migração antes de liberar a versão nova, mesmo que a tabela já tenha sido criada em desenvolvimento por `ensureSchema`.

## Desenvolvimento

Para um banco local existente, configure `LOCAL_DATABASE_URL=file:mydb.sqlite` no `.env` (esse também é o padrão) e execute:

```sh
npm run db:migrate -- --check
npm run db:migrate
npm run db:migrate -- --check
```

O primeiro `--check` retorna código **1** quando há migrações pendentes e não altera o banco; retorna **0** quando está atualizado. Para um banco local vazio, `npm run db:seed` recria os dados de demonstração e já executa a migração. **O seed apaga e recria os dados locais; não o use para atualizar um banco existente.**

## Produção (Turso)

### Publicação pela Vercel

O comando `npm run build` agora executa `scripts/migrate-on-vercel.mjs` antes do Vite. O gatilho só chama `scripts/migrate.mjs --production` quando **as duas condições** forem atendidas:

- `VERCEL=1`;
- `VERCEL_ENV=production`.

Ele usa `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN` já configurados no ambiente de produção da Vercel. Não é preciso copiar a conexão para este computador nem habilitar `ensureSchema`. Builds locais, Preview e Development não executam migrações, mesmo com `NODE_ENV=production`.

Na Vercel, mantenha o **Build Command** como `npm run build`. Se houver um override para `vite build`, ajuste para `npm run build`, pois a chamada direta ao Vite não passa pelo gatilho. Mantenha as variáveis de sistema da Vercel disponíveis no build.

Antes do primeiro deploy, faça o backup e interrompa as edições na versão antiga até a nova versão estar publicada. Durante o build, os logs esperados são:

```text
[build] Executando migração de produção na Vercel antes da compilação.
[db:migrate] Ambiente: produção (Turso). Modo: aplicar.
[db:migrate] Aplicadas: 001-remuneracoes.
```

Nos deploys seguintes, a última linha será `Banco atualizado.`. Uma falha na migração interrompe o comando e impede a compilação do Vite. Se a migração concluir e a compilação falhar depois, a migração permanece aplicada: corrija o build e repita a publicação; ela não recopia dados nem desfaz correções.

Depois da publicação, confira os dados com as consultas abaixo e teste um mês antigo e uma alteração futura. Não é necessário remover o gatilho em outro commit: a migração versionada é idempotente.

### Execução manual alternativa

1. Prepare e teste o código novo antes da janela de publicação. Configure `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN` no ambiente do terminal que executará a migração (ou num `.env` local protegido). Não coloque credenciais em comandos, commits ou logs.
2. Faça um backup/snapshot do banco no provedor e confirme como restaurá-lo. Registre o horário e o identificador do backup.
3. Coloque o aplicativo em manutenção/interrompa as escritas e aguarde requisições antigas terminarem. A versão anterior ainda grava salários na tabela `pessoas`: se continuar gravando depois da cópia, essas alterações não entrarão no histórico.
4. Confira o ambiente indicado pelo comando e verifique a pendência:

    ```sh
    npm run db:migrate -- --production --check
    ```

    Esperado na primeira execução: `Ambiente: produção (Turso)` e `Pendentes: 001-remuneracoes` (código 1). `--check` não cria tabelas nem copia dados.

5. Aplique a migração **antes de liberar o aplicativo novo**:

    ```sh
    npm run db:migrate -- --production
    npm run db:migrate -- --production --check
    ```

    Esperado: `Aplicadas: 001-remuneracoes`; em seguida, `Banco atualizado` (código 0). Se ocorrer erro, não prossiga com a publicação. As alterações da migração são transacionais: uma falha desfaz a criação/cópia/registro dessa execução.

6. Confira no console SQL do banco:

    ```sql
    SELECT id, appliedAt FROM _migrations;

    SELECT COUNT(*) AS pessoas_sem_historico
    FROM pessoas p
    WHERE NOT EXISTS (
      SELECT 1 FROM remuneracoesPessoas r
      WHERE r.pessoaId = p.id AND r.usuarioId = p.usuarioId
    );

    SELECT usuarioId, pessoaId, inicio, COUNT(*) AS quantidade
    FROM remuneracoesPessoas
    GROUP BY usuarioId, pessoaId, inicio
    HAVING COUNT(*) > 1;
    ```

    Esperado após a migração inicial: versão registrada, zero pessoas sem histórico e nenhuma duplicidade.

7. Publique e libere a versão nova. Confira um mês antigo; agende uma mudança futura; confirme que o mês antigo continua igual e que o mês futuro mostra o novo valor. Depois, corrija a vigência cadastrada para verificar que não duplica.

O CLI manual não escolhe produção automaticamente a partir de `NODE_ENV`: sem `--production`, só aceita banco local `file:`. O gatilho do build só fornece essa opção no ambiente de produção da Vercel, conforme explicado acima. Nenhum dos scripts imprime URL ou token. Rodar novamente uma migração registrada não altera o histórico, nem recopia valores legados sobre correções posteriores. A execução faz parte da publicação, não do atendimento de requisições nem da inicialização de cada instância.

## Criar as próximas migrações

O runner descobre automaticamente os arquivos `.mjs` de `scripts/migrations/`, ordenados pelo número inicial. Não é necessário editar uma lista ou mudar o comando do build. Cada arquivo precisa ter um número único e nome como `002-descricao.mjs` (mínimo de três dígitos).

Exemplo de uma próxima migração:

```js
// scripts/migrations/002-exemplo.mjs
export async function aplicar(tx) {
	await tx.execute("ALTER TABLE pessoas ADD COLUMN observacao TEXT DEFAULT '' NOT NULL");
}
```

O exemplo é ilustrativo e não foi adicionado como migração real. O runner abre uma transação por arquivo, executa `aplicar(tx)` e registra o nome sem `.mjs` em `_migrations` na mesma transação. Não chame `commit`, `rollback` ou `close` no módulo; o runner cuida disso. Uma falha interrompe as próximas migrações e o build. As migrações anteriores que já concluíram permanecem aplicadas.

Antes de executar qualquer migração, o runner valida nomes, números repetidos e a função exportada por todos os módulos. `--check` lista todas as pendências sem alterar o banco. Arquivos que não são `.mjs` são ignorados. Mantenha os módulos sem efeitos colaterais no topo: todo SQL deve ficar dentro de `aplicar`.

Não edite nem renomeie migrações já aplicadas; crie um novo arquivo para corrigir ou evoluir o banco. A `001-remuneracoes.mjs` foi mantida intacta por compatibilidade com a primeira publicação e usa sua função legada `migrar`. O runner reconhece o mesmo registro `001-remuneracoes` já existente, portanto não copia os salários novamente.

Esta descoberta encontra **scripts de migração escritos e adicionados ao repositório**. Ela não gera SQL automaticamente a partir de alterações nos modelos Remult.

## Se precisar voltar a versão

- Se a migração falhar: mantenha a versão anterior e investigue o erro; não libere a versão nova. Uma nova tentativa é segura após resolver a causa.
- Se precisar voltar o código antes de qualquer edição salarial na versão nova: as colunas legadas continuam intactas. Mantenha a janela de manutenção enquanto decide o retorno.
- Se já houver alterações salariais na versão nova: **não volte simplesmente ao código antigo**. Ele usa os valores legados e ignora o histórico; as contribuições podem divergir. Prefira corrigir a versão nova ou planeje restauração/conciliação durante manutenção. Uma restauração do backup também perde todas as escritas feitas após o backup.
- Não apague `_migrations` para tentar reaplicar a migração e não execute o seed em produção.

Esta entrega prepara e testa a migração; não executa comandos contra o banco de produção.
