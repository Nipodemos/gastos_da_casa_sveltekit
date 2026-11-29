import { remult } from 'remult';
import { browser } from '$app/environment';
import type { LayoutLoad } from './$types';

/**
 * Encaminha as requisições do Remult incluindo sempre os cookies da sessão.
 */
function buscarComCredenciais(
	event: Parameters<LayoutLoad>[0],
	input: RequestInfo | URL,
	init?: RequestInit
) {
	return event.fetch(input, {
		...init,
		credentials: 'include'
	});
}

/**
 * Configura o `fetch` usado pelo Remult no cliente.
 */
const carregarLayoutCliente: LayoutLoad = (event) => {
	// useFetch substitui o dataProvider. No SSR precisamos manter o banco do hook.
	if (browser) {
		remult.useFetch((input, init) => buscarComCredenciais(event, input, init));
	}
	return {};
};

export const load = carregarLayoutCliente;
