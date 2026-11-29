import { createClient } from '@libsql/client';
import { migrar } from './migrations/001-remuneracoes.mjs';

try {
	process.loadEnvFile('.env');
} catch (erro) {
	if (/** @type {NodeJS.ErrnoException} */ (erro).code !== 'ENOENT') throw erro;
}

const argumentos = process.argv.slice(2);
if (argumentos.some((arg) => !['--production', '--check'].includes(arg))) {
	throw new Error('Uso: npm run db:migrate -- [--production] [--check]');
}
const producao = argumentos.includes('--production');
const verificar = argumentos.includes('--check');
const url = producao
	? process.env.TURSO_DATABASE_URL
	: process.env.LOCAL_DATABASE_URL || 'file:mydb.sqlite';
if (!url) throw new Error('TURSO_DATABASE_URL não configurada.');
if (!producao && !url.startsWith('file:')) {
	throw new Error(
		'Migração local exige LOCAL_DATABASE_URL file:. Use --production explicitamente para Turso.'
	);
}
if (producao && !url.startsWith('libsql://') && !url.startsWith('https://')) {
	throw new Error('TURSO_DATABASE_URL deve ser uma URL remota libsql:// ou https://.');
}
if (producao && !process.env.TURSO_AUTH_TOKEN) throw new Error('TURSO_AUTH_TOKEN não configurado.');

// Não imprimir URL/token. A opção de produção é sempre explícita, inclusive no check.
console.log(
	`[db:migrate] Ambiente: ${producao ? 'produção (Turso)' : 'local (SQLite)'}. Modo: ${verificar ? 'verificar' : 'aplicar'}.`
);
const client = createClient({
	url,
	authToken: producao ? process.env.TURSO_AUTH_TOKEN : undefined
});
try {
	const versoes = await migrar(client, { verificar });
	if (versoes.length === 0) console.log('[db:migrate] Banco atualizado.');
	else {
		console.log(
			`[db:migrate] ${verificar ? 'Pendentes' : 'Aplicadas'}: ${versoes.join(', ')}.`
		);
		if (verificar) process.exitCode = 1;
	}
} finally {
	client.close();
}
