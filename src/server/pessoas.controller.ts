import { Allow, BackendMethod, Remult, remult } from 'remult';
import { Pessoa } from '../shared/pessoa.model';
import { RemuneracaoPessoa } from '../shared/remuneracao-pessoa.model';
import {
	extrairRemuneracao,
	obterAliquotaInss,
	obterRemuneracaoVigente,
	remuneracaoZerada,
	validarMesAno,
	validarRemuneracao,
	type DadosRemuneracao
} from '../shared/remuneracao';

function exigirUsuario() {
	if (!remult.user?.id) throw new Error('Usuário não autenticado.');
}

/** Transação explícita também para chamadas diretas do SSR (fora do endpoint Remult). */
async function emTransacao(acao: (contexto: Remult) => Promise<void>) {
	exigirUsuario();
	await remult.dataProvider.transaction(async (dataProvider) => {
		const contexto = new Remult(dataProvider);
		contexto.user = remult.user;
		await acao(contexto);
	});
}

export class PessoasController {
	@BackendMethod({ allowed: Allow.authenticated, transactional: false })
	static async carregarPessoasDoMes(mesAno: string) {
		exigirUsuario();
		validarMesAno(mesAno);
		const pessoaRepo = remult.repo(Pessoa);
		const historicoRepo = remult.repo(RemuneracaoPessoa);
		const [pessoas, historico] = await Promise.all([
			pessoaRepo.find({ orderBy: { nome: 'asc' } }),
			historicoRepo.find({ orderBy: { inicio: 'desc' } })
		]);
		const pessoasDoMes = pessoas.map((pessoa) => {
			const vigente = obterRemuneracaoVigente(historico, pessoa.id, mesAno);
			const valores = extrairRemuneracao(vigente ?? remuneracaoZerada);
			return pessoaRepo.fromJson({
				...pessoaRepo.toJson(pessoa),
				...valores,
				porcentagemTaxaInss: obterAliquotaInss(valores.salarioBruto, valores.clt)
			});
		});
		return {
			pessoas: pessoaRepo.toJson(pessoasDoMes),
			historico: historicoRepo.toJson(historico)
		};
	}

	@BackendMethod({ allowed: Allow.authenticated, transactional: false })
	static async salvarPessoa(
		pessoaId: string | null,
		nome: string,
		inicio: string,
		dados: DadosRemuneracao
	): Promise<void> {
		exigirUsuario();
		validarMesAno(inicio);
		validarRemuneracao(dados);
		if (typeof nome !== 'string' || nome.trim().length < 3 || nome.trim().length > 100) {
			throw new Error('O nome deve ter entre 3 e 100 caracteres.');
		}
		const valores = extrairRemuneracao(dados);
		await emTransacao(async (contexto) => {
			const pessoas = contexto.repo(Pessoa);
			const historico = contexto.repo(RemuneracaoPessoa);
			let pessoa: Pessoa;
			if (pessoaId !== null) {
				const existente = await pessoas.findId(pessoaId, { useCache: false });
				if (!existente) throw new Error('Pessoa não encontrada.');
				pessoa = await pessoas.update(existente.id, { nome: nome.trim() });
			} else {
				pessoa = await pessoas.insert({ nome: nome.trim(), ...valores });
			}
			const id = `${pessoa.id}:${inicio}`;
			const existente = await historico.findId(id, { useCache: false });
			if (existente) {
				await historico.update(id, valores);
			} else {
				await historico.insert({ id, pessoaId: pessoa.id, inicio, ...valores });
			}
		});
	}

	@BackendMethod({ allowed: Allow.authenticated, transactional: false })
	static async excluirPessoa(pessoaId: string): Promise<void> {
		await emTransacao(async (contexto) => {
			const pessoas = contexto.repo(Pessoa);
			const pessoa = await pessoas.findId(pessoaId, { useCache: false });
			if (!pessoa) throw new Error('Pessoa não encontrada.');
			await contexto.repo(RemuneracaoPessoa).deleteMany({ where: { pessoaId } });
			await pessoas.delete(pessoa.id);
		});
	}
}
