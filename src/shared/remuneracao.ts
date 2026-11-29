export interface DadosRemuneracao {
	salarioBruto: number;
	bonus: number;
	porcentagemTaxaAlimentacao: number;
	porcentagemTaxaPassagem: number;
	valorTicketAlimentacao: number;
	clt: boolean;
}

export interface MudancaRemuneracao extends DadosRemuneracao {
	pessoaId: string;
	inicio: string;
}

export const remuneracaoZerada: DadosRemuneracao = {
	salarioBruto: 0,
	bonus: 0,
	porcentagemTaxaAlimentacao: 0,
	porcentagemTaxaPassagem: 0,
	valorTicketAlimentacao: 0,
	clt: false
};

export function validarMesAno(mesAno: string) {
	if (typeof mesAno !== 'string' || !/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(mesAno)) {
		throw new Error('Informe um mês válido entre 2000 e 2100.');
	}
}

/** Copia apenas os campos de remuneração, sem aceitar id ou usuarioId do cliente. */
export function extrairRemuneracao(dados: DadosRemuneracao): DadosRemuneracao {
	return {
		salarioBruto: dados.salarioBruto,
		bonus: dados.bonus,
		porcentagemTaxaAlimentacao: dados.porcentagemTaxaAlimentacao,
		porcentagemTaxaPassagem: dados.porcentagemTaxaPassagem,
		valorTicketAlimentacao: dados.valorTicketAlimentacao,
		clt: dados.clt
	};
}

export function validarRemuneracao(dados: DadosRemuneracao) {
	if (!dados || typeof dados.clt !== 'boolean') throw new Error('Regime de trabalho inválido.');
	for (const [campo, valor] of Object.entries(extrairRemuneracao(dados))) {
		if (campo === 'clt') continue;
		if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0) {
			throw new Error(
				'Os valores de remuneração devem ser números maiores ou iguais a zero.'
			);
		}
		if (campo.startsWith('porcentagem') && valor > 1) {
			throw new Error('As taxas devem estar entre 0 e 1.');
		}
	}
}

export function obterRemuneracaoVigente<T extends MudancaRemuneracao>(
	historico: T[],
	pessoaId: string,
	mesAno: string
): T | undefined {
	return historico.reduce<T | undefined>((vigente, registro) => {
		if (registro.pessoaId !== pessoaId || registro.inicio > mesAno) return vigente;
		return !vigente || registro.inicio > vigente.inicio ? registro : vigente;
	}, undefined);
}

// Mantém as faixas usadas no cadastro existente; a mudança aqui é a vigência dos valores.
export function obterAliquotaInss(salarioBruto: number, clt: boolean): number {
	if (!clt || salarioBruto <= 0) return 0;
	if (salarioBruto <= 1518) return 0.075;
	if (salarioBruto <= 2793.88) return 0.09;
	if (salarioBruto <= 4190.83) return 0.12;
	return 0.14;
}
