import { afterEach, beforeEach, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { mkdtempSync, readdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { migrar } from '../../scripts/migration-runner.mjs';

let client: Client;
let pasta: string;
let diretorio: URL;

beforeEach(() => {
	pasta = mkdtempSync(join(tmpdir(), 'salarios-runner-'));
	diretorio = pathToFileURL(pasta + sep);
	client = createClient({ url: `file:${join(pasta, 'teste.sqlite').replaceAll('\\', '/')}` });
});

afterEach(() => {
	client.close();
	for (const arquivo of readdirSync(pasta)) {
		try {
			rmSync(join(pasta, arquivo));
		} catch (erro) {
			if (process.platform !== 'win32' || (erro as NodeJS.ErrnoException).code !== 'EPERM')
				throw erro;
		}
	}
	if (readdirSync(pasta).length === 0) rmdirSync(pasta);
});

function criar(nome: string, codigo: string) {
	writeFileSync(join(pasta, nome), codigo, 'utf8');
}

it('descobre arquivos novos em ordem numérica, executa somente pendentes e registra cada versão', async () => {
	criar(
		'010-segunda.mjs',
		`export async function aplicar(tx) { await tx.execute("INSERT INTO eventos VALUES ('segunda')"); }`
	);
	criar(
		'002-primeira.mjs',
		`export async function aplicar(tx) {
		await tx.execute('CREATE TABLE eventos (nome TEXT)');
		await tx.execute("INSERT INTO eventos VALUES ('primeira')");
	}`
	);
	criar('README.md', 'Não é uma migração.');
	expect(await migrar(client, { diretorio })).toEqual(['002-primeira', '010-segunda']);
	expect((await client.execute('SELECT nome FROM eventos ORDER BY rowid')).rows).toEqual([
		{ nome: 'primeira' },
		{ nome: 'segunda' }
	]);
	criar(
		'011-terceira.mjs',
		`export async function aplicar(tx) { await tx.execute("INSERT INTO eventos VALUES ('terceira')"); }`
	);
	expect(await migrar(client, { diretorio, verificar: true })).toEqual(['011-terceira']);
	expect(await migrar(client, { diretorio })).toEqual(['011-terceira']);
	expect(await migrar(client, { diretorio })).toEqual([]);
	expect((await client.execute('SELECT COUNT(*) AS n FROM eventos')).rows[0].n).toBe(3);
	expect((await client.execute('SELECT COUNT(*) AS n FROM _migrations')).rows[0].n).toBe(3);
});

it('check descobre pendências sem criar nenhuma tabela', async () => {
	criar(
		'002-exemplo.mjs',
		`export async function aplicar(tx) { await tx.execute('CREATE TABLE exemplo (id TEXT)'); }`
	);
	expect(await migrar(client, { diretorio, verificar: true })).toEqual(['002-exemplo']);
	expect(
		(await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows
	).toEqual([]);
});

it('rejeita números duplicados antes de executar qualquer mudança', async () => {
	criar('002-uma.mjs', 'export async function aplicar() {}');
	criar('002-outra.mjs', 'export async function aplicar() {}');
	await expect(migrar(client, { diretorio })).rejects.toThrow('duplicado');
	expect(
		(await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows
	).toEqual([]);
});

it('rejeita módulo inválido antes de aplicar as migrações anteriores', async () => {
	criar(
		'002-valida.mjs',
		`export async function aplicar(tx) { await tx.execute('CREATE TABLE exemplo (id TEXT)'); }`
	);
	criar('003-invalida.mjs', 'export const exemplo = 1;');
	await expect(migrar(client, { diretorio })).rejects.toThrow('aplicar');
	expect(
		(await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows
	).toEqual([]);
});

it('desfaz a migração que falha e preserva as já concluídas', async () => {
	criar(
		'002-valida.mjs',
		`export async function aplicar(tx) { await tx.execute('CREATE TABLE base (id TEXT)'); }`
	);
	criar(
		'003-falha.mjs',
		`export async function aplicar(tx) {
		await tx.execute('CREATE TABLE parcial (id TEXT)');
		throw new Error('falha simulada');
	}`
	);
	await expect(migrar(client, { diretorio })).rejects.toThrow('falha simulada');
	expect((await client.execute('SELECT id FROM _migrations')).rows).toEqual([
		{ id: '002-valida' }
	]);
	expect(
		(await client.execute("SELECT name FROM sqlite_master WHERE name = 'parcial'")).rows
	).toEqual([]);
});

it('reconhece a migração salarial já aplicada pela versão anterior sem executar de novo', async () => {
	await client.execute('CREATE TABLE _migrations (id TEXT PRIMARY KEY, appliedAt INTEGER)');
	await client.execute("INSERT INTO _migrations VALUES ('001-remuneracoes', 1)");
	// Não há tabela pessoas: uma tentativa de reaplicar a cópia legada falharia.
	expect(await migrar(client)).toEqual([]);
	expect(await migrar(client, { verificar: true })).toEqual([]);
});
