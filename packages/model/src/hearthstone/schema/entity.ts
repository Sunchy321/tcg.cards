import { z } from 'zod';
import { classes, locale, race, rarity, spellSchool, types } from '@tcg-cards/model/hearthstone/schema/basic';

import { ambit } from '@tcg-cards/model/ambit';

import { RENDER_MECHANIC_IDS } from '@tcg-cards/model/hearthstone/constant/tag';
import { card } from './card';
import { glowEntry } from './legality';

export const rune = z.enum(['blood', 'frost', 'unholy']).describe('rune');
export const questType = z.enum(['normal', 'questline', 'side']).describe('questType');
export const mercenaryRole = z.enum(['protector', 'fighter', 'caster', 'neutral']).describe('mercenaryRole');
export const mercenaryFaction = z.enum(['alliance', 'empire', 'explorer', 'horde', 'legion', 'pirate', 'scourge']).describe('mercenaryFaction');
export const faction = z.enum(['alliance', 'horde', 'neutral']).describe('faction');

export const textBuilderType = z.enum([
  'default',
  'jade_golem',
  'jade_golem_trigger',
  'modular_entity',
  'kazakus_potion_effect',
  'primordial_wand',
  'alternate_card_text',
  'script_data_num_1',
  'galakrond_counter',
  'decorate',
  'player_tag_threshold',
  'entity_tag_threshold',
  'multiple_entity_names',
  'gameplay_string',
  'zombeast',
  'zombeast_enchantment',
  'hidden_choice',
  'investigate',
  'reference_creator_entity',
  'reference_script_data_num_1_entity',
  'reference_script_data_num_1_num_2_entity',
  'undatakah_enchant',
  'spell_damage_only',
  'drustvar_horror',
  'hidden_entity',
  'score_value_count_down',
  'script_data_num_1_num_2',
  'powered_up',
  'multiple_alt_text_script_data_nums',
  'reference_script_data_num_1_entity_power',
  'reference_script_data_num_1_card_dbid',
  'reference_script_data_num_card_race',
  'bg_quest',
  'multiple_alt_text_script_data_nums_ref_sdn6_card_dbid',
  'zilliax_deluxe_3000',
  'reference_script_data_num_1_num_2_entity_power',
  'battlegrounds_zilliax',
  'spell_absorb',
  'alt_text_reference_script_data_num_1_num_2_entity_power',
  'rewind_mechanic_card_text_builder',
  'battlegrounds_tavern_spell',
  'dynamic_keyword',
  'reference_script_data_num_1_class',
  'herald',
  'alternate_card_text_with_script_data',
  'battlegrounds_deep_blues_spell',
  'silver_hand_recruit',
]).describe('textBuilderType');

export const changeType = z.enum([
  'unknown',
  'major',
  'minor',
  'non-functional',
  'wording',
  'bugged',
]).describe('changeType');

export type Rune = z.infer<typeof rune>;
export type QuestType = z.infer<typeof questType>;
export type MercenaryRole = z.infer<typeof mercenaryRole>;
export type MercenaryFaction = z.infer<typeof mercenaryFaction>;
export type Faction = z.infer<typeof faction>;
export type TextBuilderType = z.infer<typeof textBuilderType>;

export type ChangeType = z.infer<typeof changeType>;

export const mechanicValue = z.union([z.boolean(), z.int()]);
export const mechanicMap = z.record(z.string(), mechanicValue);
export const referencedTagMap = z.record(z.string(), mechanicValue);
export const renderMechanic = z.enum(RENDER_MECHANIC_IDS);
export const renderMechanicMap = z.partialRecord(renderMechanic, mechanicValue);

export const renderModel = z.object({
  cardId: z.string(),
  lang:   locale,

  templateVersion: z.string(),
  assetVersion:    z.string(),

  glow: glowEntry.array().optional(),

  localization: z.strictObject({
    name:     z.string(),
    richText: z.string(),
  }),

  type:              types,
  cost:              z.int(),
  attack:            z.int().optional(),
  health:            z.int().optional(),
  durability:        z.int().optional(),
  armor:             z.int().optional(),
  classes:           z.array(classes),
  race:              z.array(race).optional(),
  spellSchool:       spellSchool.optional(),
  mercenaryRole:     mercenaryRole.optional(),
  mercenaryFaction:  mercenaryFaction.optional(),
  colddown:          z.int().optional(),
  set:               z.string(),
  overrideWatermark: z.string().optional(),
  rarity:            rarity.optional(),
  elite:             z.boolean(),
  techLevel:         z.int().optional(),
  rune:              rune.array().optional(),
  renderMechanics:   renderMechanicMap,
  renderHints:       z.string().array().optional(),
  textBuilderType,
});

