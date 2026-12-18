import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { McpsLive, McpsRules, McpsServer } from '../types'
import { DEFAULT, effective, setRule } from './rules'

const PANE = 'mcps'

const live = atom({ plugin: 'mcps', key: 'live' } as const, {} as McpsLive)
const servers = atom({ plugin: 'mcps', key: 'servers' } as const, [] as McpsServer[])
const rules = atom({ plugin: 'mcps', key: 'rules' } as const, {} as McpsRules)
const hidden = atom({ plugin: 'mcps', key: 'hidden' } as const, [] as string[])

// 服务器列表读自己的 plugin.json：加一个 MCP 只改清单，不改代码；密钥项按「<服务器>_key」配对
async function manifestServers($: EngineInterface): Promise<McpsServer[]> {
  const text = await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`).catch(() => '')
  try {
    const manifest = JSON.parse(typeof text === 'string' ? text : '') as {
      mcpServers?: Record<string, unknown>
      userConfig?: Record<string, unknown>
    }
    return Object.keys(manifest.mcpServers ?? {}).map(name => {
      const keyOption = `${name}_key`
      return Object.hasOwn(manifest.userConfig ?? {}, keyOption) ? { name, keyOption } : { name }
    })
  } catch {
    return []
  }
}

// 开关记录放在 $.store：插件目录各 profile 共用，所以每个 profile、每个窗口读到的是同一份
async function loadRules($: EngineInterface): Promise<McpsRules> {
  const value = await $.store.get('rules')
  return value !== null && typeof value === 'object' ? (value as McpsRules) : {}
}

async function saveRules($: EngineInterface, next: McpsRules): Promise<void> {
  await $.store.set('rules', next)
  await update($, rules, () => next)
}

function serverOf(name: string): string {
  return name.split(':').at(-1) ?? name
}

// 本窗口的模型现在拿得到它的工具：没被「本窗口关」藏起，也没在启动时被拦下或连接失败
function isShown(server: string, off: string[], states: McpsLive): boolean {
  return !off.includes(server) && states[server] !== 'held' && states[server] !== 'failed'
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'mcps', description: '打开 / 关闭 MCP 开关面板：按窗口或目录开关预存的 MCP 服务器', immediate: true })
    const list = await manifestServers($)
    await update($, servers, () => list)
    const all = await loadRules($)
    await update($, rules, () => all)

    return next(e)
  })

  // 只管引擎在会话启动时替本插件的服务器发起的连接；本目录设为关的就拦下，不连接
  // provider 里装好的插件写成「名字@市场」
  on('mcp.connect', async ($, e, next) => {
    const isMine = e.provider.plugin === $.plugin.name || e.provider.plugin.startsWith(`${$.plugin.name}@`)
    if (next.origin.plugin !== 'engine' || !isMine) {
      return next(e)
    }
    const server = serverOf(e.server)
    const dir = await $.session.root()
    if (effective(await loadRules($), dir, server).isOn) {
      return next(e)
    }
    await update($, live, (l): McpsLive => ({ ...l, [server]: 'held' }))

    return { value: { isConnected: false as const, reason: 'disabled' as const, message: `mcps：${dir} 下关闭了 ${server}` } }
  })

  // 「本窗口关」藏起的服务器，工具不给模型看，模型照旧调也拒绝；breakPromptCache 让增减在下一次请求就生效
  // 插件服务器的工具名是 mcp__plugin_<插件>_<服务器>__<工具>
  on('tool.offer', async ($, e, next) => {
    const prefix = `mcp__plugin_${$.plugin.name}_`
    if (!e.tool.startsWith(prefix)) {
      return next(e)
    }
    const off = await read($, hidden)
    if (off.some(server => e.tool.startsWith(`${prefix}${server}__`))) {
      return { isOffered: false, breakPromptCache: true }
    }

    return { ...(await next(e)), breakPromptCache: true }
  })

  on('command.run', { command: 'mcps' }, async $ => {
    if ((await $.ui.panes()).some(p => p.id === PANE)) {
      await $.ui.close({ id: PANE })
    } else {
      // 别的窗口可能刚改过设置，打开时重读
      const all = await loadRules($)
      await update($, rules, () => all)
      // 顶部一行，每个服务占三行：空行、状态行、按钮行
      const count = (await read($, servers)).length
      await $.ui.open({ id: PANE, title: 'MCP 开关', focus: true, closeOnEscape: true, rows: Math.max(4, count * 3 + 1) })
    }

    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const dir = await $.session.root()
    const home = (await $.env.get('HOME')) ?? ''
    const short = (d: string) => (home && (d === home || d.startsWith(`${home}/`)) ? `~${d.slice(home.length)}` : d)
    const all = await read($, rules)
    const states = await read($, live)
    const list = await read($, servers)
    const off = await read($, hidden)

    // 只管本窗口、不保存：关是藏起工具（连接留着），开是撤掉隐藏，没连上的当场连接
    const toggleWindow = async (server: string) => {
      const now = await read($, live)
      const state = now[server]
      if (isShown(server, await read($, hidden), now)) {
        await update($, hidden, h => [...h, server])
      } else {
        await update($, hidden, h => h.filter(s => s !== server))
        if (state === 'held' || state === 'failed') {
          const result = await $.mcp.connect(server)
          await update($, live, (l): McpsLive => ({ ...l, [server]: result.isConnected ? 'connected' : 'failed' }))
        }
      }
      $.ui.invalidate('tool.offer')
    }

    const toggle = async (server: string, owner: 'dir' | 'default') => {
      const here = await $.session.root()
      const current = await loadRules($)
      if (owner === 'default') {
        await saveRules($, setRule(current, DEFAULT, server, !effective(current, DEFAULT, server).isOn))
        return
      }
      const wasOn = effective(current, here, server).isOn
      await saveRules($, setRule(current, here, server, !wasOn))
      if (!wasOn) {
        const result = await $.mcp.connect(server)
        await update($, live, (l): McpsLive => ({ ...l, [server]: result.isConnected ? 'connected' : 'failed' }))
      }
    }

    const session = (server: string, isOn: boolean): { text: string; color?: string } => {
      const state = states[server]
      if (state === 'failed') return { text: '连接失败，用 /mcp 看原因', color: 'red' }
      if (off.includes(server)) return { text: '本窗口已隐藏', color: 'yellow' }
      if (state === 'held') return { text: isOn ? '本窗口没加载，新窗口起加载' : '本窗口没加载' }
      if (!isOn) return { text: '本窗口仍连着，新窗口起不加载', color: 'yellow' }
      return { text: '本窗口已连接', color: 'green' }
    }

    if (list.length === 0) {
      return <Text dimColor>插件清单里没有 MCP 服务器</Text>
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text dimColor>本目录 {short(dir)}</Text>
          <Box marginRight={3}>
            <Text dimColor>Tab 或 ↑↓ 移动  Enter 切换  Esc 关闭</Text>
          </Box>
        </Box>
        {list.map(({ name: server, keyOption }, row) => {
          const here = effective(all, dir, server)
          const fallback = effective(all, DEFAULT, server)
          const from = here.from === DEFAULT ? '跟随默认' : here.from === dir ? '本目录设置' : `沿用 ${short(here.from)}`
          const missingKey = keyOption !== undefined && !options[keyOption]
          const status = session(server, here.isOn)
          return (
            <Box key={server} flexDirection="column" marginTop={1}>
              <Text>
                <Text bold>{server}</Text>
                <Text color={here.isOn ? 'green' : undefined} dimColor={!here.isOn}>  {here.isOn ? '开' : '关'}</Text>
                <Text dimColor>  {from}</Text>
                <Text color={status.color} dimColor={!status.color}>  {status.text}</Text>
                {missingKey ? <Text color="red">  没填密钥：/plugin configure mcps@cc-mods</Text> : null}
              </Text>
              <Box flexDirection="row">
                <Text>  </Text>
                <Button
                  key={`win-${server}`}
                  autoFocus={row === 0 ? true : undefined}
                  label={isShown(server, off, states) ? '本窗口关' : '本窗口开'}
                  onPress={() => toggleWindow(server)}
                />
                <Text> </Text>
                <Button key={`dir-${server}`} label={here.isOn ? '本目录关' : '本目录开'} onPress={() => toggle(server, 'dir')} />
                <Text> </Text>
                <Button key={`def-${server}`} dimColor label={fallback.isOn ? '默认关' : '默认开'} onPress={() => toggle(server, 'default')} />
              </Box>
            </Box>
          )
        })}
      </Box>
    )
  })
}
