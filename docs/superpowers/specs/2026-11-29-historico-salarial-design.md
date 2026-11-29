# Histórico salarial por vigência

## Objetivo e decisão aprovada

Guardar uma remuneração por mudança, com mês inicial informado na edição. Uma alteração agendada em outubro para novembro não modifica outubro nem os meses anteriores. O usuário aprovou esta abordagem e autorizou a implementação em 29/11/2026.

## Abordagens

- Escolhida: histórico por mudança, reutilizando a última remuneração com início anterior ou igual ao mês consultado. Evita cadastrar o mesmo salário a cada mês.
- Alternativa: um registro independente por mês, mais apropriado a remunerações inteiramente variáveis; não escolhida.

## Comportamento

- Cadastro da pessoa permanece único; histórico separado contém salário bruto, bônus, descontos de alimentação/passagem, ticket e regime CLT.
- Campo obrigatório `Válido a partir de` aceita mês/ano passado, atual ou futuro (2000–2100, como o filtro existente).
- Salvar uma mudança no mesmo mês substitui seus valores; não move nem remove outras vigências.
- Corrigir uma mudança afeta seu mês e os seguintes até a próxima mudança já cadastrada.
- Histórico na edição permite localizar e corrigir mudanças agendadas. Ao selecionar outro mês, carregar sua remuneração vigente antes de editar.
- Antes da primeira vigência de uma pessoa nova, sua renda/contribuição é zero. Salário zero é permitido para perda integral de renda.
- Nome continua sendo dado cadastral, sem vigência.
- Não alterar a tabela de INSS ou implementar histórico de pagamentos/membros nesta entrega.

## Banco e produção

- Nova tabela com isolamento por usuário e unicidade por usuário/pessoa/mês. Escritas pela operação autenticada do servidor, com verificação de propriedade e transação.
- Preservar as colunas legadas de pessoas, sem continuar a usá-las como fonte dos cálculos mensais.
- Migração explícita, versionada e transacional pelo cliente libSQL, sem depender do ensureSchema. Execução local por padrão, produção apenas com opção explícita.
- Copiar valores legados para uma vigência inicial em `2000-01`, preservando o resultado atual de todos os meses aceitos pela aplicação. Não inferir salários antigos inexistentes.
- Não executar migração no banco remoto nesta tarefa. Entregar comando de verificação, aplicação e procedimento de backup/deploy/retorno.

## Validação

Testes com repositórios reais em memória e SQLite local para seleção mensal, agendamento, correção, zero, múltiplos usuários, validação e migração repetida. Rodar suíte, verificação Svelte/TypeScript e build quando ambiente permitir.
