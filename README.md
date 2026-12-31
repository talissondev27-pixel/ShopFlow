# ShopFlow

Aplicativo desktop para Windows (Electron + React + TypeScript) focado no fluxo completo de produção de vídeos *faceless* e POV para TikTok Shop.

## Fluxo de Trabalho (5 passos)

1. **Formatos (Extrator de Prompts):** envie um vídeo `.mp4`/`.mov`/`.webm` de referência — o FFmpeg detecta os cortes, extrai os keyframes e o **Antigravity CLI (`agy`)** faz engenharia reversa para gerar um **Blueprint** reutilizável (`POV Produto`, `Moda Faceless Multi-Cor`, `Espelho Faceless Contínuo` ou customizado). Já inclui 3 formatos prontos em `_FORMATOS/`.
2. **Modelo Base (`_BASE_MODELO`):** cadastre uma única vez os ângulos *faceless* (`frente`, `perfil`, `costas`) para reutilizar em todos os produtos de moda.
3. **Novo Produto:** escolha um formato salvo (ou selecione takes manualmente), adicione fotos reais, cores, instruções extras e roteiro opcional. O app instancia automaticamente todos os prompts `Nano Banana 3` e `Veo 3.1`.
4. **Google Flow → Revisão → Prompts Vídeo:**
   - Geração em segundo plano via Chrome real com perfil persistente (`flow-profile`), upload silencioso via CDP (sem janela nativa "Abrir") e pausa automática em login/CAPTCHA.
   - QA Visual estruturado via **Antigravity CLI (`agy`)** (zero chave de API necessária) ou Gemini API opcional via `safeStorage`.
   - Entrega dos prompts `Veo 3.1 - Lite [Lower Priority]` prontos para copiar com a **duração de corte sugerida** do formato.
5. **Auto-Editor (FFmpeg):** junta clipes `9:16` (`1080×1920`, `30fps`), corta silêncios automaticamente (`silencedetect`), mistura narração/música, aplica texto na tela com emojis (Canvas PNG), legendas ASS em negrito e seta piscando CTA (`AQUI` / Carrinho).

## Estrutura Local de Dados

```text
<PastaRaiz>/
├── _BASE_MODELO/
│   ├── frente.png
│   ├── perfil.png
│   ├── costas.png
│   └── metadata.json
├── _FORMATOS/
│   └── <slug-do-formato>/
│       ├── blueprint.json
│       └── frames/scene-01.png
├── _EXPORTS/
└── produtos/
    └── <slug-do-produto>/
        ├── project.json
        ├── 01_fotos_reais/
        ├── 02_frames_gerados/
        ├── 03_prompts_video.txt
        └── 04_video_final/
```

## Requisitos
- Windows 10/11
- Google Chrome (ou Microsoft Edge) instalado para automação segura do Google Flow
- **Antigravity CLI (`agy`)** autenticado (`agy login`) para extração de formatos e QA visual sem chave de API
- **FFmpeg + FFprobe** instalados (detectados no `PATH` ou em `%LOCALAPPDATA%\Programs\ffmpeg\bin`)

## Desenvolvimento e Build

```powershell
npm install
npm run dev
npm run typecheck
npm test
npm run build
npm run dist:win
```

## Publicar Release e Auto-Update

```powershell
# Atualize "version" em package.json, commite e envie a tag:
git tag v0.3.0
git push origin main v0.3.0
```

O GitHub Actions ([.github/workflows/release.yml](.github/workflows/release.yml)) compila o instalador Windows NSIS (`.exe`), gera o `.blockmap` + `latest.yml` e publica automaticamente em Releases para o `electron-updater`.

## Segurança & Seletores
- Nunca commite `.env*`, chaves de API ou `flow-profile/`.
- Seletores do Google Flow ficam isolados em [config/flow-selectors.json](config/flow-selectors.json) e podem ser editados pela tela **Configurações** (override salvo em `userData/flow-selectors.json`).
