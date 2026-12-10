<template>
  <UCard>
    <template #header>
      <h1 class="text-xl font-semibold">高级搜索</h1>
    </template>

    <form class="space-y-6" @submit.prevent="submit">
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,1fr)_auto_auto_auto] lg:items-end">
        <UFormField label="关键词" class="sm:col-span-2 lg:col-span-1">
          <UInput v-model="keyword" icon="lucide:search" class="w-full" />
        </UFormField>
        <UFormField label="卡牌语言">
          <USelect v-model="language" :items="languageOptions" class="w-full" />
        </UFormField>
        <UFormField label="搜索范围">
          <USelect v-model="field" :items="fieldOptions" class="w-full" />
        </UFormField>
        <UButton
          type="submit"
          icon="lucide:search"
          class="justify-center bg-yugioh-300 text-yugioh-900 hover:bg-yugioh-200 active:bg-yugioh-200"
          label="搜索"
        />
      </div>

      <section class="space-y-3 border-t border-default pt-5" aria-labelledby="card-kind-label">
        <h2 id="card-kind-label" class="text-sm font-semibold">卡种</h2>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-for="kind in cardKinds"
            :key="kind.value"
            :icon="kind.icon"
            :label="kind.label"
            :color="cardKind === kind.value ? 'primary' : 'neutral'"
            :variant="cardKind === kind.value ? 'soft' : 'outline'"
            :aria-pressed="cardKind === kind.value"
            @click="setCardKind(kind.value)"
          />
        </div>
      </section>

      <section class="space-y-3 rounded-lg border border-default bg-elevated/40 px-4 py-3" aria-labelledby="selected-filters-label">
        <header class="flex items-center justify-between gap-2">
          <h2 id="selected-filters-label" class="text-sm font-semibold">已选条件</h2>
          <UButton icon="lucide:rotate-ccw" color="neutral" variant="ghost" size="sm" label="重置筛选" @click="resetAll" />
        </header>
        <div v-if="selectedCount > 0" class="flex flex-wrap gap-2">
          <template v-for="group in selectedGroups" :key="group.id">
            <UButton
              v-for="chip in group.chips"
              :key="chip.value"
              size="xs"
              variant="soft"
              trailing-icon="lucide:x"
              :label="`${group.label}：${chip.label}`"
              :aria-label="`移除${group.label}：${chip.label}`"
              @click="toggle(group.id, chip.value)"
            />
          </template>
          <UButton
            v-for="chip in linkArrowChips"
            :key="chip.value"
            size="xs"
            variant="soft"
            trailing-icon="lucide:x"
            :label="`连接箭头：${chip.label}`"
            :aria-label="`移除连接箭头：${chip.label}`"
            @click="toggleLinkArrow(chip.value)"
          />
          <UButton
            v-for="chip in statChips"
            :key="chip.key"
            size="xs"
            variant="soft"
            trailing-icon="lucide:x"
            :label="chip.label"
            :aria-label="`移除${chip.label}`"
            @click="clearStat(chip.key)"
          />
        </div>
        <p v-else class="text-sm text-muted">还没有选择条件。</p>
      </section>

      <div class="grid items-start gap-4 lg:grid-cols-2">
        <UCard
          v-for="section in visibleSections"
          :key="section.id"
          variant="outline"
          :class="{ 'lg:col-span-2': section.wide }"
        >
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">{{ section.label }}</h2>
              <UButton
                icon="lucide:rotate-ccw"
                color="neutral"
                variant="ghost"
                size="xs"
                :aria-label="`清除${section.label}`"
                @click="clearSection(section.id)"
              />
            </div>
          </template>

          <div v-if="section.variant === 'linkArrows'" class="mb-3 text-sm text-muted">连接值</div>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-for="option in section.options"
              :key="option.value"
              :color="isSelected(section.id, option.value) ? 'primary' : 'neutral'"
              :variant="isSelected(section.id, option.value) ? 'soft' : 'outline'"
              :aria-pressed="isSelected(section.id, option.value)"
              size="sm"
              @click="toggle(section.id, option.value)"
            >
              <template v-if="option.icon" #leading>
                <img :src="option.icon" alt="" class="size-4 object-contain">
              </template>
              {{ option.label }}
            </UButton>
          </div>

          <template v-if="section.variant === 'linkArrows'">
            <p class="mb-2 mt-4 text-sm text-muted">连接箭头</p>
            <div
              role="group"
              aria-label="连接箭头方向"
              class="grid w-fit grid-cols-[repeat(3,2.25rem)] grid-rows-[repeat(3,2.25rem)] gap-1 [grid-template-areas:'leftUp_up_rightUp'_'left_center_right'_'leftDown_down_rightDown']"
            >
              <UButton
                v-for="arrow in linkArrows"
                :key="arrow.value"
                :color="isLinkArrowSelected(arrow.value) ? 'primary' : 'neutral'"
                :variant="isLinkArrowSelected(arrow.value) ? 'soft' : 'outline'"
                :aria-label="arrow.name"
                :aria-pressed="isLinkArrowSelected(arrow.value)"
                :label="arrow.label"
                :style="{ gridArea: arrow.area }"
                class="justify-center"
                @click="toggleLinkArrow(arrow.value)"
              />
            </div>
          </template>
        </UCard>

        <UCard v-if="showMonsterStats" variant="outline" class="lg:col-span-2">
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">攻击力 / 守备力</h2>
              <UButton icon="lucide:rotate-ccw" color="neutral" variant="ghost" size="xs" aria-label="清除数值条件" @click="clearStats" />
            </div>
          </template>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <UFormField label="攻击下限"><UInput v-model="attackMin" inputmode="numeric" class="w-full" /></UFormField>
            <UFormField label="攻击上限"><UInput v-model="attackMax" inputmode="numeric" class="w-full" /></UFormField>
            <UFormField label="守备下限"><UInput v-model="defenseMin" inputmode="numeric" class="w-full" /></UFormField>
            <UFormField label="守备上限"><UInput v-model="defenseMax" inputmode="numeric" class="w-full" /></UFormField>
          </div>
        </UCard>
      </div>
    </form>
  </UCard>
