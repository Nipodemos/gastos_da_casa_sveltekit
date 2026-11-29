import { readdir } from 'node:fs/promises';

/** @param {URL} diretorio */
async function descobrirMigracoes(diretorio) {
	const arquivos = await readdir(diretorio, { withFileTypes: true });
	const numeros = new Set();
	const descricoes = arquivos
		.filter((arquivo) => arquivo.isFile() && arquivo.name.endsWith('.mjs'))
		.map((arquivo) => {
			const partes = /^(\d{3,})-([a-z0-9]+(?:-[a-z0-9]+)*)\.mjs$/.exec(arquivo.name);
			if (!partes)
				throw new Error(
					`Nome de migração inválido: ${arquivo.name}. Use NNN-descricao.mjs.`
				);
			const numero = Number(partes[1]);
			if (!Number.isSafeInteger(numero) || numero < 1)
				throw new Error(`Número de migração inválido: ${arquivo.name}.`);
			if (numeros.has(numero)) throw new Error(`Número de migração duplicado: ${partes[1]}.`);
			numeros.add(numero);
			return { id: arquivo.name.slice(0, -4), numero, url: new URL(arquivo.name, diretorio) };
		})
		.sort((a, b) => a.numero - b.numero);

	// Valida todos os módulos antes de alterar o banco.
	return Promise.all(
		descricoes.map(async (descricao) => {
			const modulo = await import(descricao.url.href);
			// Preserva a primeira migração já publicada, inclusive seu controle transacional.
			const legada =
				descricao.id === '001-remuneracoes' && typeof modulo.migrar === 'function';
			const executar = legada ? modulo.migrar : modulo.aplicar;
			if (typeof executar !== 'function') {
				throw new Error(
					`A migração ${descricao.id} deve exportar async function aplicar(tx).`
				);
			}
			return { ...descricao, legada, executar };
		})
	);
}

/**
 * Descobre arquivos versionados sem cadastro manual; uma transação por migração.
 * @param {import('@libsql/client').Client} client
 * @param {{ verificar?: boolean, diretorio?: URL }} [opcoes]
 * @returns {Promise<string[]>}
 */
export async function migrar(
	client,
	{ verificar = false, diretorio = new URL('./migrations/', import.meta.url) } = {}
) {
	const migracoes = await descobrirMigracoes(diretorio);
	const tabela = await client.execute(
		"SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_migrations'"
	);
	const aplicadas = new Set(
		tabela.rows.length
			? (await client.execute('SELECT id FROM _migrations')).rows.map((linha) =>
					String(linha.id)
				)
			: []
	);
	const pendentes = migracoes.filter((migracao) => !aplicadas.has(migracao.id));
	if (verificar) return pendentes.map((migracao) => migracao.id);

	const executadas = [];
	for (const migracao of pendentes) {
		if (migracao.legada) {
			executadas.push(...(await migracao.executar(client)));
			continue;
		}
		const tx = await client.transaction('write');
		try {
			await tx.execute(`CREATE TABLE IF NOT EXISTS _migrations (
				id TEXT NOT NULL PRIMARY KEY, appliedAt INTEGER NOT NULL
			)`);
			// Outro build pode ter aplicado esta versão após a leitura inicial.
			const aplicada = await tx.execute({
				sql: 'SELECT id FROM _migrations WHERE id = ?',
				args: [migracao.id]
			});
			if (aplicada.rows.length === 0) {
				await migracao.executar(tx);
				await tx.execute({
					sql: 'INSERT INTO _migrations (id, appliedAt) VALUES (?, ?)',
					args: [migracao.id, Date.now()]
				});
				await tx.commit();
				executadas.push(migracao.id);
			} else {
				await tx.commit();
			}
		} catch (erro) {
			await tx.rollback();
			throw erro;
		} finally {
			tx.close();
		}
	}
	return executadas;
}
