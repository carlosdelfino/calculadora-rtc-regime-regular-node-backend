![header](https://capsule-render.vercel.app/api?type=waving&color=gradient&height=200&section=header&text=Backend%20—%20Calculadora%20RTC&fontSize=36&fontAlignY=35&animation=twinkling)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
![Language: Portuguese](https://img.shields.io/badge/Language-Portuguese-brightgreen.svg)
![Status](https://img.shields.io/badge/Status-Ongoing-yellow)
![Node](https://img.shields.io/badge/Node.js-22-brightgreen)

# Backend — Calculadora RTC, Regime Regular (Node.js)

API da **Calculadora da Reforma Tributária do Consumo (RTC) — Regime Regular**,
implementada em Node.js. Este repositório é um **submódulo** do monorepo
[calculadora-rtc-regime-regular-node](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node)
e um **port** do projeto original em Java:
[ReceitaFederal/calculadora-rtc-regime-regular](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular).

## Requisitos

- Node.js 22 (ver `.nvmrc` — com nvm: `nvm use`)

## Escopo

- Exposição da lógica de cálculo do **Regime Regular** de IBS e CBS
  (LC 214/2025) via API HTTP;
- Validação de entrada, mensagens de erro seguras com código e detalhes
  (sem stack traces) e campo `next_step` nas respostas;
- Documentação de API (OpenAPI/Swagger/Redoc) atualizada a cada ajuste;
- Logs estruturados para depuração e auditoria.

## Convenções

Siga os documentos do monorepo:
[CONVENCIONAL.md](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node/blob/main/CONVENCIONAL.md) ·
[CONTRIBUTING.md](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node/blob/main/CONTRIBUTING.md) ·
[GOVERNANCE.md](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node/blob/main/GOVERNANCE.md) ·
[SECURITY.md](https://github.com/carlosdelfino/calculadora-rtc-regime-regular-node/blob/main/SECURITY.md)

## Changelog

| Data | Versão | Descrição |
|---|---|---|
| 2026-11-27 | 0.1.0 | Inicialização do repositório |

![footer](https://capsule-render.vercel.app/api?type=waving&color=gradient&height=100&section=footer&animation=twinkling)