</template>

<script setup lang="ts">
// Lists card kinds available as a search filter.
type CardKind = 'all' | 'monster' | 'spell' | 'trap';

// Represents one selectable value in a filter group.
type FilterOption = {
  label: string;
  value: string;
  icon?: string;
};

// Groups related options by the card kinds they apply to.
type FilterSection = {
  id: string;
  label: string;
  kinds: CardKind[];
  options: FilterOption[];
  wide?: boolean;
  variant?: 'linkArrows';
};

// Associates a direction with its label and grid position.
type LinkArrow = {
  label: string;
  name: string;
  value: string;
  area: string;
};

definePageMeta({ layout: 'main', title: '高级搜索' });

const router = useRouter();

const languageOptions = [
  { label: '简体中文', value: 'zhs' },
  { label: 'English', value: 'en' },
  { label: '日本語', value: 'ja' },
];
const fieldOptions = [
  { label: '卡名', value: 'name' },
  { label: '效果文本', value: 'card_text' },
  { label: '灵摆效果', value: 'pendulum_text' },
  { label: '卡牌编号', value: 'number' },
];

const keyword = ref('');
const language = ref('zhs');
const field = ref('name');
const cardKind = ref<CardKind>('all');
const attackMin = ref('');
const attackMax = ref('');
const defenseMin = ref('');
const defenseMax = ref('');
const selected = reactive<Record<string, string[]>>({});
const selectedLinkArrows = ref<string[]>([]);

const linkArrows: LinkArrow[] = [
  { label: '↖', name: '左上', value: 'left-up', area: 'leftUp' },
  { label: '↑', name: '上', value: 'up', area: 'up' },
  { label: '↗', name: '右上', value: 'right-up', area: 'rightUp' },
  { label: '←', name: '左', value: 'left', area: 'left' },
  { label: '→', name: '右', value: 'right', area: 'right' },
  { label: '↙', name: '左下', value: 'left-down', area: 'leftDown' },
  { label: '↓', name: '下', value: 'down', area: 'down' },
  { label: '↘', name: '右下', value: 'right-down', area: 'rightDown' },
];

