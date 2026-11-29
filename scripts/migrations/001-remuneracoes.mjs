const versao = '001-remuneracoes';

/**
 * @param {import('@libsql/client').Client} client
 * @param {{ verificar?: boolean }} [opcoes]
 * @returns {Promise<string[]>} Migrações pendentes (check) ou aplicadas.
 */
export async function migrar(client, { verificar = false } = {}) {
	const tabela = await client.execute(
		"SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_migrations'"
	);
	if (tabela.rows.length > 0) {
		const aplicada = await client.execute({
			sql: 'SELECT id FROM _migrations WHERE id = ?',
			args: [versao]
		});
		if (aplicada.rows.length > 0) return [];
	}
	if (verificar) return [versao];

	const tx = await client.transaction('write');
	try {
		await tx.execute(`CREATE TABLE IF NOT EXISTS _migrations (
			id TEXT NOT NULL PRIMARY KEY, appliedAt INTEGER NOT NULL
		)`);
		// Repete a verificação sob o bloqueio da transação para execuções concorrentes.
		const aplicada = await tx.execute({
			sql: 'SELECT id FROM _migrations WHERE id = ?',
			args: [versao]
		});
		if (aplicada.rows.length > 0) {
			await tx.commit();
			return [];
		}
		await tx.execute(`CREATE TABLE IF NOT EXISTS remuneracoesPessoas (
			id TEXT DEFAULT '' NOT NULL PRIMARY KEY,
			pessoaId TEXT DEFAULT '' NOT NULL,
			inicio TEXT DEFAULT '' NOT NULL,
			salarioBruto NUMERIC DEFAULT 0 NOT NULL,
			bonus NUMERIC DEFAULT 0 NOT NULL,
			porcentagemTaxaAlimentacao NUMERIC DEFAULT 0 NOT NULL,
			porcentagemTaxaPassagem NUMERIC DEFAULT 0 NOT NULL,
			valorTicketAlimentacao NUMERIC DEFAULT 0 NOT NULL,
			clt INTEGER DEFAULT 0 NOT NULL,
			usuarioId TEXT DEFAULT '' NOT NULL,
			createdAt INTEGER,
			updatedAt INTEGER
		)`);
		await tx.execute(`CREATE UNIQUE INDEX IF NOT EXISTS remuneracoes_pessoa_inicio
			ON remuneracoesPessoas (usuarioId, pessoaId, inicio)`);
		const agora = Date.now();
		await tx.execute({
			sql: `INSERT INTO remuneracoesPessoas (
				id, pessoaId, inicio, salarioBruto, bonus, porcentagemTaxaAlimentacao,
				porcentagemTaxaPassagem, valorTicketAlimentacao, clt, usuarioId, createdAt, updatedAt
			) SELECT p.id || ':2000-01', p.id, '2000-01', p.salarioBruto, p.bonus,
				p.porcentagemTaxaAlimentacao, p.porcentagemTaxaPassagem,
				p.valorTicketAlimentacao, p.clt, p.usuarioId, ?, ?
			FROM pessoas p WHERE NOT EXISTS (
				SELECT 1 FROM remuneracoesPessoas r WHERE r.pessoaId = p.id AND r.usuarioId = p.usuarioId
			)`,
			args: [agora, agora]
		});
		await tx.execute({
			sql: 'INSERT INTO _migrations (id, appliedAt) VALUES (?, ?)',
			args: [versao, agora]
		});
		await tx.commit();
		return [versao];
	} catch (erro) {
		await tx.rollback();
		throw erro;
	} finally {
		tx.close();
	}
}
