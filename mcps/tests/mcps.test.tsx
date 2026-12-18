import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { effective, setRule } from '../hooks/rules'

const SURFACES = ['terminal', 'desktop'] as const
const START = { cwd: '/work/app', surface: 'terminal', isInteractive: true } as const
const PANE = { title: 'MCP 开关', isFocused: true, bodyColumns: 120, placement: 'inline', scroll: { offset: 0, bodyRows: 8 }, view: {} } as never
const KEYS = { affectui_key: 'k1', shadcnuikit_key: 'k2' }

const MANIFEST = JSON.stringify({
  name: 'mcps',
  userConfig: { affectui_key: { type: 'string', sensitive: true }, shadcnuikit_key: { type: 'string', sensitive: true } },
  mcpServers: {
    affectui: { type: 'http', url: 'https://example.test/a' },
    shadcnuikit: { type: 'http', url: 'https://example.test/b' },
  },
})

function world(on: On, rules?: unknown) {
  const store = new Map<string, unknown>(rules === undefined ? [] : [['rules', rules]])
  // 插件自己发起、走到最底下的连接
  const dialed: string[] = []
  on('store.get', ($, e) => ({ value: store.get(e.key) }))
  on('store.set', ($, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('session.root', () => ({ value: '/work/app' }))
  on('env.get', ($, e) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('fs.read', ($, e) => ({ value: e.path.endsWith('/.claude-plugin/plugin.json') ? MANIFEST : '' }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('mcp.connect', ($, e) => {
    dialed.push(e.server)
    return { value: { isConnected: true as const, server: `plugin:mcps:${e.server}` } }
  })
  on('tool.offer', () => ({ isOffered: true }))
  return { store, dialed }
}

test('最近的上级目录设置优先，没有时看默认，默认缺省为开', () => {
  const all = { '*': { b: false }, '/work': { a: false }, '/work/app': { a: true } }
  expect(effective(all, '/work/app/src', 'a')).toEqual({ isOn: true, from: '/work/app' })
  expect(effective(all, '/work/lib', 'a')).toEqual({ isOn: false, from: '/work' })
  expect(effective(all, '/workshop', 'a')).toEqual({ isOn: true, from: '*' })
  expect(effective(all, '/work/app', 'b')).toEqual({ isOn: false, from: '*' })
})

test('写设置时和继承结果相同就不留记录', () => {
  const parent = setRule({}, '/work', 'a', false)
  expect(parent).toEqual({ '/work': { a: false } })
  expect(setRule(parent, '/work/app', 'a', false)).toEqual(parent)
  expect(setRule(parent, '/work/app', 'a', true)).toEqual({ '/work': { a: false }, '/work/app': { a: true } })
  expect(setRule(parent, '/work', 'a', true)).toEqual({})
  expect(setRule({ '*': { a: false } }, '*', 'a', true)).toEqual({})
})

test('面板列出上级目录关掉的服务器和来源', { options: KEYS }, async ($, on) => {
  world(on, { '/work': { affectui: false } })
  await $.session.start(START)
  const pane = await $.ui.mount({ plugin: 'mcps', surface: 'terminal', component: 'Pane', requestId: 'mcps', props: PANE })

  expect(await pane.find({ text: '本目录 /work/app' })).toBeDefined()
  expect(await pane.find({ text: '沿用 /work' })).toBeDefined()
  expect(await pane.find({ key: 'dir-affectui' })).toEqual(expect.objectContaining({ text: '本目录开' }))
  expect(await pane.find({ key: 'dir-shadcnuikit' })).toEqual(expect.objectContaining({ text: '本目录关' }))
})

for (const surface of SURFACES) {
  test(`面板里关掉再打开：记录只留真正改过的，打开时当场连接（${surface}）`, { options: KEYS }, async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    const pane = await $.ui.mount({ plugin: 'mcps', surface, component: 'Pane', requestId: 'mcps', props: PANE })

    await pane.press({ key: 'dir-affectui' })
    expect(w.store.get('rules')).toEqual({ '/work/app': { affectui: false } })
    expect(await pane.find({ text: '本窗口仍连着，新窗口起不加载' })).toBeDefined()
    expect(w.dialed).toEqual([])

    await pane.press({ key: 'dir-affectui' })
    expect(w.store.get('rules')).toEqual({})
    expect(w.dialed).toEqual(['affectui'])
    expect(await pane.find({ text: '本窗口已连接' })).toBeDefined()
  })

  test(`默认关、本目录单独打开（${surface}）`, { options: KEYS }, async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    const pane = await $.ui.mount({ plugin: 'mcps', surface, component: 'Pane', requestId: 'mcps', props: PANE })

    await pane.press({ key: 'def-shadcnuikit' })
    expect(w.store.get('rules')).toEqual({ '*': { shadcnuikit: false } })
    expect(await pane.find({ key: 'def-shadcnuikit' })).toEqual(expect.objectContaining({ text: '默认开' }))

    await pane.press({ key: 'dir-shadcnuikit' })
    expect(w.store.get('rules')).toEqual({ '*': { shadcnuikit: false }, '/work/app': { shadcnuikit: true } })
    expect(w.dialed).toEqual(['shadcnuikit'])
    expect(await pane.find({ text: '本目录设置' })).toBeDefined()
  })
}

const ENGINE = { plugin: 'engine', tier: 'core' } as const

for (const surface of SURFACES) {
  test(`本窗口关：只藏这一个服务器的工具，不保存；再开就放回（${surface}）`, { options: KEYS }, async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    const pane = await $.ui.mount({ plugin: 'mcps', surface, component: 'Pane', requestId: 'mcps', props: PANE })
    const offer = (tool: string, use: 'list' | 'call' = 'list') => $.tool.offer({ tool, provider: ENGINE, for: use })

    await pane.press({ key: 'win-affectui' })
    expect(await offer('mcp__plugin_mcps_affectui__search_components')).toEqual({ isOffered: false, breakPromptCache: true })
    expect(await offer('mcp__plugin_mcps_affectui__get_source', 'call')).toEqual({ isOffered: false, breakPromptCache: true })
    expect(await offer('mcp__plugin_mcps_shadcnuikit__search_catalog')).toEqual({ isOffered: true, breakPromptCache: true })
    expect(await offer('Bash')).toEqual({ isOffered: true })
    expect(await pane.find({ key: 'win-affectui' })).toEqual(expect.objectContaining({ text: '本窗口开' }))
    expect(await pane.find({ text: '本窗口已隐藏' })).toBeDefined()
    expect(w.store.has('rules')).toBe(false)

    await pane.press({ key: 'win-affectui' })
    expect(await offer('mcp__plugin_mcps_affectui__search_components')).toEqual({ isOffered: true, breakPromptCache: true })
    expect(await pane.find({ key: 'win-affectui' })).toEqual(expect.objectContaining({ text: '本窗口关' }))
    expect(w.store.has('rules')).toBe(false)
    expect(w.dialed).toEqual([])
  })
}

test('只对没填密钥的服务器提示去配置', { options: { affectui_key: 'k1' } }, async ($, on) => {
  world(on)
  await $.session.start(START)
  const pane = await $.ui.mount({ plugin: 'mcps', surface: 'terminal', component: 'Pane', requestId: 'mcps', props: PANE })

  expect((await pane.find({ key: 'shadcnuikit' }))?.text).toContain('没填密钥')
  expect((await pane.find({ key: 'affectui' }))?.text).not.toContain('没填密钥')
})
