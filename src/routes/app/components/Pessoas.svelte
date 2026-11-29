<script lang="ts">
	import { remult } from 'remult';
	import { Pessoa } from '../../../shared/pessoa.model';
	import { RemuneracaoPessoa } from '$shared/remuneracao-pessoa.model';
	import {
		extrairRemuneracao,
		obterRemuneracaoVigente,
		remuneracaoZerada
	} from '$shared/remuneracao';
	import { PessoasController } from '../../../server/pessoas.controller';
	import { invalidateAll } from '$app/navigation';
	import { calcularValorInss } from '$lib/utils/inss';
	import { Accordion, createToaster } from '@skeletonlabs/skeleton-svelte';
	import type { PessoaCalculada } from '$lib/types';
	import { getContext } from 'svelte';

	/**
	 * Props do componente Pessoas.
	 * totalDespesas: O valor total das despesas (input do pai).
	 * averageContribution: A média de contribuição (bindable).
	 */
	let {
		totalDespesas,
		mesAnoSelecionado,
		pessoasIniciais = [],
		historicoInicial = [],
		averageContribution = $bindable(0),
		pessoasInfo = $bindable([]),
		receitaTotal = $bindable(0)
	}: {
		totalDespesas: number;
		mesAnoSelecionado: string;
		pessoasIniciais?: unknown[];
		historicoInicial?: unknown[];
		averageContribution?: number;
		pessoasInfo?: PessoaCalculada[];
		receitaTotal?: number;
	} = $props();

	// --- Estado ---

	/** Lista de pessoas cadastradas (hidratada do SSR e atualizável localmente) */
	let pessoas: Pessoa[] = $derived(remult.repo(Pessoa).fromJson(pessoasIniciais));
	let historico = $derived(remult.repo(RemuneracaoPessoa).fromJson(historicoInicial));

	/** Indica se os dados estão sendo carregados */
	let loading: boolean = $state(false);

	/** Gerenciador de Toasts do Skeleton */
	const toaster = getContext<ReturnType<typeof createToaster>>('toaster');

	// --- Estado dos Modais ---

	/** Controla a visibilidade do modal de pessoa */
	let showPessoaModal: boolean = $state(false);

	/** A pessoa sendo editada, ou null se for uma nova pessoa */
	let editingPessoa: Pessoa | null = $state(null);
	let inicioVigencia = $state('');
	let salvando = $state(false);
	let erroSalvar = $state('');
	let historicoDaPessoa = $derived(
		historico.filter((registro) => registro.pessoaId === editingPessoa?.id)
	);

	/** O formulário da pessoa */
	let pessoaForm: {
		nome: string;
		salarioBruto: number;
		bonus: number;
		porcentagemTaxaAlimentacao: number;
		porcentagemTaxaPassagem: number;
		valorTicketAlimentacao: number;
		clt: boolean;
	} = $state({
		nome: '',
		salarioBruto: 0,
		bonus: 0,
		porcentagemTaxaAlimentacao: 0,
		porcentagemTaxaPassagem: 0,
		valorTicketAlimentacao: 0,
		clt: true
	});

	// --- Estado Derivado (Cálculos) ---

	/** Calcula o total da receita (soma dos salários líquidos) */
	let totalReceita: number = $derived(pessoas.reduce((acc, p) => acc + p.salarioLiquido, 0));

	/**
	 * Calcula os valores individuais para cada pessoa com base no total de despesas.
	 * Inclui a porcentagem de contribuição, valor a pagar e sobra do salário.
	 */
	let pessoasCalculadas: Array<PessoaCalculada> = $derived(
		pessoas.map((p) => {
			// Proporção da renda total (para calcular quanto pagar)
			const proporcaoReceita = totalReceita > 0 ? p.salarioLiquido / totalReceita : 0;
			const valorAPagar = totalDespesas * proporcaoReceita;
			const sobraSalario = p.salarioLiquido - valorAPagar;
			// Porcentagem de contribuição: quanto do salário vai para despesas
			const porcentagemContribuicao =
				p.salarioLiquido > 0 ? valorAPagar / p.salarioLiquido : 0;

			return {
				...p,
				salarioLiquido: p.salarioLiquido,
				porcentagemContribuicao,
				valorAPagar,
				sobraSalario,
				proporcaoReceita
			};
		})
	);

	// --- Efeitos ---

	/**
	 * Efeito que calcula a média de contribuição e atualiza a prop `averageContribution`.
	 */
	$effect(() => {
		averageContribution = 0;
		if (pessoasCalculadas.length > 0) {
			averageContribution =
				pessoasCalculadas.reduce((acc, p) => acc + p.porcentagemContribuicao, 0) /
				pessoasCalculadas.length;
		}
		pessoasInfo = pessoasCalculadas;
		receitaTotal = totalReceita;
	});

	// --- Ações ---

	/**
	 * Abre o modal para adicionar uma nova pessoa.
	 */
	function abrirModalNovaPessoa() {
		editingPessoa = null;
		inicioVigencia = mesAnoSelecionado;
		erroSalvar = '';
		pessoaForm = {
			nome: '',
			salarioBruto: 0,
			bonus: 0,
			porcentagemTaxaAlimentacao: 0,
			porcentagemTaxaPassagem: 0,
			valorTicketAlimentacao: 0,
			clt: true
		};
		showPessoaModal = true;
	}

	/**
	 * Abre o modal para editar uma pessoa existente.
	 * @param {Pessoa} pessoa - A pessoa a ser editada.
	 */
	function abrirModalEditarPessoa(pessoa: Pessoa) {
		editingPessoa = pessoa;
		inicioVigencia = mesAnoSelecionado;
		erroSalvar = '';
		pessoaForm = {
			nome: pessoa.nome,
			salarioBruto: pessoa.salarioBruto,
			bonus: pessoa.bonus,
			porcentagemTaxaAlimentacao: pessoa.porcentagemTaxaAlimentacao,
			porcentagemTaxaPassagem: pessoa.porcentagemTaxaPassagem,
			valorTicketAlimentacao: pessoa.valorTicketAlimentacao,
			clt: pessoa.clt
		};
		showPessoaModal = true;
	}

	function carregarRemuneracaoDoInicio() {
		if (!editingPessoa || !inicioVigencia) return;
		const vigente = obterRemuneracaoVigente(historico, editingPessoa.id, inicioVigencia);
		pessoaForm = {
			nome: pessoaForm.nome,
			...extrairRemuneracao(vigente ?? remuneracaoZerada)
		};
		erroSalvar = '';
	}

	/**
	 * Salva a pessoa (nova ou editada) no banco de dados.
	 */
	async function salvarPessoa() {
		if (salvando) return;
		salvando = true;
		erroSalvar = '';
		try {
			const id = editingPessoa?.id ?? null;
			const inicio = inicioVigencia;
			const dados = { ...pessoaForm };
			const promise = (async () => {
				await PessoasController.salvarPessoa(id, dados.nome, inicio, dados);
				await invalidateAll();
				showPessoaModal = false;
			})();

			toaster.promise(promise, {
				loading: {
					description: 'Salvando pessoa...',
					meta: { icon: 'fa-solid fa-spinner fa-spin' }
				},
				success: {
					description: 'Pessoa salva com sucesso!',
					meta: { icon: 'fa-solid fa-check' }
				},
				error: {
					description: 'Erro ao salvar pessoa.',
					meta: { icon: 'fa-solid fa-exclamation' }
				}
			});

			await promise;
		} catch (error) {
			console.error('Erro ao salvar pessoa:', error);
			erroSalvar =
				error && typeof error === 'object' && 'message' in error
					? String(error.message)
					: 'Não foi possível salvar. Tente novamente.';
		} finally {
			salvando = false;
		}
	}

	/**
	 * Exclui uma pessoa após confirmação.
	 * @param {Pessoa} pessoa - A pessoa a ser excluída.
	 */
	async function excluirPessoa(pessoa: Pessoa) {
		if (!confirm('Tem certeza que deseja excluir esta pessoa e todo o seu histórico salarial?'))
			return;

		try {
			const promise = (async () => {
				await PessoasController.excluirPessoa(pessoa.id);
				await invalidateAll();
			})();

			toaster.promise(promise, {
				loading: {
					description: 'Excluindo pessoa...',
					meta: { icon: 'fa-solid fa-spinner fa-spin' }
				},
				success: {
					description: 'Pessoa excluída com sucesso!',
					meta: { icon: 'fa-solid fa-check' }
				},
				error: {
					description: 'Erro ao excluir pessoa.',
					meta: { icon: 'fa-solid fa-exclamation' }
				}
			});

			await promise;
		} catch (error) {
			console.error('Erro ao excluir pessoa:', error);
		}
	}

	/**
	 * Formata um valor numérico para moeda BRL.
	 * @param {number} value - O valor a ser formatado.
	 * @returns {string} O valor formatado (ex: R$ 1.234,56).
	 */
	function formatarMoeda(value: number): string {
		return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
	}

	function formatarMes(mesAno: string): string {
		const [ano, mes] = mesAno.split('-');
		return `${mes}/${ano}`;
	}

	/**
	 * Formata um valor numérico para porcentagem.
	 * @param {number} value - O valor a ser formatado.
	 * @returns {string} O valor formatado (ex: 10,00%).
	 */
	function formatarPercentual(value: number): string {
		return new Intl.NumberFormat('pt-BR', {
			style: 'percent',
			minimumFractionDigits: 2
		}).format(value);
	}
