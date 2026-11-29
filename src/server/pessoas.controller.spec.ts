import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryDataProvider, remult } from 'remult';
import { Pessoa } from '../shared/pessoa.model';
import { RemuneracaoPessoa } from '../shared/remuneracao-pessoa.model';
import { PessoasController } from './pessoas.controller';

const renda = (salarioBruto: number) => ({
	salarioBruto,
	bonus: 0,
	porcentagemTaxaAlimentacao: 0,
	porcentagemTaxaPassagem: 0,
	valorTicketAlimentacao: 0,
	clt: false
});

describe('histórico salarial por vigência', () => {
	beforeEach(() => {
		remult.dataProvider = new InMemoryDataProvider();
		remult.user = { id: 'casa-1', name: 'Casa 1' };
	});

	async function cadastrar() {
		await PessoasController.salvarPessoa(null, 'Solange', '2026-04', renda(2400));
		return (await remult.repo(Pessoa).find())[0];
	}

	async function salario(mes: string) {
		const dados = await PessoasController.carregarPessoasDoMes(mes);
		return remult.repo(Pessoa).fromJson(dados.pessoas)[0];
	}

	it('agenda uma queda futura sem reduzir meses anteriores nem a contribuição proporcional', async () => {
		const pessoa = await cadastrar();
		await PessoasController.salvarPessoa(pessoa.id, 'Solange', '2026-11', renda(1500));
		expect((await salario('2026-10')).salarioLiquido).toBe(2400);
		expect((await salario('2026-11')).salarioLiquido).toBe(1500);
		expect((await salario('2027-03')).salarioLiquido).toBe(1500);
		const anterior = (await salario('2026-04')).salarioLiquido;
		expect((3000 * anterior) / (anterior + 3600)).toBe(1200);
	});

	it('corrige o mesmo mês sem duplicar e respeita a próxima mudança', async () => {
		const pessoa = await cadastrar();
		await PessoasController.salvarPessoa(pessoa.id, 'Solange', '2026-11', renda(1500));
		await PessoasController.salvarPessoa(pessoa.id, 'Solange', '2026-06', renda(2200));
		await PessoasController.salvarPessoa(pessoa.id, 'Solange', '2026-06', renda(2300));
		expect(await remult.repo(RemuneracaoPessoa).count()).toBe(3);
		expect((await salario('2026-05')).salarioLiquido).toBe(2400);
		expect((await salario('2026-10')).salarioLiquido).toBe(2300);
		expect((await salario('2026-11')).salarioLiquido).toBe(1500);
	});

	it('preserva benefícios, descontos e regime de cada vigência', async () => {
		const pessoa = await cadastrar();
		await PessoasController.salvarPessoa(pessoa.id, 'Solange', '2026-11', {
			...renda(1500),
			bonus: 100,
			valorTicketAlimentacao: 300,
			porcentagemTaxaAlimentacao: 0.1,
			porcentagemTaxaPassagem: 0.06,
			clt: true
		});
		expect((await salario('2026-10')).salarioLiquido).toBe(2400);
		expect((await salario('2026-11')).salarioLiquido).toBeCloseTo(1547.5);
		expect((await salario('2026-11')).porcentagemTaxaInss).toBe(0.075);
	});

	it('permite salário zero e não atribui renda antes da primeira vigência', async () => {
		const pessoa = await cadastrar();
		expect((await salario('2026-03')).salarioLiquido).toBe(0);
		await PessoasController.salvarPessoa(pessoa.id, 'Solange', '2026-11', renda(0));
		expect((await salario('2026-11')).salarioLiquido).toBe(0);
	});

	it('isola leitura e escrita por conta e rejeita identificadores de outra casa', async () => {
		const pessoa = await cadastrar();
		remult.user = { id: 'casa-2', name: 'Casa 2' };
		expect((await PessoasController.carregarPessoasDoMes('2026-04')).pessoas).toEqual([]);
		expect((await PessoasController.carregarPessoasDoMes('2026-04')).historico).toEqual([]);
		await expect(
			PessoasController.salvarPessoa(pessoa.id, 'Solange', '2026-11', renda(1))
		).rejects.toThrow();
		await expect(PessoasController.excluirPessoa(pessoa.id)).rejects.toThrow();
		remult.user = { id: 'casa-1', name: 'Casa 1' };
		expect((await salario('2026-04')).salarioLiquido).toBe(2400);
	});

	it.each(['2026-00', '2026-13', '2026-1', '1999-12', '2101-01', 'novembro'])(
		'rejeita mês inválido %s',
		async (mes) => {
			await expect(
				PessoasController.salvarPessoa(null, 'Solange', mes, renda(1500))
			).rejects.toThrow();
			expect(await remult.repo(Pessoa).count()).toBe(0);
		}
	);

	it.each([-1, NaN, Infinity])('rejeita salário inválido %s sem criar pessoa', async (valor) => {
		await expect(
			PessoasController.salvarPessoa(null, 'Solange', '2026-04', renda(valor))
		).rejects.toThrow();
		expect(await remult.repo(Pessoa).count()).toBe(0);
	});

	it('remove o histórico junto com a pessoa', async () => {
		const pessoa = await cadastrar();
		await PessoasController.excluirPessoa(pessoa.id);
		expect(await remult.repo(Pessoa).count()).toBe(0);
		expect(await remult.repo(RemuneracaoPessoa).count()).toBe(0);
	});

	it('rejeita chamadas sem autenticação mesmo fora da API', async () => {
		remult.user = undefined;
		await expect(PessoasController.carregarPessoasDoMes('2026-11')).rejects.toThrow(
			'Usuário não autenticado'
		);
		await expect(
			PessoasController.salvarPessoa(null, 'Solange', '2026-11', renda(1500))
		).rejects.toThrow();
	});

	it('valida taxas e benefícios sem gravar mudanças parciais', async () => {
		const pessoa = await cadastrar();
		await expect(
			PessoasController.salvarPessoa(pessoa.id, 'Outro nome', '2026-11', {
				...renda(1500),
				porcentagemTaxaAlimentacao: 1.1
			})
		).rejects.toThrow();
		await expect(
			PessoasController.salvarPessoa(pessoa.id, 'Outro nome', '2026-11', {
				...renda(1500),
				bonus: -100
			})
		).rejects.toThrow();
		expect((await salario('2026-11')).nome).toBe('Solange');
		expect(await remult.repo(RemuneracaoPessoa).count()).toBe(1);
	});
});
