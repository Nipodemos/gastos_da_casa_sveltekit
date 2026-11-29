import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// NODE_ENV=production também ocorre em builds locais e previews: não é suficiente.
if (process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production') {
	console.log('[build] Executando migração de produção na Vercel antes da compilação.');
	const resultado = spawnSync(
		process.execPath,
		[fileURLToPath(new URL('./migrate.mjs', import.meta.url)), '--production'],
		{ stdio: 'inherit' }
	);
	if (resultado.error) {
		console.error('[build] Não foi possível iniciar a migração:', resultado.error.message);
	}
	// Inclui interrupções por sinal/erro de inicialização (status null).
	process.exitCode = resultado.status ?? 1;
} else {
	console.log('[build] Migração automática ignorada: ambiente fora da produção na Vercel.');
}
