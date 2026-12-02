<template>
  <UModal
    :open="open"
    title="管理卡牌名单"
    description="查看或管理炉石可用性规则可使用的卡牌名单。"
    class="sm:max-w-4xl"
    :dismissible="!dirty && !saving"
    @update:open="requestOpenChange"
  >
    <template #body>
      <div class="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
        <aside class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-medium">名单</h2>
            <UButton label="新增" icon="i-lucide-plus" size="xs" color="neutral" variant="soft" :disabled="saving" @click="addPool" />
          </div>
          <div class="max-h-[55vh] space-y-1 overflow-y-auto rounded-lg border border-default p-1">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors"
              :class="trinketPoolSelected ? 'bg-primary/10 text-highlighted' : 'text-muted hover:bg-elevated hover:text-default'"
              @click="selectedKey = battlegroundsTrinketPool.id"
            >
              <span class="min-w-0 truncate">{{ battlegroundsTrinketPool.name }}</span>
              <span v-if="trinketMembers" class="shrink-0 text-xs text-dimmed">{{ trinketMembers.length }}</span>
            </button>
            <button
              v-for="pool in draftPools"
              :key="pool.key"
              type="button"
              class="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors"
              :class="selectedKey === pool.key ? 'bg-primary/10 text-highlighted' : 'text-muted hover:bg-elevated hover:text-default'"
              @click="selectedKey = pool.key"
            >
              <span class="min-w-0 truncate">{{ pool.name.trim() || '未命名名单' }}</span>
              <span class="shrink-0 text-xs text-dimmed">{{ pool.cardIds.length }}</span>
            </button>
          </div>
        </aside>

        <section v-if="trinketPoolSelected" class="min-w-0 space-y-3 rounded-lg border border-default p-4">
          <h2 class="font-medium">{{ battlegroundsTrinketPool.name }}</h2>
          <p class="text-xs text-muted">成员随已导入的最新补丁更新。</p>
          <UAlert v-if="trinketMembersError" color="error" variant="soft" title="无法读取当前饰品池" />
          <p v-else-if="trinketMembers === null" role="status" class="text-sm text-muted">正在读取饰品…</p>
          <p v-else-if="trinketMembers.length === 0" class="text-sm text-muted">当前名单为空。</p>
          <ul v-else class="max-h-[46vh] divide-y divide-default overflow-y-auto rounded-lg border border-default">
            <li v-for="card in trinketMembers" :key="card.cardId" class="px-3 py-2 text-sm">
              {{ card.name }}
            </li>
          </ul>
        </section>

        <section v-else-if="currentPool" class="min-w-0 space-y-4 rounded-lg border border-default p-4">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 class="font-medium">名单内容</h2>
              <p class="mt-1 text-xs text-muted">成员变化会在保存后用于规则判断。</p>
            </div>
            <UButton
              v-if="currentPool.id"
              label="删除名单"
              icon="i-lucide-trash-2"
              color="error"
              variant="ghost"
              size="xs"
              :disabled="saving"
              @click="deleteTarget = currentPool.id"
            />
          </div>

          <UFormField label="名称" required>
            <UInput v-model="currentPool.name" placeholder="例如：战棋英雄" class="w-full" :disabled="saving" />
          </UFormField>

          <UFormField :label="`成员卡牌（${currentPool.cardIds.length}）`">
            <CardSearchSelect
              v-model="currentMembers"
              multiple
              placeholder="搜索并选择卡牌"
              :search="search"
              :resolve="resolve"
            />
          </UFormField>

          <div
            v-if="deleteTarget === currentPool.id"
            role="alert"
            class="space-y-3 rounded-lg border border-warning/40 bg-warning/5 p-3"
          >
            <div class="flex gap-2 text-sm">
              <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0 text-warning" />
              <p>
                <template v-if="currentReferenceCount > 0">有 {{ currentReferenceCount }} 条规则使用此名单。删除后，这些规则会提示名单不存在，需要修复后才能保存或计算。</template>
                <template v-else>删除后，此名单及其成员将被移除。</template>
                <template v-if="currentPoolDirty">当前名单有未保存修改，删除会一并放弃这些修改。</template>
                仍要删除吗？
              </p>
            </div>
            <div class="flex justify-end gap-2">
              <UButton label="保留名单" color="neutral" variant="ghost" size="xs" :disabled="saving" @click="deleteTarget = null" />
              <UButton label="删除名单" color="error" size="xs" :loading="saving" @click="deletePool" />
            </div>
          </div>
        </section>

        <div v-else class="flex min-h-48 items-center justify-center rounded-lg border border-dashed border-default p-6 text-center text-sm text-muted">
          选择名单，或新增一份名单。
        </div>
      </div>

      <UAlert v-if="error" class="mt-4" color="error" variant="soft" title="名单未能保存" :description="error" />
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-3">
        <span class="text-xs text-muted">{{ draftPools.length + 1 }} 份名单<span v-if="dirty"> · 有未保存修改</span></span>
        <div class="flex gap-2">
          <UButton label="关闭" color="neutral" variant="ghost" :disabled="saving" @click="requestOpenChange(false)" />
          <UButton label="保存修改" icon="i-lucide-save" :loading="saving" :disabled="saving || !dirty" @click="handleSaveChanges" />
        </div>
      </div>
    </template>
  </UModal>

  <UModal v-model:open="unsavedOpen" title="名单有未保存修改" class="sm:max-w-md" :dismissible="!saving">
    <template #body>
      <p class="text-sm text-muted">保存这些修改后再关闭，或放弃本次修改。</p>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton label="继续编辑" color="neutral" variant="ghost" :disabled="saving" @click="unsavedOpen = false" />
        <UButton label="放弃修改" color="neutral" variant="soft" :disabled="saving" @click="discardAndClose" />
        <UButton label="保存并关闭" :loading="saving" :disabled="saving" @click="saveAndClose" />
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { battlegroundsTrinketPool } from '@tcg-cards/model/legality/condition';
import type { Config } from '@tcg-cards/model/legality/config';
import CardSearchSelect from '~/components/hearthstone/CardSearchSelect.vue';
import { classificationPoolRuleReferenceCount } from './pool-condition';
import { orpc } from '~/lib/orpc';

