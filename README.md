# SNMP Monitor

Monitor de tráfego em tempo real via SNMP. Suporta interfaces IF-MIB (roteadores/switches genéricos) e assinantes PPPoE em BNGs ZTE.

## Stack

- **Backend:** FastAPI + aiosnmp (Python 3.11)
- **Frontend:** React + TypeScript + ECharts
- **Tempo real:** WebSockets (sem polling/reload)
- **Deploy:** Docker (imagem única multi-stage)

## Requisitos

- Docker + Docker Compose

## Configuração

Copie `.env` e ajuste conforme necessário:

```bash
cp .env .env.local   # opcional — o Compose lê .env por padrão
```

Variáveis disponíveis:

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `PORT`   | `8000` | Porta HTTP da aplicação |

## Rodando

```bash
docker compose up -d
```

Acesse em `http://localhost:8000` (ou a porta configurada no `.env`).

## Dispositivos suportados

| Tipo | Protocolo | Descrição |
|------|-----------|-----------|
| Generic (IF-MIB) | SNMP v1/v2c | Interfaces padrão — roteadores, switches, firewalls |
| ZTE BNG | SSH | Assinantes PPPoE ativos via `zxr10ActiveSubscriberTable` |

> **ZTE BNG:** usa dois registradores Counter32 por direção (`UpOctets` + `UpOctetsCycleCount`). Bytes reais = CycleCount × 2³² + Octets — sem falsos positivos por wrap.

## Acesso

Na primeira abertura, o app exibe um captcha matemático simples para evitar acesso automatizado. O token é armazenado na `sessionStorage` (expira ao fechar a aba).

## Nginx (reverse proxy)

Veja `nginx.conf.example` para configuração completa com suporte a WebSocket e HTTPS via Let's Encrypt.

## Desenvolvimento local

**Backend:**
```bash
python -m venv .venv
.venv\Scripts\activate        # Windows
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload
```

**Frontend:**
```bash
cd frontend
npm install
npm run dev
```

O Vite em modo dev já faz proxy das chamadas `/api` e `/ws` para `localhost:8000` (configurado em `vite.config.ts`).
