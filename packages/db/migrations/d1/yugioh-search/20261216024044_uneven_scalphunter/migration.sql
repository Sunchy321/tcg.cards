CREATE TABLE `yugioh_search_cards` (
	`card_id` text PRIMARY KEY,
	`cid` integer,
	`password` text,
	`ambit` text NOT NULL,
	`attribute` integer,
	`race` integer,
	`level` integer,
	`rank` integer,
	`link` integer,
	`scale_left` integer,
	`scale_right` integer,
	`link_arrows` integer DEFAULT 0 NOT NULL,
	`attack` integer,
	`defense` integer,
	`image_key` text,
	`image_sha256` text
);
--> statement-breakpoint
CREATE TABLE `yugioh_search_card_legalities` (
	`card_id` text NOT NULL,
	`format` text NOT NULL,
	`status` text NOT NULL,
	`score` real,
	CONSTRAINT `yugioh_search_card_legalities_pk` PRIMARY KEY(`card_id`, `format`),
	CONSTRAINT `fk_yugioh_search_card_legalities_card_id_yugioh_search_cards_card_id_fk` FOREIGN KEY (`card_id`) REFERENCES `yugioh_search_cards`(`card_id`)
);
--> statement-breakpoint
CREATE TABLE `yugioh_search_card_localizations` (
	`card_id` text NOT NULL,
	`locale` text NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`name` text,
	`ruby_name` text,
	`typeline` text,
	`text` text,
	`pendulum_text` text,
	CONSTRAINT `yugioh_search_card_localizations_pk` PRIMARY KEY(`card_id`, `locale`, `source`)
);
--> statement-breakpoint
CREATE TABLE `yugioh_search_card_values` (
	`card_id` text NOT NULL,
	`field` text NOT NULL,
	`position` integer NOT NULL,
	`value` text NOT NULL,
	CONSTRAINT `yugioh_search_card_values_pk` PRIMARY KEY(`card_id`, `field`, `position`),
	CONSTRAINT `fk_yugioh_search_card_values_card_id_yugioh_search_cards_card_id_fk` FOREIGN KEY (`card_id`) REFERENCES `yugioh_search_cards`(`card_id`)
);
--> statement-breakpoint
CREATE TABLE `yugioh_search_meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `yugioh_search_text_rows` (
	`text_id` integer PRIMARY KEY,
	`card_id` text NOT NULL,
	`locale` text NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	CONSTRAINT `fk_yugioh_search_text_rows_card_id_locale_source_yugioh_search_card_localizations_card_id_locale_source_fk` FOREIGN KEY (`card_id`,`locale`,`source`) REFERENCES `yugioh_search_card_localizations`(`card_id`,`locale`,`source`)
);
