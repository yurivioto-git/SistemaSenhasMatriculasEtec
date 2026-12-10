# Sistema de Senhas para Período de Matrículas

Sistema web em tempo real para emissão, separação, chamada e roteamento de senhas durante o período de matrículas escolares, preparado para rodar tanto **localmente na rede da escola** quanto **hospedado em Docker / Coolify**.

---

## Fluxo de Atendimento Implementado

1. **Totem na Entrada (`/totem`)**
   - Separa senhas **Comuns (`C-001`)** e **Preferenciais (`P-001`)** (PCD, idosos, gestantes, lactantes e criança de colo).
   - Imprime automaticamente o comprovante em impressora térmica (80mm ou 58mm) e envia a senha para a fila da Estação 1.
2. **Estação 1 — APM e Conferência de Documentos**
   - Chama pela ordem, realiza conferência, recebe contribuição da APM e encaminha de volta para a espera na fila da Matrícula.
   - Permite pré-marcar opcionalmente **Curso Integrado** e **Caso PCD**.
3. **Estação 2 — Matrícula**
   - Chama pela ordem e efetiva a matrícula.
   - Ao concluir, o atendente confirma se o aluno é:
     - **Caso PCD**: encaminha para o ambiente exclusivo da **Estação PCD (Ficha de Saúde)**.
     - **Curso Integrado**: encaminha para a **Entrega de Livros**.
     - Se for **PCD + Curso Integrado**, passa primeiro pela Ficha de Saúde e em seguida vai automaticamente para a Entrega de Livros.
     - Se não for nenhum dos dois, encerra o atendimento.
4. **Estação 3 — PCD (Ambiente Exclusivo — Ficha de Saúde)**
   - Chama após a matrícula os casos PCD para preenchimento da ficha de saúde e finaliza (ou encaminha para Livros se for Integrado).
5. **Estação 4 — Entrega de Livros (Curso Integrado)**
   - Chama os alunos de curso integrado e finaliza o atendimento.

---

## Telas Disponíveis

- `/` — Hub inicial com links e resumo ao vivo das filas
- `/totem` — Terminal de emissão de senhas na entrada (com impressão térmica)
- `/tv` — Painel da TV na sala de espera (com campainha + anúncio por voz em PT-BR offline)
- `/atendimento` — Painel dos funcionários (pede o PIN da equipe; seleção de estação e guichê/sala)
- `/admin` — Painel administrativo (PIN padrão: `1234` ou variável `ADMIN_PIN`)

### Recursos do Painel Administrativo (`/admin`)
- Alternar em tempo real entre **Prioridade Absoluta** (Preferenciais sempre antes) e **Fila Intercalada** (ex.: `1:1` ou `2:1`).
- Configurar nome da escola, título do evento, largura da bobina (`80mm` / `58mm`), modo de impressão e testar cupom.
- Gerenciar guichês/salas de cada estação.
- Exportar relatório completo do dia em `.csv` e iniciar um novo dia (zerar contagem mantendo histórico).

---

## Como Rodar Localmente (Rede da Escola)

Requisitos: **Node.js 24+** instalado no computador servidor.

1. Execute `scripts\iniciar-sistema.bat` (na primeira vez ele instala dependências, compila e inicia na porta `3000`).
2. O console exibirá o endereço da rede local (ex.: `http://192.168.1.50:3000`).
3. Acesse esse endereço pelo navegador nos computadores dos atendentes (`/atendimento`), na TV (`/tv`) e no terminal de entrada (`/totem`).

---

## Como Configurar a Impressora Térmica no Terminal de Entrada

### Opção 1 — Impressora USB / instalada no Windows (Recomendado)
1. Instale o driver da impressora térmica (Elgin, Bematech, Epson, Daruma ou genérica) e defina-a como **Impressora Padrão** do Windows no PC do totem.
2. No Painel Admin (`/admin` → *Escola & Impressora*), mantenha **Impressão pelo Navegador / Quiosque** e escolha a largura (`80mm` ou `58mm`).
3. No PC do totem, execute:
   ```bat
   scripts\abrir-totem-kiosk.bat http://IP-DO-SERVIDOR:3000/totem
   ```
   O script abre o Chrome/Edge em tela cheia (`--kiosk --kiosk-printing`), imprimindo o cupom automaticamente sem abrir janela de confirmação.

### Opção 2 — Impressora Térmica de Rede (ESC/POS TCP)
1. Conecte a impressora na rede local (cabo/Wi-Fi).
2. No Painel Admin (`/admin` → *Escola & Impressora*), selecione **Impressora Térmica de Rede (ESC/POS TCP)**, informe o IP e a porta (padrão `9100`) e clique em **Imprimir Cupom de Teste**.

---

## Como Hospedar no Coolify

O projeto já inclui `Dockerfile` multi-stage (`node:24-alpine`), `.dockerignore` e endpoint `/api/health`.

1. Crie um novo recurso **Application** no Coolify apontando para o repositório no GitHub (Build Pack: **Dockerfile**).
2. Em **Network / Ports**, configure a porta exposta como **`3000`**.
3. Em **Healthcheck**, configure o caminho **`/api/health`** (porta `3000`).
4. Em **Persistent Storage (Volumes)** — **OBRIGATÓRIO para não perder as senhas ao redeployar**:
   - Crie um volume persistente montado em **`/app/data`**.
5. Em **Environment Variables**, configure:
   - `ADMIN_PIN` = PIN do painel administrativo (padrão `1234` se omitido; **defina antes de usar**)
   - `STAFF_PIN` = PIN da equipe na tela `/atendimento` (sem ele, só o PIN do admin abre as estações)
   - Um PIN trocado pelo `/admin` continua valendo até a variável correspondente mudar.
   - `TZ` = `America/Sao_Paulo` (horário do cupom e do relatório)
   - Nos dois PINs, escolha **Not available during build**, para não aparecerem nos logs de build.
   - `PORT` = `3000`
   - `DATA_DIR` = `/app/data`
6. Faça o **Deploy** e acesse via domínio configurado no Coolify.

> **Nota sobre o Painel da TV (`/tv`):** Os navegadores bloqueiam reprodução automática de áudio antes do primeiro clique na página. Na TV da sala de espera, dê um clique único na tela após abrir `/tv` (ou ative o modo Tela Cheia) para liberar a campainha e a voz em português.
