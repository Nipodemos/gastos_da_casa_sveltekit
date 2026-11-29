import { Allow, Entity, Fields, Validators } from 'remult';
import { aplicarOpcoesDeEntidadeDoUsuario } from './entidade-do-usuario';
import { validarMesAno, validarRemuneracao } from './remuneracao';

@Entity<RemuneracaoPessoa>('remuneracoesPessoas', (options) => {
	aplicarOpcoesDeEntidadeDoUsuario(options, (registro) => {
		validarMesAno(registro.inicio);
		validarRemuneracao(registro);
	});
	options.allowApiRead = Allow.authenticated;
	options.allowApiInsert = false;
	options.allowApiUpdate = false;
	options.allowApiDelete = false;
})
export class RemuneracaoPessoa {
	@Fields.string()
	id: string = '';

	@Fields.string({ required: true, allowApiUpdate: false })
	pessoaId: string = '';

	@Fields.string({ required: true })
	inicio: string = '';

	@Fields.number({ required: true, validate: Validators.min(0) })
	salarioBruto: number = 0;

	@Fields.number({ required: true, validate: Validators.min(0) })
	bonus: number = 0;

	@Fields.number({ required: true, validate: [Validators.min(0), Validators.max(1)] })
	porcentagemTaxaAlimentacao: number = 0;

	@Fields.number({ required: true, validate: [Validators.min(0), Validators.max(1)] })
	porcentagemTaxaPassagem: number = 0;

	@Fields.number({ required: true, validate: Validators.min(0) })
	valorTicketAlimentacao: number = 0;

	@Fields.boolean()
	clt: boolean = false;

	@Fields.string({ includeInApi: false, allowApiUpdate: false })
	usuarioId: string = '';

	@Fields.createdAt()
	createdAt?: Date;

	@Fields.updatedAt()
	updatedAt?: Date;
}
