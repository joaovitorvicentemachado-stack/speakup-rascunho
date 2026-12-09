# Speak Up (Etapas 0 a 5)

App instalável (PWA), 100% gratuito e offline: lições, revisão e progresso rodam **no seu aparelho**.
Não usa tokens do Claude nem assinatura.

- `index.html` → o app (Etapa 2): trilha, lições, revisão espaçada, estatísticas, ajustes.
- `laboratorio.html` → o teste de pronúncia ship × sheep (Etapas 0 e 1). Também abre por Ajustes → Ferramentas.

## Módulos da Etapa 2

| Arquivo | Função |
|---|---|
| `js/principal.js` | Rotas e barra de abas |
| `js/dados/curriculo.js` | **Conteúdo**: 6 unidades, 49 lições (edite aqui para criar lições) |
| `js/dados/nivelamento.js` | Teste de nível A1→B1 |
| `js/motor/gerador.js` | Cria os exercícios a partir do conteúdo |
| `js/motor/correcao.js` | Confere respostas (contrações, erros de digitação) |
| `js/motor/srs.js` | Repetição espaçada SM-2 |
| `js/motor/progresso.js` | Progresso salvo, exportar/importar |
| `js/motor/gamificacao.js` | XP, níveis, vidas, conquistas |
| `js/motor/voz.js` / `js/motor/fala.js` | Voz do navegador / ouvir e repetir |
| `js/ui/*.js`, `css/app.css` | Telas e visual |


## Etapas 3, 4 e 5 (conversa com IA, pronúncia por fonemas, revisão semanal)

**Privacidade:** o repositório só tem código. Não tem chave, login, nome nem dados de ninguém.
As chaves de API e o progresso ficam no `localStorage` de cada aparelho. As chaves não entram no "Exportar progresso".

### Primeira configuração (cada aparelho)
1. **Ajustes → Chave da Groq** → cole a chave `gsk_…` → **Salvar** → **Testar chave**.
2. Para a voz natural (Orpheus): entre em console.groq.com/playground, escolha `canopylabs/orpheus-v1-english` e aceite os termos uma vez.
3. Opcional no PC: **Baixar Whisper local** (~250 MB), que transcreve sem limite.
4. **Pronúncia → Baixar avaliador** (355 MB, uma vez, no Wi-Fi).

### Módulos

| Arquivo | Função |
|---|---|
| `js/ia/chaves.js` | Guarda as chaves só no aparelho |
| `js/ia/uso.js` | Conta o uso diário grátis; avisa em 80%; troca de provedor em 95% ou ao receber 429 |
| `js/ia/llm.js` | Cadeia de IAs: Groq Llama 3.3 70B → GPT-OSS 120B → Llama 8B → Gemini Flash → LM Studio, com streaming |
| `js/ia/stt.js`, `js/ia/whisper-worker.js` | Transcrição: Whisper local (PC) / Whisper Groq / navegador |
| `js/ia/tts.js` | Voz: Orpheus (Groq) → Kokoro (no aparelho) → voz do sistema; fala frase a frase |
| `js/ia/vad.js` | Detecta início e fim da fala sem botão; permite interromper a IA |
| `js/ia/tutor.js` | Prompt do tutor, cenários, resumo de erros da sessão |
| `js/ia/revisao.js` | Etapa 5: revisão semanal e lição gerada na trilha |
| `js/pronuncia/fonetica.js`, `dicionario.js` | Pronúncia esperada (CMUdict → IPA; o dicionário completo carrega sob demanda) |
| `js/pronuncia/alinhamento.js` | Alinhamento Needleman-Wunsch, nota 0–100, diagnóstico por som |
| `js/pronuncia/perfil.js` | Perfil por som ao longo do tempo; só confirma um erro que se repete |
| `js/pronuncia/sons.js` | Sons difíceis para brasileiros, pares mínimos, dicas de boca |
| `js/ui/conversa.js`, `js/ui/pronuncia.js`, `js/ui/extras.js` | Telas |

