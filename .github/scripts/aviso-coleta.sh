#!/usr/bin/env bash
# Avisa o dono do repositório quando a coleta agendada NÃO foi publicada (trava de qualidade ou arquivo ruim), sem repetir
# a cada 30 min: abre UMA issue (o GitHub manda notificação por e-mail/celular) e, enquanto ela estiver aberta, não abre
# outra. Quando uma coleta volta a ser publicada, comenta e fecha a issue.
#
# Variáveis: PUBLICOU (true/false), MOTIVO (uma linha), REPO (dono/nome), DONO (login a mencionar), RUN_URL, GH_TOKEN.
set -euo pipefail

TITULO='⚠️ Coleta não publicada: os preços do app pararam de atualizar'
aberta=$(gh api "repos/$REPO/issues?state=open&per_page=100" \
  --jq "[.[] | select(.pull_request == null and .title == \"$TITULO\")][0].number // empty")

if [ "$PUBLICOU" = true ]; then
  if [ -n "$aberta" ]; then
    gh api -X POST "repos/$REPO/issues/$aberta/comments" \
      -f body="✅ Voltou a publicar: a coleta desta execução foi publicada e os preços do app voltaram a atualizar. ($RUN_URL)" >/dev/null
    gh api -X PATCH "repos/$REPO/issues/$aberta" -f state=closed -f state_reason=completed >/dev/null
    echo "aviso #$aberta fechado: voltou a publicar"
  else
    echo "publicado; nenhum aviso aberto"
  fi
  exit 0
fi

if [ -n "$aberta" ]; then
  echo "não publicado; aviso #$aberta já está aberto (não repete)"
  exit 0
fi

corpo="@$DONO a coleta agendada **não foi publicada**, então o app e o site continuam mostrando os preços da última publicação.

**Motivo:** ${MOTIVO:-a conferência antes de publicar não terminou}

- Enquanto isso, as próximas coletas continuam tentando a cada 30 min. Quando uma passar, esta issue fecha sozinha.
- Se a queda for esperada (por exemplo, uma loja saiu do ar de vez), dá para publicar assim mesmo: **Actions → Coleta agendada → Run workflow**, marcando **forcar**.
- Execução: $RUN_URL

_Aviso automático do workflow Coleta agendada. Só uma issue fica aberta por vez; não chega um aviso a cada 30 min._"
num=$(gh api -X POST "repos/$REPO/issues" -f title="$TITULO" -f body="$corpo" --jq .number)
echo "aviso #$num aberto"
