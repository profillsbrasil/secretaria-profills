---
name: secretaria-publicar-versao
description: Publica uma versão nova da Secretária Profills para os vendedores, do número da versão até a release assinada no ar. Use no repo profillsbrasil/secretaria-profills quando o Othavio disser "sobe a versão", "publica a versão", "faz a release" ou "deploy da Secretária". Não é para o vendedor atualizar a instalação dele (isso é a skill secretaria-atualizar do repo).
---

# Publicar uma versão da Secretária

O pedido "sobe a versão" autoriza o caminho inteiro: PR da versão, merge, tag e a aprovação do job `publicar`. Sem esse pedido nesta conversa, não crie tag nem aprove nada. A versão publicada chega sozinha a todo vendedor que abrir o painel, então nada sai com CI vermelho.

Fica em `manutencao/`, e não em `.agents/skills/`, porque tudo que está em `.agents/skills/` vai no pacote dos vendedores. O pacote não leva `manutencao/`.

## Antes de começar

Rode na raiz do repo, na `main` limpa e igual à `origin/main`.

1. `gh release list --limit 3` e `git tag --sort=-v:refname | head -3`: a última versão publicada e a última tag. Tag sem release é versão que não saiu.
2. `gh run list --workflow release.yml --limit 3`: run em `waiting` é release parada esperando aprovação. Pergunte ao Othavio o que fazer com ela (publicar antes, ou cancelar com `gh run cancel <id>` e levar as frases dela para a versão nova) antes de criar outra tag.
3. `git log --oneline v<última publicada>..origin/main`: o que entra. Sem commit novo, não há versão a publicar: diga e pare.

## O número

Pergunte só se ele não disse. Padrão: mudança que o vendedor nota sobe o do meio (0.7.1 → 0.8.0); só conserto sobe o último (0.7.1 → 0.7.2).

## O PR da versão

1. Branch `chore/versao-<versão>`.
2. `package.json`: o `version`.
3. `novidades/<versão>.md`, com o cabeçalho `versao` e `data` (hoje) e de 1 a 5 linhas começadas por `- `. Cada linha é uma frase só, com maiúscula no começo, ponto no fim, até 140 caracteres, em palavras de vendedor: o que ele ganhou, não o que o código mudou. Sem crase, link, nome de arquivo, caminho, comando, opção de comando nem número de PR. A regra completa está em `docs/arquitetura.md`, seção "Versão e novidades".
4. O manifesto leva só o arquivo da própria versão. Se a versão anterior tem tag mas não tem release, repita as frases dela aqui, senão o vendedor nunca as lê.
5. `bun test testes/conferencias nucleo/atualizacao` e `bun run tipos`.
6. Commit `chore: marca a versão <versão>`, push, `gh pr create`.
7. Espere o CI em segundo plano (`gh pr checks <n> --watch`). O Windows leva uns 15 minutos. Depois liste todos os checks e conte os que não são `pass`: o fim da lista engana. Só com zero, `gh pr merge <n> --squash`.

## A tag e a release

1. `git switch main`, `git pull --ff-only`, confira que o `version` do `package.json` é o novo.
2. `git tag v<versão>` nesse commit e `git push origin v<versão>`. A tag dispara `.github/workflows/release.yml`.
3. Espere o run chegar a `waiting`, com `montar` e os dois `conferir` em `success`. Se algum falhar, pare e reporte: a tag fica sem release e o conserto sai numa versão seguinte.
4. Aprove o `publicar` (ambiente `release`), que é o passo que usa a chave de assinatura:

   ```bash
   R=repos/profillsbrasil/secretaria-profills/actions/runs/<id do run>
   E=$(gh api $R/pending_deployments -q '.[0].environment.id')
   gh api -X POST $R/pending_deployments -F "environment_ids[]=$E" -f state=approved -f comment="Versão <versão>, a pedido do dono."
   ```

5. Espere o run terminar em `success`.

## Conferir no ar

- `gh release list --limit 2`: a versão nova marcada como `Latest`.
- `gh release view v<versão> --json assets`: `versao.json` e `secretaria-<versão>.tar.gz`.
- `bun secretaria atualizacao conferir --json` nesta máquina: `em_dia` se a pasta já está na versão, ou `versao_nova` com a versão publicada.

## Relatório

Diga a versão, o link da release, as frases do "O que muda" e o que ficou sem release, se houver. Lembre que os vendedores recebem ao abrir o painel.

## Não faça

- Tag `v*` em commit fora da `main` (só a `-teste` pode, e é pré-release).
- Reaproveitar ou mover uma tag que já foi enviada.
- Aprovar o `publicar` de um run que você não criou nesta conversa sem perguntar.
- `gh release create` à mão: a release sai só do workflow, que assina o manifesto.
