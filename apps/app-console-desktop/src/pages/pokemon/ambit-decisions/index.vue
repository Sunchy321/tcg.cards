<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-filter" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">收录范围决定</h1>
        <UButton
          class="ml-auto"
          label="新增决定"
          icon="i-lucide-plus"
          @click="openCreate"
        />
        <UButton
          label="刷新"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="ghost"
          :loading="loading"
          @click="load"
        />
      </div>
      <p class="mt-1 text-sm text-muted">
        维护宝可梦卡的收录范围决定。默认所有卡牌为常规收录范围，可将指定卡牌或来源卡标记为全部收录范围。保存后会在下一次投影中生效。
      </p>
    </div>

    <UAlert v-if="error" color="error" variant="soft" :description="error" />

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">决定列表</span>
          <UBadge :label="`${decisions.length} 条`" color="neutral" variant="soft" size="xs" />
        </div>
      </template>

      <div v-if="loading && decisions.length === 0" class="flex justify-center py-10">
        <UIcon name="i-lucide-loader-2" class="size-5 animate-spin text-muted" />
      </div>
      <div v-else-if="decisions.length === 0" class="py-10 text-center text-sm text-muted">
        暂无收录范围决定
      </div>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead>
            <tr class="border-b border-default text-xs text-muted">
              <th class="px-3 py-2 font-normal">收录范围</th>
              <th class="px-3 py-2 font-normal">目标</th>
              <th class="px-3 py-2 font-normal">状态</th>
              <th class="px-3 py-2 font-normal">备注</th>
              <th class="px-3 py-2 font-normal">更新时间</th>
              <th class="px-3 py-2 font-normal"><span class="sr-only">操作</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in decisions" :key="row.id" class="border-b border-muted last:border-0">
              <td class="px-3 py-2">
                <UBadge
                  :label="ambitDecisionValueLabel(row.value)"
                  :color="ambitDecisionValueColor(row.value)"
                  variant="soft"
                  size="xs"
                />
              </td>
              <td class="px-3 py-2 text-xs">{{ ambitDecisionTargetSummary(row) }}</td>
              <td class="px-3 py-2">
                <UBadge
                  :label="ambitDecisionStatusLabel(row.enabled)"
                  :color="row.enabled ? 'success' : 'neutral'"
                  variant="soft"
                  size="xs"
                />
              </td>
              <td class="px-3 py-2 text-xs text-muted">{{ row.note ?? '—' }}</td>
              <td class="whitespace-nowrap px-3 py-2 text-xs text-muted">
                {{ formatImportTime(row.updatedAt, '时间未知') }}
              </td>
              <td class="px-3 py-2">
                <div class="flex justify-end gap-1">
                  <UButton
                    label="编辑"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    @click="openEdit(row)"
                  />
                  <UButton
                    :label="row.enabled ? '停用' : '启用'"
                    size="xs"
                    :color="row.enabled ? 'warning' : 'primary'"
                    variant="ghost"
                    :loading="togglingId === row.id"
                    @click="toggleEnabled(row)"
                  />
                  <UButton
                    label="删除"
                    size="xs"
                    color="error"
                    variant="ghost"
                    @click="openDelete(row)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="editOpen"
      :title="editingId ? '编辑收录范围决定' : '新增收录范围决定'"
      description="保存后会在下一次投影中生效。"
    >
      <template #body>
        <div class="space-y-4">
          <UFormField label="目标类型">
            <USelect v-model="form.targetMode" :items="targetModeItems" class="w-full" />
          </UFormField>

          <UFormField
            v-if="form.targetMode === 'card'"
            label="卡牌标识"
            help="填写需要设置收录范围的卡牌标识。"
          >
            <UInput v-model="form.cardId" class="w-full" placeholder="例如 squirtle--1a2b3c4d" />
          </UFormField>

          <div v-else class="space-y-2">
            <div class="text-sm font-medium">来源卡</div>
            <div
              v-for="(source, index) in form.sourceKeys"
              :key="index"
              class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2"
            >
              <UInput
                v-model="source.setId"
                placeholder="系列，例如 english/base-set"
                aria-label="来源系列"
              />
              <UInput
                v-model="source.cardId"
                placeholder="卡号，例如 026"
                aria-label="来源卡号"
              />
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="xs"
                :disabled="form.sourceKeys.length <= 1"
                aria-label="移除来源卡"
                @click="removeSourceKey(index)"
              />
            </div>
            <UButton
              label="添加来源卡"
              icon="i-lucide-plus"
              size="xs"
              color="neutral"
              variant="soft"
              @click="addSourceKey"
            />
            <p class="text-xs text-muted">
              填写来源资料中的系列标识和卡号，可逐条填写；列出的来源卡需属于同一张卡牌。
            </p>
          </div>

          <UFormField label="收录范围" help="常规为默认范围；全部表示仅在扩展到全部范围时出现。">
            <USelect v-model="form.value" :items="valueItems" class="w-full" />
          </UFormField>

          <UFormField label="备注">
            <UTextarea v-model="form.note" :rows="2" class="w-full" placeholder="可选" />
          </UFormField>

          <UAlert v-if="editError" color="error" variant="soft" :description="editError" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" :disabled="saving" @click="editOpen = false" />
          <UButton label="保存" :loading="saving" @click="save" />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="deleteOpen"
      title="删除收录范围决定"
      description="删除后该决定将不再生效；下一次投影会按其他生效决定或默认的常规范围写入。"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" :disabled="deleting" @click="deleteOpen = false" />
          <UButton label="删除" color="error" :loading="deleting" @click="confirmDelete" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import type { PokemonAmbitDecision } from '@tcg-cards/model/pokemon/projection';
