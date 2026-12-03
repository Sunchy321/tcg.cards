<template>
  <div
    role="radiogroup"
    :aria-label="$t('hearthstone.card.variant-label')"
    class="flex justify-center gap-1"
  >
    <label
      v-for="option in options"
      :key="option.value"
      :title="option.label"
      class="relative min-w-0 max-w-11 flex-1 cursor-pointer"
    >
      <input
        v-model="variant"
        type="radio"
        :name="groupName"
        :value="option.value"
        class="peer sr-only"
      >
      <span class="flex h-10 items-center justify-center rounded-md border border-transparent hover:bg-(--color-hs-surface-panel) peer-checked:border-(--color-hs-surface-border) peer-checked:bg-(--color-hs-surface-muted) peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          class="size-6"
          :class="icons[option.value].color"
        >
          <path fill-rule="evenodd" :d="cardFrame + icons[option.value].mark" />
        </svg>
        <span class="sr-only">{{ option.label }}</span>
      </span>
    </label>
  </div>
</template>

<script setup lang="ts">
import type { CardImageOption } from '@tcg-cards/ui/app/utils/card-image';

defineProps<{ options: readonly { value: CardImageOption, label: string }[] }>();
const variant = defineModel<CardImageOption>({ required: true });
const groupName = useId();

const cardFrame = 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z';
const icons = {
  normal: {
    color: 'text-[#505d6e] dark:text-[#b3c1d2]',
    mark:  'M8.5 8h7v2.5h-7zM8.5 13h4.5v2.5H8.5z',
  },
  golden: {
    color: 'text-[#875500] dark:text-[#f5c555]',
    mark:  'M12 6.6l1.5 3.9 3.9 1.5-3.9 1.5-1.5 3.9-1.5-3.9L6.6 12l3.9-1.5z',
  },
  diamond: {
    color: 'text-[#14677c] dark:text-[#72d9f1]',
    mark:  'M9.3 8h5.4l2.1 3.3L12 17l-4.8-5.7z',
  },
  signature: {
    color: 'text-[#7f3e88] dark:text-[#e4a7ed]',
    mark:  'M7.6 15.6l3.3-4.2 2.2 2.3 1.4-1.4 1.9 3.3zM15.25 7.5a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5z',
  },
  battlegrounds: {
    color: 'text-[#983f2d] dark:text-[#ff9f87]',
    mark:  'M9 7.5h6l2 4H7zM9 13.5h6V17h-2v-2h-2v2H9z',
  },
} satisfies Record<CardImageOption, { color: string, mark: string }>;
</script>
