#!/usr/bin/env node
// 启动演示：node scripts/serve-demo.mjs [port]
import { createWhaleLive2d, startBridge } from '../src/index.mjs';
const port = Number(process.argv[2] ?? process.env.PORT ?? 8765);
const api = createWhaleLive2d();
const b = await startBridge(api, { port });
console.log('演示页: ' + b.url);
console.log('控制桥: POST ' + b.url + 'api/invoke');
console.log('MCP 共享状态: node mcp/server.mjs --bridge ' + b.url.replace(/\/$/, ''));