import { orpc } from '~/lib/orpc';
import { formatImportTime } from '~/utils/cardcorpus-import';
import {
  ambitDecisionDraftFromForm,
  ambitDecisionFormFrom,
  ambitDecisionStatusLabel,
  ambitDecisionTargetSummary,
  ambitDecisionValueColor,
  ambitDecisionValueLabel,
  ambitDecisionValues,
  emptyAmbitDecisionForm,
  validateAmbitDecisionForm,
} from '~/utils/pokemon-ambit-decision';

definePageMeta({ layout: 'admin', title: '收录范围决定' });

const decisions = ref<PokemonAmbitDecision[]>([]);
const loading = ref(false);
const error = ref('');
const editingId = ref<string | null>(null);
const editOpen = ref(false);
const editError = ref('');
const saving = ref(false);
const togglingId = ref<string | null>(null);
const deleteOpen = ref(false);
const deletingId = ref<string | null>(null);
const deleting = ref(false);
const form = reactive(emptyAmbitDecisionForm());

const targetModeItems = [
  { label: '指定卡牌', value: 'card' },
  { label: '指定来源卡', value: 'source' },
];
const valueItems = ambitDecisionValues.map(value => ({
  label: ambitDecisionValueLabel(value),
  value,
}));

/** Loads all persisted card ambit decisions. */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    decisions.value = await orpc.pokemon.listAmbitDecisions() as PokemonAmbitDecision[];
  } catch {
    error.value = '无法读取收录范围决定，请检查本地数据库连接后重试。';
  } finally {
    loading.value = false;
  }
}

/** Opens an empty modal for creating one decision. */
function openCreate(): void {
  editingId.value = null;
  Object.assign(form, emptyAmbitDecisionForm());
  editError.value = '';
  editOpen.value = true;
}

/** Opens the modal with one decision loaded into the form. */
function openEdit(row: PokemonAmbitDecision): void {
  editingId.value = row.id;
  Object.assign(form, ambitDecisionFormFrom(row));
  editError.value = '';
  editOpen.value = true;
}

/** Appends one blank source card row to the form. */
function addSourceKey(): void {
  form.sourceKeys.push({ setId: '', cardId: '' });
}

/** Removes one source card row while keeping at least one row. */
function removeSourceKey(index: number): void {
  if (form.sourceKeys.length <= 1) {
    return;
  }
  form.sourceKeys.splice(index, 1);
}

/** Validates and persists the create or edit form, then refreshes the list. */
async function save(): Promise<void> {
  const validation = validateAmbitDecisionForm(form);
  if (validation) {
    editError.value = validation;
    return;
  }
  saving.value = true;
  editError.value = '';
  try {
    const draft = ambitDecisionDraftFromForm(form);
    if (editingId.value) {
      await orpc.pokemon.updateAmbitDecision({ id: editingId.value, ...draft });
    } else {
      await orpc.pokemon.createAmbitDecision(draft);
    }
    editOpen.value = false;
    await load();
  } catch {
    editError.value = '决定未能保存，请检查填写内容后重试。';
  } finally {
    saving.value = false;
  }
}

/** Enables or disables one decision row and refreshes the list. */
async function toggleEnabled(row: PokemonAmbitDecision): Promise<void> {
  togglingId.value = row.id;
  error.value = '';
  try {
    await orpc.pokemon.setAmbitDecisionEnabled({ id: row.id, enabled: !row.enabled });
    await load();
  } catch {
    error.value = '决定状态未能更新，请稍后重试。';
  } finally {
    togglingId.value = null;
  }
}

/** Opens the deletion confirmation for one decision row. */
function openDelete(row: PokemonAmbitDecision): void {
  deletingId.value = row.id;
  deleteOpen.value = true;
}

/** Deletes one decision row after confirmation, then refreshes the list. */
async function confirmDelete(): Promise<void> {
  if (!deletingId.value) {
    return;
  }
  deleting.value = true;
  error.value = '';
  try {
    await orpc.pokemon.deleteAmbitDecision({ id: deletingId.value });
    deleteOpen.value = false;
    deletingId.value = null;
    await load();
  } catch {
    error.value = '决定未能删除，请稍后重试。';
  } finally {
    deleting.value = false;
  }
}

onMounted(load);
</script>