export const entityLocalization = z.strictObject({
  lang: locale,

  name:               z.string(),
  text:               z.string(),
  richText:           z.string(),
  displayText:        z.string(),
  targetText:         z.string().nullable(),
  textInPlay:         z.string().nullable(),
  howToEarn:          z.string().nullable(),
  howToEarnGolden:    z.string().nullable(),
  // Extrapolated from newer unpack builds.
  howToEarnSignature: z.string().nullable(),
  howToEarnDiamond:   z.string().nullable(),
  flavorText:         z.string().nullable(),
  searchTerms:        z.string().array().nullable(),

  locChangeType: changeType.default('unknown'),
});

export const entity = z.strictObject({
  cardId:  z.string(),
  version: z.number().array().nonempty(),

  dbfId:         z.int(),
  legacyPayload: z.record(z.string(), z.unknown()),

  ambit,

  localization: entityLocalization.array(),

  set:           z.string(),
  classes:       z.array(classes),
  type:          types,
  cost:          z.int(),
  attack:        z.int().nullable(),
  health:        z.int().nullable(),
  durability:    z.int().nullable(),
  armor:         z.int().nullable(),
  rune:          rune.array().nullable(),
  race:          z.array(race).nullable(),
  spellSchool:   spellSchool.nullable(),
  questType:     questType.nullable(),
  questProgress: z.int().nullable(),
  questPart:     z.int().nullable(),
  heroPower:     z.string().nullable(),

  techLevel:    z.int().nullable(),
  inBobsTavern: z.boolean(),
  tripleCard:   z.string().nullable(),
  raceBucket:   race.array().nullable(),
  armorBucket:  z.int().nullable(),
  buddy:        z.string().nullable(),
  bannedRace:   z.string().nullable(),

  mercenaryRole:    mercenaryRole.nullable(),
  mercenaryFaction: mercenaryFaction.nullable(),
  colddown:         z.int().nullable(),

  collectible: z.boolean(),
  elite:       z.boolean(),
  rarity:      rarity.nullable(),

  artist:            z.string(),
  overrideWatermark: z.string().nullable(),

  // Extrapolated from newer unpack builds — may not be accurate for older cards.
  signatureArtist:  z.string().nullable(),
  creditsCardName:  z.string().nullable(),
  suggestionWeight: z.int().nullable(),
  changeVersion:    z.int().nullable(),

  faction: faction.nullable(),

  mechanics:      mechanicMap,
  referencedTags: referencedTagMap,

  textBuilderType,

  changeType: changeType.default('unknown'),
});

export const playRequirement = z.strictObject({
  type:  z.string(),
  param: z.int().optional(),
});

export const power = z.strictObject({
  definition:    z.string(),
  isMaster:      z.boolean().optional(),
  showInHistory: z.boolean().optional(),

  playRequirements: playRequirement.array().optional(),
});

export const entityView = entity.extend({
  lang:         locale,
  localization: entityLocalization.omit({ lang: true }),
});

export const cardEntityView = entityView.extend({
  revisionHash:     z.string(),
  localizationHash: z.string(),
  renderHash:       z.string().nullable(),

  legalities: card.shape.legalities,
});

/** Hero power attachment resolved for the card detail page. */
export const heroPowerAttachment = z.object({
  targets: z.array(z.object({
    cardId:   z.string(),
    versions: z.number().array().array(),
  })),
  current: cardEntityView.nullable(),
});

export const cardFullView = cardEntityView.extend({
  versions: z.number().array().array(),

  mechanicTags: z.record(z.string(), z.string()).default({}),

  relatedCards: z.strictObject({
    relation:    z.string(),
    cardId:      z.string(),
    version:     z.number().array(),
    name:        z.string().nullable(),
    displayText: z.string().nullable(),
    type:        types.nullable(),
  }).array(),

  heroPower: heroPowerAttachment.nullable(),
});

export type Entity = z.infer<typeof entity>;
export type EntityLocalization = z.infer<typeof entityLocalization>;
export type PlayRequirement = z.infer<typeof playRequirement>;
export type Power = z.infer<typeof power>;
export type EntityView = z.infer<typeof entityView>;
export type CardEntityView = z.infer<typeof cardEntityView>;
export type HeroPowerAttachment = z.infer<typeof heroPowerAttachment>;
export type CardFullView = z.infer<typeof cardFullView>;
export type ReferencedTagMap = z.infer<typeof referencedTagMap>;
export type RenderMechanic = z.infer<typeof renderMechanic>;
export type RenderMechanicMap = z.infer<typeof renderMechanicMap>;
export type RenderModel = z.infer<typeof renderModel>;
