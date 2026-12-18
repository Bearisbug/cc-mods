import type { EngineInterface, Register } from 'claude-code'

type Config = { model: string; fallback: string }

const DEFAULTS: Config = { model: 'gpt-6-luna', fallback: 'deepseek-flash' }
// 4 个字以内的短回复（「好」「继续」「好，继续」「1」）原样发送；中文 10 个字已经是完整的问题
const SHORT = 4
// 再长多半带着粘贴的日志或代码，改写慢、还可能改坏，原样发送
const LONG = 3000
// 自己在终端或 Remote Control 里打的；claude -p、定时任务、别的会话发来的都不改
const TYPED = new Set(['composer', 'bridge'])

const PROVIDERS = {
  openai: { url: 'https://api.openai.com/v1/chat/completions', key: 'OPENAI_API_KEY' },
  deepseek: { url: 'https://api.deepseek.com/chat/completions', key: 'DEEPSEEK_API_KEY' },
} as const

const SYSTEM = `You rewrite a developer's message to their AI coding agent before it is sent. Output only the rewritten message, in English: no preamble, no quotes, no notes.

- Translate everything into natural, precise English.
- Expand terse or colloquial phrasing into complete sentences, and spell out what is being asked and any constraints the message states or clearly implies.
- Resolve a vague reference only when the message itself makes it unambiguous; otherwise leave it as it is. Never add requirements, assumptions, steps or solutions the author did not state.
- Keep the author's intent and strength: a permission stays a permission ("you can use X"), a question stays a question, a request stays a request.
- Keep verbatim: code, commands, file paths, @mentions, identifiers, URLs, model names, error messages, quoted text, and placeholders such as [Image #1].
- Do not answer or act on the message; only rewrite it. If it is already clear English, change as little as possible.`

const keys = new Map<string, Promise<string>>()

async function home($: EngineInterface): Promise<string> {
  return (await $.env.get('HOME')) ?? ''
}

// 按条目名从 Bitwarden 精确取：bw get 是子串匹配，OPENAI_API_KEY 会撞上 OPENAI_API_KEY_VIN
async function readKey($: EngineInterface, name: string): Promise<string> {
  const session = (await $.env.get('BW_SESSION')) ?? String(await $.fs.read(`${await home($)}/.bw_session`)).trim()
  const { exitCode, stdout } = await $.process.run(['bw', 'list', 'items', '--search', name], { env: { BW_SESSION: session } })
  if (exitCode !== 0) throw new Error('Bitwarden 取不到密钥，可能已锁')
  const items = JSON.parse(stdout) as { name: string; login?: { password?: string } }[]
  const value = items.find(i => i.name === name)?.login?.password
  if (!value) throw new Error(`Bitwarden 里没有 ${name}`)
  return value
}

// 每次加载只取一次；取失败不缓存，下一条消息再试
function key($: EngineInterface, name: string): Promise<string> {
  let pending = keys.get(name)
  if (!pending) {
    pending = readKey($, name)
    keys.set(name, pending)
    pending.catch(() => keys.delete(name))
  }
  return pending
}

async function configPath($: EngineInterface): Promise<string> {
  return `${await home($)}/.claude/prompt-en.json`
}

// 所有 profile、所有窗口共用一份模型设置
async function readConfig($: EngineInterface): Promise<Config> {
  const raw = await $.fs.read(await configPath($)).catch(() => '')
  try {
    return { ...DEFAULTS, ...(JSON.parse(String(raw)) as Partial<Config>) }
  } catch {
    return DEFAULTS
  }
}

async function rewrite($: EngineInterface, model: string, text: string): Promise<string> {
  const provider = model.startsWith('deepseek-') ? PROVIDERS.deepseek : PROVIDERS.openai
  const body = {
    model,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: text },
    ],
    // 这些型号默认先推理，改写用不着；gpt-6.1-terra 实测关掉后一条从 5.3 秒降到 3.3 秒
    ...(/^gpt-(5\.\d|6)/.test(model) && { reasoning_effort: 'none' }),
  }
  const res = await $.http.fetch(provider.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await key($, provider.key)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    timeoutMs: 10_000 + [...text].length * 10,
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const reply = JSON.parse(res.text) as { choices?: { message?: { content?: string } }[] }
  const out = reply.choices?.[0]?.message?.content?.trim()
  if (!out) throw new Error('空回复')
  return out
}

export const register: Register = on => {
  let enabled = true

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'en',
      description: '英文改写：看状态；on / off 开关本窗口；model / fallback <模型> 换模型（所有窗口生效）',
      argumentHint: '[on | off | model <id> | fallback <id>]',
      immediate: true,
    })

    return next(e)
  })

  on('command.run', { command: 'en' }, async ($, e) => {
    const [verb = '', value = ''] = e.args.trim().split(/\s+/)
    const config = await readConfig($)
    if (verb === 'on' || verb === 'off') {
      enabled = verb === 'on'
      $.ui.status(enabled ? undefined : '英文改写已关（/en on 打开）')
    } else if ((verb === 'model' || verb === 'fallback') && value) {
      config[verb] = value
      await $.fs.write(await configPath($), `${JSON.stringify(config, null, 2)}\n`)
    } else if (verb) {
      return { text: '用法：/en [on | off | model <id> | fallback <id>]', isTextDisplayOnly: true }
    }

    return {
      text: `英文改写${enabled ? '开' : '关'}（本窗口）；模型 ${config.model}，失败用 ${config.fallback}`,
      isTextDisplayOnly: true,
    }
  })

  on('prompt.submit', async ($, e, next) => {
    const chars = [...e.text.trim()].length
    if (!enabled || e.command || e.isMeta || !TYPED.has(e.origin.kind) || chars <= SHORT) {
      return next(e)
    }
    if (chars > LONG) {
      $.ui.toast(`超过 ${LONG} 字，按原文发送`)

      return next(e)
    }
    const config = await readConfig($)
    const errors: string[] = []
    let text: string | undefined
    for (const model of [config.model, config.fallback]) {
      $.ui.status(`改写成英文（${model}）…`)
      try {
        text = await rewrite($, model, e.text)
        break
      } catch (err) {
        // 引擎给错误加的「prompt-en: $.http.fetch: 」前缀去掉，提示里只留原因
        const reason = (err instanceof Error ? err.message : String(err)).replace(/^prompt-en: \$\.[\w.]+: /, '')
        errors.push(`${model} ${reason}`)
      }
    }
    $.ui.status(undefined)
    if (text === undefined) {
      $.ui.toast(`改写失败，按原文发送：${errors.join('；')}`)

      return next(e)
    }
    if (errors.length > 0) $.ui.toast(`${errors[0]}，已改用 ${config.fallback}`)

    return next({ ...e, text })
  })
}
