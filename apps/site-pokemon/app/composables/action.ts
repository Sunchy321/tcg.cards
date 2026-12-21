export const getPokemonActionMeta = () => {
  const random = {
    id:   'random',
    icon: 'lucide:shuffle',
  };

  return { random };
};

export const usePokemonActions = () => {
  const meta = getPokemonActionMeta();

  const { $orpc } = useNuxtApp();

  const random = {
    ...meta.random,
    handler: async () => {
      const cardId = await $orpc.pokemon.card.random();

      await navigateTo(`/card/${cardId}`);
    },
  };

  return { random };
};
