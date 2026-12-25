CREATE TABLE `launches` (
	`address` text PRIMARY KEY NOT NULL,
	`height` integer NOT NULL,
	`record` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `launches_by_height` ON `launches` (`height`,`address`);--> statement-breakpoint
CREATE TABLE `scan` (
	`chain` integer PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`state` text NOT NULL,
	`lease` text,
	`expires` integer NOT NULL
);