/** One persisted classification list and its current card members. */
type ClassificationPool = {
  id:      string;
  name:    string;
  cardIds: string[];
};

/** One editable classification list, including unsaved lists without an ID. */
type EditablePool = ClassificationPool & {
  key: string;
};

const props = defineProps<{
  open:        boolean;
  pools:       ClassificationPool[];
  config:      Config;
  savedConfig: Config;
  search:      (query: string, format: string) => Promise<{ cardId: string, nameEn: string | null, nameZh: string | null, set: string | null, type: string | null }[]>;
  resolve:     (ids: string[]) => Promise<{ cardId: string, nameEn: string | null, nameZh: string | null }[]>;
}>();

const emit = defineEmits<{
  'update:open':  [value: boolean];
  'update:pools': [value: ClassificationPool[]];
}>();

const draftPools = ref<EditablePool[]>([]);
const savedPools = ref<ClassificationPool[]>([]);
const selectedKey = ref('');
const deleteTarget = ref<string | null>(null);
const unsavedOpen = ref(false);
const saving = ref(false);
const error = ref('');
const trinketMembers = ref<{ cardId: string, name: string }[] | null>(null);
const trinketMembersError = ref(false);
let newPoolIndex = 0;

const trinketPoolSelected = computed(() => selectedKey.value === battlegroundsTrinketPool.id);
const currentPool = computed(() => draftPools.value.find(pool => pool.key === selectedKey.value));
const currentMembers = computed({
  get: () => currentPool.value?.cardIds.join(', ') ?? '',
  set: value => {
    if (currentPool.value) {
      currentPool.value.cardIds = [...new Set(value.split(',').map(cardId => cardId.trim()).filter(Boolean))];
    }
  },
});
const currentPoolDirty = computed(() => currentPool.value != null && poolIsDirty(currentPool.value));
const currentReferenceCount = computed(() => {
  const id = currentPool.value?.id;
  return id ? classificationPoolRuleReferenceCount(id, props.savedConfig, props.config) : 0;
});
const dirty = computed(() => draftPools.value.some(poolIsDirty)
  || savedPools.value.some(pool => !draftPools.value.some(draft => draft.id === pool.id)));

watch(() => props.open, async (open, _previous, onCleanup) => {
  if (!open) {
    return;
  }
  resetDrafts();
  trinketMembers.value = null;
  trinketMembersError.value = false;
  let cancelled = false;
  onCleanup(() => {
    cancelled = true;
  });
  try {
    const members = await orpc.hearthstone.legality.loadTrinketPoolMembers();
    if (!cancelled) {
      trinketMembers.value = members;
    }
  } catch {
    if (!cancelled) {
      trinketMembersError.value = true;
    }
  }
}, { immediate: true });

