CREATE TABLE `email_servidor_espera` (
	`servidor` text PRIMARY KEY NOT NULL,
	`falhas` integer NOT NULL,
	`ate` text NOT NULL,
	CONSTRAINT "email_servidor_espera_falhas" CHECK("email_servidor_espera"."falhas" >= 1)
);