</script>

<div class="space-y-4">
	<div class="space-y-4 card border preset-outlined-surface-200-800 border-surface-200-800 p-4">
		<div class="flex items-center justify-between">
			<h3 class="h3">Pessoas e Salários</h3>
			<button class="btn preset-filled-primary-200-800" onclick={abrirModalNovaPessoa}>
				<i class="fa-solid fa-plus mr-2"></i> Adicionar Pessoa
			</button>
		</div>
		<p class="text-sm text-surface-600-400">
			Remuneração vigente em {formatarMes(mesAnoSelecionado)}.
		</p>

		<div class="space-y-4">
			{#if loading}
				<div class="p-4 text-center">Carregando...</div>
			{:else if pessoasCalculadas.length === 0}
				<div class="p-4 text-center">Nenhuma pessoa cadastrada.</div>
			{:else}
				<Accordion multiple class="space-y-4">
					{#each pessoasCalculadas as pessoa (pessoa.id)}
						<Accordion.Item value={pessoa.id}>
							<div
								class="space-y-4 card border border-surface-200-800 preset-filled-surface-200-800 p-4 transition-shadow hover:shadow-md"
							>
								<div
									class="flex items-center justify-between border-b border-surface-200-800 pb-2"
								>
									<h4 class="h4 font-bold">{pessoa.nome}</h4>
									<div class="flex gap-2">
										<Accordion.ItemTrigger
											class="group btn-icon btn-icon-sm preset-filled-surface-500"
											title="Ver Detalhes"
											aria-label="Detalhes"
										>
											<i
												class="fa-solid fa-chevron-down transition-transform duration-200 group-data-[state=open]:rotate-180"
											></i>
										</Accordion.ItemTrigger>
										<button
											class="btn-icon btn-icon-sm preset-filled-primary-500"
											title="Editar"
											aria-label="Editar"
											onclick={() => abrirModalEditarPessoa(pessoa)}
										>
											<i class="fa-solid fa-pen"></i>
										</button>
										<button
											class="btn-icon btn-icon-sm preset-filled-error-500"
											title="Excluir"
											aria-label="Excluir"
											onclick={() => excluirPessoa(pessoa)}
										>
											<i class="fa-solid fa-trash"></i>
										</button>
									</div>
								</div>

								<div class="space-y-2 text-sm">
									<div class="flex justify-between">
										<span class="text-surface-800-200">Salário Líquido:</span>
										<span class="font-bold text-success-700-300">
											{formatarMoeda(pessoa.salarioLiquido)}
										</span>
									</div>
									<div class="flex justify-between">
										<span class="text-surface-800-200">Valor a pagar:</span>
										<span class="font-bold text-error-700-300">
											{formatarMoeda(pessoa.valorAPagar)}
										</span>
									</div>
									<div class="flex justify-between">
										<span class="text-surface-800-200">Sobra do Salário:</span>
										<span class="font-bold text-success-700-300">
											{formatarMoeda(pessoa.sobraSalario)}
										</span>
									</div>
									<div class="flex items-center justify-between">
										<span class="text-surface-800-200">Proporção da Renda:</span
										>
										<span class="badge preset-filled-surface-700-300">
											{formatarPercentual(pessoa.proporcaoReceita)}
										</span>
									</div>
								</div>

								<Accordion.ItemContent>
									<div
										class="border-t border-surface-200-800 text-sm text-surface-700-300"
									>
										<h5 class="h5 font-bold">Detalhes do Cálculo</h5>
										<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
											<div class="flex justify-between">
												<span>Salário Bruto:</span>
												<span class="font-medium"
													>{formatarMoeda(pessoa.salarioBruto)}</span
												>
											</div>
											<div class="flex justify-between">
												<span>Bônus:</span>
												<span class="font-medium"
													>{formatarMoeda(pessoa.bonus)}</span
												>
											</div>
											<div class="flex justify-between">
												<span
													>INSS ({formatarPercentual(
														pessoa.porcentagemTaxaInss
													)}):</span
												>
												<span class="font-medium text-error-600-400">
													- {formatarMoeda(
														calcularValorInss(
															pessoa.salarioBruto,
															pessoa.clt
														)
													)}
												</span>
											</div>
											<div class="flex justify-between">
												<span
													>Alimentação ({formatarPercentual(
														pessoa.porcentagemTaxaAlimentacao
													)}):</span
												>
												<span class="font-medium text-error-600-400">
													- {formatarMoeda(
														pessoa.salarioBruto *
															pessoa.porcentagemTaxaAlimentacao
													)}
												</span>
											</div>
											<div class="flex justify-between">
												<span
													>Passagem ({formatarPercentual(
														pessoa.porcentagemTaxaPassagem
													)}):</span
												>
												<span class="font-medium text-error-600-400">
													- {formatarMoeda(
														pessoa.salarioBruto *
															pessoa.porcentagemTaxaPassagem
													)}
												</span>
											</div>
											<div class="flex justify-between">
												<span>Ticket Alimentação:</span>
												<span class="font-medium"
													>{formatarMoeda(
														pessoa.valorTicketAlimentacao
													)}</span
												>
											</div>
											<div class="flex justify-between">
												<span>Regime:</span>
												<span class="font-medium"
													>{pessoa.clt ? 'CLT' : 'Outro'}</span
												>
											</div>
										</div>
									</div>
								</Accordion.ItemContent>
							</div>
						</Accordion.Item>
					{/each}
				</Accordion>
			{/if}
		</div>
	</div>
</div>

<!-- Pessoa Modal -->
{#if showPessoaModal}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
		<div
			class="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto card preset-filled-surface-100-900 p-6"
		>
			<h3 class="h3">{editingPessoa ? 'Editar Pessoa' : 'Nova Pessoa'}</h3>
			<form
				class="space-y-4"
				onsubmit={(e) => {
					e.preventDefault();
					salvarPessoa();
				}}
			>
				<fieldset class="space-y-4" disabled={salvando}>
					<label class="label">
						<span>Nome</span>
						<input class="input" type="text" bind:value={pessoaForm.nome} required />
					</label>
					<label class="label">
						<span>Válido a partir de</span>
						<input
							class="input"
							type="month"
							min="2000-01"
							max="2100-12"
							bind:value={inicioVigencia}
							onchange={(event) => {
								inicioVigencia = event.currentTarget.value;
								carregarRemuneracaoDoInicio();
							}}
							required
						/>
					</label>
					<p class="text-sm text-surface-600-400">
						Salário, bônus, benefícios e descontos valerão a partir desse mês até a
						próxima mudança cadastrada. Meses anteriores serão preservados. Você pode
						agendar meses futuros. Ao trocar o mês, os valores vigentes nele são
						carregados no formulário.
					</p>
					{#if historicoDaPessoa.length > 0}
						<details class="space-y-2 text-sm">
							<summary class="cursor-pointer font-medium"
								>Mudanças cadastradas ({historicoDaPessoa.length})</summary
							>
							<p>
								Selecione uma mudança para corrigir seus valores. Salvar no mesmo
								mês substitui essa mudança.
							</p>
							<ul class="space-y-2">
								{#each historicoDaPessoa as registro (registro.id)}
									<li>
										<button
											type="button"
											class="btn w-full justify-between preset-outlined-surface-700-300"
											onclick={() => {
												inicioVigencia = registro.inicio;
												carregarRemuneracaoDoInicio();
											}}
										>
											<span
												>{registro.inicio === '2000-01'
													? 'Valores iniciais'
													: formatarMes(registro.inicio)}</span
											>
											<span>{formatarMoeda(registro.salarioBruto)}</span>
										</button>
									</li>
								{/each}
							</ul>
						</details>
					{/if}
					<label class="label">
						<span>Salário Bruto (R$)</span>
						<input
							class="input"
							type="number"
							step="0.01"
							min="0"
							bind:value={pessoaForm.salarioBruto}
							required
						/>
					</label>
					<label class="label">
						<span>Bônus (R$)</span>
						<input
							class="input"
							type="number"
							step="0.01"
							bind:value={pessoaForm.bonus}
						/>
					</label>
					<label class="label">
						<span>Taxa Alimentação (%)</span>
						<input
							class="input"
							type="number"
							step="0.01"
							max="1"
							bind:value={pessoaForm.porcentagemTaxaAlimentacao}
						/>
						<span class="text-xs text-surface-700-300">Ex: 0.1 para 10%</span>
					</label>
					<label class="label">
						<span>Taxa Passagem (%)</span>
						<input
							class="input"
							type="number"
							step="0.01"
							max="1"
							bind:value={pessoaForm.porcentagemTaxaPassagem}
						/>
						<span class="text-xs text-surface-700-300">Ex: 0.06 para 6%</span>
					</label>
					<label class="label">
						<span>Valor Ticket Alimentação (R$)</span>
						<input
							class="input"
							type="number"
							step="0.01"
							bind:value={pessoaForm.valorTicketAlimentacao}
						/>
					</label>
					<label class="flex items-center space-x-2">
						<input class="checkbox" type="checkbox" bind:checked={pessoaForm.clt} />
						<span>CLT (Calcula INSS automaticamente)</span>
					</label>
					{#if erroSalvar}<p role="alert" class="text-error-600-400">{erroSalvar}</p>{/if}
					<div class="flex justify-end gap-2">
						<button
							type="button"
							class="btn preset-outlined-surface-700-300"
							onclick={() => (showPessoaModal = false)}>Cancelar</button
						>
						<button type="submit" class="btn preset-filled-primary-700-300"
							>{salvando ? 'Salvando...' : 'Salvar'}</button
						>
					</div>
				</fieldset>
			</form>
		</div>
	</div>
{/if}