/** Copies persisted pools into an isolated editing snapshot. */
function resetDrafts() {
  savedPools.value = props.pools.map(pool => ({ ...pool, cardIds: [...pool.cardIds] }));
  draftPools.value = savedPools.value.map(pool => ({ ...pool, key: pool.id, cardIds: [...pool.cardIds] }));
  selectedKey.value = draftPools.value[0]?.key ?? battlegroundsTrinketPool.id;
  deleteTarget.value = null;
  error.value = '';
}

/** Reports whether one list differs from its last saved version. */
function poolIsDirty(pool: EditablePool): boolean {
  if (!pool.id) {
    return true;
  }
  const saved = savedPools.value.find(item => item.id === pool.id);
  return saved == null
    || pool.name.trim() !== saved.name
    || JSON.stringify([...pool.cardIds].sort()) !== JSON.stringify([...saved.cardIds].sort());
}

/** Adds a local blank list without replacing any other unsaved edits. */
function addPool() {
  newPoolIndex += 1;
  const key = `new-pool-${newPoolIndex}`;
  draftPools.value.push({ id: '', key, name: '', cardIds: [] });
  selectedKey.value = key;
  error.value = '';
}

/** Publishes the current saved snapshot to the parent editor. */
function publishSavedPools() {
  emit('update:pools', savedPools.value.map(pool => ({ ...pool, cardIds: [...pool.cardIds] })));
}

/** Persists every changed list while retaining drafts if any request fails. */
async function saveChanges(): Promise<boolean> {
  error.value = '';
  const names = draftPools.value.map(pool => pool.name.trim());
  if (draftPools.value.some(pool => pool.name.trim().length === 0)) {
    error.value = '请填写名单名称。';
    return false;
  }
  if (new Set(names).size !== names.length) {
    error.value = '名单名称不能重复。';
    return false;
  }

  saving.value = true;
  try {
    for (const pool of draftPools.value.filter(poolIsDirty)) {
      const saved = await orpc.hearthstone.legality.saveClassificationPool({
        id:      pool.id || undefined,
        name:    pool.name.trim(),
        cardIds: [...new Set(pool.cardIds)],
      });
      const updated: ClassificationPool = { id: saved.id, name: saved.name, cardIds: [...saved.cardIds] };
      const previousKey = pool.key;
      pool.id = updated.id;
      pool.key = updated.id;
      pool.name = updated.name;
      pool.cardIds = [...updated.cardIds];
      if (selectedKey.value === previousKey) {
        selectedKey.value = updated.id;
      }
      savedPools.value = [...savedPools.value.filter(item => item.id !== updated.id), updated];
      publishSavedPools();
    }
    savedPools.value.sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'));
    draftPools.value.sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'));
    return true;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '无法保存名单。';
    return false;
  } finally {
    saving.value = false;
  }
}

/** Starts saving without returning a status value to the button event handler. */
function handleSaveChanges() {
  void saveChanges();
}

/** Removes one saved list after confirming its rule impact. */
async function deletePool() {
  const id = deleteTarget.value;
  const pool = currentPool.value;
  if (!id || !pool || pool.id !== id) {
    return;
  }
  saving.value = true;
  error.value = '';
  try {
    await orpc.hearthstone.legality.deleteClassificationPool({ id });
    draftPools.value = draftPools.value.filter(item => item.id !== id);
    savedPools.value = savedPools.value.filter(item => item.id !== id);
    selectedKey.value = draftPools.value[0]?.key ?? battlegroundsTrinketPool.id;
    deleteTarget.value = null;
    publishSavedPools();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '无法删除名单。';
  } finally {
    saving.value = false;
  }
}

/** Saves active edits before allowing the manager to close. */
async function saveAndClose() {
  if (await saveChanges()) {
    unsavedOpen.value = false;
    emit('update:open', false);
  }
}

/** Discards only after the user confirms the close prompt. */
function discardAndClose() {
  resetDrafts();
  unsavedOpen.value = false;
  emit('update:open', false);
}

/** Keeps the manager open until unsaved edits are saved or explicitly discarded. */
function requestOpenChange(open: boolean) {
  if (open) {
    emit('update:open', true);
    return;
  }
  if (dirty.value) {
    unsavedOpen.value = true;
    return;
  }
  emit('update:open', false);
}
</script>
