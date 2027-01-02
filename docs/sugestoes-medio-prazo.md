# Sugestões de médio prazo

Itens levantados na checagem da equipe de agentes (02/01/2027) que **mudam como o app funciona**. Ficam guardados aqui para decidir depois. Nada disto foi feito.

## 1. Proteger as coletas do servidor

**Problema:** o endereço `POST /api/atualizar` do servidor (`servidor/app.py`) não pede nenhuma chave, e o CORS está liberado para qualquer site (`allow_origins=['*']`). Quem descobrir o endereço pode disparar coletas pesadas e manter o Render acordado, gastando as 750 h grátis do mês da conta (em 22/11/2026 o serviço já foi suspenso por "Free Tier Usage Exceeded"). Hoje o intervalo mínimo entre coletas (300 s por categoria) só vale depois de uma coleta que terminou bem; depois de um erro dá para disparar de novo na hora.

**Sugestão:**
- intervalo mínimo também depois de erro;
- uma coleta por vez no total (não por categoria), com fila curta;
- opcional: CORS só para o app e o site `/novo`, e/ou uma chave simples enviada pelo app.

**Cuidado:** não pode quebrar o botão ⟳ ("busca na hora") do app nem o site `/novo`. Testar antes.

**Custo:** pouco trabalho, nenhum custo no Render.

## 2. Segurança do app: chave própria do APK e atualizações assinadas

**Problema:**
- O APK é assinado com a chave de teste pública do modelo do Expo (`debug.keystore`, em `.github/workflows/app-android.yml`). Qualquer pessoa pode gerar um APK "atualização" que instala por cima do app.
- As atualizações automáticas (OTA, ramo `app-ota`) não têm assinatura de código (`app/app.json`, sem `codeSigningCertificate`). Quem conseguir escrever no ramo `app-ota` controla o app.

**Sugestão:**
- proteger o ramo `app-ota` no GitHub (só o workflow publica);
- ativar a assinatura de código do expo-updates;
- gerar uma chave própria para o APK e guardá-la como segredo do GitHub.

**Cuidado:** trocar a chave do APK obriga todo mundo a **reinstalar o app uma vez** (o Android não aceita atualização assinada com outra chave). A assinatura do OTA também exige um APK novo com o certificado.

**Custo:** trabalho médio, nenhum custo no Render.
