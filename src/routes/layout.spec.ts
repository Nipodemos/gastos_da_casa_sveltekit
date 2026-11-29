import { expect, it } from 'vitest';
import { InMemoryDataProvider, remult } from 'remult';
import { load } from './+layout';

it('preserva o provedor do servidor ao carregar o layout durante SSR', async () => {
	const provider = new InMemoryDataProvider();
	remult.dataProvider = provider;
	await load({ fetch: globalThis.fetch } as unknown as Parameters<typeof load>[0]);
	expect(remult.dataProvider).toBe(provider);
});
