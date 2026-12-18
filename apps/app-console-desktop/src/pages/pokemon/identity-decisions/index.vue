<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-user-cog" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">人工身份决定</h1>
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
        维护少量需要人工指定的身份规则，例如给同名卡添加区分标识、补充可信英文名、指定归属、强制合并或禁止合并。保存后会在下一次投影中生效。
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
        暂无人工身份决定
      </div>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead>
            <tr class="border-b border-default text-xs text-muted">
              <th class="px-3 py-2 font-normal">决定类型</th>
              <th class="px-3 py-2 font-normal">来源卡</th>
              <th class="px-3 py-2 font-normal">内容 / 目标</th>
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
                  :label="identityDecisionKindLabel(row.kind)"
                  color="neutral"
                  variant="soft"
                  size="xs"
                />
              </td>
              <td class="px-3 py-2">
                <div class="flex flex-col gap-0.5 text-xs">
                  <span v-for="key in row.sourceKeys" :key="`${key.setId}:${key.cardId}`">
                    {{ formatPokemonSourceKey(key) }}
                  </span>
                </div>
              </td>
              <td class="px-3 py-2 text-xs">{{ identityDecisionContentSummary(row) }}</td>
              <td class="px-3 py-2">
                <UBadge
                  :label="identityDecisionStatusLabel(row.enabled)"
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
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="editOpen"
      :title="editingId ? '编辑人工身份决定' : '新增人工身份决定'"
      description="保存后会在下一次投影中生效。"
    >
      <template #body>
        <div class="space-y-4">
          <UFormField label="决定类型" :help="identityDecisionKindHelp(form.kind)">
            <USelect v-model="form.kind" :items="kindItems" class="w-full" />
          </UFormField>

          <div class="space-y-2">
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
              填写来源资料中的系列标识和卡号，多张卡可逐条填写。
            </p>
          </div>

          <UFormField
            v-if="showValue"
            :label="form.kind === 'manual_label' ? '区分标识' : '可信英文名'"
            :help="form.kind === 'manual_label' ? '例如未知图腾的 A 或 G。' : '填写要采用的英文卡名。'"
          >
            <UInput v-model="form.value" class="w-full" />
          </UFormField>

          <div v-if="showTarget" class="space-y-2">
            <div class="text-sm font-medium">
              {{ form.kind === 'assignment' ? '目标来源卡' : '目标来源卡（可选）' }}
            </div>
            <div class="grid grid-cols-2 gap-2">
              <UInput
                v-model="form.targetSetId"
                placeholder="系列，例如 english/base-set"
                aria-label="目标系列"
              />
              <UInput
                v-model="form.targetCardId"
                placeholder="卡号，例如 026"
                aria-label="目标卡号"
              />
            </div>
            <p class="text-xs text-muted">
              {{ form.kind === 'assignment'
                ? '来源卡将归入目标来源卡所在的卡牌；若目标已有卡牌标识，将沿用该标识。'
                : '合并涉及多个已有卡牌时，填写要保留身份的目标来源卡；留空时仅在只有一个可沿用身份的情况下生效。' }}
            </p>
          </div>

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
  </div>
</template>

<script setup lang="ts">
import type {
  PokemonIdentityDecision,
  PokemonIdentityDecisionKind,
} from '@tcg-cards/model/pokemon/projection';
import { orpc } from '~/lib/orpc';
import { formatImportTime } from '~/utils/cardcorpus-import';
import {
  emptyIdentityDecisionForm,
  formatPokemonSourceKey,
  identityDecisionContentSummary,
  identityDecisionDraftFromForm,
  identityDecisionFormFrom,
  identityDecisionKindHelp,
  identityDecisionKindLabel,
  identityDecisionKinds,
  identityDecisionStatusLabel,
  validateIdentityDecisionForm,
} from '~/utils/pokemon-identity-decision';

definePageMeta({ layout: 'admin', title: '人工身份决定' });

const decisions = ref<PokemonIdentityDecision[]>([]);
const loading = ref(false);
const error = ref('');
const editingId = ref<string | null>(null);
const editOpen = ref(false);
const editError = ref('');
const saving = ref(false);
const togglingId = ref<string | null>(null);
const form = reactive(emptyIdentityDecisionForm());

const kindItems = identityDecisionKinds.map((kind: PokemonIdentityDecisionKind) => ({
  label: identityDecisionKindLabel(kind),
  value: kind,
}));
const showValue = computed(() => form.kind === 'manual_label' || form.kind === 'trusted_english_name');
const showTarget = computed(() => form.kind === 'assignment' || form.kind === 'force_merge');

/** Loads all persisted manual identity decisions. */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    decisions.value = await orpc.pokemon.listIdentityDecisions() as PokemonIdentityDecision[];
  } catch {
    error.value = '无法读取人工身份决定，请检查本地数据库连接后重试。';
  } finally {
    loading.value = false;
  }
}

/** Opens an empty modal for creating one decision. */
function openCreate(): void {
  editingId.value = null;
  Object.assign(form, emptyIdentityDecisionForm());
  editError.value = '';
  editOpen.value = true;
}

/** Opens the modal with one decision loaded into the form. */
function openEdit(row: PokemonIdentityDecision): void {
  editingId.value = row.id;
  Object.assign(form, identityDecisionFormFrom(row));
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
  const validation = validateIdentityDecisionForm(form);
  if (validation) {
    editError.value = validation;
    return;
  }
  saving.value = true;
  editError.value = '';
  try {
    const draft = identityDecisionDraftFromForm(form);
    if (editingId.value) {
      await orpc.pokemon.updateIdentityDecision({ id: editingId.value, ...draft });
    } else {
      await orpc.pokemon.createIdentityDecision(draft);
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
async function toggleEnabled(row: PokemonIdentityDecision): Promise<void> {
  togglingId.value = row.id;
  error.value = '';
  try {
    await orpc.pokemon.setIdentityDecisionEnabled({ id: row.id, enabled: !row.enabled });
    await load();
  } catch {
    error.value = '决定状态未能更新，请稍后重试。';
  } finally {
    togglingId.value = null;
  }
}

onMounted(load);
</script>
