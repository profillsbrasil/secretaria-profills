CREATE TABLE `chave_de_transcricao` (
	`id` integer PRIMARY KEY NOT NULL,
	`final` text NOT NULL,
	`adicionada_em` text NOT NULL,
	CONSTRAINT "chave_de_transcricao_unica" CHECK("chave_de_transcricao"."id" = 1),
	CONSTRAINT "chave_de_transcricao_final" CHECK(length("chave_de_transcricao"."final") BETWEEN 1 AND 4)
);
--> statement-breakpoint
CREATE TABLE `transcricao` (
	`canal` text NOT NULL,
	`conversa` text NOT NULL,
	`mensagem_id` text NOT NULL,
	`texto` text NOT NULL,
	`idioma` text NOT NULL,
	`duracao_s` integer NOT NULL,
	`modelo` text NOT NULL,
	`transcrita_em` text NOT NULL,
	PRIMARY KEY(`canal`, `conversa`, `mensagem_id`),
	CONSTRAINT "transcricao_canal" CHECK("transcricao"."canal" IN ('whatsapp')),
	CONSTRAINT "transcricao_conversa" CHECK(length("transcricao"."conversa") BETWEEN 1 AND 128),
	CONSTRAINT "transcricao_mensagem_id" CHECK(length("transcricao"."mensagem_id") BETWEEN 1 AND 128),
	CONSTRAINT "transcricao_idioma" CHECK(length("transcricao"."idioma") BETWEEN 1 AND 35),
	CONSTRAINT "transcricao_duracao" CHECK("transcricao"."duracao_s" >= 0),
	CONSTRAINT "transcricao_modelo" CHECK(length("transcricao"."modelo") BETWEEN 1 AND 100)
);
