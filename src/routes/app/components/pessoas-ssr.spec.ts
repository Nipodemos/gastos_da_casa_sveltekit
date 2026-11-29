import { expect, it } from 'vitest';
import { render } from 'svelte/server';
import Pessoas from './Pessoas.svelte';

it('renderiza o painel no servidor quando há histórico salarial cadastrado', () => {
	const { body } = render(Pessoas, {
		props: {
			totalDespesas: 0,
			mesAnoSelecionado: '2026-10',
			pessoasIniciais: [{ id: 'solange', nome: 'Solange', salarioBruto: 2400, clt: false }],
			historicoInicial: [
				{
					id: 'solange:2026-04',
					pessoaId: 'solange',
					inicio: '2026-04',
					salarioBruto: 2400
				}
			]
		}
	});
	expect(body).toContain('10/2026');
	expect(body).toContain('Solange');
});
