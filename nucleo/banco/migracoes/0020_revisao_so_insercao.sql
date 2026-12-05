-- O que o agente revisou é registro: só se anexa. A marca anda com trecho novo, nunca com linha mudada.
CREATE TRIGGER `revisao_de_conversa_sem_update` BEFORE UPDATE ON `revisao_de_conversa`
BEGIN
  SELECT RAISE(ABORT, 'revisao_de_conversa só aceita inserção');
END;
--> statement-breakpoint
CREATE TRIGGER `revisao_de_conversa_sem_delete` BEFORE DELETE ON `revisao_de_conversa`
BEGIN
  SELECT RAISE(ABORT, 'revisao_de_conversa só aceita inserção');
END;