### Limites honestos
- O avaliador de fonemas erra às vezes, principalmente com ruído, áudio curto ou baixa certeza. Por isso o app mostra a certeza, confirma só erros repetidos e deixa você comparar sua voz com o modelo.
- Plano grátis da Groq: cerca de 1.000 pedidos/dia de conversa e 100 falas/dia na voz Orpheus. Depois disso a voz cai para Kokoro ou para a voz do sistema.
- Sem internet: as lições, a revisão e a pronúncia (com o modelo já baixado) funcionam. A conversa só funciona com o LM Studio no PC.

## Etapa 1 (laboratório)

### Módulos do laboratório

| Arquivo | Função |
|---|---|
| `laboratorio.html`, `css/estilo.css` | Página do laboratório |
| `js/laboratorio.js` | Liga a página do laboratório aos módulos |
| `js/diagnostico.js` | Etapa 0: testa microfone, Groq, modelos e armazenamento |
| `js/audio.js` | Grava e converte para mono 16 kHz, corta silêncio |
| `js/fonemas.js` | **Ponto de troca do reconhecedor** (lista de motores) |
| `js/fonemas-worker.js` | Plano A: transformers.js + modelo `robg/speako-phoneme-recognizer` |
| `js/fonemas-servidor.js` | Plano B: conversa com o servidor Python do seu PC |
| `js/comparar.js` | Compara fonemas (ship × sheep), independente do modelo |
| `js/armazenamento.js` | Guarda resultados no aparelho |
| `js/pwa.js`, `sw.js`, `manifest.webmanifest` | Instalação, offline e multithread |
| `servidor-fonemas/` | Plano B em Python (veja o LEIA-ME de lá) |

## Opção 1: testar no PC agora, sem publicar (5 min)

O microfone só funciona em `https://` ou em `localhost`. No PC basta o Python que você já tem (o 3.14 serve para isso):

```powershell
cd caminho\para\ingles-app
py -m http.server 8080
```

Abra **http://localhost:8080** no Chrome ou Edge. Para parar: Ctrl+C no terminal.

## Opção 2: publicar grátis no GitHub Pages (PC + celular)

1. Crie uma conta em github.com (se ainda não tiver).
2. Clique em **New repository** → nome `speakup` → **Public** → **Create repository**.
3. Na página do repositório: **uploading an existing file** → arraste **todo o conteúdo** da pasta `ingles-app`
   (o `index.html` precisa ficar na raiz, não dentro de outra pasta) → **Commit changes**.
4. **Settings → Pages** → em *Source* escolha **Deploy from a branch** → branch **main**, pasta **/(root)** → **Save**.
5. Espere 1–2 min. O endereço será `https://SEU-USUARIO.github.io/speakup/`.
6. No celular, abra esse endereço no **Chrome** → menu ⋮ → **Instalar app** (ou "Adicionar à tela inicial").

Para atualizar depois: faça upload dos arquivos novos no mesmo repositório; o app pega a versão nova na próxima abertura.

Alternativa ainda mais simples (sem conta no GitHub): app.netlify.com/drop → arraste a pasta `ingles-app`.

## Como fazer o teste

1. **Rodar verificação** (Etapa 0) e **Copiar relatório**.
2. Escolha o motor e **Baixar e carregar** (355 MB na 1ª vez; use Wi-Fi).
3. Fale a palavra mostrada, 10 vezes (5 ship + 5 sheep em ordem embaralhada).
4. **Copiar resultado para o Claude** e cole na conversa.
5. Se o resultado for ruim, use **Calibrar com áudio de um nativo**: se o modelo também errar o nativo, o problema é do modelo (vamos ao plano B); se acertar o nativo e errar o seu, o modelo está certo e o som é que precisa de treino.

## Problemas conhecidos

- **Multithread:** o `sw.js` ativa o "cross-origin isolation" sozinho (a página recarrega uma vez na 1ª visita). Se algo quebrar, abra com `?coi=0` no fim do endereço.
- **Celular:** o modelo ocupa ~0,7–1 GB de RAM enquanto roda. Feche outros apps se o Chrome recarregar a página.
- **Groq:** a Etapa 0 só confirma que a rede chega à API (resposta 401 sem chave = ok).