const cardKinds: Array<{ label: string; value: CardKind; icon: string }> = [
  { label: '全部卡', value: 'all', icon: 'lucide:sparkles' },
  { label: '怪兽卡', value: 'monster', icon: 'lucide:swords' },
  { label: '魔法卡', value: 'spell', icon: 'lucide:wand-sparkles' },
  { label: '陷阱卡', value: 'trap', icon: 'lucide:shield-alert' },
];

const sections: FilterSection[] = [
  {
    id: 'attribute',
    label: '属性',
    kinds: ['all', 'monster'],
    wide: true,
    options: [
      { label: '暗属性', value: 'dark', icon: '/yugioh-icons/attribute-dark-jp.png' },
      { label: '光属性', value: 'light', icon: '/yugioh-icons/attribute-light-jp.png' },
      { label: '地属性', value: 'earth', icon: '/yugioh-icons/attribute-earth-jp.png' },
      { label: '水属性', value: 'water', icon: '/yugioh-icons/attribute-water-jp.png' },
      { label: '炎属性', value: 'fire', icon: '/yugioh-icons/attribute-fire-jp.png' },
      { label: '风属性', value: 'wind', icon: '/yugioh-icons/attribute-wind-jp.png' },
      { label: '神属性', value: 'divine', icon: '/yugioh-icons/attribute-divine-jp.png' },
    ],
  },
  {
    id: 'race',
    label: '种族',
    kinds: ['all', 'monster'],
    wide: true,
    options: [
      '魔法师族',
      '龙族',
      '不死族',
      '战士族',
      '兽战士族',
      '兽族',
      '鸟兽族',
      '恶魔族',
      '天使族',
      '昆虫族',
      '恐龙族',
      '爬虫类族',
      '鱼族',
      '海龙族',
      '水族',
      '炎族',
      '雷族',
      '岩石族',
      '植物族',
      '机械族',
      '念动力族',
      '幻神兽族',
      '创造神族',
      '幻龙族',
      '电子界族',
      '幻想魔族',
    ].map(label => ({ label, value: label })),
  },
  {
    id: 'monsterType',
    label: '怪兽项目',
    kinds: ['all', 'monster'],
    wide: true,
    options: [
      '通常',
      '效果',
      '仪式',
      '融合',
      '同调',
      '超量',
      '卡通',
      '灵魂',
      '联合',
      '二重',
      '调整',
      '反转',
      '灵摆',
      '特殊召唤',
      '连接',
    ].map(label => ({ label, value: label })),
  },
  {
    id: 'level',
    label: '等级 / 阶级',
    kinds: ['all', 'monster'],
    options: numberOptions(1, 13),
  },
  {
    id: 'scale',
    label: '灵摆刻度',
    kinds: ['all', 'monster'],
    options: numberOptions(0, 13),
  },
  {
    id: 'link',
    label: '连接属性',
    kinds: ['all', 'monster'],
    variant: 'linkArrows',
    options: numberOptions(1, 6),
  },
  {
    id: 'spellType',
    label: '魔法卡标记',
    kinds: ['all', 'spell'],
    options: [
      { label: '通常', value: 'normal' },
      { label: '速攻', value: 'quick_play', icon: '/yugioh-icons/icon-quick-play.png' },
      { label: '永续', value: 'continuous', icon: '/yugioh-icons/icon-continuous.png' },
      { label: '装备', value: 'equip', icon: '/yugioh-icons/icon-equip.png' },
      { label: '场地', value: 'field', icon: '/yugioh-icons/icon-field.png' },
      { label: '仪式', value: 'ritual', icon: '/yugioh-icons/icon-ritual.png' },
    ],
  },
  {
    id: 'trapType',
    label: '陷阱卡标记',
    kinds: ['all', 'trap'],
    options: [
      { label: '通常', value: 'normal' },
      { label: '永续', value: 'continuous', icon: '/yugioh-icons/icon-continuous.png' },
      { label: '反击', value: 'counter', icon: '/yugioh-icons/icon-counter.png' },
    ],
  },
];

const visibleSections = computed(() =>
  sections.filter(section => section.kinds.includes(cardKind.value)),
);

const showMonsterStats = computed(() =>
  cardKind.value === 'all' || cardKind.value === 'monster',
);

const selectedGroups = computed(() =>
  sections
    .map(section => ({
      id: section.id,
      label: section.label,
      chips: (selected[section.id] ?? []).map(value => ({
        value,
        label: section.options.find(option => option.value === value)?.label ?? value,
      })),
    }))
    .filter(group => group.chips.length > 0),
);

