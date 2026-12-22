CREATE TABLE `pokemon_search_cards` (
	`card_id` text PRIMARY KEY,
	`ambit` text NOT NULL,
	`kind` text NOT NULL,
	`subtype` text,
	`stage` text,
	`level` integer,
	`hp` integer,
	`retreat` integer,
	`retreat_cost` text,
	CONSTRAINT "pokemon_search_cards_hp_nonnegative_chk" CHECK("hp" is null or "hp" >= 0),
	CONSTRAINT "pokemon_search_cards_retreat_nonnegative_chk" CHECK("retreat" is null or "retreat" >= 0)
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_card_attacks` (
	`card_id` text NOT NULL,
	`position` integer NOT NULL,
	`cost` text NOT NULL,
	`damage` text,
	`damage_value` integer,
	`damage_modifier` text,
	CONSTRAINT `pokemon_search_card_attacks_pk` PRIMARY KEY(`card_id`, `position`),
	CONSTRAINT `fk_pokemon_search_card_attacks_card_id_pokemon_search_cards_card_id_fk` FOREIGN KEY (`card_id`) REFERENCES `pokemon_search_cards`(`card_id`),
	CONSTRAINT "pokemon_search_card_attacks_position_nonnegative_chk" CHECK("position" >= 0),
	CONSTRAINT "pokemon_search_card_attacks_cost_nonempty_chk" CHECK(length("cost") > 0),
	CONSTRAINT "pokemon_search_card_attacks_damage_value_nonnegative_chk" CHECK("damage_value" is null or "damage_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_card_candidates` (
	`card_id` text NOT NULL,
	`request_locale` text NOT NULL,
	`set` text NOT NULL,
	`set_code` text,
	`set_name` text,
	`number` text NOT NULL,
	`lang` text NOT NULL,
	`rarity` text,
	`regulation_mark` text,
	`stamp` text,
	`edition` text,
	`release_date` text,
	`piece_format` text,
	`image_key` text,
	`image_width` integer,
	`image_height` integer,
	CONSTRAINT `pokemon_search_card_candidates_pk` PRIMARY KEY(`card_id`, `request_locale`),
	CONSTRAINT `fk_pokemon_search_card_candidates_card_id_pokemon_search_cards_card_id_fk` FOREIGN KEY (`card_id`) REFERENCES `pokemon_search_cards`(`card_id`),
	CONSTRAINT "pokemon_search_card_candidates_number_nonempty_chk" CHECK(length("number") > 0),
	CONSTRAINT "pokemon_search_card_candidates_image_shape_chk" CHECK(("image_key" is null and "image_width" is null and "image_height" is null)
      or ("image_key" is not null
        and length("image_key") > 0
        and "image_width" is not null
        and "image_width" > 0
        and "image_height" is not null
        and "image_height" > 0))
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_card_localizations` (
	`card_id` text NOT NULL,
	`locale` text NOT NULL,
	`name` text NOT NULL,
	`ruby_name` text,
	`evolves_from` text,
	CONSTRAINT `pokemon_search_card_localizations_pk` PRIMARY KEY(`card_id`, `locale`)
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_card_localization_moves` (
	`card_id` text NOT NULL,
	`locale` text NOT NULL,
	`kind` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`text` text,
	CONSTRAINT `pokemon_search_card_localization_moves_pk` PRIMARY KEY(`card_id`, `locale`, `kind`, `position`),
	CONSTRAINT `fk_pokemon_search_card_localization_moves_card_id_locale_pokemon_search_card_localizations_card_id_locale_fk` FOREIGN KEY (`card_id`,`locale`) REFERENCES `pokemon_search_card_localizations`(`card_id`,`locale`),
	CONSTRAINT "pokemon_search_card_localization_moves_kind_chk" CHECK("kind" in ('attack', 'ability')),
	CONSTRAINT "pokemon_search_card_localization_moves_position_nonnegative_chk" CHECK("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_card_localization_texts` (
	`card_id` text NOT NULL,
	`locale` text NOT NULL,
	`kind` text NOT NULL,
	`position` integer NOT NULL,
	`label` text,
	`text` text NOT NULL,
	CONSTRAINT `pokemon_search_card_localization_texts_pk` PRIMARY KEY(`card_id`, `locale`, `kind`, `position`),
	CONSTRAINT `fk_pokemon_search_card_localization_texts_card_id_locale_pokemon_search_card_localizations_card_id_locale_fk` FOREIGN KEY (`card_id`,`locale`) REFERENCES `pokemon_search_card_localizations`(`card_id`,`locale`),
	CONSTRAINT "pokemon_search_card_localization_texts_kind_chk" CHECK("kind" in ('effect', 'rule')),
	CONSTRAINT "pokemon_search_card_localization_texts_position_nonnegative_chk" CHECK("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_card_modifiers` (
	`card_id` text NOT NULL,
	`kind` text NOT NULL,
	`position` integer NOT NULL,
	`type` text NOT NULL,
	`value_kind` text,
	`value_text` text,
	`value_amount` integer,
	CONSTRAINT `pokemon_search_card_modifiers_pk` PRIMARY KEY(`card_id`, `kind`, `position`),
	CONSTRAINT `fk_pokemon_search_card_modifiers_card_id_pokemon_search_cards_card_id_fk` FOREIGN KEY (`card_id`) REFERENCES `pokemon_search_cards`(`card_id`),
	CONSTRAINT "pokemon_search_card_modifiers_kind_chk" CHECK("kind" in ('weakness', 'resistance')),
	CONSTRAINT "pokemon_search_card_modifiers_position_nonnegative_chk" CHECK("position" >= 0),
	CONSTRAINT "pokemon_search_card_modifiers_type_nonempty_chk" CHECK(length("type") > 0),
	CONSTRAINT "pokemon_search_card_modifiers_value_shape_chk" CHECK(("value_kind" is null and "value_amount" is null)
      or ("value_kind" in ('×', '+', '-') and "value_amount" is not null and "value_amount" >= 0))
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_card_values` (
	`card_id` text NOT NULL,
	`field` text NOT NULL,
	`position` integer NOT NULL,
	`value` text NOT NULL,
	CONSTRAINT `pokemon_search_card_values_pk` PRIMARY KEY(`card_id`, `field`, `position`),
	CONSTRAINT `fk_pokemon_search_card_values_card_id_pokemon_search_cards_card_id_fk` FOREIGN KEY (`card_id`) REFERENCES `pokemon_search_cards`(`card_id`),
	CONSTRAINT "pokemon_search_card_values_field_chk" CHECK("field" in ('type', 'marker', 'print-lang')),
	CONSTRAINT "pokemon_search_card_values_position_nonnegative_chk" CHECK("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_costs` (
	`cost` text PRIMARY KEY NOT NULL,
	`g` integer NOT NULL,
	`r` integer NOT NULL,
	`w` integer NOT NULL,
	`l` integer NOT NULL,
	`p` integer NOT NULL,
	`f` integer NOT NULL,
	`d` integer NOT NULL,
	`m` integer NOT NULL,
	`y` integer NOT NULL,
	`n` integer NOT NULL,
	`c` integer NOT NULL,
	CONSTRAINT "pokemon_search_costs_counts_nonnegative_chk" CHECK("g" >= 0 and "r" >= 0 and "w" >= 0 and "l" >= 0
      and "p" >= 0 and "f" >= 0 and "d" >= 0 and "m" >= 0
      and "y" >= 0 and "n" >= 0 and "c" >= 0)
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_cost_specials` (
	`cost` text NOT NULL,
	`symbol` text NOT NULL,
	`count` integer NOT NULL,
	CONSTRAINT `pokemon_search_cost_specials_pk` PRIMARY KEY(`cost`, `symbol`),
	CONSTRAINT `fk_pokemon_search_cost_specials_cost_pokemon_search_costs_cost_fk` FOREIGN KEY (`cost`) REFERENCES `pokemon_search_costs`(`cost`),
	CONSTRAINT "pokemon_search_cost_specials_count_positive_chk" CHECK("count" > 0)
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pokemon_search_text_rows` (
	`text_id` integer PRIMARY KEY,
	`card_id` text NOT NULL,
	`locale` text NOT NULL,
	`kind` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`body` text NOT NULL,
	CONSTRAINT `fk_pokemon_search_text_rows_card_id_locale_pokemon_search_card_localizations_card_id_locale_fk` FOREIGN KEY (`card_id`,`locale`) REFERENCES `pokemon_search_card_localizations`(`card_id`,`locale`),
	CONSTRAINT "pokemon_search_text_rows_kind_chk" CHECK("kind" in ('name', 'ruby', 'evolves-from', 'text', 'attack', 'ability', 'rule')),
	CONSTRAINT "pokemon_search_text_rows_position_nonnegative_chk" CHECK("position" >= 0)
);
--> statement-breakpoint
CREATE INDEX `pokemon_search_cards_kind_idx` ON `pokemon_search_cards` (`kind`);--> statement-breakpoint
CREATE INDEX `pokemon_search_cards_hp_idx` ON `pokemon_search_cards` (`hp`);--> statement-breakpoint
CREATE INDEX `pokemon_search_card_attacks_card_idx` ON `pokemon_search_card_attacks` (`card_id`);--> statement-breakpoint
CREATE INDEX `pokemon_search_card_candidates_locale_idx` ON `pokemon_search_card_candidates` (`request_locale`);--> statement-breakpoint
CREATE INDEX `pokemon_search_card_localizations_locale_name_idx` ON `pokemon_search_card_localizations` (`locale`,`name`);--> statement-breakpoint
CREATE INDEX `pokemon_search_card_localization_moves_card_idx` ON `pokemon_search_card_localization_moves` (`card_id`,`locale`);--> statement-breakpoint
CREATE INDEX `pokemon_search_card_localization_texts_card_idx` ON `pokemon_search_card_localization_texts` (`card_id`,`locale`);--> statement-breakpoint
CREATE INDEX `pokemon_search_card_modifiers_card_idx` ON `pokemon_search_card_modifiers` (`card_id`,`kind`);--> statement-breakpoint
CREATE INDEX `pokemon_search_card_values_lookup_idx` ON `pokemon_search_card_values` (`field`,`value`);--> statement-breakpoint
CREATE INDEX `pokemon_search_text_rows_card_idx` ON `pokemon_search_text_rows` (`card_id`,`locale`);--> statement-breakpoint
CREATE INDEX `pokemon_search_text_rows_kind_idx` ON `pokemon_search_text_rows` (`kind`);