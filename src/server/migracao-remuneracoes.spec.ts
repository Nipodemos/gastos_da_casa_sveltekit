import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { remult, SqlDatabase } from 'remult';
import { TursoDataProvider } from 'remult/remult-turso';
import { Pessoa } from '../shared/pessoa.model';
import { PessoasController } from './pessoas.controller';
import { migrar } from '../../scripts/migrations/001-remuneracoes.mjs';

describe('migração explícita de remunerações', () => {
	let client: Client;
	let arquivo: string;
	beforeEach(async () => {
		// libSQL abre outra conexão após transaction(); :memory: perderia o banco.
		arquivo = join(tmpdir(), `salarios-migracao-${randomUUID()}.sqlite`);
		client = createClient({ url: `file:${arquivo.replaceAll('\\', '/')}` });
		await client.execute(`CREATE TABLE pessoas (
			id TEXT PRIMARY KEY, usuarioId TEXT, salarioBruto NUMERIC, bonus NUMERIC,
			porcentagemTaxaAlimentacao NUMERIC, porcentagemTaxaPassagem NUMERIC,
			valorTicketAlimentacao NUMERIC, clt INTEGER,
			nome TEXT DEFAULT '', porcentagemTaxaInss NUMERIC DEFAULT 0,
			createdAt INTEGER, updatedAt INTEGER
		)`);
		await client.execute(`INSERT INTO pessoas
			(id, usuarioId, salarioBruto, bonus, porcentagemTaxaAlimentacao,
			porcentagemTaxaPassagem, valorTicketAlimentacao, clt, nome)
			VALUES ('solange', 'casa-1', 2400, 100, 0.1, 0.06, 300, 1, 'Solange')`);
		await client.execute(`INSERT INTO pessoas
			(id, usuarioId, salarioBruto, bonus, porcentagemTaxaAlimentacao,
			porcentagemTaxaPassagem, valorTicketAlimentacao, clt, nome)
			VALUES ('outra', 'casa-2', 1500, 0, 0, 0, 0, 0, 'Outra')`);
		remult.dataProvider = new SqlDatabase(new TursoDataProvider(client));
		remult.user = { id: 'casa-1', name: 'Casa 1' };
	});
	afterEach(() => {
		client.close();
		try {
			rmSync(arquivo, { force: true });
		} catch (erro) {
			// libSQL mantém a conexão de transaction() até o GC; no Windows o arquivo
			// pode ficar bloqueado até o worker terminar. Continua no diretório temporário.
			if (process.platform !== 'win32' || (erro as NodeJS.ErrnoException).code !== 'EPERM')
				throw erro;
		}
	});

	it('copia todos os componentes legados sem modificar as pessoas', async () => {
		const antes = (await client.execute('SELECT * FROM pessoas')).rows;
		expect(await migrar(client)).toEqual(['001-remuneracoes']);
		const linhas = (await client.execute('SELECT * FROM remuneracoesPessoas ORDER BY pessoaId'))
			.rows;
		expect(linhas).toHaveLength(2);
		expect(linhas[1]).toMatchObject({
			pessoaId: 'solange',
			usuarioId: 'casa-1',
			inicio: '2000-01',
			salarioBruto: 2400,
			bonus: 100,
			porcentagemTaxaAlimentacao: 0.1,
			porcentagemTaxaPassagem: 0.06,
			valorTicketAlimentacao: 300,
			clt: 1
		});
		expect((await client.execute('SELECT * FROM pessoas')).rows).toEqual(antes);
	});

	it('verifica pendências sem criar nem alterar tabelas', async () => {
		expect(await migrar(client, { verificar: true })).toEqual(['001-remuneracoes']);
		expect(
			(await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows
		).toEqual([{ name: 'pessoas' }]);
	});

	it('pode ser repetida sem sobrescrever correções ou recriar salários apagados', async () => {
		await migrar(client);
		await client.execute(
			"UPDATE remuneracoesPessoas SET salarioBruto = 2300 WHERE pessoaId = 'solange'"
		);
		await client.execute("DELETE FROM remuneracoesPessoas WHERE pessoaId = 'outra'");
		expect(await migrar(client)).toEqual([]);
		expect(await migrar(client, { verificar: true })).toEqual([]);
		expect((await client.execute('SELECT salarioBruto FROM remuneracoesPessoas')).rows).toEqual(
			[{ salarioBruto: 2300 }]
		);
	});

	it('impede duas remunerações para a mesma pessoa e mês', async () => {
		await migrar(client);
		expect(
			(await client.execute('SELECT COUNT(*) AS n FROM remuneracoesPessoas')).rows[0].n
		).toBe(2);
		await expect(
			client.execute(`INSERT INTO remuneracoesPessoas (id, pessoaId, usuarioId, inicio)
			VALUES ('duplicado', 'solange', 'casa-1', '2000-01')`)
		).rejects.toThrow();
	});

	const novaRenda = {
		salarioBruto: 1500,
		bonus: 0,
		porcentagemTaxaAlimentacao: 0,
		porcentagemTaxaPassagem: 0,
		valorTicketAlimentacao: 0,
		clt: false
	};

	it('usa o schema migrado sem ensureSchema, preserva a base legada e isola contas no SQL', async () => {
		await migrar(client);
		await PessoasController.salvarPessoa('solange', 'Solange', '2026-11', novaRenda);
		await PessoasController.salvarPessoa('solange', 'Solange', '2026-11', {
			...novaRenda,
			salarioBruto: 1600
		});
		const outubro = await PessoasController.carregarPessoasDoMes('2026-10');
		const novembro = await PessoasController.carregarPessoasDoMes('2026-11');
		expect(remult.repo(Pessoa).fromJson(outubro.pessoas)[0].salarioBruto).toBe(2400);
		expect(remult.repo(Pessoa).fromJson(novembro.pessoas)[0].salarioLiquido).toBe(1600);
		expect(outubro.historico).toHaveLength(2);
		expect(
			(await client.execute("SELECT salarioBruto FROM pessoas WHERE id = 'solange'")).rows[0]
				.salarioBruto
		).toBe(2400);
		remult.user = { id: 'casa-2', name: 'Casa 2' };
		await expect(
			PessoasController.salvarPessoa('solange', 'Invasão', '2026-11', novaRenda)
		).rejects.toThrow();
	});

	it('desfaz cadastro e edição de nome se a gravação salarial falhar no SQL', async () => {
		await migrar(client);
		await client.execute(`CREATE TRIGGER falhar_mudanca BEFORE INSERT ON remuneracoesPessoas
			WHEN NEW.inicio = '2026-11' BEGIN SELECT RAISE(ABORT, 'falha simulada'); END`);
		await expect(
			PessoasController.salvarPessoa(null, 'Nova pessoa', '2026-11', novaRenda)
		).rejects.toThrow();
		expect((await client.execute('SELECT COUNT(*) AS n FROM pessoas')).rows[0].n).toBe(2);
		await expect(
			PessoasController.salvarPessoa('solange', 'Nome alterado', '2026-11', novaRenda)
		).rejects.toThrow();
		expect(
			(await client.execute("SELECT nome FROM pessoas WHERE id = 'solange'")).rows[0].nome
		).toBe('Solange');
	});

	it('desfaz a migração inteira quando a cópia falha', async () => {
		await client.execute('DROP TABLE pessoas');
		await expect(migrar(client)).rejects.toThrow();
		expect(
			(await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows
		).toEqual([]);
	});
});