const statChips = computed(() => {
  const stats = [
    { key: 'attackMin', label: '攻击下限', value: attackMin.value.trim() },
    { key: 'attackMax', label: '攻击上限', value: attackMax.value.trim() },
    { key: 'defenseMin', label: '守备下限', value: defenseMin.value.trim() },
    { key: 'defenseMax', label: '守备上限', value: defenseMax.value.trim() },
  ];

  return stats
    .filter(stat => stat.value !== '')
    .map(stat => ({
      key: stat.key,
      label: `${stat.label}: ${stat.value}`,
    }));
});

const linkArrowChips = computed(() =>
  selectedLinkArrows.value.map(value => ({
    value,
    label: linkArrows.find(arrow => arrow.value === value)?.name ?? value,
  })),
);

const selectedCount = computed(() =>
  selectedGroups.value.reduce((sum, group) => sum + group.chips.length, 0)
  + linkArrowChips.value.length
  + statChips.value.length,
);

// Builds inclusive integer choices for a filter.
function numberOptions(from: number, to: number): FilterOption[] {
  return Array.from({ length: to - from + 1 }, (_, index) => {
    const value = String(from + index);
    return { label: value, value };
  });
}

// Sets the card kind that controls which filter groups appear.
function setCardKind(value: CardKind) {
  cardKind.value = value;
}

// Checks whether a value is selected in its group.
function isSelected(section: string, value: string) {
  return selected[section]?.includes(value) ?? false;
}

// Adds or removes one value in a filter group.
function toggle(section: string, value: string) {
  const values = selected[section] ?? [];
  const index = values.indexOf(value);

  selected[section] = index >= 0
    ? values.filter(item => item !== value)
    : [...values, value];
}

// Clears a group and its arrows when it represents Link Monsters.
function clearSection(section: string) {
  selected[section] = [];

  if (section === 'link') {
    selectedLinkArrows.value = [];
  }
}

// Clears all attack and defense bounds.
function clearStats() {
  attackMin.value = '';
  attackMax.value = '';
  defenseMin.value = '';
  defenseMax.value = '';
}

// Checks whether a direction is selected.
function isLinkArrowSelected(value: string) {
  return selectedLinkArrows.value.includes(value);
}

// Adds or removes a Link Arrow direction.
function toggleLinkArrow(value: string) {
  selectedLinkArrows.value = isLinkArrowSelected(value)
    ? selectedLinkArrows.value.filter(item => item !== value)
    : [...selectedLinkArrows.value, value];
}

// Clears one named attack or defense bound.
function clearStat(key: string) {
  if (key === 'attackMin') {
    attackMin.value = '';
  }

  if (key === 'attackMax') {
    attackMax.value = '';
  }

  if (key === 'defenseMin') {
    defenseMin.value = '';
  }

  if (key === 'defenseMax') {
    defenseMax.value = '';
  }
}

// Resets the card kind and its filters while keeping the text search.
function resetAll() {
  for (const section of Object.keys(selected)) {
    selected[section] = [];
  }

  clearStats();
  cardKind.value = 'all';
  selectedLinkArrows.value = [];
}

const queryText = computed(() => {
  const parts = [
    keyword.value.trim(),
    cardKind.value !== 'all' ? `kind:${cardKind.value}` : '',
    `lang:${language.value}`,
    `field:${field.value}`,
    ...Object.entries(selected).flatMap(([section, values]) =>
      values.map(value => `${section}:${value}`),
    ),
    attackMin.value.trim() ? `atk>=${attackMin.value.trim()}` : '',
    attackMax.value.trim() ? `atk<=${attackMax.value.trim()}` : '',
    defenseMin.value.trim() ? `def>=${defenseMin.value.trim()}` : '',
    defenseMax.value.trim() ? `def<=${defenseMax.value.trim()}` : '',
    ...selectedLinkArrows.value.map(value => `linkArrow:${value}`),
  ];

  return parts.filter(Boolean).join(' ');
});

// Opens the results page with the chosen keyword and filters.
async function submit() {
  await router.push({
    path: '/search',
    query: { q: queryText.value },
  });
}
</script>
