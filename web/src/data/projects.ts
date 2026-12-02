import type { ProjectItem } from '@/shared/types/content';

export const projects: ProjectItem[] = [
  {
    id: 'harbor-edge-platform',
    title: 'Harbor 多子域站点与 443 SNI 边缘分流平台',
    role: '架构设计与全栈实现',
    period: '2026',
    summary:
      '在单台 2C4G VPS 443 端口已被现有代理占用的硬约束下，基于 Nginx stream ssl_preread 实现零协议入侵的四层 SNI 分流与多子域隔离交付。',
    architecture:
      '外网 443 -> Nginx stream (ssl_preread on) 按 $ssl_preread_server_name 路由至本地代理或 Nginx HTTPS 终止层；HTTP 层按 Host 隔离主域求职门面、art 作品集与 space 工作台，并通过 internal location 预留 X-Accel-Redirect 私密媒体零拷贝通道。',
    highlights: [
      'M1 采用 Vite MPA 静态直出，零 Node 常驻内存，保障投递期首屏秒开与高可用',
      'Nginx stream + http 双层分离，保留现有 443 代理穿透能力的同时提供标准泛域名绿锁',
      '通过机械化仓库门禁（AST 结构检查 + 凭据泄漏扫描）确保零密钥入库',
    ],
    techStack: ['Nginx stream', 'React', 'TypeScript', 'Vite', 'Tailwind CSS', 'Docker Compose'],
    metrics: ['单机 2C4G 零额外后端内存占用', '3 步内直达项目架构复盘', '100% 静态资源不可变缓存'],
  },
  {
    id: 'agent-workflow-orchestrator',
    title: '多阶段 Agent 任务编排与可观测执行底座',
    role: '核心研发',
    period: '2025 – 2026',
    summary:
      '面向长链路编码与研究任务的确定性编排系统，通过契约锁、机械门禁与隔离工作区防止上下文漂移与无效重试。',
    architecture:
      '采用「单线程热循环 + 失败升级子代理」双层调度：主循环维护统一账本状态与文件白名单，子代理在独立 worktree 中完成并行修复后由只读审计器验收合并。',
    highlights: [
      '基于结构化 Ledger 状态机实现断点续跑与二次失败自动升级',
      '引入错误分类守卫与上下文取消收尾隔离，避免部分写入污染持久化状态',
      '全链路机械门禁替代人工口头检查，将回归拦截前置到提交前',
    ],
    techStack: ['Python', 'TypeScript', 'Git Worktree', 'AST Gate', 'CLI'],
    metrics: ['任务回滚率下降 60%+', '0 误放行未验证变更', '支持多阶段并行扇出'],
  },
  {
    id: 'cloud-defense-telemetry',
    title: '轻量云防异常流量识别与限流网关原型',
    role: '后端与安全研发',
    period: '2025',
    summary:
      '结合边缘访问日志与 Redis 滑动窗口计数器的高频探测拦截原型，聚焦低误杀、可观测与 Fail-Closed 鉴权边界。',
    architecture:
      '边缘层抽取请求指纹与响应状态分布，核心网关在 Redis 不可用时对敏感写接口执行 Fail-Closed 拒绝并输出含 request_id 的结构化根因日志，公开只读路径保持降级可用。',
    highlights: [
      '严格区分 Permanent 4xx 与 Retryable 5xx 错误域，禁止宽泛异常吞没',
      '滑动窗口限流响应标准 Retry-After 头，提升客户端可恢复性',
      '单点规则由后端统一校验并暴露元数据端点，杜绝前后端阈值漂移',
    ],
    techStack: ['Go', 'Gin', 'Redis', 'PostgreSQL', 'Nginx'],
    metrics: ['P99 鉴权拦截延迟 < 3ms', '连续爆破 100% 触发 429 退避'],
  },
];
