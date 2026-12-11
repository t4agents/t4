前台                          后台
 │                              │
 ├─ POST /runs ────────────────►│ create_run + spawn
 │◄──── {run_id:1, created:true}│
 │                              │ (后台 task 开始跑 agent，写事件落库)
 ├─ GET /runs/1/events (SSE) ──►│ replay 历史 + live 订阅
 │◄──── event: progress ────────│
 │◄──── event: result ──────────│
 │◄──── event: done ────────────│