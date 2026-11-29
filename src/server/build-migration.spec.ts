import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/migrate-on-vercel.mjs', import.meta.url));

function executar(variaveis: NodeJS.ProcessEnv) {
	return spawnSync(process.execPath, [script], {
		cwd: tmpdir(),
		env: {
			...process.env,
			VERCEL: '',
			VERCEL_ENV: '',
			TURSO_DATABASE_URL: '',
			TURSO_AUTH_TOKEN: '',
			...variaveis
		},
		encoding: 'utf8'
	});
}

it.each([
	{ NODE_ENV: 'production' },
	{ VERCEL: '1', VERCEL_ENV: 'preview' },
	{ VERCEL: '1', VERCEL_ENV: 'development' },
	{ VERCEL_ENV: 'production' }
])('não acessa o banco fora da produção na Vercel: %j', (variaveis) => {
	const resultado = executar(variaveis);
	expect(resultado.status).toBe(0);
	expect(resultado.stdout).toContain('Migração automática ignorada');
	expect(resultado.stderr).toBe('');
});

it('na produção da Vercel executa a migração e propaga falha para interromper o build', () => {
	const resultado = executar({ VERCEL: '1', VERCEL_ENV: 'production' });
	expect(resultado.status).toBe(1);
	expect(resultado.stdout).toContain('Executando migração de produção');
	expect(resultado.stderr).toContain('TURSO_DATABASE_URL não configurada');
});
