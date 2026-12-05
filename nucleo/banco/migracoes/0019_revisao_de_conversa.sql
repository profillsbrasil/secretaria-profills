CREATE TABLE `revisao_de_conversa` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`canal` text NOT NULL,
	`conversa` text NOT NULL,
	`primeira_id` text NOT NULL,
	`primeira_em` text NOT NULL,
	`ultima_id` text NOT NULL,
	`ultima_em` text NOT NULL,
	`desfecho` text NOT NULL,
	`escrita_id` text,
	`revisada_em` text NOT NULL,
	FOREIGN KEY (`escrita_id`) REFERENCES `escrita_crm`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "revisao_de_conversa_canal" CHECK("revisao_de_conversa"."canal" IN ('whatsapp', 'email')),
	CONSTRAINT "revisao_de_conversa_desfecho" CHECK("revisao_de_conversa"."desfecho" IN ('cartao', 'ja_no_crm', 'nada_a_registrar')),
	CONSTRAINT "revisao_de_conversa_conversa" CHECK(length("revisao_de_conversa"."conversa") BETWEEN 1 AND 128),
	CONSTRAINT "revisao_de_conversa_ids" CHECK(length("revisao_de_conversa"."primeira_id") BETWEEN 1 AND 128 AND length("revisao_de_conversa"."ultima_id") BETWEEN 1 AND 128),
	CONSTRAINT "revisao_de_conversa_ordem" CHECK("revisao_de_conversa"."primeira_em" <= "revisao_de_conversa"."ultima_em"),
	CONSTRAINT "revisao_de_conversa_cartao" CHECK(("revisao_de_conversa"."desfecho" = 'cartao') = ("revisao_de_conversa"."escrita_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `revisao_de_conversa_escrita` ON `revisao_de_conversa` (`escrita_id`);--> statement-breakpoint
CREATE INDEX `revisao_de_conversa_por_conversa` ON `revisao_de_conversa` (`canal`,`conversa`,`ultima_em`);