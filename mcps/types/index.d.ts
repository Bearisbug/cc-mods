// 本窗口里每个服务器的样子：held 是启动时被本目录设置拦下、没有连接
export type McpsLive = Record<string, 'held' | 'connected' | 'failed'>

// rules：目录 → 服务器 → 开/关；"*" 是没有目录设置时的默认值，缺省为开
export type McpsRules = Record<string, Record<string, boolean>>

// 清单里的一个服务器；keyOption 是它在 userConfig 里的密钥项
export type McpsServer = { name: string; keyOption?: string }

declare module 'claude-code' {
  interface PluginState {
    // hidden：本窗口按「本窗口关」藏起工具的服务器，只在本会话里，不保存
    mcps: { live: McpsLive; servers: McpsServer[]; rules: McpsRules; hidden: string[] }
  }
}
