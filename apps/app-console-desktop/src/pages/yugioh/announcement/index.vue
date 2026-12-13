<template>
  <AnnouncementManager
    game="yugioh"
    :sources="[{ label: 'KONAMI', value: 'konami' }]"
    :type-labels="{ card_change: '禁限变更' }"
    :status-labels="restrictionLabels"
    :config="config"
    :card-search="query => client.searchCards({ q: query })"
    :card-resolve="cardIds => client.resolveCardNames({ cardIds })"
    apply
  />
</template>

<script setup lang="ts">
import { restrictionLabels } from '@tcg-cards/model/yugioh/schema/announcement';
import { orpc } from '~/lib/orpc';
import { ocgForm as config } from '~/utils/yugioh-announcement';

definePageMeta({ layout: 'admin', title: '公告管理' });

const client = orpc.yugioh.announcement;
</script>
