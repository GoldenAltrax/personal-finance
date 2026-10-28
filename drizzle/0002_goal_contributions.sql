CREATE TABLE `goal_contributions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`goal_id` integer NOT NULL,
	`date` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`note` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "goal_contributions_amount_check" CHECK("goal_contributions"."amount_minor" <> 0)
);
--> statement-breakpoint
CREATE INDEX `goal_contributions_goal_idx` ON `goal_contributions` (`goal_id`,`date`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_goals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`target_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`deadline` text,
	`color` text DEFAULT '#22c55e' NOT NULL,
	`icon` text DEFAULT 'target' NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	CONSTRAINT "goals_target_check" CHECK("__new_goals"."target_minor" > 0),
	CONSTRAINT "goals_currency_check" CHECK("currency" in ('INR', 'USD'))
);
--> statement-breakpoint
INSERT INTO `__new_goals`("id", "name", "target_minor", "currency", "deadline", "color", "icon", "archived", "created_at", "updated_at") SELECT "id", "name", "target_minor", "currency", "deadline", "color", "icon", "archived", "created_at", "updated_at" FROM `goals`;--> statement-breakpoint
DROP TABLE `goals`;--> statement-breakpoint
ALTER TABLE `__new_goals` RENAME TO `goals`;--> statement-breakpoint
PRAGMA foreign_keys=ON;