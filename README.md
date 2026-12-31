# TikTok Shop Studio

Aplicativo desktop Windows para produção automatizada de vídeos *faceless* (sem rosto) de moda para TikTok Shop, integrando **Google Flow (Nano Banana 3)**, controle de qualidade visual com **Gemini Vision QA** e geração de prompts prontos para **Veo 3.1 - Lite [Lower Priority]**.

## Funcionalidades

1. **Modelo Base (`_BASE_MODELO`)** — Cadastro das fotos de referência *faceless* por ângulo (`frente`, `perfil`, `costas`) e metadados da modelo (tom de pele, biotipo, cenário padrão e observações).
2. **Novo Produto & Fila** — Cadastro de peça, categoria, tecido, instruções extras, cores e takes (`unboxing`, `frente`, `perfil`, `costas`, `detalhe_cos_bolso`) com montagem automática da fila (`cores × takes`) e preview de prompts em inglês.
3. **Automação Google Flow (Playwright)** — Execução sequencial da fila em uma janela real do navegador com perfil persistente (`Chrome`/`Edge` instalado ou Chromium do Playwright), suporte a minimizar/mostrar, pausar/retomar e pausa automática em login ou CAPTCHA.
4. **Revisão & QA Visual (Gemini Vision)** — Comparação lado a lado (**Foto Real × Frame Gerado**), checklist de 6 critérios objetivos (`cor`, `tecido/caimento`, `detalhes`, `faceless`, `mãos/anatomia`, `sem texto/artefatos`), pontuação `0–100`, retry automático com instrução de correção em inglês e upload manual para testar QA sem abrir o navegador.
5. **Prompts de Vídeo (Veo 3.1)** — Gera prompts apenas para frames aprovados, verticais `9:16`, silenciosos, plano contínuo sem cortes, 1 cor por clipe (`6s` ou `8s`), com 5 presets (`unboxing_saquinho`, `frente_cos_bolso`, `giro_perfil_frente`, `costas_34`, `custom`) e exportação para `03_prompts_video.txt`.
6. **Configurações & Auto-Update** — Pasta de trabalho configurável, chave Gemini protegida com `safeStorage`, editor com validação para `flow-selectors.json` e verificação/instalação de atualizações via GitHub Releases (`electron-updater`).

## Stack

- **Desktop:** Electron 34 + `electron-builder` (NSIS x64) + `electron-updater`
- **Frontend:** React 18 + TypeScript + Tailwind CSS v4 + Vite 6 + `lucide-react`
- **Automação:** `playwright-core` (janela real `headless: false` + perfil persistente)
- **QA Visual:** `@google/genai` (Gemini Vision com JSON estruturado)
- **Persistência:** `electron-store` + `safeStorage` + sistema de arquivos local em JSON (escrita atômica e LF)
- **Testes:** `node:test` + `node:assert/strict` (Node 22)

## Estrutura de dados local

Por padrão, os dados ficam em `Documentos/TikTokShopStudio/` (configurável em **Configurações**):

```text
TikTokShopStudio/
├── _BASE_MODELO/
│   ├── frente.<ext>
│   ├── perfil.<ext>
│   ├── costas.<ext>
│   └── metadata.json
└── produtos/
    └── <slug>/
        ├── project.json
        ├── 01_fotos_reais/
        ├── 02_frames_gerados/
        │   └── <cor>-<take>-v<tentativa>.<ext>
        └── 03_prompts_video.txt
```

## Regras de segurança e privacidade

- **Chave Gemini criptografada:** armazenada exclusivamente via `safeStorage` do sistema operacional (ciphertext base64). Se a criptografia segura não estiver disponível, o app recusa salvar em texto puro.
- **Navegador real:** o Google Flow roda sempre em janela real visível/minimizável (`headless: false`), sem evasão, sem bypass de login e sem tentativa de resolver ou contornar CAPTCHA. Quando detectado login expirado ou desafio, a fila pausa (`paused_auth`), traz o navegador à frente e notifica o usuário.
- **Seletores desacoplados:** nenhum seletor de UI do Google Flow fica fixo no código; todos vêm de `config/flow-selectors.json` (ou do override em `userData`).
- **Acesso restrito a arquivos:** o protocolo `studio-media://` só serve arquivos dentro da pasta raiz do workspace (proteção contra *path traversal*).
- **Segredos fora do Git:** nunca leia, imprima ou commite `.env` / `.env.local` ou chaves de API.

## Comandos

```bash
npm install        # Instala as dependências
npm run dev        # Inicia Vite + Electron em modo desenvolvimento
npm run typecheck  # Verifica tipos do renderer e do processo main/preload
npm test           # Executa os testes unitários (Node 22)
npm run build      # Compila renderer (dist/) e Electron (dist-electron/)
npm run dist:win   # Gera o instalador NSIS em release/
```

## Como atualizar `config/flow-selectors.json`

Se a interface do Google Flow mudar, não é necessário recompilar o aplicativo:

1. **Pelo próprio app (recomendado):** abra **Configurações** → **Seletores do Google Flow (`flow-selectors.json`)**, edite o JSON e salve. O app valida a sintaxe e grava o override em:
   - Windows: `%APPDATA%\tiktok-shop-studio\flow-selectors.json`
   - macOS: `~/Library/Application Support/tiktok-shop-studio/flow-selectors.json`
   - Linux: `~/.config/tiktok-shop-studio/flow-selectors.json`
2. **Arquivo padrão do repositório:** para atualizar os padrões para todos os usuários em uma nova versão, edite [config/flow-selectors.json](config/flow-selectors.json).

Enquanto o arquivo de override existir em `userData`, ele tem prioridade sobre o arquivo empacotado em `config/flow-selectors.json`.

## Publicar nova versão e testar auto-update

O workflow [.github/workflows/release.yml](.github/workflows/release.yml) roda automaticamente em tags `v*.*.*` (e pode ser acionado manualmente via *Actions → Run workflow* com opção de dry-run).

1. Atualize `version` em `package.json` (ex.: `0.1.0` → `0.1.1`) e faça commit.
2. Crie e envie a tag:
   ```bash
   git tag v0.1.0
   git push --tags
   ```
3. O GitHub Actions executa `npm ci`, `npm run typecheck`, `npm test`, `npm run build` e publica o instalador `TikTok Shop Studio-Setup-<versao>.exe`, `*.blockmap` e `latest.yml` no GitHub Releases.
4. Para testar o auto-update: instale a versão anterior empacotada (ex.: `0.1.0`), publique a próxima tag (`v0.1.1`) e abra **Configurações → Verificar atualizações** (ou aguarde a checagem automática na inicialização). Em modo desenvolvimento (`npm run dev`), o atualizador fica em status `dev-mode`.
