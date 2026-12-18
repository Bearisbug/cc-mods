import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const LONG_ASK = '诶，能不能帮我做个 hook，在我发送消息之前接一个模型，把我说的话翻译成英文？'
const TYPED = { kind: 'composer' } as const
const CONFIG = '/home/u/.claude/prompt-en.json'

type Reply = { status: number; text: string } | { deny: string }

// replies：按模型名给出接口的回答；files：假文件系统
function world(on: On, replies: Record<string, Reply>, files: Record<string, string> = {}) {
  const sent: { url: string; model: string; auth: string; effort?: string }[] = []
  const entered: string[] = []
  const toasts: string[] = []
  mock.env(on, { HOME: '/home/u', BW_SESSION: 'bw' })
  on('fs.read', (_, e) => {
    const text = files[e.path]
    return text === undefined ? { deny: 'ENOENT' } : { value: text }
  })
  on('fs.write', (_, e) => {
    files[e.path] = e.text
    return { value: undefined }
  })
  on('process.run', () => ({
    value: {
      exitCode: 0,
      stdout: JSON.stringify([
        { name: 'OPENAI_API_KEY_VIN', login: { password: 'wrong' } },
        { name: 'OPENAI_API_KEY', login: { password: 'sk-openai' } },
        { name: 'DEEPSEEK_API_KEY', login: { password: 'sk-deepseek' } },
      ]),
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }))
  on('http.fetch', (_, e) => {
    const body = JSON.parse(String(e.init?.body)) as { model: string; reasoning_effort?: string }
    sent.push({ url: e.url, model: body.model, auth: String(e.init?.headers?.Authorization), effort: body.reasoning_effort })
    const reply = replies[body.model] ?? { deny: 'no reply' }
    return 'deny' in reply ? reply : { value: { status: reply.status, ok: reply.status === 200, headers: {}, text: reply.text } }
  })
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('prompt.submit', (_, e) => {
    entered.push(e.text)
    return { text: e.text }
  })
  return { sent, entered, toasts, files }
}

const ok = (text: string): Reply => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: text } }] }) })

test('a typed message enters as the English rewrite', async ($, on) => {
  const w = world(on, { 'gpt-6-luna': ok('Could you build a hook that translates my message into English before it is sent?') })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: LONG_ASK, wait: false, origin: TYPED })

  expect(w.entered).toEqual(['Could you build a hook that translates my message into English before it is sent?'])
  expect(w.sent).toEqual([{ url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-6-luna', auth: 'Bearer sk-openai', effort: 'none' }])
})

test('short replies, slash commands and messages from elsewhere pass untouched', async ($, on) => {
  const w = world(on, {})
  await $.prompt.submit({ text: '好，继续', wait: false, origin: TYPED })
  await $.prompt.submit({ text: LONG_ASK, wait: false, origin: { kind: 'sdk' } })
  await $.prompt.submit({ text: LONG_ASK, wait: false, origin: { kind: 'peer' } })

  expect(w.entered).toEqual(['好，继续', LONG_ASK, LONG_ASK])
  expect(w.sent).toEqual([])
})

test('a ten-character Chinese question is not treated as a short reply', async ($, on) => {
  const w = world(on, { 'gpt-6-luna': ok('Should the memories be translated into English as well?') })
  await $.prompt.submit({ text: '记忆要不要也改成英文', wait: false, origin: TYPED })

  expect(w.entered).toEqual(['Should the memories be translated into English as well?'])
})

test('a failed primary falls back to DeepSeek with the exact-name key', async ($, on) => {
  const w = world(on, { 'gpt-6-luna': { status: 429, text: '' }, 'deepseek-flash': ok('Rewritten by DeepSeek.') })
  await $.prompt.submit({ text: LONG_ASK, wait: false, origin: TYPED })

  expect(w.entered).toEqual(['Rewritten by DeepSeek.'])
  expect(w.sent.map(s => s.auth)).toEqual(['Bearer sk-openai', 'Bearer sk-deepseek'])
  expect(w.toasts).toEqual(['gpt-6-luna HTTP 429，已改用 deepseek-flash'])
})

test('both models failing sends the original text', async ($, on) => {
  const w = world(on, { 'gpt-6-luna': { deny: 'timeout' }, 'deepseek-flash': { status: 500, text: '' } })
  await $.prompt.submit({ text: LONG_ASK, wait: false, origin: TYPED })

  expect(w.entered).toEqual([LONG_ASK])
  expect(w.toasts).toEqual(['改写失败，按原文发送：gpt-6-luna timeout；deepseek-flash HTTP 500'])
})

test('/en off stops rewriting; /en model is saved for every window', async ($, on) => {
  const w = world(on, { 'gpt-5.6-luna': ok('Luna rewrite.') })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const run = (args: string) =>
    $.command.run({ command: 'en', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })

  await run('off')
  await $.prompt.submit({ text: LONG_ASK, wait: false, origin: TYPED })
  expect(w.entered).toEqual([LONG_ASK])

  await run('on')
  const shown = await run('model gpt-5.6-luna')
  expect(shown.text).toBe('英文改写开（本窗口）；模型 gpt-5.6-luna，失败用 deepseek-flash')
  expect(JSON.parse(w.files[CONFIG] ?? '{}')).toEqual({ model: 'gpt-5.6-luna', fallback: 'deepseek-flash' })

  await $.prompt.submit({ text: LONG_ASK, wait: false, origin: TYPED })
  expect(w.entered).toEqual([LONG_ASK, 'Luna rewrite.'])
})

test('gpt-6 models are sent with reasoning off, DeepSeek without the field', async ($, on) => {
  const w = world(on, { 'gpt-6.1-terra': { status: 500, text: '' }, 'deepseek-flash': ok('Rewritten.') }, {
    [CONFIG]: JSON.stringify({ model: 'gpt-6.1-terra' }),
  })
  await $.prompt.submit({ text: LONG_ASK, wait: false, origin: TYPED })

  expect(w.sent.map(s => [s.model, s.effort])).toEqual([
    ['gpt-6.1-terra', 'none'],
    ['deepseek-flash', undefined],
  ])
})
