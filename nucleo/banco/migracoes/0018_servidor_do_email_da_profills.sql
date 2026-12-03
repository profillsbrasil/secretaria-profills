-- O IMAP da Profills responde em mail.kinghost.net, conferido com conta real em 03/12/2026. O nome antigo,
-- imap.kinghost.net, parou de responder. A senha fica na chave da conta no cofre e não muda.
-- Só a conta `profills` que ainda está na predefinição antiga: servidor que o vendedor trocou à mão fica como está.
UPDATE `email_conta` SET `servidor` = 'mail.kinghost.net' WHERE `provedor` = 'profills' AND lower(`servidor`) = 'imap.kinghost.net' AND `porta` = 993;
