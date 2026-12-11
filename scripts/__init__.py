"""Repository command modules with import-safe entrypoints."""


# # 1) 把 contracts/run_event_v1.json 的枚举砍到 13 种（我上一条给的那版）
# # 2) 跑生成器
# uv run python scripts/generate_contract_types.py

# # 3) 看生成物
# git diff backend/events/generated/run_event_v1.py      # 或 backend/app/events/... 看你结构
# git diff frontend/src/types/generated/run-event-v1.ts

# # 4) CI 一致性（本地验证）
# uv run python scripts/generate_contract_types.py --check
# echo $?   # 0 = 一致